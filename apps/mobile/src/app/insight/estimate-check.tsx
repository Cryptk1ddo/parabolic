import { useCallback, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { startOfDay } from '@parabolic/shared';
import { Screen } from '@/components/screen';
import { EstimateScatter, MATCHED_COLOR, MISSED_COLOR, RANGE_COLOR } from '@/components/insights/estimate-scatter';
import { ChartLegend } from '@/components/insights/parts/chart-legend';
import { ChartOrList } from '@/components/insights/parts/chart-or-list';
import { Verdict } from '@/components/insights/parts/verdict';
import { WorkingRow } from '@/components/insights/parts/working-row';
import { paper } from '@/design/paper-tokens';
import { useEngineInput } from '@/state/engine';
import {
  ESTIMATE_MIN_DAYS, READY_FOOT, collectingFoot, estimateCheck, estimateDayDate, estimateReadout, estimateReason, estimateStatement, missRow,
} from '@/state/estimate-check';
import { useStore } from '@/state/store';

/** How often the morning estimate was right: each day's estimate against how much of its plan got done. */
export default function EstimateCheckScreen() {
  const input = useEngineInput();
  const estimateDays = useStore(s => s.estimateDays);
  const tasks = useStore(s => s.tasks);
  const samples = useStore(s => s.samples);
  const tz = input.settings.timeZone;
  const r = useMemo(() => estimateCheck({ days: estimateDays, tasks, samples, now: input.now, tz }), [estimateDays, tasks, samples, input.now, tz]);
  const todays = estimateDays.find(e => e.day === startOfDay(input.now, tz));
  const [held, setHeld] = useState<number | null>(null);
  const onHold = useCallback((i: number | null) => setHeld(i), []);
  const collecting = r.state === 'collecting';
  const heldDay = held != null ? r.days[held] : undefined;

  return (
    <Screen title="Estimate check">
      <Verdict statement={estimateStatement(r)} reason={estimateReason(r)} />
      {collecting && (
        <View style={styles.progress} accessible accessibilityLabel={`${r.daysSoFar} of ${ESTIMATE_MIN_DAYS} days so far`}>
          {Array.from({ length: ESTIMATE_MIN_DAYS }, (_, i) => <View key={i} style={[styles.pip, i < r.daysSoFar ? styles.pipOn : styles.pipOff]} />)}
        </View>
      )}
      <View style={styles.block}>
        <ChartOrList
          title={collecting ? 'Days so far' : 'Estimate against the day'}
          hint="hold to read"
          readout={heldDay ? estimateReadout(heldDay, tz) : ''}
          lead={collecting ? undefined : `Last ${r.total} recorded days`}
          summary={collecting
            ? `${r.daysSoFar} days so far, each a dot of morning estimate against the share of the plan done. No expected range yet. Use the list for every day.`
            : `${r.total} days. Each dot is a morning estimate against the share of the plan done. ${r.matched} fell inside the expected range. Use the list for every day.`}
          chart={
            <View style={styles.chart}>
              <EstimateScatter days={r.days} line={r.line} band={r.band} misses={r.misses} tz={tz} onHold={onHold} {...(collecting ? { placeholder: 'Your expected range appears here' } : {})} />
              <ChartLegend items={collecting
                ? [{ label: 'Day so far', color: MATCHED_COLOR, dot: 'filled' }, { label: 'Up is more of the plan done', color: paper.color.textTertiary }]
                : [{ label: 'Matched', color: MATCHED_COLOR, dot: 'filled' }, { label: 'Missed', color: MISSED_COLOR, dot: 'filled' }, { label: 'Expected range', color: RANGE_COLOR }, { label: 'Up is more of the plan done', color: paper.color.textTertiary }]} />
            </View>
          }
          list={<View>{[...r.days].reverse().map(d => (
            <WorkingRow key={d.day} title={estimateDayDate(d.day, tz)} detail={`Estimate ${Math.round(d.estimate)}${d.matched == null ? '' : d.matched ? ', as expected' : (d.residual ?? 0) > 0 ? ', did more than expected' : ', did less than expected'}`} value={`${d.done} of ${d.planned}`} />
          ))}</View>}
        />
        {collecting && todays ? <WorkingRow title="This morning's estimate" detail="Compared tonight" value={String(Math.round(todays.estimateAt10))} /> : null}
      </View>
      {!collecting && r.misses.length > 0 && (
        <View style={styles.block}>
          <Text style={styles.heading} accessibilityRole="header">Where it missed</Text>
          {r.misses.map(d => { const m = missRow(d, tz); return <View key={d.day} style={styles.miss}><WorkingRow title={m.title} detail={m.detail} value={m.value} tint={MISSED_COLOR} /></View>; })}
        </View>
      )}
      <Text style={styles.foot}>{collecting ? collectingFoot() : READY_FOOT}</Text>
    </Screen>
  );
}

const styles = StyleSheet.create({
  block: { gap: paper.space.sm },
  chart: { gap: paper.space.md },
  heading: { color: paper.color.textPrimary, fontSize: 17, lineHeight: 22, fontWeight: '700' },
  foot: { color: paper.color.textTertiary, fontSize: 13, lineHeight: 18 },
  miss: { minHeight: 60, justifyContent: 'center' },
  progress: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  pip: { width: 10, height: 10, borderRadius: 5 },
  pipOn: { backgroundColor: paper.color.accentCobalt },
  pipOff: { backgroundColor: paper.color.surfaceChip },
});
