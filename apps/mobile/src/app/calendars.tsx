import { Linking, StyleSheet, Switch, Text, View } from 'react-native';
import type { CalendarInfo } from '@parabolic/shared';
import { Button, Card } from '@/design/primitives';
import { Screen } from '@/components/screen';
import { Group, IconTile, Pill, Pledge, profileText } from '@/components/profile/parts';
import { haptic } from '@/design/motion';
import { paper } from '@/design/paper-tokens';
import { useCalendarAccess } from '@/calendar/use-calendar-access';
import { useStore } from '@/state/store';

/** Which calendars count as protected time, grouped by account. Parabolic only ever reads them. */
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
  const count = calendars.filter(on).length;
  const accounts = [...new Set(calendars.map(c => c.accountName ?? 'On this phone'))];

  return (
    <Screen title="Calendars">
      <Card style={styles.hero}>
        <View style={styles.heroHead}>
          <IconTile icon="calendar" tint="indigo" size={44} />
          <Pill label={demo ? 'Demo events' : 'Read only'} tint={demo ? 'amber' : 'indigo'} />
        </View>
        {permission === 'granted' ? (
          <>
            <Text style={styles.headline}>{count} of {calendars.length} {calendars.length === 1 ? 'calendar counts' : 'calendars count'} as protected time</Text>
            <Text style={profileText.lede}>Events on these calendars are never moved or overlapped. Tasks are planned in the gaps between them.</Text>
          </>
        ) : (
          <>
            <Text style={styles.headline}>Fit your plan around your meetings</Text>
            <Text style={profileText.lede}>
              {permission === 'denied' ? 'Calendar access is off. Turn it on in this phone’s settings for Parabolic.'
                : permission === 'restricted' ? 'Calendar access isn’t available on this device. Everything else works the same.'
                : 'Parabolic reads your events to find real free time, and plans tasks only in the gaps.'}
            </Text>
            {permission === 'denied'
              ? <Button label="Open phone settings" onPress={() => { void Linking.openSettings(); }} />
              : permission === 'not_determined' && <Button label="Allow calendar access" onPress={async () => {
                const p = await request();
                if (p !== 'granted') toast('Calendar not connected. Everything else works the same.');
              }} />}
          </>
        )}
        {demo && <Text style={styles.demo}>Demo data is on, so demo events are planned around instead of your calendar.</Text>}
      </Card>

      {permission === 'granted' && calendars.length === 0 && <Text style={profileText.lede}>No calendars on this phone yet. Add an account in the phone’s settings and it shows here.</Text>}
      {permission === 'granted' && accounts.map(a => (
        <Group key={a} title={a} inset={46}>
          {calendars.filter(c => (c.accountName ?? 'On this phone') === a).map(c => <CalendarRow key={c.id} c={c} on={on(c)} onChange={v => toggle(c, v)} />)}
        </Group>
      ))}

      <Group title="What Parabolic does with them" flush={false}>
        <Pledge>Reads events only. It never adds, changes or deletes anything.</Pledge>
        <Pledge>Reads them again each time. Events aren’t saved or exported.</Pledge>
        <Pledge>Busy all-day events block the day. Birthdays and holidays show as labels and block nothing.</Pledge>
      </Group>
    </Screen>
  );
}

function CalendarRow({ c, on, onChange }: { c: CalendarInfo; on: boolean; onChange(v: boolean): void }) {
  return (
    <View style={styles.row}>
      <View style={[styles.swatch, { backgroundColor: c.color ?? paper.color.accentIndigo }, !on && styles.swatchOff]} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[styles.title, !on && { color: paper.color.textSecondary }]} numberOfLines={1}>{c.title}</Text>
        <Text style={styles.sub}>{on ? 'Protected time' : 'Ignored when planning'}</Text>
      </View>
      <Switch value={on} onValueChange={v => { haptic.tick(); onChange(v); }} accessibilityLabel={`${c.title} counts as protected time`}
        trackColor={{ true: paper.color.path, false: paper.color.surfaceSelected }} thumbColor={paper.color.textPrimary} />
    </View>
  );
}

const styles = StyleSheet.create({
  hero: { gap: 12 },
  heroHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  headline: { ...paper.type.title, color: paper.color.textPrimary },
  demo: { color: paper.color.accentYellow, fontSize: 13, lineHeight: 18 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 20, minHeight: 64, paddingVertical: 10 },
  swatch: { width: 12, height: 12, borderRadius: 6 },
  swatchOff: { opacity: 0.35 },
  title: { color: paper.color.textPrimary, fontSize: 17, lineHeight: 22, fontWeight: '700' },
  sub: { color: paper.color.textSecondary, fontSize: 13 },
});
