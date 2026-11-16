import { describe, expect, it } from 'vitest';
import { DEMANDS, KINDS, MAX_ESTIMATE_MIN, MAX_TASKS, TITLE_MAX, buildPrompt, buildRepair, type GoalBrief } from '../src';

const brief: GoalBrief = { goal: 'Ship it', doneWhen: 'Live', today: '2026-10-20', deadline: '2026-11-01' };

describe('buildPrompt', () => {
  it('is byte-stable for the same brief', () => {
    expect(buildPrompt({ ...brief })).toEqual(buildPrompt({ ...brief }));
    expect(buildRepair({ ...brief }, ['a: b'])).toEqual(buildRepair({ ...brief }, ['a: b']));
  });

  it('writes the user message as JSON in a fixed key order whatever the input order', () => {
    const shuffled: GoalBrief = { deadline: '2026-11-01', today: '2026-10-20', doneWhen: 'Live', goal: 'Ship it' };
    expect(buildPrompt(shuffled).user).toBe('{"goal":"Ship it","doneWhen":"Live","today":"2026-10-20","deadline":"2026-11-01"}');
  });

  it('states the limits, allowed values and rules from the shared constants', () => {
    const { system } = buildPrompt(brief);
    for (const v of [...KINDS, ...DEMANDS]) expect(system).toContain(v);
    expect(system).toContain(`${MAX_TASKS}`);
    expect(system).toContain(`${MAX_ESTIMATE_MIN}`);
    expect(system).toContain(`${TITLE_MAX}`);
    expect(system).toMatch(/JSON only/);
    expect(system).toMatch(/Do not invent facts, deadlines or times/);
  });
});

describe('buildRepair', () => {
  it('carries the brief and the errors, and nothing from the earlier reply', () => {
    const r = buildRepair(brief, ['tasks[2].estimateMin: must be a multiple of 5 between 10 and 120', 'summary: must be 1 to 200 characters']);
    expect(r.system).toContain('tasks[2].estimateMin: must be a multiple of 5 between 10 and 120');
    expect(r.system).toContain('summary: must be 1 to 200 characters');
    expect(r.user).toBe(buildPrompt(brief).user);
  });
});
