import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { type SharedValue } from 'react-native-reanimated';
import { useShallow } from 'zustand/react/shallow';
import { MIN_BASELINE_DAYS, computeBaseline, signalsForDay } from '@parabolic/scheduler';
import { WEEKDAY_LETTERS_MON, formatDuration, startOfDay, toWall, type Instant } from '@parabolic/shared';
import { Note, ProfileScreen } from '@/components/profile/kit';
import { InsightRings } from '@/components/insights/rings';
import { Icon } from '@/design/primitives';
import { paper } from '@/design/paper-tokens';
import { haptic } from '@/design/motion';
import { against, dayStats, insightRings, readinessReason } from '@/state/insights';
import { viewDays } from '@/state/timeline';
import { useEngineInput, useRanking } from '@/state/engine';
import { useStore } from '@/state/store';

/**
 * Insights: what you did (performance) and how your body is doing against your own baseline (recovery).
 * Only what the app recorded; missing readings say "no data" and never lower your capacity.
 */
export function InsightsPage({ pos }: { pos: SharedValue<number> }) {
  const { tasks, sessions, recs, samples, reports } = useStore(useShallow(s => ({ tasks: s.tasks, sessions: s.sessions, recs: s.recommendations, samples: s.samples, reports: s.reports })));
  const input = useEngineInput();
  const cap = useRanking().capacity;
  const capacity = cap.value;
  const tz = input.settings.timeZone;
  const today = startOfDay(input.now, tz);
  const [day, setDay] = useState<Instant>(today);
  const week = viewDays('week', day, tz);
  const st = useMemo(() => dayStats({ day, tz, tasks, sessions, recs }), [day, tz, tasks, sessions, recs]);
  const isToday = day === today;
  const sig = useMemo(() => signalsForDay(samples, reports, input.now, tz), [samples, reports, input.now, tz]);
  const base = useMemo(() => computeBaseline(samples, input.now, tz), [samples, input.now, tz]);
  const adapt = input.settings.adaptToHealth;

  const sleep = isToday && adapt ? sig.sleepMin : undefined;
  const hrv = isToday && adapt ? sig.hrvMs : undefined;
  const rhr = isToday && adapt ? sig.restingHr : undefined;
  const reading = (value: number | undefined, baseline: number | undefined, days: number | undefined, fmt: (v: number) => string, unit: string) => {
    if (value == null) return { value: '—', unit: '', bar: null, caption: adapt ? 'No data yet. It doesn’t lower your capacity.' : 'Health signals are off.' };
    const a = against(value, baseline);
    const n = days ?? 0;
    return {
      value: fmt(value), unit, bar: a?.pos ?? null,
      caption: a ? `${a.word === 'within' ? 'Within your range' : a.word === 'above' ? 'Above your usual' : 'Below your usual'} · ${n} days` : `Needs ${MIN_BASELINE_DAYS} days of your own data · have ${n}`,
    };
  };
  const rs = reading(sleep, base.sleepMin, base.days.sleep_duration, v => formatDuration(Math.round(v)), '');
  const rh = reading(hrv, base.hrvMs, base.days.hrv_rmssd, v => String(Math.round(v)), 'ms');
  const rr = reading(rhr, base.restingHr, base.days.resting_hr, v => String(Math.round(v)), 'bpm');

  const nights = base.days.sleep_duration ?? 0;
  const known = isToday && adapt && cap.recovery != null;
  const rings = insightRings({
    capacity: { value: capacity, label: cap.label, recovery: cap.recovery }, sleepMin: sleep, sleepAgainst: against(sleep, base.sleepMin)?.word ?? null,
    nights, needed: MIN_BASELINE_DAYS, focusMin: st.focusMin, plannedMin: st.plannedMin, adapt, isToday,
  });
  const reason = readinessReason({
    value: capacity, known, adapt, isToday, nights, needed: MIN_BASELINE_DAYS,
    sleep: against(sleep, base.sleepMin)?.word ?? null, hrv: against(hrv, base.hrvMs)?.word ?? null, rhr: against(rhr, base.restingHr)?.word ?? null,
  });

  return (
    <ProfileScreen title="Insights" embedded>
      <InsightRings rings={rings} readiness={capacity} pos={pos} />
      <Text style={styles.reason}>
        {reason.map((p, i) => <Text key={i} style={p.strong && styles.reasonStrong}>{p.text}</Text>)}
      </Text>
      <View style={styles.strip} accessibilityRole="tablist">
        {week.map((d, i) => {
          const on = d === day;
          return (
            <Pressable key={d} accessibilityRole="tab" accessibilityState={{ selected: on }} accessibilityLabel={`${toWall(d, tz).day}${d === today ? ', today' : ''}`}
              onPress={() => { haptic.tick(); setDay(d); }} style={[styles.dayHit, on && styles.dayOn]}>
              <Text style={[styles.dayLetter, on && { color: paper.color.textPrimary }]}>{WEEKDAY_LETTERS_MON[i]}</Text>
              <Text style={styles.dayNum}>{toWall(d, tz).day}</Text>
            </Pressable>
          );
        })}
      </View>

      <Text style={styles.h2}>Performance</Text>
      <View style={styles.grid}>
        <Tile label="Completed" value={String(st.completed)} unit={st.completed === 1 ? 'task' : 'tasks'} caption={`${st.highValue} high-value`} />
        <Tile label="Focused" value={formatDuration(st.focusMin)} bar={st.plannedMin ? st.focusMin / st.plannedMin : 0} caption={`of ${formatDuration(st.plannedMin)} planned`} />
        <Tile label="Suggestions accepted" value={st.decided ? `${Math.round((st.accepted / st.decided) * 100)}%` : '—'} bar={st.decided ? st.accepted / st.decided : 0} caption={`${st.accepted} of ${st.decided} decided`} />
        <Tile label="Estimate accuracy" value={st.avgOverPlan == null ? '—' : `${st.avgOverPlan > 0 ? '+' : ''}${st.avgOverPlan}`} unit={st.avgOverPlan == null ? '' : 'min'} caption={st.avgOverPlan == null ? 'No sessions yet' : 'avg over plan'} />
      </View>

      <Text style={styles.h2}>Recovery</Text>
      <View style={styles.grid}>
        <Tile label="Sleep" value={rs.value} range={rs.bar} caption={rs.caption} />
        <Tile label="HRV" value={rh.value} unit={rh.unit} range={rh.bar} caption={rh.caption} />
        <Tile label="Resting heart rate" value={rr.value} unit={rr.unit} range={rr.bar} caption={rr.caption} />
        <Tile label="Steps" value={isToday && adapt && sig.steps != null ? sig.steps.toLocaleString() : '—'} caption={sig.steps == null ? 'No data yet. Doesn’t lower your capacity.' : 'today'} />
      </View>

      <Pressable accessibilityRole="button" accessibilityLabel="See today in detail" onPress={() => { haptic.tap(); router.push('/insights-today'); }} style={styles.link}>
        <Text style={styles.linkText}>See today in detail</Text><Icon n="right" s={14} c={paper.color.accentCyan} w={2.4} />
      </Pressable>
      <Note>Health data stays on this device. All readings here are simulated until a wearable is connected.</Note>
    </ProfileScreen>
  );
}

function Tile({ label, value, unit, bar, range, caption }: { label: string; value: string; unit?: string; bar?: number; range?: number | null; caption: string }) {
  return (
    <View style={styles.tile} accessible accessibilityLabel={`${label}: ${value} ${unit ?? ''}. ${caption}`}>
      <Text style={styles.tileLabel}>{label}</Text>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 6 }}>
        <Text style={styles.tileValue} numberOfLines={1} adjustsFontSizeToFit>{value}</Text>
        {unit ? <Text style={styles.tileUnit}>{unit}</Text> : null}
      </View>
      {bar != null && <View style={styles.track}><View style={[styles.fill, { width: `${Math.max(0, Math.min(1, bar)) * 100}%` }]} /></View>}
      {range !== undefined && (
        <View style={styles.track}>
          {range != null && <><View style={styles.band} /><View style={[styles.marker, { left: `${range * 100}%` }]} /></>}
        </View>
      )}
      <Text style={styles.tileCaption} numberOfLines={2}>{caption}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  reason: { color: paper.color.textSecondary, fontSize: 19, lineHeight: 26 },
  reasonStrong: { color: paper.color.textPrimary, fontWeight: '700' },
  strip: { flexDirection: 'row', backgroundColor: paper.color.surfaceGlass, borderRadius: paper.radius.lg, padding: 6, borderWidth: 1, borderColor: paper.color.surfaceChip },
  dayHit: { flex: 1, minHeight: 56, alignItems: 'center', justifyContent: 'center', borderRadius: paper.radius.md, gap: 2 },
  dayOn: { backgroundColor: paper.color.surfaceSelected },
  dayLetter: { color: paper.color.textTertiary, fontSize: 12, fontWeight: '700' },
  dayNum: { color: paper.color.textPrimary, fontSize: 16, fontWeight: '700', fontVariant: ['tabular-nums'] },
  h2: { color: paper.color.textPrimary, fontSize: 32, fontWeight: '700', letterSpacing: -0.96, marginTop: 12 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  tile: { width: '48.6%', minHeight: 124, backgroundColor: paper.color.surfaceGlass, borderRadius: paper.radius.lg, borderWidth: 1, borderColor: paper.color.surfaceChip, padding: 14, gap: 6 },
  tileLabel: { color: paper.color.textPrimary, fontSize: 14, fontWeight: '400' },
  tileValue: { color: paper.color.textPrimary, fontSize: 30, fontWeight: '700', letterSpacing: -0.9, fontVariant: ['tabular-nums'], flexShrink: 1 },
  tileUnit: { color: paper.color.textSecondary, fontSize: 15, fontWeight: '400' },
  tileCaption: { color: paper.color.textTertiary, fontSize: 12.5, fontWeight: '400', lineHeight: 16 },
  track: { height: 5, borderRadius: 3, backgroundColor: paper.color.surfaceChip, justifyContent: 'center' },
  fill: { height: 5, borderRadius: 3, backgroundColor: paper.color.accentCyan },
  band: { position: 'absolute', left: '33%', width: '34%', height: 5, borderRadius: 3, backgroundColor: paper.color.intelLine },
  marker: { position: 'absolute', width: 11, height: 11, borderRadius: 6, backgroundColor: paper.color.textPrimary, marginLeft: -5, top: -3 },
  link: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44 },
  linkText: { color: paper.color.accentCyan, fontSize: 15, fontWeight: '700' },
});
