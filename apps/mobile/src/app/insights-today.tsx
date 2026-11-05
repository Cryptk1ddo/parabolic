import { useCallback, useMemo, useState } from 'react';
import { StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import Svg, { Circle, Line, Path, Rect, Text as SvgText } from 'react-native-svg';
import { router } from 'expo-router';
import { formatDuration, formatHM, startOfDay, type Instant } from '@parabolic/shared';
import { capacityParts } from '@parabolic/scheduler';
import { Button, Card, Note, Tag } from '@/design/primitives';
import { Screen } from '@/components/screen';
import { Bridge } from '@/components/insights/bridge';
import { ChartLegend } from '@/components/insights/parts/chart-legend';
import { ChartOrList } from '@/components/insights/parts/chart-or-list';
import { useChartHold } from '@/components/insights/parts/use-chart-hold';
import { Verdict } from '@/components/insights/parts/verdict';
import { WorkingRow } from '@/components/insights/parts/working-row';
import { paper } from '@/design/paper-tokens';
import { useEngineInput } from '@/state/engine';
import { estimateCheck, estimateRowValue, samplesForCheck } from '@/state/estimate-check';
import { bestStretch, bridgeRows, confidenceRow, curveSummary, daySamples, toggleOpen, todayVerdict, visibleLabels, wallHour, type BestStretch, type BridgeKey, type CurvePt } from '@/state/insights-today';
import { useStore } from '@/state/store';

/** Today in detail: what capacity is now, how it was built step by step, and how it runs for the rest of the day. */
export default function InsightsToday() {
  const sessions = useStore(s => s.sessions);
  const tasks = useStore(s => s.tasks);
  const demo = useStore(s => s.demo);
  const samples = useStore(s => s.samples);
  const reports = useStore(s => s.reports);
  const estimateDays = useStore(s => s.estimateDays);
  const input = useEngineInput();
  const tz = input.settings.timeZone;
  const d0 = startOfDay(input.now, tz);
  const today = sessions.filter(s => startOfDay(s.startedAt, tz) === d0);

  const breakdown = useMemo(
    () => capacityParts({ samples, reports, events: input.events, settings: input.settings, asOf: input.now }, input.now),
    [samples, reports, input.events, input.settings, input.now],
  );
  const est = input.capacity.at(input.now);
  const pts = useMemo(() => daySamples(input.now, tz, t => input.capacity.at(t).value), [input, tz]);
  const stretch = useMemo(() => bestStretch(pts, input.now), [pts, input.now]);

  const signalsOff = !input.settings.adaptToHealth;
  const noReading = breakdown.usedSignals === 0 && !breakdown.hasCheckIn;
  // With nothing read, the signal rows are the story, so they start open. With signals off there are none.
  const [opened, setOpened] = useState<BridgeKey | null>(noReading && !signalsOff ? 'body' : null);
  const rows = useMemo(() => bridgeRows(breakdown, opened, signalsOff), [breakdown, opened, signalsOff]);
  const onToggle = useCallback((k: BridgeKey) => setOpened(o => toggleOpen(o, k)), []);
  const onNavigate = useCallback((route: string) => router.push(route as never), []);
  const sure = confidenceRow(breakdown, signalsOff);
  const check = useMemo(() => estimateCheck({ days: estimateDays, tasks, samples: samplesForCheck(!signalsOff, samples), now: input.now, tz }), [estimateDays, tasks, samples, signalsOff, input.now, tz]);
  const anyMissing = !signalsOff && breakdown.parts.some(p => p.missing && p.key !== 'sleep_consistency' && p.key !== 'movement');

  return (
    <Screen title="Today">
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Text style={styles.sub}>For learning, not scoring.</Text>
        {demo && <Tag label="Demo data" />}
      </View>
      <View style={styles.block}>
        <Verdict label={`Capacity now, ${formatHM(input.now, tz)}`} value={String(est.value)} unit={est.label} reason={todayVerdict(breakdown, stretch, tz, signalsOff)} />
        {noReading ? <Button label="Check in" kind="secondary" compact onPress={() => router.push('/check-in')} style={{ alignSelf: 'flex-start' }} /> : null}
      </View>
      <Bridge rows={rows} total={breakdown.value} onToggle={onToggle} onNavigate={onNavigate} />
      <RestOfToday pts={pts} now={input.now} nowH={wallHour(input.now, tz)} nowValue={est.value} stretch={stretch} tz={tz} />
      <View style={styles.block}>
        <Text style={styles.heading} accessibilityRole="header">How sure this is</Text>
        <WorkingRow title="Confidence" detail={sure.detail} value={sure.value} />
        <WorkingRow title="How often the estimate was right" value={estimateRowValue(check)} onPress={() => router.push('/insight/estimate-check' as never)} />
        {anyMissing ? <Text style={styles.foot}>Missing readings count as neutral. They never lower your capacity. This estimate is less sure until they arrive.</Text> : null}
      </View>
      {today.length > 0 && (
        <Card>
          <Text style={styles.title}>Sessions today</Text>
          {today.map(s => {
            const t = tasks.find(x => x.id === s.taskId);
            const diff = s.activeMin - s.plannedMin;
            return (
              <View key={s.id} style={styles.session}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={styles.sessionTitle} numberOfLines={1}>{t?.title ?? 'Task'}</Text>
                  <Text style={styles.body}>{formatDuration(s.activeMin)} of {s.plannedMin} min · focus {s.focusRating ?? '–'}/5 · {s.outcome === 'done' ? 'done' : s.outcome === 'partial' ? 'partly done' : 'not finished'}</Text>
                </View>
                <Text style={[styles.delta, { color: diff > 0 ? paper.color.accentYellow : paper.color.textPrimary }]}>{diff >= 0 ? '+' : ''}{diff}m</Text>
              </View>
            );
          })}
        </Card>
      )}
      <Note>An estimate for planning, not a measure of you. Health data stays on this device. It is never sent to a server.</Note>
    </Screen>
  );
}

const H = 118, PLOT = 92, X0 = 6;
const COBALT_LATER = `${paper.color.accentCobalt}8C`;

/** The curve across the rest of the day: past solid, future lighter, the best stretch marked. Hold to read a moment. */
function RestOfToday({ pts, now, nowH, nowValue, stretch, tz }: { pts: CurvePt[]; now: Instant; nowH: number; nowValue: number; stretch: BestStretch | null; tz: string }) {
  const [w, setW] = useState(0);
  const [held, setHeld] = useState<number | null>(null);
  const onLayout = (e: LayoutChangeEvent) => setW(Math.round(e.nativeEvent.layout.width));
  const sx = useCallback((h: number) => X0 + ((h - 6) / 17) * Math.max(w - 2 * X0, 1), [w]);
  const [lo, hi] = useMemo(() => {
    const vs = pts.map(p => p.value);
    return [Math.max(0, Math.min(...vs) - 5), Math.min(100, Math.max(...vs) + 5)] as const;
  }, [pts]);
  const sy = (v: number) => 6 + (1 - (v - lo) / Math.max(hi - lo, 1)) * (PLOT - 12);
  const hOf = (t: Instant) => wallHour(t, tz);
  const x = useCallback((i: number) => sx(pts[i]?.h ?? 6), [sx, pts]);
  const { gesture } = useChartHold({ count: pts.length, x, onChange: setHeld });

  const past = pts.filter(p => p.t <= now), later = pts.filter(p => p.t >= now);
  const line = (a: CurvePt[]) => a.map((p, i) => `${i ? 'L' : 'M'}${sx(p.h).toFixed(1)} ${sy(p.value).toFixed(1)}`).join(' ');
  const cur = pts.reduce((b, p) => (Math.abs(p.t - now) < Math.abs(b.t - now) ? p : b), pts[0]!);
  const heldPt = held != null ? pts[held] : undefined;
  // Not held: the dot sits at the exact moment and value now, not at the nearest 15-minute point.
  const mark = heldPt ?? (nowH >= 6 && nowH <= 23 ? { h: nowH, value: nowValue } : cur);
  const hm = (t: Instant) => formatHM(t, tz);
  const mid = stretch ? sx(hOf((stretch.start + stretch.end) / 2)) : 0;
  const title = heldPt ? `${hm(heldPt.t)} · ${heldPt.value}` : 'The rest of today';
  const summary = curveSummary({ nowValue, stretch, tz });
  // In order of priority: where it is now, then the best stretch, then the fixed hours. A label that would sit on one kept is dropped.
  const labels = visibleLabels([
    ...(nowH >= 6 && nowH <= 23 ? [{ key: 'now', x: sx(nowH), width: 28, text: 'Now', bold: true }] : []),
    ...(stretch ? [{ key: 'stretch', x: mid, width: 44, text: `${hm(stretch.start).slice(0, 2)}–${hm(stretch.end).slice(0, 2)}`, bold: false }] : []),
    { key: '09:00', x: sx(9), width: 44, text: '09:00', bold: false },
    { key: '21:00', x: sx(21), width: 44, text: '21:00', bold: false },
  ]);
  const hourly = pts.filter(p => Number.isInteger(p.h));

  const chart = (
    <View onLayout={onLayout}>
      <GestureDetector gesture={gesture}>
        <View>
          {w > 0 && (
            <Svg width={w} height={H}>
              {stretch ? <Rect x={sx(hOf(stretch.start))} y={0} width={Math.max(sx(hOf(stretch.end)) - sx(hOf(stretch.start)), 4)} height={PLOT} rx={4} fill={paper.color.intelFill} /> : null}
              <Line x1={0} x2={w} y1={PLOT} y2={PLOT} stroke={paper.color.surfaceChip} />
              <Path d={line(past)} fill="none" stroke={paper.color.accentCobalt} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
              <Path d={line(later)} fill="none" stroke={COBALT_LATER} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
              <Line x1={sx(mark.h)} x2={sx(mark.h)} y1={0} y2={PLOT} stroke={paper.color.textSecondary} strokeOpacity={0.45} />
              <Circle cx={sx(mark.h)} cy={sy(mark.value)} r={6} fill={paper.color.bg} />
              <Circle cx={sx(mark.h)} cy={sy(mark.value)} r={4} fill={paper.color.textPrimary} />
              {stretch && !heldPt ? <SvgText x={mid} y={14} textAnchor="middle" fontSize={13} fontWeight="700" fill={paper.color.textPrimary}>{stretch.value}</SvgText> : null}
              {labels.map(l => (
                <SvgText key={l.key} x={l.x} y={H - 8} textAnchor="middle" fontSize={13} fontWeight={l.bold ? '700' : undefined} fill={l.bold ? paper.color.textPrimary : l.key === 'stretch' ? paper.color.textSecondary : paper.color.textTertiary}>{l.text}</SvgText>
              ))}
            </Svg>
          )}
        </View>
      </GestureDetector>
      <ChartLegend items={[{ label: 'So far', color: paper.color.accentCobalt }, { label: 'Still to come', color: COBALT_LATER }, ...(stretch ? [{ label: 'Best stretch', color: paper.color.intelFill }] : [])]} />
    </View>
  );
  const list = (
    <View>
      {stretch ? <WorkingRow title="Best stretch left" value={`${hm(stretch.start)} to ${hm(stretch.end)}`} detail={`Around ${stretch.value}`} /> : null}
      {hourly.map(p => <WorkingRow key={p.t} title={hm(p.t)} value={String(p.value)} />)}
    </View>
  );
  return <ChartOrList title={title} hint="hold to read" chart={chart} list={list} summary={summary} />;
}

const styles = StyleSheet.create({
  sub: { color: paper.color.textSecondary, fontSize: 15, fontWeight: '400' },
  block: { gap: paper.space.md },
  heading: { color: paper.color.textPrimary, fontSize: 17, lineHeight: 22, fontWeight: '700' },
  foot: { color: paper.color.textTertiary, fontSize: 13, lineHeight: 18 },
  title: { color: paper.color.textPrimary, fontSize: 17, fontWeight: '700', flexShrink: 1 },
  body: { color: paper.color.textSecondary, fontSize: 15, lineHeight: 20, fontWeight: '400' },
  session: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: paper.color.surfaceChip },
  sessionTitle: { color: paper.color.textPrimary, fontSize: 15, fontWeight: '700' },
  delta: { fontSize: 15, fontWeight: '700', fontVariant: ['tabular-nums'] },
});
