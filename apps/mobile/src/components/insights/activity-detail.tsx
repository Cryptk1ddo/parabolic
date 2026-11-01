import { useMemo } from 'react';
import { StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useShallow } from 'zustand/react/shallow';
import { WEEKDAY_LETTERS_MON, formatDuration, formatHM, startOfDay, type Instant, type WorkKind } from '@parabolic/shared';
import { Icon, LedgerRow, Note } from '@/design/primitives';
import { paper } from '@/design/paper-tokens';
import { Screen } from '@/components/screen';
import { PlanActualBars, Segments, WeekBars } from './activity-charts';
import { useEveningSummary } from '@/state/evening';
import { KIND_MIN_SESSIONS, dayStats, doneOn, estimateOver, suggestionsOn, timeToStart } from '@/state/insights';
import { useStore } from '@/state/store';
import { viewDays } from '@/state/timeline';

type Metric = 'tasks' | 'suggestions' | 'estimate';

/** Detail pages for the three activity rows: what was done, what was suggested, and how estimates held up. Counts and reasons only. */
export function ActivityDetail({ metric, day }: { metric: Metric; day?: Instant }) {
  const { tasks, sessions, recs, now, tz } = useStore(useShallow(s => ({ tasks: s.tasks, sessions: s.sessions, recs: s.recommendations, now: s.now, tz: s.settings.timeZone })));
  const { width } = useWindowDimensions();
  const today = startOfDay(now, tz);
  const d = day != null && Number.isFinite(day) ? startOfDay(day, tz) : today;
  const isToday = d === today;
  const w = width - paper.space.lg * 2;
  const evening = useEveningSummary();

  const week = useMemo(() => viewDays('week', d, tz), [d, tz]);
  const counts = useMemo(() => week.map(x => dayStats({ day: x, tz, tasks, sessions, recs }).completed), [week, tz, tasks, sessions, recs]);
  const st = useMemo(() => dayStats({ day: d, tz, tasks, sessions, recs }), [d, tz, tasks, sessions, recs]);
  const done = useMemo(() => doneOn({ day: d, tz, tasks, sessions }), [d, tz, tasks, sessions]);
  const log = useMemo(() => suggestionsOn({ day: d, tz, tasks, recs }), [d, tz, tasks, recs]);
  const est = useMemo(() => estimateOver({ now, tz, tasks, sessions, days: 14, max: 3 }), [now, tz, tasks, sessions]);
  const start = useMemo(() => timeToStart({ now, tz, sessions, days: 14 }), [now, tz, sessions]);

  if (metric === 'tasks') {
    const planned = isToday ? Math.max(evening.total, st.completed) : st.completed;
    const open = planned - st.completed;
    return (
      <Screen title="Tasks done">
        <Text style={styles.lead}>{isToday ? 'Today' : 'That day'}</Text>
        <Text style={styles.value} accessibilityRole="header">{isToday ? `${st.completed} of ${planned}` : String(st.completed)}</Text>
        <Text style={styles.sentence}>
          {st.completed === 0 ? 'Nothing finished yet.' : <><Text style={styles.strong}>{st.highValue}</Text>{` of ${st.completed === 1 ? 'it was' : 'them were'} high-value.`}</>}
          {isToday && open > 0 ? ` ${open} still planned for later today.` : ''}
        </Text>
        <Text style={styles.h}>This week</Text>
        <WeekBars counts={counts} letters={[...WEEKDAY_LETTERS_MON]} todayIndex={week.indexOf(d) >= 0 ? week.indexOf(d) : null} planned={planned} width={w} />
        <Text style={[styles.h, { marginTop: 8 }]}>{isToday ? 'Done today' : 'Done that day'}</Text>
        <View style={styles.list}>
          {done.length === 0 && <Text style={[styles.row, styles.muted]}>Nothing yet.</Text>}
          {done.map(x => (
            <View key={x.id} style={styles.row}>
              <Icon n="check" s={16} c={paper.color.path} w={2.4} />
              <Text style={styles.rowTitle} numberOfLines={1}>{x.title}</Text>
              <Text style={styles.rowMeta}>{x.minutes != null ? `${formatDuration(x.minutes)} · ` : ''}{formatHM(x.at, tz)}</Text>
            </View>
          ))}
        </View>
        <Note>Counts only. There are no streaks or scores to keep up.</Note>
      </Screen>
    );
  }

  if (metric === 'suggestions') {
    return (
      <Screen title="Suggestions taken">
        <Text style={styles.lead}>{isToday ? 'Today' : 'That day'}</Text>
        <Text style={styles.value} accessibilityRole="header">{log.length ? `${st.accepted} of ${st.decided}` : '—'}</Text>
        <Text style={styles.sentence}>Every change waited for you. <Text style={styles.strong}>Saying no is fine</Text>; it never counts against you.</Text>
        {log.length > 0 && <Segments accepted={log.map(x => x.accepted)} />}
        <View style={styles.list}>
          {log.length === 0 && <Text style={[styles.row, styles.muted]}>No suggestions decided yet.</Text>}
          {log.map(x => (
            <View key={x.id} style={[styles.row, { minHeight: 64 }]}>
              <View style={[styles.badge, !x.accepted && { backgroundColor: paper.color.surfaceChip }]}>
                <Icon n={x.accepted ? 'check' : 'x'} s={16} c={x.accepted ? paper.color.path : paper.color.textSecondary} w={2.4} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.rowTitle} numberOfLines={1}>{x.title}</Text>
                <Text style={styles.reason} numberOfLines={2}>{x.reason}</Text>
              </View>
              <Text style={styles.rowMeta}>{x.accepted ? 'Accepted' : 'Declined'}</Text>
            </View>
          ))}
        </View>
      </Screen>
    );
  }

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
  lead: { color: paper.color.textSecondary, fontSize: 20, lineHeight: 26 },
  value: { color: paper.color.textPrimary, ...paper.type.display, fontVariant: ['tabular-nums'], marginTop: -8 },
  sentence: { color: paper.color.textSecondary, fontSize: 20, lineHeight: 26 },
  strong: { color: paper.color.textPrimary, fontWeight: '700' },
  h: { color: paper.color.textPrimary, ...paper.type.titleSm, marginTop: 8 },
  list: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: paper.color.surfaceChip },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: paper.color.surfaceChip },
  rowTitle: { flex: 1, color: paper.color.textPrimary, fontSize: 15, lineHeight: 21, fontWeight: '700' },
  rowMeta: { color: paper.color.textSecondary, fontSize: 15, fontVariant: ['tabular-nums'] },
  reason: { color: paper.color.textSecondary, fontSize: 15, lineHeight: 18 },
  muted: { color: paper.color.textTertiary, fontSize: 15 },
  badge: { width: 36, height: 36, borderRadius: 12, backgroundColor: paper.color.tileAdded, alignItems: 'center', justifyContent: 'center' },
});
