import { describe, expect, it } from 'vitest';
import { demoWorld } from '@parabolic/fixtures';
import { constantCapacity, overlaps, planDays, type EngineInput } from '@parabolic/scheduler';
import { DEFAULT_SETTINGS, MINUTE, addDays, atMinuteOfDay, type FixedEvent, type Task } from '@parabolic/shared';
import { rng } from '../../../packages/scheduler/test/helpers';
import { draftLine, movedLine, openings, saidNothing, voicePreview, voiceTargets, whyNotMovable, type VoicePreview, type VoiceWorld } from '../src/state/voice-action';
import { useStore } from '../src/state/store';

const tz = 'Europe/Rome';
/** Tuesday 20 Oct 2026, 10:00 in Rome. */
const DAY = atMinuteOfDay(Date.UTC(2026, 9, 20, 10), 0, tz);
const at = (days: number, h: number, m = 0) => atMinuteOfDay(addDays(DAY, days, tz), h * 60 + m, tz);
const NOW = at(0, 10);

function task(id: string, title: string, patch: Partial<Task> = {}): Task {
  return {
    id, title, projectId: 'p', importance: 50, urgency: 50, estimateMin: 30, baseEstimateMin: 30, demand: 'medium', kind: 'admin',
    dependsOn: [], status: 'todo', steps: [], skipCount: 0, createdAt: DAY, updatedAt: DAY, ...patch,
  };
}
const event = (id: string, title: string, start: number, end: number): FixedEvent => ({ id, title, start, end, source: 'device_calendar', kind: 'meeting' });

function world(tasks: Task[], patch: { events?: FixedEvent[]; now?: number; focus?: string } = {}): VoiceWorld {
  const input: EngineInput = {
    now: patch.now ?? NOW, settings: { ...DEFAULT_SETTINGS, timeZone: tz }, tasks, events: patch.events ?? [], capacity: constantCapacity(70),
  };
  const activeFocus = patch.focus
    ? { taskId: patch.focus, startedAt: NOW, plannedMin: 30, activeMs: 0, runningSince: NOW, interruptions: 0, capacityAtStart: 70 }
    : null;
  return { input, todayPlan: planDays(input, 1)[0] ?? [], activeFocus };
}

function expectKind<K extends VoicePreview['kind']>(p: VoicePreview, kind: K): Extract<VoicePreview, { kind: K }> {
  expect(p.kind, JSON.stringify(p)).toBe(kind);
  return p as Extract<VoicePreview, { kind: K }>;
}

const report = (patch: Partial<Task> = {}) => task('r', 'Write report', { scheduledAt: at(0, 14), ...patch });
const say = (text: string, w: VoiceWorld, chosen?: { taskId?: string; start?: number }) => voicePreview(text, 'en', w, chosen);

describe('voice preview', () => {
  it('previews a move to a free exact time', () => {
    const p = expectKind(say('move write report to tomorrow at 15:00', world([report()])), 'move');
    expect(p.before).toBe('Today 14:00');
    expect(p.after).toBe('Tomorrow 15:00–15:30');
    expect(p.carry).toBe(false);
    expect(p.rec.proposedStart).toBe(at(1, 15));
    expect(p.rec.reason).toBe('You asked to move it to tomorrow at 15:00.');
    expect(p.seen).toEqual({ updatedAt: DAY, scheduledAt: at(0, 14), estimateMin: 30 });
    expect(p.notes).toEqual([]);
  });

  it('says a task has no time yet', () => {
    const p = expectKind(say('move write report to tomorrow at 15:00', world([task('r', 'Write report')])), 'move');
    expect(p.before).toBe('No time yet');
  });

  it('asks for a choice when the time is taken, naming what is there', () => {
    const w = world([report()], { events: [event('c', 'Client call', at(1, 15), at(1, 16))] });
    const p = expectKind(say('move write report to tomorrow at 15:00', w), 'times');
    expect(p.why).toContain('Client call');
    expect(p.options.length).toBeGreaterThan(0);
    expect(p.options.length).toBeLessThanOrEqual(3);
    for (const s of p.options) {
      expect(s).toBeGreaterThanOrEqual(at(1, 0));
      expect(s).toBeLessThan(at(2, 0));
    }
  });

  it('asks for a choice when the time is outside the workday', () => {
    const p = expectKind(say('move write report to tomorrow at 23:00', world([report()])), 'times');
    expect(p.why).toContain('workday');
  });

  it('never moves to a time today that has passed', () => {
    const p = expectKind(say('move write report to today at 9:00', world([report()])), 'times');
    expect(p.why).toContain('passed');
    for (const s of p.options) expect(s).toBeGreaterThanOrEqual(NOW);
  });

  it('takes a picked opening, and asks again when it no longer fits', () => {
    const w = world([report()], { events: [event('c', 'Client call', at(1, 15), at(1, 16))] });
    const times = expectKind(say('move write report to tomorrow at 15:00', w), 'times');
    const start = times.options[0]!;
    const p = expectKind(say('move write report to tomorrow at 15:00', w, { taskId: 'r', start }), 'move');
    expect(p.rec.proposedStart).toBe(start);
    expectKind(say('move write report to tomorrow at 15:00', w, { taskId: 'r', start: at(1, 15) }), 'times');
  });

  it('keeps the time of day when only a day is named', () => {
    const p = expectKind(say('move write report to tomorrow', world([report()])), 'move');
    expect(p.rec.proposedStart).toBe(at(1, 14));
  });

  it('offers the nearest opening when the kept time of day is taken', () => {
    const w = world([report()], { events: [event('c', 'Client call', at(1, 14), at(1, 15))] });
    const p = expectKind(say('move write report to tomorrow', w), 'move');
    expect(p.rec.proposedStart).toBe(at(1, 13, 30));
    expect(p.notes.join(' ')).toContain('nearest opening');
  });

  it('gives no options for a full day', () => {
    const w = world([report()], { events: [event('c', 'Offsite', at(1, 0), at(2, 0))] });
    expect(expectKind(say('move write report to tomorrow', w), 'times').options).toEqual([]);
  });

  it('offers the nearest opening for a part of the day', () => {
    const w = world([report()], { events: [event('c', 'Client call', at(1, 19), at(1, 20))] });
    const p = expectKind(say('move write report to tomorrow evening', w), 'move');
    expect(p.rec.proposedStart).toBe(at(1, 18, 30));
  });

  it('says a task is already at that time', () => {
    const p = expectKind(say('move write report to today at 14:00', world([report()])), 'problem');
    expect(p.detail).toContain('already');
  });

  it('keeps a fixed event where it is', () => {
    const w = world([report()], { events: [event('s', 'Stand-up', at(0, 12), at(0, 12, 30))] });
    const p = expectKind(say('move stand-up to tomorrow', w), 'problem');
    expect(p.detail).toBe('“Stand-up” is a fixed event, so it stays where it is.');
  });

  it('does not move or carry the task in the open focus session', () => {
    const w = world([report()], { focus: 'r' });
    expect(whyNotMovable(w.input.tasks[0]!, w)).toContain('focus session');
    expect(expectKind(say('move write report to tomorrow', w), 'problem').detail).toContain('focus session');
    expect(expectKind(say('carry write report to tomorrow', w), 'problem').detail).toContain('focus session');
    expect(expectKind(say('move write report to tomorrow', w, { taskId: 'r', start: at(1, 9) }), 'problem').detail).toContain('focus session');
  });

  it('asks which of two similar titles was meant', () => {
    const w = world([task('a', 'Write report draft'), task('b', 'Write report summary'), task('c', 'Buy milk')]);
    const p = expectKind(say('move write report to tomorrow', w), 'pick');
    expect(p.intent).toBe('move');
    expect(p.tasks.map(t => t.id).sort()).toEqual(['a', 'b']);
  });

  it('offers all of today’s tasks when nothing matches', () => {
    const w = world([task('a', 'Write report'), task('c', 'Buy milk')]);
    const p = expectKind(say('move xylophone lesson to tomorrow', w), 'pick');
    expect(p.tasks.map(t => t.id).sort()).toEqual(['a', 'c']);
  });

  it('says so when there is nothing planned today', () => {
    expectKind(say('move write report to tomorrow', world([])), 'problem');
  });

  it('never targets a done task or one planned only for a later day', () => {
    const w = world([task('d', 'Old report', { status: 'done' }), task('l', 'Later report', { scheduledAt: at(3, 9) }), task('m', 'Missed report', { scheduledAt: at(-1, 9) })]);
    expect(voiceTargets(w).map(t => t.id)).toEqual(['m']);
    expectKind(say('move later report to tomorrow', w, { taskId: 'l' }), 'pick');
  });

  it('never swaps a picked task that is gone for another', () => {
    const w = world([task('a', 'Write report')]);
    const p = expectKind(say('move write report to tomorrow', w, { taskId: 'gone' }), 'pick');
    expect(p.tasks.map(t => t.id)).toEqual(['a']);
    expectKind(say('move write report to tomorrow', world([]), { taskId: 'gone' }), 'problem');
  });

  it('notes a move past the deadline and a wait on another task', () => {
    const w = world([report({ deadline: at(0, 18), dependsOn: ['x'] }), task('x', 'Collect numbers')]);
    const p = expectKind(say('move write report to tomorrow at 15:00', w), 'move');
    expect(p.notes).toEqual(['This is after its deadline.', 'It waits on “Collect numbers”.']);
  });

  it('previews focus, noting another open session first', () => {
    const w = world([report(), task('m', 'Buy milk')], { focus: 'm' });
    const p = expectKind(say('start focus on write report', w), 'focus');
    expect(p.task.id).toBe('r');
    expect(p.before).toBe('Today 14:00');
    expect(p.after).toBe('Focus now, 30 min');
    expect(p.notes.join(' ')).toContain('“Buy milk”');
  });

  it('carries to tomorrow at the same time of day', () => {
    const p = expectKind(say('carry write report to tomorrow', world([report()])), 'move');
    expect(p.carry).toBe(true);
    expect(p.rec.proposedStart).toBe(at(1, 14));
    expect(p.rec.reason).toBe('You asked to move it to tomorrow.');
  });

  it('carries a task with no time to the first opening tomorrow', () => {
    const p = expectKind(say('carry write report to tomorrow', world([task('r', 'Write report')])), 'move');
    expect(p.rec.proposedStart).toBe(at(1, 8, 30));
  });

  it('keeps the local hour across the end of summer time', () => {
    const before = atMinuteOfDay(Date.UTC(2026, 9, 24, 10), 14 * 60, tz);
    const w = world([report({ scheduledAt: before })], { now: before - 4 * 60 * MINUTE });
    const p = expectKind(say('move write report to tomorrow', w), 'move');
    expect(p.rec.proposedStart).toBe(before + 25 * 60 * MINUTE);
    expect(p.after).toBe('Tomorrow 14:00–14:30');
  });

  it('passes capture and problems through without a task', () => {
    const w = world([report()]);
    expect(say('buy milk', w)).toMatchObject({ kind: 'capture', text: 'buy milk', draft: { title: 'Buy milk', minutes: 30, deadline: null } });
    expect(expectKind(say('delete write report', w), 'problem').title).toBeTruthy();
    expect(expectKind(say('mode write report to tomorrow', w), 'problem').meant).toBe('move write report to tomorrow');
  });
});

describe('applied voice moves', () => {
  it('never overlap a fixed event, over generated days', () => {
    const zones = ['Europe/Rome', 'America/New_York', 'Asia/Tokyo', 'Australia/Sydney'];
    const refs = [Date.UTC(2026, 9, 20, 10), Date.UTC(2026, 9, 25, 10), Date.UTC(2026, 2, 29, 10), Date.UTC(2026, 10, 1, 15)];
    const phrases = ['to tomorrow', 'to tomorrow at 11:00', 'to today at 16:00', 'to tomorrow evening', 'to today'];
    let applied = 0;
    for (let i = 0; i < 120; i++) {
      const r = rng(i + 1);
      const zone = zones[i % zones.length]!;
      const base = demoWorld(refs[i % refs.length]!, { timeZone: zone, clock: `${String(8 + Math.floor(r() * 10)).padStart(2, '0')}:05` });
      const events: FixedEvent[] = [];
      for (let d = 0; d < 2; d++) {
        const day = d ? addDays(base.day0, 1, zone) : base.day0;
        const n = Math.floor(r() * 7);
        for (let k = 0; k < n; k++) {
          const start = atMinuteOfDay(day, 7 * 60 + Math.floor(r() * 15 * 12) * 5, zone);
          events.push(event(`g${i}-${d}-${k}`, `Event ${k}`, start, start + (15 + Math.floor(r() * 12) * 10) * MINUTE));
        }
      }
      const input: EngineInput = { now: base.now, settings: { ...base.settings, timeZone: zone }, tasks: base.tasks, events, capacity: constantCapacity(70) };
      const w: VoiceWorld = { input, todayPlan: planDays(input, 1)[0] ?? [], activeFocus: null };
      for (const t of voiceTargets(w).slice(0, 3)) {
        const text = `move it ${phrases[Math.floor(r() * phrases.length)]!}`;
        let p = voicePreview(text, 'en', w, { taskId: t.id });
        if (p.kind === 'times' && p.options.length) p = voicePreview(text, 'en', w, { taskId: t.id, start: p.options[0]! });
        if (p.kind !== 'move') continue;
        useStore.setState({ clockMode: 'demo', now: input.now, settings: input.settings, tasks: input.tasks, events, activeFocus: null, recommendations: [] });
        if (useStore.getState().applyVoiceMove(p.rec, p.seen) !== null) continue;
        applied++;
        const moved = useStore.getState().tasks.find(x => x.id === t.id)!;
        const block = { start: moved.scheduledAt!, end: moved.scheduledAt! + moved.estimateMin * MINUTE };
        for (const e of events) expect(overlaps(block, e)).toBe(false);
      }
    }
    expect(applied).toBeGreaterThan(100);
  }, 30_000);
});

describe('what the sheet needs', () => {
  it('lists openings on a day other than where the task already is', () => {
    const w = world([report()], { events: [event('c', 'Client call', at(1, 15), at(1, 16))] });
    const found = openings(w.input.tasks[0]!, at(1, 15), w);
    expect(found.length).toBeGreaterThan(0);
    expect(found.length).toBeLessThanOrEqual(3);
    for (const s of found) {
      expect(s).toBeGreaterThanOrEqual(at(1, 0));
      expect(s).toBeLessThan(at(2, 0));
      expect(overlaps({ start: s, end: s + 30 * MINUTE }, { start: at(1, 15), end: at(1, 16) })).toBe(false);
    }
  });

  it('says when a new task would go, with what else was read', () => {
    const w = world([]);
    const draft = { title: 'Gym', minutes: 30, deadline: null, repeat: null, slot: { start: at(1, 10), end: at(1, 10, 30), reason: '' } };
    expect(draftLine(draft, w)).toBe('Task · Tomorrow 10:00–10:30');
    expect(draftLine({ ...draft, slot: null }, w)).toBe('Task · No time yet');
    expect(draftLine({ ...draft, repeat: { every: 'day' }, deadline: at(1, 17) }, w)).toBe('Task · Tomorrow 10:00–10:30 · every day · due tomorrow 17:00');
  });

  it('says where an approved task went', () => {
    const w = world([report()]);
    expect(movedLine(at(1, 15), w)).toBe('Moved to tomorrow 15:00. Fixed events untouched.');
    expect(movedLine(at(3, 9), w)).toBe('Moved to Friday 09:00. Fixed events untouched.');
  });
});

describe('what is not worth a card', () => {
  const c = { now: NOW, tz };

  it.each(['', '   ', '...', 'add'])('is “%s”', said => {
    expect(saidNothing(said, 'en', c)).toBe(true);
  });

  it.each(['buy milk.', 'add call Sam tomorrow', 'delete write report', 'move write report', 'mov write report to tomorrow'])('is not “%s”', said => {
    expect(saidNothing(said, 'en', c)).toBe(false);
  });

  it('reads Russian too', () => {
    expect(saidNothing('перенеси отчёт на завтра', 'ru', c)).toBe(false);
    expect(saidNothing('позвонить маме', 'ru', c)).toBe(false);
  });
});

describe('nothing is written without Approve or Add', () => {
  it.each([
    'buy milk', 'add call Sam tomorrow', 'move write report to tomorrow at 15:00', 'move write report to tomorrow',
    'start focus on write report', 'start focus', 'carry write report to tomorrow', 'delete write report', 'move nothing to tomorrow at 15:00',
    'mov write report to tomorrow', 'move write report to tomorrow and delete it', 'перенеси отчёт на завтра в три часа',
  ])('previewing “%s” writes nothing', text => {
    const w = world([report()]);
    useStore.setState({ tasks: w.input.tasks, events: [], recommendations: [], settings: w.input.settings, now: NOW });
    const before = useStore.getState();
    const lang = /[а-я]/i.test(text) ? 'ru' : 'en';
    voicePreview(text, lang, w);
    voicePreview(text, lang, w, { taskId: 'r', start: at(0, 16) });
    expect(useStore.getState()).toBe(before);
  });
});
