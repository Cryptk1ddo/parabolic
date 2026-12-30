import { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, TextInput, View, type TextInputInstance } from 'react-native';
import { router } from 'expo-router';
import { startOfDay, type Id, type Instant, type Task } from '@parabolic/shared';
import { openFocus } from '@/components/focus/open';
import { ApproveButton } from '@/components/approve-button';
import { Press } from '@/components/press';
import { Sheet } from '@/components/sheet';
import { Button, Icon, T } from '@/design/primitives';
import { haptic } from '@/design/motion';
import { paper } from '@/design/paper-tokens';
import { useDayPlan, useEngineInput } from '@/state/engine';
import { dictatedTitle } from '@/state/fab-hold';
import { useStore } from '@/state/store';
import { UNDO_NOTE, dayTime, movedLine, openings, voicePreview, voiceTargets, type VoicePreview, type VoiceWorld } from '@/state/voice-action';
import { peekUtterance, takeUtterance, type Utterance } from '@/voice/pending';

/** How long after the last keystroke the words are read again. */
const REPARSE_MS = 300;

type Move = Extract<VoicePreview, { kind: 'move' }>;
type Chosen = { taskId?: Id; start?: Instant };

const close = () => { if (router.canGoBack()) router.back(); else router.replace('/'); };

/**
 * What was said, and what it would do, before anything is done. Nothing is written until Approve (or Add, in Capture);
 * Decline drops the words. The words are held in memory only and never go into route params.
 */
export default function VoiceActionSheet() {
  const [said] = useState(peekUtterance);
  const closed = useRef(false);
  useEffect(() => {
    takeUtterance();
    // Opened by a link, or after a restart: there is nothing to show.
    if (said == null && !closed.current) { closed.current = true; close(); }
  }, [said]);
  if (said == null) return <Sheet tone="amber"><View /></Sheet>;
  return <Preview said={said} />;
}

/** Everything a preview puts on screen, to tell when the world changed it under the person's finger. */
function signature(p: VoicePreview): string {
  switch (p.kind) {
    case 'move': return JSON.stringify([p.task.id, p.task.title, p.before, p.after, p.notes, p.rec.reason, p.rec.proposedStart]);
    case 'focus': return JSON.stringify([p.task.id, p.task.title, p.before, p.after, p.notes]);
    case 'times': return JSON.stringify([p.task.id, p.task.title, p.why, p.options]);
    case 'pick': return JSON.stringify([p.why, p.tasks.map(t => [t.id, t.title])]);
    case 'capture': return p.text; // the draft moves with the clock and is not shown here
    default: return JSON.stringify(p);
  }
}

function useVoiceWorld(): VoiceWorld {
  const input = useEngineInput();
  const plan = useDayPlan(startOfDay(input.now, input.settings.timeZone));
  const activeFocus = useStore(s => s.activeFocus);
  return useMemo(() => ({ input, todayPlan: plan ?? [], activeFocus }), [input, plan, activeFocus]);
}

function Preview({ said }: { said: Utterance }) {
  const world = useVoiceWorld();
  const [draft, setDraft] = useState(said.text);
  const [text, setText] = useState(said.text);
  const [chosen, setChosen] = useState<Chosen>({});
  const [adjusting, setAdjusting] = useState(false);
  const [done, setDone] = useState<Move | null>(null);
  const [stale, setStale] = useState(false);
  // While an edit waits to be read, nothing on screen may be approved: it belongs to the old words.
  const pending = draft !== text;

  useEffect(() => {
    if (draft === text) return;
    const timer = setTimeout(() => { setText(draft); setChosen({}); }, REPARSE_MS);
    return () => clearTimeout(timer);
  }, [draft, text]);

  const live = useMemo(() => voicePreview(text, said.lang, world, chosen), [text, said.lang, world, chosen]);
  // After Approve the sheet keeps showing what was approved while it closes.
  const shown: VoicePreview = done ?? live;

  // The same words and choices showing something else means the world moved. Say so rather than swap it quietly.
  const request = JSON.stringify([text, chosen]);
  const sig = signature(live);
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

  const approveMove = (p: Move): boolean => {
    if (pending) return false;
    const store = useStore.getState();
    setDone(p);
    if (store.applyVoiceMove(p.rec, p.seen)) {
      setDone(null);
      setStale(true);
      store.syncClock(Date.now()); // so the rebuilt preview is from now, not from the last tick
      haptic.warn();
      return false;
    }
    if (p.rec.proposedStart != null) store.showToast(movedLine(p.rec.proposedStart, world), () => undoMove(p.rec.id));
    return true;
  };

  const startFocus = (task: Task): boolean => {
    if (pending || started.current) return false;
    started.current = true;
    haptic.success();
    openFocus(task.id, undefined, true);
    return false; // the sheet is replaced, so there is no confirmed state to hold
  };

  const check = !said.sure && draft === said.text;
  const captureTitle = shown.kind === 'capture' ? dictatedTitle(shown.text) : dictatedTitle(draft);
  const openCapture = () => router.replace({ pathname: '/capture', params: { title: captureTitle, ...(check ? { check: '1' } : {}) } });

  const otherTasks = 'task' in shown ? voiceTargets(world).filter(t => t.id !== shown.task.id) : [];
  const otherTimes = shown.kind === 'move' && shown.rec.proposedStart != null ? openings(shown.task, shown.rec.proposedStart, world) : [];
  // With nothing else to choose, Adjust goes to the words themselves.
  const input = useRef<TextInputInstance>(null);
  const adjustable = otherTasks.length > 0 || otherTimes.length > 0;

  const timeRows = (task: Task, options: Instant[], selected?: Instant) => options.map(start => (
    <Row key={start} title={dayTime(start, world)} selected={start === selected} disabled={pending}
      onPress={() => setChosen({ taskId: task.id, start })} />
  ));
  const taskRows = (tasks: Task[]) => tasks.map(t => (
    <Row key={t.id} title={t.title} detail={t.scheduledAt == null ? 'No time yet' : dayTime(t.scheduledAt, world)} disabled={pending}
      onPress={() => setChosen({ taskId: t.id })} />
  ));

  return (
    <Sheet tone="amber" contentStyle={styles.body}>
      <View style={{ gap: 4 }}>
        <TextInput ref={input} value={draft} onChangeText={setDraft} multiline accessibilityLabel="What you said" style={styles.input}
          blurOnSubmit returnKeyType="done" submitBehavior="blurAndSubmit" />
        {check && <T v="caption" c={paper.color.accentYellow}>Check this text</T>}
      </View>

      {stale && <Text style={styles.changed} accessibilityRole="alert" accessibilityLiveRegion="polite">This changed while you were looking. Check it again.</Text>}

      <View style={{ gap: 8 }}>
        <Text style={styles.eyebrow}>{eyebrow(shown)}</Text>
        <Text style={styles.title} accessibilityRole="header">{title(shown)}</Text>
        {(shown.kind === 'move' || shown.kind === 'focus') && (
          <Text style={styles.line} accessibilityLabel={`From ${shown.before} to ${shown.after}`} accessibilityLiveRegion="polite">
            {shown.before} → <Text style={styles.strong}>{shown.after}</Text>
          </Text>
        )}
        {(shown.kind === 'move' || shown.kind === 'focus') && shown.notes.map(n => <Text key={n} style={styles.note}>{n}</Text>)}
        <Text style={styles.reason} accessibilityLiveRegion={shown.kind === 'move' || shown.kind === 'focus' ? 'none' : 'polite'}>{reason(shown)}</Text>
      </View>

      {shown.kind === 'times' && <View>{timeRows(shown.task, shown.options)}</View>}
      {shown.kind === 'pick' && <View>{taskRows(shown.tasks)}</View>}
      {shown.kind === 'problem' && shown.meant != null && (
        <Button kind="secondary" label={`Did you mean “${shown.meant}”?`} onPress={() => setDraft(shown.meant ?? draft)} />
      )}

      <View style={{ gap: 8 }}>
        {shown.kind === 'move' && <ApproveButton disabled={pending} onApprove={() => approveMove(shown)} onDone={() => { if (mounted.current) close(); }} />}
        {shown.kind === 'times' && <ApproveButton disabled onApprove={() => false} onDone={close} />}
        {shown.kind === 'focus' && <ApproveButton label="Start focus" disabled={pending} onApprove={() => startFocus(shown.task)} onDone={close} />}
        {(shown.kind === 'problem' || shown.kind === 'capture') && <Button label="Open as capture" disabled={pending || !captureTitle} onPress={openCapture} />}
        {(shown.kind === 'move' || shown.kind === 'focus' || shown.kind === 'times') && (
          <Button kind="secondary" label={adjusting && adjustable ? 'Hide choices' : 'Adjust'}
            onPress={() => { if (adjustable) setAdjusting(a => !a); else input.current?.focus(); }} />
        )}
        <Button kind="secondary" label="Decline" onPress={close} />
      </View>

      {adjusting && shown.kind === 'move' && otherTimes.length > 0 && (
        <View><Text style={styles.label}>Another time that day</Text>{timeRows(shown.task, otherTimes, shown.rec.proposedStart)}</View>
      )}
      {adjusting && (shown.kind === 'move' || shown.kind === 'focus' || shown.kind === 'times') && otherTasks.length > 0 && (
        <View><Text style={styles.label}>Another task</Text>{taskRows(otherTasks)}</View>
      )}
    </Sheet>
  );
}

/** Undo from the toast: it never claims more than the store did. */
function undoMove(id: Id) {
  const s = useStore.getState();
  const rec = s.recommendations.find(r => r.id === id);
  const note = rec ? s.decideRecommendation(rec, 'undone') : 'kept';
  if (note) s.showToast(UNDO_NOTE[note]);
}

function eyebrow(p: VoicePreview): string {
  switch (p.kind) {
    case 'move': return p.carry ? 'Carry to tomorrow · needs your approval' : 'Move task · needs your approval';
    case 'focus': return 'Focus · needs your approval';
    case 'times': return 'Choose a time';
    case 'pick': return 'Choose a task';
    case 'problem': return 'Nothing changed';
    case 'capture': return 'New task';
  }
}

function title(p: VoicePreview): string {
  switch (p.kind) {
    case 'move': case 'focus': case 'times': return p.task.title;
    case 'pick': return 'Which task?';
    case 'problem': return p.title;
    case 'capture': return dictatedTitle(p.text) || 'No words yet';
  }
}

/** Why this is what is shown (AGENTS.md rule 5). */
function reason(p: VoicePreview): string {
  switch (p.kind) {
    case 'move': return p.rec.reason;
    case 'focus': return 'You asked to start focus on it. Nothing is saved until the session starts.';
    case 'times': case 'pick': return p.why;
    case 'problem': return p.detail;
    case 'capture': return 'This reads as a new task. Nothing is added until you press Add.';
  }
}

function Row({ title: name, detail, selected, disabled, onPress }: { title: string; detail?: string; selected?: boolean; disabled: boolean; onPress(): void }) {
  return (
    <Press to={0.98} accessibilityRole="button" accessibilityLabel={detail ? `${name}, ${detail}` : name} accessibilityState={{ selected: !!selected, disabled }}
      disabled={disabled} style={styles.row} onPress={() => { haptic.tick(); onPress(); }}>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={styles.rowTitle}>{name}</Text>
        {detail ? <Text style={styles.rowDetail}>{detail}</Text> : null}
      </View>
      <Icon n={selected ? 'check' : 'right'} s={16} c={selected ? paper.color.textPrimary : paper.color.textTertiary} />
    </Press>
  );
}

const styles = StyleSheet.create({
  body: { gap: 16 },
  input: { color: paper.color.textPrimary, fontSize: 17, lineHeight: 24, minHeight: 44, paddingVertical: 8, textAlignVertical: 'top' },
  changed: { color: paper.color.accentYellow, fontSize: 15, lineHeight: 20, fontWeight: '700' },
  eyebrow: { ...paper.type.eyebrow, color: paper.color.accentYellow, textTransform: 'uppercase' },
  title: { ...paper.type.headline, color: paper.color.textPrimary },
  line: { color: paper.color.textSecondary, fontSize: 17, lineHeight: 24 },
  strong: { color: paper.color.textPrimary, fontWeight: '700' },
  note: { color: paper.color.textPrimary, fontSize: 15, lineHeight: 20 },
  reason: { color: paper.color.textSecondary, fontSize: 15, lineHeight: 22 },
  label: { color: paper.color.textSecondary, fontSize: 13, lineHeight: 16, fontWeight: '700', marginBottom: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, minHeight: 48, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: paper.color.surfaceChip },
  rowTitle: { color: paper.color.textPrimary, fontSize: 15, lineHeight: 20, fontWeight: '700' },
  rowDetail: { color: paper.color.textSecondary, fontSize: 13, lineHeight: 18 },
});
