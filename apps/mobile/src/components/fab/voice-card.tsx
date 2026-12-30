/**
 * What was said, and what it would do, before anything is done. Nothing is written until Approve or Add task; Decline
 * drops the words. Only the content: whatever hosts the card draws the surface, and it never goes back by itself.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, TextInput, View, type StyleProp, type TextInputInstance, type TextStyle } from 'react-native';
import { router } from 'expo-router';
import { startOfDay, type Id, type Instant, type Task } from '@parabolic/shared';
import { openFocus } from '@/components/focus/open';
import { ApproveButton } from '@/components/approve-button';
import { Press } from '@/components/press';
import { Button, Icon, T } from '@/design/primitives';
import { haptic } from '@/design/motion';
import { paper } from '@/design/paper-tokens';
import { draftStillFits, type CaptureDraft } from '@/state/capture';
import { addDraft } from '@/state/capture-add';
import { useDayPlan, useEngineInput } from '@/state/engine';
import { dictatedTitle } from '@/state/fab-hold';
import { useStore } from '@/state/store';
import { UNDO_NOTE, dayTime, draftLine, movedLine, openings, voicePreview, voiceTargets, type VoicePreview, type VoiceWorld } from '@/state/voice-action';
import type { Utterance } from '@/voice/pending';

/** How long after the last keystroke the words are read again. */
const REPARSE_MS = 300;
/** How many candidates are offered before "Show all". */
const FIRST_PICKS = 3;

type Move = Extract<VoicePreview, { kind: 'move' }>;
type NewTask = Extract<VoicePreview, { kind: 'capture' }>;
type Chosen = { taskId?: Id; start?: Instant };

export const changesReady = (n: number) => `${n} ${n === 1 ? 'change' : 'changes'} ready`;

/** Everything a preview puts on screen, to tell when the world changed it under the person's finger. */
function signature(p: VoicePreview, w: VoiceWorld): string {
  switch (p.kind) {
    case 'move': return JSON.stringify([p.task.id, p.task.title, p.before, p.after, p.notes, p.rec.reason, p.rec.proposedStart]);
    case 'focus': return JSON.stringify([p.task.id, p.task.title, p.before, p.after, p.notes]);
    case 'times': return JSON.stringify([p.task.id, p.task.title, p.why, p.options]);
    case 'pick': return JSON.stringify([p.why, p.tasks.map(t => [t.id, t.title])]);
    // The slot follows the clock, so it can move with no one touching anything.
    case 'capture': return JSON.stringify([p.text, p.draft, p.draft && draftLine(p.draft, w)]);
    default: return JSON.stringify(p);
  }
}

function useVoiceWorld(): VoiceWorld {
  const input = useEngineInput();
  const plan = useDayPlan(startOfDay(input.now, input.settings.timeZone));
  const activeFocus = useStore(s => s.activeFocus);
  return useMemo(() => ({ input, todayPlan: plan ?? [], activeFocus }), [input, plan, activeFocus]);
}

export function VoiceCard({ said, onClose, transcriptStyle }: { said: Utterance; onClose(): void; transcriptStyle?: StyleProp<TextStyle> }) {
  const world = useVoiceWorld();
  const [draft, setDraft] = useState(said.text);
  const [text, setText] = useState(said.text);
  const [chosen, setChosen] = useState<Chosen>({});
  const [adjusting, setAdjusting] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [done, setDone] = useState<Move | NewTask | null>(null);
  const [stale, setStale] = useState(false);
  // While an edit waits to be read, nothing on screen may be approved: it belongs to the old words.
  const pending = draft !== text;

  useEffect(() => {
    if (draft === text) return;
    const timer = setTimeout(() => { setText(draft); setChosen({}); setShowAll(false); }, REPARSE_MS);
    return () => clearTimeout(timer);
  }, [draft, text]);

  const live = useMemo(() => voicePreview(text, said.lang, world, chosen), [text, said.lang, world, chosen]);
  // After Approve the card keeps showing what was approved while it closes.
  const shown: VoicePreview = done ?? live;

  // The same words and choices showing something else means the world moved. Say so rather than swap it quietly.
  const request = JSON.stringify([text, chosen]);
  const sig = signature(live, world);
  const [seen, setSeen] = useState({ request, sig });
  if (!done && (seen.request !== request || seen.sig !== sig)) {
    setSeen({ request, sig });
    setStale(seen.request === request);
  }

  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const started = useRef(false);
  const closeWhenShown = () => { if (mounted.current) onClose(); };

  /** What was on screen is no longer true: nothing is written, and the preview is rebuilt from now. */
  const refuse = () => {
    setStale(true);
    useStore.getState().syncClock(Date.now());
    haptic.warn();
    return false;
  };

  const approveMove = (p: Move): boolean => {
    if (pending) return false;
    const store = useStore.getState();
    setDone(p);
    if (store.applyVoiceMove(p.rec, p.seen)) {
      setDone(null);
      return refuse();
    }
    if (p.rec.proposedStart != null) store.showToast(movedLine(p.rec.proposedStart, world), () => undoMove(p.rec.id));
    return true;
  };

  const addTask = (p: NewTask, task: CaptureDraft): boolean => {
    if (pending) return false;
    const store = useStore.getState();
    // The demo clock is the store's; the device's may have moved past the last sync.
    const now = store.clockMode === 'device' ? Date.now() : store.now;
    if (!draftStillFits(task, world.input.now, now, world.input.settings.timeZone)) return refuse();
    setDone(p);
    addDraft(task, world.input);
    return true;
  };

  const startFocus = (task: Task): boolean => {
    if (pending || started.current) return false;
    started.current = true;
    haptic.success();
    onClose();
    openFocus(task.id);
    return false; // the card is gone, so there is no confirmed state to hold
  };

  const check = !said.sure && draft === said.text;
  const captureTitle = shown.kind === 'capture' ? dictatedTitle(shown.text) : dictatedTitle(draft);
  const openCapture = () => {
    onClose();
    router.push({ pathname: '/capture', params: { title: captureTitle, ...(check ? { check: '1' } : {}) } });
  };

  const otherTasks = 'task' in shown ? voiceTargets(world).filter(t => t.id !== shown.task.id) : [];
  const otherTimes = shown.kind === 'move' && shown.rec.proposedStart != null ? openings(shown.task, shown.rec.proposedStart, world) : [];
  // With nothing else to choose, Adjust goes to the words themselves.
  const input = useRef<TextInputInstance>(null);
  const adjustable = otherTasks.length > 0 || otherTimes.length > 0;
  // `newTask` stays while the card closes after Add, so its Adjust is switched off then: Capture would add a second copy.
  const newTask = shown.kind === 'capture' ? shown.draft : null;
  const asCapture = shown.kind === 'problem' || (shown.kind === 'capture' && !newTask);
  const adjustsHere = shown.kind === 'move' || shown.kind === 'focus' || shown.kind === 'times';

  const timeRows = (task: Task, options: Instant[], selected?: Instant) => options.map(start => (
    <Choice key={start} title={dayTime(start, world)} selected={start === selected} disabled={pending}
      onPress={() => setChosen({ taskId: task.id, start })} />
  ));
  const taskRows = (tasks: Task[]) => tasks.map(t => (
    <Choice key={t.id} title={t.title} detail={t.scheduledAt == null ? 'No time yet' : dayTime(t.scheduledAt, world)} disabled={pending}
      onPress={() => setChosen({ taskId: t.id })} />
  ));

  return (
    <View style={styles.card}>
      <TextInput ref={input} value={draft} onChangeText={setDraft} multiline accessibilityLabel="What you said"
        style={[styles.words, transcriptStyle]} hitSlop={{ top: 11, bottom: 11 }} returnKeyType="done" submitBehavior="blurAndSubmit" />
      {check && <T v="caption" c={paper.color.accentYellow}>Check this text</T>}
      {stale && <Text style={styles.changed} accessibilityRole="alert" accessibilityLiveRegion="polite">This changed while you were looking. Check it again.</Text>}

      <Text style={[styles.eyebrow, header(shown) === NOTHING && styles.quiet]} accessibilityRole="header" accessibilityLiveRegion="polite">{header(shown)}</Text>

      <View style={styles.result}>
        <View style={styles.head}>
          <View style={styles.grow}>
            <Text style={styles.title}>{title(shown)}</Text>
            {(shown.kind === 'move' || shown.kind === 'focus') && (
              <Text style={styles.meta} accessibilityLabel={`From ${shown.before} to ${shown.after}`} accessibilityLiveRegion="polite">
                {shown.before} → <Text style={styles.strong}>{shown.after}</Text>
              </Text>
            )}
            {newTask && <Text style={styles.meta} accessibilityLiveRegion="polite">{draftLine(newTask, world)}</Text>}
          </View>
          {badge(shown) && <View style={styles.badge}><Text style={styles.badgeText}>{badge(shown)}</Text></View>}
        </View>
        {(shown.kind === 'move' || shown.kind === 'focus') && shown.notes.map(n => <Text key={n} style={styles.note}>{n}</Text>)}
        <Text style={styles.reason} accessibilityLiveRegion={badge(shown) ? 'none' : 'polite'}>{reason(shown)}</Text>
      </View>

      {shown.kind === 'times' && <View>{timeRows(shown.task, shown.options)}</View>}
      {shown.kind === 'pick' && (
        <View>
          {taskRows(showAll ? shown.tasks : shown.tasks.slice(0, FIRST_PICKS))}
          {!showAll && shown.tasks.length > FIRST_PICKS && <Button kind="secondary" compact label="Show all" onPress={() => setShowAll(true)} />}
        </View>
      )}
      {shown.kind === 'problem' && shown.meant != null && (
        <Button kind="secondary" label={`Did you mean “${shown.meant}”?`} onPress={() => setDraft(shown.meant ?? draft)} />
      )}

      <View style={styles.actions}>
        {shown.kind === 'move' && <ApproveButton disabled={pending} onApprove={() => approveMove(shown)} onDone={closeWhenShown} />}
        {shown.kind === 'times' && <ApproveButton disabled onApprove={() => false} onDone={closeWhenShown} />}
        {shown.kind === 'focus' && <ApproveButton label="Start focus" disabled={pending} onApprove={() => startFocus(shown.task)} onDone={closeWhenShown} />}
        {shown.kind === 'capture' && newTask && <ApproveButton label="Add task" disabled={pending} onApprove={() => addTask(shown, newTask)} onDone={closeWhenShown} />}
        {asCapture && <Button label="Open as capture" disabled={pending || !captureTitle} onPress={openCapture} />}
        <View style={styles.pair}>
          {adjustsHere && (
            <Button kind="secondary" style={styles.grow} label={adjusting && adjustable ? 'Hide choices' : 'Adjust'}
              onPress={() => { if (adjustable) setAdjusting(a => !a); else input.current?.focus(); }} />
          )}
          {newTask && <Button kind="secondary" style={styles.grow} label="Adjust" disabled={pending || done != null} onPress={openCapture} />}
          <Button kind="secondary" style={styles.grow} label="Decline" onPress={onClose} />
        </View>
      </View>

      {adjusting && shown.kind === 'move' && otherTimes.length > 0 && (
        <View><Text style={styles.label}>Another time that day</Text>{timeRows(shown.task, otherTimes, shown.rec.proposedStart)}</View>
      )}
      {adjusting && adjustsHere && otherTasks.length > 0 && (
        <View><Text style={styles.label}>Another task</Text>{taskRows(otherTasks)}</View>
      )}
    </View>
  );
}

/** Undo from the toast: it never claims more than the store did. */
function undoMove(id: Id) {
  const s = useStore.getState();
  const rec = s.recommendations.find(r => r.id === id);
  const note = rec ? s.decideRecommendation(rec, 'undone') : 'kept';
  if (note) s.showToast(UNDO_NOTE[note]);
}

const NOTHING = 'Nothing changed';

function header(p: VoicePreview): string {
  switch (p.kind) {
    case 'move': case 'focus': return changesReady(1);
    case 'capture': return p.draft ? changesReady(1) : NOTHING;
    case 'times': return 'Choose a time';
    case 'pick': return 'Choose a task';
    case 'problem': return NOTHING;
  }
}

function badge(p: VoicePreview): string | null {
  switch (p.kind) {
    case 'move': return p.carry ? 'CARRY' : 'MOVE';
    case 'focus': return 'FOCUS';
    case 'capture': return p.draft ? 'NEW' : null;
    default: return null;
  }
}

function title(p: VoicePreview): string {
  switch (p.kind) {
    case 'move': case 'focus': case 'times': return p.task.title;
    case 'pick': return 'Which task?';
    case 'problem': return p.title;
    case 'capture': return p.draft?.title ?? (dictatedTitle(p.text) || 'No words yet');
  }
}

/** Why this is what is shown (AGENTS.md rule 5). */
function reason(p: VoicePreview): string {
  switch (p.kind) {
    case 'move': return p.rec.reason;
    case 'focus': return 'You asked to start focus on it. Nothing is saved until the session starts.';
    case 'times': case 'pick': return p.why;
    case 'problem': return p.detail;
    case 'capture':
      if (!p.draft) return 'This is too short for a task title. Finish it in capture.';
      return p.draft.slot?.reason ?? 'There is no free time for it yet, so it joins your queue.';
  }
}

function Choice({ title: name, detail, selected, disabled, onPress }: { title: string; detail?: string; selected?: boolean; disabled: boolean; onPress(): void }) {
  return (
    <Press to={0.98} accessibilityRole="button" accessibilityLabel={detail ? `${name}, ${detail}` : name} accessibilityState={{ selected: !!selected, disabled }}
      disabled={disabled} style={styles.choice} onPress={() => { haptic.tick(); onPress(); }}>
      <View style={[styles.grow, { gap: paper.space.xxs }]}>
        <Text style={styles.choiceTitle}>{name}</Text>
        {detail ? <Text style={styles.choiceDetail}>{detail}</Text> : null}
      </View>
      <Icon n={selected ? 'check' : 'right'} s={16} c={selected ? paper.color.textPrimary : paper.color.textTertiary} />
    </Press>
  );
}

const styles = StyleSheet.create({
  card: { gap: paper.space.md },
  // No padding: the words must sit exactly where the transcript was before the card formed around them.
  words: { ...paper.type.bodyLg, color: paper.color.textPrimary, padding: 0, textAlignVertical: 'top' },
  changed: { ...paper.type.bodyLg, color: paper.color.accentYellow, fontWeight: '700' },
  eyebrow: { ...paper.type.eyebrow, color: paper.color.accentYellow, textTransform: 'uppercase', marginTop: paper.space.xs },
  quiet: { color: paper.color.textSecondary },
  result: { gap: paper.space.sm },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: paper.space.md },
  grow: { flex: 1 },
  title: { ...paper.type.titleSm, color: paper.color.textPrimary },
  meta: { ...paper.type.bodyLg, color: paper.color.textSecondary },
  strong: { color: paper.color.textPrimary, fontWeight: '700' },
  badge: { paddingHorizontal: paper.space.sm, paddingVertical: paper.space.xs, borderRadius: paper.radius.full, backgroundColor: paper.color.surfaceBadge },
  badgeText: { ...paper.type.eyebrow, color: paper.color.accentCobalt },
  note: { ...paper.type.bodyLg, color: paper.color.textPrimary },
  reason: { ...paper.type.bodyLg, color: paper.color.textSecondary },
  actions: { gap: paper.space.sm },
  pair: { flexDirection: 'row', gap: paper.space.sm },
  label: { ...paper.type.label, color: paper.color.textSecondary, marginBottom: paper.space.xs },
  choice: { flexDirection: 'row', alignItems: 'center', gap: paper.space.md, paddingVertical: paper.space.md, minHeight: paper.space.xxxl },
  choiceTitle: { ...paper.type.bodyLg, color: paper.color.textPrimary, fontWeight: '700' },
  choiceDetail: { ...paper.type.caption, color: paper.color.textSecondary },
});
