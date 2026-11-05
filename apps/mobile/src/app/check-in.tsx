import { useMemo, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { createCapacityModel } from '@parabolic/scheduler';
import { Sheet } from '@/components/sheet';
import { Segmented } from '@/design/primitives';
import { haptic } from '@/design/motion';
import { paper } from '@/design/paper-tokens';
import { ENERGY_LEVELS, FATIGUE_LEVELS, NOTES_MAX, canSave, nearestLevel, recordCheckIn, todaysCheckIn, type Level } from '@/state/check-in';
import { useStore } from '@/state/store';

const options = (levels: Level[]) => levels.map(l => ({ value: String(l.value), label: l.label }));

/** Once a day: how much energy, how tired, and anything worth noting. It feeds readiness; it stays on the phone. */
export default function CheckIn() {
  const now = useStore(s => s.now);
  const settings = useStore(s => s.settings);
  const reports = useStore(s => s.reports);
  const samples = useStore(s => s.samples);
  const events = useStore(s => s.events);
  const save = useStore(s => s.saveCheckIn);
  const tz = settings.timeZone;

  const earlier = useMemo(() => todaysCheckIn(reports, now, tz), []); // eslint-disable-line react-hooks/exhaustive-deps
  const [energy, setEnergy] = useState(nearestLevel(ENERGY_LEVELS, earlier?.energy));
  const [fatigue, setFatigue] = useState(nearestLevel(FATIGUE_LEVELS, earlier?.fatigue));
  const [notes, setNotes] = useState(earlier?.notes ?? '');
  const input = { energy, fatigue, notes };
  const ready = canSave(input);

  // What readiness would become, so the person sees the effect before saving.
  const preview = useMemo(() => {
    if (!ready) return null;
    const next = recordCheckIn(reports, input, now, tz, 'preview');
    return createCapacityModel({ samples, reports: next, events, settings, asOf: now }).at(now);
  }, [ready, energy, fatigue, reports, samples, events, settings, now, tz]); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = () => { haptic.success(); save(input); router.back(); };

  return (
    <Sheet title={earlier ? 'Update today’s check-in' : 'How are you today?'} tone="cobalt"
      footer={{ label: earlier ? 'Update check-in' : 'Save check-in', onPress: submit, disabled: !ready }}
      footerNote={preview ? `Readiness ${preview.readiness}, ${preview.confidence} confidence` : 'Answer one or both to save'}>
      <View style={styles.group}>
        <Text style={styles.label}>Energy</Text>
        <Segmented label="Energy" value={energy != null ? String(energy) : ''} options={options(ENERGY_LEVELS)} onChange={v => setEnergy(Number(v))} />
      </View>
      <View style={styles.group}>
        <Text style={styles.label}>Tiredness</Text>
        <Segmented label="Tiredness" value={fatigue != null ? String(fatigue) : ''} options={options(FATIGUE_LEVELS)} onChange={v => setFatigue(Number(v))} />
      </View>
      <View style={styles.group}>
        <Text style={styles.label}>Notes</Text>
        <TextInput value={notes} onChangeText={setNotes} multiline maxLength={NOTES_MAX} placeholder="Anything worth noting (optional)"
          placeholderTextColor={paper.color.textTertiary} accessibilityLabel="Notes, optional" style={styles.notes} />
      </View>
      <Text style={styles.note}>
        Your answers count toward today’s readiness. Notes are only for you; the plan does not read them. Both stay on this phone and are never sent anywhere.
      </Text>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  group: { gap: 8 },
  label: { color: paper.color.textSecondary, fontSize: 13, fontWeight: '700' },
  notes: {
    minHeight: 96, paddingHorizontal: 16, paddingTop: 14, paddingBottom: 14, borderRadius: paper.radius.md,
    backgroundColor: paper.color.surfaceSolid, color: paper.color.textPrimary, fontSize: 15, lineHeight: 21, textAlignVertical: 'top',
  },
  note: { color: paper.color.textTertiary, fontSize: 13, lineHeight: 18 },
});
