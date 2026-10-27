import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import Animated, { FadeIn, FadeInDown, ZoomIn, useAnimatedProps, withTiming } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useLocalSearchParams } from 'expo-router';
import Svg, { Circle } from 'react-native-svg';
import { MINUTE, formatDuration, type EstimateFeel, type SessionOutcome } from '@parabolic/shared';
import { GlowBackground } from '@/components/home/glow-background';
import { Button, Icon, IconButton, Segmented, T } from '@/design/primitives';
import { paper } from '@/design/paper-tokens';
import { haptic, spring } from '@/design/motion';
import { LOW_CAPACITY_THRESHOLD } from '@parabolic/scheduler';
import { useEngineInput, useRanking } from '@/state/engine';
import { useStore } from '@/state/store';

const PRESETS = [15, 25, 50, 90];
const AnimatedCircle = Animated.createAnimatedComponent(Circle);

export default function FocusScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const task = useStore(s => s.tasks.find(t => t.id === id));
  const project = useStore(s => s.projects.find(p => p.id === task?.projectId));
  // Fixed at mount: device time is exact here, while the store's `now` may be up to one refresh old.
  const [startedAt] = useState(() => {
    const s = useStore.getState();
    return s.clockMode === 'device' ? Date.now() : s.now;
  });
  const input = useEngineInput();
  const capacityAtStart = useMemo(() => input.capacity.at(input.now).value, []); // eslint-disable-line react-hooks/exhaustive-deps

  const low = capacityAtStart < LOW_CAPACITY_THRESHOLD;
  // A low-energy day starts with a shorter block. You can still change it.
  const [planned, setPlanned] = useState(() => Math.max(10, Math.min(task?.estimateMin ?? 25, low ? 25 : 90)));
  const [elapsedSec, setElapsedSec] = useState(0);
  const [running, setRunning] = useState(false);
  const [count, setCount] = useState(3);
  const [fast, setFast] = useState(false);
  const [phase, setPhase] = useState<'start' | 'run' | 'review'>('start');
  const [confirmExit, setConfirmExit] = useState(false);
  const [lengthOpen, setLengthOpen] = useState(false);
  const [interruptions, setInterruptions] = useState(0);
  const last = useRef(0);
  const elapsed = useRef(0);

  // A short breath before the clock starts: 3, 2, 1, or tap Start now.
  const begin = () => { haptic.firm(); setPhase('run'); setRunning(true); };
  useEffect(() => {
    if (phase !== 'start') return;
    const id = setTimeout(() => {
      if (count <= 1) begin();
      else { haptic.tick(); setCount(c => c - 1); }
    }, 1000);
    return () => clearTimeout(id);
  }, [phase, count]);

  // The ticking clock is an external system: state is only set from its callback.
  useEffect(() => {
    if (!running || phase !== 'run') return;
    last.current = Date.now();
    const iv = setInterval(() => {
      const n = Date.now();
      elapsed.current += ((n - last.current) / 1000) * (fast ? 60 : 1);
      last.current = n;
      setElapsedSec(elapsed.current);
      if (elapsed.current >= planned * 60) {
        setRunning(false);
        setPhase('review');
        haptic.success();
      }
    }, 250);
    return () => clearInterval(iv);
  }, [running, phase, fast, planned]);

  if (!task) {
    return (
      <SafeAreaView style={styles.screen}>
        <View style={{ padding: 24, gap: 16 }}>
          <T v="title">This task no longer exists.</T>
          <Button kind="secondary" label="Back to the feed" onPress={() => router.back()} />
        </View>
      </SafeAreaView>
    );
  }

  const remaining = Math.max(0, planned * 60 - elapsedSec);
  const progress = Math.min(1, elapsedSec / (planned * 60));
  const mm = String(Math.floor(remaining / 60)).padStart(2, '0');
  const ss = String(Math.floor(remaining % 60)).padStart(2, '0');
  const doneSteps = task.steps.filter(s => s.done).length;

  if (phase === 'review') {
    return (
      <Review
        taskId={task.id}
        title={task.title}
        estimate={task.estimateMin}
        steps={task.steps.filter(s => !s.done).map(s => s.text)}
        planned={planned}
        activeMin={Math.max(1, Math.round(elapsedSec / 60))}
        startedAt={startedAt}
        interruptions={interruptions}
        capacityAtStart={capacityAtStart}
        onResume={() => { setPhase('run'); setRunning(true); if (elapsedSec >= planned * 60) setPlanned(p => p + 10); }}
      />
    );
  }

  return (
    <SafeAreaView style={styles.screen}>
      <GlowBackground />
      <Animated.View entering={ZoomIn.springify().damping(spring.surface.damping).stiffness(spring.surface.stiffness)} style={styles.run}>
        <View style={styles.top}>
          <IconButton icon="x" label="Exit session" onPress={() => (elapsedSec < 20 ? router.back() : setConfirmExit(true))} />
          <View style={styles.statePill} accessibilityLabel={phase === 'start' ? 'Starting' : running ? 'Focusing' : 'Paused'}>
            <View style={[styles.stateDot, { backgroundColor: running || phase === 'start' ? paper.color.accentCyan : paper.color.accentYellow }]} />
            <T v="caption" c={paper.color.textPrimary} style={paper.type.caption}>{phase === 'start' ? 'Starting focus' : running ? (low ? 'Focus · Low energy' : 'Focus') : 'Paused'}</T>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Pressable accessibilityRole="switch" accessibilityState={{ checked: fast }} accessibilityLabel="Demo: run the timer 60 times faster"
              onPress={() => { haptic.tick(); setFast(f => !f); }} style={[styles.speed, fast && { borderColor: paper.color.intelLine }]}>
              <Icon n="fast" s={13} c={fast ? paper.color.accentCyan : paper.color.textTertiary} />
              <T v="mono" c={fast ? paper.color.accentCyan : paper.color.textTertiary} style={{ fontSize: 11 }}>×60</T>
            </Pressable>
            <IconButton icon="clock" label="Session length" onPress={() => setLengthOpen(o => !o)} />
          </View>
        </View>

        <View style={styles.headline}>
          <T v="eyebrow" c={paper.color.accentCyan}>{project?.name}</T>
          <T v="title" style={paper.type.title}>{task.title}</T>
        </View>

        {lengthOpen && (
          <Animated.View entering={FadeInDown} style={styles.length}>
            <View style={{ flexDirection: 'row', gap: 6, justifyContent: 'center' }}>
              {PRESETS.map(m => (
                <Pressable key={m} onPress={() => { haptic.tick(); setPlanned(m); }} style={[styles.preset, planned === m && styles.presetOn]}>
                  <T v="caption" c={planned === m ? paper.color.bg : paper.color.textSecondary}>{m} min</T>
                </Pressable>
              ))}
            </View>
            <View style={styles.stepper}>
              <IconButton icon="left" label="Five minutes less" onPress={() => setPlanned(p => Math.max(5, p - 5))} />
              <T v="mono" c={paper.color.textSecondary}>{planned} min{PRESETS.includes(planned) ? '' : ' · custom'}</T>
              <IconButton icon="right" label="Five minutes more" onPress={() => setPlanned(p => Math.min(180, p + 5))} />
            </View>
          </Animated.View>
        )}

        <View style={styles.dialWrap}>
          <Dial progress={progress} tone={running || phase === 'start' ? paper.color.accentCyan : paper.color.accentYellow} />
          <View style={styles.dialCenter} pointerEvents="none">
            <T v="numeral" style={styles.numeral} accessibilityLabel={`${mm} minutes ${ss} seconds remaining`}>{mm}:{ss}</T>
            <T v="caption" c={paper.color.textSecondary}>{phase === 'start' ? `Starting in ${Math.max(count, 1)}…` : `of ${planned} min · ${Math.floor(elapsedSec / 60)} elapsed`}</T>
          </View>
        </View>

        <View style={styles.now} accessibilityLabel="Current step">
          <Icon n="right" s={16} c={paper.color.textPrimary} w={2} />
          <View style={{ flex: 1 }}>
            <T v="caption" c={paper.color.textTertiary}>Now</T>
            <T v="body" c={paper.color.textPrimary} numberOfLines={2} style={paper.type.bodyLg}>
              {task.steps.find(x => !x.done)?.text ?? (task.status === 'in_progress' && task.remaining ? task.remaining : task.firstStep)}
            </T>
          </View>
        </View>

        {phase === 'start' ? (
          <View style={styles.controls}>
            <Pressable accessibilityRole="button" accessibilityLabel="Cancel and go back" onPress={() => { haptic.tap(); router.back(); }}
              style={({ pressed }) => [styles.primary, pressed && { opacity: paper.opacity.pressed }]}>
              <T v="body" c={paper.color.bg} style={paper.type.button}>CANCEL</T>
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel="Start now" onPress={begin}
              style={({ pressed }) => [styles.secondary, pressed && { opacity: paper.opacity.pressed }]}>
              <Icon n="play" s={14} c={paper.color.textPrimary} w={2} />
              <T v="body" c={paper.color.textPrimary} style={paper.type.button}>Start now</T>
            </Pressable>
          </View>
        ) : (
        <View style={styles.controls}>
          <Pressable accessibilityRole="button" accessibilityLabel={running ? 'Pause' : 'Resume'}
            onPress={() => { haptic.tap(); if (running) setInterruptions(i => i + 1); setRunning(r => !r); }}
            style={({ pressed }) => [styles.primary, pressed && { opacity: paper.opacity.pressed }]}>
            <Icon n={running ? 'pause' : 'play'} s={18} c={paper.color.bg} w={2.2} />
            <T v="body" c={paper.color.bg} style={paper.type.button}>{running ? 'PAUSE' : 'RESUME'}</T>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Finish session"
            onPress={() => { haptic.firm(); setRunning(false); setPhase('review'); }}
            style={({ pressed }) => [styles.secondary, pressed && { opacity: paper.opacity.pressed }]}>
            <Icon n="check" s={16} c={paper.color.textPrimary} w={2} />
            <T v="body" c={paper.color.textPrimary} style={paper.type.button}>Done</T>
          </Pressable>
        </View>
        )}
        {low && <T v="caption" c={paper.color.textSecondary} style={{ textAlign: 'center', marginTop: 10 }}>Shorter block today. Easy does it.</T>}

        {task.steps.length > 0 && (
          <View style={styles.steps}>
            <T v="eyebrow" c={paper.color.textTertiary}>Steps · {doneSteps}/{task.steps.length}</T>
            {task.steps.slice(0, 4).map(s => (
              <StepRow key={s.id} taskId={task.id} stepId={s.id} text={s.text} done={s.done} />
            ))}
          </View>
        )}
      </Animated.View>

      {confirmExit && (
        <Animated.View entering={FadeIn} style={styles.confirmScrim}>
          <Animated.View entering={FadeInDown.springify()} style={styles.confirm}>
            <T v="heading" style={{ textAlign: 'center' }}>Leave this session?</T>
            <T v="callout" c={paper.color.textSecondary} style={{ textAlign: 'center' }}>You’ve focused for {formatDuration(Math.max(1, Math.round(elapsedSec / 60)))}.</T>
            <Button label="Keep going" onPress={() => setConfirmExit(false)} />
            <Button kind="secondary" label="Log it as partial progress" onPress={() => { setConfirmExit(false); setRunning(false); setPhase('review'); }} />
            <Button kind="danger" label="Discard session" onPress={() => router.back()} />
          </Animated.View>
        </Animated.View>
      )}
    </SafeAreaView>
  );
}

function Dial({ progress, tone }: { progress: number; tone: string }) {
  const R = 144;
  const C = 2 * Math.PI * R;
  const props = useAnimatedProps(() => ({ strokeDashoffset: withTiming(C * (1 - progress), { duration: 250 }) }), [progress]);
  return (
    <Svg viewBox="0 0 300 300" width="100%" height="100%">
      <Circle cx={150} cy={150} r={R} stroke={paper.color.surfaceChip} strokeWidth={6} fill="none" />
      <AnimatedCircle cx={150} cy={150} r={R} stroke={tone} strokeWidth={6} fill="none" strokeLinecap="round"
        strokeDasharray={`${C} ${C}`} animatedProps={props} transform="rotate(-90 150 150)" />
    </Svg>
  );
}

function StepRow({ taskId, stepId, text, done }: { taskId: string; stepId: string; text: string; done: boolean }) {
  const toggle = useStore(s => s.toggleStep);
  return (
    <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: done }} onPress={() => { haptic.tick(); toggle(taskId, stepId); }} style={styles.stepRow}>
      <View style={[styles.box, done && { backgroundColor: paper.color.path, borderColor: paper.color.path }]}>{done && <Icon n="check" s={12} c={paper.color.bg} w={2.4} />}</View>
      <T v="callout" c={done ? paper.color.textTertiary : paper.color.textPrimary} style={done && { textDecorationLine: 'line-through' }}>{text}</T>
    </Pressable>
  );
}

const FOCUS_LABEL = ['', 'Scattered', 'Distracted', 'Steady', 'Focused', 'Locked in'];

function Review(p: {
  taskId: string; title: string; estimate: number; steps: string[]; planned: number; activeMin: number; startedAt: number;
  interruptions: number; capacityAtStart: number; onResume: () => void;
}) {
  const finish = useStore(s => s.finishSession);
  const toast = useStore(s => s.showToast);
  const [outcome, setOutcome] = useState<SessionOutcome>('done');
  const [focus, setFocus] = useState<1 | 2 | 3 | 4 | 5>(4);
  const [feel, setFeel] = useState<EstimateFeel>('accurate');
  const [remaining, setRemaining] = useState(p.steps.join(', '));
  const next = useRanking().ranked.find(r => r.task.id !== p.taskId);

  const save = (startNext = false) => {
    finish({
      id: `se-${p.taskId}-${p.startedAt}`, taskId: p.taskId, startedAt: p.startedAt, endedAt: p.startedAt + p.activeMin * MINUTE,
      plannedMin: p.planned, activeMin: p.activeMin, interruptions: p.interruptions, outcome, focusRating: focus, estimateFeel: feel,
      remaining: outcome === 'done' ? undefined : remaining.trim() || undefined, capacityAtStart: p.capacityAtStart,
    });
    haptic.success();
    toast(outcome === 'done' ? `Session logged · ${formatDuration(p.activeMin)}. “${p.title}” is complete.` : `Session logged · ${formatDuration(p.activeMin)}. Remaining work re-estimated.`);
    if (startNext && next) router.replace(`/focus/${next.task.id}`);
    else router.back();
  };

  return (
    <SafeAreaView style={styles.screen}>
      <GlowBackground />
      <ScrollView contentContainerStyle={styles.review} keyboardShouldPersistTaps="handled">
        <Animated.View entering={FadeInDown} style={{ gap: 10 }}>
          <View style={styles.donePill}>
            <Icon n="check" s={12} c={paper.color.path} w={2.4} />
            <T v="caption" c={paper.color.path} style={paper.type.caption}>Session complete</T>
          </View>
          <T v="title" style={paper.type.title}>{p.title}</T>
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
              <Pressable key={n} accessibilityRole="radio" accessibilityState={{ checked: focus === n }} accessibilityLabel={`${n}: ${FOCUS_LABEL[n]}`}
                onPress={() => { haptic.tick(); setFocus(n); }}
                style={[styles.dot, n <= focus && { borderColor: paper.color.path, backgroundColor: paper.color.pathFill }]}>
                <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: n <= focus ? paper.color.path : paper.color.textTertiary }} />
              </Pressable>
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
          {next ? <Button label={`Save and start next · ${formatDuration(next.task.estimateMin)}`} onPress={() => save(true)} /> : null}
          <Button kind={next ? 'ghost' : 'primary'} label="Save and return to feed" onPress={() => save()} />
          <Button kind="ghost" label="Keep working" onPress={p.onResume} />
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
      <T v="mono" style={{ fontSize: 24, fontWeight: '400' }}>{value}</T>
      <T v="caption" c={paper.color.textSecondary}>{label}</T>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: paper.color.bg },
  run: { flex: 1, paddingHorizontal: 20, paddingBottom: 16 },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  speed: { flexDirection: 'row', alignItems: 'center', gap: 5, height: 30, paddingHorizontal: 9, borderRadius: 8, borderWidth: 1, borderColor: paper.color.surfaceChip },
  statePill: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: paper.color.surfaceChip, borderRadius: paper.radius.full, paddingHorizontal: 12, height: 30 },
  stateDot: { width: 8, height: 8, borderRadius: 4 },
  headline: { gap: 8, marginTop: 18 },
  numeral: { fontSize: 72, lineHeight: 80, fontWeight: '700', letterSpacing: -2.9, color: paper.color.textPrimary },
  now: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, borderRadius: paper.radius.lg, borderWidth: 1, borderColor: paper.color.surfaceChip, backgroundColor: paper.color.surfaceGlass, paddingHorizontal: 16, paddingVertical: 10 },
  primary: { flex: 1, minHeight: 56, borderRadius: paper.radius.full, backgroundColor: paper.color.textPrimary, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  secondary: { minHeight: 56, paddingHorizontal: 22, borderRadius: paper.radius.full, backgroundColor: paper.color.surfaceChip, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  length: { gap: 6, marginTop: 14 },
  preset: { height: 34, paddingHorizontal: 12, borderRadius: 10, borderWidth: 1, borderColor: paper.color.surfaceChip, justifyContent: 'center' },
  presetOn: { backgroundColor: paper.color.textPrimary, borderColor: paper.color.textPrimary },
  stepper: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  dialWrap: { width: '78%', maxWidth: 320, aspectRatio: 1, alignSelf: 'center', marginVertical: 'auto' },
  dialCenter: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', gap: 6 },
  controls: { flexDirection: 'row', gap: 10, marginTop: 14 },
  steps: { borderRadius: paper.radius.lg, borderWidth: 1, borderColor: paper.color.surfaceChip, backgroundColor: paper.color.surfaceGlass, padding: 14, gap: 4, marginTop: 16 },
  stepRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 40 },
  box: { width: 20, height: 20, borderRadius: 6, borderWidth: 1.5, borderColor: paper.color.surfaceSelected, alignItems: 'center', justifyContent: 'center' },
  donePill: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: paper.color.pathFill, borderRadius: paper.radius.full, paddingHorizontal: 12, height: 28 },
  next: { gap: 12, backgroundColor: paper.color.surfaceGlass, borderWidth: 1, borderColor: paper.color.surfaceChip, borderRadius: paper.radius.xl, padding: 20 },
  nextWhy: { backgroundColor: paper.color.intelFill, borderWidth: 1, borderColor: paper.color.intelLine, borderRadius: paper.radius.md, padding: 12 },
  confirmScrim: { ...StyleSheet.absoluteFill, backgroundColor: paper.color.scrim, justifyContent: 'flex-end', padding: 16, paddingBottom: 40 },
  confirm: { backgroundColor: paper.color.sheet, borderRadius: paper.radius.xl, borderWidth: 1, borderColor: paper.color.surfaceChip, padding: 20, gap: 10 },
  review: { flexGrow: 1, padding: 22, gap: 22 },
  stats: { flexDirection: 'row', borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: paper.color.surfaceChip, marginTop: 6 },
  dot: { flex: 1, height: 42, borderRadius: 10, borderWidth: 1, borderColor: paper.color.surfaceChip, alignItems: 'center', justifyContent: 'center' },
  input: { minHeight: 64, borderRadius: paper.radius.lg, borderWidth: 1, borderColor: paper.color.surfaceChip, backgroundColor: paper.color.menu, padding: 14, color: paper.color.textPrimary, fontSize: 16, textAlignVertical: 'top' },
});
