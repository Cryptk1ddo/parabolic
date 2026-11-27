import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ModelRequest } from '@parabolic/agent';
import { MINUTE, type FixedEvent } from '@parabolic/shared';
import { openAiCompatible, testConnection, type FetchLike } from '../src/assistant/openai-compatible';
import {
  assistantAddress, assistantConsent, assistantDerivedConsent, assistantProblem, consentCovers, hostOf, parseSaved, testLine, useAssistant, type SavedAssistant, type Vault,
} from '../src/state/assistant';
import { buildExport } from '../src/state/export';
import { DEMO_DRAFT, connectAssistant, disconnectAssistant, planConnection, startPlan } from '../src/state/plan-connection';
import { useStore } from '../src/state/store';

const KEY = 'SENTINEL-KEY-4f9a1c';
const BASE = 'https://hermes.example.net/v1';
const SENTINEL_EVENT = 'SENTINEL-EVENT-TITLE dentist with Dr Quill';
const SENTINEL_NOTE = 'SENTINEL-CHECKIN-NOTE slept badly after the argument';

type Reply = { status: number; body?: unknown; headers?: Record<string, string> } | 'throw' | 'hang';
function fakeFetch(replies: Reply[]) {
  const calls: { url: string; init: Parameters<FetchLike>[1] }[] = [];
  const fetch: FetchLike = (url, init) => {
    calls.push({ url, init });
    const r = replies[Math.min(calls.length - 1, replies.length - 1)] ?? 'throw';
    if (r === 'throw') return Promise.reject(new TypeError('Network request failed'));
    if (r === 'hang') return new Promise((_, reject) => { init.signal.addEventListener('abort', () => reject(new Error('aborted'))); });
    return Promise.resolve({
      status: r.status, ok: r.status >= 200 && r.status < 300, headers: { get: (n: string) => r.headers?.[n.toLowerCase()] ?? null },
      json: async () => { if (r.body === undefined) throw new Error('not json'); return r.body; },
    });
  };
  return { fetch, calls };
}
const completion = (content: unknown, over: Record<string, unknown> = {}) => ({
  id: 'c1', object: 'chat.completion', model: 'hermes-agent',
  choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop', ...over }],
  usage: { prompt_tokens: 120, completion_tokens: 340, total_tokens: 460 },
});
const REQ: ModelRequest = { job: 'plan.decompose', system: 'SYSTEM TEXT', user: 'USER TEXT', schema: { type: 'object' }, maxOutputTokens: 4000, effort: 'medium' };
const waits: number[] = [];
const provider = (f: FetchLike, timeoutMs = 1_000) => openAiCompatible({ baseUrl: BASE, key: KEY, label: 'Hermes', timeoutMs, fetch: f, wait: async ms => { waits.push(ms); } });
const live = () => new AbortController().signal;

beforeEach(() => { waits.length = 0; });

describe('the assistant adapter', () => {
  it('sends the two messages to the chat endpoint with the key, and nothing else', async () => {
    const f = fakeFetch([{ status: 200, body: completion('{"ok":true}') }]);
    const out = await provider(f.fetch).complete(REQ, 'hermes-agent', live());
    expect(out).toEqual({ status: 'ok', text: '{"ok":true}', model: 'hermes-agent', usage: { inputTokens: 120, outputTokens: 340 } });
    expect(f.calls).toHaveLength(1);
    expect(f.calls[0]?.url).toBe('https://hermes.example.net/v1/chat/completions');
    expect(f.calls[0]?.init.method).toBe('POST');
    expect(f.calls[0]?.init.headers.Authorization).toBe(`Bearer ${KEY}`);
    expect(JSON.parse(f.calls[0]?.init.body ?? '')).toEqual({
      model: 'hermes-agent', stream: false, max_tokens: 4000,
      messages: [{ role: 'system', content: 'SYSTEM TEXT' }, { role: 'user', content: 'USER TEXT' }],
    });
  });

  it('reads a reply given as text parts, and falls back to the asked model and zero usage when they are missing', async () => {
    const body = { choices: [{ message: { content: [{ type: 'text', text: 'a' }, { type: 'image_url' }, { type: 'text', text: 'b' }] } }] };
    expect(await provider(fakeFetch([{ status: 200, body }]).fetch).complete(REQ, 'asked', live()))
      .toEqual({ status: 'ok', text: 'ab', model: 'asked', usage: { inputTokens: 0, outputTokens: 0 } });
  });

  it.each([[401, 'auth'], [403, 'auth'], [400, 'bad_request'], [404, 'bad_request'], [409, 'bad_request'], [422, 'bad_request']] as const)(
    'does not retry a %i and reports it as %s', async (status, kind) => {
      const f = fakeFetch([{ status, body: { error: { message: 'SENTINEL-ERROR-TEXT' } } }]);
      expect(await provider(f.fetch).complete(REQ, 'm', live())).toEqual({ status: 'failed', kind, httpStatus: status });
      expect(f.calls).toHaveLength(1);
    });

  it('retries a 429 once after the wait the server asked for, capped at five seconds', async () => {
    const f = fakeFetch([{ status: 429, headers: { 'retry-after': '2' } }, { status: 200, body: completion('ok') }]);
    expect((await provider(f.fetch).complete(REQ, 'm', live())).status).toBe('ok');
    expect(f.calls).toHaveLength(2);
    expect(waits).toEqual([2_000]);
    const slow = fakeFetch([{ status: 503, headers: { 'retry-after': '120' } }, { status: 200, body: completion('ok') }]);
    await provider(slow.fetch).complete(REQ, 'm', live());
    expect(waits).toEqual([2_000, 5_000]);
  });

  it('retries a 5xx once and then gives up', async () => {
    const f = fakeFetch([{ status: 500 }, { status: 502 }, { status: 200, body: completion('never reached') }]);
    expect(await provider(f.fetch).complete(REQ, 'm', live())).toEqual({ status: 'failed', kind: 'server', httpStatus: 502 });
    expect(f.calls).toHaveLength(2);
    expect(waits).toEqual([1_000]);
  });

  it('reports an unreachable address as offline, without retrying', async () => {
    const f = fakeFetch(['throw']);
    expect(await provider(f.fetch).complete(REQ, 'm', live())).toEqual({ status: 'failed', kind: 'offline' });
    expect(f.calls).toHaveLength(1);
  });

  it('stops waiting at its own timeout', async () => {
    const f = fakeFetch(['hang']);
    expect(await provider(f.fetch, 10).complete(REQ, 'm', live())).toEqual({ status: 'failed', kind: 'timeout' });
    expect(f.calls[0]?.init.signal.aborted).toBe(true);
  });

  it('stops at once when the person cancels, and sends nothing if already cancelled', async () => {
    const f = fakeFetch(['hang']);
    const stop = new AbortController();
    const pending = provider(f.fetch).complete(REQ, 'm', stop.signal);
    stop.abort();
    expect(await pending).toEqual({ status: 'failed', kind: 'cancelled' });
    const none = fakeFetch([{ status: 200, body: completion('ok') }]);
    expect(await provider(none.fetch).complete(REQ, 'm', stop.signal)).toEqual({ status: 'failed', kind: 'cancelled' });
    expect(none.calls).toHaveLength(0);
  });

  it('reports a refusal as refused', async () => {
    const refusal = { choices: [{ message: { content: null, refusal: 'I can’t help with that' }, finish_reason: 'stop' }] };
    expect(await provider(fakeFetch([{ status: 200, body: refusal }]).fetch).complete(REQ, 'm', live())).toEqual({ status: 'refused' });
    expect(await provider(fakeFetch([{ status: 200, body: completion('', { finish_reason: 'content_filter' }) }]).fetch).complete(REQ, 'm', live())).toEqual({ status: 'refused' });
  });

  it.each([
    ['an empty reply', completion('  ')], ['a reply the agent marked as an error', completion('partial', { finish_reason: 'error' })],
    ['a body with no choices', { choices: [] }], ['a body that is not an object', 'nope'], ['a body that is not JSON', undefined],
  ])('treats %s as a failure on the assistant’s side, never as a plan', async (_name, body) => {
    expect(await provider(fakeFetch([{ status: 200, body }]).fetch).complete(REQ, 'm', live())).toEqual({ status: 'failed', kind: 'server' });
  });

  it('writes nothing to the console and returns no text from an error', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map(m => vi.spyOn(console, m).mockImplementation(() => undefined));
    const outs = [
      await provider(fakeFetch([{ status: 400, body: { error: { message: 'SENTINEL-ERROR-TEXT' } } }]).fetch).complete(REQ, 'm', live()),
      await provider(fakeFetch(['throw']).fetch).complete(REQ, 'm', live()),
      await provider(fakeFetch([{ status: 200, body: completion('fine') }]).fetch).complete(REQ, 'm', live()),
    ];
    for (const s of spies) { expect(s).not.toHaveBeenCalled(); s.mockRestore(); }
    expect(JSON.stringify(outs.slice(0, 2))).not.toMatch(/SENTINEL|USER TEXT|SYSTEM TEXT|Network request failed/);
  });

  it('keeps logging and storage out of the adapter’s source', () => {
    const src = readFileSync(join(__dirname, '../src/assistant/openai-compatible.ts'), 'utf8');
    expect(src).not.toMatch(/console\.|AsyncStorage|expo-file-system|@\/state\/store/);
  });
});

describe('Test connection', () => {
  it('asks for the model list with the key and sends no content', async () => {
    const f = fakeFetch([{ status: 200, body: { data: [] } }]);
    expect(await testConnection({ baseUrl: BASE, key: KEY, fetch: f.fetch, timeoutMs: 1_000 })).toBe('ok');
    expect(f.calls[0]).toMatchObject({ url: 'https://hermes.example.net/v1/models', init: { method: 'GET' } });
    expect(f.calls[0]?.init.body).toBeUndefined();
    expect(f.calls[0]?.init.headers.Authorization).toBe(`Bearer ${KEY}`);
  });

  it.each([[{ status: 401 }, 'auth'], [{ status: 404 }, 'not_found'], [{ status: 500 }, 'server'], ['throw', 'offline'], ['hang', 'timeout']] as const)(
    'says plainly what happened: %o reads as %s', async (reply, result) => {
      const f = fakeFetch([reply as Reply]);
      expect(await testConnection({ baseUrl: BASE, key: KEY, fetch: f.fetch, timeoutMs: 10 })).toBe(result);
      expect(f.calls).toHaveLength(1);
      expect(testLine(result, 'Hermes')).not.toBe('');
    });
});

describe('the assistant’s address', () => {
  it('accepts an https address and returns the API base ending in /v1', () => {
    expect(assistantAddress('https://Hermes.Example.net')).toEqual({ ok: true, baseUrl: BASE, host: 'hermes.example.net' });
    expect(assistantAddress(' https://hermes.example.net/v1/ ')).toMatchObject({ baseUrl: BASE });
    expect(assistantAddress('hermes.example.net:8443/agent')).toMatchObject({ ok: true, baseUrl: 'https://hermes.example.net:8443/agent/v1', host: 'hermes.example.net:8443' });
    expect(hostOf(BASE)).toBe('hermes.example.net');
  });

  it('refuses plain http, sign-in details in the address, queries and nonsense', () => {
    expect(assistantAddress('http://192.168.1.20:8642')).toMatchObject({ ok: false, problem: expect.stringContaining('https://') });
    for (const bad of ['', 'https://user:pass@hermes.example.net', 'https://hermes.example.net/v1?key=abc', 'ftp://hermes.example.net', 'not an address']) {
      expect(assistantAddress(bad).ok, bad).toBe(false);
    }
  });

  it('names the first thing missing from the form, and needs sending to be allowed', () => {
    const form = { name: 'Hermes', address: 'https://hermes.example.net', key: KEY, model: 'hermes-agent', allowed: true };
    expect(assistantProblem(form)).toBeNull();
    expect(assistantProblem({ ...form, key: ' ' })).toBe('Enter the key your assistant expects.');
    expect(assistantProblem({ ...form, allowed: false })).toBe('Turn on “Allow sending” to connect.');
    expect(assistantProblem({ ...form, address: 'http://x' })).toContain('https://');
  });

  it('reads only a complete saved assistant from secure storage', () => {
    const saved: SavedAssistant = { name: 'Hermes', baseUrl: BASE, model: 'hermes-agent', key: KEY };
    expect(parseSaved(JSON.stringify(saved))).toEqual(saved);
    for (const junk of [null, '', 'not json', '[]', JSON.stringify({ ...saved, key: '' }), JSON.stringify({ ...saved, baseUrl: 'http://x/v1' }), JSON.stringify({ name: 'x' })]) {
      expect(parseSaved(junk)).toBeNull();
    }
  });
});

describe('connecting, consent and disconnecting', () => {
  const st = () => useStore.getState();
  const saved: SavedAssistant = { name: 'Hermes', baseUrl: BASE, model: 'hermes-agent', key: KEY };
  function fakeVault(over: Partial<Vault> = {}): Vault & { item: SavedAssistant | null } {
    const v: Vault & { item: SavedAssistant | null } = {
      item: null,
      read: async () => v.item,
      write: async a => { v.item = a; },
      clear: async () => { v.item = null; },
      ...over,
    };
    return v;
  }
  const addGoal = () => st().addMilestone({ title: 'Launch the newsletter', doneWhen: 'Issue one is sent', projectId: st().projects[0]?.id ?? '', deadline: st().now + 9 * 24 * 60 * MINUTE, importance: 80 });

  beforeEach(() => {
    st().reset();
    const at = st().now;
    const event = { id: 'sentinel-ev', title: SENTINEL_EVENT, start: at + 240 * MINUTE, end: at + 300 * MINUTE, source: 'parabolic', kind: 'personal' } as FixedEvent;
    useStore.setState({
      toast: null, assistantConsent: null, events: [...st().events, event],
      reports: [...st().reports, { id: 'sentinel-report', recordedAt: at - MINUTE, energy: 40, notes: SENTINEL_NOTE }],
    });
    useAssistant.setState({ status: 'none', saved: null });
  });
  afterEach(() => { useAssistant.setState({ status: 'none', saved: null }); });

  it('saves the address and key in secure storage and records consent for that address only', async () => {
    const vault = fakeVault();
    expect(await connectAssistant(saved, vault)).toBe(true);
    expect(vault.item).toEqual(saved);
    expect(useAssistant.getState()).toMatchObject({ status: 'connected', saved });
    expect(st().assistantConsent).toMatchObject({ version: '1', grantedAt: st().now, permission: expect.stringContaining('hermes.example.net') });
    expect(consentCovers(st().assistantConsent, BASE)).toBe(true);
    expect(consentCovers(st().assistantConsent, 'https://other.example.net/v1')).toBe(false);
    expect(consentCovers({ ...assistantConsent(BASE, 1), version: '0' }, BASE)).toBe(false);
  });

  it('connects nothing and records no consent when the key cannot be saved', async () => {
    const vault = fakeVault({ write: async () => { throw new Error('keystore unavailable'); } });
    expect(await connectAssistant(saved, vault)).toBe(false);
    expect(useAssistant.getState().saved).toBeNull();
    expect(st().assistantConsent).toBeNull();
  });

  it('loads the saved assistant on launch, and reads a failed read as not connected', async () => {
    const vault = fakeVault();
    vault.item = saved;
    await useAssistant.getState().load(vault);
    expect(useAssistant.getState()).toMatchObject({ status: 'connected', saved });
    await useAssistant.getState().load(fakeVault({ read: async () => { throw new Error('locked'); } }));
    expect(useAssistant.getState()).toMatchObject({ status: 'none', saved: null });
  });

  it('uses the demo assistant in demo mode even when a real one is connected', async () => {
    await connectAssistant(saved, fakeVault());
    expect(planConnection(true, saved, st().assistantConsent)?.provider.id).toBe('scripted');
    expect(planConnection(false, saved, st().assistantConsent)).toMatchObject({ consented: true, name: 'Hermes', route: { provider: 'openai_compatible', model: 'hermes-agent' } });
    expect(planConnection(false, null, st().assistantConsent)).toBeNull();
  });

  it('sends one request holding the brief and nothing about health, check-ins or the calendar, and keeps the key out of the log and the export', async () => {
    await connectAssistant(saved, fakeVault());
    const f = fakeFetch([{ status: 200, body: completion(JSON.stringify(DEMO_DRAFT)) }]);
    const connection = planConnection(false, saved, st().assistantConsent, f.fetch)!; // connected two lines up
    const id = addGoal();

    expect((await startPlan(id, connection, { projectName: false })).status).toBe('proposed');
    expect(f.calls).toHaveLength(1);
    const sent = JSON.stringify(f.calls[0]);
    expect(sent).toContain('Launch the newsletter');
    expect(sent).toContain('Issue one is sent');
    expect(sent).not.toContain(SENTINEL_EVENT);
    expect(sent).not.toContain(SENTINEL_NOTE);
    expect(sent).not.toContain(st().projects[0]?.name ?? 'no project');
    for (const sample of st().samples.slice(0, 50)) expect(sent).not.toContain(`"${sample.metric}"`);
    const user = JSON.parse(f.calls[0]?.init.body ?? '{}').messages[1].content as string;
    expect(user).not.toMatch(/capacity|readiness|sleep|hrv|scheduledAt|\d{2}:\d{2}/i);

    const log = JSON.stringify(st().agentEvents);
    const exported = JSON.stringify(buildExport(st(), st().now, st().settings.timeZone));
    for (const secret of [KEY, 'hermes.example.net']) {
      expect(log).not.toContain(secret);
      expect(exported).not.toContain(secret);
    }
    expect(log).not.toContain('Launch the newsletter');
    expect(st().agentEvents.find(e => e.type === 'run.started')).toMatchObject({ provider: 'openai_compatible', fields: ['goal', 'doneWhen', 'today', 'deadline'] });
  });

  it('includes the objective’s name only when the person includes it', async () => {
    await connectAssistant(saved, fakeVault());
    const f = fakeFetch([{ status: 200, body: completion(JSON.stringify(DEMO_DRAFT)) }]);
    const connection = planConnection(false, saved, st().assistantConsent, f.fetch)!; // connected one line up
    await startPlan(addGoal(), connection, { projectName: true });
    expect(JSON.stringify(f.calls[0])).toContain(st().projects[0]?.name ?? 'no project');
  });

  // Decision D2 (ADR 0011): engine results and anything worked out from health stay on the phone, unless the server
  // is the person's own, connected by them, and approved for exactly this.
  const ENGINE = { readiness: 37, focusMinutesToday: 85 };
  const userBody = (f: ReturnType<typeof fakeFetch>, call = 0) => JSON.parse(f.calls[call]?.init.body ?? '{}').messages[1].content as string;
  const owned: SavedAssistant = { ...saved, ownership: 'user_owned' };
  const derivedOk = () => assistantDerivedConsent(BASE, st().now);

  it('sends no engine results to an assistant at a default address, even when the caller hands them over', async () => {
    await connectAssistant(saved, fakeVault());
    const f = fakeFetch([{ status: 200, body: completion(JSON.stringify(DEMO_DRAFT)) }]);
    const connection = planConnection(false, saved, st().assistantConsent, f.fetch)!; // connected two lines up
    expect(connection).toMatchObject({ ownership: 'remote', derivedConsented: false });
    expect((await startPlan(addGoal(), connection, { projectName: false }, ENGINE)).status).toBe('proposed');
    expect(JSON.stringify(f.calls)).not.toMatch(/engine|readiness|focusMinutesToday/);
    expect(st().agentEvents.find(e => e.type === 'run.started')).toMatchObject({ fields: ['goal', 'doneWhen', 'today', 'deadline'] });
  });

  it('sends none to a remote server even with the extra consent, and none to an owned server without it', async () => {
    await connectAssistant(saved, fakeVault());
    const cases: [SavedAssistant, ReturnType<typeof derivedOk> | null][] = [
      [saved, derivedOk()], // remote, consent given
      [{ ...saved, ownership: 'remote' }, derivedOk()],
      [owned, null], // owned, no consent for engine results
      [owned, { ...derivedOk(), revokedAt: st().now }], // owned, consent withdrawn
      [owned, assistantDerivedConsent('https://other.example.net/v1', st().now)], // consent for another address
      [owned, assistantConsent(BASE, st().now)], // the consent to send a goal does not cover it
    ];
    for (const [assistant, derived] of cases) {
      const f = fakeFetch([{ status: 200, body: completion(JSON.stringify(DEMO_DRAFT)) }]);
      const connection = planConnection(false, assistant, st().assistantConsent, f.fetch, derived)!; // `assistant` is given
      expect((await startPlan(addGoal(), connection, { projectName: false }, ENGINE)).status).toBe('proposed');
      expect(f.calls).toHaveLength(1);
      expect(JSON.stringify(f.calls)).not.toMatch(/engine|readiness|focusMinutesToday/);
    }
  });

  it('sends none to an owned, approved server when consent to send the goal itself is missing: nothing is sent at all', async () => {
    useAssistant.setState({ status: 'connected', saved: owned });
    const f = fakeFetch([{ status: 200, body: completion(JSON.stringify(DEMO_DRAFT)) }]);
    const connection = planConnection(false, owned, null, f.fetch, derivedOk())!; // `owned` is given
    expect(await startPlan(addGoal(), connection, { projectName: false }, ENGINE)).toEqual({ status: 'blocked', reason: 'needs_consent' });
    expect(f.calls).toHaveLength(0);
  });

  it('sends the two engine numbers only to a server the person owns, after both consents, and still nothing else about health', async () => {
    await connectAssistant(owned, fakeVault());
    const f = fakeFetch([{ status: 200, body: completion(JSON.stringify(DEMO_DRAFT)) }]);
    const connection = planConnection(false, owned, st().assistantConsent, f.fetch, derivedOk())!; // connected two lines up
    expect(connection).toMatchObject({ ownership: 'user_owned', consented: true, derivedConsented: true });
    expect((await startPlan(addGoal(), connection, { projectName: false }, ENGINE)).status).toBe('proposed');
    expect(JSON.parse(userBody(f)).engine).toEqual(ENGINE);
    const sent = JSON.stringify(f.calls[0]);
    expect(sent).not.toContain(SENTINEL_EVENT);
    expect(sent).not.toContain(SENTINEL_NOTE);
    for (const sample of st().samples.slice(0, 50)) expect(sent).not.toContain(`"${sample.metric}"`);
    expect(userBody(f)).not.toMatch(/sleep|hrv|scheduledAt|\d{2}:\d{2}/i);
    // The log names the field and never holds the numbers.
    const started = st().agentEvents.find(e => e.type === 'run.started');
    expect(started).toMatchObject({ fields: ['goal', 'doneWhen', 'today', 'deadline', 'engine'] });
    expect(JSON.stringify(st().agentEvents)).not.toMatch(/"readiness"|focusMinutesToday/);
  });

  it('sends no engine results when the caller offers none, and never to the demo assistant', async () => {
    await connectAssistant(owned, fakeVault());
    const f = fakeFetch([{ status: 200, body: completion(JSON.stringify(DEMO_DRAFT)) }]);
    const connection = planConnection(false, owned, st().assistantConsent, f.fetch, derivedOk())!; // connected two lines up
    await startPlan(addGoal(), connection, { projectName: false });
    expect(userBody(f)).not.toMatch(/engine|readiness/);
    expect(planConnection(true, owned, st().assistantConsent, f.fetch, derivedOk())).toMatchObject({ ownership: 'remote', derivedConsented: false });
  });

  it('reads "owned" from secure storage only when it says exactly that', () => {
    const base = { name: 'Hermes', baseUrl: BASE, model: 'hermes-agent', key: KEY };
    expect(parseSaved(JSON.stringify({ ...base, ownership: 'user_owned' }))?.ownership).toBe('user_owned');
    for (const v of ['remote', 'local', true, 1, null, 'USER_OWNED']) expect(parseSaved(JSON.stringify({ ...base, ownership: v }))?.ownership).toBeUndefined();
    expect(parseSaved(JSON.stringify(base))?.ownership).toBeUndefined();
  });

  it('sends nothing without consent for this address', async () => {
    useAssistant.setState({ status: 'connected', saved });
    const f = fakeFetch([{ status: 200, body: completion(JSON.stringify(DEMO_DRAFT)) }]);
    const stale = assistantConsent('https://other.example.net/v1', st().now);
    for (const consent of [null, stale, { ...assistantConsent(BASE, st().now), revokedAt: st().now }]) {
      const connection = planConnection(false, saved, consent, f.fetch)!; // `saved` is given
      expect(connection.consented).toBe(false);
      expect(await startPlan(addGoal(), connection, { projectName: false })).toEqual({ status: 'blocked', reason: 'needs_consent' });
    }
    expect(f.calls).toHaveLength(0);
    expect(st().agentEvents).toEqual([]);
  });

  it('on disconnect revokes consent, stops the request in flight and deletes the address and key', async () => {
    const vault = fakeVault();
    await connectAssistant(saved, vault);
    const f = fakeFetch(['hang']);
    const connection = planConnection(false, saved, st().assistantConsent, f.fetch)!; // connected two lines up
    const pending = startPlan(addGoal(), connection, { projectName: false });
    await Promise.resolve();

    await disconnectAssistant(vault);
    expect(await pending).toEqual({ status: 'failed', kind: 'cancelled' });
    expect(vault.item).toBeNull();
    expect(useAssistant.getState()).toMatchObject({ status: 'none', saved: null });
    expect(st().assistantConsent?.revokedAt).toBe(st().now);
    expect(st().planProposals).toEqual([]);
    expect(planConnection(false, useAssistant.getState().saved, st().assistantConsent)).toBeNull();
  });

  it('forgets the consent when everything is deleted', async () => {
    await connectAssistant(saved, fakeVault());
    st().wipe();
    expect(st().assistantConsent).toBeNull();
  });

  it('prices real replies using the default table, blocks at the monthly limit, and lets demo or explicit overrides through (PAR-140)', async () => {
    await connectAssistant(saved, fakeVault());
    st().setAssistantMonthlyLimit(0.01);
    const f = fakeFetch([
      { status: 200, body: { ...completion(JSON.stringify(DEMO_DRAFT)), model: 'anthropic/claude-sonnet-4-5-20250929', usage: { prompt_tokens: 2000, completion_tokens: 1000 } } },
      { status: 200, body: { ...completion(JSON.stringify(DEMO_DRAFT)), model: 'anthropic/claude-sonnet-4-5-20250929', usage: { prompt_tokens: 2000, completion_tokens: 1000 } } },
    ]);
    const connection = planConnection(false, saved, st().assistantConsent, f.fetch)!;
    expect(await startPlan(addGoal(), connection, { projectName: false })).toMatchObject({ status: 'proposed' });
    const reply = st().agentEvents.find(e => e.type === 'run.reply');
    expect(reply?.type === 'run.reply' ? reply.costUsd : 0).toBeCloseTo(0.021, 10);

    // Spent ($0.021) >= limit ($0.01): next real request is blocked before calling fetch.
    expect(await startPlan(addGoal(), connection, { projectName: false })).toEqual({ status: 'blocked', reason: 'over_limit' });
    expect(f.calls).toHaveLength(1);

    // Explicit one-run override proceeds.
    expect(await startPlan(addGoal(), connection, { projectName: false }, undefined, { allowOverLimit: true })).toMatchObject({ status: 'proposed' });
    expect(f.calls).toHaveLength(2);

    // Demo connection ignores the spend limit.
    const demoConn = planConnection(true, saved, st().assistantConsent, f.fetch)!;
    expect(demoConn.ignoreLimit).toBe(true);
    st().setAssistantMonthlyLimit(5);
  });
});
