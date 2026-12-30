import { beforeEach, describe, expect, it } from 'vitest';
import { useStore } from '../src/state/store';
import { constantCapacity, proposeMove } from '@parabolic/scheduler';
import { addDays, atMinuteOfDay, startOfDay, type Task } from '@parabolic/shared';

const settings = () => useStore.getState().settings;

describe('workday settings', () => {
  beforeEach(() => useStore.getState().reset());

  it('moves the workday bounds', () => {
    useStore.getState().setWorkday(9 * 60, 18 * 60);
    expect(settings().workdayStart).toBe(9 * 60);
    expect(settings().workdayEnd).toBe(18 * 60);
  });

  it('keeps the previous bounds when the day would be shorter than four hours', () => {
    const before = { start: settings().workdayStart, end: settings().workdayEnd };
    useStore.getState().setWorkday(10 * 60, 13 * 60 + 30);
    expect(settings().workdayStart).toBe(before.start);
    expect(settings().workdayEnd).toBe(before.end);
  });

  it('rejects bounds outside the day', () => {
    const before = { ...settings() };
    useStore.getState().setWorkday(-30, 12 * 60);
    useStore.getState().setWorkday(8 * 60, 24 * 60 + 30);
    expect(settings().workdayStart).toBe(before.workdayStart);
    expect(settings().workdayEnd).toBe(before.workdayEnd);
  });

  it('clears this session’s skipped tasks so the feed re-ranks', () => {
    useStore.setState({ skipped: ['t1'] });
    useStore.getState().setWorkday(9 * 60, 18 * 60);
    expect(useStore.getState().skipped).toEqual([]);
  });

  it('does not touch tasks, sessions or health settings', () => {
    const before = useStore.getState();
    before.setWorkday(9 * 60, 18 * 60);
    const after = useStore.getState();
    expect(after.tasks).toBe(before.tasks);
    expect(after.sessions).toBe(before.sessions);
    expect(after.settings.adaptToHealth).toBe(before.settings.adaptToHealth);
    expect(after.settings.timeZone).toBe(before.settings.timeZone);
  });
});

describe('shortest opening', () => {
  beforeEach(() => useStore.getState().reset());

  it('sets the minimum window', () => {
    useStore.getState().setMinWindow(20);
    expect(settings().minWindowMin).toBe(20);
  });

  it('clamps to 5 and 60 minutes', () => {
    useStore.getState().setMinWindow(0);
    expect(settings().minWindowMin).toBe(5);
    useStore.getState().setMinWindow(500);
    expect(settings().minWindowMin).toBe(60);
  });

  it('is restored by reset', () => {
    useStore.getState().setMinWindow(45);
    useStore.getState().reset();
    expect(settings().minWindowMin).toBe(10);
  });
});

describe('timeline view', () => {
  beforeEach(() => { useStore.setState({ timelineView: 'day', showEnergy: true }); });

  it('starts on the day view with the energy curve on', () => {
    expect(useStore.getState().timelineView).toBe('day');
    expect(useStore.getState().showEnergy).toBe(true);
  });

  it('switches view and toggles the energy curve independently', () => {
    useStore.getState().setTimelineView('week');
    useStore.getState().setShowEnergy(false);
    expect(useStore.getState().timelineView).toBe('week');
    expect(useStore.getState().showEnergy).toBe(false);
  });

  it('keeps the selected day when the view changes and when demo data resets', () => {
    const day = useStore.getState().selectedDay;
    useStore.getState().setTimelineView('month');
    expect(useStore.getState().selectedDay).toBe(day);
    useStore.getState().reset();
    expect(useStore.getState().timelineView).toBe('month');
  });
});

describe('time blocks and tasks added by hand', () => {
  beforeEach(() => useStore.getState().reset());

  it('adds a time block as a fixed event that lives in Parabolic, and removes it for undo', () => {
    const before = useStore.getState().events.length;
    const e = { id: 'b1', title: 'Deep work', start: 1_000, end: 1_000 + 3_600_000, source: 'parabolic' as const, kind: 'other' as const };
    useStore.getState().addEvent(e);
    expect(useStore.getState().events).toHaveLength(before + 1);
    expect(useStore.getState().events.at(-1)?.source).toBe('parabolic');
    useStore.getState().removeEvent('b1');
    expect(useStore.getState().events).toHaveLength(before);
  });

  it('removes a just-added task and leaves the rest', () => {
    const tasks = useStore.getState().tasks;
    const t = { ...tasks[0]!, id: 'tmp1', title: 'Temp task' };
    useStore.getState().addTask(t);
    expect(useStore.getState().tasks[0]?.id).toBe('tmp1');
    useStore.getState().removeTask('tmp1');
    expect(useStore.getState().tasks).toEqual(tasks);
  });

  it('keeps recent searches unique, newest first, capped at five', () => {
    const s = useStore.getState();
    ['aa', 'bb', 'cc', 'dd', 'ee', 'ff', 'AA'].forEach(q => s.addRecentSearch(q));
    expect(useStore.getState().recentSearches).toEqual(['AA', 'ff', 'ee', 'dd', 'cc']);
    s.addRecentSearch('x');
    expect(useStore.getState().recentSearches[0]).toBe('AA');
    s.clearRecentSearches();
    expect(useStore.getState().recentSearches).toEqual([]);
  });
});

describe('events made in the app', () => {
  beforeEach(() => useStore.getState().reset());
  const mine = (title: string) => ({ id: 'mine', title, start: 1_000_000, end: 4_600_000, source: 'parabolic' as const, kind: 'other' as const });

  it('adds, edits and removes an event, and an edit can be put back exactly', () => {
    const { addEvent, updateEvent, removeEvent } = useStore.getState();
    const before = useStore.getState().events.length;
    addEvent(mine('Demo'));
    expect(useStore.getState().events).toHaveLength(before + 1);
    const original = useStore.getState().events.find(e => e.id === 'mine')!;
    updateEvent({ ...original, title: 'Demo with Elena', end: 5_000_000 });
    expect(useStore.getState().events.find(e => e.id === 'mine')).toMatchObject({ title: 'Demo with Elena', end: 5_000_000 });
    updateEvent(original);
    expect(useStore.getState().events.find(e => e.id === 'mine')).toEqual(original);
    removeEvent('mine');
    expect(useStore.getState().events).toHaveLength(before);
  });
});

describe('daily check-in', () => {
  beforeEach(() => useStore.getState().reset());

  it('replaces today’s report, and undo restores the reports exactly', () => {
    useStore.getState().saveCheckIn({ energy: 30, fatigue: 70, notes: 'short night' });
    const first = useStore.getState().reports;
    useStore.getState().saveCheckIn({ energy: 50 });
    const s = useStore.getState();
    expect(s.reports).toHaveLength(first.length);
    expect(s.reports.at(-1)).toEqual({ id: expect.any(String), recordedAt: s.now, energy: 50 });
    s.toast?.undo?.();
    expect(useStore.getState().reports).toBe(first);
  });

  it('saves nothing without an answer', () => {
    const before = useStore.getState().reports;
    useStore.getState().saveCheckIn({ notes: 'only a note' });
    expect(useStore.getState().reports).toBe(before);
  });

  it('selects the start of the chosen day in the user zone, so every screen opens on it', () => {
    const { settings, day0 } = useStore.getState();
    const evening = day0 + 3 * 86_400_000 + 19 * 3_600_000;
    useStore.getState().selectDay(evening);
    const picked = useStore.getState().selectedDay;
    expect(picked).toBe(startOfDay(evening, settings.timeZone));
    useStore.getState().syncClock(Date.now());
    expect(useStore.getState().selectedDay).toBe(picked);
  });
});

describe('requeueMissed', () => {
  beforeEach(() => useStore.getState().reset());

  it('does nothing, and says nothing, when no task is missed', () => {
    const before = useStore.getState().tasks;
    useStore.getState().requeueMissed([before[0]!.id]);
    expect(useStore.getState().tasks).toBe(before);
    expect(useStore.getState().toast).toBeNull();
  });
});

describe('objectives', () => {
  beforeEach(() => { useStore.getState().wipe(); });
  const names = () => useStore.getState().projects.map(p => p.name);
  const toast = () => useStore.getState().toast;

  it('adds one under the trimmed name, and undo takes it away again', () => {
    expect(useStore.getState().addProject('  Home   and life ')).toBeNull();
    expect(names()).toEqual(['Home and life']);
    toast()?.undo?.();
    expect(names()).toEqual([]);
  });

  it('refuses an empty name and a repeated one in any letter case', () => {
    useStore.getState().addProject('Writing');
    expect(useStore.getState().addProject('   ')).toBe('Give the objective a name.');
    expect(useStore.getState().addProject(' WRITING ')).toBe('You already have an objective with that name.');
    expect(names()).toEqual(['Writing']);
  });

  it('gives two names with the same slug different ids', () => {
    useStore.getState().addProject('Работа');
    useStore.getState().addProject('Учёба');
    const [a, b] = useStore.getState().projects;
    expect(a?.id).toBeTruthy();
    expect(a?.id).not.toBe(b?.id);
  });

  it('refuses to undo an add once a task uses the objective, in words', () => {
    useStore.getState().addProject('Writing');
    const undo = toast()?.undo;
    const projectId = useStore.getState().projects[0]!.id;
    useStore.getState().reset();
    const task = { ...useStore.getState().tasks[0]!, projectId };
    useStore.getState().wipe();
    useStore.setState({ projects: [{ id: projectId, name: 'Writing', goal: '' }], tasks: [task] });
    undo?.();
    expect(names()).toEqual(['Writing']);
    expect(toast()?.message).toBe('“Writing” has tasks or goals now, so it stays.');
  });

  it('refuses to undo an add once a goal uses the objective', () => {
    useStore.getState().addProject('Writing');
    const undo = toast()?.undo;
    const projectId = useStore.getState().projects[0]!.id;
    useStore.getState().addMilestone({ title: 'Finish the book', doneWhen: 'It is sent', projectId, importance: 65 });
    undo?.();
    expect(names()).toEqual(['Writing']);
    expect(toast()?.message).toBe('“Writing” has tasks or goals now, so it stays.');
  });

  it('renames without changing the id, so what belongs to it stays, and undo gives the name back', () => {
    useStore.getState().addProject('Writing');
    const id = useStore.getState().projects[0]!.id;
    useStore.getState().addMilestone({ title: 'Finish the book', doneWhen: 'It is sent', projectId: id, importance: 65 });
    expect(useStore.getState().renameProject(id, ' The book ')).toBeNull();
    expect(useStore.getState().projects[0]).toMatchObject({ id, name: 'The book' });
    expect(useStore.getState().milestones[0]?.projectId).toBe(id);
    toast()?.undo?.();
    expect(useStore.getState().projects[0]).toMatchObject({ id, name: 'Writing' });
  });

  it('refuses a rename to an empty or taken name, and allows a change of letter case', () => {
    useStore.getState().addProject('Writing');
    useStore.getState().addProject('Money');
    const id = useStore.getState().projects[0]!.id;
    expect(useStore.getState().renameProject(id, ' ')).toBe('Give the objective a name.');
    expect(useStore.getState().renameProject(id, 'money')).toBe('You already have an objective with that name.');
    expect(useStore.getState().renameProject('nope', 'Other')).toBe('This objective no longer exists.');
    expect(useStore.getState().renameProject(id, 'WRITING')).toBeNull();
    expect(names()).toEqual(['WRITING', 'Money']);
  });
});

describe('voice moves', () => {
  const zone = 'Europe/Rome';
  const day = atMinuteOfDay(Date.UTC(2026, 9, 20, 10), 0, zone);
  const at = (days: number, h: number, m = 0) => atMinuteOfDay(addDays(day, days, zone), h * 60 + m, zone);
  const task = (id: string, patch: Partial<Task> = {}): Task => ({
    id, title: `Task ${id}`, projectId: 'p', importance: 50, urgency: 50, estimateMin: 30, baseEstimateMin: 30, demand: 'medium', kind: 'admin',
    dependsOn: [], status: 'todo', steps: [], skipCount: 0, createdAt: day, updatedAt: day, ...patch,
  });
  const state = () => useStore.getState();

  function preview(start = at(1, 15)) {
    const s = state();
    const moved = s.tasks[0]!;
    const rec = proposeMove(moved.id, { start, freeMin: 60 },
      { now: s.now, settings: s.settings, tasks: s.tasks, events: s.events, capacity: constantCapacity(70) }, 'You asked to move it to tomorrow.')!;
    return { rec, seen: { updatedAt: moved.updatedAt, scheduledAt: moved.scheduledAt ?? null, estimateMin: moved.estimateMin } };
  }
  const undo = () => state().decideRecommendation({ ...state().recommendations[0]!, decision: 'approved' }, 'undone');

  beforeEach(() => {
    useStore.getState().reset();
    useStore.setState({
      clockMode: 'demo', now: at(0, 10), settings: { ...state().settings, timeZone: zone }, events: [], recommendations: [], activeFocus: null,
      tasks: [task('a', { scheduledAt: at(0, 14), snoozedUntil: at(0, 11) }), task('b')],
    });
  });

  it('moves only that task and records the decision', () => {
    const other = state().tasks[1];
    const { rec, seen } = preview();
    expect(state().applyVoiceMove(rec, seen)).toBeNull();
    expect(state().tasks[0]).toMatchObject({ scheduledAt: at(1, 15), updatedAt: at(0, 10) });
    expect(state().tasks[0]!.snoozedUntil).toBeUndefined();
    expect(state().tasks[1]).toBe(other);
    expect(state().recommendations).toEqual([{ ...rec, decision: 'approved', decidedAt: at(0, 10) }]);
  });

  const refused = (change: () => void, result: 'changed' | 'taken') => {
    const { rec, seen } = preview();
    change();
    const { tasks, recommendations } = state();
    expect(state().applyVoiceMove(rec, seen)).toBe(result);
    expect(state().tasks).toBe(tasks);
    expect(state().recommendations).toBe(recommendations);
  };
  const patch = (p: Partial<Task>) => () => useStore.setState({ tasks: state().tasks.map(t => (t.id === 'a' ? { ...t, ...p } : t)) });

  it('writes nothing when the task was edited', () => refused(patch({ updatedAt: at(0, 9) }), 'changed'));
  it('writes nothing when the length changed', () => refused(patch({ estimateMin: 60 }), 'changed'));
  it('writes nothing when the task was finished', () => refused(patch({ status: 'done' }), 'changed'));
  it('writes nothing when the task was deleted', () => refused(() => useStore.setState({ tasks: state().tasks.slice(1) }), 'changed'));
  it('writes nothing once midnight has passed', () => refused(() => useStore.setState({ now: at(1, 0, 5) }), 'changed'));
  it('writes nothing when a focus session opened on the task', () => refused(() => useStore.setState({
    activeFocus: { taskId: 'a', startedAt: at(0, 10), plannedMin: 30, activeMs: 0, runningSince: at(0, 10), interruptions: 0, capacityAtStart: 70 },
  }), 'changed'));
  it('writes nothing when an event now covers the slot', () => refused(
    () => useStore.setState({ events: [{ id: 'e', title: 'Sync', start: at(1, 15), end: at(1, 16), source: 'device_calendar', kind: 'meeting' }] }), 'taken'));
  it('writes nothing when another task now holds the slot', () => refused(
    () => useStore.setState({ tasks: [...state().tasks, task('c', { scheduledAt: at(1, 15) })] }), 'taken'));
  it('writes nothing when the time has passed', () => {
    const { rec, seen } = preview(at(0, 11));
    useStore.setState({ now: at(0, 12) });
    const { tasks } = state();
    expect(state().applyVoiceMove(rec, seen)).toBe('taken');
    expect(state().tasks).toBe(tasks);
  });

  it('undoes exactly, keeping tasks added meanwhile', () => {
    const original = state().tasks[0];
    const { rec, seen } = preview();
    state().applyVoiceMove(rec, seen);
    state().addTask(task('new'));
    expect(undo()).toBeNull();
    expect(state().tasks.find(t => t.id === 'a')).toEqual(original);
    expect(state().tasks.map(t => t.id)).toEqual(['new', 'a', 'b']);
    expect(state().recommendations[0]!.decision).toBe('undone');
  });

  it('can be redone and undone again from the history', () => {
    const original = state().tasks[0];
    const { rec, seen } = preview();
    state().applyVoiceMove(rec, seen);
    undo();
    state().decideRecommendation({ ...rec, decision: 'undone' }, 'approved');
    expect(state().tasks[0]!.scheduledAt).toBe(at(1, 15));
    expect(undo()).toBeNull();
    expect(state().tasks[0]).toEqual(original);
  });

  it('ignores a second undo', () => {
    const { rec, seen } = preview();
    state().applyVoiceMove(rec, seen);
    undo();
    const { tasks } = state();
    undo();
    expect(state().tasks).toBe(tasks);
  });

  it('keeps a later edit on undo and says so', () => {
    const { rec, seen } = preview();
    state().applyVoiceMove(rec, seen);
    patch({ title: 'Renamed' })();
    expect(undo()).toBe('edited');
    expect(state().tasks[0]).toMatchObject({ title: 'Renamed', scheduledAt: at(0, 14), snoozedUntil: at(0, 11) });
    expect(state().recommendations[0]!.decision).toBe('undone');
  });

  it('writes nothing on undo when the task was timed again since, and says so', () => {
    const { rec, seen } = preview();
    state().applyVoiceMove(rec, seen);
    patch({ scheduledAt: at(1, 17) })();
    const { tasks, recommendations } = state();
    expect(undo()).toBe('kept');
    expect(state().tasks).toBe(tasks);
    expect(state().recommendations).toBe(recommendations);
  });
});
