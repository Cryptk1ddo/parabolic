import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PRICE_PER_MTOK, costUsd, formatUsd, isOverMonthlyLimit, monthlySpend, priceFor, runPlan, scriptedProvider,
  type AgentEvent, type GoalBrief, type ModelResult, type Route, type RunDeps,
} from '../src';

const replyEvent = (id: string, at: number, costUsdVal: number, inputTokens = 1000, outputTokens = 500): AgentEvent => ({
  id, at, runId: `run-${id}`, type: 'run.reply', valid: true, usage: { inputTokens, outputTokens }, costUsd: costUsdVal, errorCount: 0,
});

const brief: GoalBrief = { goal: 'Ship PAR-140', doneWhen: 'Spend is tracked and limited', today: '2026-10-20' };
const route: Route = { provider: 'scripted', model: 'claude-sonnet-4-5', effort: 'medium', maxOutputTokens: 2000, timeoutMs: 30_000 };
const validReply: ModelResult = {
  status: 'ok',
  text: JSON.stringify({
    summary: 'Plan', questions: [],
    tasks: [{ key: 't1', title: 'Do it', kind: 'deep', demand: 'medium', estimateMin: 30, dependsOn: [], firstStep: 'Start', doneWhen: 'Done', reason: 'Moves goal' }],
  }),
  usage: { inputTokens: 2000, outputTokens: 1000 },
  model: 'anthropic/claude-sonnet-4-5-20250929',
};

function makeDeps(replies: ModelResult[], over: Partial<RunDeps> = {}) {
  const provider = scriptedProvider(replies);
  const events: AgentEvent[] = [];
  let seq = 0;
  const deps: RunDeps = {
    runId: 'r-spend', milestoneId: 'm1', brief, provider, route, pricePerMTok: DEFAULT_PRICE_PER_MTOK,
    consented: true, now: () => Date.UTC(2026, 9, 20, 10, 0), nextId: () => `e${++seq}`,
    emit: e => { events.push(e); }, signal: new AbortController().signal, ...over,
  };
  return { provider, events, deps };
}

describe('priceFor and costUsd', () => {
  it('prices exact, provider-prefixed, dot-versioned and suffixed model ids from the default table', () => {
    expect(priceFor('claude-sonnet-4-5', DEFAULT_PRICE_PER_MTOK)).toEqual({ input: 3, output: 15 });
    expect(priceFor('anthropic/claude-sonnet-4-5', DEFAULT_PRICE_PER_MTOK)).toEqual({ input: 3, output: 15 });
    expect(priceFor('anthropic/claude-sonnet-4.5', DEFAULT_PRICE_PER_MTOK)).toEqual({ input: 3, output: 15 });
    expect(priceFor('claude-sonnet-4-5-latest', DEFAULT_PRICE_PER_MTOK)).toEqual({ input: 3, output: 15 });
    expect(priceFor('anthropic/claude-sonnet-4-5:0', DEFAULT_PRICE_PER_MTOK)).toEqual({ input: 3, output: 15 });
    expect(priceFor('claude-sonnet-4-5@20250929', DEFAULT_PRICE_PER_MTOK)).toEqual({ input: 3, output: 15 });
    expect(priceFor('claude-sonnet-4-5-20250929', DEFAULT_PRICE_PER_MTOK)).toEqual({ input: 3, output: 15 });
    expect(priceFor('anthropic/claude-sonnet-4-5-20250929', DEFAULT_PRICE_PER_MTOK)).toEqual({ input: 3, output: 15 });
    expect(priceFor('openai/gpt-4o-2024-08-06', DEFAULT_PRICE_PER_MTOK)).toEqual({ input: 2.5, output: 10 });
    expect(costUsd({ inputTokens: 2000, outputTokens: 1000 }, 'anthropic/claude-sonnet-4-5-20250929', DEFAULT_PRICE_PER_MTOK)).toBeCloseTo(0.021, 10);
  });

  it('returns 0 for unknown or prototype-chain model keys and clamps invalid token counts to 0', () => {
    expect(priceFor('hermes-agent', DEFAULT_PRICE_PER_MTOK)).toBeUndefined();
    expect(priceFor('constructor', DEFAULT_PRICE_PER_MTOK)).toBeUndefined();
    expect(priceFor('__proto__', DEFAULT_PRICE_PER_MTOK)).toBeUndefined();
    expect(priceFor('toString', DEFAULT_PRICE_PER_MTOK)).toBeUndefined();
    expect(costUsd({ inputTokens: 5000, outputTokens: 2000 }, 'constructor', DEFAULT_PRICE_PER_MTOK)).toBe(0);
    expect(costUsd({ inputTokens: 5000, outputTokens: 2000 }, 'hermes-agent', DEFAULT_PRICE_PER_MTOK)).toBe(0);
    expect(costUsd({ inputTokens: -100, outputTokens: Number.NaN }, 'claude-sonnet-4-5', DEFAULT_PRICE_PER_MTOK)).toBe(0);
  });
});

describe('monthlySpend', () => {
  it('sums only run.reply events in the current local month across time zones and DST boundaries', () => {
    // 2026-10-31T23:30:00Z is Oct 31 23:30 in UTC and Oct 31 19:30 in New York,
    // but Nov 1 00:30 CET (post-DST fall-back) in Europe/Berlin.
    const boundary = Date.UTC(2026, 9, 31, 23, 30);
    const midOct = Date.UTC(2026, 9, 15, 12, 0);
    const events: AgentEvent[] = [
      { id: 's1', at: midOct, runId: 'r1', type: 'run.started', milestoneId: 'm1', provider: 'openai_compatible', model: 'm', fields: ['goal'] },
      replyEvent('a', midOct, 0.04, 1000, 2000),
      replyEvent('b', boundary, 0.06, 2000, 1000),
      // An unpriced reply (tokens reported, model unknown -> costUsd 0)
      replyEvent('c', midOct + 1000, 0, 1500, 500),
      // A zero-token demo reply should not count as an unpriced paid reply
      replyEvent('d', midOct + 2000, 0, 0, 0),
    ];

    const nyOct = monthlySpend(events, Date.UTC(2026, 9, 31, 23, 45), 'America/New_York');
    expect(nyOct.month).toBe('2026-10');
    expect(nyOct.usd).toBeCloseTo(0.10, 10);
    expect(nyOct.inputTokens).toBe(4500);
    expect(nyOct.outputTokens).toBe(3500);
    expect(nyOct.replies).toBe(4);
    expect(nyOct.unpricedReplies).toBe(1);

    const berlinNov = monthlySpend(events, Date.UTC(2026, 10, 1, 10, 0), 'Europe/Berlin');
    expect(berlinNov.month).toBe('2026-11');
    expect(berlinNov.usd).toBeCloseTo(0.06, 10);
    expect(berlinNov.replies).toBe(1);
    expect(berlinNov.unpricedReplies).toBe(0);

    // Europe/Berlin spring-forward happens 2026-03-29 (CEST = UTC+2); check March 31 21:59Z (23:59 CEST) vs 22:30Z (April 1 00:30 CEST).
    const springBoundary = Date.UTC(2026, 2, 31, 22, 30);
    const springEvents = [replyEvent('sp', springBoundary, 0.12, 100, 100)];
    expect(monthlySpend(springEvents, Date.UTC(2026, 2, 31, 21, 59), 'Europe/Berlin').usd).toBe(0);
    expect(monthlySpend(springEvents, Date.UTC(2026, 3, 2, 10, 0), 'Europe/Berlin').usd).toBeCloseTo(0.12, 10);
    expect(monthlySpend(springEvents, Date.UTC(2026, 2, 31, 23, 0), 'UTC').usd).toBeCloseTo(0.12, 10);
  });
});

describe('monthly limit gating in runPlan', () => {
  it('blocks before any provider call or event when monthly spend has reached the limit', async () => {
    const { provider, events, deps } = makeDeps([validReply], { monthlyLimitUsd: 5, spentUsd: 5 });
    expect(await runPlan(deps)).toEqual({ status: 'blocked', reason: 'over_limit' });
    expect(provider.calls).toHaveLength(0);
    expect(events).toEqual([]);
  });

  it('allows a run below the limit, with no limit, or when explicitly approved over the limit', async () => {
    const under = makeDeps([validReply], { monthlyLimitUsd: 5, spentUsd: 4.99 });
    expect((await runPlan(under.deps)).status).toBe('proposed');
    expect(under.provider.calls).toHaveLength(1);
    const reply = under.events.find(e => e.type === 'run.reply');
    expect(reply?.type === 'run.reply' ? reply.costUsd : 0).toBeCloseTo(0.021, 10);

    const noLimit = makeDeps([validReply], { monthlyLimitUsd: null, spentUsd: 999 });
    expect((await runPlan(noLimit.deps)).status).toBe('proposed');

    const override = makeDeps([validReply], { monthlyLimitUsd: 5, spentUsd: 7.5, allowOverLimit: true });
    expect((await runPlan(override.deps)).status).toBe('proposed');
    expect(override.provider.calls).toHaveLength(1);
  });

  it('checks consent before the monthly limit', async () => {
    const { provider, deps } = makeDeps([validReply], { consented: false, monthlyLimitUsd: 1, spentUsd: 10 });
    expect(await runPlan(deps)).toEqual({ status: 'blocked', reason: 'needs_consent' });
    expect(provider.calls).toHaveLength(0);
  });
});

describe('isOverMonthlyLimit and formatUsd', () => {
  it('handles exact boundaries and plain dollar formatting', () => {
    expect(isOverMonthlyLimit(4.996, 5)).toBe(false);
    expect(isOverMonthlyLimit(5, 5)).toBe(true);
    expect(isOverMonthlyLimit(100, null)).toBe(false);
    expect(formatUsd(0)).toBe('$0.00');
    expect(formatUsd(-1)).toBe('$0.00');
    expect(formatUsd(0.003)).toBe('<$0.01');
    expect(formatUsd(0.01)).toBe('$0.01');
    expect(formatUsd(4.996)).toBe('$4.99');
    expect(formatUsd(5)).toBe('$5.00');
  });
});
