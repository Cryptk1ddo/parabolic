import { memo, startTransition, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentType } from 'react';
import { BackHandler, Dimensions, Platform, StyleSheet, View, useWindowDimensions, type DimensionsPayload } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring, type SharedValue } from 'react-native-reanimated';
import { GestureDetector, usePanGesture, type PanGestureConfig } from 'react-native-gesture-handler';
import { scheduleOnRN } from 'react-native-worklets';
import { router, usePathname } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BlurTargetView } from 'expo-blur';
import { DayPage } from './day/day-page';
import { FabMenu, type FabAction } from './fab-menu';
import { openFocus } from './focus/open';
import { HomePage } from './home/home-page';
import { EDGE_ONLY_PAGES, EDGE_WIDTH, FIRST_PAGE, LAST_PAGE, PAGE, homeEdge } from './pages';
import { HEADER_HEIGHT } from './day/timeline-header';
import { PagerIndicator } from './pager-indicator';
import { home } from '@/design/home-tokens';
import { paper } from '@/design/paper-tokens';
import { haptic, landing, spring } from '@/design/motion';
import { pageStyle } from '@/design/transitions';
import { useOrientationPolicy } from '@/design/orientation';
import { mainBlurTarget } from '@/design/blur-target';
import { useTopTask } from '@/state/engine';
import { afterFirstFrame } from '@/state/defer';
import { useStore } from '@/state/store';
import { requestQuickCreate } from '@/state/create-focus';
import { LABS } from '@/state/labs';
import { DICTATION_PROBLEM, type Said } from '@/voice/dictation';
import { deviceLocale, voiceLangFor } from '@/voice/language';
import { holdUtterance } from '@/voice/pending';
import { routeFor } from '@/voice/route';
import { asr } from '../../modules/parabolic-asr/src';

// Required under the flag written out, so a build without labs has no Holding co. code in it.
let HoldingPage: ComponentType | null = null;
if (process.env.EXPO_PUBLIC_PARABOLIC_LABS === '1') {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  HoldingPage = (require('./holding/holding-page') as typeof import('./holding/holding-page')).HoldingPage;
}

/**
 * The three main screens side by side: Holding co. (your AI-led organisation), Home (the brief) and Day (timeline + energy).
 * A horizontal pan pages between them; it fails on vertical movement, so the Home
 * calendar's collapse drag and the Day timeline's scroll keep working. On the Timeline
 * a sideways swipe changes the days instead, and only a swipe from the left edge pages back.
 */
export function MainPager() {
  const { width: W, height: H } = useWindowDimensions();
  const landscape = W > H;
  const pos = useSharedValue<number>(PAGE.home); // 0 Holding co., 1 Home, 2 Timeline; fractional while dragging
  const start = useSharedValue(0);
  const [page, setPage] = useState<number>(PAGE.home);
  const collapse = useSharedValue(1); // the week card shows one week until it is dragged open (Paper: "Round 6d")
  const weekLock = useSharedValue(0); // 1 while a finger is on the calendar card
  const ignore = useSharedValue(0); // the current pager drag began on the card, or Home is showing Today or Due
  const vpos = useSharedValue(0); // Home's vertical page: 0 Home, 1 Today, 2 Due
  const [vpage, setVPage] = useState(0);
  const [quickCreating, setQuickCreating] = useState(false);
  const blurTarget = mainBlurTarget;
  const path = usePathname();
  // The app opens on Home. The two pages beside it are built once Home has been drawn, as work React may pause
  // for a touch, so the first frame pays for one screen and not three.
  const [beside, setBeside] = useState(false);
  useEffect(() => afterFirstFrame(() => startTransition(() => setBeside(true))), []);
  const insets = useSafeAreaInsets();
  const veil = useRotationVeil(landscape);

  // Stable for the pager's life, so the three pages (memoised below) do not render again when the page changes.
  const at = useRef({ page, vpage });
  useEffect(() => { at.current = { page, vpage }; }, [page, vpage]);
  const goTo = useCallback((to: number) => {
    const n = Math.max(FIRST_PAGE, to);
    if (at.current.vpage !== 0) { vpos.set(withSpring(0, spring.settle)); setVPage(0); }
    pos.set(withSpring(n, spring.settle));
    if (n !== at.current.page) haptic.tick();
    setPage(n);
  }, [pos, vpos]);

  // Notify DayPage imperatively when the user enters the Timeline so DayPage's three pages never re-render on page switch.
  const timelineFocusListeners = useRef(new Set<() => void>());
  const subscribeTimelineFocus = useCallback((fn: () => void) => {
    timelineFocusListeners.current.add(fn);
    return () => { timelineFocusListeners.current.delete(fn); };
  }, []);
  // For what is built only once the Timeline is in view: told on the way in, and at once if it mounts while there.
  const subscribeTimelineInView = useCallback((fn: () => void) => {
    if (at.current.page === PAGE.timeline) fn();
    return subscribeTimelineFocus(fn);
  }, [subscribeTimelineFocus]);
  const wasTimeline = useRef(page === PAGE.timeline);
  useEffect(() => {
    const onTimeline = page === PAGE.timeline;
    if (onTimeline && !wasTimeline.current) {
      for (const fn of timelineFocusListeners.current) fn();
    }
    wasTimeline.current = onTimeline;
  }, [page]);

  // Landscape is allowed only on the Timeline, and only while nothing is pushed over it. It shows the week.
  useOrientationPolicy(path === '/' && page === PAGE.timeline);

  // Pages with their own sideways swipes hand the pager only an edge strip (see EDGE_ONLY_PAGES).
  const edgeOnly = EDGE_ONLY_PAGES.has(page);
  // One config object per pan until something it reads changes: a new object rebuilds the gesture on the native side.
  const pagerPan = useCallback((enabled: boolean): PanGestureConfig => ({
    enabled,
    activeOffsetX: [-14, 14],
    failOffsetY: [-10, 10],
    onActivate: () => {
      'worklet';
      ignore.set(weekLock.get() || vpos.get() > 0.02 ? 1 : 0);
      start.value = pos.value;
    },
    onUpdate: e => {
      'worklet';
      if (ignore.get()) return;
      let v = start.value - e.translationX / W;
      if (v < FIRST_PAGE) v = FIRST_PAGE + (v - FIRST_PAGE) * 0.3;
      if (v > LAST_PAGE) v = LAST_PAGE + (v - LAST_PAGE) * 0.3;
      pos.value = v;
    },
    onDeactivate: e => {
      'worklet';
      if (ignore.get()) { ignore.set(0); return; }
      let n = Math.max(FIRST_PAGE, Math.min(LAST_PAGE, Math.round(pos.value)));
      // A flick moves one page from where the drag began, never two.
      if (e.velocityX < -450) n = Math.min(LAST_PAGE, Math.floor(start.value) + 1);
      if (e.velocityX > 450) n = Math.max(FIRST_PAGE, Math.ceil(start.value) - 1);
      pos.value = withSpring(n, spring.settle);
      scheduleOnRN(setPage, n);
    },
  }), [W, ignore, weekLock, vpos, start, pos]);
  const pan = usePanGesture(useMemo(() => pagerPan(!landscape && !edgeOnly), [pagerPan, landscape, edgeOnly]));
  const edgePan = usePanGesture(useMemo(() => pagerPan(!landscape && edgeOnly), [pagerPan, landscape, edgeOnly]));

  // Search (and anything else) can ask for a page; the pager moves once and clears the request.
  useEffect(() => useStore.subscribe((state, prev) => {
    if (state.requestedPage != null && state.requestedPage !== prev.requestedPage) {
      goTo(state.requestedPage);
      state.requestPage(null);
    }
  }), [goTo]);

  useEffect(() => {
    if ((page === PAGE.home && vpage === 0) || Platform.OS === 'web') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { goTo(PAGE.home); return true; });
    return () => sub.remove();
  }, [page, vpage, goTo]);

  const track = useAnimatedStyle(() => ({ transform: [{ translateX: -pos.value * W }] }));
  const holdingPage = useAnimatedStyle(() => pageStyle(pos.value, PAGE.holding, W));
  const homePage = useAnimatedStyle(() => pageStyle(pos.value, PAGE.home, W));
  const timelinePage = useAnimatedStyle(() => pageStyle(pos.value, PAGE.timeline, W));
  const fabInset = useMemo(() => (landscape ? { right: insets.right + 24, bottom: 16 } : undefined), [landscape, insets.right]);

  return (
    <View style={styles.root}>
      <BlurTargetView ref={blurTarget} style={styles.root}>
        <GestureDetector gesture={pan}>
          <Animated.View style={[styles.track, { width: W * (LAST_PAGE + 1) }, track]}>
            <Animated.View style={[{ width: W }, holdingPage]}>{beside && HoldingPage && <HoldingPage />}</Animated.View>
            <Animated.View style={[{ width: W }, homePage]}><HomePage collapse={collapse} lock={weekLock} vpos={vpos} pagerPos={pos} onVPage={setVPage} onPage={goTo} /></Animated.View>
            <Animated.View style={[{ width: W }, timelinePage]}>{beside && <DayPage subscribeFocus={subscribeTimelineFocus} subscribeInView={subscribeTimelineInView} onQuickCreate={setQuickCreating} />}</Animated.View>
          </Animated.View>
        </GestureDetector>
      </BlurTargetView>
      {!landscape && edgeOnly && (
        // Starts under the header so the chips and arrows there stay tappable.
        <GestureDetector gesture={edgePan}>
          <View style={[styles.edge, { top: insets.top + HEADER_HEIGHT, [homeEdge(page)]: 0 }]} />
        </GestureDetector>
      )}
      {/* A draft event's sheet takes the bottom of the screen, as in Google Calendar: no plus or page pill under it. */}
      {!landscape && !quickCreating && <PagerIndicator pos={pos} page={page} bottom={home.layout.fabBottom + (home.layout.fab - 34) / 2} onSearch={() => router.push('/search')} onAtlas={() => router.push('/delegate')} onPage={goTo} />}
      {!quickCreating && <PagerFab blurTarget={blurTarget} inset={fabInset} />}
      <RotationVeil veil={veil} />
    </View>
  );
}

/**
 * The quick-actions button with what it offers. It reads only the top task's id and title, so a clock tick or
 * unrelated plan change renders neither this button nor the pager around the three pages.
 */
const PagerFab = memo(function PagerFab({ blurTarget, inset }: { blurTarget: typeof mainBlurTarget; inset?: { right: number; bottom: number } }) {
  const top = useTopTask();
  // Top to bottom; the most-used action sits nearest the thumb.
  const actions = useMemo<FabAction[]>(() => [
    ...(LABS ? [{ key: 'delegate', title: 'Delegate', subtitle: 'Hand a task to an assistant', icon: 'send', onPress: () => router.push('/delegate') } satisfies FabAction] : []),
    { key: 'next', title: 'Next actions', subtitle: 'Ranked for your energy', icon: 'layers', onPress: () => router.push('/feed') },
    {
      key: 'focus', title: 'Start focus', subtitle: top ? top.title : 'Nothing ranked right now', icon: 'play',
      onPress: at => (top ? openFocus(top.id, at) : router.push('/feed')),
    },
    { key: 'event', title: 'Add an event', subtitle: 'Fixed in your plan', icon: 'calendar', onPress: () => { useStore.getState().requestPage(PAGE.timeline); requestQuickCreate('event'); } },
    { key: 'task', title: 'Add a task', subtitle: 'Type it, find the time', icon: 'plus', primary: true, onPress: () => { useStore.getState().requestPage(PAGE.timeline); requestQuickCreate('task'); } },
  ], [top]);
  const onDictated = useCallback((said: Said) => {
    const s = useStore.getState();
    // The setting cannot change while the menu is open, so this is the language that was recorded.
    const lang = voiceLangFor(s.voiceLang, deviceLocale());
    const r = routeFor(said, lang, { now: s.now, tz: s.settings.timeZone });
    if (r.to === 'capture') router.push({ pathname: '/capture', params: { title: r.title, ...(r.check ? { check: '1' } : {}) } });
    else if (r.to === 'voice-action') {
      holdUtterance({ text: said.text, lang, sure: said.sure }); // never in route params (rule 7)
      router.push('/voice-action');
    } else s.showToast('Didn’t catch that. Nothing saved.');
  }, []);
  // The Voice screen offers the pack; where the module cannot run there is nothing to offer, only typing.
  const onNoVoice = useCallback(() => {
    if (asr?.isSupported()) { useStore.getState().showToast(DICTATION_PROBLEM.no_pack); router.push('/voice'); return; }
    router.push('/capture');
    useStore.getState().showToast('Talking isn’t available in this version. Type it instead.');
  }, []);
  return <FabMenu actions={actions} blurTarget={blurTarget} inset={inset} onDictated={onDictated} onNoVoice={onNoVoice} />;
});

/** The veil lifts like a quick cross-fade: no overshoot, and instant with Reduce Motion (spring.snappy honours it). */
const VEIL_LIFT = landing(spring.snappy);

/**
 * Turning the phone resizes the native views at once, but React lays out the new orientation a few frames later
 * (the landscape week, or the portrait day). In between, Android would show the old layout stretched to the new
 * size, which reads as a stutter under the system's rotation. The veil covers exactly those frames in the
 * background colour: it goes up on the size change, the first moment JS hears of the turn, and lifts two frames
 * after the new layout has been committed, so the turn reads as one cross-fade.
 */
function useRotationVeil(landscape: boolean): SharedValue<number> {
  const veil = useSharedValue(0);
  const drawn = useRef(landscape);
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const sub = Dimensions.addEventListener('change', ({ window }: DimensionsPayload) => {
      if (window && (window.width > window.height) !== drawn.current) veil.set(1);
    });
    return () => sub.remove();
  }, [veil]);
  useLayoutEffect(() => {
    drawn.current = landscape;
    let second = 0;
    const first = requestAnimationFrame(() => { second = requestAnimationFrame(() => veil.set(withSpring(0, VEIL_LIFT))); });
    return () => { cancelAnimationFrame(first); cancelAnimationFrame(second); };
  }, [landscape, veil]);
  return veil;
}

function RotationVeil({ veil }: { veil: SharedValue<number> }) {
  const style = useAnimatedStyle(() => ({ opacity: veil.get(), display: veil.get() > 0.001 ? 'flex' : 'none' }));
  return <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.veil, style]} />;
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: paper.color.bg, overflow: 'hidden' },
  track: { flex: 1, flexDirection: 'row' },
  edge: { position: 'absolute', bottom: 0, width: EDGE_WIDTH },
  veil: { backgroundColor: paper.color.bg },
});
