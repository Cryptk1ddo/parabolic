import { useState } from 'react';
import { ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { addDays, atMinuteOfDay, type Demand, type Task, type WorkKind } from '@parabolic/shared';
import { rankNow } from '@parabolic/scheduler';
import { Button, Chip, Segmented, T } from '@/design/primitives';
import { color, projectHue, radius } from '@/design/tokens';
import { haptic } from '@/design/motion';
import { useEngineInput } from '@/state/engine';
import { useStore } from '@/state/store';

/**
 * Structured capture. Natural-language parsing (from the web prototype) lands in
 * Sprint 1 as PAR-012; the editable fields below are the preview it will fill.
 */
export default function Capture() {
  const projects = useStore(s => s.projects);
  const addTask = useStore(s => s.addTask);
  const toast = useStore(s => s.showToast);
  const input = useEngineInput();
  const [title, setTitle] = useState('');
  const [projectId, setProjectId] = useState('parabolic');
  const [minutes, setMinutes] = useState(30);
  const [demand, setDemand] = useState<Demand>('medium');
  const [when, setWhen] = useState<'today' | 'tomorrow'>('today');
  const [deadline, setDeadline] = useState<'none' | 'today' | 'tomorrow' | 'week'>('none');
  const [error, setError] = useState('');
  const tz = input.settings.timeZone;

  const save = () => {
    if (title.trim().length < 3) {
      setError('Give it a short title, for example “Draft the pricing page”.');
      haptic.warn();
      return;
    }
    const now = input.now;
    const kind: WorkKind = demand === 'high' ? 'deep' : demand === 'low' ? 'admin' : 'deep';
    const due = deadline === 'none' ? undefined : atMinuteOfDay(addDays(now, deadline === 'today' ? 0 : deadline === 'tomorrow' ? 1 : 6, tz), 18 * 60, tz);
    const task: Task = {
      id: `c${now}${Math.round(title.length * 7919)}`, title: title.trim(), projectId, importance: projectId === 'studio' || projectId === 'parabolic' ? 70 : 60,
      urgency: due ? 60 : 40, estimateMin: minutes, baseEstimateMin: minutes, demand, kind: projectId === 'physical' ? 'physical' : kind,
      deadline: due, dependsOn: [], status: 'todo', firstStep: 'Spend the first five minutes defining what “done” looks like.',
      contribution: 'Captured by you; not yet linked to a milestone.', steps: [], skipCount: 0, createdAt: now, updatedAt: now,
      snoozedUntil: when === 'tomorrow' ? atMinuteOfDay(addDays(now, 1, tz), input.settings.workdayStart, tz) : undefined,
    };
    addTask(task);
    const pos = rankNow({ ...input, tasks: [task, ...input.tasks] }).ranked.findIndex(r => r.task.id === task.id);
    haptic.success();
    toast(when === 'tomorrow' ? 'Added for tomorrow.' : pos >= 0 ? `Added. It ranks #${pos + 1} in your feed right now.` : 'Added to your queue.');
    router.back();
  };

  return (
    <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
      <T v="heading">Capture</T>
      <TextInput value={title} onChangeText={t => { setTitle(t); setError(''); }} autoFocus placeholder="What do you want to get done?"
        placeholderTextColor={color.textTertiary} style={styles.input} returnKeyType="done" onSubmitEditing={save} accessibilityLabel="Task title" />
      {error ? <T v="caption" c={color.danger} accessibilityRole="alert">{error}</T> : null}
      <Field label="Project">
        <View style={styles.wrap}>
          {projects.map(p => <Chip key={p.id} label={p.name.replace(' Performance', '').replace(' Learning', '')} dot={projectHue[p.id]} on={projectId === p.id} onPress={() => setProjectId(p.id)} />)}
        </View>
      </Field>
      <Field label={`Duration · ${minutes} min`}>
        <View style={styles.wrap}>{[10, 15, 25, 30, 45, 60, 90].map(m => <Chip key={m} label={String(m)} on={minutes === m} onPress={() => setMinutes(m)} />)}</View>
      </Field>
      <Field label="Effort">
        <Segmented label="Effort" value={demand} onChange={setDemand} options={[{ value: 'low', label: 'Light' }, { value: 'medium', label: 'Moderate' }, { value: 'high', label: 'Deep' }]} />
      </Field>
      <Field label="When">
        <Segmented label="When" value={when} onChange={setWhen} options={[{ value: 'today', label: 'Today' }, { value: 'tomorrow', label: 'Tomorrow' }]} />
      </Field>
      <Field label="Deadline">
        <View style={styles.wrap}>
          {(['none', 'today', 'tomorrow', 'week'] as const).map(d => <Chip key={d} label={{ none: 'None', today: 'Today', tomorrow: 'Tomorrow', week: 'This week' }[d]} on={deadline === d} onPress={() => setDeadline(d)} />)}
        </View>
      </Field>
      <Button label="Add to queue" onPress={save} />
    </ScrollView>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <View style={{ gap: 8 }}><T v="caption" c={color.textSecondary}>{label}</T>{children}</View>;
}

const styles = StyleSheet.create({
  body: { padding: 22, paddingTop: 28, gap: 16 },
  input: { minHeight: 52, borderRadius: radius.lg, borderWidth: 1, borderColor: color.hairlineStrong, backgroundColor: color.elevated, paddingHorizontal: 14, color: color.text, fontSize: 16 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
});
