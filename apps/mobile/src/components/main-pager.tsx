import { useEffect, useRef, useState } from 'react';
import { BackHandler, Platform, StyleSheet, View, useWindowDimensions, type HostInstance } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { GestureDetector, usePanGesture, type PanGestureConfig } from 'react-native-gesture-handler';
import { scheduleOnRN } from 'react-native-worklets';
import { router, usePathname } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BlurTargetView } from 'expo-blur';
import { DayPage } from './day/day-page';
import { FabMenu, type FabAction } from './fab-menu';
import { HomePage } from './home/home-page';
import { InsightsPage } from './insights-page';
import { EDGE_ONLY_PAGES, EDGE_WIDTH, PAGE, homeEdge } from './pages';
import { HEADER_HEIGHT } from './day/timeline-header';
import { PagerIndicator } from './pager-indicator';
import { home } from '@/design/home-tokens';
import { paper } from '@/design/paper-tokens';
import { haptic, spring } from '@/design/motion';
import { pageStyle } from '@/design/transitions';
import { useOrientationPolicy } from '@/design/orientation';
import { useRanking } from '@/state/engine';
import { useStore } from '@/state/store';

/**
 * The two main screens side by side: Home (the brief) and Day (timeline + energy).
 * A horizontal pan pages between them; it fails on vertical movement, so the Home
 * calendar's collapse drag and the Day timeline's scroll keep working. On the Timeline
 * a sideways swipe changes the days instead, and only a swipe from the left edge pages back.
 */
export function MainPager() {
  const { width: W, height: H } = useWindowDimensions();
  const landscape = W > H;
  const pos = useSharedValue<number>(PAGE.home); // 0 Insights, 1 Home, 2 Timeline; fractional while dragging
  const start = useSharedValue(0);
  const [page, setPage] = useState<number>(PAGE.home);
  const collapse = useSharedValue(0);
  const weekLock = useSharedValue(0); // 1 while a finger is on the calendar card
  const ignore = useSharedValue(0); // the current pager drag began on the card, or Home is showing Yesterday or Today
  const vpos = useSharedValue(1); // Home's vertical page: 0 Yesterday, 1 Home, 2 Today
  const [vpage, setVPage] = useState(1);
  const blurTarget = useRef<HostInstance | null>(null);
  const top = useRanking().ranked[0];
  const path = usePathname();
  const insets = useSafeAreaInsets();

  const goTo = (n: number) => {
    if (vpage !== 1) { vpos.set(withSpring(1, spring.settle)); setVPage(1); }
    pos.set(withSpring(n, spring.settle));
    if (n !== page) haptic.tick();
    setPage(n);
  };

  // Landscape is allowed only on the Timeline, and only while nothing is pushed over it. It shows the week.
  useOrientationPolicy(path === '/' && page === PAGE.timeline);

  // Pages with their own sideways swipes hand the pager only an edge strip (see EDGE_ONLY_PAGES).
  const edgeOnly = EDGE_ONLY_PAGES.has(page);
  const pagerPan = (enabled: boolean): PanGestureConfig => ({
    enabled,
    activeOffsetX: [-14, 14],
    failOffsetY: [-10, 10],
    onActivate: () => {
      'worklet';
      ignore.set(weekLock.get() || Math.abs(vpos.get() - 1) > 0.02 ? 1 : 0);
      start.value = pos.value;
    },
    onUpdate: e => {
      'worklet';
      if (ignore.get()) return;
      let v = start.value - e.translationX / W;
      if (v < 0) v *= 0.3;
      if (v > 2) v = 2 + (v - 2) * 0.3;
      pos.value = v;
    },
    onDeactivate: e => {
      'worklet';
      if (ignore.get()) { ignore.set(0); return; }
      let n = Math.max(0, Math.min(2, Math.round(pos.value)));
      // A flick moves one page from where the drag began, never two.
      if (e.velocityX < -450) n = Math.min(2, Math.floor(start.value) + 1);
      if (e.velocityX > 450) n = Math.max(0, Math.ceil(start.value) - 1);
      pos.value = withSpring(n, spring.settle);
      scheduleOnRN(setPage, n);
    },
  });
  const pan = usePanGesture(pagerPan(!landscape && !edgeOnly));
  const edgePan = usePanGesture(pagerPan(!landscape && edgeOnly));

  // Search (and anything else) can ask for a page; the pager moves once and clears the request.
  const goRef = useRef(goTo);
  useEffect(() => { goRef.current = goTo; });
  useEffect(() => useStore.subscribe((state, prev) => {
    if (state.requestedPage != null && state.requestedPage !== prev.requestedPage) {
      goRef.current(state.requestedPage);
      state.requestPage(null);
    }
  }), []);

  useEffect(() => {
    if ((page === PAGE.home && vpage === 1) || Platform.OS === 'web') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { goTo(PAGE.home); return true; });
    return () => sub.remove();
  }, [page, vpage]); // eslint-disable-line react-hooks/exhaustive-deps

  const track = useAnimatedStyle(() => ({ transform: [{ translateX: -pos.value * W }] }));
  const insightsPage = useAnimatedStyle(() => pageStyle(pos.value, PAGE.insights, W));
  const homePage = useAnimatedStyle(() => pageStyle(pos.value, PAGE.home, W));
  const timelinePage = useAnimatedStyle(() => pageStyle(pos.value, PAGE.timeline, W));
  // Top to bottom; the most-used action sits nearest the thumb.
  const actions: FabAction[] = [
    { key: 'delegate', title: 'Delegate', subtitle: 'Hand a task to an assistant', icon: 'send', onPress: () => router.push('/delegate') },
    { key: 'next', title: 'Next actions', subtitle: 'Ranked for your energy', icon: 'layers', onPress: () => router.push('/feed') },
    {
      key: 'focus', title: 'Start focus', subtitle: top ? top.task.title : 'Nothing ranked right now', icon: 'play',
      onPress: () => (top ? router.push(`/focus/${top.task.id}`) : router.push('/feed')),
    },
    { key: 'event', title: 'Add an event', subtitle: 'Fixed in your plan', icon: 'calendar', onPress: () => router.push('/event') },
    { key: 'task', title: 'Add a task', subtitle: 'Type it, find the time', icon: 'plus', primary: true, onPress: () => router.push('/capture') },
  ];

  return (
    <View style={styles.root}>
      <BlurTargetView ref={blurTarget} style={styles.root}>
        <GestureDetector gesture={pan}>
          <Animated.View style={[styles.track, { width: W * 3 }, track]}>
            <Animated.View style={[{ width: W }, insightsPage]}><InsightsPage pos={pos} /></Animated.View>
            <Animated.View style={[{ width: W }, homePage]}><HomePage collapse={collapse} lock={weekLock} vpos={vpos} onVPage={setVPage} onPage={goTo} /></Animated.View>
            <Animated.View style={[{ width: W }, timelinePage]}><DayPage active={page === PAGE.timeline} /></Animated.View>
          </Animated.View>
        </GestureDetector>
      </BlurTargetView>
      {!landscape && edgeOnly && (
        // Starts under the header so the chips and arrows there stay tappable.
        <GestureDetector gesture={edgePan}>
          <View style={[styles.edge, { top: insets.top + HEADER_HEIGHT, [homeEdge(page)]: 0 }]} />
        </GestureDetector>
      )}
      {!landscape && <PagerIndicator pos={pos} page={page} bottom={home.layout.fabBottom + (home.layout.fab - 34) / 2} onSearch={() => router.push('/search')} onPage={goTo} />}
      <FabMenu actions={actions} blurTarget={blurTarget} inset={landscape ? { right: 44, bottom: 14 } : undefined}
        onDictated={title => router.push({ pathname: '/capture', params: { title } })} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: paper.color.bg, overflow: 'hidden' },
  track: { flex: 1, flexDirection: 'row' },
  edge: { position: 'absolute', bottom: 0, width: EDGE_WIDTH },
});
