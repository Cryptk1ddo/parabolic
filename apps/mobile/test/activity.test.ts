import { describe, expect, it } from 'vitest';
import { MINUTE, fromWall, type FocusSession, type Recommendation, type Task } from '@parabolic/shared';
import { ACTIVITY_LIMIT, buildActivity } from '../src/state/activity';
import { calibrationRecords } from './calibration-fixtures';

const TZ = 'Europe/Rome';
const NOW = fromWall(2026, 10, 20, 15, 0, TZ);
const task = (id: string, extra: Partial<Task> = {}): Task => ({
  id, title: `Task ${id}`, projectId: 'p', importance: 50, urgency: 50, estimateMin: 30, baseEstimateMin: 30, demand: 'medium', kind: 'deep',
  dependsOn: [], status: 'todo', steps: [], skipCount: 0, createdAt: NOW - 3 * 24 * 60 * MINUTE, updatedAt: NOW, ...extra,
});
const session = (id: string, taskId: string, endedAt: number): FocusSession => ({
  id, taskId, startedAt: endedAt - 30 * MINUTE, endedAt, plannedMin: 30, activeMin: 28, interruptions: 0, outcome: 'done', focusRating: 4,
} as FocusSession);
const base = { now: NOW, tz: TZ, tasks: [] as Task[], sessions: [] as FocusSession[], recs: [] as Recommendation[], pending: [] as Recommendation[] };

describe('buildActivity', () => {
  it('leads with one row for tasks that did not happen', () => {
    const items = buildActivity({ ...base, reports: [], rain: { title: 'Take an umbrella', detail: 'rain' }, missed: 2 });
    expect(items[0]).toMatchObject({ kind: 'missed', title: "2 tasks didn't happen", detail: 'Decide what to do with them' });
    expect(buildActivity({ ...base, missed: 1 })[0]).toMatchObject({ title: "1 task didn't happen", detail: 'Decide what to do with it' });
    expect(buildActivity({ ...base, missed: 0 })).toEqual([]);
  });

  it('is empty when nothing happened', () => {
    expect(buildActivity({ ...base, tasks: [task('a')] })).toEqual([]);
  });

  it('lists completed tasks and focus sessions from today, newest first', () => {
    const tasks = [task('a', { status: 'done', completedAt: NOW - 20 * MINUTE }), task('b')];
    const sessions = [session('s1', 'b', NOW - 5 * MINUTE)];
    const items = buildActivity({ ...base, tasks, sessions });
    expect(items.map(i => i.kind)).toEqual(['focus', 'done']);
    expect(items[0]!.detail).toBe('focused for 28 min');
  });

  it('ignores yesterday and the seed session', () => {
    const tasks = [task('a', { status: 'done', completedAt: NOW - 30 * 60 * MINUTE })];
    const sessions = [session('seed-session', 'a', NOW - MINUTE)];
    expect(buildActivity({ ...base, tasks, sessions })).toEqual([]);
  });

  it('shows pending suggestions as needing approval and caps the list', () => {
    const pending = [{ id: 'r1', taskId: 'a' } as Recommendation];
    const tasks = ['a', 'b', 'c', 'd'].map((id, i) => task(id, { status: 'done', completedAt: NOW - (i + 1) * MINUTE }));
    const items = buildActivity({ ...base, tasks, pending });
    expect(items).toHaveLength(ACTIVITY_LIMIT);
    expect(items[0]!.kind).toBe('suggest');
    expect(items[0]!.detail).toContain('approval');
  });

  it('keeps the activity slots for task suggestions and moves when calibration is present', () => {
    const calibration = calibrationRecords('a', NOW);
    const tasks = [task('a', { status: 'done', completedAt: NOW - 2 * MINUTE })];
    const pending = [...calibration.filter(r => !r.decision), { id: 'later', taskId: 'a', kind: 'defer_to_tomorrow' } as Recommendation];
    const recs = [
      ...calibration.filter(r => r.decision),
      { id: 'move', taskId: 'a', kind: 'move', decision: 'approved', proposedStart: NOW, decidedAt: NOW - MINUTE } as Recommendation,
    ];
    expect(buildActivity({ ...base, tasks, pending, recs }).map(i => i.id)).toEqual(['p:later', 'm:move', 'd:a']);
  });

  it('lists tasks added by hand today', () => {
    const items = buildActivity({ ...base, tasks: [task('c123', { createdAt: NOW - 10 * MINUTE })] });
    expect(items).toEqual([expect.objectContaining({ kind: 'added', detail: 'added to your queue' })]);
  });

  it('puts the umbrella line first and still caps the list', () => {
    const tasks = ['a', 'b', 'c'].map((id, i) => task(id, { status: 'done', completedAt: NOW - (i + 1) * MINUTE }));
    const items = buildActivity({ ...base, tasks, rain: { title: 'Take an umbrella', detail: 'rain is forecast from 17:00 to 20:00' } });
    expect(items).toHaveLength(ACTIVITY_LIMIT);
    expect(items[0]).toMatchObject({ kind: 'rain', title: 'Take an umbrella' });
  });

  it('ends the list with the next fixed event still to come today, and leaves yesterday and the past out', () => {
    const ev = (id: string, startMin: number, source: 'device_calendar' | 'parabolic' = 'device_calendar') => ({ id, title: id, start: NOW + startMin * MINUTE, end: NOW + (startMin + 20) * MINUTE, source, kind: 'meeting' as const });
    const tasks = ['a', 'b', 'c'].map((id, i) => task(id, { status: 'done', completedAt: NOW - (i + 1) * MINUTE }));
    const items = buildActivity({ ...base, tasks, events: [ev('Later', 200), ev('Standup', 14), ev('Past', -30), ev('Tomorrow', 24 * 60 + 5)] });
    expect(items).toHaveLength(ACTIVITY_LIMIT);
    expect(items[items.length - 1]).toMatchObject({ kind: 'upcoming', title: 'Standup', detail: 'in 14 min', sub: 'Fixed event from your calendar' });
    expect(buildActivity({ ...base, events: [ev('Later', 200)] })[0]).toMatchObject({ kind: 'upcoming', detail: expect.stringMatching(/^at \d\d:\d\d$/) });
  });
});

describe('check-in prompt', () => {
  it('leads the list until today’s check-in is recorded', () => {
    const items = buildActivity({ ...base, tasks: [task('a', { status: 'done', completedAt: NOW - 20 * MINUTE })], reports: [] });
    expect(items[0]!.kind).toBe('checkin');
    const after = buildActivity({ ...base, reports: [{ id: 'r', recordedAt: NOW - 60 * MINUTE, energy: 60 }] });
    expect(after.some(i => i.kind === 'checkin')).toBe(false);
  });

  it('is left out when reports are not passed', () => {
    expect(buildActivity(base)).toEqual([]);
  });
});
