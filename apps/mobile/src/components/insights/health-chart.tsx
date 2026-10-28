import { useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { Easing, ReduceMotion, interpolate, useAnimatedProps, useAnimatedReaction, useAnimatedStyle, useDerivedValue, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Svg, { Defs, LinearGradient, Path, Stop } from 'react-native-svg';
import { scheduleOnRN } from 'react-native-worklets';
import { haptic, spring } from '@/design/motion';
import { paper } from '@/design/paper-tokens';

const AnimatedPath = Animated.createAnimatedComponent(Path);
const H = 150;
const TOP = 28;
const BASE = 148;
const PLOT = BASE - TOP;
const BAR_W = 18;
/** Length of the draw-in timeline in ms; every element reads its own slice of it (see the "chart motion" frame in Paper). */
const TIMELINE_MS = 1200;

export interface HealthChartProps {
  kind: 'bars' | 'line';
  series: (number | undefined)[];
  range: { lo: number; hi: number } | null;
  color: string;
  width: number;
  /** Value text, for the pill and the accessibility label. */
  format(v: number): string;
  /** Date text for night `i` of the series, for the pill while scrubbing and the axis. */
  dayLabel(i: number): string;
  rangeLabel: string;
}

const ease = (x: number) => {
  'worklet';
  return 1 - (1 - x) * (1 - x) * (1 - x);
};
const slice = (t: number, from: number, to: number) => {
  'worklet';
  return Math.max(0, Math.min(1, (t - from) / (to - from)));
};

/**
 * Fourteen readings against the person's usual range. Draws once on arrival in the order the eye reads it
 * (band, bars or line, latest point, value pill); touch and hold reads any night, snapping with a light tick
 * and gliding back to the latest on release. Reduce Motion shows it finished.
 */
export function HealthChart(p: HealthChartProps) {
  const { series, range, kind, width: W } = p;
  const n = series.length;
  const last = useMemo(() => { for (let i = n - 1; i >= 0; i--) if (series[i] != null) return i; return -1; }, [series, n]);
  const geo = useMemo(() => {
    const vals = series.filter((v): v is number => v != null);
    if (!vals.length) return null;
    const lo = Math.min(...vals, range?.lo ?? Infinity);
    const hi = Math.max(...vals, range?.hi ?? -Infinity);
    const dMin = kind === 'bars' ? lo * 0.7 : lo - (hi - lo) * 0.2 - 1;
    const dMax = kind === 'bars' ? hi * 1.02 : hi + (hi - lo) * 0.2 + 1;
    const y = (v: number) => BASE - ((v - dMin) / (dMax - dMin)) * PLOT;
    const step = (W - (kind === 'bars' ? BAR_W : 8)) / (n - 1);
    const x = (i: number) => (kind === 'bars' ? BAR_W / 2 : 4) + i * step;
    const xs = series.map((_, i) => x(i));
    const ys = series.map(v => (v == null ? BASE : y(v)));
    // Each slot snaps to the nearest night that has a reading.
    const snap = series.map((_, i) => {
      let best = last;
      let bd = Infinity;
      series.forEach((v, j) => { if (v != null && Math.abs(j - i) < bd) { bd = Math.abs(j - i); best = j; } });
      return best;
    });
    let d = '';
    let len = 0;
    let prev = -1;
    series.forEach((v, i) => {
      if (v == null) { prev = -1; return; }
      d += `${prev < 0 ? 'M' : 'L'}${xs[i]!.toFixed(1)} ${ys[i]!.toFixed(1)} `;
      if (prev >= 0) len += Math.hypot(xs[i]! - xs[prev]!, ys[i]! - ys[prev]!);
      prev = i;
    });
    const first = series.findIndex(v => v != null);
    const area = `${d}L${xs[last]!.toFixed(1)} ${BASE} L${xs[first]!.toFixed(1)} ${BASE} Z`;
    return { xs, ys, snap, d, len: Math.ceil(len) + 1, area, yLo: range ? y(range.lo) : 0, yHi: range ? y(range.hi) : 0, y };
  }, [series, range, kind, W, n, last]);

  const t = useSharedValue(0);
  useEffect(() => { t.set(withTiming(TIMELINE_MS, { duration: TIMELINE_MS, easing: Easing.linear, reduceMotion: ReduceMotion.System })); }, [t]);

  const sel = useSharedValue(last);
  const scrubbing = useSharedValue(0);
  const [shown, setShown] = useState(last);
  const [scrub, setScrub] = useState(false);
  const xs = geo?.xs ?? [];
  const ys = geo?.ys ?? [];
  const selX = useDerivedValue(() => withSpring(xs[sel.get()] ?? 0, spring.snappy));
  const selY = useDerivedValue(() => withSpring(ys[sel.get()] ?? 0, spring.snappy));
  const pillW = useDerivedValue(() => withSpring(scrubbing.get() ? 138 : 64, spring.snappy));
  useAnimatedReaction(() => sel.get(), (cur, prev) => { if (cur !== prev) scheduleOnRN(setShown, cur); });

  const snap = geo?.snap ?? [];
  const pan = usePanGesture({
    activateAfterLongPress: 120,
    onActivate: () => { 'worklet'; scrubbing.set(1); scheduleOnRN(setScrub, true); },
    onUpdate: e => {
      'worklet';
      const slot = Math.max(0, Math.min(n - 1, Math.round(((e.x - (kind === 'bars' ? BAR_W / 2 : 4)) / Math.max(1, W - (kind === 'bars' ? BAR_W : 8))) * (n - 1))));
      const i = snap[slot] ?? slot;
      if (i !== sel.get()) { sel.set(i); scheduleOnRN(haptic.tick); }
    },
    onFinalize: () => { 'worklet'; scrubbing.set(0); sel.set(last); scheduleOnRN(setScrub, false); },
  });

  const band = useAnimatedStyle(() => ({ opacity: interpolate(t.get(), [0, 200], [0, 1], 'clamp') }));
  const lineProps = useAnimatedProps(() => ({ strokeDashoffset: (geo?.len ?? 0) * (1 - ease(slice(t.get(), 100, 800))) }));
  const areaStyle = useAnimatedStyle(() => ({ opacity: interpolate(t.get(), [300, 800], [0, 1], 'clamp') }));
  const markerStyle = useAnimatedStyle(() => ({ opacity: slice(t.get(), 800, 950), transform: [{ translateX: selX.get() - 9 }, { translateY: selY.get() - 9 }, { scale: ease(slice(t.get(), 800, 950)) }] }));
  const haloStyle = useAnimatedStyle(() => ({ opacity: 0.35 * (1 - slice(t.get(), 900, 1200)) + (scrubbing.get() ? 0.25 : 0), transform: [{ scale: 1 + 0.8 * slice(t.get(), 900, 1200) }] }));
  const guideStyle = useAnimatedStyle(() => ({ opacity: slice(t.get(), 850, 1050), left: selX.get(), top: 26, height: Math.max(0, selY.get() - 26 - (kind === 'bars' ? 2 : 7)) }));
  const pillStyle = useAnimatedStyle(() => ({
    opacity: slice(t.get(), 850, 1050), width: pillW.get(),
    transform: [{ translateX: Math.max(0, Math.min(W - pillW.get(), selX.get() - pillW.get() / 2)) }, { translateY: 6 * (1 - slice(t.get(), 850, 1050)) }],
  }));

  if (!geo) return null;
  const value = series[shown];
  const pillText = scrub || shown !== last ? `${p.dayLabel(shown)} · ${p.format(value ?? 0)}` : p.format(value ?? 0);
  const a11y = `${n} readings, latest ${last >= 0 ? p.format(series[last]!) : 'none'}${range ? `, usual range ${p.format(range.lo)} to ${p.format(range.hi)}` : ''}. Touch and hold to read a night.`;

  return (
    <View>
      <GestureDetector gesture={pan}>
        <View style={{ width: W, height: H }} accessible accessibilityLabel={a11y}>
          {range && (
            <Animated.View style={[styles.band, { top: geo.yHi, height: geo.yLo - geo.yHi, borderColor: p.color + '80', backgroundColor: p.color + '1A' }, band]} />
          )}
          {kind === 'bars' ? series.map((v, i) => (v == null ? null : (
            <Bar key={i} i={i} x={geo.xs[i]! - BAR_W / 2} h={BASE - geo.ys[i]!} color={p.color} t={t} sel={sel} />
          ))) : (
            <>
              <Animated.View style={[StyleSheet.absoluteFill, areaStyle]}>
                <Svg width={W} height={H}>
                  <Defs><LinearGradient id="fill" x1="0" y1="0" x2="0" y2="1"><Stop offset="0" stopColor={p.color} stopOpacity={0.28} /><Stop offset="1" stopColor={p.color} stopOpacity={0} /></LinearGradient></Defs>
                  <Path d={geo.area} fill="url(#fill)" />
                </Svg>
              </Animated.View>
              <Svg width={W} height={H} style={StyleSheet.absoluteFill}>
                <AnimatedPath d={geo.d} fill="none" stroke={p.color} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={geo.len} animatedProps={lineProps} />
              </Svg>
            </>
          )}
          <Animated.View pointerEvents="none" style={[styles.guide, { backgroundColor: p.color + '80' }, guideStyle]} />
          {kind === 'line' && (
            <>
              <Animated.View pointerEvents="none" style={[styles.halo, { backgroundColor: p.color }, markerStyle, haloStyle]} />
              <Animated.View pointerEvents="none" style={[styles.dot, { backgroundColor: p.color }, markerStyle]} />
            </>
          )}
          <Animated.View pointerEvents="none" style={[styles.pill, { backgroundColor: p.color }, pillStyle]}>
            <Text style={styles.pillText} numberOfLines={1}>{pillText}</Text>
          </Animated.View>
        </View>
      </GestureDetector>
      <View style={styles.axis}>
        <Text style={styles.axisText}>{p.dayLabel(0)}</Text>
        <Text style={[styles.axisText, { color: p.color }]}>{range ? p.rangeLabel : ''}</Text>
        <Text style={styles.axisText}>{last === n - 1 ? 'Latest' : p.dayLabel(n - 1)}</Text>
      </View>
    </View>
  );
}

function Bar({ i, x, h, color, t, sel }: { i: number; x: number; h: number; color: string; t: ReturnType<typeof useSharedValue<number>>; sel: ReturnType<typeof useSharedValue<number>> }) {
  const style = useAnimatedStyle(() => ({ height: h * ease(slice(t.get(), 100 + i * 30, 460 + i * 30)), opacity: sel.get() === i ? 1 : 0.45 }));
  return <Animated.View style={[styles.bar, { left: x, backgroundColor: color }, style]} />;
}

const styles = StyleSheet.create({
  band: { position: 'absolute', left: 0, right: 0, borderTopWidth: 1, borderBottomWidth: 1, borderStyle: 'dashed' },
  bar: { position: 'absolute', bottom: H - BASE, width: BAR_W, borderTopLeftRadius: 6, borderTopRightRadius: 6, borderBottomLeftRadius: 3, borderBottomRightRadius: 3 },
  guide: { position: 'absolute', width: 1 },
  halo: { position: 'absolute', left: 0, top: 0, width: 18, height: 18, borderRadius: 999 },
  dot: { position: 'absolute', left: 4, top: 4, width: 10, height: 10, borderRadius: 5 },
  pill: { position: 'absolute', left: 0, top: 0, height: 22, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  pillText: { color: paper.color.bg, fontSize: 13, fontWeight: '800', fontVariant: ['tabular-nums'] },
  axis: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 6 },
  axisText: { color: paper.color.textTertiary, fontSize: 13, lineHeight: 16 },
});
