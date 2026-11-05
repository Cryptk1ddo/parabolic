import { memo, useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { useShallow } from 'zustand/react/shallow';
import { MONTH_NAMES, WEEKDAY_LETTERS_MON, WEEKDAY_SHORT, addDays, formatDuration, toWall, type Instant } from '@parabolic/shared';
import { readWindow } from '@/calendar/map';
import { paper } from '@/design/paper-tokens';
import { Icon } from '@/design/primitives';
import { Press } from '@/components/press';
import { haptic, spring } from '@/design/motion';
import { useDayBudget } from '@/state/engine';
import { useStore } from '@/state/store';
import { buildQuarter, explainRunway, hours, weekRange, type Quarter, type QuarterDay, type QuarterWeek, type Runway } from '@/state/quarter';

const short = (month: number) => MONTH_NAMES[month - 1]!.slice(0, 3);
/** "7–10 Dec", "28 Sep – 1 Nov". */
function rangeText(from: Instant, to: Instant, tz: string): string {
  const a = toWall(from, tz);
  const b = toWall(to, tz);
  return a.month === b.month ? `${a.day}–${b.day} ${short(b.month)}` : `${a.day} ${short(a.month)} – ${b.day} ${short(b.month)}`;
}

/** The quarter holding `anchor`, as a runway; null skips the work (the Timeline asks only while it shows the quarter). */
export function useQuarter(anchor: Instant | null): Quarter | null {
  const { now, events, tasks, settings, reading } = useStore(useShallow(s => ({
    now: s.now, events: s.events, tasks: s.tasks, settings: s.settings, reading: !s.demo && s.calendarIds != null,
  })));
  const budgetMin = useDayBudget();
  return useMemo(() => {
    if (anchor == null) return null;
    // Device calendar events are read only so far ahead; days after that are marked, not shown as empty.
    const readUntil = reading ? readWindow(now, settings.timeZone).end : Infinity;
    return buildQuarter({ anchor, now, events, tasks, settings, budgetMin, readUntil });
  }, [anchor, now, events, tasks, settings, budgetMin, reading]);
}

/** The header chip: what the quarter needs from you, in a few words. */
export function quarterSummary(q: Quarter): string {
  if (q.atRisk.length) return `${q.atRisk.length} deadline${q.atRisk.length === 1 ? '' : 's'} at risk`;
  if (q.daysLeft === 0) return 'Quarter over';
  return `${hours(q.leftMin)} left`;
}

/**
 * Three months as a runway (Paper: "Timeline / Quarter v2 · Runway"): the weeks ahead in one strip with the free
 * focus time each one has, deadlines checked against the time before them, and the one that does not fit explained.
 * Weeks already past fold into one row. Tap a week to see its days.
 */
export const QuarterPanel = memo(function QuarterPanel({ anchor, top, bottom, onOpenDay, onOpenWeek, onOpenTask }: {
  anchor: Instant; top: number; bottom: number; onOpenDay(d: Instant): void; onOpenWeek(monday: Instant): void; onOpenTask(id: string): void;
}) {
  const q = useQuarter(anchor);
  const tz = useStore(s => s.settings.timeZone);
  const budgetMin = useDayBudget();
  const [showPast, setShowPast] = useState(false);
  const [open, setOpen] = useState<Instant | null>(null);
  if (!q) return null;

  const pastWeeks = q.weeks.filter(w => w.past && !w.current);
  const over = q.daysLeft === 0;
  // A quarter that is over shows every week; one in progress folds the weeks behind it.
  const fold = !over && pastWeeks.length > 0;
  const weeks = fold && !showPast ? q.weeks.filter(w => !w.past || w.current) : q.weeks;
  const first = q.atRisk[0];
  // The days the first deadline at risk has to work with, underlined in the strip.
  const runway = first ? { from: q.weeks.flatMap(w => w.days).find(d => d.today)?.day ?? q.start, to: first.deadline } : null;
  const last = toWall(addDays(q.end, -1, tz), tz);

  return (
    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingTop: top + 8, paddingBottom: bottom, paddingHorizontal: 16 }}>
      <View style={styles.hero} accessible accessibilityLabel={over
        ? 'This quarter is over.'
        : `${hours(q.freeMin)} of focus time before ${last.day} ${short(last.month)}. ${hours(q.dueMin)} due by deadlines, ${hours(q.leftMin)} left. ${q.daysLeft} days to go.`}>
        {over ? <Text style={styles.heroBig}>Done</Text> : (
          <>
            <View style={styles.heroRow}>
              <Text style={styles.heroBig}>{hours(q.freeMin)}</Text>
              <Text style={styles.heroLabel}>of focus time before {last.day} {short(last.month)}</Text>
            </View>
            <View style={styles.bar}>
              <View style={[styles.barDue, { flex: Math.min(q.dueMin, q.freeMin) || 0.0001 }, q.dueMin > q.freeMin && { backgroundColor: paper.color.accentYellow }]} />
              <View style={[styles.barOpen, { flex: q.leftMin || 0.0001 }]} />
            </View>
            <View style={styles.between}>
              <Text style={styles.strong}>{hours(q.dueMin)} due by deadlines<Text style={styles.soft}> · {hours(q.leftMin)} left</Text></Text>
              <Text style={styles.faint}>{q.daysLeft} day{q.daysLeft === 1 ? '' : 's'} to go</Text>
            </View>
          </>
        )}
        {over && <Text style={styles.heroLabel}>This quarter is over. The weeks below show how it went.</Text>}
      </View>

      <View style={styles.ribbon}>
        {fold && (
          <Press to={0.98} accessibilityRole="button" accessibilityState={{ expanded: showPast }}
            accessibilityLabel={`${showPast ? 'Hide' : 'Show'} the ${pastWeeks.length} earlier weeks of this quarter`}
            onPress={() => { haptic.tick(); setShowPast(v => !v); }} style={styles.earlier}>
            <View style={showPast && styles.turned}><Icon n="right" s={12} c={paper.color.textTertiary} w={2.6} /></View>
            <Text style={[styles.strong, styles.grow, { color: paper.color.textSecondary }]}>Earlier this quarter<Text style={styles.faint}> · {pastWeeks.length} week{pastWeeks.length === 1 ? '' : 's'}</Text></Text>
            <Text style={styles.faint}>{rangeText(Math.max(q.start, pastWeeks[0]!.monday), addDays(pastWeeks[pastWeeks.length - 1]!.monday, 6, tz), tz)}</Text>
          </Press>
        )}
        <View style={styles.row} importantForAccessibility="no-hide-descendants">
          <View style={styles.lane} />
          {WEEKDAY_LETTERS_MON.map((l, i) => <Text key={i} style={[styles.cell, styles.letter]}>{l}</Text>)}
          <Text style={[styles.free, styles.letter]}>Left</Text>
        </View>
        {weeks.map((w, i) => (
          <View key={w.monday}>
            <WeekRow week={w} label={monthLabel(w, i === 0, tz)} runway={runway} clear={q.clearRun} selected={open === w.monday} tz={tz}
              onPress={() => { haptic.tick(); setOpen(o => (o === w.monday ? null : w.monday)); }} />
            {open === w.monday && <WeekPeek week={w} tz={tz} budgetMin={budgetMin} onOpenDay={onOpenDay} onOpenWeek={onOpenWeek} />}
          </View>
        ))}
      </View>

      {first && <RiskCard runway={first} tz={tz} onOpenTask={onOpenTask} onOpenWeek={() => onOpenWeek(first.deadline)} />}

      <View style={styles.section}>
        <View style={[styles.between, styles.sectionHead]}>
          <Text style={styles.sectionTitle}>Deadlines</Text>
          {q.runways.length > 0 && <Text style={styles.faint}>work due · free before it</Text>}
        </View>
        {q.runways.length === 0 && <Text style={styles.soft}>{over ? 'No deadlines were left open.' : 'No deadlines this quarter. Free time stays free.'}</Text>}
        {q.runways.map(r => <DeadlineRow key={r.taskId} runway={r} tz={tz} onPress={() => { haptic.tap(); onOpenTask(r.taskId); }} />)}
      </View>

      {q.clearRun && <ClearRunNote run={q.clearRun} tz={tz} />}
    </ScrollView>
  );
});

/** The month a week row names in its left lane: on the first row shown, and where a month begins. */
function monthLabel(w: QuarterWeek, firstShown: boolean, tz: string): string | null {
  const inQ = w.days.filter(d => d.inQuarter);
  const starts = inQ.find(d => toWall(d.day, tz).day === 1);
  if (starts) return short(toWall(starts.day, tz).month);
  return firstShown && inQ[0] ? short(toWall(inQ[0].day, tz).month) : null;
}

type Cell = { kind: 'day'; day: QuarterDay } | { kind: 'away'; days: QuarterDay[]; title: string } | { kind: 'clear'; days: QuarterDay[]; title: string } | { kind: 'gap'; n: number };

/** A week's seven cells, with a run of days away (or the clear run) drawn as one span. */
function cellsOf(w: QuarterWeek, clear: { start: Instant; days: number } | null, tz: string): Cell[] {
  const clearDays = new Set<Instant>();
  if (clear) for (let i = 0, d = clear.start; i < clear.days; i++, d = addDays(d, 1, tz)) clearDays.add(d);
  const out: Cell[] = [];
  for (const d of w.days) {
    const prev = out[out.length - 1];
    if (!d.inQuarter) { if (prev?.kind === 'gap') prev.n++; else out.push({ kind: 'gap', n: 1 }); continue; }
    const kind = d.away && !d.due.length ? 'away' : clearDays.has(d.day) && !d.due.length ? 'clear' : null;
    if (kind && prev && (prev.kind === 'away' || prev.kind === 'clear') && prev.kind === kind && (kind === 'clear' || prev.title === d.away)) { prev.days.push(d); continue; }
    if (kind === 'away') { out.push({ kind, days: [d], title: d.away ?? '' }); continue; }
    if (kind === 'clear') { out.push({ kind, days: [d], title: 'nothing booked' }); continue; }
    out.push({ kind: 'day', day: d });
  }
  // Where the clear run is cut by the end of a week, a lone day reads better as a plain day.
  return out.map((c): Cell => (c.kind === 'clear' && c.days.length === 1 ? { kind: 'day', day: c.days[0]! } : c));
}

const fill = (booked: number) => (booked >= 0.5 ? paper.color.surfaceSelected : booked >= 0.25 ? paper.color.surfaceChip : booked > 0 ? paper.color.hairline : 'transparent');
const span = (n: number) => ({ flexGrow: n, flexBasis: (n - 1) * GAP });

const WeekRow = memo(function WeekRow({ week, label, runway, clear, selected, tz, onPress }: {
  week: QuarterWeek; label: string | null; runway: { from: Instant; to: Instant } | null; clear: { start: Instant; days: number } | null;
  selected: boolean; tz: string; onPress(): void;
}) {
  const due = week.days.flatMap(d => d.due);
  const away = [...new Set(week.days.filter(d => d.inQuarter && d.away).map(d => d.away))];
  const a11y = `Week of ${weekRange(week.monday, tz, MONTH_NAMES)}. ${week.past ? 'Past.' : week.unread ? 'Calendar not read this far ahead.' : `${hours(week.leftMin)} of focus time left.`}`
    + `${away.length ? ` ${away.join(', ')}.` : ''}${due.map(x => ` ${x.title} due${x.atRisk ? ', at risk' : ''}.`).join('')} Show its days.`;
  return (
    <Press to={0.98} accessibilityRole="button" accessibilityState={{ expanded: selected }} accessibilityLabel={a11y} hitSlop={{ top: 6, bottom: 6 }}
      onPress={onPress} style={[styles.row, styles.week, selected && styles.weekOpen]}>
      <Text style={styles.lane}>{label ?? ''}</Text>
      {cellsOf(week, clear, tz).map((c, i) => {
        if (c.kind === 'gap') return <View key={i} style={[styles.cell, span(c.n)]} />;
        if (c.kind === 'away') {
          const a = toWall(c.days[0]!.day, tz).day;
          const b = toWall(c.days[c.days.length - 1]!.day, tz).day;
          return (
            <View key={i} style={[styles.cell, styles.away, span(c.days.length)]}>
              <Text numberOfLines={1} style={styles.spanText}>{c.days.length > 1 ? `${a}–${b}` : a}{c.days.length > 2 ? ` · ${c.title}` : ''}</Text>
            </View>
          );
        }
        if (c.kind === 'clear') {
          const a = toWall(c.days[0]!.day, tz).day;
          const b = toWall(c.days[c.days.length - 1]!.day, tz).day;
          return (
            <View key={i} style={[styles.cell, styles.clear, span(c.days.length)]}>
              <Text numberOfLines={1} style={[styles.spanText, { color: paper.color.path }]}>{a}–{b}{c.days.length > 2 ? '  nothing booked' : ''}</Text>
            </View>
          );
        }
        return <DayCell key={i} d={c.day} tz={tz} underline={!!runway && !c.day.past && c.day.day >= runway.from && addDays(c.day.day, 1, tz) <= runway.to} />;
      })}
      <Text style={[styles.free, styles.freeText, week.atRisk && { color: paper.color.accentYellow, fontWeight: '800' }, (week.past || week.unread) && { color: paper.color.textTertiary }]}>
        {week.past ? '–' : week.unread ? '?' : hours(week.leftMin)}
      </Text>
    </Press>
  );
});

function DayCell({ d, tz, underline }: { d: QuarterDay; tz: string; underline: boolean }) {
  const n = toWall(d.day, tz).day;
  const due = d.due[0];
  const risky = d.due.some(x => x.atRisk);
  const line = risky ? paper.color.accentYellow : paper.color.accentCobalt;
  return (
    <View style={[styles.cell, styles.day, { backgroundColor: d.past ? 'transparent' : fill(d.booked) },
      due && { borderColor: line, borderWidth: 1.5 }, risky && { backgroundColor: paper.color.surfaceChip }]}>
      {d.today
        ? <View style={styles.todayDot}><Text style={[styles.num, { color: paper.color.bg, fontWeight: '800' }]}>{n}</Text></View>
        : <Text style={[styles.num, d.past && { color: paper.color.dotInactive }, n === 1 && { fontWeight: '800' }, due && { color: line, fontWeight: '800' }]}>{n}</Text>}
      {underline && <View style={styles.underline} />}
    </View>
  );
}

/** The week opened under its row: free time per day, what takes it, and the way into the week. */
function WeekPeek({ week, tz, budgetMin, onOpenDay, onOpenWeek }: {
  week: QuarterWeek; tz: string; budgetMin: number; onOpenDay(d: Instant): void; onOpenWeek(monday: Instant): void;
}) {
  const shown = useSharedValue(0);
  useEffect(() => { shown.set(withSpring(1, spring.snappy)); }, [shown]);
  const enter = useAnimatedStyle(() => ({ opacity: shown.get(), transform: [{ translateY: (1 - shown.get()) * -6 }] }));
  const days = week.days.filter(d => d.inQuarter);
  const away = days.filter(d => d.away);
  const due = days.flatMap(d => d.due.map(x => ({ ...x, day: d.day })));
  const names = (xs: QuarterDay[]) => (xs.length > 1
    ? `${WEEKDAY_SHORT[toWall(xs[0]!.day, tz).weekday]}–${WEEKDAY_SHORT[toWall(xs[xs.length - 1]!.day, tz).weekday]}`
    : WEEKDAY_SHORT[toWall(xs[0]!.day, tz).weekday]);
  const lead = away.length ? `${away[0]!.away} ${names(away)}.` : week.past ? 'This week is over.' : null;
  const tail = due.map(x => ` ${x.title} is due ${WEEKDAY_SHORT[toWall(x.day, tz).weekday]}${x.atRisk ? ' and is short of time' : ''}.`).join('');
  const ahead = days.filter(d => !d.past).length;
  // The week's number, worked out in front of the person: the daily cap, what events leave of it, what deadlines take.
  const math = week.past ? null
    : `Focus time is capped at ${formatDuration(budgetMin)} a day, set by today's readiness: ${hours(ahead * budgetMin)} over ${ahead} day${ahead === 1 ? '' : 's'}. `
      + `Events and the time already gone leave ${hours(week.freeMin)}.`
      + (week.dueMin > 0 ? ` Deadline work takes ${hours(week.dueMin)}, so ${hours(week.leftMin)} is left.` : ' No deadline work lands here, so all of it is left.')
      + (week.unread ? ' Your calendar is not read this far ahead yet, so its events are not counted.' : '');
  return (
    <Animated.View style={[styles.peek, enter]}>
      <View style={styles.between}>
        <Text style={styles.peekTitle}>{weekRange(week.monday, tz, MONTH_NAMES)}</Text>
        {!week.past && <Text style={[styles.strong, week.atRisk && { color: paper.color.accentYellow }]}>{hours(week.leftMin)} left</Text>}
      </View>
      <View style={styles.bars}>
        {days.map(d => {
          const w = toWall(d.day, tz);
          // Full height is the daily cap; the bar is the focus time events leave, its lower part what deadlines take.
          const h = d.away ? 40 : Math.max(4, Math.round((d.freeMin / Math.max(1, budgetMin)) * 40));
          const dueH = d.freeMin > 0 ? Math.round((d.dueMin / d.freeMin) * h) : 0;
          const isDue = d.due.length > 0;
          const risky = d.due.some(x => x.atRisk);
          return (
            <Press key={d.day} to={0.96} accessibilityRole="button" accessibilityLabel={`${WEEKDAY_SHORT[w.weekday]} ${w.day}. ${d.away ?? `${hours(d.freeMin)} of focus time, ${hours(d.leftMin)} left`}${isDue ? `. ${d.due.map(x => x.title).join(', ')} due` : ''}. Open this day.`}
              onPress={() => { haptic.tick(); onOpenDay(d.day); }} style={styles.barCol}>
              <View style={[styles.dayBar, { height: h },
                d.away ? styles.away : { backgroundColor: d.past || d.leftMin === 0 ? paper.color.surfaceChip : paper.color.accentCobalt },
                isDue && { borderWidth: 1.5, borderColor: risky ? paper.color.accentYellow : paper.color.fabFill }]}>
                {dueH > 0 && !d.away && <View style={[styles.dueFill, { height: dueH }]} />}
              </View>
              <Text numberOfLines={1} style={[styles.barLabel, isDue && { color: risky ? paper.color.accentYellow : paper.color.textPrimary }]}>
                {WEEKDAY_SHORT[w.weekday]}{isDue ? ' · due' : d.leftMin > 0 && !d.past ? ` · ${hours(d.leftMin).replace(' min', 'm')}` : ''}
              </Text>
            </Press>
          );
        })}
      </View>
      {(lead || tail) && <Text style={styles.body}>{lead && <Text style={styles.bodyStrong}>{lead}</Text>}{lead ? tail : tail.trimStart()}</Text>}
      {math && <Text style={styles.math}>{math}</Text>}
      <View style={styles.actions}>
        <Press accessibilityRole="button" accessibilityLabel="Open this week" onPress={() => { haptic.tap(); onOpenWeek(week.monday); }} style={styles.primary}>
          <Text style={styles.primaryText}>Open week</Text>
        </Press>
      </View>
    </Animated.View>
  );
}

function RiskCard({ runway: r, tz, onOpenTask, onOpenWeek }: { runway: Runway; tz: string; onOpenTask(id: string): void; onOpenWeek(): void }) {
  const w = toWall(r.deadline, tz);
  const text = explainRunway(r);
  return (
    <View style={styles.risk}>
      <View style={styles.riskHead}>
        <View style={styles.riskDot} />
        <Text style={[styles.strong, { color: paper.color.accentYellow }]}>{'Won’t fit'} · due {WEEKDAY_SHORT[w.weekday]} {w.day} {short(w.month)}</Text>
      </View>
      <Text style={styles.riskTitle}>{text.title}</Text>
      <Text style={styles.body}>{text.body}</Text>
      <View style={styles.actions}>
        <Press accessibilityRole="button" accessibilityLabel={`Open ${r.title}`} onPress={() => { haptic.tap(); onOpenTask(r.taskId); }} style={styles.primary}>
          <Text style={styles.primaryText}>Open task</Text>
        </Press>
        <Press accessibilityRole="button" accessibilityLabel="Open the week it is due" onPress={() => { haptic.tap(); onOpenWeek(); }} style={styles.secondary}>
          <Text style={styles.secondaryText}>Open week</Text>
        </Press>
      </View>
    </View>
  );
}

function DeadlineRow({ runway: r, tz, onPress }: { runway: Runway; tz: string; onPress(): void }) {
  const w = toWall(r.deadline, tz);
  const risky = r.shortMin > 0;
  const sub = risky ? `${hours(r.needMin)} of work · ${hours(r.shortMin)} short` : `${hours(r.needMin)} of work · fits, ${hours(r.freeMin - r.dueByMin)} to spare`;
  return (
    <Press to={0.98} accessibilityRole="button" accessibilityLabel={`${r.title}, due ${w.day} ${MONTH_NAMES[w.month - 1]}. ${sub}. Open task.`} onPress={onPress} style={styles.deadline}>
      <View style={styles.date}>
        <Text style={[styles.dateNum, risky && { color: paper.color.accentYellow }]}>{w.day}</Text>
        <Text style={styles.dateMonth}>{short(w.month).toUpperCase()}</Text>
      </View>
      <View style={styles.grow}>
        <Text numberOfLines={1} style={styles.deadlineTitle}>{r.title}</Text>
        <Text style={[styles.faint, { color: risky ? paper.color.accentYellow : paper.color.textSecondary }]}>{sub}</Text>
      </View>
      {/* Work due by this deadline against the free time before it. */}
      <View style={styles.meter}>
        <View style={[styles.meterDue, { flex: Math.min(r.dueByMin, r.freeMin) || 0.0001 }, risky && { backgroundColor: paper.color.accentYellow }]} />
        {risky
          ? <View style={[styles.meterShort, { flex: r.shortMin }]} />
          : <View style={[styles.meterOpen, { flex: Math.max(0.0001, r.freeMin - r.dueByMin) }]} />}
      </View>
    </Press>
  );
}

function ClearRunNote({ run, tz }: { run: { start: Instant; days: number }; tz: string }) {
  const range = rangeText(run.start, addDays(run.start, run.days - 1, tz), tz);
  return (
    <View style={styles.clearNote} accessible accessibilityLabel={`Longest clear run: ${range}. ${run.days} days with nothing booked.`}>
      <View style={styles.clearIcon}><Icon n="right" s={16} c={paper.color.path} w={2.4} /></View>
      <View style={styles.grow}>
        <Text style={styles.deadlineTitle}>Longest clear run: {range}</Text>
        <Text style={styles.soft}>{run.days} days with nothing booked. Good for deep work.</Text>
      </View>
    </View>
  );
}

const GAP = 3;
const styles = StyleSheet.create({
  hero: { gap: 10, paddingHorizontal: 4, paddingTop: 12 },
  heroRow: { flexDirection: 'row', alignItems: 'baseline', gap: 10 },
  heroBig: { color: paper.color.textPrimary, fontSize: 48, lineHeight: 52, fontWeight: '800', letterSpacing: -1.4, fontVariant: ['tabular-nums'] },
  heroLabel: { flex: 1, color: paper.color.textSecondary, fontSize: 15, lineHeight: 20 },
  bar: { flexDirection: 'row', height: 8, gap: 2 },
  barDue: { backgroundColor: paper.color.accentCobalt, borderTopLeftRadius: 4, borderBottomLeftRadius: 4 },
  barOpen: { backgroundColor: paper.color.surfaceChip, borderTopRightRadius: 4, borderBottomRightRadius: 4 },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  strong: { color: paper.color.textPrimary, fontSize: 13, lineHeight: 16, fontWeight: '700' },
  soft: { color: paper.color.textSecondary, fontSize: 13, lineHeight: 16, fontWeight: '400' },
  faint: { color: paper.color.textTertiary, fontSize: 13, lineHeight: 16, fontWeight: '400' },
  grow: { flex: 1 },
  ribbon: { paddingTop: 24, gap: 4 },
  earlier: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, paddingHorizontal: 4 },
  turned: { transform: [{ rotate: '90deg' }] },
  row: { flexDirection: 'row', alignItems: 'center', gap: GAP },
  week: { height: 32, borderRadius: 8 },
  weekOpen: { backgroundColor: paper.color.surfaceChip },
  lane: { width: 34, color: paper.color.textPrimary, fontSize: 13, lineHeight: 16, fontWeight: '800' },
  letter: { textAlign: 'center', color: paper.color.textTertiary, fontSize: 11, lineHeight: 14, fontWeight: '700' },
  cell: { flexGrow: 1, flexBasis: 0, flexShrink: 1 },
  day: { height: 32, borderRadius: 6, alignItems: 'center', justifyContent: 'center', borderWidth: 0, overflow: 'hidden' },
  num: { color: paper.color.textPrimary, fontSize: 13, lineHeight: 16, fontWeight: '700', fontVariant: ['tabular-nums'] },
  todayDot: { width: 24, height: 24, borderRadius: 999, backgroundColor: paper.color.accentCobalt, alignItems: 'center', justifyContent: 'center' },
  underline: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 2, backgroundColor: paper.color.accentYellow },
  away: { height: 32, borderRadius: 6, borderWidth: 1, borderStyle: 'dashed', borderColor: paper.color.eventOutline, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  clear: { height: 32, borderRadius: 6, borderWidth: 1, borderColor: paper.color.sageLine, backgroundColor: paper.color.pathFill, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
  spanText: { color: paper.color.textSecondary, fontSize: 13, lineHeight: 16, fontWeight: '700' },
  free: { width: 38, textAlign: 'right' },
  freeText: { color: paper.color.textPrimary, fontSize: 13, lineHeight: 16, fontWeight: '700', fontVariant: ['tabular-nums'] },
  peek: { marginTop: 6, marginBottom: 4, gap: 14, padding: 16, borderRadius: 20, backgroundColor: paper.color.menu, borderWidth: 1, borderColor: paper.color.surfaceChip },
  peekTitle: { color: paper.color.textPrimary, fontSize: 17, lineHeight: 22, fontWeight: '800' },
  bars: { flexDirection: 'row', gap: 6, alignItems: 'flex-end' },
  barCol: { flex: 1, minHeight: 64, alignItems: 'stretch', justifyContent: 'flex-end', gap: 6 },
  dayBar: { borderRadius: 6, overflow: 'hidden', justifyContent: 'flex-end' },
  dueFill: { backgroundColor: paper.color.surfaceBadge },
  math: { color: paper.color.textTertiary, fontSize: 13, lineHeight: 18 },
  barLabel: { textAlign: 'center', color: paper.color.textTertiary, fontSize: 11, lineHeight: 14, fontWeight: '700' },
  body: { color: paper.color.textSecondary, fontSize: 15, lineHeight: 21 },
  bodyStrong: { color: paper.color.textPrimary, fontWeight: '700' },
  actions: { flexDirection: 'row', gap: 8 },
  primary: { minHeight: 44, paddingHorizontal: 18, borderRadius: 999, backgroundColor: paper.color.fabFill, justifyContent: 'center' },
  primaryText: { color: paper.color.bg, fontSize: 15, fontWeight: '700' },
  secondary: { minHeight: 44, paddingHorizontal: 18, borderRadius: 999, backgroundColor: paper.color.surfaceChip, justifyContent: 'center' },
  secondaryText: { color: paper.color.textPrimary, fontSize: 15, fontWeight: '700' },
  risk: { marginTop: 24, gap: 12, padding: 16, borderRadius: 20, backgroundColor: paper.color.surfaceBadge, borderWidth: 1, borderColor: paper.color.surfaceChip },
  riskHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  riskDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: paper.color.accentYellow },
  riskTitle: { color: paper.color.textPrimary, fontSize: 20, lineHeight: 26, fontWeight: '800', letterSpacing: -0.4 },
  section: { paddingTop: 28, gap: 4 },
  sectionHead: { paddingHorizontal: 4, paddingBottom: 8 },
  sectionTitle: { color: paper.color.textPrimary, fontSize: 20, lineHeight: 26, fontWeight: '800', letterSpacing: -0.4 },
  deadline: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 60, paddingHorizontal: 4 },
  date: { width: 40, alignItems: 'center' },
  dateNum: { color: paper.color.textPrimary, fontSize: 22, lineHeight: 24, fontWeight: '800', fontVariant: ['tabular-nums'] },
  dateMonth: { color: paper.color.textTertiary, fontSize: 11, lineHeight: 14, fontWeight: '700' },
  deadlineTitle: { color: paper.color.textPrimary, fontSize: 15, lineHeight: 20, fontWeight: '700' },
  meter: { width: 72, height: 6, flexDirection: 'row', gap: 2 },
  meterDue: { backgroundColor: paper.color.accentCobalt, borderTopLeftRadius: 3, borderBottomLeftRadius: 3 },
  meterOpen: { backgroundColor: paper.color.surfaceSelected, borderTopRightRadius: 3, borderBottomRightRadius: 3 },
  meterShort: { borderWidth: 1, borderStyle: 'dashed', borderColor: paper.color.accentYellow, borderTopRightRadius: 3, borderBottomRightRadius: 3 },
  clearNote: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingTop: 20, paddingHorizontal: 4 },
  clearIcon: { width: 40, height: 40, borderRadius: 12, backgroundColor: paper.color.pathFill, alignItems: 'center', justifyContent: 'center' },
});
