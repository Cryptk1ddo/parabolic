import { memo, useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import {
  WEEKDAY_LETTERS_MON, addDays, formatHM as clock24, monthGrid, startOfDay, toWall, type Instant,
} from '@parabolic/shared';
import { paper } from '@/design/paper-tokens';
import { Press } from '@/components/press';
import { Icon } from '@/design/primitives';
import { haptic } from '@/design/motion';
import type { DayItem } from '@/state/timeline';
import { useWeather } from '@/state/weather';
import { cachedRainWindows, rainClipStart, rainSpanOnDay } from '@/weather/rain';

export interface DayData { day: Instant; items: DayItem[]; ratio: number; taskMin: number }

const SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const dotColor = (i: DayItem) => (i.fixed && !i.missed ? paper.color.textSecondary : paper.color.accentCobalt);

/** Month grid with a few dots per day, and the selected day's agenda underneath. */
export const MonthView = memo(function MonthView({ selected, byDay, tz, now, top, bottom, onSelect, onOpenDay }: {
  selected: Instant; byDay: Map<Instant, DayData>; tz: string; now: Instant; top: number; bottom: number; onSelect(d: Instant): void; onOpenDay(d: Instant): void;
}) {
  const grid = useMemo(() => monthGrid(selected, tz), [selected, tz]);
  const sel = startOfDay(selected, tz);
  const today = startOfDay(now, tz);
  const hours = useWeather(s => s.forecast?.hours);
  const rainWindows = hours ? cachedRainWindows(hours) : null;
  const todayClip = rainWindows ? rainClipStart(rainWindows, today, now, true) : today;
  const rainByDay = useMemo(() => {
    const times = new Map<Instant, string>();
    if (!rainWindows?.length) return times;
    for (const cell of grid.weeks.flat()) {
      const start = cell.day;
      const span = rainSpanOnDay(rainWindows, start, addDays(start, 1, tz), start === today ? todayClip : start);
      if (span) times.set(start, `${clock24(span.start, tz)} to ${clock24(span.end, tz)}`);
    }
    return times;
  }, [grid, rainWindows, today, todayClip, tz]);
  const selectedRain = rainByDay.get(sel);
  const picked = byDay.get(sel);
  const w = toWall(sel, tz);
  return (
    <View style={{ paddingTop: top, paddingBottom: bottom, paddingHorizontal: 20, gap: 16 }}>
      <View>
        <View style={styles.gridRow}>{WEEKDAY_LETTERS_MON.map((l, i) => <Text key={i} style={styles.gridLetter}>{l}</Text>)}</View>
        {grid.weeks.map((week, r) => (
          <View key={r} style={styles.gridRow}>
            {week.map(c => {
              const d = byDay.get(c.day);
              const isToday = c.day === today;
              const isSel = c.day === sel;
              const dots = (d?.items ?? []).slice(0, 3);
              const rain = rainByDay.get(c.day);
              return (
                <Press key={c.day} accessibilityRole="button" accessibilityState={{ selected: isSel }}
                  accessibilityLabel={`${c.date}${isToday ? ', today' : ''}, ${d?.items.length ?? 0} items${d && d.ratio > 1 ? ', over capacity' : ''}${rain ? `, rain from ${rain}` : ''}`}
                  onPress={() => { haptic.tick(); onSelect(c.day); }}
                  style={[styles.cell, isSel && styles.cellSel, d && d.ratio > 1 && styles.cellOver]}>
                  {rain && <View pointerEvents="none" style={styles.cellRain} />}
                  <View style={[styles.cellNum, isToday && { backgroundColor: paper.color.accentCobalt }]}>
                    <Text style={[styles.cellText, !c.inMonth && { color: paper.color.dotInactive }, isToday && { color: paper.color.bg, fontWeight: '700' }]}>{c.date}</Text>
                  </View>
                  <View style={styles.dots}>{dots.map(i => <View key={i.id} style={[styles.dot, { backgroundColor: dotColor(i) }]} />)}</View>
                </Press>
              );
            })}
          </View>
        ))}
      </View>
      <View style={styles.card}>
        <View style={styles.between}>
          <Text style={styles.cardTitle}>{SHORT[w.weekday]} {w.day}{sel === today ? ' · today' : ''}</Text>
          <Text style={styles.hint}>{picked ? `${picked.items.length} item${picked.items.length === 1 ? '' : 's'}` : ''}</Text>
        </View>
        {selectedRain && (
          <View style={styles.agendaRow} accessible accessibilityLabel={`Rain ${selectedRain}. Take an umbrella.`}>
            <View style={styles.marker}><Icon n="umbrella" s={14} c={paper.color.accentCobalt} /></View>
            <Text style={[styles.agendaTitle, styles.agendaRain]}>Rain {selectedRain} · take an umbrella</Text>
          </View>
        )}
        {(picked?.items ?? []).slice(0, 4).map(i => (
          <View key={i.id} style={styles.agendaRow}>
            <View style={styles.marker}><View style={[styles.dot, { backgroundColor: dotColor(i) }]} /></View>
            <Text numberOfLines={1} style={styles.agendaTitle}>{i.title}</Text>
            <Text style={styles.hint}>{String(toWall(i.start, tz).hour).padStart(2, '0')}:{String(toWall(i.start, tz).minute).padStart(2, '0')}</Text>
          </View>
        ))}
        {picked && picked.items.length === 0 && <Text style={styles.hint}>Nothing planned.</Text>}
        <Press accessibilityRole="button" accessibilityLabel="Open this day" onPress={() => { haptic.tap(); onOpenDay(sel); }} style={styles.linkRow}>
          <Text style={styles.link}>Open this day</Text>
        </Press>
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  card: { backgroundColor: paper.color.surfaceGlass, borderWidth: 1, borderColor: paper.color.surfaceChip, borderRadius: paper.radius.lg + 4, padding: 16, gap: 10 },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  cardTitle: { color: paper.color.textPrimary, fontSize: 15, fontWeight: '700' },
  hint: { color: paper.color.textSecondary, fontSize: 13, fontWeight: '400' },
  linkRow: { minHeight: 44, justifyContent: 'center' },
  link: { color: paper.color.accentCobalt, fontSize: 15, fontWeight: '700' },
  gridRow: { flexDirection: 'row', marginBottom: 4 },
  gridLetter: { flex: 1, textAlign: 'center', color: paper.color.textTertiary, fontSize: 11, fontWeight: '700', marginBottom: 4 },
  cell: { flex: 1, height: 56, borderRadius: 16, alignItems: 'center', justifyContent: 'center', gap: 4, borderWidth: 1.5, borderColor: 'transparent' },
  cellSel: { backgroundColor: paper.color.surfaceChip },
  cellOver: { borderColor: paper.color.accentYellow },
  cellNum: { width: 26, height: 26, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  cellText: { color: paper.color.textPrimary, fontSize: 15, fontWeight: '700', fontVariant: ['tabular-nums'] },
  dots: { flexDirection: 'row', gap: 3, height: 5 },
  dot: { width: 5, height: 5, borderRadius: 3 },
  // The same soft cobalt wash as the Day and Week rain bands, so the cue never reads as a load bar.
  cellRain: { ...StyleSheet.absoluteFill, borderRadius: 16, backgroundColor: paper.color.accentCobalt + '1F' },
  marker: { width: 16, alignItems: 'center', justifyContent: 'center' },
  agendaRow: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 24 },
  agendaTitle: { flex: 1, color: paper.color.textPrimary, fontSize: 15, fontWeight: '400' },
  agendaRain: { color: paper.color.textSecondary },
});
