import { Linking, View } from 'react-native';
import type { CalendarInfo } from '@parabolic/shared';
import { Button, Card, Caps, Hairline, Note, T, Toggle } from '@/design/primitives';
import { Screen } from '@/components/screen';
import { paper } from '@/design/paper-tokens';
import { useCalendarAccess } from '@/calendar/use-calendar-access';
import { useStore } from '@/state/store';

export default function CalendarsScreen() {
  const { permission, calendars, request } = useCalendarAccess();
  const ids = useStore(s => s.calendarIds);
  const setIds = useStore(s => s.setCalendarIds);
  const demo = useStore(s => s.demo);
  const toast = useStore(s => s.showToast);
  const on = (c: CalendarInfo) => ids == null || ids.includes(c.id);
  const toggle = (c: CalendarInfo, v: boolean) => {
    const current = ids ?? calendars.map(x => x.id);
    setIds(v ? [...current, c.id] : current.filter(x => x !== c.id));
  };

  return (
    <Screen title="Calendars">
      {demo && <Note>Demo data is on, so demo events are shown instead of your calendar.</Note>}
      {permission === 'granted' ? (
        <Card>
          <Caps>Protected time</Caps>
          {calendars.length === 0 && <T v="body" c={paper.color.textSecondary}>No calendars on this phone.</T>}
          {calendars.map((c, i) => (
            <View key={c.id} style={{ gap: 12 }}>
              {i > 0 && <Hairline />}
              <Toggle label={c.title} hint={c.accountName ?? 'On this phone'} value={on(c)} onChange={v => toggle(c, v)} />
            </View>
          ))}
        </Card>
      ) : (
        <Card>
          <T v="body" c={paper.color.textPrimary} style={{ fontWeight: '700' }}>Fit your plan around your meetings</T>
          <T v="body" c={paper.color.textSecondary}>
            {permission === 'denied'
              ? 'Calendar access is off. You can turn it on in this phone’s settings for Parabolic.'
              : permission === 'restricted'
                ? 'Calendar access isn’t available on this device.'
                : 'Parabolic reads your events to find real free time and plans around them.'}
          </T>
          {permission === 'denied'
            ? <Button label="Open phone settings" onPress={() => { void Linking.openSettings(); }} />
            : permission === 'not_determined' && <Button label="Allow calendar access" onPress={async () => {
              const p = await request();
              if (p !== 'granted') toast('Calendar not connected. Everything else works the same.');
            }} />}
        </Card>
      )}
      <Note>Parabolic only reads your calendar. It never adds, changes or deletes events, and events are not saved: they are read again each time. All-day events are not shown yet.</Note>
    </Screen>
  );
}
