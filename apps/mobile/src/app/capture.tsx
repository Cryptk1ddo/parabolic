import { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { addDays, atMinuteOfDay, formatHM, startOfDay, type Demand, type Task, type WorkKind } from '@parabolic/shared';
import { rankNow } from '@parabolic/scheduler';
import { Press } from '@/components/press';
import { Chip, Segmented } from '@/design/primitives';
import { projectHue } from '@/design/tokens';
import { haptic } from '@/design/motion';
import { paper } from '@/design/paper-tokens';
import { DEFAULT_ESTIMATE_MIN, captureOptions, parseCapture, readBack } from '@/state/capture';
import { useEngineInput } from '@/state/engine';
import { useStore } from '@/state/store';

const EXAMPLES = [
  { text: 'Call the dentist, 15 min', note: 'A length is read as the estimate.' },
  { text: 'Send the report by Friday', note: 'A date is read as the deadline.' },
  { text: 'Buy milk', note: 'No details is fine. Parabolic suggests a time.' },
];
const LENGTHS = [10, 15, 25, 30, 45, 60, 90, 120, 180];
type DeadlineKey = 'none' | 'today' | 'tomorrow' | 'week';

/**
 * Capture: write the task as a sentence. Parabolic says how it read it, and offers times with a reason for each.
 * Nothing is placed until Add; "Edit" opens the few fields the sentence cannot carry.
 */
export default function Capture() {
  const projects = useStore(s => s.projects);
  const addTask = useStore(s => s.addTask);
  const removeTask = useStore(s => s.removeTask);
  const toast = useStore(s => s.showToast);
  const input = useEngineInput();
  const { title: titleParam, at } = useLocalSearchParams<{ title?: string; at?: string }>();
  const near = at != null && Number.isFinite(Number(at)) ? Number(at) : undefined;
  const tz = input.settings.timeZone;

  const [text, setText] = useState(titleParam ?? '');
  const [editing, setEditing] = useState(false);
  const [choice, setChoice] = useState(0); // index into the options; options.length means "no time"
  const [error, setError] = useState('');
  const [over, setOver] = useState<{ minutes?: number; demand?: Demand; projectId?: string; deadline?: DeadlineKey }>({});

  const parsed = useMemo(() => parseCapture(text, { now: input.now, tz }), [text, input.now, tz]);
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
  const set = (t: string) => { setText(t); setError(''); setChoice(0); };

  const add = () => {
    if (!typed || !placed) { setError('Give it a short title, for example “Draft the pricing page”.'); haptic.warn(); return; }
    const slot = placed.options[selected];
    const now = input.now;
    const projectId = over.projectId ?? 'parabolic';
    const demand: Demand = over.demand ?? 'medium';
    const kind: WorkKind = projectId === 'physical' ? 'physical' : demand === 'low' ? 'admin' : 'deep';
    const task: Task = {
      id: `c${now}${Math.round(parsed.title.length * 7919)}`, title: parsed.title, projectId, importance: projectId === 'studio' || projectId === 'parabolic' ? 70 : 60,
      urgency: deadline.at ? 60 : 40, estimateMin: minutes, baseEstimateMin: minutes, demand, kind, deadline: deadline.at ?? undefined, dependsOn: [], status: 'todo',
      firstStep: 'Spend the first five minutes defining what “done” looks like.', contribution: 'Captured by you; not yet linked to a milestone.', steps: [], skipCount: 0,
      createdAt: now, updatedAt: now, scheduledAt: slot?.start,
    };
    addTask(task);
    haptic.success();
    if (slot) { toast(`Added at ${formatHM(slot.start, tz)} to ${formatHM(slot.end, tz)}.`, () => removeTask(task.id)); router.back(); return; }
    const pos = rankNow({ ...input, tasks: [task, ...input.tasks] }).ranked.findIndex(r => r.task.id === task.id);
    toast(pos >= 0 ? `Added. It ranks #${pos + 1} in your feed right now.` : 'Added to your queue.');
    router.back();
  };

  return (
    <View style={styles.screen}>
      <View style={styles.top}>
        <Press to={0.94} accessibilityRole="button" accessibilityLabel="Cancel" onPress={() => { haptic.tick(); router.back(); }} style={styles.topBtn}><Text style={styles.cancel}>Cancel</Text></Press>
        <Press to={0.94} accessibilityRole="button" accessibilityLabel="Add task" accessibilityState={{ disabled: !typed }} onPress={add} style={[styles.primary, !typed && { opacity: 0.4 }]}>
          <Text style={styles.primaryText}>Add</Text>
        </Press>
      </View>

      <ScrollView keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        <TextInput value={text} onChangeText={set} autoFocus multiline placeholder="What needs doing?" placeholderTextColor={paper.color.textTertiary}
          style={styles.input} accessibilityLabel="Task" blurOnSubmit returnKeyType="done" submitBehavior="blurAndSubmit" />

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
              {readBack({ minutes: over.minutes ?? parsed.minutes, deadlineLabel: deadline.label, call: parsed.call }).map((p, i) => <Text key={i} style={p.strong && styles.strong}>{p.text}</Text>)}
            </Text>
            <Press to={0.94} accessibilityRole="button" accessibilityLabel={editing ? 'Done editing' : 'Edit length, effort, deadline and project'} accessibilityState={{ expanded: editing }}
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
                <Field label="Deadline">
                  <View style={styles.wrap}>
                    {(['none', 'today', 'tomorrow', 'week'] as const).map(d => (
                      <Chip key={d} label={{ none: 'None', today: 'Today', tomorrow: 'Tomorrow', week: 'This week' }[d]}
                        on={(over.deadline ?? (parsed.deadline ? undefined : 'none')) === d} onPress={() => { setOver(o => ({ ...o, deadline: d })); setChoice(0); }} />
                    ))}
                  </View>
                </Field>
                <Field label="Project">
                  <View style={styles.wrap}>
                    {projects.map(p => <Chip key={p.id} label={p.name.replace(' Performance', '').replace(' Learning', '')} dot={projectHue[p.id]} on={(over.projectId ?? 'parabolic') === p.id} onPress={() => setOver(o => ({ ...o, projectId: p.id }))} />)}
                  </View>
                </Field>
              </View>
            )}

            {placed && (
              <View>
                <Text style={styles.h}>{placed.heading}</Text>
                {placed.options.map((o, i) => <Option key={o.start} on={selected === i} title={o.title} reason={o.reason} onPress={() => { haptic.tick(); setChoice(i); }} />)}
                <Option on={selected === placed.options.length} title="Don’t place it yet" reason="It joins your queue and ranks with everything else." last onPress={() => { haptic.tick(); setChoice(placed.options.length); }} />
              </View>
            )}
          </>
        )}
        {error ? <Text style={styles.error} accessibilityRole="alert">{error}</Text> : null}
      </ScrollView>
    </View>
  );
}

function Option({ on, title, reason, onPress, last }: { on: boolean; title: string; reason: string; onPress(): void; last?: boolean }) {
  return (
    <Press to={0.98} accessibilityRole="radio" accessibilityState={{ selected: on }} accessibilityLabel={`${title}. ${reason}`} onPress={onPress} style={[styles.option, last && styles.exampleLast]}>
      <View style={[styles.radio, on && styles.radioOn]}>{on && <View style={styles.radioDot} />}</View>
      <View style={{ flex: 1 }}>
        <Text style={styles.exampleTitle}>{title}</Text>
        <Text style={styles.sub}>{reason}</Text>
      </View>
    </Press>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <View style={{ gap: 8 }}><Text style={styles.fieldLabel}>{label}</Text>{children}</View>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: paper.color.sheet },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: paper.space.lg, paddingTop: 24, paddingBottom: 8 },
  topBtn: { minHeight: 44, minWidth: 60, justifyContent: 'center' },
  cancel: { color: paper.color.textSecondary, fontSize: 17 },
  primary: { height: 40, minWidth: 70, paddingHorizontal: 18, borderRadius: 999, backgroundColor: paper.color.fabFill, alignItems: 'center', justifyContent: 'center' },
  primaryText: { color: paper.color.bg, fontSize: 15, fontWeight: '700' },
  body: { paddingHorizontal: paper.space.lg, paddingBottom: 40, gap: 18 },
  input: { color: paper.color.textPrimary, fontSize: 30, lineHeight: 34, fontWeight: '800', letterSpacing: -0.6, minHeight: 80, paddingTop: 6, textAlignVertical: 'top' },
  readBack: { color: paper.color.textSecondary, fontSize: 17, lineHeight: 24 },
  strong: { color: paper.color.textPrimary, fontWeight: '700' },
  edit: { color: paper.color.accentCyan, fontSize: 17, fontWeight: '700' },
  editBtn: { alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center', marginTop: -14 },
  h: { color: paper.color.textPrimary, fontSize: 17, lineHeight: 24, fontWeight: '700', paddingBottom: 6 },
  example: { paddingVertical: 13, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: paper.color.surfaceChip, minHeight: 56 },
  exampleLast: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: paper.color.surfaceChip },
  exampleTitle: { color: paper.color.textPrimary, fontSize: 17, lineHeight: 21, fontWeight: '700' },
  sub: { color: paper.color.textSecondary, fontSize: 15, lineHeight: 18 },
  option: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 60, paddingVertical: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: paper.color.surfaceChip },
  radio: { width: 22, height: 22, borderRadius: 999, borderWidth: 2, borderColor: paper.color.eventOutline, alignItems: 'center', justifyContent: 'center' },
  radioOn: { backgroundColor: paper.color.accentCyan, borderColor: paper.color.accentCyan },
  radioDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: paper.color.bg },
  editor: { gap: 14, padding: 14, borderRadius: paper.radius.md, backgroundColor: paper.color.menu },
  fieldLabel: { color: paper.color.textSecondary, fontSize: 13 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  error: { color: paper.color.danger, fontSize: 15, lineHeight: 19 },
});
