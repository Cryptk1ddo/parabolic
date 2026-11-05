import { useEffect, useMemo, useRef } from 'react';
import { ScrollView, StyleSheet, Text, View, type ScrollViewInstance } from 'react-native';
import { MONTH_NAMES, WEEKDAY_SHORT, addDays, startOfDay, toWall, type Instant } from '@parabolic/shared';
import { Press } from '@/components/press';
import { haptic } from '@/design/motion';
import { paper } from '@/design/paper-tokens';

const CELL = 44;

/** "Tue 20 Oct". */
export function dateText(t: Instant, tz: string): string {
  const w = toWall(t, tz);
  return `${WEEKDAY_SHORT[w.weekday]} ${w.day} ${MONTH_NAMES[w.month - 1]!.slice(0, 3)}`;
}

/** A strip of days, today first, long enough to plan a month ahead; the chosen day is always in it. */
export function DateStrip({ value, today, tz, onPick }: { value: Instant; today: Instant; tz: string; onPick(day: Instant): void }) {
  const chosen = startOfDay(value, tz);
  const days = useMemo(() => {
    const first = Math.min(startOfDay(today, tz), chosen);
    const out: Instant[] = [];
    for (let d = first; d <= Math.max(addDays(startOfDay(today, tz), 30, tz), chosen); d = addDays(d, 1, tz)) out.push(d);
    return out;
  }, [today, tz, chosen]);
  const ref = useRef<ScrollViewInstance>(null);
  useEffect(() => {
    const i = days.indexOf(chosen);
    if (i > 2) ref.current?.scrollTo({ x: (i - 2) * 52, animated: false });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <ScrollView ref={ref} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.strip}>
      {days.map(d => {
        const w = toWall(d, tz);
        const on = d === chosen;
        return (
          <Press key={d} to={0.94} accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={dateText(d, tz)}
            onPress={() => { haptic.tick(); onPick(d); }} style={[styles.day, on && styles.dayOn]}>
            <Text style={[styles.dayLetter, on && { color: paper.color.bg }]}>{WEEKDAY_SHORT[w.weekday]}</Text>
            <Text style={[styles.dayNum, on && { color: paper.color.bg }]}>{w.day}</Text>
          </Press>
        );
      })}
    </ScrollView>
  );
}

/** Hours and minutes as two scrolling columns of 44 pt cells. Minutes step by 5; an odd minute already set stays selectable. */
export function TimeColumns({ minutes, onPick }: { minutes: number; onPick(minutes: number): void }) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  const mins = useMemo(() => [...new Set([...Array.from({ length: 12 }, (_, i) => i * 5), m])].sort((a, b) => a - b), [m]);
  return (
    <View style={styles.cols}>
      <Column values={Array.from({ length: 24 }, (_, i) => i)} value={h} onPick={v => onPick(v * 60 + m)} label="Hour" />
      <Column values={mins} value={m} onPick={v => onPick(h * 60 + v)} label="Minute" />
    </View>
  );
}

function Column({ values, value, onPick, label }: { values: number[]; value: number; onPick(v: number): void; label: string }) {
  const ref = useRef<ScrollViewInstance>(null);
  useEffect(() => {
    ref.current?.scrollTo({ y: Math.max(0, values.indexOf(value) - 1) * CELL, animated: false });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <ScrollView ref={ref} style={styles.col} showsVerticalScrollIndicator={false} nestedScrollEnabled accessibilityLabel={label}>
      {values.map(v => (
        <Press key={v} to={0.94} accessibilityRole="button" accessibilityState={{ selected: v === value }} accessibilityLabel={`${label} ${v}`}
          onPress={() => { haptic.tick(); onPick(v); }} style={[styles.cell, v === value && styles.cellOn]}>
          <Text style={[styles.cellText, v === value && { color: paper.color.bg, fontWeight: '800' }]}>{String(v).padStart(2, '0')}</Text>
        </Press>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  strip: { gap: 8, paddingVertical: 8 },
  day: { width: 44, height: 56, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: paper.color.surfaceChip, gap: 2 },
  dayOn: { backgroundColor: paper.color.accentCobalt },
  dayLetter: { color: paper.color.textSecondary, fontSize: 13, fontWeight: '700' },
  dayNum: { color: paper.color.textPrimary, fontSize: 17, fontWeight: '700', fontVariant: ['tabular-nums'] },
  cols: { flexDirection: 'row', gap: 12, paddingVertical: 8 },
  col: { flex: 1, height: CELL * 4 },
  cell: { height: CELL, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  cellOn: { backgroundColor: paper.color.accentCobalt },
  cellText: { color: paper.color.textPrimary, fontSize: 17, fontVariant: ['tabular-nums'] },
});
