import { useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import Animated, { FadeIn, ReduceMotion, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withSpring, withTiming } from 'react-native-reanimated';
import Svg, { Defs, Line, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { Press } from '@/components/press';
import { haptic, spring } from '@/design/motion';
import { paper } from '@/design/paper-tokens';
import { bridgeScale, type BridgeKey, type BridgeRow, type BridgeScale } from '@/state/insights-today';

/** Row geometry from the "Today" frames: 48 tall; label 106, bars flexible, value 44, chevron 24. Bars are 16 tall. */
const ROW = 48, LABEL = 106, VALUE = 44, CHEV = 24, BAR = 16;
/** Each step falls into place this long after the one before it; the total lands last. */
const STAGGER_MS = 70, FALL_MS = 220;

export interface BridgeProps {
  rows: BridgeRow[];
  total: number;
  onToggle(key: BridgeKey): void;
  onNavigate(route: string): void;
}

/** "How today got to N": every step as a bar that starts where the one before ended. Up is cobalt, down is amber. */
export function Bridge({ rows, total, onToggle, onNavigate }: BridgeProps) {
  const [w, setW] = useState(0);
  const scale = useMemo(() => bridgeScale(rows, w), [rows, w]);
  const onLayout = (e: LayoutChangeEvent) => setW(Math.round(e.nativeEvent.layout.width));
  return (
    <View accessibilityLabel={`How today got to ${total}, in points`}>
      <View style={styles.head}>
        <Text style={styles.title} accessibilityRole="header">How today got to {total}</Text>
        <Text style={styles.unit}>points</Text>
      </View>
      {/* A hidden row measures the bar column, which is whatever the label and value columns leave. */}
      <View style={styles.measure} onLayout={onLayout} pointerEvents="none" />
      {rows.map((r, i) => (
        <Item key={r.key} row={r} scale={scale} width={w} index={i} count={rows.length} onToggle={onToggle} onNavigate={onNavigate} />
      ))}
    </View>
  );
}

function Item({ row, scale, width, index, count, onToggle, onNavigate }: {
  row: BridgeRow; scale: BridgeScale; width: number; index: number; count: number; onToggle(k: BridgeKey): void; onNavigate(r: string): void;
}) {
  const action = row.route ? () => onNavigate(row.route!) : row.openable ? () => onToggle(row.key) : undefined;
  return (
    <View style={styles.item}>
      {row.open ? (
        <Svg style={StyleSheet.absoluteFill} width="100%" height="100%" preserveAspectRatio="none" pointerEvents="none">
          <Defs>
            <LinearGradient id="open" x1="0" y1="0" x2="1" y2="1">
              <Stop offset="0" stopColor={paper.color.accentCobalt} stopOpacity={0.14} />
              <Stop offset="0.7" stopColor={paper.color.accentCobalt} stopOpacity={0} />
            </LinearGradient>
          </Defs>
          <Rect x="0" y="0" width="100%" height="100%" rx={paper.radius.sm} fill="url(#open)" />
        </Svg>
      ) : null}
      <Line1 row={row} scale={scale} width={width} index={index} count={count} action={action} />
      {row.open && row.explanation ? (
        <Animated.View entering={FadeIn.duration(160).reduceMotion(ReduceMotion.System)} style={styles.explain}>
          <Text style={styles.explainText}>{row.explanation}</Text>
        </Animated.View>
      ) : null}
      {row.children?.map(c => (
        <Animated.View key={c.key} entering={FadeIn.duration(160).reduceMotion(ReduceMotion.System)}>
          <Item row={c} scale={scale} width={width} index={0} count={0} onToggle={onToggle} onNavigate={onNavigate} />
        </Animated.View>
      ))}
    </View>
  );
}

function Line1({ row, scale, width, index, count, action }: {
  row: BridgeRow; scale: BridgeScale; width: number; index: number; count: number; action: (() => void) | undefined;
}) {
  const strong = row.open || row.key === 'body' || row.kind === 'now';
  const quiet = row.missing || row.kind === 'start';
  const label = `${row.label}${row.detail ? `, ${row.detail}` : ''}: ${row.kind === 'step' ? `${row.valueText} points` : row.valueText}`;
  const chevron = row.route ? 'right' : row.openable ? (row.open ? 'up' : 'down') : null;
  const body = (
    <>
      <View style={styles.label}>
        <Text style={[styles.labelText, { color: quiet ? paper.color.textSecondary : paper.color.textPrimary, fontWeight: strong ? '700' : '400' }]} numberOfLines={1}>{row.label}</Text>
        {row.detail ? <Text style={styles.detail} numberOfLines={1}>{row.detail}</Text> : null}
      </View>
      <Falling index={index} count={count} total={row.kind === 'now'} style={styles.bars}>
        <Bars row={row} scale={scale} width={width} />
      </Falling>
      <Text style={[styles.value, row.kind === 'now' && styles.valueNow, { color: row.missing || row.kind === 'start' ? paper.color.textSecondary : paper.color.textPrimary }]}>{row.valueText}</Text>
      <View style={styles.chev}>{chevron ? <Chevron kind={chevron} /> : null}</View>
    </>
  );
  if (!action) return <View style={styles.row} accessible accessibilityLabel={label}>{body}</View>;
  return (
    <Press to={0.99} style={styles.row} accessibilityRole="button" accessibilityLabel={row.route ? `${label}. Open details.` : label}
      accessibilityState={row.route ? undefined : { expanded: row.open }} onPress={() => { haptic.tap(); action(); }}>
      {body}
    </Press>
  );
}

/** Bars fall into place one after another, then the total lands with a tick, once. Reduce Motion shows all at once. */
function Falling({ index, count, total, style, children }: { index: number; count: number; total: boolean; style: object; children: React.ReactNode }) {
  const reduce = useReducedMotion();
  const play = count > 0 && !reduce;
  const p = useSharedValue(play ? 0 : 1);
  useEffect(() => {
    if (!play) return;
    const delay = index * STAGGER_MS;
    p.set(withDelay(delay, total ? withSpring(1, spring.settle) : withTiming(1, { duration: FALL_MS })));
    if (!total) return;
    const id = setTimeout(haptic.tick, delay + FALL_MS);
    return () => clearTimeout(id);
  }, [play, index, total, p]);
  const anim = useAnimatedStyle(() => ({ opacity: p.get(), transform: [{ translateY: (1 - p.get()) * (total ? -14 : -8) }] }));
  return <Animated.View style={[style, anim]} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>{children}</Animated.View>;
}

function Bars({ row, scale, width }: { row: BridgeRow; scale: BridgeScale; width: number }) {
  if (width <= 0) return null;
  const xf = scale.x(row.from), xt = scale.x(row.to);
  const hair = paper.color.dayMuted;
  const top = (ROW - BAR) / 2; // 16: the bar's top edge
  const bottom = top + BAR;
  return (
    <Svg width={width} height={ROW}>
      {row.kind === 'start' ? (
        <>
          <Rect x={xt - 2} y={top} width={4} height={BAR} rx={2} fill={paper.color.textSecondary} />
          <Line x1={xt} x2={xt} y1={bottom} y2={ROW} stroke={hair} />
        </>
      ) : row.kind === 'now' ? (
        <>
          <Line x1={xf} x2={xf} y1={0} y2={top} stroke={hair} />
          <Rect x={xf - 3} y={top - 2} width={6} height={BAR + 4} rx={3} fill={paper.color.textPrimary} />
        </>
      ) : row.missing ? (
        <Line x1={xf} x2={xf} y1={0} y2={ROW} stroke={hair} strokeWidth={1.5} strokeDasharray="2 4" strokeLinecap="round" />
      ) : (
        <>
          <Line x1={xf} x2={xf} y1={0} y2={top} stroke={hair} />
          {row.value === 0
            ? <Rect x={xf - 2} y={top} width={4} height={BAR} rx={2} fill={paper.color.textTertiary} />
            : <Rect x={Math.min(xf, xt)} y={top} width={Math.abs(xt - xf)} height={BAR} rx={4} fill={row.value > 0 ? paper.color.accentCobalt : paper.color.accentYellow} />}
          <Line x1={xt} x2={xt} y1={bottom} y2={ROW} stroke={hair} />
        </>
      )}
    </Svg>
  );
}

function Chevron({ kind }: { kind: 'up' | 'down' | 'right' }) {
  const d = kind === 'down' ? 'M6 9.5l6 6 6-6' : kind === 'up' ? 'M6 14.5l6-6 6 6' : 'M9.5 6l6 6-6 6';
  return (
    <Svg width={14} height={14} viewBox="0 0 24 24">
      <Path d={d} fill="none" stroke={paper.color.textSecondary} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', paddingBottom: 10 },
  title: { color: paper.color.textPrimary, fontSize: 17, lineHeight: 22, fontWeight: '700' },
  unit: { color: paper.color.textTertiary, fontSize: 13, lineHeight: 16 },
  measure: { position: 'absolute', left: LABEL, right: VALUE + CHEV, top: 0, height: 1, opacity: 0 },
  item: { borderRadius: paper.radius.sm, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', height: ROW },
  label: { width: LABEL },
  labelText: { fontSize: 15, lineHeight: 19 },
  detail: { color: paper.color.textSecondary, fontSize: 13, lineHeight: 16 },
  bars: { flex: 1, height: ROW },
  value: { width: VALUE, textAlign: 'right', fontSize: 15, lineHeight: 18, fontWeight: '700', fontVariant: ['tabular-nums'] },
  valueNow: { fontSize: 17, lineHeight: 22, fontWeight: '800' },
  chev: { width: CHEV, alignItems: 'flex-end' },
  explain: { paddingRight: paper.space.xl, paddingBottom: paper.space.md },
  explainText: { color: paper.color.textSecondary, fontSize: 15, lineHeight: 21 },
});
