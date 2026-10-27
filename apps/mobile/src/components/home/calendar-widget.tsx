import { memo, useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { interpolate, useAnimatedStyle, useSharedValue, withSpring, type SharedValue } from 'react-native-reanimated';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import { WEEKDAY_LETTERS_MON, monthGrid, rowOf, startOfDay, type DayCell, type Instant } from '@parabolic/shared';
import { home } from '@/design/home-tokens';
import { haptic, spring } from '@/design/motion';

const L = home.layout;
const C = home.color;

export interface CalendarWidgetProps {
  selected: Instant;
  today: Instant;
  timeZone: string;
  onSelect(day: Instant): void;
  /** 0 = month (expanded), 1 = week (collapsed). Owned by the screen so other elements can react. */
  collapse: SharedValue<number>;
  /** Pager position across the two main screens (0 = Home, 1 = Day), for the dots. */
  pager: SharedValue<number>;
  onPage(page: number): void;
}

/**
 * Vertical drags collapse the month into the selected week and back. The pan fails on
 * horizontal movement, so sideways swipes go to the screen pager. Taps on days pass
 * through because the pan needs 10 pt of vertical travel to activate.
 */
export function CalendarWidget(p: CalendarWidgetProps) {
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

  const cardStyle = useAnimatedStyle(() => ({ height: interpolate(p.collapse.value, [0, 1], [full, compact]) }), [full, compact]);
  const gridStyle = useAnimatedStyle(() => ({ transform: [{ translateY: -selRow * L.row * Math.max(0, Math.min(1, p.collapse.value)) }] }), [selRow]);
  const dot0 = useAnimatedStyle(() => ({ backgroundColor: p.pager.value < 0.5 ? C.dotOn : C.dotOff }));
  const dot1 = useAnimatedStyle(() => ({ backgroundColor: p.pager.value >= 0.5 ? C.dotOn : C.dotOff }));

  const today0 = startOfDay(p.today, p.timeZone);
  const sel0 = startOfDay(p.selected, p.timeZone);
  const select = (d: Instant) => {
    if (dragged.get() === 1) return;
    haptic.tick();
    p.onSelect(d);
  };

  return (
    <View>
      <GestureDetector gesture={pan}>
        <Animated.View style={[styles.card, cardStyle]} accessibilityLabel="Calendar">
          <Animated.View style={gridStyle}>
            {grid.weeks.map((week, r) => (
              <WeekRow key={week[0]!.day} week={week} index={r} selRow={selRow} collapse={p.collapse} sel0={sel0} today0={today0} onSelect={select} />
            ))}
          </Animated.View>
        </Animated.View>
      </GestureDetector>

      <Pressable accessibilityRole="button" accessibilityLabel="Collapse or expand the calendar" hitSlop={{ top: 6, bottom: 6, left: 30, right: 30 }}
        onPress={() => { haptic.tap(); p.collapse.set(withSpring(p.collapse.get() < 0.5 ? 1 : 0, spring.settle)); }} style={styles.handleHit}>
        <View style={styles.handle} />
      </Pressable>
      <View style={styles.dots} accessibilityRole="tablist">
        {[dot0, dot1].map((style, i) => (
          <Pressable key={i} accessibilityRole="tab" accessibilityLabel={i === 0 ? 'Brief' : 'Day timeline'} hitSlop={8} onPress={() => p.onPage(i)}>
            <Animated.View style={[styles.dot, style]} />
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const WeekRow = memo(function WeekRow({ week, index, selRow, collapse, sel0, today0, onSelect }: {
  week: DayCell[]; index: number; selRow: number; collapse: SharedValue<number>; sel0: number; today0: number; onSelect(d: Instant): void;
}) {
  const style = useAnimatedStyle(() => ({
    opacity: index === selRow ? 1 : 1 - Math.max(0, Math.min(1, collapse.value)) * 1.2,
  }), [index, selRow]);
  return (
    <Animated.View style={[styles.row, style]}>
      {week.map(c => {
        const selected = c.day === sel0;
        const isToday = c.day === today0;
        const tint = c.inMonth ? C.text : C.dayMuted;
        return (
          <Pressable key={c.day} accessibilityRole="button" accessibilityState={{ selected }}
            accessibilityLabel={`${c.date}${isToday ? ', today' : ''}`} onPress={() => onSelect(c.day)} style={styles.cellHit}>
            <View style={[styles.cell, selected && { backgroundColor: C.cellSelected }]}>
              <Text style={[home.type.weekday, { color: tint }]}>{WEEKDAY_LETTERS_MON[c.column]}</Text>
              <Text style={[home.type.dayNumber, { color: isToday && !selected ? C.gaugeOn : tint, fontWeight: isToday ? '700' : '400', fontVariant: ['tabular-nums'] }]}>
                {c.date}
              </Text>
            </View>
          </Pressable>
        );
      })}
    </Animated.View>
  );
});

const styles = StyleSheet.create({
  card: { marginHorizontal: L.sideInset, backgroundColor: C.card, borderRadius: L.cardRadius, overflow: 'hidden', paddingVertical: L.cardPadV },
  row: { height: L.row, flexDirection: 'row' },
  cellHit: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  cell: { width: L.cellW, height: L.cellH, borderRadius: L.cellRadius, alignItems: 'center', justifyContent: 'center', gap: 3 },
  handleHit: { alignSelf: 'center', paddingTop: L.cardToHandle, width: L.handleW + 20, alignItems: 'center' },
  handle: { width: L.handleW, height: L.handleH, borderRadius: L.handleH / 2, backgroundColor: C.handle },
  dots: { flexDirection: 'row', justifyContent: 'center', gap: L.dotGap, marginTop: L.handleToDots },
  dot: { width: L.dot, height: L.dot, borderRadius: L.dot / 2 },
});
