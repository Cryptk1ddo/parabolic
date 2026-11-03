import { memo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import {
  MINUTE, MONTH_NAMES, WEEKDAY_LETTERS_MON, formatDuration, monthGrid, startOfDay, toWall, type Instant,
} from '@parabolic/shared';
import { day } from '@/design/day-tokens';
import { paper } from '@/design/paper-tokens';
import { Press } from '@/components/press';
import { haptic } from '@/design/motion';
import { BUSY_RATIO, quarterMonths, type DayItem } from '@/state/timeline';

export interface DayData { day: Instant; items: DayItem[]; ratio: number; taskMin: number }

const SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const dotColor = (i: DayItem) => (i.fixed ? paper.color.textSecondary : i.tone === 'physical' ? paper.color.accentYellow : paper.color.accentCyan);
const fill = (i: DayItem) => day.block[i.tone][1];

/** Rows of hour lines and labels for a window of the day, `perHour` points tall per hour. */
function Hours({ from, to, perHour }: { from: number; to: number; perHour: number }) {
  return (
    <>
      {Array.from({ length: to - from + 1 }, (_, i) => from + i).map(h => (
        <View key={h} pointerEvents="none" style={[styles.hourRow, { top: (h - from) * perHour }]}>
          {h % 2 === (from % 2) && <Text style={styles.hourLabel}>{String(h).padStart(2, '0')}</Text>}
          <View style={styles.hourLine} />
        </View>
      ))}
    </>
  );
}

function Column({ data, from, to, perHour, tz, now, onHeader, detail }: {
  data: DayData; from: number; to: number; perHour: number; tz: string; now: Instant; onHeader(): void; detail: boolean;
}) {
  const today = startOfDay(now, tz) === data.day;
  const w = toWall(data.day, tz);
  const top0 = data.day + from * 60 * MINUTE;
  return (
    <View style={{ flex: 1 }}>
      <Press accessibilityRole="button" accessibilityLabel={`${SHORT[w.weekday]} ${w.day}${today ? ', today' : ''}. Open this day.`} onPress={() => { haptic.tick(); onHeader(); }} style={styles.colHead}>
        <Text style={[styles.colLetter, today && { color: paper.color.accentCyan }]}>{detail ? SHORT[w.weekday]!.toUpperCase() : WEEKDAY_LETTERS_MON[(w.weekday + 6) % 7]}</Text>
        <View style={[styles.dateDot, today && { backgroundColor: paper.color.accentCyan }]}>
          <Text style={[styles.dateNum, today && { color: paper.color.bg }]}>{w.day}</Text>
        </View>
      </Press>
      {!detail && (
        <View style={styles.loadTrack} accessibilityLabel={`Load ${Math.round(data.ratio * 100)} percent`}>
          <View style={[styles.loadFill, { width: `${Math.min(1, data.ratio) * 100}%`, backgroundColor: data.ratio > 1 ? paper.color.accentYellow : paper.color.accentCyan }]} />
        </View>
      )}
      <View style={{ height: (to - from) * perHour, marginTop: detail ? 4 : 6 }}>
        {today && <View style={[StyleSheet.absoluteFill, styles.todayWash]} />}
        {data.items.map(it => {
          const top = ((it.start - top0) / MINUTE / 60) * perHour;
          const h = Math.max(10, ((it.end - it.start) / MINUTE / 60) * perHour - 2);
          if (top + h < 0 || top > (to - from) * perHour) return null;
          return (
            <View key={it.id} accessibilityLabel={`${it.title}, ${it.fixed ? 'fixed' : 'flexible'}`}
              style={[styles.blk, { top, height: h, backgroundColor: fill(it), }, !it.fixed && styles.blkPlanned]}>
              {it.past && <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: paper.color.bg, opacity: 0.45, borderRadius: 8 }]} />}
              {detail && h >= 22 && <Text numberOfLines={h > 44 ? 3 : 1} style={styles.blkText}>{it.title}</Text>}
            </View>
          );
        })}
      </View>
    </View>
  );
}

/** Three days side by side with titles in the blocks. */
export const ThreeDayView = memo(function ThreeDayView({ data, tz, now, from, to, top, bottom, onOpenDay }: {
  data: DayData[]; tz: string; now: Instant; from: number; to: number; top: number; bottom: number; onOpenDay(d: Instant): void;
}) {
  const perHour = 34;
  return (
    <View style={{ paddingTop: top, paddingBottom: bottom, paddingHorizontal: 16 }}>
      <View style={styles.cols}>
        <View style={styles.rail}><View style={{ marginTop: 52 }}><Hours from={from} to={to} perHour={perHour} /></View></View>
        {data.map(d => <Column key={d.day} data={d} from={from} to={to} perHour={perHour} tz={tz} now={now} onHeader={() => onOpenDay(d.day)} detail />)}
      </View>
    </View>
  );
});

/** Seven days as a heat of blocks, with a load bar per day and one sentence about the week. */
export const WeekView = memo(function WeekView({ data, tz, now, from, to, top, bottom, budgetMin, onOpenDay }: {
  data: DayData[]; tz: string; now: Instant; from: number; to: number; top: number; bottom: number; budgetMin: number; onOpenDay(d: Instant): void;
}) {
  const perHour = 26;
  const worst = data.reduce((a, b) => (b.ratio > a.ratio ? b : a), data[0]!);
  const over = worst.ratio > 1;
  const w = toWall(worst.day, tz);
  const best = data.reduce((a, b) => (b.taskMin < a.taskMin ? b : a), data[0]!);
  return (
    <View style={{ paddingTop: top, paddingBottom: bottom, paddingHorizontal: 16, gap: 16 }}>
      <View style={styles.cols}>
        <View style={styles.rail}><View style={{ marginTop: 62 }}><Hours from={from} to={to} perHour={perHour} /></View></View>
        {data.map(d => <Column key={d.day} data={d} from={from} to={to} perHour={perHour} tz={tz} now={now} onHeader={() => onOpenDay(d.day)} detail={false} />)}
      </View>
      <View style={styles.card}>
        <View style={styles.between}>
          <Text style={styles.caps}>THIS WEEK</Text>
          {over ? <View style={styles.tagYellow}><Text style={styles.tagYellowText}>{SHORT[w.weekday]} is over capacity</Text></View> : <Text style={styles.hint}>Balanced</Text>}
        </View>
        <Text style={styles.cardBody}>
          {over
            ? `${formatDuration(worst.taskMin)} of flexible work on ${SHORT[w.weekday]} against about ${formatDuration(budgetMin)} of capacity. ${SHORT[toWall(best.day, tz).weekday]} has the most room.`
            : `Your flexible work fits your capacity every day. ${SHORT[toWall(best.day, tz).weekday]} has the most room.`}
        </Text>
        {over && (
          <Press accessibilityRole="button" accessibilityLabel={`Review ${SHORT[w.weekday]}`} onPress={() => { haptic.tap(); onOpenDay(worst.day); }} style={styles.linkRow}>
            <Text style={styles.link}>Review {SHORT[w.weekday]}</Text>
          </Press>
        )}
      </View>
    </View>
  );
});

/** Month grid with a few dots per day, and the selected day's agenda underneath. */
export const MonthView = memo(function MonthView({ selected, byDay, tz, now, top, bottom, onSelect, onOpenDay }: {
  selected: Instant; byDay: Map<Instant, DayData>; tz: string; now: Instant; top: number; bottom: number; onSelect(d: Instant): void; onOpenDay(d: Instant): void;
}) {
  const grid = monthGrid(selected, tz);
  const sel = startOfDay(selected, tz);
  const today = startOfDay(now, tz);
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
              return (
                <Press key={c.day} accessibilityRole="button" accessibilityState={{ selected: isSel }}
                  accessibilityLabel={`${c.date}${isToday ? ', today' : ''}, ${d?.items.length ?? 0} items${d && d.ratio > 1 ? ', over capacity' : ''}`}
                  onPress={() => { haptic.tick(); onSelect(c.day); }}
                  style={[styles.cell, isSel && styles.cellSel, d && d.ratio > 1 && styles.cellOver]}>
                  <View style={[styles.cellNum, isToday && { backgroundColor: paper.color.accentCyan }]}>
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
        {(picked?.items ?? []).slice(0, 4).map(i => (
          <View key={i.id} style={styles.agendaRow}>
            <View style={[styles.dot, { backgroundColor: dotColor(i) }]} />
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

/** Three months at a glance: each day shaded by how full it is, outlined when it is over capacity. Tap a day to open it. */
export const QuarterView = memo(function QuarterView({ selected, byDay, tz, now, top, bottom, onOpenDay }: {
  selected: Instant; byDay: Map<Instant, DayData>; tz: string; now: Instant; top: number; bottom: number; onOpenDay(d: Instant): void;
}) {
  const today = startOfDay(now, tz);
  return (
    <View style={{ paddingTop: top, paddingBottom: bottom, paddingHorizontal: 20, gap: 18 }}>
      {quarterMonths(selected, tz).map(m => {
        const grid = monthGrid(m, tz);
        const busy = grid.weeks.flat().filter(c => c.inMonth && (byDay.get(c.day)?.ratio ?? 0) >= BUSY_RATIO).length;
        return (
          <View key={m}>
            <View style={styles.between}>
              <Text style={styles.cardTitle}>{MONTH_NAMES[grid.month - 1]}</Text>
              <Text style={styles.hint}>{busy} busy day{busy === 1 ? '' : 's'}</Text>
            </View>
            <View style={[styles.gridRow, { marginTop: 6 }]}>{WEEKDAY_LETTERS_MON.map((l, i) => <Text key={i} style={styles.gridLetter}>{l}</Text>)}</View>
            {grid.weeks.map((week, r) => (
              <View key={r} style={styles.gridRow}>
                {week.map(c => {
                  if (!c.inMonth) return <View key={c.day} style={styles.qCell} />;
                  const d = byDay.get(c.day);
                  const ratio = d?.ratio ?? 0;
                  const isToday = c.day === today;
                  return (
                    <Press key={c.day} accessibilityRole="button"
                      accessibilityLabel={`${MONTH_NAMES[grid.month - 1]} ${c.date}${isToday ? ', today' : ''}, ${d?.items.length ?? 0} items${ratio > 1 ? ', over capacity' : ''}. Open this day.`}
                      onPress={() => { haptic.tick(); onOpenDay(c.day); }}
                      style={[styles.qCell, d && d.items.length > 0 && styles.qCellSome, ratio >= BUSY_RATIO && styles.qCellBusy, ratio > 1 && styles.cellOver]}>
                      <Text style={[styles.qText, isToday && { color: paper.color.accentCyan }]}>{c.date}</Text>
                    </Press>
                  );
                })}
              </View>
            ))}
          </View>
        );
      })}
    </View>
  );
});

const styles = StyleSheet.create({
  qCell: { flex: 1, height: 44, marginHorizontal: 2, borderRadius: 12, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: 'transparent' },
  qCellSome: { backgroundColor: paper.color.surfaceChip },
  qCellBusy: { backgroundColor: paper.color.surfaceSelected },
  qText: { color: paper.color.textPrimary, fontSize: 13, fontWeight: '700', fontVariant: ['tabular-nums'] },
  cols: { flexDirection: 'row', gap: 6 },
  rail: { width: 26 },
  hourRow: { position: 'absolute', left: 0, right: 0, height: 0, width: 400 },
  hourLabel: { position: 'absolute', left: 0, top: -7, width: 22, textAlign: 'right', color: paper.color.textTertiary, fontSize: 11, fontWeight: '400', fontVariant: ['tabular-nums'] },
  hourLine: { position: 'absolute', left: 26, top: 0, width: 340, height: StyleSheet.hairlineWidth, backgroundColor: paper.color.surfaceChip },
  colHead: { alignItems: 'center', gap: 2, minHeight: 46, justifyContent: 'center' },
  colLetter: { color: paper.color.textTertiary, fontSize: 11, fontWeight: '700', letterSpacing: 0.6 },
  dateDot: { width: 28, height: 28, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  dateNum: { color: paper.color.textPrimary, fontSize: 15, fontWeight: '700', fontVariant: ['tabular-nums'] },
  loadTrack: { height: 5, borderRadius: 3, backgroundColor: paper.color.surfaceChip, overflow: 'hidden', marginTop: 4 },
  loadFill: { height: 5, borderRadius: 3 },
  todayWash: { backgroundColor: paper.color.surfaceChip, borderRadius: 12, opacity: 0.5 },
  blk: { position: 'absolute', left: 2, right: 2, borderRadius: 8, paddingHorizontal: 6, paddingVertical: 4, overflow: 'hidden' },
  blkPlanned: { borderWidth: 1, borderColor: paper.color.surfaceSelected },
  blkText: { color: paper.color.textPrimary, fontSize: 11, fontWeight: '700', lineHeight: 13 },
  card: { backgroundColor: paper.color.surfaceGlass, borderWidth: 1, borderColor: paper.color.surfaceChip, borderRadius: paper.radius.lg + 4, padding: 16, gap: 10 },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  caps: { color: paper.color.textTertiary, fontSize: 13, fontWeight: '700', letterSpacing: 1 },
  cardTitle: { color: paper.color.textPrimary, fontSize: 15, fontWeight: '700' },
  cardBody: { color: paper.color.textPrimary, fontSize: 15, lineHeight: 21, fontWeight: '400' },
  hint: { color: paper.color.textSecondary, fontSize: 13, fontWeight: '400' },
  tagYellow: { backgroundColor: paper.color.priorityFill, borderRadius: 12, paddingHorizontal: 10, height: 24, justifyContent: 'center' },
  tagYellowText: { color: paper.color.accentYellow, fontSize: 13, fontWeight: '700' },
  linkRow: { minHeight: 44, justifyContent: 'center' },
  link: { color: paper.color.accentCyan, fontSize: 15, fontWeight: '700' },
  gridRow: { flexDirection: 'row', marginBottom: 4 },
  gridLetter: { flex: 1, textAlign: 'center', color: paper.color.textTertiary, fontSize: 11, fontWeight: '700', marginBottom: 4 },
  cell: { flex: 1, height: 56, borderRadius: 16, alignItems: 'center', justifyContent: 'center', gap: 4, borderWidth: 1.5, borderColor: 'transparent' },
  cellSel: { backgroundColor: paper.color.surfaceChip },
  cellOver: { borderColor: paper.color.accentYellow },
  cellNum: { width: 26, height: 26, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  cellText: { color: paper.color.textPrimary, fontSize: 15, fontWeight: '700', fontVariant: ['tabular-nums'] },
  dots: { flexDirection: 'row', gap: 3, height: 5 },
  dot: { width: 5, height: 5, borderRadius: 3 },
  agendaRow: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 24 },
  agendaTitle: { flex: 1, color: paper.color.textPrimary, fontSize: 15, fontWeight: '400' },
});
