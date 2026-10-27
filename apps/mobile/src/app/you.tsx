import { ScrollView, StyleSheet, Switch, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { formatHM, type Recommendation } from '@parabolic/shared';
import { rankNow } from '@parabolic/scheduler';
import type { Scenario } from '@parabolic/fixtures';
import { Button, Card, DemoBadge, IconButton, Ring, Segmented, T } from '@/design/primitives';
import { color } from '@/design/tokens';
import { haptic } from '@/design/motion';
import { useEngineInput, usePendingAdjustments } from '@/state/engine';
import { useStore } from '@/state/store';
import { BackHeader } from '@/components/back-header';

export default function YouScreen() {
  const scenario = useStore(s => s.scenario);
  const setScenario = useStore(s => s.setScenario);
  const setAdapt = useStore(s => s.setAdaptToHealth);
  const shiftClock = useStore(s => s.shiftClock);
  const clockMode = useStore(s => s.clockMode);
  const setClockMode = useStore(s => s.setClockMode);
  const decideRec = useStore(s => s.decideRecommendation);
  const toast = useStore(s => s.showToast);
  const reset = useStore(s => s.reset);
  const input = useEngineInput();
  const pending = usePendingAdjustments();
  const tz = input.settings.timeZone;
  const cap = input.capacity.at(input.now);
  const top3 = rankNow(input).ranked.slice(0, 3);

  const approve = (rec: Recommendation) => {
    decideRec(rec, 'approved');
    haptic.success();
    toast(`Moved to tomorrow ${formatHM(rec.proposedStart!, tz)}.`, () => decideRec({ ...rec, decision: 'approved' }, 'undone'));
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: color.bg }} edges={['top']}>
      <BackHeader />
      <ScrollView contentContainerStyle={styles.body}>
        <View style={styles.head}>
          <View><T v="display">Your state</T><T v="callout" c={color.textSecondary}>Inputs to today’s recommendations</T></View>
          <DemoBadge />
        </View>

        <Segmented<Scenario> small label="Scenario" value={scenario} onChange={s => setScenario(s)}
          options={[{ value: 'typical', label: 'Typical' }, { value: 'rested', label: 'Rested' }, { value: 'short_sleep', label: 'Short sleep' }, { value: 'no_wearable', label: 'No device' }]} />

        <Card>
          <View style={styles.capRow}>
            <View style={{ gap: 6 }}>
              <T v="eyebrow" c={color.textSecondary}>Estimated capacity · {formatHM(input.now, tz)}</T>
              <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 10 }}>
                <T v="numeral">{cap.value}</T>
                <T v="callout" c={color.textSecondary}>{cap.label} · {cap.confidence} confidence</T>
              </View>
            </View>
            <Ring value={cap.value} size={52} />
          </View>
          <View style={styles.parts}>
            <Part label="Recovery" value={cap.recovery} />
            <Part label="Self-report" value={cap.subjective} />
            <Part label="Readiness" value={cap.readiness} />
          </View>
          {cap.missing.length > 0 && <T v="caption" c={color.textTertiary}>Not available: {cap.missing.join(', ')}. Missing signals count as neutral, never as poor.</T>}
        </Card>

        <Card style={styles.toggleRow}>
          <View style={{ flex: 1, gap: 2 }}>
            <T v="body" style={{ fontWeight: '500' }}>Adapt to health signals</T>
            <T v="caption" c={color.textSecondary}>Off: recommendations use your calendar and how you feel only.</T>
          </View>
          <Switch value={input.settings.adaptToHealth} onValueChange={v => { haptic.tick(); setAdapt(v); }}
            trackColor={{ true: color.sage, false: color.control }} thumbColor={color.text} accessibilityLabel="Adapt to health signals" />
        </Card>

        {pending.length > 0 && (
          <Card style={{ borderColor: color.emberLine, backgroundColor: color.emberDim }}>
            <T v="eyebrow" c={color.ember}>Suggested adjustment · needs your approval</T>
            {pending.map(r => {
              const t = input.tasks.find(x => x.id === r.taskId);
              return (
                <View key={r.id} style={{ gap: 8 }}>
                  <T v="callout"><T v="callout" style={{ fontWeight: '600' }}>{t?.title}</T> → tomorrow {formatHM(r.proposedStart!, tz)}</T>
                  <T v="caption" c={color.textSecondary}>{r.reason}</T>
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <Button compact kind="secondary" label="Keep today" style={{ flex: 1 }} onPress={() => decideRec(r, 'dismissed')} />
                    <Button compact label="Move" style={{ flex: 1 }} onPress={() => approve(r)} />
                  </View>
                </View>
              );
            })}
          </Card>
        )}

        <Card>
          <T v="heading">What the feed favours now</T>
          {top3.map((r, i) => (
            <View key={r.task.id} style={styles.rank}>
              <T v="mono" c={color.textSecondary} style={{ width: 24 }}>#{i + 1}</T>
              <View style={{ flex: 1 }}>
                <T v="callout" style={{ fontWeight: '500' }} numberOfLines={1}>{r.task.title}</T>
                <T v="caption" c={color.textSecondary}>{{ low: 'Light', medium: 'Moderate', high: 'Deep' }[r.task.demand]} · {r.task.estimateMin} min · score {r.score}</T>
              </View>
            </View>
          ))}
          <T v="caption" c={color.textTertiary}>Switch the scenario above and this list re-ranks immediately.</T>
        </Card>

        <Card>
          <T v="eyebrow" c={color.textSecondary}>Developer</T>
          <View style={styles.toggleRow}>
            <View style={{ flex: 1, gap: 2 }}>
              <T v="body" style={{ fontWeight: '500' }}>Demo clock</T>
              <T v="caption" c={color.textSecondary}>Off: the app uses this phone’s time and refreshes every 5 minutes.</T>
            </View>
            <Switch value={clockMode === 'demo'} onValueChange={v => { haptic.tick(); setClockMode(v ? 'demo' : 'device'); }}
              trackColor={{ true: color.sage, false: color.control }} thumbColor={color.text} accessibilityLabel="Demo clock" />
          </View>
          {clockMode === 'demo' && (
            <View style={styles.toggleRow}>
              <View style={{ flex: 1, gap: 2 }}>
                <T v="body" style={{ fontWeight: '500' }}>{formatHM(input.now, tz)}</T>
                <T v="caption" c={color.textSecondary}>Moves windows, capacity and ranking.</T>
              </View>
              <IconButton icon="left" label="30 minutes earlier" tint={color.text} onPress={() => shiftClock(-30)} />
              <IconButton icon="right" label="30 minutes later" tint={color.text} onPress={() => shiftClock(30)} />
            </View>
          )}
        </Card>

        <Button kind="danger" label="Reset demo data" onPress={() => { reset(); toast('Demo data reset'); }} />
        <T v="caption" c={color.textTertiary} style={{ paddingHorizontal: 4 }}>No Apple Health, Health Connect or wearable is connected. All physiological values are simulated.</T>
      </ScrollView>
    </SafeAreaView>
  );
}

function Part({ label, value }: { label: string; value: number | null }) {
  return (
    <View style={{ flex: 1, gap: 2 }}>
      <T v="caption" c={color.textSecondary}>{label}</T>
      <T v="mono" style={{ fontSize: 16 }}>{value ?? '—'}</T>
    </View>
  );
}

const styles = StyleSheet.create({
  body: { padding: 16, gap: 12, paddingBottom: 40 },
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', paddingHorizontal: 4, paddingTop: 4, paddingBottom: 6, gap: 12 },
  capRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  parts: { flexDirection: 'row', borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.hairlineStrong, paddingTop: 12 },
  toggleRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  rank: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.hairline },
});
