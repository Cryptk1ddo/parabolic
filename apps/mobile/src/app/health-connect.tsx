import { useEffect, useState } from 'react';
import { Linking, StyleSheet, Text, View } from 'react-native';
import type { HealthPermission, ProviderAvailability } from '@parabolic/shared';
import { Button, Card } from '@/design/primitives';
import { Screen } from '@/components/screen';
import { Group, IconMark, InfoRow, Pill, Pledge, profileText } from '@/components/profile/parts';
import { haptic } from '@/design/motion';
import { health, refreshHealth } from '@/health/use-health-sync';
import { READ_METRICS, arrivalLines, consentOutdated, type Arrival, type ReadMetric } from '@/health/health-connect-map';
import { ARRIVAL_DAYS, ARRIVAL_HR_DAYS } from '@/health/health-connect';
import { paper } from '@/design/paper-tokens';
import { useStore } from '@/state/store';

/** Why each reading is asked for, shown before the system dialog and again here at any time (PAR-022). */
const WHY: Record<ReadMetric, { title: string; why: string; icon: string }> = {
  sleep_duration: { title: 'Sleep', why: 'How long you slept last night, against your usual range.', icon: 'moon' },
  hrv_rmssd: { title: 'Heart-rate variability', why: 'A recovery signal, compared only with your own baseline.', icon: 'pulse' },
  resting_hr: { title: 'Resting heart rate', why: 'A strain signal, compared only with your own baseline.', icon: 'heart' },
  steps: { title: 'Steps', why: 'Movement so far today; a small nudge either way.', icon: 'steps' },
  respiratory_rate: { title: 'Breathing rate', why: 'Breaths per minute while you sleep, compared only with your own range.', icon: 'waves' },
  skin_temp_delta: { title: 'Skin temperature', why: 'How warm your wrist was overnight against your own baseline. It is not a fever reading.', icon: 'target' },
  sleep_hr_min: { title: 'Heart rate during sleep', why: 'Only the lowest point of each night and when it came are kept. The rest is not saved.', icon: 'heart' },
};
const PLAY_STORE = 'market://details?id=com.google.android.apps.healthdata';

/** Connect Health Connect, see what is read and why, and disconnect. Also the privacy rationale Health Connect links to. */
export default function HealthConnectScreen() {
  const consent = useStore(s => s.healthConsent);
  const demo = useStore(s => s.demo);
  const connect = useStore(s => s.connectHealth);
  const disconnect = useStore(s => s.disconnectHealth);
  const toast = useStore(s => s.showToast);
  const [availability, setAvailability] = useState<ProviderAvailability | null>(null);
  const [perms, setPerms] = useState<HealthPermission[]>([]);
  const [busy, setBusy] = useState(false);
  const [arrived, setArrived] = useState<Partial<Record<ReadMetric, Arrival>> | null>(null);
  const tz = useStore(s => s.settings.timeZone);
  const connected = consent != null && consent.revokedAt == null;

  useEffect(() => {
    let live = true;
    void (async () => {
      const a = await health.availability().catch((): ProviderAvailability => 'unavailable');
      const p = a === 'available' ? await health.permissions(READ_METRICS).catch(() => []) : [];
      if (live) { setAvailability(a); setPerms(p); }
    })();
    return () => { live = false; };
  }, [connected]);

  const ask = async () => {
    setBusy(true);
    try {
      const p = await health.requestPermissions(READ_METRICS);
      setPerms(p);
      if (p.some(x => x.state === 'granted')) {
        connect(Date.now());
        haptic.success();
        toast('Health Connect connected. Health signals are on.');
        await refreshHealth().catch(() => undefined);
      } else {
        toast('Nothing was shared. Parabolic works the same with your check-in.');
      }
    } finally {
      setBusy(false);
    }
  };
  const drop = async () => {
    setBusy(true);
    await health.disconnect();
    disconnect(Date.now());
    setBusy(false);
    toast('Disconnected. Health readings were removed from Parabolic.');
  };
  const check = async () => {
    setBusy(true);
    setArrived(await health.arrivals(Date.now()).catch(() => ({})));
    setBusy(false);
  };
  const arrivedDetail = (m: ReadMetric) => {
    if (!granted(m)) return 'Not allowed';
    const a = arrived?.[m];
    if (!a) return 'Could not be read';
    return arrivalLines(a, m === 'sleep_hr_min' ? ARRIVAL_HR_DAYS : ARRIVAL_DAYS, tz).join('\n');
  };
  const granted = (m: ReadMetric) => perms.find(p => p.metric === m)?.state === 'granted';
  const allowed = READ_METRICS.filter(granted).length;

  return (
    <Screen title="Health Connect">
      <Card style={styles.hero}>
        <View style={styles.heroHead}>
          <IconMark icon="heart" size={28} />
          <Pill label={demo ? 'Demo data' : connected ? 'Connected' : 'Not connected'} />
        </View>
        <Text style={styles.headline}>{connected ? `Reading ${allowed} of ${READ_METRICS.length} signals` : 'Optional, read only, on this phone'}</Text>
        <Text style={profileText.lede}>
          {connected
            ? 'Readings shape how much is suggested for the day, compared only with your own baseline. You can narrow or stop this at any time.'
            : 'Connect to let sleep and recovery shape how much is suggested for the day. Without it, your check-in and calendar do the same job.'}
        </Text>
        {demo && <Text style={styles.demo}>Demo data is on, so made-up readings are shown instead.</Text>}
      </Card>

      <Group title="What Parabolic reads" inset={58}>
        {READ_METRICS.map(m => (
          <InfoRow key={m} icon={WHY[m].icon} title={WHY[m].title} detail={WHY[m].why}
            label={`${WHY[m].title}. ${WHY[m].why}${connected ? (granted(m) ? ' Allowed.' : ' Not allowed.') : ''}`}
            trailing={connected ? <Pill label={granted(m) ? 'Allowed' : 'Off'} /> : undefined} />
        ))}
      </Group>

      {connected && !demo && availability === 'available' && (
        <Group title="What arrived" flush={arrived != null}>
          {arrived ? READ_METRICS.map(m => (
            <InfoRow key={m} icon={WHY[m].icon} title={WHY[m].title} detail={arrivedDetail(m)} />
          )) : (
            <View style={{ gap: 12 }}>
              <Text style={styles.small}>See which readings your watch or ring has sent to Health Connect lately, and from which app. This is shown here only, and not saved.</Text>
              <Button kind="secondary" label="Check what arrived" onPress={check} disabled={busy} />
            </View>
          )}
        </Group>
      )}

      <Group title="What it never does" flush={false}>
        <Pledge icon="x" tint="danger">Writes anything to Health Connect.</Pledge>
        <Pledge icon="x" tint="danger">Sends a reading off this phone, to any server or AI.</Pledge>
        <Pledge icon="x" tint="danger">Keeps readings itself. They are read again from Health Connect each time.</Pledge>
        <Pledge icon="x" tint="danger">Treats missing data as poor. Unknown counts as neutral.</Pledge>
        <Text style={styles.small}>Planning support, not medical advice.</Text>
      </Group>

      <View style={{ gap: 10 }}>
        {availability === 'needs_install' || availability === 'needs_update' ? (
          <Button label={availability === 'needs_install' ? 'Get Health Connect' : 'Update Health Connect'} onPress={() => { void Linking.openURL(PLAY_STORE); }} />
        ) : availability === 'unavailable' ? (
          <Text style={profileText.lede}>Health Connect isn’t available on this device.</Text>
        ) : connected ? (
          <>
            {consentOutdated(consent) && <Button label="Allow new readings" onPress={ask} disabled={busy || demo} />}
            <Button kind="secondary" label="Choose what to share" onPress={() => health.openSettings()} />
            <Button kind="danger" label="Disconnect" onPress={drop} disabled={busy} />
          </>
        ) : availability === 'available' ? (
          <Button label="Connect Health Connect" onPress={ask} disabled={busy || demo} />
        ) : null}
        {consent?.revokedAt != null && !connected && <Text style={styles.small}>Disconnected. Your check-in and calendar set capacity.</Text>}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  hero: { gap: 12 },
  heroHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  headline: { ...paper.type.title, color: paper.color.textPrimary },
  demo: { color: paper.color.textSecondary, fontSize: 13, lineHeight: 18 },
  small: { color: paper.color.textTertiary, fontSize: 13, lineHeight: 18 },
});
