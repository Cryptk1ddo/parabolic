import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { AccessibilityInfo, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Press } from '@/components/press';
import Animated, { interpolate, useAnimatedStyle, useSharedValue, withSpring, withTiming, type SharedValue } from 'react-native-reanimated';
import { GestureDetector, useCompetingGestures, usePanGesture } from 'react-native-gesture-handler';
import { scheduleOnRN } from 'react-native-worklets';
import { WEEKDAY_SHORT, addDays, addMonths, monthGrid, rowOf, startOfDay, type DayCell, type Instant } from '@parabolic/shared';
import { home } from '@/design/home-tokens';
import { haptic, spring } from '@/design/motion';
import { paper } from '@/design/paper-tokens';

const L = home.layout;

export interface CalendarWidgetProps {
  selected: Instant;
  today: Instant;
  timeZone: string;
  onSelect(day: Instant): void;
  /** 0 = month (expanded), 1 = week (collapsed). Owned by the screen so other elements can react. */
  collapse: SharedValue<number>;
  /** Planned work against each day's budget (ratio; above 1 is over capacity), drawn as the bar under each date. */
  loads: Map<Instant, number>;
  /** Set to 1 while a finger is down on this card, so the page pager leaves its sideways swipe to the card. */
  lock: SharedValue<number>;
}

/**
 * Vertical drags collapse the month into the selected week and back; sideways drags slide to the next or
 * previous week (month, when expanded). Taps on days pass through because each pan needs travel to activate.
 * While a finger is down here the page pager stays out of the way (`lock`).
 */
export const CalendarWidget = memo(function CalendarWidget(p: CalendarWidgetProps) {
  const grid = useMemo(() => monthGrid(p.selected, p.timeZone), [p.selected, p.timeZone]);
  const selRow = rowOf(grid, p.selected, p.timeZone);
  const full = L.cardPadV * 2 + grid.weeks.length * L.row;
  const compact = L.cardPadV * 2 + L.row;
  const range = full - compact;

  const startC = useSharedValue(0);
  /** 1 once the current touch has become a drag; a press that ends a drag is not a tap. */
  const dragged = useSharedValue(0);

  const pan = usePanGesture({
    activeOffsetY: [-10, 10],
    failOffsetX: [-14, 14],
    onBegin: () => {
      'worklet';
      dragged.value = 0;
    },
    onActivate: () => {
      'worklet';
      dragged.value = 1;
      startC.value = p.collapse.get();
    },
    onUpdate: e => {
      'worklet';
      const v = startC.value - e.translationY / Math.max(range, 1);
      p.collapse.set(Math.min(1.04, Math.max(-0.04, v)));
    },
    onDeactivate: e => {
      'worklet';
      const target = e.velocityY < -350 ? 1 : e.velocityY > 350 ? 0 : p.collapse.get() > 0.5 ? 1 : 0;
      p.collapse.set(withSpring(target, spring.settle));
    },
  });

  // Sideways: the week (or the month, when expanded) slides with the finger and the next one follows.
  const { width: W } = useWindowDimensions();
  const slide = useSharedValue(0);
  const change = (dir: 1 | -1) => {
    haptic.tick();
    p.onSelect(p.collapse.get() > 0.5 ? addDays(p.selected, dir * 7, p.timeZone) : addMonths(p.selected, dir, p.timeZone));
  };
  const swipe = usePanGesture({
    activeOffsetX: [-14, 14],
    failOffsetY: [-10, 10],
    onBegin: () => {
      'worklet';
      p.lock.set(1);
    },
    onUpdate: e => {
      'worklet';
      slide.set(e.translationX);
    },
    onDeactivate: e => {
      'worklet';
      const go = Math.abs(e.translationX) > W * 0.22 || Math.abs(e.velocityX) > 450;
      if (!go) { slide.set(withSpring(0, spring.settle)); return; }
      const dir = (e.translationX + e.velocityX * 0.1 < 0 ? 1 : -1) as 1 | -1; // dragging left shows the next week
      slide.set(withTiming(-dir * W, { duration: 130 }, done => {
        if (!done) return;
        scheduleOnRN(change, dir);
        slide.set(dir * W);
        slide.set(withSpring(0, spring.settle));
      }));
    },
    onFinalize: () => {
      'worklet';
      p.lock.set(0);
    },
  });
  const gesture = useCompetingGestures(pan, swipe);

  const cardStyle = useAnimatedStyle(() => ({ height: interpolate(p.collapse.value, [0, 1], [full, compact]) }), [full, compact]);
  const gridStyle = useAnimatedStyle(() => ({ transform: [{ translateX: slide.get() }, { translateY: -selRow * L.row * Math.max(0, Math.min(1, p.collapse.value)) }] }), [selRow]);

  const [reader, setReader] = useState(false);
  useEffect(() => {
    AccessibilityInfo.isScreenReaderEnabled().then(setReader).catch(() => undefined);
    const sub = AccessibilityInfo.addEventListener('screenReaderChanged', setReader);
    return () => sub.remove();
  }, []);

  const today0 = startOfDay(p.today, p.timeZone);
  const sel0 = startOfDay(p.selected, p.timeZone);
  const { onSelect } = p;
  const select = useCallback((d: Instant) => {
    if (dragged.get() === 1) return;
    haptic.tick();
    onSelect(d);
  }, [dragged, onSelect]);

  return (
    <View>
      <GestureDetector gesture={gesture}>
        <Animated.View style={[styles.card, cardStyle]} accessibilityLabel="Calendar">
          <Animated.View style={gridStyle}>
            {grid.weeks.map((week, r) => (
              <WeekRow key={week[0]!.day} week={week} index={r} selRow={selRow} collapse={p.collapse} sel0={sel0} today0={today0} loads={p.loads} onSelect={select} />
            ))}
          </Animated.View>
        </Animated.View>
      </GestureDetector>

      {/* Paper draws no handle: sighted people drag the card. Screen readers still get a button for it. */}
      {reader && (
        <Press accessibilityRole="button" accessibilityLabel="Show the whole month, or just this week"
          onPress={() => { haptic.tap(); p.collapse.set(withSpring(p.collapse.get() < 0.5 ? 1 : 0, spring.settle)); }} style={styles.readerToggle} />
      )}
    </View>
  );
});

/** What one row draws, so a row whose own days did not change is left alone when another day is picked. */
function rowKey(r: { week: DayCell[]; selRow: number; index: number; sel0: number; today0: number; loads: Map<Instant, number> }) {
  const days = r.week.map(c => `${c.day}${c.inMonth ? '+' : '-'}${c.day === r.sel0 ? 's' : ''}${c.day === r.today0 ? 't' : ''}:${r.loads.get(c.day) ?? ''}`).join(' ');
  return `${r.index === r.selRow}|${days}`;
}

const WeekRow = memo(function WeekRow({ week, index, selRow, collapse, sel0, today0, loads, onSelect }: {
  week: DayCell[]; index: number; selRow: number; collapse: SharedValue<number>; sel0: number; today0: number; loads: Map<Instant, number>; onSelect(d: Instant): void;
}) {
  const style = useAnimatedStyle(() => ({
    opacity: index === selRow ? 1 : 1 - Math.max(0, Math.min(1, collapse.value)) * 1.2,
  }), [index, selRow]);
  return (
    <Animated.View style={[styles.row, style]}>
      {week.map(c => {
        const selected = c.day === sel0;
        const isToday = c.day === today0;
        const tint = c.inMonth ? paper.color.textPrimary : paper.color.dayMuted;
        const ratio = loads.get(c.day);
        const barColor = ratio == null || ratio <= 0 ? null : ratio > 1 ? paper.color.accentYellow : paper.color.accentCobalt;
        return (
          <Press key={c.day} accessibilityRole="button" accessibilityState={{ selected }}
            accessibilityLabel={`${c.date}${isToday ? ', today' : ''}`} onPress={() => onSelect(c.day)} style={styles.cellHit}>
            <View style={[styles.cell, selected && { backgroundColor: paper.color.surfaceSelected }]}>
              <Text style={[home.type.weekday, { color: selected || isToday ? paper.color.accentCobalt : paper.color.textTertiary }]}>{WEEKDAY_SHORT[(c.column + 1) % 7]!.toUpperCase()}</Text>
              <Text style={[home.type.dayNumber, { color: tint, fontWeight: '800', fontVariant: ['tabular-nums'] }]}>{c.date}</Text>
              <View style={[styles.bar, { backgroundColor: barColor ?? 'transparent', opacity: ratio == null ? 0 : Math.max(0.35, Math.min(1, ratio)) }]} />
            </View>
          </Press>
        );
      })}
    </Animated.View>
  );
}, (a, b) => a.index === b.index && a.collapse === b.collapse && a.onSelect === b.onSelect && rowKey(a) === rowKey(b));

const styles = StyleSheet.create({
  card: { marginHorizontal: L.sideInset, backgroundColor: paper.color.card, borderRadius: L.cardRadius, overflow: 'hidden', paddingVertical: L.cardPadV, borderWidth: 1, borderColor: paper.color.hairline },
  row: { height: L.row, flexDirection: 'row' },
  cellHit: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  cell: { width: L.cellW, height: L.cellH, borderRadius: L.cellRadius, alignItems: 'center', justifyContent: 'center', gap: 2 },
  bar: { width: 16, height: 3, borderRadius: 2 },
  readerToggle: { alignSelf: 'center', width: 120, height: 44 },
});
