import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { fromWall, type FixedEvent } from '@parabolic/shared';
import { eventKind, readWindow, toFixedEvent, toFixedEvents, type DeviceEvent } from '../src/calendar/map';
import { useStore } from '../src/state/store';

const TZ = 'Europe/Rome';
const at = (h: number, m = 0) => new Date(fromWall(2026, 11, 2, h, m, TZ));
const ev = (extra: Partial<DeviceEvent> = {}): DeviceEvent => ({ id: 'e1', calendarId: 'work', title: 'Design review', startDate: at(10), endDate: at(11), allDay: false, ...extra });

describe('device events as protected time', () => {
  it('become fixed events from the device calendar', () => {
    expect(toFixedEvent(ev({ location: 'Room 4' }))).toEqual({
      id: `cal:e1:${at(10).getTime()}`, title: 'Design review', detail: 'Room 4', start: at(10).getTime(), end: at(11).getTime(),
      source: 'device_calendar', calendarId: 'work', kind: 'meeting',
    });
  });

  it('read ISO strings as well as dates', () => {
    expect(toFixedEvent(ev({ startDate: at(10).toISOString(), endDate: at(11).toISOString() }))?.start).toBe(at(10).getTime());
  });

  it('leave out cancelled, all-day and zero-length events', () => {
    expect(toFixedEvent(ev({ status: 'CANCELED' }))).toBeNull();
    expect(toFixedEvent(ev({ allDay: true }))).toBeNull();
    expect(toFixedEvent(ev({ endDate: at(10) }))).toBeNull();
    expect(toFixedEvent(ev({ startDate: 'not a date' }))).toBeNull();
  });

  it('keep each occurrence of a repeating event, once, in order', () => {
    const list = toFixedEvents([ev({ startDate: at(15), endDate: at(16) }), ev(), ev()]);
    expect(list.map(e => e.start)).toEqual([at(10).getTime(), at(15).getTime()]);
  });

  it('name untitled events "Busy"', () => {
    expect(toFixedEvent(ev({ title: '  ' }))?.title).toBe('Busy');
  });

  it('guess the kind from the title', () => {
    expect(eventKind('Daily standup')).toBe('meeting');
    expect(eventKind('1:1 with Sara')).toBe('meeting');
    expect(eventKind('Gym')).toBe('training');
    expect(eventKind('Dentist')).toBe('other');
  });

  it('read a week back and six weeks ahead, by local days across DST', () => {
    const now = fromWall(2026, 10, 20, 9, 0, TZ); // the clocks change on 25 Oct
    const w = readWindow(now, TZ);
    expect(w.start).toBe(fromWall(2026, 10, 13, 0, 0, TZ));
    expect(w.end).toBe(fromWall(2026, 12, 1, 0, 0, TZ));
  });
});

describe('calendar events in the store', () => {
  beforeEach(() => { useStore.getState().reset(); useStore.setState({ demo: false, events: [] }); });
  const own: FixedEvent = { id: 'mine', title: 'Gym', start: 1, end: 2, source: 'parabolic', kind: 'training' };
  const cal = toFixedEvent(ev())!;

  it('replace the last read and keep blocks made in Parabolic', () => {
    useStore.getState().addEvent(own);
    useStore.getState().setCalendarEvents([cal]);
    useStore.getState().setCalendarEvents([cal]);
    expect(useStore.getState().events).toEqual([own, cal]);
    useStore.getState().setCalendarEvents([]);
    expect(useStore.getState().events).toEqual([own]);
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
