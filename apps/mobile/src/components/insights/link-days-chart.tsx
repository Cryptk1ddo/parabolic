import { useCallback, useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import Animated, { Easing, ReduceMotion, useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import { GestureDetector } from 'react-native-gesture-handler';
import type { LinkResult } from '@parabolic/scheduler';
import { holdOpacity } from '@/components/insights/parts/motion';
import { useChartHold } from '@/components/insights/parts/use-chart-hold';
import { paper } from '@/design/paper-tokens';
import { stackOffsets } from '@/state/insights';
import { groupLabels, minutesText, outcomeText } from '@/state/insights-links';

/** One row is a heading of 40 and a plot of 34; dots have radius 5 and the average is a white bar 3 wide. */
export const HEAD_H = 40, PLOT_H = 34, ROW_H = HEAD_H + PLOT_H, DOT_R = 5, AVG_W = 3, AVG_H = 26, AXIS_H = 22;
const PLOT_MIN = 120;
export const WITH_COLOR = paper.color.accentCobalt;
export const WITHOUT_COLOR = paper.phase.light;

/** One shared axis for both rows: it always holds every outcome and zero, with a little room at each end. */
export function daysScale(outcomes: number[]): { min: number; max: number; place(v: number): number } {
  const a = Math.min(0, ...outcomes), b = Math.max(0, ...outcomes);
  const span = b - a || 1;
  const pad = span * 0.06;
  const min = a - pad, max = b + pad;
  return { min, max, place: v => (v - min) / (max - min) };
}

const mean = (xs: number[]) => xs.reduce((n, x) => n + x, 0) / xs.length;

export interface LinkDaysChartProps {
  result: LinkResult;
  onHold(i: number | null): void;
}

/** Every day behind a link, as dots on one axis in two rows (days with, days without), each with a white bar for its average. Hold to read a day. */
export function LinkDaysChart({ result, onHold }: LinkDaysChartProps) {
  const [w, setW] = useState(0);
  const onLayout = (e: LayoutChangeEvent) => setW(Math.round(e.nativeEvent.layout.width));
  const plotW = Math.max(PLOT_MIN, w);
  const scale = useMemo(() => daysScale(result.days.map(d => d.outcome)), [result.days]);
  const x = useCallback((i: number) => scale.place(result.days[i]?.outcome ?? 0) * plotW, [scale, result.days, plotW]);
  const { gesture, held } = useChartHold({ count: result.days.length, x, onChange: onHold });
  const labels = groupLabels(result.id);
  const rows = (['with', 'without'] as const).map(g => ({ group: g, title: g === 'with' ? labels.withLabel : labels.withoutLabel, color: g === 'with' ? WITH_COLOR : WITHOUT_COLOR }));
  const per = result.id === 'weekend_shift' ? 'week' : 'day';

  return (
    <View>
      <GestureDetector gesture={gesture}>
        <View onLayout={onLayout} style={{ height: ROW_H * rows.length }}>
          {w > 0 && rows.map((row, r) => {
            const mine = result.days.map((d, i) => ({ d, i })).filter(({ d }) => d.group === row.group);
            const xs = mine.map(({ d }) => scale.place(d.outcome) * plotW);
            const ys = stackOffsets(xs, DOT_R * 2 + 1);
            const n = mine.length;
            const avg = n ? mean(mine.map(({ d }) => d.outcome)) : null;
            return (
              <View key={row.group} pointerEvents="none" style={[styles.row, { top: r * ROW_H }]}>
                <View style={styles.head}>
                  <Text style={styles.title}>{row.title}</Text>
                  <Text style={styles.count}>{`${n} ${n === 1 ? per : `${per}s`}${avg != null ? `, average ${outcomeText(result.id, avg)}` : ''}`}</Text>
                </View>
                <View style={{ width: plotW, height: PLOT_H }}>
                  <View style={[styles.zero, { left: Math.round(scale.place(0) * plotW) }]} />
                  {mine.map(({ i }, k) => (
                    <Dot key={i} i={i} k={k} left={xs[k]! - DOT_R} top={PLOT_H / 2 + ys[k]! - DOT_R} color={row.color} held={held} />
                  ))}
                  {avg != null ? <Average left={scale.place(avg) * plotW - AVG_W / 2} delay={150 + n * 30} /> : null}
                </View>
              </View>
            );
          })}
        </View>
      </GestureDetector>
      <View style={[styles.axis, { width: plotW }]}>
        <Text style={[styles.axisText, { left: 0 }]}>{axisText(result, scale.min)}</Text>
        <Text style={[styles.axisText, { right: 0 }]}>{axisText(result, scale.max)}</Text>
      </View>
    </View>
  );
}

/** An end of the axis, rounded so it never claims more than the chart can show. */
function axisText(r: LinkResult, v: number): string {
  if (r.id === 'slept_7h') return minutesText(Math.max(0, v));
  return outcomeText(r.id, v).replace(/^asleep /, '');
}

const fadeIn = (delay: number) => withDelay(delay, withTiming(1, { duration: 240, easing: Easing.out(Easing.cubic), reduceMotion: ReduceMotion.System }));

function Dot({ i, k, left, top, color, held }: { i: number; k: number; left: number; top: number; color: string; held: ReturnType<typeof useChartHold>['held'] }) {
  const t = useSharedValue(0);
  useEffect(() => { t.set(fadeIn(Math.min(k, 20) * 20)); }, [t, k]);
  const style = useAnimatedStyle(() => ({ opacity: t.get() * holdOpacity(held.get(), i) }));
  return <Animated.View style={[styles.dot, { left, top, backgroundColor: color }, style]} />;
}

/** The average is drawn last, over the dots. */
function Average({ left, delay }: { left: number; delay: number }) {
  const t = useSharedValue(0);
  useEffect(() => { t.set(fadeIn(delay)); }, [t, delay]);
  const style = useAnimatedStyle(() => ({ opacity: t.get() }));
  return <Animated.View style={[styles.avg, { left }, style]} />;
}

const styles = StyleSheet.create({
  row: { position: 'absolute', left: 0, right: 0, height: ROW_H },
  head: { height: HEAD_H, justifyContent: 'center' },
  title: { color: paper.color.textPrimary, fontSize: 15, lineHeight: 20, fontWeight: '700' },
  count: { color: paper.color.textSecondary, fontSize: 13, lineHeight: 16 },
  zero: { position: 'absolute', top: 0, bottom: 0, width: 1, backgroundColor: paper.color.planLine },
  dot: { position: 'absolute', width: DOT_R * 2, height: DOT_R * 2, borderRadius: DOT_R },
  avg: { position: 'absolute', top: (PLOT_H - AVG_H) / 2, width: AVG_W, height: AVG_H, borderRadius: AVG_W / 2, backgroundColor: paper.color.textPrimary },
  axis: { height: AXIS_H, paddingTop: paper.space.xs },
  axisText: { position: 'absolute', top: paper.space.xs, color: paper.color.textTertiary, fontSize: 13, lineHeight: 16, fontVariant: ['tabular-nums'] },
});
