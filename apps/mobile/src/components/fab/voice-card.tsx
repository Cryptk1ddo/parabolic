/**
 * What was said, and what it would do, before anything is done. Nothing is written until Approve or Add task; Decline
 * drops the words. Only the content: whatever hosts the card draws the surface, and it never goes back by itself.
 */
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, TextInput, View, type TextInputInstance } from 'react-native';
import { router } from 'expo-router';
import type { Instant, Task } from '@parabolic/shared';
import { openFocus } from '@/components/focus/open';
import { ApproveButton } from '@/components/approve-button';
import { Press } from '@/components/press';
import { Button, Icon, T } from '@/design/primitives';
import { haptic } from '@/design/motion';
import { paper } from '@/design/paper-tokens';
import { dictatedTitle } from '@/state/fab-hold';
import { dayTime, draftLine, openings, voiceTargets, type Utterance } from '@/state/voice-action';
import { CHANGED, CHECK, FIRST_PICKS, NOTHING, badge, header, reason, title } from '@/state/voice-reply';
import { useProposal, type Chosen } from './use-proposal';

export { changesReady } from '@/state/voice-reply';

export function VoiceCard({ said, initial, onClose }: { said: Utterance; initial?: Chosen; onClose(): void }) {
  const { world, shown, draft, text, setDraft, pending, choose, stale, check, approved, approve } = useProposal(said, initial);
  // Opened from Adjust, so the choices are already out.
  const [adjusting, setAdjusting] = useState(initial != null);
  const [showAll, setShowAll] = useState(initial != null);
  // Words read again offer their first candidates again.
  const [read, setRead] = useState(text);
  if (read !== text) {
    setRead(text);
    setShowAll(false);
  }

  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const closeWhenShown = () => { if (mounted.current) onClose(); };
  const input = useRef<TextInputInstance>(null);
  // With words said there is always both; this only tells the compiler so.
  if (!world || !shown) return null;

  const apply = () => approve() === 'done';
  const startFocus = (task: Task) => {
    if (approve() !== 'done') return false;
    haptic.success();
    onClose();
    openFocus(task.id);
    return false; // the card is gone, so there is no confirmed state to hold
  };

  const captureTitle = shown.kind === 'capture' ? dictatedTitle(shown.text) : dictatedTitle(draft);
  const openCapture = () => {
    onClose();
    router.push({ pathname: '/capture', params: { title: captureTitle, ...(check ? { check: '1' } : {}) } });
  };

  const otherTasks = 'task' in shown ? voiceTargets(world).filter(t => t.id !== shown.task.id) : [];
  const otherTimes = shown.kind === 'move' && shown.rec.proposedStart != null ? openings(shown.task, shown.rec.proposedStart, world) : [];
  // With nothing else to choose, Adjust goes to the words themselves.
  const adjustable = otherTasks.length > 0 || otherTimes.length > 0;
  // `newTask` stays while the card closes after Add, so its Adjust is switched off then: Capture would add a second copy.
  const newTask = shown.kind === 'capture' ? shown.draft : null;
  const asCapture = shown.kind === 'problem' || (shown.kind === 'capture' && !newTask);
  const adjustsHere = shown.kind === 'move' || shown.kind === 'focus' || shown.kind === 'times';

  const timeRows = (task: Task, options: Instant[], selected?: Instant) => options.map(start => (
    <Choice key={start} title={dayTime(start, world)} selected={start === selected} disabled={pending}
      onPress={() => choose({ taskId: task.id, start })} />
  ));
  const taskRows = (tasks: Task[]) => tasks.map(t => (
    <Choice key={t.id} title={t.title} detail={t.scheduledAt == null ? 'No time yet' : dayTime(t.scheduledAt, world)} disabled={pending}
      onPress={() => choose({ taskId: t.id })} />
  ));

  return (
    <View style={styles.card}>
      <TextInput ref={input} value={draft} onChangeText={setDraft} multiline accessibilityLabel="What you said"
        textBreakStrategy="simple" style={styles.words} hitSlop={{ top: 11, bottom: 11 }} returnKeyType="done" submitBehavior="blurAndSubmit" />
      {check && <T v="caption" c={paper.color.accentYellow}>{CHECK}</T>}
      {stale && <Text style={styles.changed} accessibilityRole="alert" accessibilityLiveRegion="polite">{CHANGED}</Text>}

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
        {shown.kind === 'move' && <ApproveButton disabled={pending} onApprove={apply} onDone={closeWhenShown} />}
        {shown.kind === 'times' && <ApproveButton disabled onApprove={() => false} onDone={closeWhenShown} />}
        {shown.kind === 'focus' && <ApproveButton label="Start focus" disabled={pending} onApprove={() => startFocus(shown.task)} onDone={closeWhenShown} />}
        {shown.kind === 'capture' && newTask && <ApproveButton label="Add task" disabled={pending} onApprove={apply} onDone={closeWhenShown} />}
        {asCapture && <Button label="Open as capture" disabled={pending || !captureTitle} onPress={openCapture} />}
        <View style={styles.pair}>
          {adjustsHere && (
            <Button kind="secondary" style={styles.grow} label={adjusting && adjustable ? 'Hide choices' : 'Adjust'}
              onPress={() => { if (adjustable) setAdjusting(a => !a); else input.current?.focus(); }} />
          )}
          {newTask && <Button kind="secondary" style={styles.grow} label="Adjust" disabled={pending || approved} onPress={openCapture} />}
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
  // The words must sit exactly where the transcript was before the card formed around them (`panel.tsx`).
  words: { ...paper.type.bodyLg, fontWeight: '700', color: paper.color.textPrimary, padding: 0, textAlignVertical: 'top', includeFontPadding: false },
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
