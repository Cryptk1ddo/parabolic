import { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { addDays, atMinuteOfDay, dayDiff, formatHM, minuteOfDay, MINUTE, type Demand, type Task, type WorkKind } from '@parabolic/shared';
import { nearestSlots, placementConflicts, rankNow, type Interval } from '@parabolic/scheduler';
import { Stepper } from '@/components/profile/kit';
import { paper } from '@/design/paper-tokens';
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
  const removeTask = useStore(s => s.removeTask);
  const addEvent = useStore(s => s.addEvent);
  const removeEvent = useStore(s => s.removeEvent);
  const [isBlock, setIsBlock] = useState(false);
  const toast = useStore(s => s.showToast);
  const input = useEngineInput();
  const { title: titleParam } = useLocalSearchParams<{ title?: string }>();
  const [title, setTitle] = useState(titleParam ?? '');
  const [projectId, setProjectId] = useState('parabolic');
  const [minutes, setMinutes] = useState(30);
  const [demand, setDemand] = useState<Demand>('medium');
  const { at } = useLocalSearchParams<{ at?: string }>();
  const wanted = at != null && Number.isFinite(Number(at)) ? Number(at) : undefined;
  const [when, setWhen] = useState<'today' | 'tomorrow'>(() => (wanted != null && dayDiff(input.now, wanted, input.settings.timeZone) >= 1 ? 'tomorrow' : 'today'));
  const [deadline, setDeadline] = useState<'none' | 'today' | 'tomorrow' | 'week'>('none');
  const [error, setError] = useState('');
  const tz = input.settings.timeZone;

  // "At a time": a time chosen by hand, checked against fixed events and tasks already placed.
  const [timedChoice, setTimed] = useState(wanted != null);
  const timed = timedChoice || isBlock; // a time block is always at a time
  const [startMin, setStartMin] = useState(() => (wanted != null ? minuteOfDay(wanted, tz) : Math.min(23 * 60 + 45, Math.ceil((minuteOfDay(input.now, tz) + 15) / 15) * 15)));
  const startAt = atMinuteOfDay(when === 'today' ? input.now : addDays(input.now, 1, tz), startMin, tz);
  const conflicts = useMemo(() => (timed ? placementConflicts(startAt, minutes, input.events, input.tasks) : []), [timed, startAt, minutes, input.events, input.tasks]);
  const slots = useMemo(
    () => (conflicts.length ? nearestSlots(startAt, minutes, input.events, input.tasks, input.settings, input.now) : []),
    [conflicts, startAt, minutes, input.events, input.tasks, input.settings, input.now],
  );
  const start = startAt;
  const past = timed && start < input.now - MINUTE;
  const blocked = timed && (conflicts.length > 0 || past);
  const hm = (t: number) => formatHM(t, tz);
  const pick = (sl: Interval) => { haptic.tick(); setWhen(dayDiff(input.now, sl.start, tz) >= 1 ? 'tomorrow' : 'today'); setStartMin(minuteOfDay(sl.start, tz)); };

  const save = () => {
    if (blocked) {
      setError(past ? 'That time has passed. Pick a later one.' : 'That time is taken. Pick a free slot below.');
      haptic.warn();
      return;
    }
    if (isBlock && title.trim().length >= 3) {
      const id = `b${input.now}${title.length}`;
      addEvent({ id, title: title.trim(), start, end: start + minutes * MINUTE, source: 'parabolic', kind: 'other' });
      haptic.success();
      toast(`Time block added, ${hm(start)} – ${hm(start + minutes * MINUTE)}.`, () => removeEvent(id));
      router.back();
      return;
    }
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
      snoozedUntil: !timed && when === 'tomorrow' ? atMinuteOfDay(addDays(now, 1, tz), input.settings.workdayStart, tz) : undefined,
      scheduledAt: timed ? start : undefined,
    };
    addTask(task);
    if (timed) {
      haptic.success();
      toast(`Added at ${hm(start)} – ${hm(start + minutes * MINUTE)}.`, () => removeTask(task.id));
      router.back();
      return;
    }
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
      <Segmented label="Type" value={isBlock ? 'block' : 'task'} onChange={v => setIsBlock(v === 'block')} options={[{ value: 'task', label: 'Task' }, { value: 'block', label: 'Time block' }]} />
      {isBlock && <T v="caption" c={color.textSecondary}>A time block reserves time inside Parabolic. Your calendar is never changed.</T>}
      {!isBlock && <Field label="Project">
        <View style={styles.wrap}>
          {projects.map(p => <Chip key={p.id} label={p.name.replace(' Performance', '').replace(' Learning', '')} dot={projectHue[p.id]} on={projectId === p.id} onPress={() => setProjectId(p.id)} />)}
        </View>
      </Field>}
      <Field label={`Duration · ${minutes} min`}>
        <View style={styles.wrap}>{[10, 15, 25, 30, 45, 60, 90].map(m => <Chip key={m} label={String(m)} on={minutes === m} onPress={() => setMinutes(m)} />)}</View>
      </Field>
      {!isBlock && <Field label="Effort">
        <Segmented label="Effort" value={demand} onChange={setDemand} options={[{ value: 'low', label: 'Light' }, { value: 'medium', label: 'Moderate' }, { value: 'high', label: 'Deep' }]} />
      </Field>}
      {!isBlock && <Field label="Start">
        <Segmented label="Start" value={timed ? 'timed' : 'any'} onChange={v => setTimed(v === 'timed')}
          options={[{ value: 'any', label: 'Anytime' }, { value: 'timed', label: 'At a time' }]} />
      </Field>}
      <Field label={timed ? 'Day' : 'When'}>
        <Segmented label="Day" value={when} onChange={setWhen} options={[{ value: 'today', label: 'Today' }, { value: 'tomorrow', label: 'Tomorrow' }]} />
      </Field>
      {timed && (
        <View style={styles.timeRow}>
          <T v="body" style={{ fontWeight: '700' }}>Starts at</T>
          <Stepper label="Start time" display={hm(startAt)} onStep={d => setStartMin(m => Math.max(0, Math.min(23 * 60 + 45, m + d * 15)))} />
        </View>
      )}
      {timed && conflicts.length > 0 && (
        <View style={styles.conflict} accessibilityRole="alert">
          <T v="eyebrow" c={paper.color.accentYellow}>That time is taken</T>
          <T v="callout">{minutes} min at {hm(startAt)} overlaps {conflicts[0]!.label}{conflicts[0]!.kind === 'event' ? ' (calendar, never moved)' : ''}.</T>
          {slots.length > 0 ? (
            <View style={styles.wrap}>
              {slots.map(sl => <Chip key={sl.start} label={`${hm(sl.start)}${dayDiff(input.now, sl.start, tz) > 0 ? ' · ' + (dayDiff(input.now, sl.start, tz) === 1 ? 'tomorrow' : 'later') : ''}`} on={false} onPress={() => pick(sl)} />)}
            </View>
          ) : (
            <T v="caption" c={color.textSecondary}>No free slot of {minutes} min in the next three days. Add it without a time instead.</T>
          )}
        </View>
      )}
      {!isBlock && <Field label="Deadline">
        <View style={styles.wrap}>
          {(['none', 'today', 'tomorrow', 'week'] as const).map(d => <Chip key={d} label={{ none: 'None', today: 'Today', tomorrow: 'Tomorrow', week: 'This week' }[d]} on={deadline === d} onPress={() => setDeadline(d)} />)}
        </View>
      </Field>}
      <Button label={timed ? (blocked ? (past ? 'Pick a later time' : 'Pick a free time') : `${isBlock ? 'Add block at' : 'Add at'} ${hm(start)}`) : isBlock ? 'Add time block' : 'Add to queue'} disabled={blocked} onPress={save} />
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
  timeRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  conflict: { gap: 8, borderRadius: radius.lg, borderWidth: 1, borderColor: paper.color.accentYellow, backgroundColor: paper.color.priorityFill, padding: 14 },
});
