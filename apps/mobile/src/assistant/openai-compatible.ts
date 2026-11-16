/**
 * The one adapter for assistants that speak the OpenAI chat format (PAR-139, ADR 0007). Hermes Agent's API server is
 * the first: `POST /v1/chat/completions` with a bearer key, checked against its own documentation on 2026-11-10.
 *
 * It sends the two messages it is given and nothing else, and returns the reply or a failure kind. Errors are values
 * and carry a status code at most. Nothing here logs, and no request or reply text is kept. `fetch` is passed in, so
 * the tests run without a network.
 */
import type { CancelSignal, ModelProvider, ModelRequest, ModelResult } from '@parabolic/agent';

/** The part of `fetch` the adapter uses. The platform's `fetch` fits it. */
export type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body?: string; signal: AbortSignal }) => Promise<{
  status: number;
  ok: boolean;
  headers: { get(name: string): string | null };
  json(): Promise<unknown>;
}>;

export interface CompatibleOptions {
  /** Ends in `/v1`; see `assistantAddress`. */
  baseUrl: string;
  key: string;
  label: string;
  /** For one call. An agent that uses tools can take minutes. */
  timeoutMs: number;
  fetch: FetchLike;
  /** The pause before the one retry. Replaced in tests. */
  wait?: (ms: number) => Promise<void>;
}

type Failure = Extract<ModelResult, { status: 'failed' }>;
const RETRY_WAIT_MS = 1_000;
const RETRY_WAIT_MAX_MS = 5_000;

const record = (v: unknown): Record<string, unknown> | null => (typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : null);
const count = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0);
const pause = (ms: number) => new Promise<void>(resolve => { setTimeout(resolve, ms); });

function failureFor(status: number): Failure {
  const kind = status === 401 || status === 403 ? 'auth' : status === 408 ? 'timeout' : status === 429 ? 'rate_limited' : status >= 500 ? 'server' : 'bad_request';
  return { status: 'failed', kind, httpStatus: status };
}

/** Only "try later" answers are retried: 429 and 5xx. A 4xx would fail the same way again. */
const retryable = (status: number) => status === 429 || status >= 500;

function retryWaitMs(header: string | null): number {
  const seconds = header === null ? NaN : Number(header);
  return Number.isFinite(seconds) && seconds >= 0 ? Math.min(RETRY_WAIT_MAX_MS, seconds * 1000) : RETRY_WAIT_MS;
}

/** Reads a chat completion. Anything that is not a non-empty text reply is a failure, never a guess. */
function read(body: unknown, asked: string): ModelResult {
  const root = record(body);
  const choice = record(Array.isArray(root?.choices) ? root.choices[0] : null);
  const message = record(choice?.message);
  if (!root || !choice || !message) return { status: 'failed', kind: 'server' };
  if ((typeof message.refusal === 'string' && message.refusal.trim()) || choice.finish_reason === 'content_filter') return { status: 'refused' };
  if (choice.finish_reason === 'error' || choice.finish_reason === 'cancelled') return { status: 'failed', kind: 'server' };
  const content = message.content;
  const text = typeof content === 'string' ? content
    : Array.isArray(content) ? content.map(part => { const p = record(part); return p?.type === 'text' && typeof p.text === 'string' ? p.text : ''; }).join('')
    : '';
  if (!text.trim()) return { status: 'failed', kind: 'server' };
  const usage = record(root.usage);
  return {
    status: 'ok', text, model: typeof root.model === 'string' && root.model ? root.model : asked,
    usage: { inputTokens: count(usage?.prompt_tokens), outputTokens: count(usage?.completion_tokens) },
  };
}

type Sent = { ok: true; body: unknown } | { ok: false; failure: Failure; retryAfter: string | null };
const fail = (kind: Failure['kind']): Sent => ({ ok: false, failure: { status: 'failed', kind }, retryAfter: null });

/** One request with its own timeout. The caller's cancel signal is forwarded. */
async function send(o: Pick<CompatibleOptions, 'fetch' | 'timeoutMs'>, url: string, init: { method: string; headers: Record<string, string>; body?: string }, signal: CancelSignal | null): Promise<Sent> {
  if (signal?.aborted) return fail('cancelled');
  const stop = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; stop.abort(); }, o.timeoutMs);
  const onAbort = () => stop.abort();
  signal?.addEventListener('abort', onAbort);
  const stopped = (otherwise: Failure['kind']) => fail(signal?.aborted ? 'cancelled' : timedOut ? 'timeout' : otherwise);
  try {
    const res = await o.fetch(url, { ...init, signal: stop.signal });
    if (!res.ok) return { ok: false, failure: failureFor(res.status), retryAfter: res.headers.get('retry-after') };
    // Read inside the timeout: the body can still be on its way.
    try { return { ok: true, body: await res.json() }; } catch { return stopped('server'); }
  } catch {
    return stopped('offline');
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

const headers = (key: string) => ({ Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', Accept: 'application/json' });

export function openAiCompatible(o: CompatibleOptions): ModelProvider {
  const wait = o.wait ?? pause;
  return {
    id: 'openai_compatible',
    label: o.label,
    async complete(req: ModelRequest, model: string, signal: CancelSignal): Promise<ModelResult> {
      const body = JSON.stringify({
        model, stream: false, max_tokens: req.maxOutputTokens,
        messages: [{ role: 'system', content: req.system }, { role: 'user', content: req.user }],
      });
      for (let attempt = 1; ; attempt++) {
        const res = await send(o, `${o.baseUrl}/chat/completions`, { method: 'POST', headers: headers(o.key), body }, signal);
        if (res.ok) return read(res.body, model);
        const status = res.failure.httpStatus;
        if (attempt === 2 || status === undefined || !retryable(status)) return res.failure;
        await wait(retryWaitMs(res.retryAfter));
      }
    },
  };
}

export type TestResult = 'ok' | 'auth' | 'not_found' | 'offline' | 'timeout' | 'server';

/** Asks the address for its model list with the key: it proves the machine answers and accepts the key, and sends no content. */
export async function testConnection(o: { baseUrl: string; key: string; fetch: FetchLike; timeoutMs: number }): Promise<TestResult> {
  const res = await send(o, `${o.baseUrl}/models`, { method: 'GET', headers: headers(o.key) }, null);
  if (res.ok) return 'ok';
  const { kind, httpStatus } = res.failure;
  if (kind === 'auth' || kind === 'offline' || kind === 'timeout') return kind;
  return httpStatus === 404 ? 'not_found' : 'server';
}
