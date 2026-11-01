import { useCallback, useEffect, useState } from 'react';
import type { CalendarInfo, PermissionState } from '@parabolic/shared';
import { deviceCalendar } from './device-calendar';
import { refreshCalendar } from './use-calendar-sync';

/** Access to the device calendar and which calendars count as protected time. Read-only: nothing is ever written. */
export function useCalendarAccess() {
  const [permission, setPermission] = useState<PermissionState | null>(null);
  const [calendars, setCalendars] = useState<CalendarInfo[]>([]);
  useEffect(() => {
    let live = true;
    void (async () => {
      const p = await deviceCalendar.permission().catch((): PermissionState => 'restricted');
      const list = p === 'granted' ? await deviceCalendar.listCalendars().catch(() => []) : [];
      if (!live) return;
      setPermission(p);
      setCalendars(list);
    })();
    return () => { live = false; };
  }, []);
  const request = useCallback(async () => {
    const p = await deviceCalendar.requestPermission().catch((): PermissionState => 'restricted');
    setPermission(p);
    if (p === 'granted') { setCalendars(await deviceCalendar.listCalendars().catch(() => [])); await refreshCalendar().catch(() => undefined); }
    return p;
  }, []);
  return { permission, calendars, request };
}
