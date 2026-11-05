import { useCallback, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { capacityParts } from '@parabolic/scheduler';
import { Note } from '@/design/primitives';
import { Screen } from '@/components/screen';
import { SleepDetail } from '@/components/insights/sleep-detail';
import { UsualDifferenceChart } from '@/components/insights/usual-difference-chart';
import { ChartLegend } from '@/components/insights/parts/chart-legend';
import { ChartOrList } from '@/components/insights/parts/chart-or-list';
import { Verdict } from '@/components/insights/parts/verdict';
import { WorkingRow } from '@/components/insights/parts/working-row';
import { paper } from '@/design/paper-tokens';
import { useEngineInput } from '@/state/engine';
import { sourceName } from '@/state/insights';
import { MINUS, nightLabel, signedPoints } from '@/state/insights-sleep';
import { MIN_NIGHTS, SIGNAL_DAYS, UNIT, signalPage, type SignalPage } from '@/state/insights-signal';
import { useStore } from '@/state/store';

const PAGES = {
  hrv: { title: 'HRV', label: 'HRV, last night', metric: 'hrv_rmssd', kind: 'line', chartTitle: 'Last 14 nights' },
  rhr: { title: 'Resting heart rate', label: 'Resting heart rate, today', metric: 'resting_hr', kind: 'bars', chartTitle: 'Against your usual' },
} as const;

/** One health reading in detail. Sleep, HRV and resting heart rate each have their own page. */
export function HealthDetail({ metric }: { metric: string }) {
  if (metric === 'sleep') return <SleepDetail />;
  if (metric === 'hrv' || metric === 'rhr') return <SignalDetail which={metric} />;
  return <Screen title="Insight"><Note>This reading is not available.</Note></Screen>;
}

const signed = (d: number) => `${d < 0 ? MINUS : d > 0 ? '+' : ''}${Math.abs(Math.round(d))}`;

function SignalDetail({ which }: { which: keyof typeof PAGES }) {
  const cfg = PAGES[which];
  const input = useEngineInput();
  const samples = useStore(s => s.samples);
  const reports = useStore(s => s.reports);
  const adapt = useStore(s => s.settings.adaptToHealth);
  const { now } = input;
  const tz = input.settings.timeZone;
  const unit = UNIT[cfg.metric];

  const breakdown = useMemo(
    () => capacityParts({ samples, reports, events: input.events, settings: input.settings, asOf: now }, now),
    [samples, reports, input.events, input.settings, now],
  );
  const page = useMemo(() => signalPage({ metric: cfg.metric, samples, now, tz, breakdown }), [cfg.metric, samples, now, tz, breakdown]);
  const [held, setHeld] = useState<number | null>(null);
  const onHold = useCallback((i: number | null) => setHeld(i), []);
  const source = useMemo(() => {
    const s = samples.filter(x => x.metric === cfg.metric && x.end <= now).sort((a, b) => b.end - a.end)[0];
    return s ? sourceName(s.source) : null;
  }, [samples, now, cfg.metric]);

  if (!adapt) return <Screen title={cfg.title}><Text style={styles.off}>Health signals are off in Settings, so nothing is read or shown here.</Text></Screen>;

  const latest = page.series[SIGNAL_DAYS - 1];
  const dayLabel = (i: number) => nightLabel(i - (SIGNAL_DAYS - 1), now, tz);
  const fromUsual = (d: number | undefined) => (d == null ? undefined : d === 0 ? 'At your usual' : `${signed(d)} from your usual`);
  const readout = (i: number) => {
    const v = page.series[i];
    if (v == null) return 'No reading. Counted as neutral.';
    const diff = cfg.kind === 'bars' ? fromUsual(page.diffs[i]) : undefined;
    return `${Math.round(v)} ${unit}${diff ? ` · ${diff.toLowerCase()}` : ''}`;
  };
  const learning = page.state === 'learning';
  const more = MIN_NIGHTS - page.nightsSoFar;

  return (
    <Screen title={cfg.title}>
      <Verdict label={cfg.label} {...(latest != null ? { value: String(Math.round(latest)), unit } : { statement: 'No reading' })} reason={page.verdict} />
      {page.state !== 'none' && (
        <View style={styles.block}>
          <ChartOrList
            title={held != null ? dayLabel(held) : cfg.chartTitle}
            hint="Last 14 days · hold to read"
            readout={held == null ? '' : readout(held)}
            summary={chartSummary(page, unit, learning)}
            chart={
              <View style={styles.chart}>
                {learning
                  ? <Text style={styles.sub}>{`Your range appears after ${more} more ${more === 1 ? 'night' : 'nights'}. The readings so far are in the list.`}</Text>
                  : (
                    <>
                      <UsualDifferenceChart kind={cfg.kind === 'line' ? 'line' : 'bars'} page={page} now={now} tz={tz} onHold={onHold} held={held} />
                      <ChartLegend items={legend(cfg.kind)} />
                    </>
                  )}
              </View>
            }
            list={<View>{page.series.map((v, i) => (
              <WorkingRow key={i} title={dayLabel(i)} detail={v == null ? 'Counted as neutral' : cfg.kind === 'bars' ? fromUsual(page.diffs[i]) : undefined}
                value={v == null ? 'No reading' : `${Math.round(v)} ${unit}`} />
            )).reverse()}</View>}
          />
        </View>
      )}
      <View style={styles.block}>
        <Text style={styles.heading} accessibilityRole="header">How this was read</Text>
        {latest != null
          ? <WorkingRow title={cfg.kind === 'bars' ? 'Today’s reading' : 'Last night’s reading'} {...(source ? { detail: source } : {})} value={`${Math.round(latest)} ${unit}`} />
          : <WorkingRow title={cfg.kind === 'bars' ? 'Today’s reading' : 'Last night’s reading'} detail="Counted as neutral until it arrives" value="No reading" />}
        {page.range
          ? <WorkingRow title="Your usual range" detail="Where your recent readings usually fall" value={`${Math.round(page.range.lo)} to ${Math.round(page.range.hi)} ${unit}`} />
          : <WorkingRow title="Your usual range" detail={`Needs ${MIN_NIGHTS} earlier nights to learn it`} value={`${page.nightsSoFar} of ${MIN_NIGHTS} nights`} />}
        {page.state === 'ok' && cfg.kind === 'bars' && page.daysOver > 0 ? <WorkingRow title="Days above your usual" detail="In the last 14 days" value={String(page.daysOver)} /> : null}
        <WorkingRow title="Counted today" {...(page.state === 'ok' ? {} : { detail: 'Counted as neutral until it has a range' })} value={signedPoints(page.points)} />
      </View>
      <Text style={styles.foot}>{`Only ever compared with you, never with other people. ${source ? `From ${source}. ` : ''}This stays on your phone.`}</Text>
    </Screen>
  );
}

function legend(kind: 'line' | 'bars') {
  return kind === 'line'
    ? [
      { label: 'Your usual range', color: `${paper.color.accentCobalt}29` },
      { label: 'Last night', color: paper.color.textPrimary },
      { label: 'No reading', color: paper.color.textTertiary, dashed: true },
    ]
    : [
      { label: 'Above your usual', color: paper.color.accentYellow },
      { label: 'Below your usual', color: paper.color.accentCobalt },
      { label: 'At your usual', color: paper.color.textSecondary },
      { label: 'No reading', color: paper.color.textTertiary, dashed: true },
    ];
}

function chartSummary(p: SignalPage, unit: string, learning: boolean): string {
  const read = p.series.filter(v => v != null).length;
  return learning
    ? `${read} readings so far, ${p.nightsSoFar} of ${MIN_NIGHTS} earlier nights needed. Use the list to read each day.`
    : `The last ${SIGNAL_DAYS} days, ${read} with a reading, against your usual ${p.range ? `${Math.round(p.range.lo)} to ${Math.round(p.range.hi)} ${unit}` : 'range'}. Touch and hold to read a day, or use the list.`;
}

const styles = StyleSheet.create({
  block: { gap: paper.space.sm },
  chart: { gap: paper.space.md },
  heading: { color: paper.color.textPrimary, fontSize: 17, lineHeight: 22, fontWeight: '700' },
  sub: { color: paper.color.textSecondary, fontSize: 15, lineHeight: 22 },
  off: { color: paper.color.textSecondary, fontSize: 20, lineHeight: 26 },
  foot: { color: paper.color.textTertiary, fontSize: 13, lineHeight: 18 },
});
