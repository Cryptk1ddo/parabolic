import { useMemo } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Circle, G, Line, Path, Text as SvgText } from 'react-native-svg';
import { HOUR, formatDuration, minuteOfDay, startOfDay } from '@parabolic/shared';
import { Card, DemoBadge, T } from '@/design/primitives';
import { color } from '@/design/tokens';
import { useEngineInput } from '@/state/engine';
import { useStore } from '@/state/store';
import { BackHeader } from '@/components/back-header';

/**
 * Insights V0: only what the app has actually recorded today, plus the capacity
 * curve. Historical charts arrive with persistence (PAR-004) and Stage B.
 */
export default function InsightsScreen() {
  const sessions = useStore(s => s.sessions);
  const tasks = useStore(s => s.tasks);
  const recs = useStore(s => s.recommendations);
  const input = useEngineInput();
  const tz = input.settings.timeZone;
  const d0 = startOfDay(input.now, tz);

  const today = sessions.filter(s => startOfDay(s.startedAt, tz) === d0);
  const focusMin = today.reduce((a, s) => a + s.activeMin, 0);
  const plannedMin = today.reduce((a, s) => a + s.plannedMin, 0);
  const done = tasks.filter(t => t.status === 'done' && t.completedAt != null && startOfDay(t.completedAt, tz) === d0);
  const highValue = done.filter(t => t.importance >= 70).length;
  const decided = recs.filter(r => r.decision === 'approved' || r.decision === 'dismissed' || r.decision === 'undone');
  const accepted = recs.filter(r => r.decision === 'approved').length;

  const curve = useMemo(() => {
    const pts: [number, number][] = [];
    for (let h = 6; h <= 23; h += 0.25) pts.push([h, input.capacity.at(d0 + h * HOUR).value]);
    return pts;
  }, [input, d0]);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: color.bg }} edges={['top']}>
      <BackHeader />
      <ScrollView contentContainerStyle={styles.body}>
        <View style={styles.head}>
          <View><T v="display">Insights</T><T v="callout" c={color.textSecondary}>Today, from what you logged. For learning, not scoring.</T></View>
          <DemoBadge />
        </View>
        <View style={styles.hero}>
          <Hero value={String(done.length)} label={done.length === 1 ? 'task completed' : 'tasks completed'} sub={`${highValue} high-value`} />
          <Hero value={formatDuration(focusMin)} label="focused" sub={`${formatDuration(plannedMin)} planned`} divider />
          <Hero value={decided.length ? `${Math.round((accepted / decided.length) * 100)}%` : '—'} label="suggestions accepted" sub={`${decided.length} decided`} divider />
        </View>
        <Card>
          <T v="heading">Estimated capacity across the day</T>
          <CapacityChart pts={curve} nowH={minuteOfDay(input.now, tz) / 60} />
          <T v="caption" c={color.textSecondary}>A probabilistic estimate from demo signals, time of day and remaining meetings. It shapes suggestions; it does not measure what you can do.</T>
        </Card>
        <Card>
          <T v="heading">Sessions today</T>
          {today.length === 0 && <T v="callout" c={color.textSecondary}>No sessions yet. Start one from the feed.</T>}
          {today.map(s => {
            const t = tasks.find(x => x.id === s.taskId);
            const diff = s.activeMin - s.plannedMin;
            return (
              <View key={s.id} style={styles.session}>
                <View style={{ flex: 1 }}>
                  <T v="callout" style={{ fontWeight: '500' }} numberOfLines={1}>{t?.title ?? 'Task'}</T>
                  <T v="caption" c={color.textSecondary}>{s.activeMin} of {s.plannedMin} min · focus {s.focusRating ?? '–'}/5 · {s.outcome === 'done' ? 'done' : s.outcome === 'partial' ? 'partly done' : 'not finished'}</T>
                </View>
                <T v="mono" c={diff > 0 ? color.ember : color.sage}>{diff >= 0 ? '+' : ''}{diff}m</T>
              </View>
            );
          })}
        </Card>
        <T v="caption" c={color.textTertiary} style={{ paddingHorizontal: 4 }}>
          Weekly trends, estimate accuracy by kind of work and time-to-start appear once sessions are stored on the device (Sprint 1).
        </T>
      </ScrollView>
    </SafeAreaView>
  );
}

function Hero({ value, label, sub, divider }: { value: string; label: string; sub: string; divider?: boolean }) {
  return (
    <View style={[styles.heroCell, divider && { borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: color.hairlineStrong }]}>
      <T v="mono" style={{ fontSize: 22 }}>{value}</T>
      <T v="caption" c={color.textSecondary}>{label}</T>
      <T v="caption" c={color.textTertiary} style={{ fontSize: 11 }}>{sub}</T>
    </View>
  );
}

function CapacityChart({ pts, nowH }: { pts: [number, number][]; nowH: number }) {
  const W = 320, H = 120, x0 = 24, y0 = 6;
  const sx = (h: number) => x0 + ((h - 6) / 17) * (W - x0 - 4);
  const sy = (v: number) => y0 + (1 - v / 100) * (H - y0 - 18);
  const d = pts.map(([h, v], i) => `${i ? 'L' : 'M'}${sx(h).toFixed(1)} ${sy(v).toFixed(1)}`).join(' ');
  const nowV = pts.reduce((best, p) => (Math.abs(p[0] - nowH) < Math.abs(best[0] - nowH) ? p : best), pts[0]!)[1];
  return (
    <Svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} accessibilityLabel="Estimated capacity by hour">
      {[25, 50, 75].map(v => (
        <G key={v}>
          <Line x1={x0} x2={W} y1={sy(v)} y2={sy(v)} stroke={color.hairline} />
          <SvgText x={0} y={sy(v) + 3} fill={color.textTertiary} fontSize={9}>{v}</SvgText>
        </G>
      ))}
      {[6, 9, 12, 15, 18, 21].map(h => <SvgText key={h} x={sx(h)} y={H - 2} fill={color.textTertiary} fontSize={9} textAnchor="middle">{h}</SvgText>)}
      <Path d={`${d} L ${sx(23)} ${sy(0)} L ${sx(6)} ${sy(0)} Z`} fill={color.sageDim} />
      <Path d={d} stroke={color.sage} strokeWidth={1.8} fill="none" />
      {nowH >= 6 && nowH <= 23 && (
        <>
          <Line x1={sx(nowH)} x2={sx(nowH)} y1={y0} y2={sy(0)} stroke={color.ember} strokeDasharray="3 3" />
          <Circle cx={sx(nowH)} cy={sy(nowV)} r={4.5} fill={color.text} stroke={color.bg} strokeWidth={2} />
        </>
      )}
    </Svg>
  );
}

const styles = StyleSheet.create({
  body: { padding: 16, gap: 12, paddingBottom: 40 },
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', paddingHorizontal: 4, paddingTop: 4, paddingBottom: 6, gap: 12 },
  hero: { flexDirection: 'row', borderRadius: 20, borderWidth: 1, borderColor: color.hairline, backgroundColor: color.surface, overflow: 'hidden' },
  heroCell: { flex: 1, padding: 14, gap: 3 },
  session: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.hairline },
});

