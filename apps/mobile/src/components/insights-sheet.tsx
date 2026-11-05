import { useEffect, useRef } from 'react';
import { BackHandler, Platform, StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated, { interpolate, useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { BlurView } from 'expo-blur';
import { router } from 'expo-router';
import { InsightsPage } from './insights-page';
import { mainBlurTarget } from '@/design/blur-target';
import { haptic, spring } from '@/design/motion';
import { paper } from '@/design/paper-tokens';

/** How small the page is when it appears at the ring. */
const FROM = 0.2;

/**
 * Insights, opened from the readiness ring, the way Revolut opens Analytics from its chart button: a small copy of
 * the whole page appears at the ring and grows to fill the screen around that point, landing a touch past full size
 * and settling, while Home blurs and darkens behind it. The page is never clipped to a card; it floats over the blur.
 * Closing plays it back into the ring. The route is a transparent modal, so Home stays mounted behind.
 */
export function InsightsSheet({ origin }: { origin: { x: number; y: number } }) {
  const { width: W, height: H } = useWindowDimensions();
  const t = useSharedValue(0);
  const draw = useSharedValue(0); // held at 0: the rings draw in once, as the page arrives
  const closing = useRef(false);

  useEffect(() => { t.set(withSpring(1, spring.zoom)); }, [t]);

  const back = () => { if (router.canGoBack()) router.back(); };
  const close = () => {
    if (closing.current) return;
    closing.current = true;
    haptic.tap();
    t.set(withSpring(0, { ...spring.zoom, overshootClamping: true }, done => { if (done) scheduleOnRN(back); }));
  };

  useEffect(() => {
    if (Platform.OS === 'web') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { close(); return true; });
    return () => sub.remove();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Scale about the ring: a point p (from the centre) lands at s·p + (o − c)(1 − s), so the ring's point stays put.
  const page = useAnimatedStyle(() => {
    const v = t.get();
    const s = FROM + (1 - FROM) * v;
    return {
      opacity: interpolate(v, [0, 0.35], [0, 1], 'clamp'),
      transform: [{ translateX: (origin.x - W / 2) * (1 - s) }, { translateY: (origin.y - H / 2) * (1 - s) }, { scale: s }],
    };
  });
  const behind = useAnimatedStyle(() => ({ opacity: Math.max(0, Math.min(1, t.get())) }));

  return (
    <View style={styles.root}>
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, behind]}>
        <BlurView intensity={60} tint="dark" style={StyleSheet.absoluteFill}
          {...(Platform.OS === 'android' ? { blurTarget: mainBlurTarget, blurMethod: 'dimezisBlurViewSdk31Plus' as const } : {})} />
        <View style={[StyleSheet.absoluteFill, styles.dim]} />
      </Animated.View>
      <Animated.View style={[styles.page, page]}>
        <InsightsPage pos={draw} onClose={close} bare />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  dim: { backgroundColor: paper.color.scrim },
  page: { flex: 1 },
});
