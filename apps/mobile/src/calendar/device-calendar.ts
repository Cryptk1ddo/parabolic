/**
 * `CalendarProvider` over expo-calendar's read functions. Read-only by design: only the `legacy` entry's getters are
 * imported, never the event objects of the default entry (they carry update and delete). `test/calendar.test.ts`
 * fails if any write call appears in the app.
 */
import { Platform } from 'react-native';
import {
  EntityTypes, getCalendarPermissionsAsync, getCalendarsAsync, getEventsAsync, requestCalendarPermissionsAsync, type PermissionResponse,
} from 'expo-calendar/legacy';
import type { CalendarInfo, CalendarProvider, FixedEvent, Id, PermissionState, TimeRange } from '@parabolic/shared';
import { useStore } from '@/state/store';
import { toDayLabels, toFixedEvents } from './map';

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
