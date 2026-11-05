import { useMemo } from 'react';
import { StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useShallow } from 'zustand/react/shallow';
import { MIN_BASELINE_DAYS, computeBaseline, dailySeries } from '@parabolic/scheduler';
import { MONTH_NAMES, WEEKDAY_SHORT, addDays, formatDuration, formatHM, startOfDay, toWall, type HealthMetric } from '@parabolic/shared';
import { HealthChart } from './health-chart';
import { SleepDetail } from './sleep-detail';
import { Note } from '@/design/primitives';
import { Screen } from '@/components/screen';
import { paper } from '@/design/paper-tokens';
import { detailSentence, seriesFacts, sourceName } from '@/state/insights';
import { useStore } from '@/state/store';

const NIGHTS = 14;

interface Config {
  title: string;
  lead: string;
  metric: HealthMetric;
  kind: 'bars' | 'line';
  color: string;
  fmt(v: number): string;
  /** Lower readings are the ones that matter to capacity (sleep, HRV); for resting heart rate it is higher. */
  lowerIsWorse: boolean;
}

const CONFIG: Record<string, Config> = {
  sleep: { title: 'Sleep', lead: 'Last night', metric: 'sleep_duration', kind: 'bars', color: paper.color.accentCobalt, fmt: v => formatDuration(Math.round(v)), lowerIsWorse: true },
  hrv: { title: 'Heart rate variability', lead: 'Last night', metric: 'hrv_rmssd', kind: 'line', color: paper.color.accentCobalt, fmt: v => `${Math.round(v)} ms`, lowerIsWorse: true },
  rhr: { title: 'Resting heart rate', lead: 'Today', metric: 'resting_hr', kind: 'line', color: paper.color.accentCobalt, fmt: v => `${Math.round(v)} bpm`, lowerIsWorse: false },
};

/** One health reading in detail: the big value, where it sits against your own range, and the last 14 days. */
export function HealthDetail({ metric }: { metric: string }) {
  // Sleep has its own page; HRV and resting heart rate stay on this one until they get theirs.
  if (metric === 'sleep') return <SleepDetail />;
  return <HealthDetailLegacy metric={metric} />;
}

function HealthDetailLegacy({ metric }: { metric: string }) {
  const cfg = CONFIG[metric];
  const { samples, now, tz, adapt } = useStore(useShallow(s => ({ samples: s.samples, now: s.now, tz: s.settings.timeZone, adapt: s.settings.adaptToHealth })));
  const { width } = useWindowDimensions();
  const series = useMemo(() => (cfg ? dailySeries(samples, cfg.metric, tz, now, NIGHTS) : []), [cfg, samples, tz, now]);
  const facts = useMemo(() => seriesFacts(series, MIN_BASELINE_DAYS), [series]);
  const base = useMemo(() => computeBaseline(samples, now, tz), [samples, now, tz]);
  const today0 = startOfDay(now, tz);
  const dayLabel = (i: number) => {
    const w = toWall(addDays(today0, i - (NIGHTS - 1), tz), tz);
    return `${WEEKDAY_SHORT[w.weekday]} ${w.day} ${MONTH_NAMES[w.month - 1]!.slice(0, 3)}`;
  };
  const latestSample = useMemo(() => (cfg ? samples.filter(s => s.metric === cfg.metric && s.end <= now).sort((a, b) => b.end - a.end)[0] : undefined), [cfg, samples, now]);

  if (!cfg) return <Screen title="Insight"><Note>This reading is not available.</Note></Screen>;
  if (!adapt) return <Screen title={cfg.title}><Text style={styles.sentence}>Health signals are off in Settings, so nothing is read or shown here.</Text></Screen>;

  const nights = base.days[cfg.metric] ?? 0;
  const sentence = detailSentence({ facts, fmt: cfg.fmt, nights, needed: MIN_BASELINE_DAYS, lowerIsWorse: cfg.lowerIsWorse });
  const rows = detailRows(metric, cfg, facts, latestSample, tz, dayLabel);

  return (
    <Screen title={cfg.title}>
      <Text style={styles.lead}>{cfg.lead}</Text>
      <Text style={styles.value} accessibilityRole="header">{facts.latest != null ? cfg.fmt(facts.latest) : '–'}</Text>
      <Text style={styles.sentence}>{sentence.map((p, i) => <Text key={i} style={p.strong && styles.strong}>{p.text}</Text>)}</Text>
      {facts.latest != null && (
        <View style={{ marginTop: 8 }}>
          <Text style={styles.h}>Last {NIGHTS} {cfg.kind === 'bars' ? 'nights' : metric === 'rhr' ? 'days' : 'nights'}</Text>
          <HealthChart kind={cfg.kind} series={series} range={facts.range} color={cfg.color} width={width - paper.space.lg * 2} format={cfg.fmt} dayLabel={dayLabel}
            rangeLabel={facts.range ? `Usual range ${cfg.fmt(facts.range.lo)} to ${cfg.fmt(facts.range.hi)}` : ''} />
        </View>
      )}
      <View style={styles.list}>
        {rows.map(r => (
          <View key={r[0]} style={styles.row}>
            <Text style={styles.rowLabel}>{r[0]}</Text>
            <Text style={[styles.rowValue, r[2] && { color: r[2] }]}>{r[1]}</Text>
          </View>
        ))}
      </View>
      <Note>This stays on your phone. It is never sent to a server or an assistant.</Note>
    </Screen>
  );
}

type Row = [label: string, value: string, tint?: string];

function detailRows(metric: string, cfg: Config, facts: ReturnType<typeof seriesFacts>, sample: { start: number; end: number; source: string } | undefined, tz: string, dayLabel: (i: number) => string): Row[] {
  const rows: Row[] = [];
  if (metric === 'sleep') {
    if (sample) rows.push(['Went to bed', formatHM(sample.start, tz)], ['Woke up', formatHM(sample.end, tz)]);
    if (facts.lowest) rows.push(['Shortest of 14 nights', `${cfg.fmt(facts.lowest.value)}, ${dayLabel(facts.lowest.index).split(' ')[0]}`]);
  } else if (metric === 'hrv') {
    if (facts.lowest) rows.push(['Lowest in 14 nights', `${cfg.fmt(facts.lowest.value)}, ${dayLabel(facts.lowest.index).split(' ')[0]}`]);
    if (sample) rows.push(['Source', sourceName(sample.source)]);
  } else {
    if (facts.change != null) rows.push(['Change over 14 days', Math.abs(facts.change) < 1 ? 'Steady' : `${facts.change > 0 ? 'Up' : 'Down'} ${Math.round(Math.abs(facts.change))} bpm`]);
    if (facts.range) rows.push(['Days above range', String(facts.daysAbove), facts.daysAbove > 0 ? paper.color.accentYellow : undefined]);
  }
  return rows;
}

const styles = StyleSheet.create({
  lead: { color: paper.color.textSecondary, fontSize: 20, lineHeight: 26 },
  value: { color: paper.color.textPrimary, ...paper.type.display, fontVariant: ['tabular-nums'], marginTop: -8 },
  sentence: { color: paper.color.textSecondary, fontSize: 20, lineHeight: 26 },
  strong: { color: paper.color.textPrimary, fontWeight: '700' },
  h: { color: paper.color.textPrimary, ...paper.type.titleSm, marginBottom: 12 },
  list: { marginTop: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: paper.color.surfaceChip },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 52, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: paper.color.surfaceChip },
  rowLabel: { color: paper.color.textPrimary, fontSize: 15 },
  rowValue: { color: paper.color.textPrimary, fontSize: 15, fontWeight: '700', fontVariant: ['tabular-nums'] },
});
