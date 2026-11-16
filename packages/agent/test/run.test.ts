import { describe, expect, it } from 'vitest';
import {
  DRAFT_SCHEMA, buildPrompt, buildRepair, runPlan, scriptedProvider,
  type AgentEvent, type GoalBrief, type ModelProvider, type ModelResult, type Route, type RunDeps,
} from '../src';

const GOAL = 'SENTINEL-GOAL-TEXT launch the newsletter';
const brief: GoalBrief = { goal: GOAL, doneWhen: 'SENTINEL-DONE issue one is sent', today: '2026-10-20', deadline: '2026-11-03' };
const route: Route = { provider: 'scripted', model: 'asked-model', effort: 'low', maxOutputTokens: 2000, timeoutMs: 30_000 };
const draftOf = (title = 'Write the first issue') => ({
  summary: 'Plan', questions: [],
  tasks: [{ key: 't1', title, kind: 'creative', demand: 'medium', estimateMin: 60, dependsOn: [], firstStep: 'Open a blank page', doneWhen: 'A draft exists', reason: 'It is the issue itself' }],
});
const ok = (obj: unknown, usage = { inputTokens: 1000, outputTokens: 500 }): ModelResult => ({ status: 'ok', text: JSON.stringify(obj), usage, model: 'reported-model' });
const bad = (): ModelResult => ok({ ...draftOf('SENTINEL-BAD-REPLY'), tasks: [{ ...draftOf().tasks[0], estimateMin: 33, kind: 'SENTINEL-BAD-KIND' }] });

function setup(replies: ModelResult[], over: Partial<RunDeps> = {}) {
  const provider = scriptedProvider(replies);
  const events: AgentEvent[] = [];
  let n = 0;
  const deps: RunDeps = {
    runId: 'r1', milestoneId: 'm1', brief, provider, route, pricePerMTok: { 'reported-model': { input: 3, output: 15 } }, consented: true,
    now: () => 5000, nextId: () => `id${++n}`, emit: e => { events.push(e); }, signal: new AbortController().signal, ...over,
  };
  return { provider, events, deps };
}
const types = (es: AgentEvent[]) => es.map(e => e.type);

describe('runPlan', () => {
  it('proposes after one valid reply with one call', async () => {
    const { provider, events, deps } = setup([ok(draftOf())]);
    const out = await runPlan(deps);
    expect(out.status).toBe('proposed');
    if (out.status !== 'proposed') return;
    expect(out.proposal).toMatchObject({ id: 'plan-r1', milestoneId: 'm1', createdAt: 5000, taskIds: [], source: { provider: 'scripted', model: 'reported-model' } });
    expect(out.proposal.decision).toBeUndefined();
    expect(out.proposal.draft.tasks).toHaveLength(1);
    expect(provider.calls).toHaveLength(1);
    expect(types(events)).toEqual(['run.started', 'run.reply', 'plan.proposed']);
    expect(events[0]).toMatchObject({ type: 'run.started', runId: 'r1', milestoneId: 'm1', provider: 'scripted', model: 'asked-model', fields: ['goal', 'doneWhen', 'today', 'deadline'] });
    expect(events[1]).toMatchObject({ type: 'run.reply', valid: true, errorCount: 0, usage: { inputTokens: 1000, outputTokens: 500 } });
    expect((events[1] as { costUsd: number }).costUsd).toBeCloseTo(0.0105, 10);
    expect(events[2]).toMatchObject({ type: 'plan.proposed', proposalId: 'plan-r1', taskCount: 1 });
    expect(events.map(e => e.at)).toEqual([5000, 5000, 5000]);
    expect(new Set(events.map(e => e.id)).size).toBe(3);
  });

  it('sends the schema, the route limits and the built prompt on the first call', async () => {
    const { provider, deps } = setup([ok(draftOf())]);
    await runPlan(deps);
    const call = provider.calls[0]!;
    expect(call.model).toBe('asked-model');
    expect(call.req).toEqual({ job: 'plan.decompose', ...buildPrompt(brief), schema: DRAFT_SCHEMA, maxOutputTokens: 2000, effort: 'low' });
  });

  it('repairs once after an invalid reply, then proposes', async () => {
    const { provider, events, deps } = setup([bad(), ok(draftOf())]);
    const out = await runPlan(deps);
    expect(out.status).toBe('proposed');
    expect(provider.calls).toHaveLength(2);
    expect(types(events)).toEqual(['run.started', 'run.reply', 'run.reply', 'plan.proposed']);
    expect(events[1]).toMatchObject({ valid: false, errorCount: 2 });
    expect(events[2]).toMatchObject({ valid: true, errorCount: 0 });
  });

  it('makes the repair request from the brief and the errors only', async () => {
    const { provider, deps } = setup([bad(), ok(draftOf())]);
    await runPlan(deps);
    const repair = provider.calls[1]!.req;
    const expected = buildRepair(brief, ['tasks[0].kind: must be one of deep, creative, admin, comms, physical, learning', 'tasks[0].estimateMin: must be a multiple of 5 between 10 and 120']);
    expect(repair.system).toBe(expected.system);
    expect(repair.user).toBe(expected.user);
    expect(repair.user).toBe(buildPrompt(brief).user);
    expect(repair.system).toContain('tasks[0].estimateMin: must be a multiple of 5 between 10 and 120');
    expect(JSON.stringify(repair)).not.toContain('SENTINEL-BAD');
  });

  it('fails as invalid after two invalid replies, with no third call', async () => {
    const { provider, events, deps } = setup([bad(), bad(), ok(draftOf())]);
    expect(await runPlan(deps)).toEqual({ status: 'failed', kind: 'invalid' });
    expect(provider.calls).toHaveLength(2);
    expect(types(events)).toEqual(['run.started', 'run.reply', 'run.reply', 'run.failed']);
    expect(events[3]).toMatchObject({ kind: 'invalid' });
  });

  it('treats text that is not JSON as an invalid reply', async () => {
    const { provider, events, deps } = setup([{ status: 'ok', text: 'Sure, here you go', usage: { inputTokens: 1, outputTokens: 1 }, model: 'm' }, ok(draftOf())]);
    expect((await runPlan(deps)).status).toBe('proposed');
    expect(provider.calls).toHaveLength(2);
    expect(events[1]).toMatchObject({ valid: false, errorCount: 1 });
  });

  it('ends a refusal as failed with no repair call', async () => {
    const { provider, events, deps } = setup([{ status: 'refused' }, ok(draftOf())]);
    expect(await runPlan(deps)).toEqual({ status: 'failed', kind: 'refused' });
    expect(provider.calls).toHaveLength(1);
    expect(types(events)).toEqual(['run.started', 'run.failed']);
  });

  for (const kind of ['offline', 'timeout', 'auth', 'rate_limited', 'server', 'bad_request'] as const) {
    it(`ends a ${kind} failure as failed with no repair call and no proposal`, async () => {
      const { provider, events, deps } = setup([{ status: 'failed', kind }, ok(draftOf())]);
      expect(await runPlan(deps)).toEqual({ status: 'failed', kind });
      expect(provider.calls).toHaveLength(1);
      expect(types(events)).toEqual(['run.started', 'run.failed']);
      expect(events[1]).toMatchObject({ kind });
    });
  }

  it('ends in failed when the repair call itself fails', async () => {
    const { provider, events, deps } = setup([bad(), { status: 'failed', kind: 'offline' }]);
    expect(await runPlan(deps)).toEqual({ status: 'failed', kind: 'offline' });
    expect(provider.calls).toHaveLength(2);
    expect(types(events)).toEqual(['run.started', 'run.reply', 'run.failed']);
  });

  it('treats a provider that throws as a server failure', async () => {
    const throwing: ModelProvider = { id: 'scripted', label: 'x', complete: async () => { throw new Error('SENTINEL-THROWN-TEXT'); } };
    const { events, deps } = setup([], { provider: throwing });
    expect(await runPlan(deps)).toEqual({ status: 'failed', kind: 'server' });
    expect(JSON.stringify(events)).not.toContain('SENTINEL-THROWN-TEXT');
  });

  it('is blocked without consent: no call and no event', async () => {
    const { provider, events, deps } = setup([ok(draftOf())], { consented: false });
    expect(await runPlan(deps)).toEqual({ status: 'blocked', reason: 'needs_consent' });
    expect(provider.calls).toHaveLength(0);
    expect(events).toHaveLength(0);
  });

  it('puts no goal, reply or error text in any event', async () => {
    for (const replies of [[bad(), ok(draftOf('SENTINEL-TITLE'))], [bad(), bad()], [ok(draftOf('SENTINEL-TITLE'))]]) {
      const { events, deps } = setup(replies);
      await runPlan(deps);
      const all = JSON.stringify(events);
      for (const s of ['SENTINEL-GOAL', 'SENTINEL-DONE', 'SENTINEL-BAD', 'SENTINEL-TITLE', 'must be', 'launch the newsletter', 'Open a blank page']) expect(all).not.toContain(s);
    }
  });

  it('never makes more than two provider calls in any path', async () => {
    const paths: ModelResult[][] = [
      [ok(draftOf())], [bad(), ok(draftOf())], [bad(), bad()], [{ status: 'refused' }], [bad(), { status: 'refused' }],
      [{ status: 'failed', kind: 'timeout' }], [bad(), bad(), bad(), bad()],
    ];
    for (const replies of paths) {
      const { provider, deps } = setup(replies);
      await runPlan(deps);
      expect(provider.calls.length).toBeLessThanOrEqual(2);
    }
  });

  it('gives the same proposal id for the same run id', async () => {
    const a = await runPlan(setup([ok(draftOf())]).deps);
    const b = await runPlan(setup([ok(draftOf())]).deps);
    expect(a.status === 'proposed' && b.status === 'proposed' && a.proposal.id === b.proposal.id).toBe(true);
  });
  it('makes no call when the run was cancelled before it started, and records it as cancelled', async () => {
    const ac = new AbortController();
    ac.abort();
    const { provider, events, deps } = setup([ok(draftOf())], { signal: ac.signal });
    expect(await runPlan(deps)).toEqual({ status: 'failed', kind: 'cancelled' });
    expect(provider.calls).toHaveLength(0);
    expect(types(events)).toEqual(['run.started', 'run.failed']);
  });

  it('skips the repair call when the run is cancelled after an invalid reply', async () => {
    const ac = new AbortController();
    const provider = scriptedProvider([bad(), ok(draftOf())]);
    const cancelling: ModelProvider = { id: provider.id, label: provider.label, complete: async (req, model, signal) => { const r = await provider.complete(req, model, signal); ac.abort(); return r; } };
    const { deps } = setup([], { provider: cancelling, signal: ac.signal });
    expect(await runPlan(deps)).toEqual({ status: 'failed', kind: 'cancelled' });
    expect(provider.calls).toHaveLength(1);
  });

  it('sends and logs only the known brief fields, even if the object carries more', async () => {
    const wide = { ...brief, readiness: 'SENTINEL-READINESS-41', sleepHours: 'SENTINEL-SLEEP-5.2' } as GoalBrief;
    const { provider, events, deps } = setup([bad(), ok(draftOf())], { brief: wide });
    await runPlan(deps);
    const sent = JSON.stringify(provider.calls);
    expect(sent).not.toContain('SENTINEL-READINESS-41');
    expect(sent).not.toContain('SENTINEL-SLEEP-5.2');
    expect(sent).not.toContain('readiness');
    expect(JSON.stringify(events)).not.toContain('readiness');
    expect(events[0]).toMatchObject({ fields: ['goal', 'doneWhen', 'today', 'deadline'] });
  });
});
