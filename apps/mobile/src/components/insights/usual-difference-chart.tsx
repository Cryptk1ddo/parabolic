import { useCallback, useEffect, useMemo, useState } from 'react';
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import Animated, { Easing, ReduceMotion, useAnimatedProps, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { GestureDetector } from 'react-native-gesture-handler';
import Svg, { Circle, Line, Path, Rect, Text as SvgText } from 'react-native-svg';
import type { Instant } from '@parabolic/shared';
import { holdOpacity } from '@/components/insights/parts/motion';
import { useChartHold } from '@/components/insights/parts/use-chart-hold';
import { paper } from '@/design/paper-tokens';
import { nightShort } from '@/state/insights-sleep';
import { SIGNAL_DAYS, type SignalPage } from '@/state/insights-signal';

const AnimatedPath = Animated.createAnimatedComponent(Path);

/** Geometry from the "HRV" and "Resting heart rate" frames: 140 tall, a 22 tall day axis, 16 wide bars with radius 3, a 2 wide line. */
const H = 140, AXIS_H = 22, BAR_W = 16, BAR_R = 3, LINE_W = 2, DOT_R = 5, SIDE = 8, EDGE_LABEL_W = 34;
const DRAW_MS = 700;
/** The cobalt band: 16% of cobalt. */
const BAND_FILL = `${paper.color.accentCobalt}29`;

export interface UsualDifferenceChartProps {
  /** `line` draws the readings against the usual range; `bars` draws each day's difference from the usual. */
  kind: 'line' | 'bars';
  page: Pick<SignalPage, 'series' | 'range' | 'usual' | 'diffs'>;
  now: Instant;
  tz: string;
  onHold(i: number | null): void;
  held: number | null;
}

/** Fourteen days against the person's own usual. Draws once on arrival; hold and slide to read a day. Reduce Motion shows it finished. */
export function UsualDifferenceChart({ kind, page, now, tz, onHold, held }: UsualDifferenceChartProps) {
  const [w, setW] = useState(0);
  const onLayout = (e: LayoutChangeEvent) => setW(Math.round(e.nativeEvent.layout.width));
  const last = SIGNAL_DAYS - 1;
  const left = SIDE + (kind === 'bars' ? BAR_W / 2 : 0);
  const right = kind === 'line' ? EDGE_LABEL_W : SIDE + BAR_W / 2;
  const step = Math.max(0, (w - left - right) / last);
  const x = useCallback((i: number) => left + i * step, [left, step]);
  const { gesture, held: shared } = useChartHold({ count: SIGNAL_DAYS, x, onChange: onHold });

  const t = useSharedValue(0);
  useEffect(() => { t.set(withTiming(1, { duration: DRAW_MS, easing: Easing.out(Easing.cubic), reduceMotion: ReduceMotion.System })); }, [t]);
  const dimAll = useAnimatedStyle(() => ({ opacity: holdOpacity(shared.get(), -2) }));

  const line = useMemo(() => {
    if (kind !== 'line' || !w) return null;
    const vals = page.series.filter((v): v is number => v != null);
    if (!vals.length) return null;
    const lo = Math.min(...vals, page.range?.lo ?? Infinity);
    const hi = Math.max(...vals, page.range?.hi ?? -Infinity);
    const pad = Math.max(1, (hi - lo) * 0.15);
    const y = (v: number) => 6 + (1 - (v - (lo - pad)) / (hi + pad - (lo - pad))) * (H - 12);
    let d = '';
    let len = 0;
    let prev = -1;
    page.series.forEach((v, i) => {
      if (v == null) { prev = -1; return; }
      d += `${prev < 0 ? 'M' : 'L'}${x(i).toFixed(1)} ${y(v).toFixed(1)} `;
      if (prev >= 0) len += Math.hypot(x(i) - x(prev), y(v) - y(page.series[prev]!));
      prev = i;
    });
    return { d, len: Math.ceil(len) + 1, y };
  }, [kind, w, page.series, page.range, x]);

  const lineProps = useAnimatedProps(() => ({ strokeDashoffset: (line?.len ?? 0) * (1 - t.get()) }));

  const bars = useMemo(() => {
    if (kind !== 'bars') return null;
    const max = Math.max(3, ...page.diffs.map(d => Math.abs(d ?? 0)));
    const zero = H / 2;
    return { zero, scale: (H / 2 - 8) / max };
  }, [kind, page.diffs]);

  const dayX = (i: number) => x(i);
  const lastX = dayX(last);
  const endV = page.series[last];

  return (
    <GestureDetector gesture={gesture}>
      <View onLayout={onLayout} style={{ height: H + AXIS_H }}>
        {w > 0 && (
          <>
            <Svg width={w} height={H + AXIS_H} style={StyleSheet.absoluteFill}>
              {line && page.range ? (
                <>
                  <Rect x={0} y={line.y(page.range.hi)} width={w - EDGE_LABEL_W + 6} height={Math.max(2, line.y(page.range.lo) - line.y(page.range.hi))} rx={4} fill={BAND_FILL} />
                  {page.usual != null ? <Line x1={0} x2={w - EDGE_LABEL_W + 6} y1={line.y(page.usual)} y2={line.y(page.usual)} stroke={paper.color.textTertiary} strokeWidth={1} /> : null}
                  <SvgText x={w} y={line.y(page.range.hi) - 4} textAnchor="end" fontSize={13} fill={paper.color.textTertiary}>{Math.round(page.range.hi)}</SvgText>
                  <SvgText x={w} y={line.y(page.range.lo) + 14} textAnchor="end" fontSize={13} fill={paper.color.textTertiary}>{Math.round(page.range.lo)}</SvgText>
                </>
              ) : null}
              {bars ? <Line x1={0} x2={w} y1={bars.zero} y2={bars.zero} stroke={paper.color.textTertiary} strokeOpacity={0.6} strokeWidth={1} /> : null}
              {held != null ? <Rect x={x(held) - step / 2} y={0} width={Math.max(step, BAR_W)} height={H} rx={4} fill={paper.color.surfaceChip} /> : null}
              <SvgText x={dayX(0)} y={H + 17} textAnchor="start" fontSize={13} fill={paper.color.textTertiary}>{nightShort(-last, now, tz)}</SvgText>
              <SvgText x={lastX} y={H + 17} textAnchor="end" fontSize={13} fontWeight="700" fill={paper.color.textPrimary}>Today</SvgText>
            </Svg>
            {line ? (
              <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, dimAll]}>
                <Svg width={w} height={H}>
                  <AnimatedPath d={line.d} fill="none" stroke={paper.color.accentCobalt} strokeWidth={LINE_W} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={line.len} animatedProps={lineProps} />
                </Svg>
              </Animated.View>
            ) : null}
            {line ? (
              <Svg width={w} height={H} style={StyleSheet.absoluteFill} pointerEvents="none">
                {endV != null && held == null ? <Circle cx={lastX} cy={line.y(endV)} r={DOT_R} fill={paper.color.textPrimary} /> : null}
                {held != null && page.series[held] != null ? <Circle cx={x(held)} cy={line.y(page.series[held]!)} r={DOT_R} fill={paper.color.textPrimary} /> : null}
              </Svg>
            ) : null}
            {bars ? page.diffs.map((d, i) => <DiffMark key={i} i={i} d={d} cx={x(i)} zero={bars.zero} scale={bars.scale} shared={shared} t={t} />) : null}
          </>
        )}
      </View>
    </GestureDetector>
  );
}

function DiffMark({ i, d, cx, zero, scale, shared, t }: { i: number; d: number | undefined; cx: number; zero: number; scale: number; shared: ReturnType<typeof useChartHold>['held']; t: ReturnType<typeof useSharedValue<number>> }) {
  const grow = d != null ? Math.max(2, Math.abs(d) * scale) : 0;
  const up = d != null && d > 0;
  const style = useAnimatedStyle(() => ({
    opacity: holdOpacity(shared.get(), i),
    height: grow * t.get(),
    top: up ? zero - grow * t.get() : zero,
  }));
  if (d == null) {
    // No reading: a dashed mark on the zero line, never a zero or a low bar.
    return <View pointerEvents="none" style={[styles.gap, { left: cx - BAR_W / 2, top: zero - 8 }]} />;
  }
  if (d === 0) return <View pointerEvents="none" style={[styles.usual, { left: cx - 3, top: zero - 3 }]} />;
  return <Animated.View pointerEvents="none" style={[styles.bar, { left: cx - BAR_W / 2, backgroundColor: up ? paper.color.accentYellow : paper.color.accentCobalt }, style]} />;
}

const styles = StyleSheet.create({
  bar: { position: 'absolute', width: BAR_W, borderRadius: BAR_R },
  usual: { position: 'absolute', width: 6, height: 6, borderRadius: 3, backgroundColor: paper.color.textSecondary },
  gap: { position: 'absolute', width: BAR_W, height: 16, borderRadius: BAR_R, borderWidth: 1.5, borderStyle: 'dashed', borderColor: paper.color.textTertiary, opacity: 0.55 },
});
