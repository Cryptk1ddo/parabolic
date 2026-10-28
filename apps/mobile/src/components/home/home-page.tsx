import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import Animated, { Extrapolation, interpolate, useAnimatedReaction, useAnimatedStyle, useSharedValue, withSpring, type SharedValue } from 'react-native-reanimated';
import { GestureDetector, GestureStateManager, usePanGesture } from 'react-native-gesture-handler';
import { scheduleOnRN } from 'react-native-worklets';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { useShallow } from 'zustand/react/shallow';
import { MONTH_NAMES, minuteOfDay, startOfDay, toWall } from '@parabolic/shared';
import { CalendarWidget } from './calendar-widget';
import { CapacityGauge } from './capacity-gauge';
import { GlowBackground, type Tone } from './glow-background';
import { CloudGlyph, LocationGlyph, MoonGlyph, RainGlyph, SunGlyph } from './glyphs';
import { PAGE } from '../pages';
import { useDayLoads } from '@/state/load';
import { ActivityStack, OpenActivity, StateChips } from './activity';
import { EveningCard } from './evening';
import { TodayPage, YesterdayPage, useEdgeScroll, type Edge } from './vertical-pages';
import { useEveningSummary } from '@/state/evening';
import { Greeting, summarize } from './greeting';
import { home } from '@/design/home-tokens';
import { paper } from '@/design/paper-tokens';
import { Press } from '@/components/press';
import { Icon } from '@/design/primitives';
import { haptic, spring } from '@/design/motion';
import { buildActivity } from '@/state/activity';
import { useWeather, useWeatherRefresh } from '@/state/weather';
import type { Forecast, Place } from '@/weather/types';
import { conditionOf, rainToday, rainWindows, umbrellaText } from '@/weather/rain';
import { usePendingAdjustments, useRanking } from '@/state/engine';
import { useStore } from '@/state/store';

/** The day's brief: the middle page of the main pager. */
export function HomePage({ collapse, lock, vpos, onVPage, onPage }: {
  collapse: SharedValue<number>; lock: SharedValue<number>;
  /** The vertical page: 0 Yesterday, 1 Home, 2 Today; fractional while dragging. Owned by the pager so it can leave sideways swiping to Home. */
  vpos: SharedValue<number>; onVPage(n: number): void; onPage(n: number): void;
}) {
  const insets = useSafeAreaInsets();
  const { now, tz, events, tasks, sessions, recs, selected, selectDay } = useStore(useShallow(s => ({
    now: s.now, tz: s.settings.timeZone, events: s.events, tasks: s.tasks, sessions: s.sessions, recs: s.recommendations, selected: s.selectedDay, selectDay: s.selectDay,
  })));
  useWeatherRefresh();
  const { place, forecast, weatherStatus } = useWeather(useShallow(s => ({ place: s.place, forecast: s.forecast, weatherStatus: s.status })));
  const rain = useMemo(() => {
    const r = forecast ? rainToday(rainWindows(forecast.hours), now, tz) : null;
    return r ? umbrellaText(r, tz) : undefined;
  }, [forecast, now, tz]);
  const loads = useDayLoads(selected, tz);
  const pending = usePendingAdjustments();
  const activity = useMemo(() => buildActivity({ now, tz, tasks, sessions, recs, pending, rain }), [now, tz, tasks, sessions, recs, pending, rain]);
  const ranking = useRanking();
  const evening = useEveningSummary();
  // Once the greeting scrolls away a compact bar takes the header's place: gauge, date, avatar.
  const scrollY = useSharedValue(0);
  // The vertical pager: Yesterday above, Home, Today below. A drag is the pager's only at an edge of the page's own scroll.
  // The page's own measured height, not the window's: with a system bar the two differ and the neighbouring page would show.
  const win = useWindowDimensions();
  const [measured, setMeasured] = useState(0);
  const H = measured || win.height;
  const homeEdge = useEdge();
  const todayEdge = useEdge();
  const yesterdayEdge = useEdge();
  const homeScroll = useEdgeScroll(homeEdge, scrollY);
  const [warm, setWarm] = useState(false);
  const startV = useSharedValue(1);
  const sx = useSharedValue(0);
  const sy = useSharedValue(0);
  const goV = (n: number) => { haptic.tick(); setWarm(true); vpos.set(withSpring(n, spring.settle)); onVPage(n); };
  const vpan = usePanGesture({
    manualActivation: true,
    onTouchesDown: e => {
      'worklet';
      const t = e.allTouches[0];
      if (t) { sx.set(t.x); sy.set(t.y); }
    },
    onTouchesMove: e => {
      'worklet';
      const t = e.allTouches[0];
      if (!t || e.numberOfTouches !== 1 || lock.get()) { GestureStateManager.fail(e.handlerTag); return; }
      const dx = t.x - sx.get();
      const dy = t.y - sy.get();
      if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy)) { GestureStateManager.fail(e.handlerTag); return; }
      if (Math.abs(dy) < 14) return;
      const at = Math.round(vpos.get());
      const mine = at === 1 ? (dy > 0 ? homeEdge.top.get() === 1 : homeEdge.bottom.get() === 1)
        : at === 2 ? dy > 0 && todayEdge.top.get() === 1
        : dy < 0 && yesterdayEdge.bottom.get() === 1;
      if (mine) GestureStateManager.activate(e.handlerTag);
      else GestureStateManager.fail(e.handlerTag);
    },
    onActivate: () => {
      'worklet';
      startV.set(vpos.get());
      scheduleOnRN(setWarm, true);
    },
    onUpdate: e => {
      'worklet';
      const s = startV.get();
      vpos.set(Math.max(Math.max(0, s - 1), Math.min(Math.min(2, s + 1), s - e.translationY / H)));
    },
    onDeactivate: e => {
      'worklet';
      const s = startV.get();
      let n = Math.round(vpos.get());
      if (e.velocityY < -450) n = Math.min(2, Math.floor(s) + 1);
      if (e.velocityY > 450) n = Math.max(0, Math.ceil(s) - 1);
      n = Math.max(Math.max(0, Math.round(s) - 1), Math.min(Math.min(2, Math.round(s) + 1), n));
      vpos.set(withSpring(n, spring.settle));
      scheduleOnRN(onVPage, n);
    },
  });
  const track = useAnimatedStyle(() => ({ transform: [{ translateY: -vpos.get() * H }] }));
  const aboveSlot = useAnimatedStyle(() => ({ opacity: vpos.get() < 0.98 ? 1 : 0 }));
  const belowSlot = useAnimatedStyle(() => ({ opacity: vpos.get() > 1.02 ? 1 : 0 }));
  const [stuck, setStuck] = useState(false);
  useAnimatedReaction(() => scrollY.get() > 70, (now, prev) => { if (now !== prev) scheduleOnRN(setStuck, now); });
  const sticky = useAnimatedStyle(() => ({
    opacity: interpolate(scrollY.get(), [40, 90], [0, 1], Extrapolation.CLAMP),
    transform: [{ translateY: interpolate(scrollY.get(), [40, 90], [-10, 0], Extrapolation.CLAMP) }],
  }));
  const summary = useMemo(() => summarize(selected, now, tz, events, tasks), [selected, now, tz, events, tasks]);
  const w = toWall(selected, tz);
  const m = minuteOfDay(now, tz);
  const isEvening = m >= 18 * 60;
  const night = m >= 20 * 60 || m < 6 * 60;
  // Low capacity turns the aurora to dusk; otherwise it follows the hour.
  const tone: Tone = ranking.capacity.value < 40 ? 'dusk' : m < 12 * 60 ? 'morning' : m < 18 * 60 ? 'afternoon' : 'evening';

  return (
    <GestureDetector gesture={vpan}>
      <View style={styles.root} onLayout={e => setMeasured(Math.round(e.nativeEvent.layout.height))}>
        <Animated.View style={[{ height: H * 3 }, track]}>
          <Animated.View pointerEvents="box-none" style={[{ height: H, overflow: 'hidden' }, aboveSlot]}>{warm && <YesterdayPage edge={yesterdayEdge} />}</Animated.View>
          <View style={{ height: H, overflow: 'hidden' }}>
    <View style={styles.screen}>
      <GlowBackground tone={tone} />
      <Animated.ScrollView {...homeScroll} showsVerticalScrollIndicator={false} scrollEventThrottle={16} contentContainerStyle={{ paddingTop: insets.top, paddingBottom: 170 }}>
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
          <CalendarWidget selected={selected} today={now} timeZone={tz} onSelect={selectDay} collapse={collapse} loads={loads} lock={lock} />
        </View>

        <WeatherRow place={place} forecast={forecast} status={weatherStatus} night={night} rainy={rain != null} />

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
      </Animated.ScrollView>

      <Animated.View pointerEvents={stuck ? 'auto' : 'none'} style={[styles.sticky, { paddingTop: insets.top + 8 }, sticky]}>
        <Pressable accessibilityRole="button" accessibilityLabel={`Readiness ${Math.round(ranking.capacity.value)} of 100. Open insights.`} hitSlop={6}
          onPress={() => { haptic.tap(); onPage(PAGE.insights); }} style={styles.miniGauge}>
          <Text style={styles.miniGaugeText}>{Math.round(ranking.capacity.value)}</Text>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={`${w.day} ${MONTH_NAMES[w.month - 1]}. Scroll to top.`} style={styles.stickyDate}
          onPress={() => { haptic.tick(); selectDay(startOfDay(now, tz)); }}>
          <Text style={styles.stickyDay}>{w.day}</Text>
          <Text style={styles.stickyMonth}>{MONTH_NAMES[w.month - 1]}</Text>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="You" hitSlop={6} onPress={() => { haptic.tap(); router.push('/you'); }} style={styles.miniAvatar}>
          <Text style={styles.miniAvatarText}>D</Text>
        </Pressable>
      </Animated.View>
    </View>
          </View>
          <Animated.View pointerEvents="box-none" style={[{ height: H, overflow: 'hidden' }, belowSlot]}>{warm && <TodayPage edge={todayEdge} />}</Animated.View>
        </Animated.View>
        <VerticalRail vpos={vpos} onGo={goV} />
      </View>
    </GestureDetector>
  );
}

/** Three dots at the right edge: Yesterday, Home, Today. The current one stretches; tapping one goes there. */
function VerticalRail({ vpos, onGo }: { vpos: SharedValue<number>; onGo(n: number): void }) {
  const names = ['Yesterday', 'Home', 'Today'];
  const dot = (i: number) => useAnimatedStyle(() => ({ // eslint-disable-line react-hooks/rules-of-hooks
    height: interpolate(Math.abs(vpos.get() - i), [0, 1], [16, 5], Extrapolation.CLAMP),
    opacity: interpolate(Math.abs(vpos.get() - i), [0, 1], [0.95, 0.3], Extrapolation.CLAMP),
  }));
  const d0 = dot(0);
  const d1 = dot(1);
  const d2 = dot(2);
  return (
    <View pointerEvents="box-none" style={styles.rail}>
      {[d0, d1, d2].map((st, i) => (
        <Pressable key={names[i]} accessibilityRole="button" accessibilityLabel={`Go to ${names[i]}`} hitSlop={{ left: 14, right: 8, top: 2, bottom: 2 }} onPress={() => onGo(i)} style={styles.railHit}>
          <Animated.View style={[styles.railDot, st]} />
        </Pressable>
      ))}
    </View>
  );
}

function useEdge(): Edge {
  const top = useSharedValue(1);
  const bottom = useSharedValue(1);
  return useMemo(() => ({ top, bottom }), [top, bottom]);
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: home.color.base, overflow: 'hidden' },
  screen: { flex: 1, backgroundColor: home.color.base, overflow: 'hidden' },
  rail: { position: 'absolute', right: 2, top: 0, bottom: 0, width: 14, justifyContent: 'center', alignItems: 'center' },
  railHit: { width: 14, height: 22, alignItems: 'center', justifyContent: 'center' },
  railDot: { width: 4, borderRadius: 2, backgroundColor: paper.color.textPrimary },
  header: { flexDirection: 'row', alignItems: 'center', paddingLeft: home.layout.gaugeLeft, paddingRight: home.layout.sideInset, height: 46 },
  date: { flexDirection: 'row', alignItems: 'baseline', gap: 7, marginLeft: home.layout.gaugeToDate, flex: 1 },
  avatar: {
    width: home.layout.avatar, height: home.layout.avatar, borderRadius: home.layout.avatar / 2, backgroundColor: home.color.avatar,
    alignItems: 'center', justifyContent: 'center', borderWidth: StyleSheet.hairlineWidth, borderColor: home.color.hairline,
  },
  weather: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingLeft: 19, marginTop: 22, minHeight: 44 },
  cityButton: { flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'flex-start', marginLeft: 19, marginTop: 14, minHeight: 44, paddingHorizontal: 14, borderRadius: paper.radius.full, backgroundColor: paper.color.surfaceChip },
  cityButtonText: { color: paper.color.textPrimary, fontSize: 15, fontWeight: '700' },
  place: { flexDirection: 'row', alignItems: 'center', gap: 4, marginLeft: 6, marginTop: 4 },
  sticky: {
    position: 'absolute', left: 0, right: 0, top: 0, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: home.layout.sideInset, paddingBottom: 12,
    backgroundColor: paper.color.bgFade, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: home.color.hairline,
  },
  miniGauge: { width: 32, height: 32, borderRadius: 16, backgroundColor: paper.color.surfaceBadge, alignItems: 'center', justifyContent: 'center' },
  miniGaugeText: { color: paper.color.textPrimary, fontSize: 13, fontWeight: '700', fontVariant: ['tabular-nums'] },
  stickyDate: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44 },
  stickyDay: { color: paper.color.textPrimary, fontSize: 22, lineHeight: 28, fontWeight: '800', letterSpacing: -0.4 },
  stickyMonth: { color: paper.color.textSecondary, fontSize: 16, fontWeight: '700' },
  miniAvatar: { width: 32, height: 32, borderRadius: 16, backgroundColor: paper.color.surfaceGlassStrong, borderWidth: StyleSheet.hairlineWidth, borderColor: home.color.hairline, alignItems: 'center', justifyContent: 'center' },
  miniAvatarText: { color: paper.color.textPrimary, fontSize: 14, fontWeight: '700' },
  below: { paddingHorizontal: home.layout.sideInset, marginTop: 18, gap: 20 },
  greeting: { paddingHorizontal: home.layout.sideInset, marginTop: 14 },
});

/** The weather row: the forecast when there is one, a prompt to pick a city when there is not. Never placeholder numbers. */
function WeatherRow({ place, forecast, status, night, rainy }: { place: Place | null; forecast: Forecast | null; status: string; night: boolean; rainy: boolean }) {
  const open = () => { haptic.tap(); router.push('/weather-city'); };
  if (!place) {
    return (
      <Press accessibilityRole="button" accessibilityLabel="Add your city for the forecast" onPress={open} style={styles.cityButton}>
        <Icon n="pin" s={18} c={paper.color.icon} w={1.8} />
        <Text style={styles.cityButtonText}>Add your city for the forecast</Text>
      </Press>
    );
  }
  const cond = forecast ? conditionOf(forecast.current.code) : null;
  const size = home.layout.weatherIcon;
  return (
    <Press accessibilityRole="button" accessibilityLabel={forecast ? `${Math.round(forecast.current.tempC)} degrees in ${place.name}${rainy ? ', rain today' : ''}. Change city.` : `${place.name}, forecast ${status === 'error' ? 'unavailable' : 'loading'}. Change city.`}
      onPress={open} to={0.97} style={styles.weather}>
      {cond === 'rain' ? <RainGlyph size={size} /> : cond === 'cloud' ? <CloudGlyph size={size} /> : night ? <MoonGlyph size={size} /> : <SunGlyph size={size} />}
      {forecast
        ? <Text style={[home.type.temperature, { color: home.color.text }]}>{Math.round(forecast.current.tempC)}°</Text>
        : <Text style={[home.type.location, { color: home.color.textLocation }]}>{status === 'error' ? 'Forecast unavailable' : 'Loading forecast'}</Text>}
      <View style={styles.place}>
        <LocationGlyph />
        <Text style={[home.type.location, { color: home.color.textLocation }]}>{place.name}</Text>
      </View>
    </Press>
  );
}
