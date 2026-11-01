import { StyleSheet, View } from 'react-native';
import { Press } from '@/components/press';
import { router } from 'expo-router';
import { formatHM } from '@parabolic/shared';
import type { Scenario } from '@parabolic/fixtures';
import { Card, Caps, Hairline, Note, Stepper, Tag, Toggle, Button, IconButton, T } from '@/design/primitives';
import { Screen } from '@/components/screen';
import { paper } from '@/design/paper-tokens';
import { haptic } from '@/design/motion';
import { useEngineInput } from '@/state/engine';
import { useStore } from '@/state/store';

const SCENARIOS: { value: Scenario; label: string }[] = [
  { value: 'typical', label: 'Typical' }, { value: 'rested', label: 'Rested' },
  { value: 'short_sleep', label: 'Short sleep' }, { value: 'no_wearable', label: 'No device' },
];
const hhmm = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;

export default function SettingsScreen() {
  const input = useEngineInput();
  const { workdayStart, workdayEnd, minWindowMin, timeZone } = input.settings;
  const scenario = useStore(s => s.scenario);
  const setScenario = useStore(s => s.setScenario);
  const setWorkday = useStore(s => s.setWorkday);
  const setMinWindow = useStore(s => s.setMinWindow);
  const clockMode = useStore(s => s.clockMode);
  const setClockMode = useStore(s => s.setClockMode);
  const shiftClock = useStore(s => s.shiftClock);
  const reset = useStore(s => s.reset);
  const demo = useStore(s => s.demo);
  const setDemo = useStore(s => s.setDemo);
  const restart = useStore(s => s.restartOnboarding);
  const toast = useStore(s => s.showToast);

  return (
    <Screen title="Settings">
      <Card>
        <View style={styles.between}>
          <Caps>Workday</Caps>
          <T v="caption" c={paper.color.textSecondary} style={paper.type.caption}>{timeZone} · follows your phone</T>
        </View>
        <View style={styles.between}>
          <T v="body" c={paper.color.textPrimary} style={styles.rowTitle}>Day starts</T>
          <Stepper label="Day starts" display={hhmm(workdayStart)} onStep={d => setWorkday(workdayStart + d * 30, workdayEnd)} />
        </View>
        <View style={styles.between}>
          <T v="body" c={paper.color.textPrimary} style={styles.rowTitle}>Day ends</T>
          <Stepper label="Day ends" display={hhmm(workdayEnd)} onStep={d => setWorkday(workdayStart, workdayEnd + d * 30)} />
        </View>
        <View style={styles.between}>
          <View style={{ flex: 1, gap: 2 }}>
            <T v="body" c={paper.color.textPrimary} style={styles.rowTitle}>Shortest opening</T>
            <T v="caption" c={paper.color.textSecondary} style={paper.type.caption}>Shorter gaps are ignored</T>
          </View>
          <Stepper label="Shortest opening" display={`${minWindowMin} min`} onStep={d => setMinWindow(minWindowMin + d * 5)} />
        </View>
      </Card>

      <Card>
        <View style={styles.between}>
          <Caps>Developer</Caps>
          {demo && <Tag label="Demo data" />}
        </View>
        <Toggle label="Demo data" hint={demo ? 'On: a made-up day. Nothing you do here is saved; your own data comes back when you turn this off.' : 'Off: your own tasks and calendar.'}
          value={demo} onChange={v => { setDemo(v); toast(v ? 'Showing demo data' : 'Back to your own data'); }} />
        {demo && <>
        <Hairline />
        <View style={styles.chips} accessibilityRole="radiogroup">
          {SCENARIOS.map(o => (
            <Press key={o.value} accessibilityRole="radio" accessibilityState={{ checked: scenario === o.value }} accessibilityLabel={`Scenario: ${o.label}`}
              onPress={() => { haptic.tick(); setScenario(o.value); }}
              style={[styles.chip, scenario === o.value && styles.chipOn]}>
              <T v="body" c={paper.color.textPrimary} style={paper.type.button}>{o.label}</T>
            </Press>
          ))}
        </View>
        <Hairline />
        <Toggle label="Demo clock" hint={clockMode === 'demo' ? 'On: you set the time below.' : 'Off: uses this phone’s time.'}
          value={clockMode === 'demo'} onChange={v => setClockMode(v ? 'demo' : 'device')} />
        {clockMode === 'demo' && (
          <View style={styles.between}>
            <View style={{ flex: 1, gap: 2 }}>
              <T v="body" c={paper.color.textPrimary} style={styles.rowTitle}>{formatHM(input.now, timeZone)}</T>
              <T v="caption" c={paper.color.textSecondary} style={paper.type.caption}>Moves windows, capacity and ranking.</T>
            </View>
            <IconButton icon="left" label="30 minutes earlier" tint={paper.color.textPrimary} onPress={() => shiftClock(-30)} />
            <IconButton icon="right" label="30 minutes later" tint={paper.color.textPrimary} onPress={() => shiftClock(30)} />
          </View>
        )}
        <Button kind="secondary" label="Reset demo data" onPress={() => { reset(); toast('Demo data reset'); }} />
        </>}
      </Card>

      <Button kind="secondary" label="Replay setup" onPress={() => { restart(); router.replace('/onboarding'); }} />
      <Button kind="secondary" label="Export or delete your data" onPress={() => router.push('/data')} />
      <Note>Parabolic Alpha 0.1. Everything is stored encrypted on this phone.</Note>
    </Screen>
  );
}

const styles = StyleSheet.create({
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 44 },
  rowTitle: { ...paper.type.bodyLg, fontWeight: '700' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 44, paddingHorizontal: 14, borderRadius: paper.radius.full, backgroundColor: paper.color.surfaceChip, justifyContent: 'center', borderWidth: 1, borderColor: 'transparent' },
  chipOn: { backgroundColor: paper.color.surfaceSelected, borderColor: paper.color.accentCyan },
});
