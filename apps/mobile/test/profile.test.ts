import { describe, expect, it } from 'vitest';
import { HOUR, MINUTE, fromWall, type FocusSession, type Project, type Task } from '@parabolic/shared';
import { NEUTRAL_BIAS } from '@parabolic/scheduler';
import { dueWords, hoursWords, learnedEstimates, objectiveSummary, weekRhythm } from '../src/state/profile';

const TZ = 'Europe/Rome';

const task = (over: Partial<Task>): Task => ({
  id: 't', title: 'Task', projectId: 'p', importance: 50, urgency: 50, estimateMin: 30, baseEstimateMin: 30,
  demand: 'medium', kind: 'deep', dependsOn: [], status: 'todo', steps: [], skipCount: 0, ...over,
} as Task);
const session = (endedAt: number, activeMin: number): FocusSession => ({
  id: `s${endedAt}`, taskId: 't', startedAt: endedAt - activeMin * MINUTE, endedAt, plannedMin: activeMin, activeMin, interruptions: 0, outcome: 'done',
} as FocusSession);

describe('the week rhythm', () => {
  it('counts the last seven days ending today, in the person’s zone', () => {
    const now = fromWall(2026, 11, 5, 21, 0, TZ); // Thursday
    const r = weekRhythm({
      now, tz: TZ,
      sessions: [session(fromWall(2026, 11, 5, 10, 0, TZ), 50), session(fromWall(2026, 11, 3, 23, 30, TZ), 90), session(fromWall(2026, 10, 29, 12, 0, TZ), 40)],
      tasks: [task({ id: 'a', status: 'done', completedAt: fromWall(2026, 11, 5, 11, 0, TZ) }), task({ id: 'b', status: 'done', completedAt: fromWall(2026, 11, 4, 0, 30, TZ) })],
    });
    expect(r.days.map(d => d.letter).join('')).toBe('FSSMTWT');
    expect(r.days.map(d => d.focusMin)).toEqual([0, 0, 0, 0, 90, 0, 50]);
    expect(r.days.map(d => d.done)).toEqual([0, 0, 0, 0, 0, 1, 1]);
    expect(r.days.at(-1)?.today).toBe(true);
    expect(r.focusMin).toBe(140);
    expect(r.best?.weekday).toBe('Tue');
  });

  it('keeps seven calendar days across the end of summer time', () => {
    const now = fromWall(2026, 10, 27, 9, 0, TZ); // two days after clocks went back on 25 Oct
    const r = weekRhythm({ now, tz: TZ, tasks: [], sessions: [session(fromWall(2026, 10, 25, 23, 30, TZ), 30)] });
    expect(r.days).toHaveLength(7);
    expect(r.days.map(d => d.weekday)).toEqual(['Wed', 'Thu', 'Fri', 'Sat', 'Sun', 'Mon', 'Tue']);
    expect(r.days[4]?.focusMin).toBe(30);
    expect((r.days[5]?.day ?? 0) - (r.days[4]?.day ?? 0)).toBe(25 * HOUR);
  });

  it('has no best day when nothing was focused', () => {
    const r = weekRhythm({ now: fromWall(2026, 11, 5, 9, 0, TZ), tz: TZ, tasks: [], sessions: [] });
    expect(r.best).toBeNull();
    expect(r.focusMin).toBe(0);
  });
});

describe('what the planner has learned', () => {
  it('says nothing while estimates are close to right', () => {
    expect(learnedEstimates(NEUTRAL_BIAS)).toEqual([]);
    expect(learnedEstimates({ ...NEUTRAL_BIAS, admin: 1.05 })).toEqual([]);
  });

  it('names the largest difference first, in plain words', () => {
    const l = learnedEstimates({ ...NEUTRAL_BIAS, deep: 1.3, comms: 0.8, admin: 1.1 });
    expect(l.map(x => x.sentence)).toEqual([
      'Deep work takes you about 30% longer than you estimate',
      'Messages and calls takes you about 20% less than you estimate',
      'Admin takes you about 10% longer than you estimate',
    ]);
  });
});

describe('an objective at a glance', () => {
  const project: Project = { id: 'p', name: 'Launch', goal: 'Ship the beta' };
  const now = fromWall(2026, 11, 5, 9, 0, TZ);

  it('picks the open task with the nearest deadline as next, then the most important', () => {
    const s = objectiveSummary({
      project, now, tz: TZ, tasks: [
        task({ id: 'a', importance: 90 }),
        task({ id: 'b', deadline: fromWall(2026, 11, 9, 18, 0, TZ) }),
        task({ id: 'c', status: 'done' }),
        task({ id: 'd', status: 'archived' }),
        task({ id: 'e', projectId: 'other', deadline: now }),
      ],
    });
    expect(s.next?.id).toBe('b');
    expect([s.open, s.done, s.total]).toEqual([2, 1, 3]);
    expect(s.progress).toBeCloseTo(1 / 3);
    expect(s.dueInDays).toBe(4);
  });

  it('has no progress and nothing next when empty', () => {
    const s = objectiveSummary({ project, now, tz: TZ, tasks: [] });
    expect([s.progress, s.next, s.dueInDays]).toEqual([0, null, null]);
  });

  it('words deadlines and hours plainly', () => {
    expect([0, 1, 4, -1, -3].map(dueWords)).toEqual(['Due today', 'Due tomorrow', 'Due in 4 days', 'Overdue by a day', 'Overdue by 3 days']);
    expect([0, 45, 60, 400].map(hoursWords)).toEqual(['0 min', '45 min', '1 h', '6 h 40 min']);
  });
});
