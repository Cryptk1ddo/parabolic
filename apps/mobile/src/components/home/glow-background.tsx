import { memo, useCallback, useState } from 'react';
import { AppState, StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import { useFocusEffect } from 'expo-router';
import Animated, { useAnimatedStyle, useFrameCallback, useReducedMotion, useSharedValue, type SharedValue } from 'react-native-reanimated';
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg';
import { useShallow } from 'zustand/react/shallow';
import { DRIFT_AT_REST, driftPose } from '@/design/drift';
import { paper } from '@/design/paper-tokens';
import { capacityAtNow } from '@/state/engine';
import { dimSky, isLowCapacityDay, skyAt, type Sky } from '@/state/sky';
import { useStore } from '@/state/store';
import { useWeather } from '@/state/weather';
import type { Place } from '@/weather/types';

let lastSky: { now: number; tz: string; place: Place | null; low: boolean; sky: Sky } | null = null;
function skyFor(now: number, tz: string, place: Place | null, low: boolean): Sky {
  if (lastSky && lastSky.now === now && lastSky.tz === tz && lastSky.place === place && lastSky.low === low) return lastSky.sky;
  const raw = skyAt(now, tz, place);
  const sky = low ? dimSky(raw) : raw;
  lastSky = { now, tz, place, low, sky };
  return sky;
}

/**
 * The drift is slow (at most about 15 pt a second), so its pose is worked out 30 times a second, not on every frame.
 * Each new pose is a style update on two full-screen layers; at 120 Hz that was 120 a second for as long as Home
 * was open, under every scroll and swipe.
 */
const DRIFT_STEP_MS = 1000 / 30;

/** How far each glow's layer overhangs the screen, so drifting never shows its edge. */
const OVER_X = 0.25;
const OVER_Y = 0.1;

/**
 * Two stacked radial glows, coloured by the day's sky: a bright bloom at the top edge (brightest right of
 * centre) and a deeper band beneath it, fading to near-black by ~55% of the height. A low-capacity day dims them.
 * Each glow is drawn once to its own layer and only that layer moves, which keeps the drift cheap. It runs while
 * the screen is on show and the app is open, and holds still under Reduce Motion.
 */
export const GlowBackground = memo(function GlowBackground({ pager, pagerIndex = 0 }: {
  /** On a page of the main pager: its position and this page's index. The sky holds still while the page is fully off screen. */
  pager?: SharedValue<number>; pagerIndex?: number;
}) {
  const [size, setSize] = useState({ w: 402, h: 874 });
  const onLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    if (width && height) setSize({ w: width, h: height });
  };
  const { w, h } = size;
  const place = useWeather(s => s.place);
  const [bloom, bloomMid, band, bandLow] = useStore(useShallow(s => skyFor(s.now, s.settings.timeZone, place, isLowCapacityDay(capacityAtNow(s)))));

  const reduce = useReducedMotion();
  // Frame time is shared by every aura, so moving between screens never makes the glow jump.
  const seconds = useSharedValue(0);
  const clock = useFrameCallback(frame => {
    // Off screen: nothing to draw. Time is absolute, so it is right again on the first frame the page shows an edge.
    if (pager && Math.abs(pager.get() - pagerIndex) >= 1) return;
    const t = frame.timestamp;
    if (t - seconds.get() * 1000 < DRIFT_STEP_MS) return;
    seconds.set(t / 1000);
  }, false);
  useFocusEffect(useCallback(() => {
    if (reduce) return undefined;
    clock.setActive(AppState.currentState === 'active');
    const sub = AppState.addEventListener('change', state => clock.setActive(state === 'active'));
    return () => { sub.remove(); clock.setActive(false); };
  }, [clock, reduce]));

  const bloomLayer = useAnimatedStyle(() => {
    const p = reduce ? DRIFT_AT_REST : driftPose(seconds.get());
    return { transform: [{ translateX: p.bloomX * w }, { translateY: p.bloomY * h }, { scale: p.bloomScale }] };
  });
  const bandLayer = useAnimatedStyle(() => {
    const p = reduce ? DRIFT_AT_REST : driftPose(seconds.get());
    return { transform: [{ translateX: p.bandX * w }, { translateY: p.bandY * h }] };
  });

  const ox = w * OVER_X, oy = h * OVER_Y;
  const lw = w + ox * 2, lh = h + oy * 2;
  const layer = { left: -ox, top: -oy, width: lw, height: lh };
  const bloomCx = ox + w * 0.76, bloomCy = oy - h * 0.01;
  return (
    <View style={[StyleSheet.absoluteFill, styles.base]} onLayout={onLayout} pointerEvents="none">
      <Animated.View renderToHardwareTextureAndroid style={[styles.layer, layer, bandLayer]}>
        <Svg width={lw} height={lh}>
          <Defs>
            <RadialGradient id="band" cx={ox + w * 0.6} cy={oy + h * 0.2} rx={w * 0.95} ry={h * 0.32} gradientUnits="userSpaceOnUse">
              <Stop offset="0" stopColor={band} stopOpacity={1} />
              <Stop offset="0.5" stopColor={bandLow} stopOpacity={0.85} />
              <Stop offset="1" stopColor={paper.color.bg} stopOpacity={0} />
            </RadialGradient>
          </Defs>
          <Rect x={0} y={0} width={lw} height={lh} fill="url(#band)" />
        </Svg>
      </Animated.View>
      <Animated.View renderToHardwareTextureAndroid style={[styles.layer, layer, { transformOrigin: [bloomCx, bloomCy, 0] }, bloomLayer]}>
        <Svg width={lw} height={lh}>
          <Defs>
            <RadialGradient id="bloom" cx={bloomCx} cy={bloomCy} rx={w * 0.85} ry={h * 0.2} gradientUnits="userSpaceOnUse">
              <Stop offset="0" stopColor={bloom} stopOpacity={1} />
              <Stop offset="0.45" stopColor={bloomMid} stopOpacity={0.9} />
              <Stop offset="1" stopColor={bloomMid} stopOpacity={0} />
            </RadialGradient>
          </Defs>
          <Rect x={0} y={0} width={lw} height={lh} fill="url(#bloom)" />
        </Svg>
      </Animated.View>
    </View>
  );
});

const styles = StyleSheet.create({
  base: { backgroundColor: paper.color.bg, overflow: 'hidden' },
  layer: { position: 'absolute' },
});
