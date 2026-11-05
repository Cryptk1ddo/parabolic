import { useCallback, useMemo, useState } from 'react';
import { StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import type { PlanBlock } from '@parabolic/scheduler';
import { useShallow } from 'zustand/react/shallow';
import { formatDuration, formatHM, startOfDay, type Instant, type WorkKind } from '@parabolic/shared';
import { Icon, LedgerRow, Note } from '@/design/primitives';
import { paper } from '@/design/paper-tokens';
import { Screen } from '@/components/screen';
import { PlanActualBars } from './activity-charts';
import { DAY_AXIS, DayStripChart, STRIP_FILL, placeBlocks } from './day-strip-chart';
import { MOVE_AXIS, MovedRow, movePlace } from './moved-row';
import { ChartLegend } from './parts/chart-legend';
import { ChartOrList } from './parts/chart-or-list';
import { Verdict } from './parts/verdict';
import { WorkingRow } from './parts/working-row';
import { useDayPlan, useRanking } from '@/state/engine';
import {
  KIND_MIN_SESSIONS, dayBlocks, dayStats, doneOn, estimateOver, moveText, movedItems, suggestionsOn, suggestionsVerdict, tasksVerdict, timeToStart, wallMinute,
  type DayBlock,
} from '@/state/insights';
import { rowNote } from '@/state/next-actions';
import { useStore } from '@/state/store';

const NO_PLAN: PlanBlock[] = [];

type Metric = 'tasks' | 'suggestions' | 'estimate';

/** Detail pages for the three activity rows: what was done, what was suggested, and how estimates held up. Counts and reasons only. */
export function ActivityDetail({ metric, day }: { metric: Metric; day?: Instant }) {
  const now = useStore(s => s.now);
  const tz = useStore(s => s.settings.timeZone);
  const today = startOfDay(now, tz);
  const d = day != null && Number.isFinite(day) ? startOfDay(day, tz) : today;
  if (metric === 'tasks') return <TasksDone day={d} today={today} />;
  if (metric === 'suggestions') return <Suggestions day={d} today={today} />;
  return <EstimatePage />;
}

const KIND_LABEL: Record<DayBlock['kind'], string> = { done: 'Done', planned: 'Planned', meeting: 'Meeting' };

function TasksDone({ day: d, today }: { day: Instant; today: Instant }) {
  const { tasks, sessions, recs, events, now, tz, projects } = useStore(useShallow(s => ({ tasks: s.tasks, sessions: s.sessions, recs: s.recommendations, events: s.events, now: s.now, tz: s.settings.timeZone, projects: s.projects })));
  const isToday = d === today;
  const ranking = useRanking();
  const plan = useDayPlan(d);
  // The plan reaches only a week ahead and has no past days; beyond it there are no planned blocks.

  const st = useMemo(() => dayStats({ day: d, tz, tasks, sessions, recs }), [d, tz, tasks, sessions, recs]);
  const done = useMemo(() => doneOn({ day: d, tz, tasks, sessions }), [d, tz, tasks, sessions]);
  const ctx = useMemo(() => ({ now, tz, window: ranking.window, capacity: ranking.capacity, projectName: (id: string) => projects.find(p => p.id === id)?.name }), [now, tz, ranking.window, ranking.capacity, projects]);
  const reasonOf = useCallback((id: string) => {
    const item = ranking.ranked.find(r => r.task.id === id);
    return item ? rowNote(item, ctx) : undefined;
  }, [ranking.ranked, ctx]);
  const blocks = useMemo(
    () => dayBlocks({ day: d, tz, tasks, sessions, events, plan: plan ?? NO_PLAN, ...(isToday ? { now } : {}), reasonOf }),
    [d, tz, tasks, sessions, events, plan, isToday, now, reasonOf],
  );
  const placed = useMemo(() => placeBlocks(blocks, d, tz), [blocks, d, tz]);
  const stillPlanned = blocks.filter(b => b.kind === 'planned');
  const [held, setHeld] = useState<number | null>(null);
  const onHold = useCallback((i: number | null) => setHeld(i), []);

  const total = st.completed + stillPlanned.length;
  const when = isToday ? 'today' : d > today ? 'future' : 'past';
  const meetingAhead = blocks.some(b => b.kind === 'meeting' && (!isToday || b.end > now));
  const nowMin = wallMinute(now, d, tz);
  const nowAt = isToday && nowMin >= DAY_AXIS[0] && nowMin <= DAY_AXIS[1] ? (nowMin - DAY_AXIS[0]) / (DAY_AXIS[1] - DAY_AXIS[0]) : null;
  const heldBlock = held != null ? placed[held]?.block : undefined;
  const readout = heldBlock ? `${KIND_LABEL[heldBlock.kind]} · ${heldBlock.title} · ${blockWhen(heldBlock, tz)}` : '';

  return (
    <Screen title="Tasks done">
      <Verdict
        label={isToday ? 'Tasks done today' : 'Tasks done that day'}
        value={isToday ? `${st.completed} of ${total}` : String(st.completed)}
        reason={tasksVerdict({ completed: st.completed, highValue: st.highValue, left: stillPlanned.length, when, meetingAhead, firstPlanned: stillPlanned[0]?.start ?? null, tz })}
      />
      {blocks.length > 0 && (
        <ChartOrList
          title="Your day"
          hint="hold to read"
          readout={readout}
          summary={`${blocks.filter(b => b.kind === 'done').length} done, ${stillPlanned.length} planned and ${blocks.filter(b => b.kind === 'meeting').length} meetings between 07:00 and 21:00. Use the list to read each one.`}
          chart={(
            <View style={styles.chart}>
              <DayStripChart placed={placed} nowAt={nowAt} onHold={onHold} held={held} />
              <ChartLegend items={[
                { label: 'Done', color: STRIP_FILL.done },
                { label: 'Planned', color: STRIP_FILL.planned },
                { label: 'Meetings', color: STRIP_FILL.meeting },
              ]} />
            </View>
          )}
          list={<View>{blocks.map((b, i) => <WorkingRow key={i} title={b.title} detail={b.reason ? `${KIND_LABEL[b.kind]} · ${b.reason}` : KIND_LABEL[b.kind]} value={blockWhen(b, tz)} />)}</View>}
        />
      )}
      <Text style={styles.h} accessibilityRole="header">Done</Text>
      <View style={styles.list}>
        {done.length === 0 && <Text style={[styles.row, styles.muted]}>Nothing yet.</Text>}
        {done.map(x => (
          <View key={x.id} style={styles.row}>
            <Icon n="check" s={16} />
            <Text style={styles.rowTitle} numberOfLines={1}>{x.title}</Text>
            <Text style={styles.rowMeta}>{x.minutes != null ? `${formatDuration(x.minutes)} · ` : ''}{formatHM(x.at, tz)}</Text>
          </View>
        ))}
      </View>
      {stillPlanned.length > 0 && (
        <>
          <Text style={styles.h} accessibilityRole="header">Still planned</Text>
          <View style={styles.list}>
            {stillPlanned.map((b, i) => (
              <View key={i} style={styles.planRow} accessible accessibilityLabel={`${formatHM(b.start, tz)}, ${b.title}. ${b.reason ?? ''}`}>
                <Text style={styles.planTime}>{formatHM(b.start, tz)}</Text>
                <View style={{ flex: 1 }}>
                  <Text style={styles.planTitle}>{b.title}</Text>
                  <Text style={styles.planReason}>{b.reason}</Text>
                </View>
              </View>
            ))}
          </View>
        </>
      )}
      <Note>Counts only. There are no streaks or scores to keep up.</Note>
    </Screen>
  );
}

const blockWhen = (b: DayBlock, tz: string) => (b.end > b.start ? `${formatHM(b.start, tz)} to ${formatHM(b.end, tz)}` : formatHM(b.start, tz));

function Suggestions({ day: d, today }: { day: Instant; today: Instant }) {
  const { tasks, sessions, recs, now, tz } = useStore(useShallow(s => ({ tasks: s.tasks, sessions: s.sessions, recs: s.recommendations, now: s.now, tz: s.settings.timeZone })));
  const isToday = d === today;
  const st = useMemo(() => dayStats({ day: d, tz, tasks, sessions, recs }), [d, tz, tasks, sessions, recs]);
  const log = useMemo(() => suggestionsOn({ day: d, tz, tasks, recs }), [d, tz, tasks, recs]);
  const moves = useMemo(() => movedItems({ day: d, tz, tasks, recs }), [d, tz, tasks, recs]);
  const nowMin = wallMinute(now, d, tz);
  const nowAt = isToday && nowMin >= MOVE_AXIS[0] && nowMin <= MOVE_AXIS[1] ? movePlace(now, d, tz) : null;

  return (
    <Screen title="Suggestions taken">
      <Verdict label={isToday ? 'Suggestions you took today' : 'Suggestions you took that day'} value={log.length ? `${st.accepted} of ${st.decided}` : '—'} reason={suggestionsVerdict()} />
      {moves.length === 0 ? <Text style={[styles.row, styles.muted]}>No suggestions decided yet.</Text> : (
        <ChartOrList
          title="What moved in your day"
          summary={`${moves.length} suggestions decided, each with the time it had and the time it has now. Use the list to read each one.`}
          chart={(
            <View style={styles.chart}>
              <ChartLegend items={[
                { label: 'Was', color: paper.color.accentCobalt, dot: 'outlined' },
                { label: 'Now', color: paper.color.accentCobalt, dot: 'filled' },
              ]} />
              <View style={styles.axis}>
                <Text style={styles.axisText}>08:00</Text>
                {nowAt != null ? <Text style={[styles.axisText, styles.axisNow, { left: `${nowAt * 100}%` }]}>Now</Text> : null}
                <Text style={styles.axisText}>20:00</Text>
              </View>
              <View>{moves.map(m => <MovedRow key={m.id} item={m} day={d} tz={tz} />)}</View>
            </View>
          )}
          list={<View>{moves.map(m => <WorkingRow key={m.id} title={m.title} detail={m.reason} value={moveText(m, d, tz)} />)}</View>}
        />
      )}
      <Note>Only suggestions you decided appear here, each with the reason it was made.</Note>
    </Screen>
  );
}

function EstimatePage() {
  const { tasks, sessions, now, tz } = useStore(useShallow(s => ({ tasks: s.tasks, sessions: s.sessions, now: s.now, tz: s.settings.timeZone })));
  const { width } = useWindowDimensions();
  const w = width - paper.space.lg * 2;
  const est = useMemo(() => estimateOver({ now, tz, tasks, sessions, days: 14, max: 3 }), [now, tz, tasks, sessions]);
  const start = useMemo(() => timeToStart({ now, tz, sessions, days: 14 }), [now, tz, sessions]);

  const avg = est.avgOverPlan;
  return (
    <Screen title="Estimate accuracy">
      <Text style={styles.lead}>Last 2 weeks</Text>
      <Text style={styles.value} accessibilityRole="header">{avg == null ? '—' : `${avg > 0 ? '+' : ''}${avg} min`}</Text>
      {est.sessions > 0 && <Text style={styles.lead}>From {est.sessions} focus session{est.sessions === 1 ? '' : 's'}</Text>}
      <Text style={styles.sentence}>
        {avg == null ? 'No focus sessions yet, so there is nothing to compare.'
          : avg === 0 ? 'Tasks took about as long as planned.'
          : <>Tasks ran <Text style={styles.strong}>{Math.abs(avg)} minutes {avg > 0 ? 'longer' : 'shorter'}</Text>{' than planned on average.'}</>}
      </Text>
      {est.rows.length > 0 && (
        <>
          <Text style={styles.h}>Planned (grey) and actual</Text>
          <PlanActualBars rows={est.rows} width={w} />
        </>
      )}
      {est.byKind.length > 0 && (
        <View>
          <Text style={styles.h}>By kind of work</Text>
          {est.byKind.map(k => (
            <LedgerRow key={k.kind} lane={k.avgOverPlan == null ? '—' : `${k.avgOverPlan > 0 ? '+' : ''}${k.avgOverPlan}m`} laneWidth={60} title={KIND_NAME[k.kind]}
              detail={`${k.sessions} session${k.sessions === 1 ? '' : 's'}${k.avgOverPlan == null ? `, too few to say (needs ${KIND_MIN_SESSIONS})` : ''}`} />
          ))}
        </View>
      )}
      {start.sessions > 0 && (
        <View>
          <Text style={styles.h}>Starting planned work</Text>
          <Text style={styles.sentence}>
            {start.medianMin == null
              ? `${start.sessions} session${start.sessions === 1 ? '' : 's'} began at a time you set. Too few to say yet (needs ${KIND_MIN_SESSIONS}).`
              : <>You usually start <Text style={styles.strong}>{Math.abs(start.medianMin) <= 5 ? 'on time' : `${Math.abs(start.medianMin)} min ${start.medianMin > 0 ? 'late' : 'early'}`}</Text>{`, over ${start.sessions} sessions at a time you set; ${start.onTime} within five minutes.`}</>}
          </Text>
        </View>
      )}
      <Note>Estimates come from your own sessions. Only start times you set or approved count. Nothing here changes your plan.</Note>
    </Screen>
  );
}

const KIND_NAME: Record<WorkKind, string> = { deep: 'Deep work', creative: 'Creative', admin: 'Admin', comms: 'Messages and calls', physical: 'Physical', learning: 'Learning' };

const styles = StyleSheet.create({
  chart: { gap: paper.space.md },
  axis: { flexDirection: 'row', justifyContent: 'space-between' },
  axisText: { color: paper.color.textTertiary, fontSize: 13, lineHeight: 16, fontVariant: ['tabular-nums'] },
  axisNow: { position: 'absolute', color: paper.color.textPrimary, fontWeight: '700', transform: [{ translateX: -12 }] },
  planRow: { flexDirection: 'row', gap: 12, paddingVertical: paper.space.md, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: paper.color.hairline },
  planTime: { width: 44, color: paper.color.textSecondary, fontSize: 15, lineHeight: 22, fontVariant: ['tabular-nums'] },
  planTitle: { color: paper.color.textPrimary, fontSize: 15, lineHeight: 22, fontWeight: '700' },
  planReason: { color: paper.color.textSecondary, fontSize: 13, lineHeight: 18 },
  lead: { color: paper.color.textSecondary, fontSize: 20, lineHeight: 26 },
  value: { color: paper.color.textPrimary, ...paper.type.display, fontVariant: ['tabular-nums'], marginTop: -8 },
  sentence: { color: paper.color.textSecondary, fontSize: 20, lineHeight: 26 },
  strong: { color: paper.color.textPrimary, fontWeight: '700' },
  h: { color: paper.color.textPrimary, ...paper.type.titleSm, marginTop: 8 },
  list: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: paper.color.surfaceChip },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: paper.color.surfaceChip },
  rowTitle: { flex: 1, color: paper.color.textPrimary, fontSize: 15, lineHeight: 21, fontWeight: '700' },
  rowMeta: { color: paper.color.textSecondary, fontSize: 15, fontVariant: ['tabular-nums'] },
  reason: { color: paper.color.textSecondary, fontSize: 15, lineHeight: 18 },
  muted: { color: paper.color.textTertiary, fontSize: 15 },
  badge: { width: 24, height: 24, alignItems: 'center', justifyContent: 'center' },
});
