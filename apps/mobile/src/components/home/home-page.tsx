import { useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, View, useWindowDimensions, type StyleProp, type TextStyle } from 'react-native';
import Animated, { Extrapolation, interpolate, useAnimatedReaction, useAnimatedStyle, useDerivedValue, useReducedMotion, useSharedValue, withSpring, type SharedValue } from 'react-native-reanimated';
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
import { ActivityStack, OpenActivity } from './activity';
import { DuePage, TodayPage, useEdgeScroll, type Edge } from './vertical-pages';
import { REVIEW, ReviewLayer, armOf, rubber, slotX, unrubber } from './review-row';
import { ReviewCard } from './review-card';
import { openFocus, type Point } from '@/components/focus/open';
import { Greeting, summarize } from './greeting';
import { home } from '@/design/home-tokens';
import { paper } from '@/design/paper-tokens';
import { Press } from '@/components/press';
import { Icon } from '@/design/primitives';
import { detent, haptic, spring } from '@/design/motion';
import { DETENT_STEPS, frictionStep, give, tensionOf } from '@/state/detent';
import { buildActivity } from '@/state/activity';
import { useWeather, useWeatherRefresh } from '@/state/weather';
import type { Forecast, Place } from '@/weather/types';
import { conditionOf, rainToday, rainWindows, umbrellaText } from '@/weather/rain';
import { usePendingAdjustments, useRanking, useReviewSuggestions } from '@/state/engine';
import { pendingTitle } from '@/state/next-actions';
import { reviewQueue, type ReviewItem } from '@/state/review';
import { nameInitial, useStore } from '@/state/store';

/** Wordmark row above the header: 36 pt of text and 12 pt of air (Paper: "Round 6d / Home · wordmark"). */
const BRAND = 48;
/** The header zone holds the open row's circles and labels; the content below starts this much higher than the zone's bottom. */
const ZONE = REVIEW.labelY + 20;
const ZONE_EXTRA = ZONE - REVIEW.header;

/**
 * The day's brief: the first page of the main pager (Paper: "Round 6d / Home · wordmark").
 * Below it, a swipe up away, sit Today and then Due and waiting. Pulling Home down opens the review row:
 * the suggestions waiting behind the readiness ring fan out under the header, and pulling further opens the first one.
 */
export function HomePage({ collapse, lock, vpos, onVPage, onPage }: {
  collapse: SharedValue<number>; lock: SharedValue<number>;
  /** The vertical page: 0 Home, 1 Today, 2 Due; fractional while dragging. Owned by the pager so it can leave sideways swiping to Home. */
  vpos: SharedValue<number>; onVPage(n: number): void; onPage(n: number): void;
}) {
  const insets = useSafeAreaInsets();
  const { now, tz, events, tasks, sessions, recs, reports, name, selected, selectDay, decideRec, toast } = useStore(useShallow(s => ({
    now: s.now, tz: s.settings.timeZone, events: s.events, tasks: s.tasks, sessions: s.sessions, recs: s.recommendations, reports: s.reports, name: s.name, selected: s.selectedDay, selectDay: s.selectDay,
    decideRec: s.decideRecommendation, toast: s.showToast,
  })));
  useWeatherRefresh();
  const { place, forecast, weatherStatus } = useWeather(useShallow(s => ({ place: s.place, forecast: s.forecast, weatherStatus: s.status })));
  const rain = useMemo(() => {
    const r = forecast ? rainToday(rainWindows(forecast.hours), now, tz) : null;
    return r ? umbrellaText(r, tz) : undefined;
  }, [forecast, now, tz]);
  const loads = useDayLoads(selected, tz);
  const pending = usePendingAdjustments();
  const activity = useMemo(() => buildActivity({ now, tz, tasks, sessions, recs, pending, rain, events, reports }), [now, tz, tasks, sessions, recs, pending, rain, events, reports]);
  const ranking = useRanking();
  const suggestions = useReviewSuggestions();
  const queue = useMemo(() => reviewQueue(suggestions, tasks, now, tz), [suggestions, tasks, now, tz]);
  // Once the greeting scrolls away a compact bar takes the header's place: gauge, date, avatar.
  const scrollY = useSharedValue(0);
  // The vertical pager: Home, then Today and Due below. A drag is the pager's only at an edge of the page's own scroll.
  // The page's own measured height, not the window's: with a system bar the two differ and the neighbouring page would show.
  const win = useWindowDimensions();
  const [measured, setMeasured] = useState(0);
  const H = measured || win.height;
  const homeEdge = useEdge();
  const todayEdge = useEdge();
  const dueEdge = useEdge();
  const homeScroll = useEdgeScroll(homeEdge, scrollY);
  const [warm, setWarm] = useState(false);
  // Build the neighbouring pages shortly after Home appears, so the first swipe never finds an empty page.
  useEffect(() => { const t = setTimeout(() => setWarm(true), 1200); return () => clearTimeout(t); }, []);
  const startV = useSharedValue(1);
  const sx = useSharedValue(0);
  const sy = useSharedValue(0);
  const goV = (n: number) => { haptic.tick(); setWarm(true); vpos.set(withSpring(n, spring.settle)); onVPage(n); };

  // The review pull, in points. 0 closed, REVIEW.row open, more while the first suggestion is being armed.
  const pull = useSharedValue(0);
  const pullStart = useSharedValue(0);
  const mode = useSharedValue(0); // what the current drag moves: 1 the vertical pager, 2 the review pull
  // Opening from rest pulls against a detent first (`detent` in motion.ts): stiff, ticking, then it snaps free.
  const held = useSharedValue(0); // 1 while the detent still holds
  const tension = useSharedValue(0); // 0 to 1, how close the pull is to breaking free
  const catching = useSharedValue(0); // 1 while Home springs to catch up with the finger after the break
  const reduce = useReducedMotion();
  // With nothing to review the pull still opens the row (the ring and "Nothing to review"); it just cannot arm.
  const hasQueue = useSharedValue(queue.length > 0 ? 1 : 0);
  const [rowOpen, setRowOpen] = useState(false);
  const [card, setCard] = useState<number | null>(null);
  useEffect(() => { hasQueue.set(queue.length > 0 ? 1 : 0); }, [queue.length, hasQueue]);
  useAnimatedReaction(() => pull.get() > REVIEW.row * 0.9, (cur, prev) => { if (cur !== prev) scheduleOnRN(setRowOpen, cur); });
  // A tick when the row will open on release, a firmer one when the first suggestion is armed.
  useAnimatedReaction(() => pull.get(), (cur, prev) => {
    if (prev == null || mode.get() !== 2) return;
    if (prev < REVIEW.commit && cur >= REVIEW.commit) scheduleOnRN(haptic.tick);
    if (prev < REVIEW.row + REVIEW.arm && cur >= REVIEW.row + REVIEW.arm) scheduleOnRN(haptic.firm);
  });
  // Friction: a soft tick each sixth of the way to the break, both ways, like dragging over notches.
  useAnimatedReaction(() => frictionStep(tension.get()), (n, prev) => {
    if (prev == null || n === prev || n >= DETENT_STEPS || held.get() !== 1 || mode.get() !== 2) return;
    scheduleOnRN(haptic.friction);
  });
  // Scrolling Home's content folds the row away, as Telegram does.
  useAnimatedReaction(() => scrollY.get() > 12, (cur, prev) => {
    if (cur && !prev && mode.get() !== 2 && pull.get() > 0) pull.set(withSpring(0, spring.settle));
  });
  const openRow = () => { haptic.tick(); pull.set(withSpring(REVIEW.row, spring.settle)); };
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
      const at = Math.round(vpos.get());
      // On Home, at the top of its scroll: down pulls the review row open, up folds an open row away. It claims the
      // drag after 6 pt, before Android's scroll view (8 dp of slop) can take it for itself.
      if (at === 0 && homeEdge.top.get() === 1 && Math.abs(dy) >= 6 && Math.abs(dy) > Math.abs(dx) && (dy > 0 || pull.get() > 1)) {
        mode.set(2);
        GestureStateManager.activate(e.handlerTag);
        return;
      }
      if (Math.abs(dy) < 14) return;
      const mine = at === 0 ? dy < 0 && homeEdge.bottom.get() === 1
        : at === 1 ? (dy > 0 ? todayEdge.top.get() === 1 : todayEdge.bottom.get() === 1)
        : dy > 0 && dueEdge.top.get() === 1;
      if (mine) { mode.set(1); GestureStateManager.activate(e.handlerTag); }
      else GestureStateManager.fail(e.handlerTag);
    },
    onActivate: () => {
      'worklet';
      if (mode.get() === 2) {
        pullStart.set(pull.get());
        held.set(pull.get() < 1 ? 1 : 0); // only from rest: an open row moves freely
        tension.set(0);
        catching.set(0);
        return;
      }
      startV.set(vpos.get());
      if (pull.get() > 0) pull.set(withSpring(0, spring.settle));
      scheduleOnRN(setWarm, true);
    },
    onUpdate: e => {
      'worklet';
      if (mode.get() === 2) {
        const finger = unrubber(pullStart.get()) + e.translationY;
        if (held.get() === 1) {
          if (finger < detent.breakPt) {
            tension.set(tensionOf(finger, detent.breakPt));
            pull.set(give(finger, detent.givePt));
            return;
          }
          // Snapped free: one crisp click, and Home springs after the finger.
          held.set(0);
          tension.set(0);
          catching.set(1);
          scheduleOnRN(haptic.snap);
        } else if (finger <= 2 && pullStart.get() < 1) {
          held.set(1); // pushed back to rest in the same drag: the detent holds again
        }
        // Nothing to arm: past the open row it only stretches a little.
        const p = Math.min(rubber(finger), hasQueue.get() === 1 ? Infinity : REVIEW.row + 16);
        if (catching.get() === 1) {
          if (Math.abs(pull.get() - p) > 1) { pull.set(withSpring(p, spring.snappy)); return; }
          catching.set(0);
        }
        pull.set(p);
        return;
      }
      const s = startV.get();
      vpos.set(Math.max(Math.max(0, s - 1), Math.min(Math.min(2, s + 1), s - e.translationY / H)));
    },
    onDeactivate: e => {
      'worklet';
      if (mode.get() === 2) {
        mode.set(0);
        tension.set(0);
        catching.set(0);
        if (held.get() === 1) {
          // Never broke free: it bounces back, however fast the flick.
          held.set(0);
          pull.set(withSpring(0, { ...spring.morph, overshootClamping: true })); // the strain wobbles; Home itself stops at rest
          return;
        }
        const p = pull.get();
        if (hasQueue.get() === 1 && p >= REVIEW.row + REVIEW.arm) {
          pull.set(withSpring(REVIEW.row, spring.settle));
          scheduleOnRN(setCard, 0);
          return;
        }
        let target = p >= REVIEW.commit ? REVIEW.row : 0;
        if (e.velocityY > 600) target = REVIEW.row;
        if (e.velocityY < -600) target = 0;
        pull.set(withSpring(target, { ...spring.settle, velocity: e.velocityY }));
        return;
      }
      mode.set(0);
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
  // One aurora sits behind all three pages and only its tone blends between them. The pages themselves slide at
  // full opacity: fading both halves of a drag dimmed the whole screen mid-swipe.
  const todayGlow = useAnimatedStyle(() => ({ opacity: Math.max(0, 1 - Math.abs(vpos.get() - 1)) }));
  const dueGlow = useAnimatedStyle(() => ({ opacity: Math.max(0, Math.min(1, vpos.get() - 1)) }));
  // The ring leaves the header for the first slot of the row; the date slides into the space it left.
  // Against the detent the ring and the dots behind it stretch down towards the finger (up to 12% taller, 6%
  // narrower); the spring wobbles them back into circles when the pull snaps free or lets go.
  const strain = useDerivedValue<number>(() => (reduce ? 0 : withSpring(tension.get(), spring.morph)));
  const ringStyle = useAnimatedStyle(() => {
    const p = Math.min(1, pull.get() / REVIEW.row);
    const e = armOf(pull.get());
    const s = strain.get();
    return {
      opacity: 1 - 0.7 * e,
      transform: [
        { translateX: (slotX(0) - REVIEW.ring.x) * p },
        { translateY: (REVIEW.circleY - REVIEW.ring.y) * p + 3 * s },
        { scale: (1 + (REVIEW.circle / home.layout.gauge - 1) * p) * (1 - 0.14 * e) },
        { scaleX: 1 - 0.06 * s }, { scaleY: 1 + 0.12 * s },
      ],
    };
  });
  const dateStart = home.layout.gaugeLeft + (queue.length ? REVIEW.stackWidth : home.layout.gauge) + home.layout.gaugeToDate;
  const dateStyle = useAnimatedStyle(() => ({ transform: [{ translateX: -(dateStart - home.layout.sideInset) * Math.min(1, pull.get() / REVIEW.row) }] }));
  const belowStyle = useAnimatedStyle(() => ({ transform: [{ translateY: pull.get() }] }));
  const [stuck, setStuck] = useState(false);
  useAnimatedReaction(() => scrollY.get() > 70, (now, prev) => { if (now !== prev) scheduleOnRN(setStuck, now); });
  const sticky = useAnimatedStyle(() => ({
    opacity: interpolate(scrollY.get(), [40, 90], [0, 1], Extrapolation.CLAMP),
    transform: [{ translateY: interpolate(scrollY.get(), [40, 90], [-10, 0], Extrapolation.CLAMP) }],
  }));
  const summary = useMemo(() => summarize(selected, now, tz, events, tasks), [selected, now, tz, events, tasks]);
  const w = toWall(selected, tz);
  const m = minuteOfDay(now, tz);
  const night = m >= 20 * 60 || m < 6 * 60;
  // Low capacity turns the aurora to dusk; otherwise it follows the hour.
  const tone: Tone = ranking.capacity.value < 40 ? 'dusk' : m < 12 * 60 ? 'morning' : m < 18 * 60 ? 'afternoon' : 'evening';

  // Window position of the header row's top, for things that grow out of it.
  const headerTop = () => insets.top + BRAND - scrollY.get();
  const openInsights = (x: number, y: number) => router.push({ pathname: '/insights', params: { x: String(Math.round(x)), y: String(Math.round(y)) } });
  const ringPressed = () => {
    const p = Math.min(1, pull.get() / REVIEW.row);
    openInsights(REVIEW.ring.x + (slotX(0) - REVIEW.ring.x) * p, headerTop() + REVIEW.ring.y + (REVIEW.circleY - REVIEW.ring.y) * p);
  };
  const decide = (item: ReviewItem, decision: 'approved' | 'dismissed', at?: Point) => {
    const title = pendingTitle(item.rec, tasks, now, tz);
    try {
      decideRec(item.rec, decision);
      if (decision === 'approved' && item.tone === 'start') {
        haptic.firm();
        setCard(null);
        openFocus(item.task.id, at);
        return true;
      }
      if (decision === 'approved') {
        haptic.success();
        toast(`${title}. Fixed events untouched.`, () => decideRec({ ...item.rec, decision: 'approved' }, 'undone'));
      }
      return true;
    } catch (err) {
      haptic.warn();
      toast(err instanceof Error ? err.message : 'That move no longer fits.');
      return false;
    }
  };

  return (
    <GestureDetector gesture={vpan}>
      <View style={styles.root} onLayout={e => setMeasured(Math.round(e.nativeEvent.layout.height))}>
        <GlowBackground tone={tone} />
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, todayGlow]}><GlowBackground tone="morning" /></Animated.View>
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, dueGlow]}><GlowBackground tone="evening" /></Animated.View>
        <Animated.View style={[{ height: H * 3 }, track]}>
          <Animated.View style={{ height: H, overflow: 'hidden' }}>
    <View style={styles.screen}>
      <Animated.ScrollView {...homeScroll} overScrollMode="never" showsVerticalScrollIndicator={false} scrollEventThrottle={16} contentContainerStyle={{ paddingTop: insets.top, paddingBottom: 170 }}>
        <Wordmark />
        {/* Tall enough to hold the open row, so its circles take touches on Android too; the content below tucks back up under it. */}
        <View style={styles.zone}>
          <ReviewLayer items={queue} pull={pull} strain={strain} open={rowOpen} onOpen={setCard} />
          <View style={styles.header}>
            <View style={{ width: queue.length ? REVIEW.stackWidth : home.layout.gauge }}>
              <Animated.View style={[styles.ringBox, ringStyle]}>
                <CapacityGauge value={ranking.capacity.value} onPress={ringPressed}
                  actions={queue.length ? [{ name: 'review', label: 'Review suggestions' }] : undefined} onAction={a => { if (a === 'review') openRow(); }} />
              </Animated.View>
            </View>
            <Animated.View style={[styles.dateBox, dateStyle]}>
              <Press accessibilityRole="button" accessibilityLabel={`${w.day} ${MONTH_NAMES[w.month - 1]}. Go to today.`}
                onPress={() => { haptic.tick(); selectDay(startOfDay(now, tz)); }} style={styles.date}>
                <Text style={[home.type.date, { color: paper.color.textPrimary, fontVariant: ['tabular-nums'] }]}>{w.day}</Text>
                <Text style={[home.type.month, { color: paper.color.textSecondary }]}>{MONTH_NAMES[w.month - 1]}</Text>
              </Press>
            </Animated.View>
            <Press accessibilityRole="button" accessibilityLabel="You" onPress={() => { haptic.tap(); router.push('/you'); }} style={styles.avatar}>
              <Avatar name={name} style={[home.type.avatar, { color: paper.color.textPrimary }]} size={20} />
            </Press>
          </View>
        </View>

        <Animated.View style={[{ marginTop: home.layout.headerToCard - ZONE_EXTRA }, belowStyle]}>
        <View>
          <CalendarWidget selected={selected} today={now} timeZone={tz} onSelect={selectDay} collapse={collapse} loads={loads} lock={lock} />
        </View>

        <WeatherRow place={place} forecast={forecast} status={weatherStatus} night={night} rainy={rain != null} />

        <View style={styles.greeting}>
          <Greeting day={selected} now={now} timeZone={tz} summary={summary}
            onEvents={() => { haptic.tap(); onPage(PAGE.timeline); }}
            onTasks={() => { haptic.tap(); router.push('/feed'); }} />
        </View>

        <View style={styles.below}>
          <ActivityStack items={activity} />
          <OpenActivity />
        </View>
        </Animated.View>
      </Animated.ScrollView>

      <Animated.View pointerEvents={stuck ? 'auto' : 'none'} style={[styles.sticky, { paddingTop: insets.top + 8 }, sticky]}>
        <CapacityGauge size={34} value={ranking.capacity.value} onPress={() => openInsights(home.layout.sideInset + 17, insets.top + 25)} />
        <Press accessibilityRole="button" accessibilityLabel={`${w.day} ${MONTH_NAMES[w.month - 1]}. Scroll to top.`} style={styles.stickyDate}
          onPress={() => { haptic.tick(); selectDay(startOfDay(now, tz)); }}>
          <Text style={styles.stickyDay}>{w.day}</Text>
          <Text style={styles.stickyMonth}>{MONTH_NAMES[w.month - 1]}</Text>
        </Press>
        <Press accessibilityRole="button" accessibilityLabel="You" hitSlop={6} onPress={() => { haptic.tap(); router.push('/you'); }} style={styles.miniAvatar}>
          <Avatar name={name} style={styles.miniAvatarText} size={15} />
        </Press>
      </Animated.View>
    </View>
          </Animated.View>
          <Animated.View pointerEvents="box-none" style={{ height: H, overflow: 'hidden' }}>{warm && <TodayPage edge={todayEdge} />}</Animated.View>
          <Animated.View pointerEvents="box-none" style={{ height: H, overflow: 'hidden' }}>{warm && <DuePage edge={dueEdge} />}</Animated.View>
        </Animated.View>
        <VerticalRail vpos={vpos} onGo={goV} />
        <ReviewCard items={queue} index={card} now={now} tz={tz} onIndex={setCard} onDecide={decide} onClose={() => setCard(null)}
          origin={i => ({ x: slotX(i + 1), y: headerTop() + REVIEW.circleY })} />
      </View>
    </GestureDetector>
  );
}

/** The Parabolic wordmark, set in type alone (Paper: "Round 6d / Home · wordmark"). */
function Wordmark() {
  return (
    <View style={styles.brand}>
      <Text style={styles.brandText} accessibilityRole="header">Parabolic</Text>
    </View>
  );
}

/** Three dots at the right edge: Home, Today, Due. The current one stretches; tapping one goes there. */
function VerticalRail({ vpos, onGo }: { vpos: SharedValue<number>; onGo(n: number): void }) {
  const names = ['Home', 'Today', 'Due'];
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
        <Press key={names[i]} accessibilityRole="button" accessibilityLabel={`Go to ${names[i]}`} hitSlop={{ left: 14, right: 8, top: 2, bottom: 2 }} onPress={() => onGo(i)} style={styles.railHit}>
          <Animated.View style={[styles.railDot, st]} />
        </Press>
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
  root: { flex: 1, backgroundColor: paper.color.bg, overflow: 'hidden' },
  screen: { flex: 1, overflow: 'hidden' },
  rail: { position: 'absolute', right: 2, top: 0, bottom: 0, width: 14, justifyContent: 'center', alignItems: 'center' },
  railHit: { width: 14, height: 22, alignItems: 'center', justifyContent: 'center' },
  railDot: { width: 4, borderRadius: 2, backgroundColor: paper.color.textPrimary },
  brand: { height: 36, marginBottom: BRAND - 36, paddingLeft: home.layout.sideInset, justifyContent: 'center' },
  brandText: { color: paper.color.textPrimary, fontSize: 30, lineHeight: 36, fontWeight: '800', letterSpacing: -0.9 },
  zone: { height: ZONE },
  header: { flexDirection: 'row', alignItems: 'center', paddingLeft: home.layout.gaugeLeft, paddingRight: home.layout.sideInset, height: REVIEW.header },
  ringBox: { width: home.layout.gauge, height: home.layout.gauge },
  dateBox: { flex: 1, marginLeft: home.layout.gaugeToDate },
  date: { flexDirection: 'row', alignItems: 'baseline', gap: 7, alignSelf: 'flex-start' },
  avatar: {
    width: home.layout.avatar, height: home.layout.avatar, borderRadius: home.layout.avatar / 2, backgroundColor: paper.color.avatar,
    alignItems: 'center', justifyContent: 'center', borderWidth: StyleSheet.hairlineWidth, borderColor: paper.color.hairline,
  },
  weather: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingLeft: 19, marginTop: 11, minHeight: 44 },
  cityButton: { flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'flex-start', marginLeft: 19, marginTop: 14, minHeight: 44, paddingHorizontal: 14, borderRadius: paper.radius.full, backgroundColor: paper.color.surfaceChip },
  cityButtonText: { color: paper.color.textPrimary, fontSize: 15, fontWeight: '700' },
  place: { flexDirection: 'row', alignItems: 'center', gap: 4, marginLeft: 6, marginTop: 4 },
  sticky: {
    position: 'absolute', left: 0, right: 0, top: 0, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: home.layout.sideInset, paddingBottom: 12,
    backgroundColor: paper.color.bgFade, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: paper.color.hairline,
  },
  stickyDate: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44 },
  stickyDay: { color: paper.color.textPrimary, fontSize: 22, lineHeight: 28, fontWeight: '800', letterSpacing: -0.4 },
  stickyMonth: { color: paper.color.textSecondary, fontSize: 15, fontWeight: '700' },
  miniAvatar: { width: 32, height: 32, borderRadius: 999, backgroundColor: paper.color.surfaceGlassStrong, borderWidth: StyleSheet.hairlineWidth, borderColor: paper.color.hairline, alignItems: 'center', justifyContent: 'center' },
  miniAvatarText: { color: paper.color.textPrimary, fontSize: 15, fontWeight: '700' },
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
        ? <Text style={[home.type.temperature, { color: paper.color.textPrimary }]}>{Math.round(forecast.current.tempC)}°</Text>
        : <Text style={[home.type.location, { color: paper.color.textTertiary }]}>{status === 'error' ? 'Forecast unavailable' : 'Loading forecast'}</Text>}
      <View style={styles.place}>
        <LocationGlyph />
        <Text style={[home.type.location, { color: paper.color.textTertiary }]}>{place.name}</Text>
      </View>
    </Press>
  );
}

/** The person's initial, or a plain person glyph until they add a name in Profile. */
function Avatar({ name, style, size }: { name: string; style: StyleProp<TextStyle>; size: number }) {
  const letter = nameInitial(name);
  return letter ? <Text style={style}>{letter}</Text> : <Icon n="person" s={size} c={paper.color.textSecondary} />;
}
