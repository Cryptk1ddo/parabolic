import { useCallback, useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import Animated, { Easing, ReduceMotion, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { GestureDetector } from 'react-native-gesture-handler';
import type { Instant } from '@parabolic/shared';
import { holdOpacity } from '@/components/insights/parts/motion';
import { useChartHold } from '@/components/insights/parts/use-chart-hold';
import { paper } from '@/design/paper-tokens';
import { stripSpan, type DayBlock, type DayBlockKind } from '@/state/insights';

/** Geometry from the "Tasks done" frame: a 22 tall track with radius 4, 2 pt gaps, a 2 wide Now line. */
const TRACK_H = 22, RADIUS = 4, GAP = 2, NOW_W = 2, MIN_W = 4, LABEL_W = 44, AXIS_H = 24;
/** The axis, in wall minutes: 07:00 to 21:00. */
export const DAY_AXIS = [7 * 60, 21 * 60] as const;
const TICKS = [{ at: 9 * 60, label: '09:00' }, { at: 12 * 60, label: '12:00' }, { at: 15 * 60, label: '15:00' }, { at: 18 * 60, label: '18:00' }];

/** The cobalt colour at 42%, and the ice colour at 6% and 42%. */
export const STRIP_FILL: Record<DayBlockKind, string> = {
  done: paper.color.accentCobalt,
  planned: `${paper.color.accentCobalt}6B`,
  meeting: '#DCE8FF6B',
};
const TRACK = '#DCE8FF0F';

export interface Placed { block: DayBlock; x0: number; x1: number }

/** The blocks that fall inside the axis, with their clipped places. A block wholly outside stays in the list view only. */
export function placeBlocks(blocks: DayBlock[], day: Instant, tz: string): Placed[] {
  return blocks.flatMap(block => {
    const span = stripSpan(block.start, block.end, day, tz, DAY_AXIS);
    return span ? [{ block, ...span }] : [];
  });
}

export interface DayStripChartProps {
  placed: Placed[];
  /** Where now falls on the axis (0..1), or null on a past day or outside the plot. */
  nowAt: number | null;
  onHold(i: number | null): void;
  held: number | null;
}

/** The day as one strip: done, planned and meetings in time order. Hold and slide to read a block. */
export function DayStripChart({ placed, nowAt, onHold, held }: DayStripChartProps) {
  const [w, setW] = useState(0);
  const onLayout = (e: LayoutChangeEvent) => setW(Math.round(e.nativeEvent.layout.width));
  const bounds = useMemo(() => placed.map(p => {
    const left = Math.min(Math.max(0, p.x0 * w + GAP / 2), Math.max(0, w - MIN_W));
    const width = Math.max(MIN_W, Math.min(w - left, (p.x1 - p.x0) * w - GAP));
    return { left, width };
  }), [placed, w]);
  const x = useCallback((i: number) => { const b = bounds[i]; return b ? b.left + b.width / 2 : 0; }, [bounds]);
  const { gesture, held: shared } = useChartHold({ count: placed.length, x, onChange: onHold });

  const t = useSharedValue(0);
  useEffect(() => { t.set(withTiming(1, { duration: 400, easing: Easing.out(Easing.cubic), reduceMotion: ReduceMotion.System })); }, [t]);
  const reveal = useAnimatedStyle(() => ({ opacity: t.get() }));

  const nowX = nowAt != null ? nowAt * w : null;
  const labelLeft = (cx: number) => Math.max(0, Math.min(w - LABEL_W, cx - LABEL_W / 2));
  const ticks = TICKS.map(k => ({ ...k, cx: ((k.at - DAY_AXIS[0]) / (DAY_AXIS[1] - DAY_AXIS[0])) * w }))
    .filter(k => nowX == null || Math.abs(k.cx - nowX) >= LABEL_W);

  return (
    <GestureDetector gesture={gesture}>
      <View onLayout={onLayout} style={{ height: TRACK_H + AXIS_H }}>
        {w > 0 && (
          <Animated.View style={[StyleSheet.absoluteFill, reveal]}>
            <View style={styles.track} />
            {placed.map((p, i) => <Block key={i} i={i} kind={p.block.kind} left={bounds[i]?.left ?? 0} width={bounds[i]?.width ?? 0} shared={shared} />)}
            {nowX != null ? <View pointerEvents="none" style={[styles.now, { left: Math.max(0, Math.min(w - NOW_W, nowX - NOW_W / 2)) }]} /> : null}
            {ticks.map(k => <Text key={k.label} style={[styles.tick, { left: labelLeft(k.cx) }]}>{k.label}</Text>)}
            {nowX != null ? <Text style={[styles.tick, styles.tickNow, { left: labelLeft(nowX) }]}>Now</Text> : null}
          </Animated.View>
        )}
      </View>
    </GestureDetector>
  );
}

function Block({ i, kind, left, width, shared }: { i: number; kind: DayBlockKind; left: number; width: number; shared: ReturnType<typeof useChartHold>['held'] }) {
  const style = useAnimatedStyle(() => ({ opacity: holdOpacity(shared.get(), i) }));
  return <Animated.View pointerEvents="none" style={[styles.block, { left, width, backgroundColor: STRIP_FILL[kind] }, style]} />;
}

const styles = StyleSheet.create({
  track: { position: 'absolute', left: 0, right: 0, top: 0, height: TRACK_H, borderRadius: RADIUS, backgroundColor: TRACK },
  block: { position: 'absolute', top: 0, height: TRACK_H, borderRadius: RADIUS },
  now: { position: 'absolute', top: -3, width: NOW_W, height: TRACK_H + 6, borderRadius: 1, backgroundColor: paper.color.textPrimary },
  tick: { position: 'absolute', top: TRACK_H + 6, width: LABEL_W, textAlign: 'center', color: paper.color.textTertiary, fontSize: 13, lineHeight: 16, fontVariant: ['tabular-nums'] },
  tickNow: { color: paper.color.textPrimary, fontWeight: '700' },
});
