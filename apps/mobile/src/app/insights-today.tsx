import { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, G, Line, Path, Text as SvgText } from 'react-native-svg';
import { HOUR, formatDuration, minuteOfDay, startOfDay } from '@parabolic/shared';
import { Card, Note, Tag } from '@/design/primitives';
import { Screen } from '@/components/screen';
import { paper } from '@/design/paper-tokens';
import { useEngineInput } from '@/state/engine';
import { useStore } from '@/state/store';

/** Today in detail: the capacity estimate across the day and the sessions that were logged. */
export default function InsightsToday() {
  const sessions = useStore(s => s.sessions);
  const tasks = useStore(s => s.tasks);
  const demo = useStore(s => s.demo);
  const input = useEngineInput();
  const tz = input.settings.timeZone;
  const d0 = startOfDay(input.now, tz);
  const today = sessions.filter(s => startOfDay(s.startedAt, tz) === d0);
  const curve = useMemo(() => {
    const pts: [number, number][] = [];
    for (let h = 6; h <= 23; h += 0.25) pts.push([h, input.capacity.at(d0 + h * HOUR).value]);
    return pts;
  }, [input, d0]);
  const now = input.capacity.at(input.now).value;

  return (
    <Screen title="Today">
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Text style={styles.sub}>For learning, not scoring.</Text>
        {demo && <Tag label="Demo data" />}
      </View>
      <Card>
        <View style={styles.between}>
          <Text style={styles.title}>Estimated capacity across the day</Text>
          <Text style={styles.now}>{now} now</Text>
        </View>
        <CapacityChart pts={curve} nowH={minuteOfDay(input.now, tz) / 60} />
        <Text style={styles.body}>An estimate from your signals, time of day and remaining meetings. It shapes suggestions; it does not measure what you can do.</Text>
      </Card>
      <Card>
        <Text style={styles.title}>Sessions today</Text>
        {today.length === 0 && <Text style={styles.body}>No sessions yet. Start one from your next actions.</Text>}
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
      <Note>Health data stays on this device. It is never sent to a server.</Note>
    </Screen>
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
          <Line x1={x0} x2={W} y1={sy(v)} y2={sy(v)} stroke={paper.color.surfaceChip} />
          <SvgText x={0} y={sy(v) + 3} fill={paper.color.textTertiary} fontSize={9}>{v}</SvgText>
        </G>
      ))}
      {[6, 9, 12, 15, 18, 21].map(h => <SvgText key={h} x={sx(h)} y={H - 2} fill={paper.color.textTertiary} fontSize={9} textAnchor="middle">{h}</SvgText>)}
      <Path d={`${d} L ${sx(23)} ${sy(0)} L ${sx(6)} ${sy(0)} Z`} fill={paper.color.intelFill} />
      <Path d={d} stroke={paper.color.accentCobalt} strokeWidth={1.8} fill="none" />
      {nowH >= 6 && nowH <= 23 && (
        <>
          <Line x1={sx(nowH)} x2={sx(nowH)} y1={y0} y2={sy(0)} stroke={paper.color.textSecondary} strokeDasharray="3 3" />
          <Circle cx={sx(nowH)} cy={sy(nowV)} r={4.5} fill={paper.color.textPrimary} stroke={paper.color.bg} strokeWidth={2} />
        </>
      )}
    </Svg>
  );
}

const styles = StyleSheet.create({
  sub: { color: paper.color.textSecondary, fontSize: 15, fontWeight: '400' },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  title: { color: paper.color.textPrimary, fontSize: 17, fontWeight: '700', flexShrink: 1 },
  now: { color: paper.color.accentCobalt, fontSize: 15, fontWeight: '700' },
  body: { color: paper.color.textSecondary, fontSize: 15, lineHeight: 20, fontWeight: '400' },
  session: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: paper.color.surfaceChip },
  sessionTitle: { color: paper.color.textPrimary, fontSize: 15, fontWeight: '700' },
  delta: { fontSize: 15, fontWeight: '700', fontVariant: ['tabular-nums'] },
});
