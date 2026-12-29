import { useState } from 'react';
import { ScrollView, StyleSheet, TextInput, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { MINUTE, formatDuration, type EstimateFeel, type SessionOutcome } from '@parabolic/shared';
import { openFocus, tapPoint, type Point } from '@/components/focus/open';
import { GlowBackground } from '@/components/home/glow-background';
import { Press } from '@/components/press';
import { Button, Icon, Segmented, T } from '@/design/primitives';
import { paper } from '@/design/paper-tokens';
import { haptic } from '@/design/motion';
import { useRanking } from '@/state/engine';
import { useStore } from '@/state/store';

const FOCUS_LABEL = ['', 'Scattered', 'Distracted', 'Steady', 'Focused', 'Locked in'];

/** After a session: what got done, how it felt, and the next best task. Answers adjust future estimates. */
export function Review(p: {
  taskId: string; title: string; estimate: number; steps: string[]; planned: number; activeMin: number; startedAt: number;
  interruptions: number; capacityAtStart: number; plannedStart?: number; onResume: () => void; onDiscard: () => void;
}) {
  const finish = useStore(s => s.finishSession);
  const toast = useStore(s => s.showToast);
  const [outcome, setOutcome] = useState<SessionOutcome>('done');
  const [focus, setFocus] = useState<1 | 2 | 3 | 4 | 5>(4);
  const [feel, setFeel] = useState<EstimateFeel>('accurate');
  const [remaining, setRemaining] = useState(p.steps.join(', '));
  const next = useRanking().ranked.find(r => r.task.id !== p.taskId);

  const save = (startNext = false, at?: Point) => {
    finish({
      id: `se-${p.taskId}-${p.startedAt}`, taskId: p.taskId, startedAt: p.startedAt, endedAt: p.startedAt + p.activeMin * MINUTE,
      plannedMin: p.planned, activeMin: p.activeMin, interruptions: p.interruptions, outcome, focusRating: focus, estimateFeel: feel,
      remaining: outcome === 'done' ? undefined : remaining.trim() || undefined, capacityAtStart: p.capacityAtStart,
      ...(p.plannedStart != null ? { plannedStart: p.plannedStart } : {}),
    });
    haptic.success();
    toast(outcome === 'done' ? `Session logged · ${formatDuration(p.activeMin)}. “${p.title}” is complete.` : `Session logged · ${formatDuration(p.activeMin)}. Remaining work re-estimated.`);
    if (startNext && next) openFocus(next.task.id, at, true);
    else router.back();
  };

  return (
    <SafeAreaView style={styles.screen}>
      <GlowBackground />
      <ScrollView contentContainerStyle={styles.review} keyboardShouldPersistTaps="handled">
        <Animated.View entering={FadeInDown} style={{ gap: 10 }}>
          <View style={styles.donePill}>
            <Icon n="check" s={12} />
            <T v="caption" c={paper.color.textPrimary} style={paper.type.caption}>Session complete</T>
          </View>
          <T v="title" style={styles.headline}>{p.activeMin} focused {p.activeMin === 1 ? 'minute' : 'minutes'}.</T>
          <T v="callout" c={paper.color.textSecondary}>{p.title}</T>
          <View style={styles.stats}>
            <Stat value={String(p.activeMin)} label="min focused" />
            <Stat value={String(p.planned)} label="min planned" divider />
            <Stat value={String(p.interruptions)} label="pauses" divider />
          </View>
        </Animated.View>
        <Q label="Was the task completed?">
          <Segmented label="Completed" value={outcome} onChange={setOutcome} options={[{ value: 'done', label: 'Done' }, { value: 'partial', label: 'Partly' }, { value: 'none', label: 'Not yet' }]} />
        </Q>
        <Q label={`How focused did you feel? ${FOCUS_LABEL[focus]}`}>
          <View style={{ flexDirection: 'row', gap: 8 }} accessibilityRole="radiogroup">
            {([1, 2, 3, 4, 5] as const).map(n => (
              <Press key={n} accessibilityRole="radio" accessibilityState={{ checked: focus === n }} accessibilityLabel={`${n}: ${FOCUS_LABEL[n]}`}
                onPress={() => { haptic.tick(); setFocus(n); }}
                style={[styles.dot, n <= focus && { borderColor: paper.color.textPrimary, backgroundColor: paper.color.surfaceChip }]}>
                <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: n <= focus ? paper.color.textPrimary : paper.color.textTertiary }} />
              </Press>
            ))}
          </View>
        </Q>
        <Q label={`Was the ${p.estimate}-minute estimate accurate?`}>
          <Segmented label="Estimate" value={feel} onChange={setFeel} options={[{ value: 'shorter', label: 'Took less' }, { value: 'accurate', label: 'About right' }, { value: 'longer', label: 'Took more' }]} />
        </Q>
        {outcome !== 'done' && (
          <Q label="What remains unfinished?">
            <TextInput value={remaining} onChangeText={setRemaining} multiline placeholder="e.g. emails 6–10, final proofread" placeholderTextColor={paper.color.textTertiary}
              style={styles.input} accessibilityLabel="What remains unfinished" />
          </Q>
        )}
        <T v="caption" c={paper.color.textTertiary}>Your answers adjust this task’s remaining estimate and future estimates for the same kind of work.</T>
        {next && (
          <View style={{ gap: 10 }}>
            <T v="eyebrow" c={paper.color.textTertiary}>Up next</T>
            <View style={styles.next} accessibilityLabel={`Up next: ${next.task.title}. ${next.reason}`}>
              <T v="heading" c={paper.color.textPrimary} style={paper.type.titleSm}>{next.task.title}</T>
              <View style={styles.nextWhy}>
                <T v="callout" c={paper.color.textPrimary}>Why now: {next.reason}</T>
              </View>
            </View>
          </View>
        )}
        <View style={{ gap: 6, marginTop: 'auto' }}>
          {next ? <Button label={`Save and start next · ${formatDuration(next.task.estimateMin)}`} onPress={e => save(true, tapPoint(e))} /> : null}
          <Button kind={next ? 'ghost' : 'primary'} label="Save and return to feed" onPress={() => save()} />
          <Button kind="ghost" label="Keep working" onPress={p.onResume} />
          <Button kind="ghost" label="Discard session" onPress={p.onDiscard} />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function Q({ label, children }: { label: string; children: React.ReactNode }) {
  return <View style={{ gap: 10 }}><T v="callout">{label}</T>{children}</View>;
}
function Stat({ value, label, divider }: { value: string; label: string; divider?: boolean }) {
  return (
    <View style={[{ flex: 1, paddingVertical: 12, gap: 2 }, divider && { borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: paper.color.surfaceChip, paddingLeft: 14 }]}>
      <T v="mono" style={{ fontSize: 22, fontWeight: '400' }}>{value}</T>
      <T v="caption" c={paper.color.textSecondary}>{label}</T>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: paper.color.bg },
  donePill: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: paper.color.surfaceChip, borderRadius: paper.radius.full, paddingHorizontal: 12, height: 28 },
  next: { gap: 12, backgroundColor: paper.color.surfaceGlass, borderWidth: 1, borderColor: paper.color.surfaceChip, borderRadius: paper.radius.xl, padding: 20 },
  nextWhy: { backgroundColor: paper.color.intelFill, borderWidth: 1, borderColor: paper.color.intelLine, borderRadius: paper.radius.md, padding: 12 },
  review: { flexGrow: 1, padding: 22, gap: 22 },
  stats: { flexDirection: 'row', borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: paper.color.surfaceChip, marginTop: 6 },
  dot: { flex: 1, height: 42, borderRadius: 12, borderWidth: 1, borderColor: paper.color.surfaceChip, alignItems: 'center', justifyContent: 'center' },
  input: { minHeight: 64, borderRadius: paper.radius.lg, borderWidth: 1, borderColor: paper.color.surfaceChip, backgroundColor: paper.color.menu, padding: 14, color: paper.color.textPrimary, fontSize: 15, textAlignVertical: 'top' },
  headline: { ...paper.type.headline, color: paper.color.textPrimary },
});
