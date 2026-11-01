import { useMemo } from 'react';
import { router } from 'expo-router';
import { View } from 'react-native';
import { formatHM, type Recommendation } from '@parabolic/shared';
import { MIN_BASELINE_DAYS, computeBaseline } from '@parabolic/scheduler';
import { Button, Ring, T, Card, Caps, Note, ProgressBar, Tag, Toggle } from '@/design/primitives';
import { Screen } from '@/components/screen';
import { paper } from '@/design/paper-tokens';
import { haptic } from '@/design/motion';
import { useEngineInput, usePendingAdjustments } from '@/state/engine';
import { todaysCheckIn } from '@/state/check-in';
import { useStore } from '@/state/store';

const METRICS = [
  { key: 'sleep_duration', label: 'Sleep duration' },
  { key: 'hrv_rmssd', label: 'Heart-rate variability' },
  { key: 'resting_hr', label: 'Resting heart rate' },
] as const;

export default function HealthScreen() {
  const input = useEngineInput();
  const pending = usePendingAdjustments();
  const scenario = useStore(s => s.scenario);
  const demo = useStore(s => s.demo);
  const consent = useStore(s => s.healthConsent);
  const connected = consent != null && consent.revokedAt == null;
  const samples = useStore(s => s.samples);
  const reports = useStore(s => s.reports);
  const setAdapt = useStore(s => s.setAdaptToHealth);
  const decideRec = useStore(s => s.decideRecommendation);
  const toast = useStore(s => s.showToast);
  const tz = input.settings.timeZone;
  const cap = input.capacity.at(input.now);
  const baseline = useMemo(() => computeBaseline(samples, input.now, tz), [samples, input.now, tz]);

  const approve = (rec: Recommendation) => {
    decideRec(rec, 'approved');
    haptic.success();
    toast(`Moved to tomorrow ${formatHM(rec.proposedStart!, tz)}.`, () => decideRec({ ...rec, decision: 'approved' }, 'undone'));
  };

  return (
    <Screen title="Health intelligence">
      <Card>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }} accessible
          accessibilityLabel={`Estimated capacity ${cap.value}, ${cap.label}, ${cap.confidence} confidence`}>
          <View style={{ gap: 4 }}>
            <Caps>Estimated capacity · {formatHM(input.now, tz)}</Caps>
            <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 10 }}>
              <T v="display" c={paper.color.accentCyan} style={{ fontSize: 48, lineHeight: 54, fontWeight: '700', letterSpacing: -1.9 }}>{cap.value}</T>
              <T v="callout" c={paper.color.textSecondary}>{cap.label} · {cap.confidence} confidence</T>
            </View>
          </View>
          <Ring value={cap.value} size={52} tone={paper.color.accentCyan} />
        </View>
        <View style={{ flexDirection: 'row', borderTopWidth: 1, borderTopColor: paper.color.surfaceChip, paddingTop: 14 }}>
          <Part label="Recovery" value={cap.recovery} />
          <Part label="Self-report" value={cap.subjective} />
          <Part label="Readiness" value={cap.readiness} />
        </View>
        {cap.missing.length > 0 && <Note>Not available: {cap.missing.join(', ')}. Missing signals count as neutral, never as poor.</Note>}
        <Button compact kind="secondary" icon="plus" label={todaysCheckIn(reports, input.now, tz) ? 'Update today’s check-in' : 'Check in for today'}
          onPress={() => router.push('/check-in')} />
      </Card>

      <Card>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
          <View style={{ flex: 1, gap: 2 }}>
            <T v="body" c={paper.color.textPrimary} style={{ fontWeight: '700' }}>Health Connect</T>
            <T v="caption" c={paper.color.textSecondary}>{connected ? 'Connected · sleep, HRV, resting heart rate, steps' : 'Not connected · optional'}</T>
          </View>
          <Button compact kind="secondary" label={connected ? 'Manage' : 'Connect'} onPress={() => router.push('/health-connect')} />
        </View>
      </Card>

      <Card>
        <Toggle label="Adapt to health signals" hint="Off: only your calendar and how you feel count." value={input.settings.adaptToHealth} onChange={setAdapt} />
      </Card>

      {pending.length > 0 && (
        <Card style={{ borderColor: paper.color.intelLine, backgroundColor: paper.color.intelFill }}>
          <Caps>Suggested adjustment · needs your approval</Caps>
          {pending.map(r => {
            const t = input.tasks.find(x => x.id === r.taskId);
            return (
              <View key={r.id} style={{ gap: 8 }}>
                <T v="callout" c={paper.color.textPrimary}><T v="callout" c={paper.color.textPrimary} style={{ fontWeight: '700' }}>{t?.title}</T> → tomorrow {formatHM(r.proposedStart!, tz)}</T>
                <T v="caption" c={paper.color.textSecondary}>{r.reason}</T>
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
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Caps>Your baselines</Caps>
          <Tag label={demo ? (scenario === 'no_wearable' ? 'No wearable' : 'Demo data') : connected ? 'Health Connect' : 'Not connected'} />
        </View>
        {METRICS.map(m => {
          const days = Math.min(baseline.days[m.key] ?? 0, MIN_BASELINE_DAYS);
          return (
            <View key={m.key} style={{ gap: 6 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <T v="body" c={paper.color.textPrimary} style={{ fontWeight: '700' }}>{m.label}</T>
                <T v="caption" c={paper.color.textSecondary}>{days} of {MIN_BASELINE_DAYS} days</T>
              </View>
              <ProgressBar value={days / MIN_BASELINE_DAYS} label={`${m.label} baseline, ${days} of ${MIN_BASELINE_DAYS} days`} />
            </View>
          );
        })}
        <Note>Signals count only against your own baseline, after {MIN_BASELINE_DAYS} days. Missing data is neutral, never poor. {demo ? 'Demo data: all values are made up.' : connected ? 'Readings come from Health Connect and stay on this phone.' : 'No health source is connected, so your check-in and calendar set your capacity.'}</Note>
      </Card>
    </Screen>
  );
}

function Part({ label, value }: { label: string; value: number | null }) {
  return (
    <View style={{ flex: 1, gap: 2 }}>
      <T v="caption" c={paper.color.textSecondary}>{label}</T>
      <T v="heading" c={paper.color.textPrimary} style={{ fontSize: 20, lineHeight: 24, fontWeight: '700' }}>{value ?? '—'}</T>
    </View>
  );
}
