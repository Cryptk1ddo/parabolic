import { useMemo, useState, type ReactNode } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { WEEKDAY_SHORT, addDays, atMinuteOfDay, formatDeadline, formatDuration, startOfDay, toWall, type Demand, type Instant, type Repeat } from '@parabolic/shared';
import { Sheet } from '@/components/sheet';
import { Chip, Segmented, Stepper } from '@/design/primitives';
import { haptic } from '@/design/motion';
import { paper } from '@/design/paper-tokens';
import { ESTIMATE_MAX, ESTIMATE_MIN, dependencyOptions, editProblem, editableFrom, type TaskEdit } from '@/state/task-edit';
import { IMPORTANCE_OPTIONS, goalOptions, importanceKey, pickImportance } from '@/state/goals';
import { useStore } from '@/state/store';

const DEMANDS: { value: Demand; label: string }[] = [{ value: 'low', label: 'Light' }, { value: 'medium', label: 'Moderate' }, { value: 'high', label: 'Deep focus' }];
/** Deadlines land at 18:00 of the chosen day, as in Capture. */
const DEADLINE_MIN = 18 * 60;

/** Edit a task's details. Nothing changes until Save; the toast offers Undo. */
export default function TaskEditSheet() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const tasks = useStore(s => s.tasks);
  const projects = useStore(s => s.projects);
  const milestones = useStore(s => s.milestones);
  const now = useStore(s => s.now);
  const tz = useStore(s => s.settings.timeZone);
  const editTask = useStore(s => s.editTask);
  const task = tasks.find(t => t.id === id);
  const [edit, setEdit] = useState<TaskEdit | null>(() => (task ? editableFrom(task) : null));
  const [error, setError] = useState('');
  const options = useMemo(() => (task ? dependencyOptions(task, tasks) : []), [task, tasks]);

  if (!task || !edit) return <Sheet title="This task no longer exists."><View /></Sheet>;
  const change = (p: Partial<TaskEdit>) => { setEdit({ ...edit, ...p }); setError(''); };
  const day = (n: number): Instant => atMinuteOfDay(addDays(startOfDay(now, tz), n, tz), DEADLINE_MIN, tz);
  const deadlines: { key: string; label: string; at: Instant | null }[] = [
    { key: 'none', label: 'None', at: null }, { key: 'today', label: 'Today', at: day(0) },
    { key: 'tomorrow', label: 'Tomorrow', at: day(1) }, { key: 'week', label: 'In a week', at: day(6) },
  ];
  const custom = edit.deadline != null && !deadlines.some(d => d.at === edit.deadline);
  // Weekly repeats on the day it is planned or due, else today's weekday.
  const planned = toWall(task.scheduledAt ?? task.deadline ?? now, tz).weekday;
  const weekday = edit.repeat?.every === 'week' ? edit.repeat.weekday ?? planned : planned;
  const repeats: { label: string; value: Repeat | null }[] = [
    { label: 'Never', value: null }, { label: 'Every day', value: { every: 'day' } }, { label: 'Weekdays', value: { every: 'weekday' } },
    { label: `Every ${WEEKDAY_SHORT[weekday]}`, value: { every: 'week', weekday } },
  ];
  const goals = goalOptions(edit.projectId, milestones, task.milestoneId);
  const step = (d: -1 | 1) => {
    const m = edit.baseEstimateMin;
    const size = m < 60 || (m === 60 && d < 0) ? 5 : 15;
    change({ baseEstimateMin: Math.max(ESTIMATE_MIN, Math.min(ESTIMATE_MAX, m + d * size)) });
  };
  const save = () => {
    const problem = editProblem(task, edit, tasks) ?? editTask(task.id, edit);
    if (problem) { setError(problem); haptic.warn(); return; }
    haptic.success();
    router.back();
  };

  return (
    <Sheet title="Edit task" tone="cobalt" footer={{ label: 'Save changes', onPress: save }} footerNote={error || undefined}>
      <Field label="Title">
        <TextInput value={edit.title} onChangeText={title => change({ title })} placeholder="What needs doing?" placeholderTextColor={paper.color.textTertiary}
          accessibilityLabel="Title" style={styles.title} multiline />
      </Field>
      <Field label="Notes">
        <TextInput value={edit.description} onChangeText={description => change({ description })} placeholder="Optional" placeholderTextColor={paper.color.textTertiary}
          accessibilityLabel="Notes, optional" style={styles.notes} multiline maxLength={1000} />
      </Field>
      <Field label="Estimate">
        <View style={styles.between}>
          <Text style={styles.hint}>{task.estimateMin !== task.baseEstimateMin && edit.baseEstimateMin === task.baseEstimateMin ? `Planned as ${formatDuration(task.estimateMin)} from what you’ve learned` : 'Your guess; Parabolic adjusts it as it learns'}</Text>
          <Stepper label="Estimate" display={formatDuration(edit.baseEstimateMin)} onStep={step} />
        </View>
      </Field>
      <Field label="Due">
        <View style={styles.wrap}>
          {custom && <Chip label={formatDeadline(edit.deadline!, now, tz)} on onPress={() => undefined} />}
          {deadlines.map(d => <Chip key={d.key} label={d.label} on={edit.deadline === d.at} onPress={() => change({ deadline: d.at })} />)}
        </View>
      </Field>
      <Field label="Repeats">
        <View style={styles.wrap}>
          {repeats.map(r => <Chip key={r.label} label={r.label} on={sameRepeat(edit.repeat, r.value)} onPress={() => change(r.value ? { repeat: r.value, milestoneId: null } : { repeat: null })} />)}
        </View>
        {edit.repeat && <Text style={styles.hint}>When it’s done, the next one appears on its day.</Text>}
      </Field>
      <Field label="Effort">
        <Segmented label="Effort" value={edit.demand} options={DEMANDS} onChange={demand => change({ demand })} />
      </Field>
      <Field label="How much it matters">
        <Segmented label="How much it matters" value={importanceKey(edit.importance)} options={IMPORTANCE_OPTIONS} onChange={k => change({ importance: pickImportance(edit.importance, k) })} />
      </Field>
      {projects.length > 0 && (
        <Field label="Objective">
          <View style={styles.wrap}>
            {projects.map(p => <Chip key={p.id} label={p.name} on={edit.projectId === p.id} onPress={() => { if (p.id !== edit.projectId) change({ projectId: p.id, milestoneId: null }); }} />)}
          </View>
        </Field>
      )}
      {goals.length > 0 && (
        <Field label="Goal">
          {edit.repeat ? <Text style={styles.hint}>A repeating task can’t count toward a goal, because it never finishes.</Text> : (
            <View style={styles.wrap}>
              <Chip label="None" on={!goals.some(g => g.id === edit.milestoneId)} onPress={() => change({ milestoneId: null })} />
              {goals.map(g => <Chip key={g.id} label={g.title} on={edit.milestoneId === g.id} onPress={() => change({ milestoneId: g.id })} />)}
            </View>
          )}
        </Field>
      )}
      {options.length > 0 && (
        <Field label="Waiting on">
          <View style={styles.wrap}>
            {options.map(t => {
              const on = edit.dependsOn.includes(t.id);
              return <Chip key={t.id} label={t.title} on={on} onPress={() => change({ dependsOn: on ? edit.dependsOn.filter(x => x !== t.id) : [...edit.dependsOn, t.id] })} />;
            })}
          </View>
          <Text style={styles.hint}>It won’t be suggested until these are done.</Text>
        </Field>
      )}
    </Sheet>
  );
}

const sameRepeat = (a: Repeat | null, b: Repeat | null) => (a == null || b == null ? a === b : a.every === b.every && (a.every !== 'week' || a.weekday === b.weekday));

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <View style={{ gap: 8 }}><Text style={styles.label}>{label}</Text>{children}</View>;
}

const styles = StyleSheet.create({
  label: { color: paper.color.textSecondary, fontSize: 13, fontWeight: '700' },
  title: { color: paper.color.textPrimary, fontSize: 22, lineHeight: 28, fontWeight: '700', paddingVertical: 4, textAlignVertical: 'top' },
  notes: {
    minHeight: 72, paddingHorizontal: 16, paddingVertical: 12, borderRadius: paper.radius.md, backgroundColor: paper.color.surfaceSolid,
    color: paper.color.textPrimary, fontSize: 15, lineHeight: 21, textAlignVertical: 'top',
  },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  hint: { flex: 1, color: paper.color.textTertiary, fontSize: 13, lineHeight: 18 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
});
