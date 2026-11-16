import { describe, expect, it } from 'vitest';
import {
  LOCKED, authorize, costUsd, reduceRun, route, scriptedProvider,
  type Action, type AgentEvent, type ModelRequest, type RouterConfig,
} from '../src';

const req: ModelRequest = { job: 'plan.decompose', system: 's', user: 'u', schema: {}, maxOutputTokens: 100, effort: 'low' };
const ac = () => new AbortController().signal;

describe('scriptedProvider', () => {
  it('returns replies in order, records calls, then fails with a server error', async () => {
    const p = scriptedProvider([{ status: 'refused' }, { status: 'ok', text: 'x', usage: { inputTokens: 1, outputTokens: 2 }, model: 'm' }]);
    expect(p.id).toBe('scripted');
    expect(await p.complete(req, 'model-a', ac())).toEqual({ status: 'refused' });
    expect((await p.complete(req, 'model-b', ac())).status).toBe('ok');
    expect(await p.complete(req, 'model-c', ac())).toEqual({ status: 'failed', kind: 'server' });
    expect(p.calls.map(c => c.model)).toEqual(['model-a', 'model-b', 'model-c']);
    expect(p.calls[0]?.req).toBe(req);
  });
});

describe('route', () => {
  const cfg: RouterConfig = {
    routes: { 'plan.decompose': [
      { provider: 'openai_compatible', model: 'hermes', effort: 'low', maxOutputTokens: 100, timeoutMs: 1000 },
      { provider: 'anthropic', model: 'claude', effort: 'medium', maxOutputTokens: 200, timeoutMs: 2000 },
    ] },
    pricePerMTok: {}, monthlyLimitUsd: 5,
  };
  it('picks the first route whose provider is connected', () => {
    expect(route('plan.decompose', cfg, ['anthropic', 'openai_compatible'], 0)).toEqual({ route: cfg.routes['plan.decompose'][0] });
    expect(route('plan.decompose', cfg, ['anthropic'], 0)).toEqual({ route: cfg.routes['plan.decompose'][1] });
  });
  it('reports no_provider when none is connected', () => {
    expect(route('plan.decompose', cfg, [], 0)).toEqual({ blocked: 'no_provider' });
    expect(route('plan.decompose', cfg, ['scripted'], 0)).toEqual({ blocked: 'no_provider' });
  });
  it('reports over_limit once spend reaches the limit, but not before', () => {
    expect(route('plan.decompose', cfg, ['anthropic'], 4.99)).toHaveProperty('route');
    expect(route('plan.decompose', cfg, ['anthropic'], 5)).toEqual({ blocked: 'over_limit' });
    expect(route('plan.decompose', { ...cfg, monthlyLimitUsd: null }, ['anthropic'], 1e9)).toHaveProperty('route');
  });
  it('checks for a provider before the limit', () => {
    expect(route('plan.decompose', cfg, [], 99)).toEqual({ blocked: 'no_provider' });
  });
});

describe('costUsd', () => {
  const prices = { m: { input: 3, output: 15 } };
  it('prices usage per million tokens', () => expect(costUsd({ inputTokens: 2000, outputTokens: 1000 }, 'm', prices)).toBeCloseTo(0.021, 10));
  it('is 0 for an unknown model', () => expect(costUsd({ inputTokens: 2000, outputTokens: 1000 }, 'zz', prices)).toBe(0));
});

describe('authorize', () => {
  const locked = Object.keys(LOCKED) as Action[];
  it('never allows a locked action, whatever consent says', () => {
    expect(locked.length).toBeGreaterThanOrEqual(6);
    for (const a of locked) for (const c of [true, false]) expect(authorize(a, c)).not.toBe('allow');
  });
  it('denies health, calendar and external sends and asks before applying a plan or achieving a goal', () => {
    for (const a of ['health.read', 'calendar.read', 'calendar.write', 'external.send'] as Action[]) expect(authorize(a, true)).toBe('deny');
    expect(authorize('plan.apply', true)).toBe('ask');
    expect(authorize('milestone.achieve', true)).toBe('ask');
  });
  it('asks to send a brief until consent is recorded, then allows it', () => {
    expect(authorize('model.send_brief', false)).toBe('ask');
    expect(authorize('model.send_brief', true)).toBe('allow');
  });
  it('allows proposing because a proposal changes nothing', () => expect(authorize('plan.propose', false)).toBe('allow'));
});

describe('reduceRun', () => {
  const T = 60_000;
  const ev = (at: number, e: object): AgentEvent => ({ id: `e${at}`, at, runId: 'r', ...e } as AgentEvent);
  const started = ev(1000, { type: 'run.started', milestoneId: 'm', provider: 'scripted', model: 'x', fields: ['goal'] });
  const bad = ev(2000, { type: 'run.reply', valid: false, usage: { inputTokens: 1, outputTokens: 1 }, costUsd: 0, errorCount: 2 });
  const good = ev(3000, { type: 'run.reply', valid: true, usage: { inputTokens: 1, outputTokens: 1 }, costUsd: 0, errorCount: 0 });
  const failed = ev(3000, { type: 'run.failed', kind: 'invalid' });
  const proposed = ev(4000, { type: 'plan.proposed', proposalId: 'plan-r', taskCount: 3 });

  it('reads a fresh run with only a start as drafting', () => expect(reduceRun([started], 2000, T)).toBe('drafting'));
  it('reads an invalid reply as repairing', () => expect(reduceRun([started, bad], 2500, T)).toBe('repairing'));
  it('reads a proposal as proposed, even after an invalid reply', () => expect(reduceRun([started, bad, good, proposed], 9000, T)).toBe('proposed'));
  it('reads a failure as failed', () => expect(reduceRun([started, bad, failed], 9_000_000, T)).toBe('failed'));
  it('reads a stale run as interrupted', () => {
    expect(reduceRun([started], 1000 + T, T)).toBe('drafting');
    expect(reduceRun([started], 1000 + T + 1, T)).toBe('interrupted');
    expect(reduceRun([started, bad], 2000 + T + 1, T)).toBe('interrupted');
  });
  it('reads no events as interrupted', () => expect(reduceRun([], 1, T)).toBe('interrupted'));
});
