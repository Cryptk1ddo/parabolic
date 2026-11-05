import { useCallback, useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import Animated, { Easing, ReduceMotion, useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import { GestureDetector } from 'react-native-gesture-handler';
import { holdOpacity } from '@/components/insights/parts/motion';
import { useChartHold } from '@/components/insights/parts/use-chart-hold';
import { paper } from '@/design/paper-tokens';
import { KIND_NAME } from '@/state/profile';
import { signedMin, stackOffsets, type SessionLane } from '@/state/insights';

/** Geometry from the "Estimates" frame: lanes 50 tall, a 96 wide label column, a 58 wide value column, dots of radius 5. */
export const LANE_H = 50, LABEL_W = 96, VALUE_W = 58, DOT_R = 5, FEW_R = 4.5, AVG_W = 3, AVG_H = 32, AXIS_H = 22;
/** The plot's axis, in minutes against plan. An overrun beyond it is drawn at the edge. */
export const SESSION_AXIS = [-30, 30] as const;
const PLOT_MIN = 120;

/** Where a value sits on the plot, 0..1, clipped to the axis. */
export function sessionPlace(over: number): number {
  const [lo, hi] = SESSION_AXIS;
  return (Math.max(lo, Math.min(hi, over)) - lo) / (hi - lo);
}

/** Solid colour for a session: amber over plan, cobalt under, grey exactly on plan. Never see-through. */
export const dotColor = (over: number) => (over > 0 ? paper.color.accentYellow : over < 0 ? paper.color.accentCobalt : paper.color.textSecondary);

/** What a held lane says, in the chart's heading. */
export function laneReadout(l: SessionLane): string {
  const n = `${l.overs.length} session${l.overs.length === 1 ? '' : 's'}`;
  return l.avg == null ? `${KIND_NAME[l.kind]} · ${n} · Too few to say` : `${KIND_NAME[l.kind]} · ${n} · average ${l.avg === 0 ? 'on plan' : `${signedMin(l.avg)} min`}`;
}

export interface SessionStripChartProps {
  lanes: SessionLane[];
  onHold(i: number | null): void;
  held: number | null;
}

/** One lane per kind of work, a dot per session against the plan line, and a white bar for the average. Hold and slide to read a lane. */
export function SessionStripChart({ lanes, onHold }: SessionStripChartProps) {
  const [w, setW] = useState(0);
  const onLayout = (e: LayoutChangeEvent) => setW(Math.round(e.nativeEvent.layout.width));
  const plotW = Math.max(PLOT_MIN, w - LABEL_W - VALUE_W);
  const x = useCallback((i: number) => i * LANE_H + LANE_H / 2, []);
  const { gesture, held: shared } = useChartHold({ count: lanes.length, x, onChange: onHold, axis: 'y' });
  const px = useMemo(() => (over: number) => sessionPlace(over) * plotW, [plotW]);

  return (
    <View>
      <GestureDetector gesture={gesture}>
        <View onLayout={onLayout} style={{ height: LANE_H * lanes.length }}>
          {w > 0 && lanes.map((l, i) => <Lane key={l.kind} i={i} lane={l} plotW={plotW} px={px} shared={shared} />)}
        </View>
      </GestureDetector>
      <View style={[styles.axis, { paddingLeft: LABEL_W, paddingRight: VALUE_W }]}>
        <Text style={styles.axisText}>{'−30'}</Text>
        <Text style={[styles.axisText, styles.axisPlan]}>Plan</Text>
        <Text style={styles.axisText}>+30 min</Text>
      </View>
    </View>
  );
}

function Lane({ i, lane, plotW, px, shared }: { i: number; lane: SessionLane; plotW: number; px(over: number): number; shared: ReturnType<typeof useChartHold>['held'] }) {
  const style = useAnimatedStyle(() => ({ opacity: holdOpacity(shared.get(), i) }));
  const few = lane.avg == null;
  const r = few ? FEW_R : DOT_R;
  const xs = lane.overs.map(px);
  const ys = stackOffsets(xs, r * 2);
  const name = KIND_NAME[lane.kind];
  const n = `${lane.overs.length} session${lane.overs.length === 1 ? '' : 's'}`;
  return (
    <Animated.View pointerEvents="none" style={[styles.lane, { top: i * LANE_H }, style]}>
      <View style={styles.label}>
        <Text style={[styles.name, few && styles.nameFew]} numberOfLines={1}>{name}</Text>
        <Text style={styles.count}>{n}</Text>
      </View>
      <View style={{ width: plotW, height: LANE_H }}>
        <View style={[styles.planLine, { left: plotW / 2 - 0.5 }]} />
        {lane.overs.map((o, k) => (
          <Dot key={k} k={k} left={xs[k]! - r} top={LANE_H / 2 + ys[k]! - r} r={r} over={o} few={few} />
        ))}
        {lane.avg != null ? <Average left={px(lane.avg) - AVG_W / 2} delay={150 + lane.overs.length * 30} /> : null}
      </View>
      <View style={styles.value}>
        {lane.avg == null ? <Text style={styles.few} numberOfLines={2}>Too few to say</Text>
          : <Text style={styles.valueText} numberOfLines={1}>{lane.avg === 0 ? 'On plan' : signedMin(lane.avg)}</Text>}
      </View>
    </Animated.View>
  );
}

const fadeIn = (delay: number) => withDelay(delay, withTiming(1, { duration: 240, easing: Easing.out(Easing.cubic), reduceMotion: ReduceMotion.System }));

/** Dots fade in oldest first. */
function Dot({ k, left, top, r, over, few }: { k: number; left: number; top: number; r: number; over: number; few: boolean }) {
  const t = useSharedValue(0);
  useEffect(() => { t.set(fadeIn(k * 30)); }, [t, k]);
  const reveal = useAnimatedStyle(() => ({ opacity: t.get() }));
  const color = dotColor(over);
  return <Animated.View style={[styles.dot, { left, top, width: r * 2, height: r * 2, borderRadius: r }, few ? { borderWidth: 1.5, borderColor: paper.color.textSecondary } : { backgroundColor: color }, reveal]} />;
}

/** The average is drawn last, over the dots. */
function Average({ left, delay }: { left: number; delay: number }) {
  const t = useSharedValue(0);
  useEffect(() => { t.set(fadeIn(delay)); }, [t, delay]);
  const reveal = useAnimatedStyle(() => ({ opacity: t.get() }));
  return <Animated.View style={[styles.avg, { left }, reveal]} />;
}

const styles = StyleSheet.create({
  lane: { position: 'absolute', left: 0, right: 0, height: LANE_H, flexDirection: 'row', alignItems: 'center' },
  label: { width: LABEL_W, paddingRight: paper.space.sm },
  name: { color: paper.color.textPrimary, fontSize: 15, lineHeight: 20, fontWeight: '700' },
  nameFew: { fontWeight: '400' },
  count: { color: paper.color.textSecondary, fontSize: 13, lineHeight: 16 },
  planLine: { position: 'absolute', top: 0, bottom: 0, width: 1, backgroundColor: paper.color.planLine },
  dot: { position: 'absolute' },
  avg: { position: 'absolute', top: (LANE_H - AVG_H) / 2, width: AVG_W, height: AVG_H, borderRadius: AVG_W / 2, backgroundColor: paper.color.textPrimary },
  value: { width: VALUE_W, alignItems: 'flex-end', justifyContent: 'center' },
  valueText: { color: paper.color.textPrimary, fontSize: 15, lineHeight: 22, fontWeight: '700', fontVariant: ['tabular-nums'], textAlign: 'right' },
  few: { color: paper.color.textSecondary, fontSize: 13, lineHeight: 16, textAlign: 'right' },
  axis: { flexDirection: 'row', height: AXIS_H, paddingTop: paper.space.xs },
  axisText: { color: paper.color.textTertiary, fontSize: 13, lineHeight: 16, fontVariant: ['tabular-nums'] },
  axisStart: { flex: 1, textAlign: 'left' },
  axisMid: { flex: 1, textAlign: 'center' },
  axisEnd: { flex: 1, textAlign: 'right' },
  axisPlan: { color: paper.color.textPrimary },
});
