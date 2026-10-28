import { useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { type SharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { useShallow } from 'zustand/react/shallow';
import { MONTH_NAMES, minuteOfDay, startOfDay, toWall } from '@parabolic/shared';
import { CalendarWidget } from './calendar-widget';
import { CapacityGauge } from './capacity-gauge';
import { GlowBackground, type Tone } from './glow-background';
import { LocationGlyph, MoonGlyph, SunGlyph } from './glyphs';
import { PAGE } from '../pages';
import { useDayLoads } from '@/state/load';
import { ActivityStack, OpenActivity, StateChips } from './activity';
import { EveningCard } from './evening';
import { useEveningSummary } from '@/state/evening';
import { Greeting, summarize } from './greeting';
import { home } from '@/design/home-tokens';
import { haptic } from '@/design/motion';
import { buildActivity } from '@/state/activity';
import { usePendingAdjustments, useRanking } from '@/state/engine';
import { useStore } from '@/state/store';

/** Placeholder until a WeatherProvider exists (Sprint 2). Not live data. */
const WEATHER = { temperature: 12, place: 'Rome' };

/** The day's brief: the middle page of the main pager. */
export function HomePage({ collapse, onPage }: { collapse: SharedValue<number>; onPage(n: number): void }) {
  const insets = useSafeAreaInsets();
  const { now, tz, events, tasks, sessions, recs, selected, selectDay } = useStore(useShallow(s => ({
    now: s.now, tz: s.settings.timeZone, events: s.events, tasks: s.tasks, sessions: s.sessions, recs: s.recommendations, selected: s.selectedDay, selectDay: s.selectDay,
  })));
  const loads = useDayLoads(selected, tz);
  const pending = usePendingAdjustments();
  const activity = useMemo(() => buildActivity({ now, tz, tasks, sessions, recs, pending }), [now, tz, tasks, sessions, recs, pending]);
  const ranking = useRanking();
  const evening = useEveningSummary();
  const summary = useMemo(() => summarize(selected, now, tz, events, tasks), [selected, now, tz, events, tasks]);
  const w = toWall(selected, tz);
  const m = minuteOfDay(now, tz);
  const isEvening = m >= 18 * 60;
  const night = m >= 20 * 60 || m < 6 * 60;
  // Low capacity turns the aurora to dusk; otherwise it follows the hour.
  const tone: Tone = ranking.capacity.value < 40 ? 'dusk' : m < 12 * 60 ? 'morning' : m < 18 * 60 ? 'afternoon' : 'evening';

  return (
    <View style={styles.screen}>
      <GlowBackground tone={tone} />
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingTop: insets.top, paddingBottom: 170 }}>
        <View style={styles.header}>
          <CapacityGauge value={ranking.capacity.value} onPress={() => { haptic.tap(); onPage(PAGE.insights); }} />
          <Pressable accessibilityRole="button" accessibilityLabel={`${w.day} ${MONTH_NAMES[w.month - 1]}. Go to today.`}
            onPress={() => { haptic.tick(); selectDay(startOfDay(now, tz)); }} style={styles.date}>
            <Text style={[home.type.date, { color: home.color.textDate, fontVariant: ['tabular-nums'] }]}>{w.day}</Text>
            <Text style={[home.type.month, { color: home.color.textMonth }]}>{MONTH_NAMES[w.month - 1]}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="You" onPress={() => { haptic.tap(); router.push('/you'); }} style={styles.avatar}>
            <Text style={[home.type.avatar, { color: home.color.avatarText }]}>D</Text>
          </Pressable>
        </View>

        <View style={{ marginTop: home.layout.headerToCard }}>
          <CalendarWidget selected={selected} today={now} timeZone={tz} onSelect={selectDay} collapse={collapse} loads={loads} />
        </View>

        <View style={styles.weather} accessibilityLabel={`${WEATHER.temperature} degrees in ${WEATHER.place}`}>
          {night ? <MoonGlyph size={home.layout.weatherIcon} /> : <SunGlyph size={home.layout.weatherIcon} />}
          <Text style={[home.type.temperature, { color: home.color.text }]}>{WEATHER.temperature}°</Text>
          <View style={styles.place}>
            <LocationGlyph />
            <Text style={[home.type.location, { color: home.color.textLocation }]}>{WEATHER.place}</Text>
          </View>
        </View>

        <View style={styles.greeting}>
          <Greeting day={selected} now={now} timeZone={tz} summary={summary}
            onEvents={() => { haptic.tap(); onPage(PAGE.timeline); }}
            onTasks={() => { haptic.tap(); router.push('/feed'); }} />
        </View>

        <View style={styles.below}>
          {!isEvening && <StateChips recovery={ranking.capacity.recovery} subjective={ranking.capacity.subjective} readiness={ranking.capacity.readiness} />}
          <ActivityStack items={activity} />
          {isEvening
            ? <EveningCard s={evening} onTomorrow={() => { selectDay(evening.tomorrow); onPage(PAGE.timeline); }} />
            : <OpenActivity />}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: home.color.base, overflow: 'hidden' },
  header: { flexDirection: 'row', alignItems: 'center', paddingLeft: home.layout.gaugeLeft, paddingRight: home.layout.sideInset, height: 46 },
  date: { flexDirection: 'row', alignItems: 'baseline', gap: 7, marginLeft: home.layout.gaugeToDate, flex: 1 },
  avatar: {
    width: home.layout.avatar, height: home.layout.avatar, borderRadius: home.layout.avatar / 2, backgroundColor: home.color.avatar,
    alignItems: 'center', justifyContent: 'center', borderWidth: StyleSheet.hairlineWidth, borderColor: home.color.hairline,
  },
  weather: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingLeft: 19, marginTop: 22 },
  place: { flexDirection: 'row', alignItems: 'center', gap: 4, marginLeft: 6, marginTop: 4 },
  below: { paddingHorizontal: home.layout.sideInset, marginTop: 18, gap: 20 },
  greeting: { paddingHorizontal: home.layout.sideInset, marginTop: 14 },
});
