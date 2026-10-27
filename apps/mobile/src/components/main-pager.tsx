import { useEffect, useRef, useState } from 'react';
import { BackHandler, Platform, StyleSheet, View, useWindowDimensions, type HostInstance } from 'react-native';
import Animated, { useAnimatedStyle, useDerivedValue, useSharedValue, withSpring } from 'react-native-reanimated';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import { scheduleOnRN } from 'react-native-worklets';
import { router } from 'expo-router';
import { BlurTargetView } from 'expo-blur';
import { DayPage } from './day/day-page';
import { FabMenu, type FabAction } from './fab-menu';
import { HomePage } from './home/home-page';
import { PagerIndicator } from './pager-indicator';
import { Icon } from '@/design/primitives';
import { home } from '@/design/home-tokens';
import { haptic, spring } from '@/design/motion';
import { useRanking } from '@/state/engine';
import { useStore } from '@/state/store';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/**
 * The two main screens side by side: Home (the brief) and Day (timeline + energy).
 * A horizontal pan pages between them; it fails on vertical movement, so the Home
 * calendar's collapse drag and the Day timeline's scroll keep working.
 */
export function MainPager() {
  const { width: W } = useWindowDimensions();
  const pos = useSharedValue(0); // 0 = Home, 1 = Day; fractional while dragging
  const start = useSharedValue(0);
  const [page, setPage] = useState(0);
  const collapse = useSharedValue(0);
  const blurTarget = useRef<HostInstance | null>(null);
  const top = useRanking().ranked[0];
  const insets = useSafeAreaInsets();

  const goTo = (n: number) => {
    pos.set(withSpring(n, spring.settle));
    if (n !== page) haptic.tick();
    setPage(n);
  };

  const pan = usePanGesture({
    activeOffsetX: [-14, 14],
    failOffsetY: [-10, 10],
    onActivate: () => {
      'worklet';
      start.value = pos.value;
    },
    onUpdate: e => {
      'worklet';
      let v = start.value - e.translationX / W;
      if (v < 0) v *= 0.3;
      if (v > 1) v = 1 + (v - 1) * 0.3;
      pos.value = v;
    },
    onDeactivate: e => {
      'worklet';
      let n = Math.round(pos.value);
      if (e.velocityX < -450) n = 1;
      if (e.velocityX > 450) n = 0;
      pos.value = withSpring(n, spring.settle);
      scheduleOnRN(setPage, n);
    },
  });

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
    if (page === 0 || Platform.OS === 'web') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { goTo(0); return true; });
    return () => sub.remove();
  }, [page]); // eslint-disable-line react-hooks/exhaustive-deps

  const track = useAnimatedStyle(() => ({ transform: [{ translateX: -pos.value * W }] }));
  // FAB glow: blooms with the week view on Home, a steady soft glow on Day.
  const glow = useDerivedValue(() => {
    const p = Math.max(0, Math.min(1, pos.value));
    return Math.max(0, Math.min(1, collapse.value)) * (1 - p) + 0.55 * p;
  });

  const actions: FabAction[] = [
    { key: 'task', title: 'Add a task', subtitle: 'Type it; Parabolic finds the time', icon: <Icon n="plus" s={18} />, onPress: () => router.push('/capture') },
    {
      key: 'focus', title: 'Start focus', subtitle: top ? top.task.title : 'Nothing ranked right now', icon: <Icon n="play" s={16} />,
      onPress: () => (top ? router.push(`/focus/${top.task.id}`) : router.push('/feed')),
    },
    { key: 'next', title: 'Next actions', subtitle: 'Ranked for your energy and calendar', icon: <Icon n="layers" s={18} />, onPress: () => router.push('/feed') },
  ];

  return (
    <View style={styles.root}>
      <BlurTargetView ref={blurTarget} style={styles.root}>
        <GestureDetector gesture={pan}>
          <Animated.View style={[styles.track, { width: W * 2 }, track]}>
            <View style={{ width: W }}><HomePage collapse={collapse} pager={pos} onPage={goTo} /></View>
            <View style={{ width: W }}><DayPage active={page === 1} /></View>
          </Animated.View>
        </GestureDetector>
      </BlurTargetView>
      <PagerIndicator pos={pos} page={page} bottom={insets.bottom + home.layout.fabBottom + (home.layout.fab - 34) / 2} onSearch={() => router.push('/search')} onHome={() => goTo(0)} />
      <FabMenu actions={actions} glow={glow} blurTarget={blurTarget} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000000' },
  track: { flex: 1, flexDirection: 'row' },
});
