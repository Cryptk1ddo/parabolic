import { useCallback, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { Screen } from '@/components/screen';
import { LinkDaysChart, WITHOUT_COLOR, WITH_COLOR } from '@/components/insights/link-days-chart';
import { ChartLegend } from '@/components/insights/parts/chart-legend';
import { ChartOrList } from '@/components/insights/parts/chart-or-list';
import { Verdict } from '@/components/insights/parts/verdict';
import { WorkingRow } from '@/components/insights/parts/working-row';
import { useLinks } from '@/components/insights/use-links';
import { paper } from '@/design/paper-tokens';
import { LINK_FOOT, groupLabels, linkDayDate, linkDayReadout, linkDetail, linkLead, linkTitle, outcomeText } from '@/state/insights-links';

/** One link: the likely range, every day behind it in two groups, and what else differed between the groups. */
export default function LinkScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { results, tz, adapt } = useLinks();
  const result = results.find(r => r.id === id) ?? null;
  const detail = useMemo(() => (result ? linkDetail(result) : null), [result]);
  const [held, setHeld] = useState<number | null>(null);
  const onHold = useCallback((i: number | null) => setHeld(i), []);

  if (!adapt) return <Screen title="Sleep and work"><Text style={styles.off}>Health signals are off in Settings, so nothing is read or shown here.</Text></Screen>;
  if (!result || !detail) return <Screen title="Sleep and work"><Text style={styles.off}>That link is not in the list.</Text></Screen>;

  const labels = groupLabels(result.id);
  const days = result.days;
  return (
    <Screen title={linkTitle(result.id)}>
      <Verdict statement={detail.statement} reason={detail.reason} />
      {result.verdict !== 'too_few' && (
        <View style={styles.block}>
          <ChartOrList
            title="Every day behind it"
            hint="hold to read"
            lead={linkLead(result.id)}
            readout={held != null ? linkDayReadout(result, held, tz) : ''}
            summary={`${days.length} ${result.id === 'weekend_shift' ? 'weeks' : 'days'} in two groups, ${labels.withLabel} and ${labels.withoutLabel}, each with its average. Touch and hold to read one, or use the list.`}
            chart={
              <View style={styles.chart}>
                <LinkDaysChart result={result} onHold={onHold} />
                <ChartLegend items={[
                  { label: labels.withLabel, color: WITH_COLOR, dot: 'filled' },
                  { label: labels.withoutLabel, color: WITHOUT_COLOR, dot: 'filled' },
                  { label: 'Average', color: paper.color.textPrimary },
                ]} />
              </View>
            }
            list={<View>{days.map((d, i) => (
              <WorkingRow key={i} title={linkDayDate(d.day, tz)} detail={d.group === 'with' ? labels.withLabel : labels.withoutLabel} value={outcomeText(result.id, d.outcome)} />
            )).reverse()}</View>}
          />
        </View>
      )}
      {detail.others.length > 0 && (
        <View style={styles.block}>
          <Text style={styles.heading} accessibilityRole="header">Could something else explain it?</Text>
          <Text style={styles.sub}>The two groups of days, compared on what else was going on.</Text>
          {detail.others.map(o => <WorkingRow key={o.factor} title={o.title} detail={o.detail} value={o.label} {...(o.differs ? { tint: paper.color.accentYellow } : {})} />)}
          {detail.othersLine ? (
            <Text style={styles.line}>{detail.othersParts.map((p, i) => <Text key={i} style={p.strong ? styles.strong : undefined}>{p.text}</Text>)}</Text>
          ) : null}
        </View>
      )}
      <Text style={styles.foot}>{LINK_FOOT}</Text>
    </Screen>
  );
}

const styles = StyleSheet.create({
  block: { gap: paper.space.sm },
  chart: { gap: paper.space.md },
  heading: { color: paper.color.textPrimary, fontSize: 17, lineHeight: 22, fontWeight: '700' },
  sub: { color: paper.color.textSecondary, fontSize: 13, lineHeight: 18 },
  line: { color: paper.color.textSecondary, fontSize: 15, lineHeight: 22 },
  strong: { color: paper.color.textPrimary, fontWeight: '700' },
  off: { color: paper.color.textSecondary, fontSize: 20, lineHeight: 26 },
  foot: { color: paper.color.textTertiary, fontSize: 13, lineHeight: 18 },
});
