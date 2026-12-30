import { describe, expect, it } from 'vitest';
import { constantCapacity, planDays, type EngineInput } from '@parabolic/scheduler';
import { DEFAULT_SETTINGS, addDays, atMinuteOfDay, type FixedEvent, type Task } from '@parabolic/shared';
import { voicePreview, type VoiceLang, type VoiceWorld } from '../src/state/voice-action';
import { CHANGED, replyView } from '../src/state/voice-reply';

const tz = 'Europe/Rome';
/** Tuesday 20 Oct 2026, 10:00 in Rome. */
const DAY = atMinuteOfDay(Date.UTC(2026, 9, 20, 10), 0, tz);
const at = (days: number, h: number, m = 0) => atMinuteOfDay(addDays(DAY, days, tz), h * 60 + m, tz);
const task = (id: string, title: string, patch: Partial<Task> = {}): Task => ({
  id, title, projectId: 'p', importance: 50, urgency: 50, estimateMin: 30, baseEstimateMin: 30, demand: 'medium', kind: 'admin',
  dependsOn: [], status: 'todo', steps: [], skipCount: 0, createdAt: DAY, updatedAt: DAY, scheduledAt: at(0, 14), ...patch,
});
const report = task('r', 'Write report');
const otchet = task('o', 'Написать отчёт');

function world(tasks: Task[] = [report, otchet], events: FixedEvent[] = []): VoiceWorld {
  const input: EngineInput = { now: at(0, 10), settings: { ...DEFAULT_SETTINGS, timeZone: tz }, tasks, events, capacity: constantCapacity(70) };
  return { input, todayPlan: planDays(input, 1)[0] ?? [], activeFocus: null };
}
const CALM = { stale: false, check: false };
const view = (said: string, lang: VoiceLang = 'en', w = world(), o = CALM) => {
  const p = voicePreview(said, lang, w);
  return { p, v: replyView(p, w, o) };
};

describe('the reply view', () => {
  it.each<[VoiceLang, string, string]>([
    ['en', 'buy milk tomorrow at 10:00', 'Buy milk'],
    ['ru', 'купить молоко завтра в 10:00', 'Купить молоко'],
  ])('offers a new task, with its reason (%s)', (lang, said, name) => {
    const { p, v } = view(said, lang);
    expect(p.kind).toBe('capture');
    expect(v).toMatchObject({ canApply: true, applyLabel: 'Add task', adjust: 'capture', message: '1 change ready' });
    expect(v.rows).toEqual([expect.objectContaining({ title: name, tag: 'NEW', subtitle: expect.stringContaining('Tomorrow 10:00–10:30') })]);
    expect(v.note).toBe(p.kind === 'capture' ? p.draft?.slot?.reason : '');
  });

  it.each<VoiceLang>(['en', 'ru'])('offers only capture for a title too short (%s)', lang => {
    const { v } = view(lang === 'en' ? 'a' : 'я', lang);
    expect(v).toEqual({ rows: [], message: 'Nothing changed', note: 'This is too short for a task title. Finish it in capture.', canApply: false, adjust: 'capture' });
  });

  it.each<[VoiceLang, string, string]>([
    ['en', 'move write report to tomorrow at 15:00', 'Write report'],
    ['ru', 'перенеси написать отчёт на завтра в 15:00', 'Написать отчёт'],
  ])('shows a move as before and after (%s)', (lang, said, name) => {
    const { p, v } = view(said, lang);
    expect(v).toMatchObject({ canApply: true, applyLabel: 'Approve move', adjust: 'card' });
    expect(v.rows).toEqual([expect.objectContaining({ title: name, tag: 'MOVE', subtitle: 'Today 14:00 → Tomorrow 15:00–15:30' })]);
    expect(p.kind === 'move' && v.note).toBe(p.kind === 'move' ? p.rec.reason : '');
  });

  it('names a carry', () => {
    expect(view('carry write report to tomorrow').v.rows[0]?.tag).toBe('CARRY');
  });

  it.each<[VoiceLang, string]>([['en', 'start focus on write report'], ['ru', 'начни фокус на написать отчёт']])('offers focus (%s)', (lang, said) => {
    const { v } = view(said, lang);
    expect(v).toMatchObject({ canApply: true, applyLabel: 'Start focus', adjust: 'card' });
    expect(v.rows[0]?.tag).toBe('FOCUS');
    expect(v.note).toContain('Nothing is saved until the session starts.');
  });

  it.each<[VoiceLang, string]>([
    ['en', 'move xylophone lesson to tomorrow'],
    ['ru', 'перенеси урок ксилофона на завтра'],
  ])('offers three of five tasks and says how many there are (%s)', (lang, said) => {
    const five = ['a', 'b', 'c', 'd', 'e'].map(id => task(id, `Write report ${id}${id}${id}`));
    const { p, v } = view(said, lang, world(five));
    expect(v.message).toBe('Choose a task');
    expect(v.canApply).toBe(false);
    expect(v.rows.map(r => r.pick)).toEqual([{ taskId: 'a' }, { taskId: 'b' }, { taskId: 'c' }]);
    expect(v.rows[0]?.subtitle).toBe('Today 14:00');
    expect(v.note).toBe(p.kind === 'pick' ? `${p.why} Adjust shows all 5.` : '');
  });

  it.each<[VoiceLang, string]>([
    ['en', 'move write report to tomorrow at 15:00'],
    ['ru', 'перенеси написать отчёт на завтра в 15:00'],
  ])('offers other times when the one named is taken, and explains when there are none (%s)', (lang, said) => {
    const event = (start: number, end: number): FixedEvent => ({ id: 'c', title: 'Client call', start, end, source: 'device_calendar', kind: 'meeting' });
    const some = view(said, lang, world(undefined, [event(at(1, 15), at(1, 16))]));
    expect(some.v.message).toBe('Choose a time');
    expect(some.v.canApply).toBe(false);
    expect(some.v.rows.length).toBeGreaterThan(0);
    expect(some.v.rows.length).toBeLessThanOrEqual(3);
    expect(some.v.rows[0]?.pick).toHaveProperty('start');
    expect(some.v.rows[0]?.title).toMatch(/^Tomorrow \d\d:\d\d$/);
    const none = view(said, lang, world(undefined, [event(at(1, 0), at(2, 0))]));
    expect(none.v.rows).toEqual([]);
    expect(none.v.note).toContain('No opening that day fits');
  });

  it.each<[VoiceLang, string]>([['en', 'delete write report'], ['ru', 'удали написать отчёт']])('cannot delete (%s)', (lang, said) => {
    const { v } = view(said, lang);
    expect(v.canApply).toBe(false);
    expect(v.applyLabel).toBeUndefined();
    expect(v.rows.filter(r => r.tag)).toEqual([]);
    expect(v.message).toBe('Voice can’t delete');
    expect(v.note).toBe('Open the task to delete it.');
  });

  it('puts the meant words in the field, and applies nothing', () => {
    const { v } = view('mov write report to tomorrow at 15:00');
    expect(v.rows).toEqual([expect.objectContaining({ pick: { text: 'move write report to tomorrow at 15:00' }, title: 'Did you mean “move write report to tomorrow at 15:00”?' })]);
    expect(v.canApply).toBe(false);
  });

  it('says what changed and what to check before the reason', () => {
    const lines = view('move write report to tomorrow at 15:00', 'en', world(), { stale: true, check: true }).v.note.split('\n');
    expect(lines).toEqual([CHANGED, 'Check this text.', 'You asked to move it to tomorrow at 15:00.']);
  });
});
