import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Press } from '@/components/press';
import { Sheet } from '@/components/sheet';
import { FlowText } from '@/components/flow-number';
import Animated, { FadeIn } from 'react-native-reanimated';
import { openFocus, tapPoint } from '@/components/focus/open';
import { router, useLocalSearchParams } from 'expo-router';
import { dayDiff, formatDeadline, formatDuration, formatHM, repeatLabel, type Recommendation } from '@parabolic/shared';
import { blockersOf, proposeMove, rankNow, slotAt, slotsFor } from '@parabolic/scheduler';
import { ApproveButton } from '@/components/approve-button';
import { Button, Icon, T } from '@/design/primitives';
import { projectHue, radius } from '@/design/tokens';
import { haptic } from '@/design/motion';
import { useEngineInput } from '@/state/engine';
import { IMPORTANCE_OPTIONS, importanceKey } from '@/state/goals';
import { contributionLine } from '@/state/task-edit';
import { useStore } from '@/state/store';
import { paper } from '@/design/paper-tokens';

export default function TaskSheet() {
  const { id, later, at } = useLocalSearchParams<{ id: string; later?: string; at?: string }>();
  const input = useEngineInput();
  const task = input.tasks.find(t => t.id === id);
  const project = useStore(s => s.projects.find(p => p.id === task?.projectId));
  const decideRec = useStore(s => s.decideRecommendation);
  const toast = useStore(s => s.showToast);
  const toggleStep = useStore(s => s.toggleStep);
  const milestones = useStore(s => s.milestones);
  // Arriving from a timeline drag (`at`): the dragged time is already previewed, still awaiting approval.
  const [preview, setPreview] = useState<Recommendation | null>(() => {
    const slot = at && id ? slotAt(id, Number(at), input) : null;
    return slot && id ? proposeMove(id, slot, input) : null;
  });
  const tz = input.settings.timeZone;

  const ranked = useMemo(() => rankNow(input).ranked.find(r => r.task.id === id), [input, id]);
  const slots = useMemo(() => (task ? slotsFor(task.id, input) : []), [input, task]);

  if (!task) {
    return <View style={styles.body}><T v="heading">This task no longer exists.</T></View>;
  }
  const blockers = blockersOf(task, input.tasks);
  const unblocks = input.tasks.filter(t => t.status !== 'done' && t.dependsOn.includes(task.id));

  /** Applies the move; false when that time is no longer free. The sheet closes after the button's confirmed state. */
  const approve = (rec: Recommendation) => {
    try {
      decideRec(rec, 'approved');
      toast(`Moved to ${dayDiff(input.now, rec.proposedStart!, tz) ? 'tomorrow' : 'today'} ${formatHM(rec.proposedStart!, tz)}. Fixed events untouched.`, () => decideRec({ ...rec, decision: 'approved' }, 'undone'));
      return true;
    } catch (e) {
      haptic.warn();
      toast(e instanceof Error ? e.message : 'That time is no longer free.');
      return false;
    }
  };

  return (
    <Sheet tone="cobalt" contentStyle={styles.body}>
      <View style={styles.row}>
        <View style={[styles.dot, { backgroundColor: projectHue[task.projectId] ?? paper.color.textPrimary }]} />
        <T v="eyebrow" c={projectHue[task.projectId] ?? paper.color.textPrimary}>{project?.name ?? 'No objective'}</T>
      </View>
      <T v="title">{task.title}</T>
      {task.description ? <T v="callout" c={paper.color.textSecondary}>{task.description}</T> : null}

      {later ? (
        <Animated.View entering={FadeIn} style={{ gap: 10 }}>
          <T v="eyebrow" c={paper.color.textSecondary}>Not now · pick a time</T>
          <T v="callout" c={paper.color.textSecondary}>It needs {formatDuration(task.estimateMin)}. These openings fit it without touching a fixed commitment. Nothing changes until you approve.</T>
          {slots.map(s => {
            const rec = proposeMove(task.id, s, input)!;
            const on = preview?.id === rec.id;
            return (
              <Press key={s.start} accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => { haptic.tick(); setPreview(rec); }}
                style={[styles.slot, on && { borderColor: paper.color.eventOutline, backgroundColor: paper.color.surfaceChip }]}>
                <Icon n="calendar" s={16} />
                <View style={{ flex: 1 }}>
                  <FlowText value={`${dayDiff(input.now, s.start, tz) ? 'Tomorrow' : 'Today'} ${formatHM(s.start, tz)}–${formatHM(rec.proposedEnd!, tz)}`} style={{ color: paper.color.textPrimary, fontSize: 15, lineHeight: 21, fontWeight: '400' }} />
                  <FlowText value={`${formatDuration(s.freeMin)} free · capacity ${rec.inputs.capacity} then`} style={{ color: paper.color.textSecondary, fontSize: 13, lineHeight: 16 }} />
                </View>
                <Icon n={on ? 'check' : 'right'} s={16} c={on ? paper.color.textPrimary : paper.color.textTertiary} />
              </Press>
            );
          })}
          {!slots.length && <T v="callout" c={paper.color.textSecondary}>No opening fits it before tomorrow evening. Break it into steps or shorten the estimate.</T>}
          {preview && (
            <Animated.View entering={FadeIn} style={styles.preview}>
              <T v="eyebrow" c={paper.color.textPrimary}>Preview</T>
              <T v="callout">{preview.reason}</T>
              <ApproveButton onApprove={() => approve(preview)} onDone={() => router.back()} />
            </Animated.View>
          )}
          <Button kind="secondary" label="Snooze for 1 hour instead" onPress={() => { useStore.getState().snooze(task.id, 60); router.back(); }} />
        </Animated.View>
      ) : (
        <>
          <View style={styles.grid}>
            <Cell label="Estimate" value={`${formatDuration(task.estimateMin)}${task.estimateMin !== task.baseEstimateMin ? ` (was ${task.baseEstimateMin})` : ''}`} />
            <Cell label="Due" value={task.deadline != null ? formatDeadline(task.deadline, input.now, tz) : '—'} />
            <Cell label="Demand" value={{ low: 'Light', medium: 'Moderate', high: 'Deep focus' }[task.demand]} />
            <Cell label="Matters" value={IMPORTANCE_OPTIONS.find(o => o.value === importanceKey(task.importance))?.label ?? '—'} />
            {task.repeat && <Cell label="Repeats" value={repeatLabel(task.repeat).replace(/^every/, 'Every')} />}
            <Cell label="Status" value={{ todo: 'To do', in_progress: 'In progress', done: 'Done', archived: 'Archived' }[task.status]} />
          </View>
          <View style={styles.row}>
            <Icon n="target" s={15} c={paper.color.textSecondary} />
            <T v="callout" c={paper.color.textSecondary} style={{ flex: 1 }}><T v="callout" style={{ fontWeight: '700' }}>{project?.goal}. </T>{contributionLine(task, milestones)}</T>
          </View>
          {task.doneWhen ? (
            <View style={styles.row}>
              <Icon n="check" s={15} c={paper.color.textSecondary} />
              <T v="callout" c={paper.color.textSecondary} style={{ flex: 1 }}><T v="callout" style={{ fontWeight: '700' }}>Done when: </T>{task.doneWhen}</T>
            </View>
          ) : null}
          {blockers.map(b => <T key={b.id} v="caption" c={paper.color.textSecondary}>Waiting on “{b.title}”</T>)}
          {unblocks.map(b => <T key={b.id} v="caption" c={paper.color.textSecondary}>Unblocks “{b.title}”</T>)}

          {task.steps.length > 0 && (
            <View style={{ gap: 2 }}>
              <T v="eyebrow" c={paper.color.textSecondary}>Steps</T>
              {task.steps.map(s => (
                <Press key={s.id} accessibilityRole="checkbox" accessibilityState={{ checked: s.done }} onPress={() => { haptic.tick(); toggleStep(task.id, s.id); }} style={styles.step}>
                  <View style={[styles.box, s.done && { backgroundColor: paper.color.textPrimary, borderColor: paper.color.textPrimary }]}>{s.done && <Icon n="check" s={12} c={paper.color.bg} />}</View>
                  <T v="callout" c={s.done ? paper.color.textTertiary : paper.color.textPrimary}>{s.text}</T>
                </Press>
              ))}
            </View>
          )}

          {ranked && (
            <View style={styles.breakdown}>
              <View style={[styles.row, { justifyContent: 'space-between' }]}>
                <T v="eyebrow" c={paper.color.textSecondary}>How the score is built</T>
                <T v="mono">{ranked.score}/100</T>
              </View>
              {ranked.factors.map(f => (
                <View key={f.key} style={styles.factor}>
                  <T v="caption" c={paper.color.textSecondary} style={{ flex: 1 }}>{f.label}</T>
                  <View style={styles.bar}><View style={[styles.barFill, { width: `${(f.points / f.weight) * 100}%` }]} /></View>
                  <T v="mono" style={{ width: 56, textAlign: 'right', fontSize: 13 }}>{f.points.toFixed(1)}<T v="mono" c={paper.color.textTertiary} style={{ fontSize: 11 }}>/{f.weight}</T></T>
                </View>
              ))}
              <T v="caption" c={paper.color.textTertiary}>Weighted sum of seven factors at capacity {input.capacity.at(input.now).value}. Nothing is random.</T>
            </View>
          )}

          {task.status !== 'done' && !blockers.length && (
            <View style={{ gap: 8 }}>
              <Button label="Start focus" icon="play" onPress={e => { const at = tapPoint(e); router.back(); openFocus(task.id, at); }} />
              <Button kind="secondary" label="Move to a later time" onPress={() => router.setParams({ later: '1' })} />
            </View>
          )}
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button kind="secondary" label="Edit" style={{ flex: 1 }} onPress={() => router.push({ pathname: '/task-edit', params: { id: task.id } })} />
            <Button kind="danger" label="Delete" style={{ flex: 1 }} onPress={() => { useStore.getState().deleteTask(task.id); router.back(); }} />
          </View>
        </>
      )}
    </Sheet>
  );
}

function Cell({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.cell}>
      <T v="eyebrow" c={paper.color.textTertiary} style={{ fontSize: 11 }}>{label}</T>
      <T v="callout">{value}</T>
    </View>
  );
}

const styles = StyleSheet.create({
  body: { gap: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', borderRadius: radius.lg, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth, borderColor: paper.color.surfaceChip },
  cell: { width: '50%', padding: 12, gap: 3, backgroundColor: paper.color.menu, borderWidth: StyleSheet.hairlineWidth, borderColor: paper.color.surfaceChip },
  step: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: paper.color.surfaceChip },
  box: { width: 20, height: 20, borderRadius: 6, borderWidth: 1.5, borderColor: paper.color.surfaceSelected, alignItems: 'center', justifyContent: 'center' },
  breakdown: { backgroundColor: paper.color.bg, borderRadius: radius.lg + 1, borderWidth: 1, borderColor: paper.color.surfaceChip, padding: 14, gap: 9 },
  factor: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  bar: { width: 70, height: 4, borderRadius: 2, backgroundColor: paper.color.raised, overflow: 'hidden' },
  barFill: { height: 4, backgroundColor: paper.color.textPrimary, borderRadius: 2 },
  slot: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: radius.lg, backgroundColor: paper.color.menu, borderWidth: 1, borderColor: paper.color.surfaceChip },
  preview: { gap: 10, padding: 14, borderRadius: radius.lg, borderWidth: 1, borderColor: paper.color.eventOutline },
});
