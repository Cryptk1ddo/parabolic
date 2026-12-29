import { useCallback, useEffect, useState } from 'react';
import { Platform, Share, StyleSheet, Text, View } from 'react-native';
import { Button, Hairline, Toggle } from '@/design/primitives';
import { Screen } from '@/components/screen';
import { Group, profileText } from '@/components/profile/parts';
import { paper } from '@/design/paper-tokens';
import { clearMarks, formatMarks, formatMs, markSummaries, marksOn, setMarksOn, type MarkSummary } from '@/state/marks';
import { useStore } from '@/state/store';

// The benchmark runs on made-up task lists, so only a labs build has it (PAR-167).
let runBench: typeof import('@/state/dev-bench').runBench | null = null;
if (process.env.EXPO_PUBLIC_PARABOLIC_LABS === '1') {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  runBench = (require('@/state/dev-bench') as typeof import('@/state/dev-bench')).runBench;
}

function Table({ rows, empty }: { rows: MarkSummary[]; empty: string }) {
  if (rows.length === 0) return <Text style={profileText.lede}>{empty}</Text>;
  return (
    <View style={{ gap: 6 }}>
      <View style={styles.row}>
        <Text style={[styles.head, styles.name]}>Mark</Text>
        <Text style={[styles.head, styles.num]}>Count</Text>
        <Text style={[styles.head, styles.num]}>Median</Text>
        <Text style={[styles.head, styles.num]}>95th</Text>
        <Text style={[styles.head, styles.num]}>Max</Text>
      </View>
      {rows.map(r => (
        <View key={r.name} style={styles.row} accessible
          accessibilityLabel={`${r.name}: ${r.count} times, median ${formatMs(r.median)} milliseconds, 95th percentile ${formatMs(r.p95)}, longest ${formatMs(r.max)}`}>
          <Text style={[styles.cell, styles.name]} numberOfLines={2}>{r.name}</Text>
          <Text style={[styles.cell, styles.num]}>{r.count}</Text>
          <Text style={[styles.cell, styles.num]}>{formatMs(r.median)}</Text>
          <Text style={[styles.cell, styles.num]}>{formatMs(r.p95)}</Text>
          <Text style={[styles.cell, styles.num]}>{formatMs(r.max)}</Text>
        </View>
      ))}
    </View>
  );
}

/** Timings for the device baseline (PAR-143): how long things took, in milliseconds. Nothing here is saved or sent. */
export default function DeveloperScreen() {
  const toast = useStore(s => s.showToast);
  const [on, setOn] = useState(marksOn());
  const [marks, setMarks] = useState<MarkSummary[]>(markSummaries);
  const [bench, setBench] = useState<MarkSummary[]>([]);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(() => setMarks(markSummaries()), []);
  useEffect(() => {
    const iv = setInterval(refresh, 1000);
    return () => clearInterval(iv);
  }, [refresh]);

  const run = () => {
    if (!runBench) return;
    const benchmark = runBench;
    setBusy(true);
    // After the next frame, so "Running" is on screen before the app stops answering for a few seconds.
    requestAnimationFrame(() => setTimeout(() => {
      try {
        const s = useStore.getState();
        setBench(benchmark({ now: s.now, settings: s.settings, tasks: s.tasks, events: s.events, samples: s.samples, reports: s.reports }));
      } catch {
        toast('The benchmark stopped. Nothing was changed.');
      } finally {
        setBusy(false);
      }
    }, 50));
  };

  const share = async () => {
    const build = `${Platform.OS} ${String(Platform.Version)} · ${__DEV__ ? 'development build: not a baseline' : 'release build'} · milliseconds`;
    const text = [formatMarks(`Parabolic timings · ${build}`, marks), ...(runBench ? ['', formatMarks('Engine benchmark (full refresh)', bench)] : [])].join('\n');
    try { await Share.share({ message: text }); } catch { toast('Couldn’t open sharing.'); }
  };

  return (
    <Screen title="Timings">
      {__DEV__ && <Text style={styles.warn}>This is a development build, which runs several times slower. Use a preview build for the baseline.</Text>}

      <Group title="Marks" flush={false} note="Milliseconds. Durations and counts only: nothing from your tasks, calendar or health is recorded. Kept in memory until you close the app.">
        <Toggle label="Record timings" hint={on ? 'On: the planner, database writes and health reads are timed.' : 'Off: only start-up was timed.'}
          value={on} onChange={v => { setMarksOn(v); setOn(v); }} />
        <Hairline />
        <Table rows={marks} empty="No timings yet." />
        <Button compact kind="secondary" icon="refresh" label="Clear timings" onPress={() => { clearMarks(); refresh(); toast('Timings cleared'); }} />
      </Group>

      {runBench && (
        <Group title="Engine benchmark" flush={false} note="Runs a full refresh many times on your own data and on three made-up task lists. The app does not respond while it runs. Your plan is not changed.">
          <Table rows={bench} empty="Not run yet." />
          <Button compact label={busy ? 'Running…' : 'Run benchmark'} disabled={busy} onPress={run} />
        </Group>
      )}

      <Button kind="secondary" label="Share timings" onPress={() => { void share(); }} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  warn: { color: paper.color.textSecondary, fontSize: 13, lineHeight: 18 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 28 },
  head: { color: paper.color.textTertiary, fontSize: 13 },
  cell: { color: paper.color.textPrimary, fontSize: 13, fontVariant: ['tabular-nums'] },
  name: { flex: 1 },
  num: { width: 52, textAlign: 'right' },
});
