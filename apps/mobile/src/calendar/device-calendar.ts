/**
 * `CalendarProvider` over expo-calendar's read functions. Read-only by design: only the `legacy` entry's getters are
 * imported, never the event objects of the default entry (they carry update and delete). `test/calendar.test.ts`
 * fails if any write call appears in the app.
 */
import { Platform } from 'react-native';
import {
  EntityTypes, getAttendeesForEventAsync, getCalendarPermissionsAsync, getCalendarsAsync, getEventAsync, getEventsAsync,
  openEventInCalendar, openEventInCalendarAsync, requestCalendarPermissionsAsync, type PermissionResponse,
} from 'expo-calendar/legacy';
import type { CalendarInfo, CalendarProvider, FixedEvent, Id, PermissionState, TimeRange } from '@parabolic/shared';
import { useStore } from '@/state/store';
import { toDayLabels, toFixedEvents } from './map';
import { deviceRef, toEventDetail, type EventDetail } from './details';

function state(p: PermissionResponse): PermissionState {
  if (p.granted) return 'granted';
  if (p.status === 'denied') return 'denied';
  return 'not_determined';
}

/** `tz` gives the zone all-day events are placed in (the person's settings). */
export interface DeviceCalendar extends CalendarProvider {
  read(range: TimeRange, calendarIds: Id[]): Promise<{ events: FixedEvent[]; labels: FixedEvent[] }>;
}

export const createDeviceCalendar = (tz: () => string): DeviceCalendar => ({
  id: 'device_calendar',
  async permission() {
    if (Platform.OS === 'web') return 'restricted';
    return state(await getCalendarPermissionsAsync());
  },
  async requestPermission() {
    if (Platform.OS === 'web') return 'restricted';
    return state(await requestCalendarPermissionsAsync());
  },
  async listCalendars(): Promise<CalendarInfo[]> {
    const all = await getCalendarsAsync(EntityTypes.EVENT);
    return all
      .filter(c => c.isVisible !== false)
      .map(c => ({ id: c.id, title: c.title, color: c.color, accountName: c.source?.name ?? c.ownerAccount, enabled: true }))
      .sort((a, b) => (a.accountName ?? '').localeCompare(b.accountName ?? '') || a.title.localeCompare(b.title));
  },
  async events(range, calendarIds) {
    return (await this.read(range, calendarIds)).events;
  },
  /** One read giving both the protected time and the day labels. */
  async read(range, calendarIds) {
    if (!calendarIds.length) return { events: [], labels: [] };
    const raw = (await getEventsAsync(calendarIds, new Date(range.start), new Date(range.end))).map(e => ({
      id: e.id, calendarId: e.calendarId, title: e.title, startDate: e.startDate, endDate: e.endDate, allDay: e.allDay, status: e.status,
      availability: e.availability, location: e.location,
    }));
    return { events: toFixedEvents(raw, tz()), labels: toDayLabels(raw, tz()) };
  },
});

export const deviceCalendar = createDeviceCalendar(() => useStore.getState().settings.timeZone);

/**
 * Everything the phone's calendar knows about one event, read when its sheet opens and not kept. `fixedId` is the
 * `FixedEvent` id, which names the occurrence of a repeating event. Null for events made in Parabolic, or when the
 * event is gone or calendar access was taken away.
 */
export async function readEventDetail(fixedId: string, tz: string, fmtDate: (d: Date) => string): Promise<EventDetail | null> {
  const ref = deviceRef(fixedId);
  if (!ref || Platform.OS === 'web') return null;
  if ((await deviceCalendar.permission()) !== 'granted') return null;
  const at = { instanceStartDate: new Date(ref.start) };
  const event = await getEventAsync(ref.id, at).catch(() => null);
  if (!event) return null;
  const [attendees, calendars] = await Promise.all([
    getAttendeesForEventAsync(ref.id, at).catch(() => []),
    deviceCalendar.listCalendars().catch(() => []),
  ]);
  const cal = calendars.find(c => c.id === event.calendarId);
  return toEventDetail({
    event, attendees, tz, fmtDate,
    calendar: cal ? { title: cal.title, ...(cal.color ? { color: cal.color } : {}), ...(cal.accountName ? { accountName: cal.accountName } : {}) } : null,
  });
}

/** Shows the event in the phone's own calendar app (Google Calendar, Samsung Calendar…), where it can be changed. */
export async function openInCalendarApp(fixedId: string): Promise<boolean> {
  const ref = deviceRef(fixedId);
  if (!ref) return false;
  if (Platform.OS === 'android') { openEventInCalendar(ref.id); return true; }
  if (Platform.OS === 'ios') { await openEventInCalendarAsync({ id: ref.id, instanceStartDate: new Date(ref.start) }); return true; }
  return false;
}
