/**
 * One read of the chosen device calendars into the store. Takes the device so a test can stand in for it.
 * `calendarReadAt` is set whether the read worked or not (the daily record only needs it to have finished);
 * `calendarLoadedAt` is set only when events were loaded, so a denied or failed read never makes days look empty.
 */
import { useStore } from '../state/store';
import { readWindow } from './map';
import type { DeviceCalendar } from './device-calendar';

export async function readCalendar(device: Pick<DeviceCalendar, 'permission' | 'listCalendars' | 'read'>): Promise<void> {
  const s = useStore.getState();
  if (s.demo || s.storage === 'loading' || s.storage === 'blocked') return;
  const startedAt = Date.now();
  let loadedAt: number | null = null;
  try {
    if ((await device.permission()) !== 'granted') return;
    let ids = s.calendarIds;
    if (ids == null) {
      // First read after access was given: every visible calendar counts until the person turns some off.
      ids = (await device.listCalendars()).map(c => c.id);
      useStore.getState().setCalendarIds(ids);
    }
    const { events, labels } = await device.read(readWindow(Date.now(), s.settings.timeZone), ids);
    useStore.getState().setCalendarEvents(events, labels);
    loadedAt = Date.now();
  } finally {
    // Done whether it worked, failed or there is no permission; only a read that worked counts as loaded.
    useStore.getState().markCalendarLoaded(loadedAt);
    useStore.getState().markRead('calendar', startedAt, Date.now());
  }
}
