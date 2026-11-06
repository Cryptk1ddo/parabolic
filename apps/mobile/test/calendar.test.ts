import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { fromWall, type FixedEvent } from '@parabolic/shared';
import { calendarKnownFrom, eventKind, readWindow, toDayLabels, toFixedEvent, toFixedEvents, type DeviceEvent } from '../src/calendar/map';
import { useStore } from '../src/state/store';

const TZ = 'Europe/Rome';
const at = (h: number, m = 0) => new Date(fromWall(2026, 11, 2, h, m, TZ));
const ev = (extra: Partial<DeviceEvent> = {}): DeviceEvent => ({ id: 'e1', calendarId: 'work', title: 'Design review', startDate: at(10), endDate: at(11), allDay: false, ...extra });

describe('device events as protected time', () => {
  it('become fixed events from the device calendar', () => {
    expect(toFixedEvent(ev({ location: 'Room 4' }), TZ)).toEqual({
      id: `cal:e1:${at(10).getTime()}`, title: 'Design review', detail: 'Room 4', start: at(10).getTime(), end: at(11).getTime(),
      source: 'device_calendar', calendarId: 'work', kind: 'meeting',
    });
  });

  it('read ISO strings as well as dates', () => {
    expect(toFixedEvent(ev({ startDate: at(10).toISOString(), endDate: at(11).toISOString() }), TZ)?.start).toBe(at(10).getTime());
  });

  it('leave out cancelled, all-day and zero-length events', () => {
    expect(toFixedEvent(ev({ status: 'CANCELED' }), TZ)).toBeNull();
    expect(toFixedEvent(ev({ allDay: true }), TZ)).toBeNull(); // not marked busy: a birthday or a holiday
    expect(toFixedEvent(ev({ endDate: at(10) }), TZ)).toBeNull();
    expect(toFixedEvent(ev({ startDate: 'not a date' }), TZ)).toBeNull();
  });

  it('keep each occurrence of a repeating event, once, in order', () => {
    const list = toFixedEvents([ev({ startDate: at(15), endDate: at(16) }), ev(), ev()], TZ);
    expect(list.map(e => e.start)).toEqual([at(10).getTime(), at(15).getTime()]);
  });

  it('block each local day of a busy all-day event, read from its UTC calendar date', () => {
    // Android: an all-day event from 2 to 3 November is stored as 2 Nov 00:00 UTC to 4 Nov 00:00 UTC.
    const ooo = toFixedEvent(ev({ title: 'Out of office', allDay: true, availability: 'busy', startDate: '2026-11-02T00:00:00.000Z', endDate: '2026-11-04T00:00:00.000Z' }), TZ);
    expect(ooo).toMatchObject({ start: fromWall(2026, 11, 2, 0, 0, TZ), end: fromWall(2026, 11, 4, 0, 0, TZ), allDay: true, kind: 'other' });
    // In New York the same stored dates still mean 2 and 3 November, not 1 and 2.
    const ny = toFixedEvent(ev({ allDay: true, availability: 'busy', startDate: '2026-11-02T00:00:00.000Z', endDate: '2026-11-04T00:00:00.000Z' }), 'America/New_York');
    expect(ny).toMatchObject({ start: fromWall(2026, 11, 2, 0, 0, 'America/New_York'), end: fromWall(2026, 11, 4, 0, 0, 'America/New_York') });
  });

  it('keep free all-day events as day labels, never as protected time', () => {
    const birthday = ev({ id: 'b', title: 'Ana’s birthday', allDay: true, availability: 'free', startDate: '2026-11-02T00:00:00.000Z', endDate: '2026-11-03T00:00:00.000Z' });
    const ooo = ev({ id: 'o', title: 'Out of office', allDay: true, availability: 'busy', startDate: '2026-11-02T00:00:00.000Z', endDate: '2026-11-03T00:00:00.000Z' });
    const meeting = ev();
    expect(toFixedEvents([birthday, ooo, meeting], TZ).map(e => e.title)).toEqual(['Out of office', 'Design review']);
    expect(toDayLabels([birthday, ooo, meeting, birthday], TZ)).toEqual([
      { id: `label:b:${fromWall(2026, 11, 2, 0, 0, TZ)}`, title: 'Ana’s birthday', start: fromWall(2026, 11, 2, 0, 0, TZ), end: fromWall(2026, 11, 3, 0, 0, TZ), source: 'device_calendar', calendarId: 'work', kind: 'other', allDay: true },
    ]);
  });

  it('cover a whole 25-hour day when an all-day event falls on the clock change', () => {
    const e = toFixedEvent(ev({ allDay: true, availability: 'busy', startDate: '2026-10-25T00:00:00.000Z', endDate: '2026-10-26T00:00:00.000Z' }), TZ)!;
    expect(e.end - e.start).toBe(25 * 3600_000);
  });

  it('read an inclusive end as covering its last day', () => {
    const e = toFixedEvent(ev({ allDay: true, availability: 'busy', startDate: '2026-11-02T00:00:00.000Z', endDate: '2026-11-02T23:59:59.000Z' }), TZ)!;
    expect(e.end).toBe(fromWall(2026, 11, 3, 0, 0, TZ));
  });

  it('name untitled events "Busy"', () => {
    expect(toFixedEvent(ev({ title: '  ' }), TZ)?.title).toBe('Busy');
  });

  it('guess the kind from the title', () => {
    expect(eventKind('Daily standup')).toBe('meeting');
    expect(eventKind('1:1 with Sara')).toBe('meeting');
    expect(eventKind('Gym')).toBe('training');
    expect(eventKind('Dentist')).toBe('other');
  });

  it('read 60 days back and to the end of next quarter, by local days across DST', () => {
    const now = fromWall(2026, 10, 20, 9, 0, TZ); // the clocks change on 25 Oct
    const w = readWindow(now, TZ);
    expect(w.start).toBe(fromWall(2026, 8, 21, 0, 0, TZ));
    expect(w.end).toBe(fromWall(2027, 4, 1, 0, 0, TZ));
    expect(readWindow(fromWall(2026, 12, 31, 23, 0, TZ), TZ).end).toBe(fromWall(2027, 4, 1, 0, 0, TZ));
  });
});

describe('what the calendar covers', () => {
  const now = fromWall(2026, 10, 20, 9, 0, TZ);
  it('starts where the read starts, only when a calendar is connected and has loaded', () => {
    expect(calendarKnownFrom({ calendarIds: ['work'], calendarLoadedAt: now, now, tz: TZ })).toBe(readWindow(now, TZ).start);
    expect(calendarKnownFrom({ calendarIds: [], calendarLoadedAt: now, now, tz: TZ })).toBeNull();
    expect(calendarKnownFrom({ calendarIds: null, calendarLoadedAt: now, now, tz: TZ })).toBeNull();
    expect(calendarKnownFrom({ calendarIds: ['work'], calendarLoadedAt: null, now, tz: TZ })).toBeNull();
  });
});

describe('calendar events in the store', () => {
  beforeEach(() => { useStore.getState().reset(); useStore.setState({ demo: false, events: [] }); });
  const own: FixedEvent = { id: 'mine', title: 'Gym', start: 1, end: 2, source: 'parabolic', kind: 'training' };
  const cal = toFixedEvent(ev(), TZ)!;

  it('replace the last read and keep blocks made in Parabolic', () => {
    useStore.getState().addEvent(own);
    useStore.getState().setCalendarEvents([cal]);
    useStore.getState().setCalendarEvents([cal]);
    expect(useStore.getState().events).toEqual([own, cal]);
    useStore.getState().setCalendarEvents([]);
    expect(useStore.getState().events).toEqual([own]);
  });

  it('leave the store untouched when a read finds nothing new, so the plan is not rebuilt', () => {
    const label = { ...cal, id: 'label:x', allDay: true };
    useStore.getState().setCalendarEvents([cal], [label]);
    const { events, dayLabels } = useStore.getState();
    useStore.getState().setCalendarEvents([{ ...cal }], [{ ...label }]);
    expect(useStore.getState().events).toBe(events);
    expect(useStore.getState().dayLabels).toBe(dayLabels);
    useStore.getState().setCalendarEvents([{ ...cal, title: 'Moved' }], [label]);
    expect(useStore.getState().events).not.toBe(events);
    expect(useStore.getState().dayLabels).toBe(dayLabels);
  });

  it('keep day labels apart from the events the planner sees', () => {
    const label = { ...cal, id: 'label:x', allDay: true };
    useStore.getState().setCalendarEvents([cal], [label]);
    expect(useStore.getState().events).toEqual([cal]);
    expect(useStore.getState().dayLabels).toEqual([label]);
  });

  it('are ignored in demo mode', () => {
    useStore.setState({ demo: true });
    const before = useStore.getState().events;
    useStore.getState().setCalendarEvents([cal]);
    expect(useStore.getState().events).toBe(before);
  });
});

describe('read-only calendar', () => {
  const files = (dir: string): string[] => readdirSync(dir).flatMap(f => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : /\.(ts|tsx)$/.test(p) ? [p] : [];
  });
  const src = [join(__dirname, '../src'), join(__dirname, '../../../packages')].flatMap(d => files(d)).filter(f => !f.includes('node_modules'));

  it('has no code that writes to a calendar', () => {
    const writes = /\b(createEventAsync|updateEventAsync|deleteEventAsync|createCalendarAsync|updateCalendarAsync|deleteCalendarAsync|createAttendeeAsync|createEvent|\.update\(|\.delete\(\))/;
    const hits = src.filter(f => /expo-calendar/.test(readFileSync(f, 'utf8'))).filter(f => writes.test(readFileSync(f, 'utf8')));
    expect(hits).toEqual([]);
    expect(src.some(f => /from 'expo-calendar'/.test(readFileSync(f, 'utf8')))).toBe(false);
    expect(src.flatMap(f => readFileSync(f, 'utf8').match(/\b(createEventAsync|updateEventAsync|deleteEventAsync)\b/g) ?? [])).toEqual([]);
  });

  it('blocks the Android write permission', () => {
    const app = JSON.parse(readFileSync(join(__dirname, '../app.json'), 'utf8'));
    expect(app.expo.android.blockedPermissions).toContain('android.permission.WRITE_CALENDAR');
  });
});

describe('read-only health', () => {
  const files = (dir: string): string[] => readdirSync(dir).flatMap(f => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : /\.(ts|tsx)$/.test(p) ? [p] : [];
  });

  it('never writes to or deletes from Health Connect', () => {
    const src = files(join(__dirname, '../src'));
    const writes = /\b(insertRecords|deleteRecordsByUuids|deleteRecordsByTimeRange)\b/;
    expect(src.filter(f => writes.test(readFileSync(f, 'utf8')))).toEqual([]);
    const app = JSON.parse(readFileSync(join(__dirname, '../app.json'), 'utf8'));
    const perms: string[] = app.expo.android.permissions ?? [];
    expect(perms.filter(p => p.includes('.health.') && !p.includes('.health.READ_'))).toEqual([]);
  });
});

describe('health and check-ins stay on the phone', () => {
  it('turns off Android cloud backup of app data', () => {
    const app = JSON.parse(readFileSync(join(__dirname, '../app.json'), 'utf8'));
    expect(app.expo.android.allowBackup).toBe(false);
  });
});
