/**
 * Which assistant a plan request goes to, and the requests in flight (PAR-138).
 *
 * In demo mode it is the demo assistant: it runs on the phone, returns the same canned plan for every goal and sends
 * nothing anywhere. Otherwise it is the assistant the person connected (PAR-139): Hermes on their own machine or
 * anything else that speaks the OpenAI chat format (ADR 0007). With none connected there is no connection, and the
 * goal screen says so. Demo data is never sent to a real assistant.
 */
import { useMemo } from 'react';
import {
  DEFAULT_PRICE_PER_MTOK,
  type CancelSignal, type EngineSummary, type ModelProvider, type ModelResult, type PlanDraft, type Route, type RouterConfig, type RunOutcome, type ServerOwnership,
} from '@parabolic/agent';
import type { Consent, Id } from '@parabolic/shared';
import { openAiCompatible, type FetchLike } from '../assistant/openai-compatible';
import { assistantConsent, consentCovers, derivedConsentCovers, hostOf, useAssistant, type SavedAssistant, type Vault } from './assistant';
import { useStore } from './store';

export interface PlanConnection {
  provider: ModelProvider;
  route: Route;
  pricePerMTok: RouterConfig['pricePerMTok'];
  /** Consent for this provider is recorded. The demo assistant needs none: nothing leaves the phone. */
  consented: boolean;
  /** True for the local canned demo assistant, which costs nothing and ignores the monthly spend limit. */
  ignoreLimit?: boolean;
  /** Whether the person said this machine is their own, and whether they gave the separate consent for engine results (ADR 0011). */
  ownership: ServerOwnership;
  derivedConsented: boolean;
  /** As it reads in a control: "Ask Hermes for a plan". */
  name: string;
  /** One line about where it runs and what it receives. */
  where: string;
}

/** A plan that suits any goal, so the whole flow can be walked without a model. It passes the same checks as a real reply. */
export const DEMO_DRAFT: PlanDraft = {
  summary: 'A demo plan: define done, find what is missing, close the gaps, check the result.',
  tasks: [
    { key: 'scope', title: 'Write down what done looks like', kind: 'deep', demand: 'medium', estimateMin: 20, dependsOn: [],
      firstStep: 'Open a note and copy the goal’s “done when” into it', doneWhen: 'The note lists what must exist at the end, in under ten lines.', reason: 'A clear finish line keeps every later task small.' },
    { key: 'gaps', title: 'List what is missing today', kind: 'admin', demand: 'low', estimateMin: 15, dependsOn: ['scope'],
      firstStep: 'Go through the note line by line', doneWhen: 'Each line is marked as there or missing.', reason: 'Shows how much work is really left.' },
    { key: 'first', title: 'Do the largest missing piece', kind: 'deep', demand: 'high', estimateMin: 90, dependsOn: ['gaps'],
      firstStep: 'Pick the missing line that would take longest', doneWhen: 'That line is marked as there.', reason: 'The biggest piece decides whether the date holds.' },
    { key: 'rest', title: 'Finish the remaining pieces', kind: 'deep', demand: 'medium', estimateMin: 60, dependsOn: ['first'],
      firstStep: 'Take the next missing line', doneWhen: 'No line is marked as missing.', reason: 'Closes what the largest piece left open.' },
    { key: 'check', title: 'Check the result against the goal', kind: 'admin', demand: 'low', estimateMin: 15, dependsOn: ['rest'],
      firstStep: 'Read the goal’s “done when” next to the result', doneWhen: 'Every line in the note holds when you look at the real thing.', reason: 'Confirms the goal before you call it met.' },
  ],
  questions: [],
};

/** Answers after a short pause, so the waiting state can be seen, and gives way at once to Cancel. */
export function demoProvider(delayMs = 700): ModelProvider {
  return {
    id: 'scripted',
    label: 'Demo assistant',
    complete(_req, _model, signal: CancelSignal) {
      return new Promise<ModelResult>(resolve => {
        if (signal.aborted) { resolve({ status: 'failed', kind: 'cancelled' }); return; }
        const stop = () => { clearTimeout(timer); resolve({ status: 'failed', kind: 'cancelled' }); };
        const timer = setTimeout(() => {
          signal.removeEventListener('abort', stop);
          resolve({ status: 'ok', text: JSON.stringify(DEMO_DRAFT), usage: { inputTokens: 0, outputTokens: 0 }, model: 'demo' });
        }, delayMs);
        signal.addEventListener('abort', stop);
      });
    },
  };
}

const DEMO: PlanConnection = {
  provider: demoProvider(),
  route: { provider: 'scripted', model: 'demo', effort: 'low', maxOutputTokens: 2000, timeoutMs: 30_000 },
  pricePerMTok: {},
  consented: true,
  ignoreLimit: true,
  // The demo assistant runs on the phone, but it is not a server the person approved: it gets the goal and nothing else.
  ownership: 'remote',
  derivedConsented: false,
  name: 'the demo assistant',
  where: 'Demo: the plan is canned and nothing leaves this phone.',
};

/** One call. An agent that works with tools before it answers can take minutes. */
export const ASSISTANT_TIMEOUT_MS = 120_000;
const platformFetch: FetchLike = (url, init) => fetch(url, init);

/** The assistant a plan request would go to, or null when none is connected. */
export function planConnection(
  demo: boolean, saved: SavedAssistant | null = null, consent: Consent | null = null, fetcher: FetchLike = platformFetch, derivedConsent: Consent | null = null,
): PlanConnection | null {
  if (demo) return DEMO;
  if (!saved) return null;
  return {
    provider: openAiCompatible({ baseUrl: saved.baseUrl, key: saved.key, label: saved.name, timeoutMs: ASSISTANT_TIMEOUT_MS, fetch: fetcher }),
    route: { provider: 'openai_compatible', model: saved.model, effort: 'medium', maxOutputTokens: 4000, timeoutMs: ASSISTANT_TIMEOUT_MS },
    pricePerMTok: DEFAULT_PRICE_PER_MTOK,
    consented: consentCovers(consent, saved.baseUrl),
    ownership: saved.ownership === 'user_owned' ? 'user_owned' : 'remote',
    derivedConsented: derivedConsentCovers(derivedConsent, saved.baseUrl),
    name: saved.name,
    where: `${saved.name} at ${hostOf(saved.baseUrl)} keeps what it is sent.`,
  };
}

export function usePlanConnection(): PlanConnection | null {
  const demo = useStore(s => s.demo);
  const consent = useStore(s => s.assistantConsent);
  const saved = useAssistant(s => s.saved);
  return useMemo(() => planConnection(demo, saved, consent), [demo, saved, consent]);
}

/** How long a request may stay silent before the goal screen stops waiting for it: both calls, and a margin. */
export const waitLimitMs = (c: PlanConnection | null) => (c ? c.route.timeoutMs * 2 + 10_000 : 70_000);

const running = new Map<Id, { stop: AbortController; done: Promise<RunOutcome> }>();

/** Starts a plan request for a goal, or returns the one already in flight. It keeps running if the person leaves the screen. */
export function startPlan(
  milestoneId: Id, c: PlanConnection, shares: { projectName: boolean }, engine?: EngineSummary, options?: { allowOverLimit?: boolean },
): Promise<RunOutcome> {
  const existing = running.get(milestoneId);
  if (existing) return existing.done;
  const stop = new AbortController();
  const done = useStore.getState()
    .requestPlan(milestoneId, {
      provider: c.provider, route: c.route, pricePerMTok: c.pricePerMTok, consented: c.consented,
      shares: { projectName: shares.projectName, notes: false }, signal: stop.signal, engine, ownership: c.ownership, derivedConsented: c.derivedConsented,
      ...(c.ignoreLimit ? { monthlyLimitUsd: null } : {}),
      ...(options?.allowOverLimit ? { allowOverLimit: true } : {}),
    })
    .finally(() => { running.delete(milestoneId); });
  running.set(milestoneId, { stop, done });
  return done;
}

export function cancelPlan(milestoneId: Id): void {
  running.get(milestoneId)?.stop.abort();
}

/** Stops every request in flight. */
export function cancelAllPlans(): void {
  for (const r of running.values()) r.stop.abort();
}

/** Saves the assistant in secure storage and records consent for its address. False when it could not be saved; then nothing is recorded. */
export async function connectAssistant(a: SavedAssistant, vault: Vault): Promise<boolean> {
  if (!(await useAssistant.getState().save(a, vault))) return false;
  const s = useStore.getState();
  s.grantAssistantConsent(assistantConsent(a.baseUrl, s.now));
  return true;
}

/** Revokes consent, stops any request in flight, and deletes the address and key. In that order, so sending stops first. */
export async function disconnectAssistant(vault: Vault): Promise<void> {
  const s = useStore.getState();
  s.revokeAssistantConsent(s.now);
  cancelAllPlans();
  await useAssistant.getState().forget(vault);
}
