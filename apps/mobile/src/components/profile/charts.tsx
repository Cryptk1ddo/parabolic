import { useEffect, useState } from 'react';
import { StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withDelay, withSpring } from 'react-native-reanimated';
import Svg, { Circle, Defs, LinearGradient, Stop } from 'react-native-svg';
import { pad2 } from '@parabolic/shared';
import { Icon, T } from '@/design/primitives';
import { spring } from '@/design/motion';
import { paper } from '@/design/paper-tokens';
import type { RhythmDay } from '@/state/profile';
import { hoursWords } from '@/state/profile';

const BAR_H = 64;

/** Seven bars of focused time, today in cyan. Bars grow in one after another; Reduce Motion shows them at rest. */
export function WeekBars({ days }: { days: RhythmDay[] }) {
  const max = Math.max(60, ...days.map(d => d.focusMin));
  const label = days.map(d => `${d.weekday} ${hoursWords(d.focusMin)}${d.done ? `, ${d.done} done` : ''}`).join('; ');
  return (
    <View style={styles.bars} accessible accessibilityLabel={`Focused time, last seven days: ${label}`}>
      {days.map((d, i) => <Bar key={d.day} d={d} h={d.focusMin ? Math.max(6, (d.focusMin / max) * BAR_H) : 3} delay={i * 45} />)}
    </View>
  );
}

function Bar({ d, h, delay }: { d: RhythmDay; h: number; delay: number }) {
  const v = useSharedValue(0);
  useEffect(() => { v.set(withDelay(delay, withSpring(h, spring.gauge))); }, [h, delay, v]);
  const grow = useAnimatedStyle(() => ({ height: v.get() }));
  return (
    <View style={styles.col}>
      <View style={styles.slot}>
        <Animated.View style={[styles.bar, d.today ? styles.barToday : d.focusMin ? styles.barOn : styles.barNone, grow]} />
      </View>
      <View style={styles.doneRow}>
        {Array.from({ length: Math.min(d.done, 4) }, (_, k) => <View key={k} style={[styles.doneDot, d.today && { backgroundColor: paper.color.accentCobalt }]} />)}
      </View>
      <Text style={[styles.letter, d.today && styles.letterToday]}>{d.letter}</Text>
    </View>
  );
}

const hm = (min: number) => `${pad2(Math.floor(min / 60) % 24)}:${pad2(min % 60)}`;

/**
 * The day as a 24-hour track: the workday lit in green, a white tick at now. Used where the workday is shown or set,
 * so the person sees the hours the planner fills, not just two numbers.
 */
export function WorkdayTrack({ startMin, endMin, nowMin }: { startMin: number; endMin: number; nowMin?: number }) {
  const [w, setW] = useState(0);
  const onLayout = (e: LayoutChangeEvent) => setW(e.nativeEvent.layout.width);
  const x = (m: number) => (Math.max(0, Math.min(1440, m)) / 1440) * w;
  const s = useSharedValue(startMin);
  const e = useSharedValue(endMin);
  useEffect(() => { s.set(withSpring(startMin, spring.snappy)); e.set(withSpring(endMin, spring.snappy)); }, [startMin, endMin, s, e]);
  const span = useAnimatedStyle(() => ({ left: (s.get() / 1440) * w, width: Math.max(0, ((e.get() - s.get()) / 1440) * w) }));
  return (
    <View accessible accessibilityLabel={`Workday ${hm(startMin)} to ${hm(endMin)}`}>
      <View style={styles.track} onLayout={onLayout}>
        {[6, 12, 18].map(h => <View key={h} style={[styles.hourTick, { left: x(h * 60) }]} />)}
        {w > 0 && <Animated.View style={[styles.span, span]} />}
        {w > 0 && nowMin != null && <View style={[styles.now, { left: x(nowMin) - 1 }]} />}
      </View>
      <View style={styles.axis}>
        {['00', '06', '12', '18', '24'].map(l => <T key={l} v="caption" c={paper.color.textTertiary} style={styles.axisLabel}>{l}</T>)}
      </View>
    </View>
  );
}

/** The person's initial in a gradient ring, the same aurora as the plus button. */
export function Avatar({ initial, size = 72 }: { initial: string; size?: number }) {
  const r = size / 2 - 1.5;
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
        <Defs>
          <LinearGradient id="ring" x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0.18" stopColor={paper.fab.colors[0]} />
            <Stop offset="1" stopColor={paper.fab.colors[1]} />
          </LinearGradient>
        </Defs>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke="url(#ring)" strokeWidth={2.5} fill={paper.color.avatar} />
      </Svg>
      {initial
        ? <Text style={[styles.initial, { fontSize: size >= 72 ? 30 : 22 }]}>{initial}</Text>
        : <Icon n="person" s={size * 0.4} c={paper.color.textSecondary} />}
    </View>
  );
}

const styles = StyleSheet.create({
  bars: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  col: { flex: 1, alignItems: 'center', gap: 6 },
  slot: { height: BAR_H, width: '100%', justifyContent: 'flex-end', alignItems: 'center' },
  bar: { width: '72%', maxWidth: 28, borderRadius: 6 },
  barOn: { backgroundColor: paper.color.surfaceSelected },
  barNone: { backgroundColor: paper.color.surfaceChip },
  barToday: { backgroundColor: paper.color.accentCobalt },
  doneRow: { flexDirection: 'row', gap: 2, height: 4 },
  doneDot: { width: 4, height: 4, borderRadius: 2, backgroundColor: paper.color.textTertiary },
  letter: { color: paper.color.textTertiary, fontSize: 13, fontWeight: '700' },
  letterToday: { color: paper.color.textPrimary },
  track: { height: 12, borderRadius: 6, backgroundColor: paper.color.surfaceChip, justifyContent: 'center' },
  hourTick: { position: 'absolute', width: 1, top: 3, bottom: 3, backgroundColor: paper.color.hairline },
  span: { position: 'absolute', top: 0, bottom: 0, borderRadius: 6, backgroundColor: paper.color.accentCobalt },
  now: { position: 'absolute', width: 2, top: -2, bottom: -2, borderRadius: 1, backgroundColor: paper.color.textPrimary },
  axis: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 6 },
  axisLabel: { fontSize: 11, fontVariant: ['tabular-nums'] },
  initial: { color: paper.color.textPrimary, fontWeight: '700', letterSpacing: -0.5 },
});
