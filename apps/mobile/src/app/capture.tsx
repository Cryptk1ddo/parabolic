import { useMemo, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { addDays, atMinuteOfDay, dayDiff, formatHM, startOfDay, type Demand, type Task, type WorkKind } from '@parabolic/shared';
import { rankNow } from '@parabolic/scheduler';
import { Press } from '@/components/press';
import { Sheet } from '@/components/sheet';
import { Chip, Icon, Segmented, T } from '@/design/primitives';
import { projectHue } from '@/design/tokens';
import { haptic } from '@/design/motion';
import { paper } from '@/design/paper-tokens';
import { DEFAULT_ESTIMATE_MIN, captureOptions, parseCapture, readBack } from '@/state/capture';
import { useEngineInput } from '@/state/engine';
import { DEFAULT_IMPORTANCE, IMPORTANCE_OPTIONS, importanceKey, pickImportance } from '@/state/goals';
import { useStore } from '@/state/store';
import { countsToward } from '@/state/task-edit';
import { UNDO_NOTE } from '@/state/voice-action';

const EXAMPLES = [
  { text: 'Call the dentist, 15 min', note: 'A length is read as the estimate.' },
  { text: 'Send the report by Friday', note: 'A date is read as the deadline.' },
  { text: 'Buy milk', note: 'No details is fine. Parabolic suggests a time.' },
];
const LENGTHS = [10, 15, 25, 30, 45, 60, 90, 120, 180];
/** Where a task goes before any objective exists. Not a stored objective; screens show "No objective". */
const INBOX = 'inbox';
type DeadlineKey = 'none' | 'today' | 'tomorrow' | 'week';

/**
 * Capture: write the task as a sentence. Parabolic says how it read it, and offers times with a reason for each.
 * Nothing is placed until Add; "Edit" opens the few fields the sentence cannot carry.
 */
export default function Capture() {
  const projects = useStore(s => s.projects);
  const milestones = useStore(s => s.milestones);
  const addTask = useStore(s => s.addTask);
  const removeTask = useStore(s => s.removeTask);
  const toast = useStore(s => s.showToast);
  const input = useEngineInput();
  const { title: titleParam, at, milestoneId, check } = useLocalSearchParams<{ title?: string; at?: string; milestoneId?: string; check?: string }>();
  // Opened from a goal: the task counts toward it while it is open.
  const goal = milestones.find(m => m.id === milestoneId && m.status === 'open');
  const tapped = at != null && Number.isFinite(Number(at)) ? Number(at) : undefined;
  const tz = input.settings.timeZone;

  const [text, setText] = useState(titleParam ?? '');
  const [editing, setEditing] = useState(false);
  const [choice, setChoice] = useState(0); // index into the options; options.length means "no time"
  const [error, setError] = useState('');
  const [over, setOver] = useState<{ minutes?: number; demand?: Demand; projectId?: string; deadline?: DeadlineKey; importance?: number }>({});

  const parsed = useMemo(() => parseCapture(text, { now: input.now, tz }), [text, input.now, tz]);
  // A time tapped on the Timeline wins; else the day or time written in the sentence; else now.
  const near = tapped ?? (parsed.when == null ? undefined : parsed.whenHasTime ? parsed.when : atMinuteOfDay(parsed.when, input.settings.workdayStart, tz));
  const minutes = over.minutes ?? parsed.minutes ?? DEFAULT_ESTIMATE_MIN;
  const deadline = useMemo(() => {
    if (over.deadline == null) return { at: parsed.deadline, label: parsed.deadlineLabel };
    if (over.deadline === 'none') return { at: null, label: null };
    const days = over.deadline === 'today' ? 0 : over.deadline === 'tomorrow' ? 1 : 6;
    return { at: atMinuteOfDay(addDays(startOfDay(input.now, tz), days, tz), 18 * 60, tz), label: over.deadline === 'week' ? 'this week' : over.deadline };
  }, [over.deadline, parsed.deadline, parsed.deadlineLabel, input.now, tz]);
  const typed = parsed.title.length >= 3;
  const placed = useMemo(
    () => (typed ? captureOptions({ minutes, deadline: deadline.at, deadlineLabel: deadline.label, near, events: input.events, tasks: input.tasks, settings: input.settings, now: input.now }) : null),
    [typed, minutes, deadline.at, deadline.label, near, input.events, input.tasks, input.settings, input.now],
  );
  const selected = placed ? Math.min(choice, placed.options.length) : 0;
  // The project last worked on, else the first one; with no projects yet the task goes to the inbox.
  const defaultProject = projects.find(p => p.id === input.lastProjectId)?.id ?? projects[0]?.id ?? INBOX;
  // What a task gets when the person says nothing about how much it matters.
  const chosenProject = over.projectId ?? goal?.projectId ?? defaultProject;
  // Another objective, or a repeat that never finishes, leaves the goal off.
  const goalOff = !goal ? null : parsed.repeat ? 'a repeating task never finishes'
    : chosenProject !== goal.projectId ? `it belongs to ${projects.find(p => p.id === goal.projectId)?.name ?? 'another objective'}` : null;
  const importance = over.importance ?? DEFAULT_IMPORTANCE;
  const set = (t: string) => { setText(t); setError(''); setChoice(0); };

  const add = () => {
    if (!typed || !placed) { setError('Give it a short title, for example “Draft the pricing page”.'); haptic.warn(); return; }
    const slot = placed.options[selected];
    const now = input.now;
    const projectId = chosenProject;
    const demand: Demand = over.demand ?? 'medium';
    const kind: WorkKind = demand === 'low' ? 'admin' : 'deep';
    const task: Task = {
      // `now` moves only every five minutes, so it does not tell two tasks apart.
      id: `c${now}-${Math.random().toString(36).slice(2, 10)}`, title: parsed.title, projectId, importance,
      urgency: deadline.at ? 60 : 40, estimateMin: minutes, baseEstimateMin: minutes, demand, kind, deadline: deadline.at ?? undefined, dependsOn: [], status: 'todo',
      firstStep: 'Spend the first five minutes defining what “done” looks like.', contribution: 'Not linked to a goal.', steps: [], skipCount: 0,
      createdAt: now, updatedAt: now, scheduledAt: slot?.start, ...(parsed.repeat ? { repeat: parsed.repeat } : {}),
      ...(goal && !goalOff ? { milestoneId: goal.id, contribution: countsToward(goal.title) } : {}),
    };
    addTask(task);
    haptic.success();
    // The store may have given it another id; this is the task as it was stored.
    const added = useStore.getState().tasks[0];
    // Undo takes away only the task just added, and only while it is as it was added.
    const undo = () => {
      const s = useStore.getState();
      const current = s.tasks.find(t => t.id === added?.id);
      if (!current) return;
      if (current !== added || s.activeFocus?.taskId === current.id) { toast(UNDO_NOTE.kept); return; }
      removeTask(current.id);
    };
    if (slot) { toast(`Added at ${formatHM(slot.start, tz)} to ${formatHM(slot.end, tz)}.`, undo); router.back(); return; }
    const pos = rankNow({ ...input, tasks: [task, ...input.tasks] }).ranked.findIndex(r => r.task.id === task.id);
    toast(pos >= 0 ? `Added. It ranks #${pos + 1} in your feed right now.` : 'Added to your queue.', undo);
    router.back();
  };

  const slot = placed?.options[selected];
  const dayWord = (t: number) => { const d = dayDiff(input.now, t, tz); return d === 0 ? 'today' : d === 1 ? 'tomorrow' : 'the plan'; };
  const footer = { label: !typed ? 'Add task' : slot ? `Add to ${dayWord(slot.start)}, ${formatHM(slot.start, tz)}` : 'Add to queue', onPress: add, disabled: !typed };

  return (
    <Sheet tone="cobalt" footer={footer} contentStyle={styles.body}>
        <TextInput value={text} onChangeText={set} autoFocus multiline placeholder="What needs doing?" placeholderTextColor={paper.color.textTertiary}
          style={styles.input} accessibilityLabel="Task" blurOnSubmit returnKeyType="done" submitBehavior="blurAndSubmit" />
        {check === '1' && text === titleParam && <T v="caption" c={paper.color.accentYellow} style={styles.check}>Check this text</T>}
        {goal && (
          <Text style={styles.sub} accessibilityLiveRegion="polite">{goalOff ? `Not counting toward ${goal.title}: ${goalOff}.` : `Counts toward ${goal.title}`}</Text>
        )}

        {!typed ? (
          <View>
            <Text style={styles.h}>You can write it like this</Text>
            {EXAMPLES.map((e, i) => (
              <Press key={e.text} to={0.98} accessibilityRole="button" accessibilityLabel={`Use the example: ${e.text}`} onPress={() => { haptic.tick(); set(e.text); }}
                style={[styles.example, i === EXAMPLES.length - 1 && styles.exampleLast]}>
                <Text style={styles.exampleTitle}>{e.text}</Text>
                <Text style={styles.sub}>{e.note}</Text>
              </Press>
            ))}
          </View>
        ) : (
          <>
            <Text style={styles.readBack} accessibilityLiveRegion="polite">
              {readBack({ minutes: over.minutes ?? parsed.minutes, deadlineLabel: deadline.label, call: parsed.call, whenLabel: tapped == null ? parsed.whenLabel : null, repeat: parsed.repeat }).map((p, i) => <Text key={i} style={p.strong && styles.strong}>{p.text}</Text>)}
            </Text>
            <Press to={0.94} accessibilityRole="button" accessibilityLabel={editing ? 'Done editing' : 'Edit length, effort, how much it matters, deadline and objective'} accessibilityState={{ expanded: editing }}
              onPress={() => { haptic.tick(); setEditing(e => !e); }} style={styles.editBtn}>
              <Text style={styles.edit}>{editing ? 'Done' : 'Edit'}</Text>
            </Press>

            {editing && (
              <View style={styles.editor}>
                <Field label="Length">
                  <View style={styles.wrap}>{LENGTHS.map(m => <Chip key={m} label={m >= 60 && m % 60 === 0 ? `${m / 60}h` : String(m)} on={minutes === m} onPress={() => { setOver(o => ({ ...o, minutes: m })); setChoice(0); }} />)}</View>
                </Field>
                <Field label="Effort">
                  <Segmented label="Effort" value={over.demand ?? 'medium'} onChange={d => setOver(o => ({ ...o, demand: d }))} options={[{ value: 'low', label: 'Light' }, { value: 'medium', label: 'Moderate' }, { value: 'high', label: 'Deep' }]} />
                </Field>
                <Field label="How much it matters">
                  <Segmented label="How much it matters" value={importanceKey(importance)} options={IMPORTANCE_OPTIONS} onChange={k => setOver(o => ({ ...o, importance: pickImportance(importance, k) }))} />
                </Field>
                <Field label="Deadline">
                  <View style={styles.wrap}>
                    {(['none', 'today', 'tomorrow', 'week'] as const).map(d => (
                      <Chip key={d} label={{ none: 'None', today: 'Today', tomorrow: 'Tomorrow', week: 'This week' }[d]}
                        on={(over.deadline ?? (parsed.deadline ? undefined : 'none')) === d} onPress={() => { setOver(o => ({ ...o, deadline: d })); setChoice(0); }} />
                    ))}
                  </View>
                </Field>
                <Field label="Objective">
                  {projects.length > 0 ? (
                    <View style={styles.wrap}>
                      {projects.map(p => <Chip key={p.id} label={p.name.replace(' Performance', '').replace(' Learning', '')} dot={projectHue[p.id]} on={chosenProject === p.id} onPress={() => setOver(o => ({ ...o, projectId: p.id }))} />)}
                    </View>
                  ) : <Text style={styles.sub}>No objective</Text>}
                </Field>
              </View>
            )}

            {placed && (
              <View>
                <Text style={styles.h}>{placed.heading}</Text>
                {placed.options.map((o, i) => <Option key={o.start} on={selected === i} lane={formatHM(o.start, tz)} day={dayWord(o.start)} title={`${minutes} min`} reason={o.reason} onPress={() => { haptic.tick(); setChoice(i); }} />)}
                <Option on={selected === placed.options.length} lane="Later" title="Don’t place it yet" reason="It joins your queue and ranks with everything else." last onPress={() => { haptic.tick(); setChoice(placed.options.length); }} />
              </View>
            )}
          </>
        )}
        {error ? <Text style={styles.error} accessibilityRole="alert">{error}</Text> : null}
    </Sheet>
  );
}

function Option({ on, lane, day, title, reason, onPress, last }: { on: boolean; lane: string; day?: string; title: string; reason: string; onPress(): void; last?: boolean }) {
  return (
    <Press to={0.98} accessibilityRole="radio" accessibilityState={{ selected: on }} accessibilityLabel={`${day ? `${day} ` : ''}${lane}, ${title}. ${reason}`} onPress={onPress} style={[styles.option, last && styles.exampleLast]}>
      <View style={styles.lane}>
        <Text style={[styles.laneTime, !day && { color: paper.color.textTertiary }]}>{lane}</Text>
        {day ? <Text style={styles.laneDay}>{day[0]!.toUpperCase() + day.slice(1)}</Text> : null}
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.exampleTitle}>{title}</Text>
        <Text style={styles.sub}>{reason}</Text>
      </View>
      <View style={[styles.radio, on && styles.radioOn]}>{on && <Icon n="check" s={14} c={paper.color.bg} w={3} />}</View>
    </Press>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <View style={{ gap: 8 }}><Text style={styles.fieldLabel}>{label}</Text>{children}</View>;
}

const styles = StyleSheet.create({
  body: { gap: 18 },
  check: { marginTop: -12 },
  input: { color: paper.color.textPrimary, fontSize: 30, lineHeight: 36, fontWeight: '700', letterSpacing: -0.9, minHeight: 80, paddingTop: 6, textAlignVertical: 'top' },
  readBack: { color: paper.color.textSecondary, fontSize: 17, lineHeight: 24 },
  strong: { color: paper.color.textPrimary, fontWeight: '700' },
  edit: { color: paper.color.accentCobalt, fontSize: 17, fontWeight: '700' },
  editBtn: { alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center', marginTop: -14 },
  h: { color: paper.color.textPrimary, fontSize: 20, lineHeight: 26, fontWeight: '800', letterSpacing: -0.4, paddingBottom: 6 },
  example: { paddingVertical: 13, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: paper.color.surfaceChip, minHeight: 56 },
  exampleLast: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: paper.color.surfaceChip },
  exampleTitle: { color: paper.color.textPrimary, fontSize: 17, lineHeight: 21, fontWeight: '700' },
  sub: { color: paper.color.textSecondary, fontSize: 15, lineHeight: 18 },
  option: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 70, paddingVertical: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: paper.color.surfaceChip },
  lane: { width: 58 },
  laneTime: { color: paper.color.textPrimary, fontSize: 17, lineHeight: 22, fontWeight: '800', fontVariant: ['tabular-nums'] },
  laneDay: { color: paper.color.textSecondary, fontSize: 13, lineHeight: 16 },
  radio: { width: 24, height: 24, borderRadius: 999, borderWidth: 2, borderColor: paper.color.eventOutline, alignItems: 'center', justifyContent: 'center' },
  radioOn: { backgroundColor: paper.color.accentCobalt, borderColor: paper.color.accentCobalt },
  editor: { gap: 14, padding: 14, borderRadius: paper.radius.md, backgroundColor: paper.color.menu },
  fieldLabel: { color: paper.color.textSecondary, fontSize: 13 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  error: { color: paper.color.danger, fontSize: 15, lineHeight: 19 },
});
