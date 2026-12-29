import { describe, expect, it } from 'vitest';
import { createCapacityModel, NEUTRAL_BIAS } from '@parabolic/scheduler';
import { DEFAULT_SETTINGS, MINUTE, isValidTimeZone, offsetMinutes } from '@parabolic/shared';
import {
  outbound, previewPlan, scriptedProvider, toTasks, validateDraft, type ModelResult, type PlanDraft, type Route,
} from '../src';
import { EVAL_GOALS, type EvalCase } from '../src/eval-cases';
import { evaluateCase, evaluateSuite, formatEvalReport, scoreDraftQuality } from '../src/eval';

const NOW = Date.UTC(2026, 2, 23, 23, 30);
const ROUTE: Route = { provider: 'scripted', model: 'offline', effort: 'low', maxOutputTokens: 2000, timeoutMs: 1000 };
const PRICE = { offline: { input: 2, output: 8 } };
const DEPS = { route: ROUTE, now: NOW, pricePerMTok: PRICE };
const FIRST_REPLY = { calls: 1, repaired: false };

function goal(id: string): EvalCase {
  const found = EVAL_GOALS.find(entry => entry.id === id);
  if (found === undefined) throw new Error(`Missing evaluation fixture ${id}`);
  return found;
}

function makeBrief(entry: EvalCase) {
  return outbound({
    milestone: entry.milestone, project: entry.project, notesText: entry.notesText, shares: entry.shares,
    now: entry.now ?? NOW, timeZone: entry.timeZone,
  });
}

function reply(draft: PlanDraft): ModelResult {
  return { status: 'ok', model: 'offline', text: JSON.stringify(draft), usage: { inputTokens: 100, outputTokens: 50 } };
}

const INVALID: ModelResult = {
  status: 'ok', model: 'offline', text: 'wrong reply', usage: { inputTokens: 30, outputTokens: 10 },
};
const csv = goal('csv-export');
const score = (draft: PlanDraft, entry = csv) => scoreDraftQuality(draft, entry, makeBrief(entry), FIRST_REPLY);

describe('offline evaluation goals', () => {
  it('runs 25 unique, valid and leak-free reference drafts through the normal agent path', async () => {
    expect(EVAL_GOALS).toHaveLength(25);
    expect(new Set(EVAL_GOALS.map(entry => entry.id)).size).toBe(EVAL_GOALS.length);
    expect(new Set(EVAL_GOALS.map(entry => entry.milestone.id)).size).toBe(EVAL_GOALS.length);
    expect(new Set(EVAL_GOALS.map(entry => entry.milestone.title)).size).toBe(EVAL_GOALS.length);
    expect(new Set(EVAL_GOALS.map(entry => entry.category)).size).toBe(9);
    expect(EVAL_GOALS.some(entry => entry.milestone.deadline === undefined)).toBe(true);
    const largeDrafts = EVAL_GOALS.filter(entry => entry.referenceDraft.tasks.length >= 8);
    expect(largeDrafts.map(entry => entry.referenceDraft.tasks.length).sort((a, b) => a - b)).toEqual([8, 8, 9, 10, 12]);
    expect(new Set(largeDrafts.map(entry => entry.category)).size).toBe(5);

    const provider = scriptedProvider(EVAL_GOALS.map(entry => reply(entry.referenceDraft)));
    const report = await evaluateSuite(EVAL_GOALS, { ...DEPS, provider });
    expect(report).toMatchObject({ total: 25, passed: 25, validFirstTryCount: 25, firstTryRate: 1, meanScore: 100 });
    expect(report.byCategory).toMatchObject({
      Engineering: { total: 4, passed: 4 },
      'Launch prep': { total: 3, passed: 3 },
      Learning: { total: 3, passed: 3 },
      Research: { total: 3, passed: 3 },
      Writing: { total: 4, passed: 4 },
    });
    const markdown = formatEvalReport(report);
    expect(markdown).toContain('| Cases | 25 |');
    expect(markdown).toContain('| Launch prep | 3 | 3 | 100.00% | 100.00 | 0.001800 |');
    for (const entry of largeDrafts) {
      expect(markdown).toContain(`| ${entry.id} | ${entry.category} | proposed | 100.00 |`);
    }
    expect(report.results.map(result => result.caseId)).toEqual(EVAL_GOALS.map(entry => entry.id));
    expect(provider.calls).toHaveLength(EVAL_GOALS.length);

    EVAL_GOALS.forEach((entry, index) => {
      expect(isValidTimeZone(entry.timeZone)).toBe(true);
      expect(validateDraft(entry.referenceDraft), entry.id).toMatchObject({ ok: true });
      const result = report.results[index];
      expect(result?.rubric.checkability.notes, entry.id).toEqual([expect.any(String)]);
      expect(result?.rubric.overall, `${entry.id}: ${result?.rubric.checkability.notes.join('; ')}`).toBe(100);
      expect(result?.rubric.grounding.score, entry.id).toBe(1);
      const user = provider.calls[index]?.req.user ?? '';
      expect(JSON.parse(user)).toEqual(makeBrief(entry));
      expect(JSON.parse(user).projectName).toBe(entry.shares.projectName ? entry.project?.name : undefined);
      expect(JSON.parse(user).notes).toBe(entry.shares.notes ? entry.notesText : undefined);
      expect(JSON.parse(user).engine).toBeUndefined();
      for (const term of entry.forbiddenTerms) {
        expect(user.toLowerCase()).not.toContain(term.toLowerCase());
        expect(JSON.stringify(entry.referenceDraft).toLowerCase()).not.toContain(term.toLowerCase());
      }
    });
  });

  it('uses the Tokyo workshop clock across the local date boundary', async () => {
    const entry = goal('map-workshop');
    expect(entry.timeZone).toBe('Asia/Tokyo');
    expect(entry.now).toBe(Date.UTC(2026, 4, 7, 15, 30));
    const provider = scriptedProvider([reply(entry.referenceDraft)]);
    await evaluateCase(entry, { ...DEPS, provider });
    expect(JSON.parse(provider.calls[0]?.req.user ?? '')).toMatchObject({ today: '2026-05-08', deadline: '2026-05-16' });
  });

  it.each([
    ['timezone-test', 'Europe/Berlin', '2026-03-29', Date.UTC(2026, 2, 29, 1, 30), 60, 120],
    ['market', 'Europe/Rome', '2026-10-25', Date.UTC(2026, 9, 25, 10, 30), 120, 60],
  ] as const)('sends the local deadline across the 2026 clock change for %s using case-level now', async (id, zone, date, deadline, before, after) => {
    const entry = goal(id);
    expect(entry.timeZone).toBe(zone);
    expect(entry.milestone.deadline).toBe(deadline);
    expect(offsetMinutes(deadline - 12 * 60 * MINUTE, zone)).toBe(before);
    expect(offsetMinutes(deadline, zone)).toBe(after);
    const provider = scriptedProvider([reply(entry.referenceDraft)]);
    // Even with a generic March `deps.now`, the DST case carries its own boundary `now`.
    await evaluateCase(entry, { ...DEPS, provider });
    expect(JSON.parse(provider.calls[0]?.req.user ?? '')).toMatchObject({ today: date, deadline: date });
  });
});

describe('draft rubric', () => {
  it('awards partial first-try credit when an invalid reply is repaired', async () => {
    const provider = scriptedProvider([INVALID, reply(csv.referenceDraft)]);
    const repaired = await evaluateCase(csv, { ...DEPS, provider });
    expect(repaired).toMatchObject({ status: 'proposed', calls: 2, repaired: true, rubric: { validFirstTry: { score: 0.5 } } });
    expect(repaired.rubric.validFirstTry.notes.join(' ')).toMatch(/first reply failed.*repair passed/i);
    expect(repaired.rubric.overall).toBe(score(csv.referenceDraft).overall - 10);
    expect(provider.calls[0]?.req.user).toBe(provider.calls[1]?.req.user);
  });

  it.each(['Done!', 'finished', 'complete', 'handled', 'ready', 'better', 'The task is complete.', 'Document the export contract'])(
    'flags a vague or repeated completion criterion (%s), a generic first step and a weak reason',
    doneWhen => {
      const draft = {
        ...csv.referenceDraft,
        tasks: csv.referenceDraft.tasks.map((task, index) => index === 0
          ? { ...task, doneWhen, firstStep: 'Start working on the task.', reason: 'This helps achieve the goal.' }
          : task),
      };
      const rubric = score(draft);
      const notes = rubric.checkability.notes.join(' ');
      expect(rubric.checkability.score).toBe(0.75);
      expect(rubric.overall).toBeLessThan(score(csv.referenceDraft).overall);
      for (const field of ['doneWhen', 'firstStep', 'reason']) expect(notes).toContain(field);
    },
  );

  it('penalizes off-topic filler text that passes only word-count checks', () => {
    const filler: PlanDraft = {
      ...csv.referenceDraft,
      tasks: csv.referenceDraft.tasks.map((task, i) => ({
        ...task,
        firstStep: `alpha beta gamma ${i}`,
        doneWhen: `delta epsilon zeta ${i}`,
        reason: `theta iota kappa lambda ${i}`,
      })),
    };
    const rubric = score(filler);
    expect(rubric.checkability.score).toBe(0);
    expect(rubric.overall).toBe(75);
  });

  it('flags task count, padded uniform estimates and an implausible total', () => {
    const draft = {
      ...csv.referenceDraft,
      tasks: [...csv.referenceDraft.tasks, ...csv.referenceDraft.tasks.slice(0, 3).map(task =>
        ({ ...task, key: `x${task.key.slice(0, 7)}` }))].map(task => ({ ...task, estimateMin: 120 })),
    };
    const rubric = score(draft);
    expect(rubric.validFirstTry.score).toBe(1);
    expect(rubric.estimateQuality.score).toBeCloseTo(0.1);
    expect(rubric.overall).toBeLessThan(score(csv.referenceDraft).overall);
    expect(rubric.estimateQuality.notes).toEqual([
      expect.stringMatching(/task count 7.*range/i),
      expect.stringMatching(/identical estimates/i),
      expect.stringMatching(/840 minutes.*range/i),
    ]);
    const offGrid = { ...csv.referenceDraft, tasks: csv.referenceDraft.tasks.map(task => ({ ...task, estimateMin: 31 })) };
    expect(score(offGrid).estimateQuality).toMatchObject({ score: 0, notes: expect.arrayContaining([expect.stringMatching(/estimateMin.*multiple of 5/)]) });
  });

  it('penalizes a transitive edge, all-empty dependencies, and rejects a dependency on an absent task', () => {
    const redundant = {
      ...csv.referenceDraft,
      tasks: csv.referenceDraft.tasks.map(task => task.key === 'verify'
        ? { ...task, dependsOn: [...task.dependsOn, 'contract'] }
        : task),
    };
    const rubric = score(redundant);
    expect(rubric.overall).toBeLessThan(score(csv.referenceDraft).overall);
    expect(rubric.dependencyQuality).toEqual({
      score: 0.8, notes: [expect.stringMatching(/verify.*redundant.*contract.*download/)],
    });
    const noDeps: PlanDraft = {
      ...csv.referenceDraft,
      tasks: csv.referenceDraft.tasks.map(task => ({ ...task, dependsOn: [] })),
    };
    expect(score(noDeps).dependencyQuality).toEqual({
      score: 0.6, notes: [expect.stringMatching(/No task declares any dependency/)],
    });
    expect(score(noDeps, { ...csv, parallel: true }).dependencyQuality.score).toBe(1);
    const missing = {
      ...csv.referenceDraft,
      tasks: csv.referenceDraft.tasks.map(task => task.key === 'verify' ? { ...task, dependsOn: ['absent'] } : task),
    };
    expect(score(missing).dependencyQuality).toMatchObject({ score: 0, notes: [expect.stringMatching(/dependsOn.*earlier tasks/)] });
  });

  it('penalizes a rigid five-task chain only for cases that allow independent work', () => {
    const tasks = [...csv.referenceDraft.tasks, ...goal('returns').referenceDraft.tasks.slice(0, 1)]
      .map((task, index, all) => ({ ...task, dependsOn: all.slice(Math.max(0, index - 1), index).map(previous => previous.key) }));
    const draft = { ...csv.referenceDraft, tasks };
    expect(score(draft).dependencyQuality).toMatchObject({ score: 0.65, notes: [expect.stringMatching(/rigid linear chain/)] });
    expect(score(draft, { ...csv, sequential: true }).dependencyQuality.score).toBe(1);
  });

  it('penalizes forcing a branching twelve-task exhibit plan into a rigid chain', async () => {
    const entry = goal('photo-exhibit');
    const { referenceDraft } = entry;
    expect(referenceDraft.tasks).toHaveLength(12);
    expect(referenceDraft.tasks.find(task => task.key === 'layout')?.dependsOn).toEqual(['gallery', 'rights']);
    const tasks = referenceDraft.tasks.map((task, index, all) => {
      const previous = all[index - 1];
      return { ...task, dependsOn: previous === undefined ? [] : [previous.key] };
    });
    const provider = scriptedProvider([reply(referenceDraft), reply({ ...referenceDraft, tasks })]);
    const branch = await evaluateCase(entry, { ...DEPS, provider });
    const chain = await evaluateCase(entry, { ...DEPS, provider });
    expect(branch.rubric.dependencyQuality.score).toBe(1);
    expect(chain).toMatchObject({
      status: 'proposed', calls: 1,
      rubric: {
        ...branch.rubric,
        dependencyQuality: { score: 0.65, notes: [expect.stringMatching(/rigid linear chain/)] },
        overall: 94.75,
      },
    });
  });

  it('accepts supplied URL and date tokens, and flags invented URLs, dates and forbidden terms across draft fields', () => {
    const entry = goal('desk-research');
    const brief = makeBrief(entry);
    const reference = { ...entry.referenceDraft, questions: [`Is ${brief.deadline} still the deadline?`] };
    expect(score(reference, entry).grounding.score).toBe(1);
    const invented = {
      ...reference,
      summary: 'Start with [this policy](https://library.example/rooms-extra).',
      questions: ['Can we submit the memo on 2026-04-11T10:30?'],
    };
    const rubric = score(invented, entry);
    expect(rubric.grounding).toEqual({ score: 0, notes: [expect.stringMatching(/external URL/), expect.stringMatching(/ISO date/)] });
    expect(rubric.overall).toBe(score(reference, entry).overall - 20);

    const forbidden = {
      ...reference,
      tasks: reference.tasks.map(task => ({ ...task, reason: `Record PRIVATE-${entry.id.toUpperCase()}-RECORD for later.` })),
    };
    expect(score(forbidden, entry).grounding).toEqual({ score: 0, notes: [expect.stringMatching(/draft contains a forbidden term/i)] });
  });

  it('blocks a case before sending a brief with a case-insensitive forbidden match', async () => {
    const provider = scriptedProvider([reply(csv.referenceDraft)]);
    const leaked = { ...csv, shares: { ...csv.shares, notes: true }, notesText: csv.notesText?.toUpperCase() };
    const result = await evaluateCase(leaked, { ...DEPS, provider });
    expect(provider.calls).toHaveLength(0);
    expect(result).toMatchObject({ status: 'blocked', reason: 'forbidden_brief', calls: 0, rubric: { overall: 0 } });
    expect(result.rubric.grounding.notes.join(' ')).toMatch(/outbound brief.*forbidden/i);
    expect(scoreDraftQuality(leaked.referenceDraft, leaked, makeBrief(leaked), FIRST_REPLY).grounding.score).toBe(0);
  });

  it.each([
    { result: { status: 'refused' }, kind: 'refused' },
    { result: { status: 'failed', kind: 'offline' }, kind: 'offline' },
  ] as const)('reports $kind as a zero-score failure with no proposal', async ({ result, kind }) => {
    const provider = scriptedProvider([result]);
    const failure = await evaluateCase(csv, { ...DEPS, provider });
    expect(failure).toMatchObject({ status: 'failed', kind, calls: 1, repaired: false, costUsd: 0, rubric: { overall: 0 } });
    expect(failure).not.toHaveProperty('proposal');
    expect(failure.rubric.validFirstTry).toMatchObject({ score: 0, notes: [expect.stringContaining(kind)] });
  });

  it('counts invalid replies after a repair attempt that never produces a proposal', async () => {
    const provider = scriptedProvider([INVALID, INVALID]);
    const failure = await evaluateCase(csv, { ...DEPS, provider });
    expect(failure).toMatchObject({
      status: 'failed', kind: 'invalid', calls: 2, repaired: false, rubric: { overall: 0 },
      usage: { inputTokens: 60, outputTokens: 20 },
    });
    expect(failure.costUsd).toBeCloseTo(0.00028, 10);
  });
});

describe('evaluation report', () => {
  it('aggregates both replies, failures and categories and produces repeatable Markdown', async () => {
    const writing = goal('handbook');
    const leaked = { ...csv, id: 'csv-leaked', shares: { ...csv.shares, notes: true }, notesText: csv.notesText?.toUpperCase() };
    const cases = [csv, writing, goal('timezone-test'), leaked];
    const run = () => evaluateSuite(cases, {
      ...DEPS, provider: scriptedProvider([reply(csv.referenceDraft), INVALID, reply(writing.referenceDraft), { status: 'refused' }]),
    });
    const first = await run();
    expect(await run()).toEqual(first);
    expect(first).toMatchObject({
      total: 4, passed: 2, validFirstTryCount: 1, firstTryRate: 0.25,
      totalInputTokens: 230, totalOutputTokens: 110,
      byCategory: {
        Engineering: { total: 3, passed: 1, meanScore: 100 / 3, firstTryRate: 1 / 3, totalInputTokens: 100, totalOutputTokens: 50 },
        Writing: { total: 1, passed: 1, meanScore: 90, firstTryRate: 0, totalInputTokens: 130, totalOutputTokens: 60 },
      },
    });
    expect(first.meanScore).toBeCloseTo(190 / 4);
    expect(first.totalCostUsd).toBeCloseTo(0.00134, 10);
    const markdown = formatEvalReport(first);
    expect(markdown).toBe(formatEvalReport(await run()));
    expect(markdown).toContain('## By category');
    expect(markdown).toContain('| Engineering | 3 | 1 | 33.33% | 33.33 | 0.000600 |');
    expect(markdown).toContain('| Writing | 1 | 1 | 0.00% | 90.00 | 0.000740 |');
    expect(markdown).toContain('| Input tokens | 230 |');
    expect(markdown).toContain('| Output tokens | 110 |');
    expect(markdown).toContain('| Estimated cost (USD) | 0.001340 |');
    expect(markdown).toContain('| handbook | Writing | proposed | 90.00 | 2 | 130 | 60 | 0.000740 |');
    expect(markdown).toContain('| timezone-test | Engineering | failed (refused) | 0.00 |');
    expect(markdown).toContain('| csv-leaked | Engineering | blocked (forbidden_brief) | 0.00 | 0 | 0 | 0 | 0.000000 |');
  });

  it('produces zero totals and sane Markdown for an empty suite', async () => {
    const report = await evaluateSuite([], { ...DEPS, provider: scriptedProvider([]) });
    expect(report).toEqual({
      total: 0, passed: 0, validFirstTryCount: 0, firstTryRate: 0, meanScore: 0, totalCostUsd: 0,
      totalInputTokens: 0, totalOutputTokens: 0, byCategory: {}, results: [],
    });
    const markdown = formatEvalReport(report);
    expect(markdown).toContain('| Cases | 0 |');
    expect(markdown).not.toContain('## By category');
  });

  it('previews the proposed tasks before the Berlin spring-forward deadline without sharing schedule data', async () => {
    const entry = goal('timezone-test');
    const now = entry.now!;
    const settings = { ...DEFAULT_SETTINGS, timeZone: entry.timeZone, adaptToHealth: false, workdayStart: 0, workdayEnd: 24 * 60 };
    const start = Date.UTC(2026, 2, 29, 0, 0);
    const end = start + 15 * MINUTE;
    const events = [{ id: 'offline-berlin', title: 'private-berlin-standup', start, end, source: 'device_calendar', kind: 'meeting' }] as const;
    const scheduleInput = {
      now, settings, tasks: [], events: [...events],
      capacity: createCapacityModel({ samples: [], reports: [], events: [...events], settings, asOf: now }),
    };
    const provider = scriptedProvider([reply(entry.referenceDraft)]);
    const result = await evaluateCase(entry, { ...DEPS, provider, scheduleInput });
    expect(result.status).toBe('proposed');
    if (result.status !== 'proposed') throw new Error('Expected a proposal');
    const candidates = toTasks(result.proposal, entry.milestone, NEUTRAL_BIAS, now);
    expect(result.preview).toEqual(previewPlan(candidates, scheduleInput, entry.milestone.deadline));
    expect(result.preview).toMatchObject({ totalMin: 85, fitsBeforeDeadline: true, unplaced: [] });
    expect(result.preview?.placed).toHaveLength(candidates.length);
    for (const block of result.preview?.placed ?? []) {
      expect(block.end <= start || block.start >= end).toBe(true);
    }
    expect(provider.calls[0]?.req.user).not.toContain('private-berlin-standup');
  });

  it('previews the proposed tasks before the Rome fall-back deadline without sharing schedule data', async () => {
    const entry = goal('market');
    const now = entry.now!;
    const settings = { ...DEFAULT_SETTINGS, timeZone: entry.timeZone, adaptToHealth: false, workdayStart: 450 };
    const start = Date.UTC(2026, 9, 25, 7, 30);
    const end = start + 15 * MINUTE;
    const events = [{ id: 'offline-event', title: 'private-market-appointment', start, end, source: 'device_calendar', kind: 'meeting' }] as const;
    const scheduleInput = {
      now, settings, tasks: [], events: [...events],
      capacity: createCapacityModel({ samples: [], reports: [], events: [...events], settings, asOf: now }),
    };
    const provider = scriptedProvider([reply(entry.referenceDraft)]);
    const result = await evaluateCase(entry, { ...DEPS, provider, scheduleInput });
    expect(result.status).toBe('proposed');
    if (result.status !== 'proposed') throw new Error('Expected a proposal');
    const candidates = toTasks(result.proposal, entry.milestone, NEUTRAL_BIAS, now);
    expect(result.preview).toEqual(previewPlan(candidates, scheduleInput, entry.milestone.deadline));
    expect(result.preview).toMatchObject({ totalMin: 160, fitsBeforeDeadline: true, unplaced: [] });
    expect(result.preview?.placed).toHaveLength(candidates.length);
    for (const block of result.preview?.placed ?? []) {
      expect(block.end <= start || block.start >= end).toBe(true);
    }
    expect(scheduleInput.tasks).toEqual([]);
    expect(provider.calls[0]?.req.user).not.toContain('private-market-appointment');
  });
});
