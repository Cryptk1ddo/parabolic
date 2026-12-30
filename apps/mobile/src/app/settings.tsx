import { useCallback } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Press } from '@/components/press';
import { router, useFocusEffect } from 'expo-router';
import { formatHM, minuteOfDay } from '@parabolic/shared';
import type { Scenario } from '@parabolic/fixtures';
import { Button, Hairline, IconButton, Stepper, Toggle } from '@/design/primitives';
import { Screen } from '@/components/screen';
import { WorkdayTrack } from '@/components/profile/charts';
import { Group, NavRow, Pill, profileText } from '@/components/profile/parts';
import { paper } from '@/design/paper-tokens';
import { haptic } from '@/design/motion';
import { useEngineInput } from '@/state/engine';
import { clockOf, hoursWords } from '@/state/profile';
import { LABS } from '@/state/labs';
import { useStore } from '@/state/store';
import { deviceLocale, voiceLangFor } from '@/voice/language';
import { usePack, voiceStatus } from '@/voice/use-voice-pack';

const SCENARIOS: { value: Scenario; label: string }[] = [
  { value: 'typical', label: 'Typical' }, { value: 'rested', label: 'Rested' },
  { value: 'short_sleep', label: 'Short sleep' }, { value: 'no_wearable', label: 'No device' },
];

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
  const storage = useStore(s => s.storage);
  const toast = useStore(s => s.showToast);
  const voiceLang = useStore(s => s.voiceLang);
  const pack = usePack(s => s.view);
  const refreshPack = usePack(s => s.refresh);
  useFocusEffect(useCallback(() => { refreshPack(); }, [refreshPack]));

  return (
    <Screen title="Settings">
      <Group title="Workday" trailing={<Text style={styles.zone} numberOfLines={1}>{timeZone} · follows your phone</Text>} flush={false}>
        <View style={{ gap: 4 }}>
          <Text style={styles.big}>{clockOf(workdayStart)}–{clockOf(workdayEnd)}</Text>
          <Text style={profileText.lede}>{hoursWords(Math.max(0, workdayEnd - workdayStart))} the planner can fill, around your fixed events.</Text>
        </View>
        <WorkdayTrack startMin={workdayStart} endMin={workdayEnd} nowMin={minuteOfDay(input.now, timeZone)} />
        <Hairline />
        <View style={styles.between}>
          <Text style={styles.rowTitle}>Day starts</Text>
          <Stepper label="Day starts" display={clockOf(workdayStart)} onStep={d => setWorkday(workdayStart + d * 30, workdayEnd)} />
        </View>
        <View style={styles.between}>
          <Text style={styles.rowTitle}>Day ends</Text>
          <Stepper label="Day ends" display={clockOf(workdayEnd)} onStep={d => setWorkday(workdayStart, workdayEnd + d * 30)} />
        </View>
        <View style={styles.between}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={styles.rowTitle}>Shortest opening</Text>
            <Text style={styles.sub}>Shorter gaps are left free</Text>
          </View>
          <Stepper label="Shortest opening" display={`${minWindowMin} min`} onStep={d => setMinWindow(minWindowMin + d * 5)} />
        </View>
      </Group>

      <Group>
        <NavRow icon="mic" title="Voice" href="/voice" status={voiceStatus(voiceLangFor(voiceLang, deviceLocale()), pack)} />
        <NavRow icon="refresh" title="Replay setup" status="Add objectives and a task the guided way. Your data stays."
          onPress={() => router.replace('/onboarding')} />
        <NavRow icon="shield" title="Your data" href="/data" status="Export or delete everything" />
      </Group>

      {LABS && (
        <Group title="Developer" trailing={demo ? <Pill label="Demo data on" /> : undefined} flush={false}>
          <Toggle label="Demo data" hint={demo ? 'On: a made-up day. Nothing you do here is saved; your own data comes back when you turn this off.' : 'Off: your own tasks and calendar.'}
            value={demo} onChange={v => { setDemo(v); toast(v ? 'Showing demo data' : 'Back to your own data'); }} />
          {demo && <>
            <Hairline />
            <Text style={styles.sub}>Scenario</Text>
            <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabel="Scenario">
              {SCENARIOS.map(o => (
                <Press key={o.value} accessibilityRole="radio" accessibilityState={{ checked: scenario === o.value }} accessibilityLabel={`Scenario: ${o.label}`}
                  onPress={() => { haptic.tick(); setScenario(o.value); }}
                  style={[styles.chip, scenario === o.value && styles.chipOn]}>
                  <Text style={[paper.type.button, { color: paper.color.textPrimary, letterSpacing: 0 }]}>{o.label}</Text>
                </Press>
              ))}
            </View>
            <Hairline />
            <Toggle label="Demo clock" hint={clockMode === 'demo' ? 'On: you set the time below.' : 'Off: uses this phone’s time.'}
              value={clockMode === 'demo'} onChange={v => setClockMode(v ? 'demo' : 'device')} />
            {clockMode === 'demo' && (
              <View style={styles.between}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={styles.rowTitle}>{formatHM(input.now, timeZone)}</Text>
                  <Text style={styles.sub}>Moves windows, capacity and ranking.</Text>
                </View>
                <IconButton icon="left" label="30 minutes earlier" tint={paper.color.textPrimary} onPress={() => shiftClock(-30)} />
                <IconButton icon="right" label="30 minutes later" tint={paper.color.textPrimary} onPress={() => shiftClock(30)} />
              </View>
            )}
            <Button compact kind="secondary" icon="refresh" label="Reset demo data" onPress={() => { reset(); toast('Demo data reset'); }} />
          </>}
        </Group>
      )}

      <Group>
        <NavRow icon="pulse" title="Timings" href="/developer" status="How long start-up, the planner and reads take on this phone" />
      </Group>

      <Text style={styles.footer}>Parabolic Alpha 0.1 · {storage === 'memory' ? 'Running from memory; nothing is saved' : 'Stored encrypted on this phone'}</Text>
    </Screen>
  );
}

const styles = StyleSheet.create({
  zone: { color: paper.color.textTertiary, fontSize: 13, flexShrink: 1, marginLeft: 12 },
  big: { ...paper.type.headline, color: paper.color.textPrimary, fontVariant: ['tabular-nums'] },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 44 },
  rowTitle: { ...paper.type.bodyLg, color: paper.color.textPrimary, fontWeight: '700' },
  sub: { color: paper.color.textSecondary, fontSize: 13, lineHeight: 17 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 44, paddingHorizontal: 14, borderRadius: paper.radius.full, backgroundColor: paper.color.surfaceChip, justifyContent: 'center', borderWidth: 1, borderColor: 'transparent' },
  chipOn: { backgroundColor: paper.color.surfaceSelected, borderColor: paper.color.accentCobalt },
  footer: { color: paper.color.textTertiary, fontSize: 13, lineHeight: 18, textAlign: 'center', marginTop: 8 },
});
