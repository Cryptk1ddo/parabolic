import { beforeEach, describe, expect, it, vi } from 'vitest';
import { calendarKnownFrom, readWindow } from '../src/calendar/map';
import { readCalendar } from '../src/calendar/read-calendar';
import { useStore } from '../src/state/store';

const device = { permission: vi.fn(), listCalendars: vi.fn(), read: vi.fn() };
const refreshCalendar = () => readCalendar(device);

const known = () => {
  const s = useStore.getState();
  return calendarKnownFrom({ calendarIds: s.calendarIds, calendarLoadedAt: s.calendarLoadedAt, now: s.now, tz: s.settings.timeZone });
};

describe('a calendar counts as known only after a read that worked', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    useStore.getState().reset();
    useStore.setState({ demo: false, storage: 'memory', onboarded: true, calendarIds: ['work'], calendarLoadedAt: null, calendarReadAt: null, foregroundAt: 0 });
    device.read.mockResolvedValue({ events: [], labels: [] });
  });

  it('gives 60 days back after a successful read', async () => {
    device.permission.mockResolvedValue('granted');
    await refreshCalendar();
    const s = useStore.getState();
    expect(known()).toBe(readWindow(s.now, s.settings.timeZone).start);
  });

  it('gives null before any read', () => {
    expect(known()).toBeNull();
  });

  it('gives null when a read is denied after a successful one, yet the read still counts for the daily record', async () => {
    device.permission.mockResolvedValue('granted');
    await refreshCalendar();
    expect(known()).not.toBeNull();
    device.permission.mockResolvedValue('denied');
    await refreshCalendar();
    expect(known()).toBeNull();
    expect(useStore.getState().calendarReadAt).not.toBeNull();
  });

  it('gives null when a read throws after a successful one', async () => {
    device.permission.mockResolvedValue('granted');
    await refreshCalendar();
    device.read.mockRejectedValue(new Error('provider gone'));
    await expect(refreshCalendar()).rejects.toThrow('provider gone');
    expect(known()).toBeNull();
  });

  it('gives null with no calendars chosen, even after a read', async () => {
    device.permission.mockResolvedValue('granted');
    useStore.setState({ calendarIds: [] });
    await refreshCalendar();
    expect(known()).toBeNull();
  });

  it('clears on wipe and when demo mode is toggled', async () => {
    device.permission.mockResolvedValue('granted');
    await refreshCalendar();
    useStore.getState().setDemo(true);
    expect(useStore.getState().calendarLoadedAt).toBeNull();
    useStore.setState({ calendarLoadedAt: 5 });
    useStore.getState().setDemo(false);
    expect(useStore.getState().calendarLoadedAt).toBeNull();
    useStore.setState({ calendarLoadedAt: 5 });
    useStore.getState().wipe();
    expect(useStore.getState().calendarLoadedAt).toBeNull();
  });
});
