import { useMemo, useState, type ReactNode } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Sheet } from '@/components/sheet';
import { Chip, Segmented } from '@/design/primitives';
import { haptic } from '@/design/motion';
import { paper } from '@/design/paper-tokens';
import { GOAL_DONE_WHEN_MAX, GOAL_TITLE_MAX, IMPORTANCE, IMPORTANCE_OPTIONS, goalDeadlines, goalProblem, type ImportanceKey } from '@/state/goals';
import { useStore } from '@/state/store';

/**
 * State a goal: what it is, and how you will know it is done (Paper: "Goals / 2 New goal"). Saving keeps it on
 * the phone and sends nothing; asking an assistant for a plan is a separate step on the goal's own screen.
 */
export default function GoalNewSheet() {
  const { projectId } = useLocalSearchParams<{ projectId?: string }>();
  const projects = useStore(s => s.projects);
  const now = useStore(s => s.now);
  const tz = useStore(s => s.settings.timeZone);
  const addMilestone = useStore(s => s.addMilestone);
  const [title, setTitle] = useState('');
  const [doneWhen, setDoneWhen] = useState('');
  const [due, setDue] = useState('none');
  const [project, setProject] = useState(projectId && projects.some(p => p.id === projectId) ? projectId : projects[0]?.id ?? '');
  const [weight, setWeight] = useState<ImportanceKey>('a_lot');
  const [error, setError] = useState('');
  const deadlines = useMemo(() => goalDeadlines(now, tz), [now, tz]);

  if (!projects.length) return <Sheet title="Goals belong to an objective. Set one up first."><View /></Sheet>;

  const save = () => {
    const problem = goalProblem({ title, doneWhen, projectId: project });
    if (problem) { setError(problem); haptic.warn(); return; }
    const id = addMilestone({ title, doneWhen, projectId: project, deadline: deadlines.find(d => d.key === due)?.at, importance: IMPORTANCE[weight] });
    if (!id) return;
    haptic.success();
    router.back();
    router.push({ pathname: '/goal/[id]', params: { id } });
  };

  return (
    <Sheet title="New goal" tone="cobalt" footer={{ label: 'Save goal', onPress: save }} footerNote={error || 'Saved on this phone. Nothing is sent.'}>
      <Field label="Goal">
        <TextInput value={title} onChangeText={t => { setTitle(t); setError(''); }} placeholder="What do you want to reach?" placeholderTextColor={paper.color.textTertiary}
          accessibilityLabel="Goal" style={styles.title} multiline maxLength={GOAL_TITLE_MAX} autoFocus />
      </Field>
      <Field label="Done when">
        <TextInput value={doneWhen} onChangeText={t => { setDoneWhen(t); setError(''); }} placeholder="How will you know it’s done?" placeholderTextColor={paper.color.textTertiary}
          accessibilityLabel="Done when" style={styles.box} multiline maxLength={GOAL_DONE_WHEN_MAX} />
        <Text style={styles.hint}>Something you can check yourself. You confirm it at the end; nothing else decides it.</Text>
      </Field>
      <Field label="Due">
        <View style={styles.wrap}>
          {deadlines.map(d => <Chip key={d.key} label={d.label} on={due === d.key} onPress={() => setDue(d.key)} />)}
        </View>
      </Field>
      <Field label="Objective">
        <View style={styles.wrap}>
          {projects.map(p => <Chip key={p.id} label={p.name} on={project === p.id} onPress={() => { setProject(p.id); setError(''); }} />)}
        </View>
      </Field>
      <Field label="How much it matters">
        <Segmented label="How much it matters" value={weight} options={IMPORTANCE_OPTIONS} onChange={setWeight} />
      </Field>
    </Sheet>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <View style={{ gap: 8 }}><Text style={styles.label}>{label}</Text>{children}</View>;
}

const styles = StyleSheet.create({
  label: { color: paper.color.textSecondary, fontSize: 13, fontWeight: '700' },
  title: { color: paper.color.textPrimary, fontSize: 22, lineHeight: 28, fontWeight: '700', paddingVertical: 4, textAlignVertical: 'top' },
  box: {
    minHeight: 72, paddingHorizontal: 16, paddingVertical: 12, borderRadius: paper.radius.md, backgroundColor: paper.color.surfaceSolid,
    color: paper.color.textPrimary, fontSize: 15, lineHeight: 21, textAlignVertical: 'top',
  },
  hint: { color: paper.color.textTertiary, fontSize: 13, lineHeight: 18 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
});
