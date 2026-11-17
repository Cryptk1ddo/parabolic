import { describe, expect, it } from 'vitest';
import type { AgentEvent, Milestone } from '@parabolic/shared';
import { buildPrompt, briefFields, mayReceiveDerived, outbound, runPlan, scriptedProvider, type DerivedGate, type ModelRequest, type ModelResult, type ServerOwnership } from '../src';

/**
 * Decision D2 (ADR 0011): engine results and anything worked out from health stay on the phone. The one exception
 * is a server the person owns, connected by them, with a separate consent for it.
 */
const NOW = Date.UTC(2026, 10, 17, 9);
const milestone: Milestone = { id: 'm1', projectId: 'p', title: 'Ship the site', doneWhen: 'It is live', importance: 80, status: 'open', createdAt: NOW };
const summary = { readiness: 41.6, focusMinutesToday: 95 };
const SENTINELS = ['"engine"', 'readiness', 'focusMinutesToday', '42', '95'];
const brief = (gate: DerivedGate | undefined) => outbound({
  milestone, now: NOW, timeZone: 'Europe/Rome', shares: { projectName: false, notes: false },
  ...(gate ? { derived: { summary, gate } } : {}),
});
const draft = JSON.stringify({ summary: 's', questions: [], tasks: [{ key: 'a', title: 'T', kind: 'deep', demand: 'low', estimateMin: 30, dependsOn: [], firstStep: 'f', doneWhen: 'd', reason: 'r' }] });
const ok: ModelResult = { status: 'ok', text: draft, usage: { inputTokens: 1, outputTokens: 1 }, model: 'm' };

const every: DerivedGate[] = [];
for (const ownership of [undefined, 'remote', 'user_owned'] as (ServerOwnership | undefined)[]) {
  for (const consented of [false, true]) for (const derivedConsented of [false, true]) every.push({ ownership, consented, derivedConsented });
}
const allowed = (g: DerivedGate) => g.ownership === 'user_owned' && g.consented && g.derivedConsented;

describe('who may receive engine results', () => {
  it('says yes only to a server the person owns, with both consents; every other combination is no', () => {
    expect(every.filter(mayReceiveDerived)).toEqual([{ ownership: 'user_owned', consented: true, derivedConsented: true }]);
    expect(mayReceiveDerived(undefined)).toBe(false);
  });

  it('treats a missing or unknown answer as no', () => {
    for (const g of [{}, { ownership: 'user_owned' }, { ownership: 'user_owned', consented: true }, { ownership: 'local', consented: true, derivedConsented: true },
      { ownership: 'user_owned', consented: 'yes', derivedConsented: 1 }]) expect(mayReceiveDerived(g as unknown as DerivedGate)).toBe(false);
  });
});

describe('the brief', () => {
  it('carries no engine results by default', () => {
    const b = brief(undefined);
    expect(b.engine).toBeUndefined();
    expect(briefFields(b)).toEqual(['goal', 'doneWhen', 'today']);
  });

  it('carries none for any provider that is not an owned, twice-approved server, whatever the caller passes in', () => {
    for (const g of every.filter(x => !allowed(x))) {
      const p = buildPrompt(brief(g));
      for (const s of SENTINELS) expect(`${p.system}${p.user}`, JSON.stringify(g)).not.toContain(s);
    }
  });

  it('carries the two numbers, rounded, for an owned server with both consents, and names them in the field list', () => {
    const b = brief({ ownership: 'user_owned', consented: true, derivedConsented: true });
    expect(b.engine).toEqual({ readiness: 42, focusMinutesToday: 95 });
    expect(briefFields(b)).toEqual(['goal', 'doneWhen', 'today', 'engine']);
    expect(JSON.parse(buildPrompt(b).user)).toMatchObject({ engine: { readiness: 42, focusMinutesToday: 95 } });
    expect(Object.keys(b.engine ?? {})).toEqual(['readiness', 'focusMinutesToday']);
  });

  it('drops numbers that are not numbers', () => {
    const b = outbound({ milestone, now: NOW, timeZone: 'UTC', shares: { projectName: false, notes: false },
      derived: { summary: { readiness: Number.NaN, focusMinutesToday: 60 }, gate: { ownership: 'user_owned', consented: true, derivedConsented: true } } });
    expect(b.engine).toBeUndefined();
  });
});

describe('a run', () => {
  const run = async (derivedAllowed: boolean | undefined, repair = false) => {
    const seen: ModelRequest[] = [];
    const events: AgentEvent[] = [];
    const inner = scriptedProvider(repair ? [{ ...ok, text: 'not json' }, ok] : [ok]);
    let n = 0;
    await runPlan({
      runId: 'r', milestoneId: 'm1', route: { provider: 'scripted', model: 'm', effort: 'low', maxOutputTokens: 100, timeoutMs: 1000 }, pricePerMTok: {},
      // A brief that already holds engine results, as if a caller had built one by hand.
      brief: { goal: 'Ship the site', today: '2026-11-17', engine: { readiness: 42, focusMinutesToday: 95 } },
      provider: { ...inner, complete: (req, model, signal) => { seen.push(req); return inner.complete(req, model, signal); } },
      consented: true, ...(derivedAllowed === undefined ? {} : { derivedAllowed }),
      now: () => NOW, nextId: () => `e${++n}`, emit: e => events.push(e), signal: { aborted: false, addEventListener() {}, removeEventListener() {} },
    });
    return { text: seen.map(r => `${r.system}${r.user}`).join('\n'), calls: seen.length, started: events.find(e => e.type === 'run.started') };
  };

  it('removes engine results before the first call unless the provider was allowed them, and the log says what was sent', async () => {
    for (const flag of [undefined, false]) {
      const r = await run(flag);
      for (const s of SENTINELS) expect(r.text).not.toContain(s);
      expect(r.started).toMatchObject({ fields: ['goal', 'today'] });
    }
  });

  it('keeps them out of the repair call too', async () => {
    const r = await run(false, true);
    expect(r.calls).toBe(2);
    for (const s of SENTINELS) expect(r.text).not.toContain(s);
  });

  it('sends them when allowed, in both calls, and records the field name, never the numbers', async () => {
    const r = await run(true, true);
    expect(r.calls).toBe(2);
    expect(r.text.match(/"engine":\{"readiness":42,"focusMinutesToday":95\}/g)).toHaveLength(2);
    expect(r.started).toMatchObject({ fields: ['goal', 'today', 'engine'] });
    expect(JSON.stringify(r.started)).not.toMatch(/42|95/);
  });
});
