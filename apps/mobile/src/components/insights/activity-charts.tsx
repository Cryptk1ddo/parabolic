import { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { Easing, ReduceMotion, useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import { paper } from '@/design/paper-tokens';
import { type EstimateRow } from '@/state/insights';

/** Elapsed ms of the draw-in, 0 to `ms`; every element reads its own slice of it. Reduce Motion lands on the end. */
function useDrawClock(ms: number): SharedValue<number> {
  const t = useSharedValue(0);
  useEffect(() => { t.set(withTiming(ms, { duration: ms, easing: Easing.linear, reduceMotion: ReduceMotion.System })); }, [t, ms]);
  return t;
}
const slice = (t: number, from: number, to: number) => {
  'worklet';
  return Math.max(0, Math.min(1, (t - from) / (to - from)));
};
const ease = (x: number) => {
  'worklet';
  return 1 - (1 - x) * (1 - x) * (1 - x);
};

const BASE = 118;
const PLOT = 98;

/**
 * A week of completed-task counts. Bars grow from the baseline 30 ms apart; days that have not happened are flat lines.
 * Today, when `planned` is given, is a dashed outline for everything planned, filled to what is done.
 */
export function WeekBars({ counts, letters, todayIndex, planned, width }: { counts: number[]; letters: string[]; todayIndex: number | null; planned: number; width: number }) {
  const t = useDrawClock(900);
  const max = Math.max(1, ...counts, todayIndex != null ? planned : 0);
  const col = width / 7;
  return (
    <View style={{ width, height: 150 }} accessible accessibilityLabel={`Tasks done this week: ${counts.join(', ')}`}>
      <View style={[styles.base, { width }]} />
      {counts.map((c, i) => (
        <WeekBar key={i} i={i} t={t} x={i * col + (col - 36) / 2} h={(c / max) * PLOT} count={c} today={i === todayIndex}
          ghostH={i === todayIndex ? (Math.max(planned, c) / max) * PLOT : 0} future={todayIndex != null ? i > todayIndex : false} planned={planned} />
      ))}
      <View style={styles.letters}>
        {letters.map((l, i) => <Text key={i} style={[styles.letter, { width: col }, i === todayIndex && { color: paper.color.accentCobalt, fontWeight: '700' }]}>{l}</Text>)}
      </View>
    </View>
  );
}

function WeekBar({ i, t, x, h, count, today, ghostH, future, planned }: { i: number; t: SharedValue<number>; x: number; h: number; count: number; today: boolean; ghostH: number; future: boolean; planned: number }) {
  const grow = useAnimatedStyle(() => ({ height: Math.max(2, h * ease(slice(t.get(), 50 + i * 30, 410 + i * 30))) }));
  const fade = useAnimatedStyle(() => ({ opacity: slice(t.get(), 350 + i * 30, 600 + i * 30) }));
  if (future || (count === 0 && !today)) return <View style={[styles.flat, { left: x }]} />;
  return (
    <>
      {today && ghostH > 0 && <View style={[styles.ghost, { left: x, height: ghostH, bottom: 150 - BASE }]} />}
      <Animated.View style={[styles.bar, { left: x, backgroundColor: today ? paper.color.accentCobalt : paper.color.accentCobalt + '66' }, grow]} />
      <Animated.Text style={[styles.count, { left: x, bottom: 150 - BASE + (today ? ghostH : h) + 4 }, today && styles.countToday, fade]}>
        {today ? `${count} of ${Math.max(planned, count)}` : count}
      </Animated.Text>
    </>
  );
}

/** One segment per decided suggestion: accepted ones fill left to right 60 ms apart, declined ones stay grey. */
export function Segments({ accepted }: { accepted: boolean[] }) {
  const t = useDrawClock(100 + accepted.length * 60 + 300);
  return (
    <View style={styles.segments} accessible accessibilityLabel={`${accepted.filter(Boolean).length} accepted, ${accepted.filter(a => !a).length} declined`}>
      {accepted.map((a, i) => <Segment key={i} i={i} t={t} accepted={a} />)}
    </View>
  );
}

function Segment({ i, t, accepted }: { i: number; t: SharedValue<number>; accepted: boolean }) {
  const fill = useAnimatedStyle(() => ({ width: `${ease(slice(t.get(), 100 + i * 60, 400 + i * 60)) * 100}%` }));
  return (
    <View style={styles.segment}>
      {accepted ? <Animated.View style={[styles.segmentFill, fill]} /> : <View style={[styles.segmentFill, { width: '100%', backgroundColor: paper.color.eventOutline }]} />}
    </View>
  );
}

/** Planned (grey) and actual bars per task on one minute scale. Each pair extends from zero 80 ms apart, then the difference fades in. */
export function PlanActualBars({ rows, width }: { rows: EstimateRow[]; width: number }) {
  const t = useDrawClock(rows.length * 160 + 900);
  const top = Math.max(15, Math.ceil(Math.max(...rows.map(r => Math.max(r.plannedMin, r.actualMin))) / 15) * 15);
  const px = (min: number) => {
    'worklet';
    return (min / top) * width;
  };
  const ticks = Array.from({ length: top / 15 + 1 }, (_, i) => i * 15);
  return (
    <View style={{ width }}>
      <View>
        {ticks.map(m => <View key={m} style={[styles.grid, { left: Math.min(px(m), width - 1) }]} />)}
        {rows.map((r, i) => <PlanActualRow key={r.taskId} r={r} i={i} t={t} px={px} total={rows.length} />)}
      </View>
      <View style={styles.ticks}>
        {ticks.map(m => <Text key={m} style={[styles.tick, { left: Math.min(px(m), width - 40) }]}>{m === top ? `${m} min` : m}</Text>)}
      </View>
    </View>
  );
}

function PlanActualRow({ r, i, t, px, total }: { r: EstimateRow; i: number; t: SharedValue<number>; px(m: number): number; total: number }) {
  const planned = useAnimatedStyle(() => ({ width: Math.max(4, px(r.plannedMin) * ease(slice(t.get(), 100 + i * 160, 500 + i * 160))) }));
  const actual = useAnimatedStyle(() => ({ width: Math.max(4, px(r.actualMin) * ease(slice(t.get(), 180 + i * 160, 580 + i * 160))) }));
  const delta = useAnimatedStyle(() => ({ opacity: slice(t.get(), 100 + total * 160, 400 + total * 160) }));
  const tint = r.diff > 0 ? paper.color.accentYellow : paper.color.textPrimary;
  return (
    <View style={styles.pair} accessible accessibilityLabel={`${r.title}: planned ${r.plannedMin} minutes, actual ${r.actualMin}`}>
      <View style={styles.pairHead}>
        <Text style={styles.pairTitle} numberOfLines={1}>{r.title}</Text>
        <Animated.Text style={[styles.pairDelta, { color: tint }, delta]}>{r.diff === 0 ? 'On plan' : `${r.diff > 0 ? '+' : ''}${r.diff} min`}</Animated.Text>
      </View>
      <Animated.View style={[styles.hbar, { backgroundColor: paper.color.eventOutline }, planned]} />
      <Animated.View style={[styles.hbar, { backgroundColor: tint, marginTop: 6 }, actual]} />
    </View>
  );
}

const styles = StyleSheet.create({
  base: { position: 'absolute', left: 0, top: BASE, height: StyleSheet.hairlineWidth, backgroundColor: paper.color.surfaceChip },
  flat: { position: 'absolute', top: BASE - 1, width: 36, height: 2, backgroundColor: paper.color.dotInactive },
  bar: { position: 'absolute', bottom: 150 - BASE, width: 36, borderTopLeftRadius: 6, borderTopRightRadius: 6, borderBottomLeftRadius: 3, borderBottomRightRadius: 3 },
  ghost: { position: 'absolute', width: 36, borderRadius: 6, borderWidth: 1.5, borderStyle: 'dashed', borderColor: paper.color.accentCobalt + '66' },
  count: { position: 'absolute', width: 36, textAlign: 'center', color: paper.color.textSecondary, fontSize: 13, lineHeight: 16, fontWeight: '700' },
  countToday: { color: paper.color.accentCobalt },
  letters: { position: 'absolute', left: 0, top: BASE + 10, flexDirection: 'row' },
  letter: { textAlign: 'center', color: paper.color.textTertiary, fontSize: 13, lineHeight: 16 },
  segments: { flexDirection: 'row', gap: 6 },
  segment: { flex: 1, height: 10, borderRadius: 5, backgroundColor: paper.color.surfaceChip, overflow: 'hidden' },
  segmentFill: { height: 10, borderRadius: 5, backgroundColor: paper.color.accentCobalt },
  grid: { position: 'absolute', top: 0, bottom: 0, width: StyleSheet.hairlineWidth, backgroundColor: paper.color.surfaceChip },
  pair: { height: 80, justifyContent: 'center' },
  pairHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  pairTitle: { color: paper.color.textPrimary, fontSize: 15, lineHeight: 20, fontWeight: '700', flex: 1 },
  pairDelta: { fontSize: 15, lineHeight: 18, fontWeight: '700', fontVariant: ['tabular-nums'] },
  hbar: { height: 8, borderRadius: 4 },
  ticks: { height: 20, marginTop: 4 },
  tick: { position: 'absolute', top: 0, color: paper.color.textTertiary, fontSize: 13, lineHeight: 16 },
});
