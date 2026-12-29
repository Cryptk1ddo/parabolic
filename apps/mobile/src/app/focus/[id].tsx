import { useEffect, useMemo, useRef, useState } from 'react';
import { BackHandler, Platform, StyleSheet, Text, View, useWindowDimensions, type HostInstance } from 'react-native';
import Animated, {
  Easing, FadeInDown, ReduceMotion, cancelAnimation, interpolate, useAnimatedStyle, useSharedValue, withDelay, withSpring, withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useLocalSearchParams } from 'expo-router';
import { useShallow } from 'zustand/react/shallow';
import { MINUTE, formatDuration, formatHM } from '@parabolic/shared';
import { LOW_CAPACITY_THRESHOLD } from '@parabolic/scheduler';

import { FocusDial } from '@/components/focus/focus-dial';
import { Review } from '@/components/focus/review';
import { GlowBackground } from '@/components/home/glow-background';
import { Press } from '@/components/press';
import { Button, Icon, T } from '@/design/primitives';
import { paper } from '@/design/paper-tokens';
import { haptic, spring } from '@/design/motion';
import { openFocus } from '@/components/focus/open';
import { focusElapsedMs, liveFocus, pauseFocus, resumeFocus, type ActiveFocus } from '@/state/active-focus';
import { useEngineInput } from '@/state/engine';
import { clock, defaultLength, dialLine, eventTurns, faceMinutes, nextEvent, snapPoints } from '@/state/focus';
import { useStore } from '@/state/store';

/** How long "Start now" waits before starting by itself. */
const FUSE_MS = 3000;
/** When the opening has settled and the fuse may run. */
const SETTLED_MS = 700;
const DIAL_FROM = 0.25;

type Phase = 'ready' | 'run' | 'review';

/**
 * Focus (PAR-072; Paper: "Round 8 / Focus"). A kitchen-timer dial that knows the next fixed event. Opens over the screen
 * it came from: ink fades in, the dial rises from the Start button that was tapped and sweeps to the planned length,
 * then "Start now" runs a 3 s fuse. Dragging the dial or picking a length stops the fuse.
 *
 * A started session is saved (PAR-164) on start, pause, resume, a longer length and finish, never on the tick. Opened
 * again for a saved one, the screen goes straight to running, paused or review.
 */
export default function FocusScreen() {
  const { id, ox, oy } = useLocalSearchParams<{ id: string; ox?: string; oy?: string }>();
  const task = useStore(s => s.tasks.find(t => t.id === id));
  const project = useStore(s => s.projects.find(p => p.id === task?.projectId));
  const { events, tz, demo, toggleStep } = useStore(useShallow(s => ({ events: s.events, tz: s.settings.timeZone, demo: s.clockMode === 'demo', toggleStep: s.toggleStep })));
  const { width: SW, height: SH } = useWindowDimensions();

  // The clock: the store's time at mount, then device time since. In demo mode ×60 can speed both up.
  const [mountAt] = useState(() => {
    const s = useStore.getState();
    return s.clockMode === 'device' ? Date.now() : s.now;
  });
  // The saved session for this task, if one is open; this screen is then the only thing that changes it.
  const [session, setSession] = useState<ActiveFocus | null>(() => {
    const open = useStore.getState().activeFocus;
    return open?.taskId === id ? open : null;
  });
  const setActiveFocus = useStore(s => s.setActiveFocus);
  const keep = (next: ActiveFocus) => { setSession(next); setActiveFocus(next); };
  const input = useEngineInput();
  const liveCapacity = useMemo(() => input.capacity.at(input.now).value, []); // eslint-disable-line react-hooks/exhaustive-deps
  const capacityAtStart = session?.capacityAtStart ?? liveCapacity;
  const [plannedStart] = useState(() => (session ? session.plannedStart : task?.scheduledAt)); // finishing clears it; time-to-start needs it
  const low = capacityAtStart < LOW_CAPACITY_THRESHOLD;

  const firstEvent = useMemo(() => nextEvent(events, mountAt), []); // eslint-disable-line react-hooks/exhaustive-deps
  const untilMin = firstEvent ? (firstEvent.start - mountAt) / MINUTE : undefined;
  const estimate = task?.estimateMin ?? 25;
  const snaps = useMemo(() => snapPoints({ estimate, untilMin, untilTitle: firstEvent?.title }), [estimate, untilMin, firstEvent?.title]);

  const [picked, setPicked] = useState(() => defaultLength({ estimate, low, untilMin }));
  const planned = session?.plannedMin ?? picked;
  const [wallSec, setWallSec] = useState(0);
  const [pausedAt, setPausedAt] = useState(mountAt);
  const [armed, setArmed] = useState(true);
  const [fast, setFast] = useState(false);
  const [confirmExit, setConfirmExit] = useState(false);
  const wall = useRef(0);
  // Steps are counted in device time: with the demo clock, `mountAt` is the store's time instead.
  const last = useRef<number | null>(null);
  useEffect(() => { last.current ??= Date.now(); }, []);
  /** Moves the session clock to this moment and returns it, so what is saved is exact even between ticks. */
  const advance = () => {
    const n = Date.now();
    wall.current += ((n - (last.current ?? n)) / 1000) * (fast ? 60 : 1);
    last.current = n;
    setWallSec(wall.current);
    return mountAt + wall.current * 1000;
  };

  const now = mountAt + wallSec * 1000;
  const elapsedSec = session ? focusElapsedMs(session, now) / 1000 : 0;
  const timeUp = session != null && elapsedSec >= planned * 60;
  const phase: Phase = !session ? 'ready' : session.ended || timeUp ? 'review' : 'run';
  const running = phase === 'run' && session?.runningSince != null;
  const pausedSec = phase === 'run' && !running ? Math.max(0, (now - pausedAt) / 1000) : 0;
  const interruptions = session?.interruptions ?? 0;
  const face = faceMinutes(planned, estimate);
  const remaining = Math.max(0, planned * 60 - elapsedSec);
  const event = nextEvent(events, now);
  const endsAt = now + remaining * 1000;
  const line = dialLine({ now, endsAt, event, tz, running: phase === 'run' });
  const tone = phase === 'run' && !running ? paper.color.accentYellow : paper.color.accentCobalt;

  /* ---------- Opening ---------- */
  const veil = useSharedValue(0);
  const rise = useSharedValue(0);
  const sweep = useSharedValue(0);
  const fuse = useSharedValue(0);
  const dialRef = useRef<HostInstance>(null);
  const [center, setCenter] = useState<{ x: number; y: number } | null>(null);
  const origin = { x: ox != null ? Number(ox) : SW / 2, y: oy != null ? Number(oy) : SH * 0.85 };
  const fuseTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const closing = useRef(false);

  const measure = () => dialRef.current?.measureInWindow((x, y, w, h) => {
    if (!center) setCenter({ x: x + w / 2, y: y + h / 2 });
  });

  useEffect(() => {
    veil.set(withTiming(1, { duration: 180, easing: Easing.out(Easing.quad), reduceMotion: ReduceMotion.System }));
  }, [veil]);

  useEffect(() => {
    if (!center) return;
    rise.set(withDelay(120, withSpring(1, spring.zoom)));
    sweep.set(withDelay(200, withTiming(1, { duration: 420, easing: Easing.out(Easing.cubic), reduceMotion: ReduceMotion.System }, done => {
      if (done) scheduleOnRN(haptic.tick);
    })));
  }, [center, rise, sweep]);

  const begin = () => {
    if (fuseTimer.current) clearTimeout(fuseTimer.current);
    cancelAnimation(fuse);
    // Another Focus screen may have started one since this opened: there is only ever one session.
    const s = useStore.getState();
    const open = liveFocus(s.activeFocus, s.tasks);
    if (open?.taskId === id) { setSession(open); return; }
    if (open) { openFocus(id, undefined, true); return; }
    haptic.firm();
    const at = advance();
    keep({
      taskId: id, startedAt: at, plannedMin: planned, activeMs: 0, runningSince: at, interruptions: 0, capacityAtStart,
      ...(plannedStart != null ? { plannedStart } : {}),
    });
  };
  const pause = () => {
    if (!session) return;
    const at = advance();
    setPausedAt(at);
    keep({ ...pauseFocus(session, at), interruptions: session.interruptions + 1 });
  };
  const resume = () => { if (session) keep(resumeFocus(session, advance())); };
  const finishEarly = () => { if (session) keep({ ...pauseFocus(session, advance()), ended: true }); };
  const keepWorking = () => {
    if (!session) return;
    const at = advance();
    keep(resumeFocus(timeUp ? { ...session, activeMs: focusElapsedMs(session, at), runningSince: null, plannedMin: session.plannedMin + 10 } : session, at));
  };
  const disarm = () => {
    if (!armed) return;
    setArmed(false);
    if (fuseTimer.current) clearTimeout(fuseTimer.current);
    cancelAnimation(fuse);
    fuse.set(withTiming(0, { duration: 160, reduceMotion: ReduceMotion.System }));
  };

  // The fuse: a timer starts the session; the bar only shows it, so Reduce Motion can't skip the wait.
  useEffect(() => {
    if (phase !== 'ready' || !armed || !center) return;
    const lit = setTimeout(() => {
      fuse.set(withTiming(1, { duration: FUSE_MS, easing: Easing.linear, reduceMotion: ReduceMotion.Never }));
      fuseTimer.current = setTimeout(begin, FUSE_MS);
    }, SETTLED_MS);
    return () => { clearTimeout(lit); if (fuseTimer.current) clearTimeout(fuseTimer.current); };
  }, [phase, armed, center]); // eslint-disable-line react-hooks/exhaustive-deps

  const leave = () => { if (router.canGoBack()) router.back(); else router.replace('/'); };
  const close = () => {
    if (closing.current) return;
    closing.current = true;
    if (fuseTimer.current) clearTimeout(fuseTimer.current);
    haptic.tap();
    rise.set(withTiming(0, { duration: 200, easing: Easing.in(Easing.quad), reduceMotion: ReduceMotion.System }));
    veil.set(withTiming(0, { duration: 220, reduceMotion: ReduceMotion.System }, done => { if (done) scheduleOnRN(leave); }));
  };
  const discard = () => {
    if (session) setActiveFocus(null);
    close();
  };
  /** From the review: an open session blocks the next one, so it can be dropped here too. Undo brings it back. */
  const discardFinished = () => {
    const dropped = session;
    haptic.tap();
    setActiveFocus(null);
    useStore.getState().showToast('Session discarded', () => { if (dropped && !useStore.getState().activeFocus) setActiveFocus(dropped); });
    leave();
  };
  const askClose = () => (phase === 'run' && elapsedSec >= 20 ? setConfirmExit(true) : discard());

  useEffect(() => {
    if (Platform.OS === 'web') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (confirmExit) setConfirmExit(false);
      else if (phase !== 'review') askClose();
      else return false;
      return true;
    });
    return () => sub.remove();
  }); // re-bound each render so it sees the current phase

  /* ---------- Clock ---------- */
  useEffect(() => {
    if (phase === 'review') return;
    const iv = setInterval(advance, 250);
    return () => clearInterval(iv);
  }, [phase, fast]); // eslint-disable-line react-hooks/exhaustive-deps

  // The planned time ran out: the session is finished and saved as such, once.
  useEffect(() => {
    if (!session || session.ended || !timeUp) return;
    keep({ ...pauseFocus(session, mountAt + wall.current * 1000), ended: true });
    haptic.success();
  }, [timeUp]); // eslint-disable-line react-hooks/exhaustive-deps

  const veilStyle = useAnimatedStyle(() => ({ opacity: veil.get() }));
  const dialStyle = useAnimatedStyle(() => {
    const r = rise.get();
    const s = DIAL_FROM + (1 - DIAL_FROM) * r;
    const c = center ?? origin;
    return {
      opacity: interpolate(r, [0, 0.15], [0, 1], 'clamp'),
      transform: [{ translateX: (origin.x - c.x) * (1 - r) }, { translateY: (origin.y - c.y) * (1 - r) }, { scale: s }],
    };
  });
  const fuseStyle = useAnimatedStyle(() => ({ width: `${fuse.get() * 100}%` }));

  if (!task) {
    return (
      <SafeAreaView style={styles.screen}>
        <View style={{ padding: 24, gap: 16 }}>
          <T v="title">This task no longer exists.</T>
          <Button kind="secondary" label="Go back" onPress={leave} />
        </View>
      </SafeAreaView>
    );
  }

  if (phase === 'review') {
    return (
      <Review
        taskId={task.id} title={task.title} estimate={task.estimateMin} steps={task.steps.filter(s => !s.done).map(s => s.text)}
        planned={planned} activeMin={Math.max(1, Math.round(elapsedSec / 60))} startedAt={session?.startedAt ?? mountAt} interruptions={interruptions}
        capacityAtStart={capacityAtStart} plannedStart={plannedStart}
        onResume={keepWorking} onDiscard={discardFinished}
      />
    );
  }

  const steps = task.steps;
  const stepIndex = steps.findIndex(s => !s.done);
  const step = stepIndex >= 0 ? steps[stepIndex] : undefined;
  const stepText = step?.text ?? (task.status === 'in_progress' && task.remaining ? task.remaining : task.firstStep);
  const stateText = phase === 'ready' ? (low ? 'Ready · low energy' : 'Ready')
    : running ? `Focusing · ${Math.floor(elapsedSec / 60)} min in` : `Paused · ${clock(pausedSec)}`;
  const choose = (m: number) => { disarm(); haptic.tick(); setPicked(m); };
  const delay = (i: number) => FadeInDown.delay(420 + i * 40).duration(260).reduceMotion(ReduceMotion.System);

  return (
    <View style={styles.root}>
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.veil, veilStyle]}><GlowBackground /></Animated.View>
      <SafeAreaView style={styles.flex}>
        <Animated.View style={[styles.flex, veilStyle]}>
          <View style={styles.top}>
            <Press to={0.92} accessibilityRole="button" accessibilityLabel={phase === 'ready' ? 'Close without starting' : 'Leave this session'} onPress={askClose} style={styles.close}>
              <Icon n="x" s={16} />
            </Press>
            <View style={styles.pill} accessibilityLiveRegion="polite">
              <View style={[styles.pillDot, { backgroundColor: tone }]} />
              <Text style={styles.pillText}>{stateText}</Text>
            </View>
            {demo ? (
              <Press accessibilityRole="switch" accessibilityState={{ checked: fast }} accessibilityLabel="Demo: run the timer 60 times faster"
                onPress={() => { haptic.tick(); setFast(f => !f); }} style={[styles.close, fast && { backgroundColor: paper.color.intelFill }]}>
                <Text style={[styles.fast, fast && { color: paper.color.accentCobalt }]}>×60</Text>
              </Press>
            ) : <View style={styles.close} />}
          </View>

          <Animated.View entering={delay(0)} style={styles.headline}>
            {project?.name ? <Text style={styles.eyebrow}>{project.name}</Text> : null}
            <Text style={styles.title} numberOfLines={3}>{task.title}</Text>
          </Animated.View>
        </Animated.View>

        {/* Measured untransformed, so the rise knows where the dial will land. */}
        <View ref={dialRef} onLayout={measure} style={styles.dial}>
        <Animated.View style={dialStyle}
          accessible accessibilityRole="adjustable"
          accessibilityLabel={`${clock(remaining).replace(':', ' minutes ')} seconds left. Ends ${formatHM(endsAt, tz)}.`}
          accessibilityActions={phase === 'ready' ? [{ name: 'increment' }, { name: 'decrement' }] : []}
          onAccessibilityAction={e => choose(Math.max(5, Math.min(120, planned + (e.nativeEvent.actionName === 'increment' ? 5 : -5))))}>
          <FocusDial size={Math.min(300, SW - 80)} minutes={remaining / 60} face={face} tone={tone} sweep={sweep}
            eventAt={eventTurns(now, event, face)} snaps={snaps} draggable={phase === 'ready'}
            onDragStart={disarm} onDrag={m => { haptic.tick(); setPicked(m); }}>
            <Text style={[styles.numeral, phase === 'run' && !running && { color: paper.color.textSecondary }]}>{clock(remaining)}</Text>
            <Text style={styles.ends}>
              ends <Text style={[styles.endsTime, phase === 'run' && !running && { color: paper.color.accentYellow }]}>{formatHM(endsAt, tz)}</Text>
              {phase === 'run' && !running ? ' if you resume now' : ''}
            </Text>
          </FocusDial>
        </Animated.View>
        </View>

        <Animated.View entering={delay(1)} style={styles.middle}>
          {line && (
            <View style={styles.line}>
              <View style={styles.lineMark} />
              <Text style={[styles.lineText, line.tone === 'warn' && { color: paper.color.accentYellow }]}>{line.text}</Text>
            </View>
          )}
          {phase === 'ready' && (
            <View style={styles.snaps} accessibilityRole="radiogroup" accessibilityLabel="Session length">
              {snaps.map(s => {
                const on = planned === s.min;
                return (
                  <Press key={s.kind} to={0.94} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={s.label}
                    onPress={() => choose(s.min)} style={[styles.snap, on && styles.snapOn]}>
                    {s.kind === 'until' && <View style={styles.snapMark} />}
                    <Text style={[styles.snapText, on && { color: paper.color.bg }]}>{s.label}</Text>
                  </Press>
                );
              })}
            </View>
          )}
        </Animated.View>

        <View style={styles.bottom}>
          {stepText ? (
            <Animated.View entering={delay(2)} style={styles.step}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={styles.stepLabel}>
                  {phase === 'ready' ? 'First step' : 'Now'}{step ? ` · ${stepIndex + 1} of ${steps.length}` : ''}
                </Text>
                <Text style={styles.stepText} numberOfLines={2}>{stepText}</Text>
              </View>
              {step && (
                <Press to={0.9} accessibilityRole="button" accessibilityLabel={`Mark step done: ${step.text}`}
                  onPress={() => { haptic.success(); toggleStep(task.id, step.id); }} style={styles.check}>
                  <Icon n="check" s={16} c={paper.color.textSecondary} w={2.6} />
                </Press>
              )}
            </Animated.View>
          ) : null}

          <Animated.View entering={delay(3)} style={{ gap: 10 }}>
            {phase === 'ready' ? (
              <Press to={0.97} accessibilityRole="button" accessibilityLabel={`Start ${formatDuration(planned)} of focus now`} onPress={begin} style={styles.primary}>
                <Icon n="play" s={14} c={paper.color.bg} />
                <Text style={styles.primaryText}>Start now</Text>
                <Animated.View pointerEvents="none" style={[styles.fuse, fuseStyle]} />
              </Press>
            ) : (
              <View style={styles.controls}>
                <Press to={0.97} accessibilityRole="button" accessibilityLabel={running ? 'Pause' : 'Resume'}
                  onPress={() => { haptic.tap(); if (running) pause(); else resume(); }}
                  style={[styles.primary, { flex: 1 }]}>
                  <Icon n={running ? 'pause' : 'play'} s={16} c={paper.color.bg} />
                  <Text style={styles.primaryText}>{running ? 'Pause' : 'Resume'}</Text>
                </Press>
                <Press to={0.95} accessibilityRole="button" accessibilityLabel="Finish the session" onPress={() => { haptic.firm(); finishEarly(); }} style={styles.secondary}>
                  <Icon n="check" s={16} w={2.6} />
                  <Text style={styles.secondaryText}>Finish</Text>
                </Press>
              </View>
            )}
            <Text style={styles.hint}>
              {phase === 'ready'
                ? (armed ? 'Starts by itself in a moment. Drag the dial to change the length.' : 'Drag the dial or pick a length, then start.')
                : !running ? 'Nothing is lost. The end time moves with the pause.'
                  : step ? 'Tick the step when it’s done. The next one moves up.' : low ? 'Shorter block today. Easy does it.' : ' '}
            </Text>
          </Animated.View>
        </View>
      </SafeAreaView>

      {confirmExit && (
        <Animated.View entering={FadeInDown.duration(200).reduceMotion(ReduceMotion.System)} style={styles.confirmScrim}>
          <View style={styles.confirm}>
            <T v="heading" style={{ textAlign: 'center' }}>Leave this session?</T>
            <T v="callout" c={paper.color.textSecondary} style={{ textAlign: 'center' }}>You’ve focused for {formatDuration(Math.max(1, Math.round(elapsedSec / 60)))}.</T>
            <Button label="Keep going" onPress={() => setConfirmExit(false)} />
            <Button kind="secondary" label="Log it as partial progress" onPress={() => { setConfirmExit(false); finishEarly(); }} />
            <Button kind="danger" label="Discard session" onPress={() => { setConfirmExit(false); discard(); }} />
          </View>
        </Animated.View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  screen: { flex: 1, backgroundColor: paper.color.bg },
  veil: { backgroundColor: paper.color.bg },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, height: 48 },
  close: { width: 44, height: 44, borderRadius: 999, backgroundColor: paper.color.surfaceChip, alignItems: 'center', justifyContent: 'center' },
  fast: { color: paper.color.textTertiary, fontSize: 11, fontWeight: '800' },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 32, paddingHorizontal: 12, borderRadius: 999, backgroundColor: paper.color.surfaceChip },
  pillDot: { width: 8, height: 8, borderRadius: 4 },
  pillText: { color: paper.color.textPrimary, fontSize: 13, fontWeight: '700', fontVariant: ['tabular-nums'] },
  headline: { alignItems: 'center', gap: 6, paddingHorizontal: 32, paddingTop: 20 },
  eyebrow: { color: paper.color.accentCobalt, ...paper.type.label },
  title: { color: paper.color.textPrimary, ...paper.type.title, textAlign: 'center' },
  dial: { alignSelf: 'center', marginTop: 24 },
  numeral: { color: paper.color.textPrimary, fontSize: 72, lineHeight: 80, fontWeight: '700', letterSpacing: -2.9, fontVariant: ['tabular-nums'] },
  ends: { color: paper.color.textSecondary, fontSize: 15, lineHeight: 21 },
  endsTime: { color: paper.color.textPrimary, fontWeight: '700' },
  middle: { alignItems: 'center', gap: 16, paddingTop: 20, paddingHorizontal: 16 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  lineMark: { width: 4, height: 14, borderRadius: 2, backgroundColor: paper.color.textTertiary },
  lineText: { color: paper.color.textSecondary, fontSize: 15, lineHeight: 21 },
  snaps: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8 },
  snap: { minHeight: 44, paddingHorizontal: 14, borderRadius: 999, backgroundColor: paper.color.surfaceChip, flexDirection: 'row', alignItems: 'center', gap: 6 },
  snapOn: { backgroundColor: paper.color.fabFill },
  snapMark: { width: 3, height: 12, borderRadius: 2, backgroundColor: paper.color.textTertiary },
  snapText: { color: paper.color.textPrimary, fontSize: 13, fontWeight: '700' },
  bottom: { marginTop: 'auto', gap: 12, paddingHorizontal: 16, paddingBottom: 12 },
  step: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 14, paddingHorizontal: 16, borderRadius: paper.radius.lg, backgroundColor: paper.color.surfaceGlass, borderWidth: 1, borderColor: paper.color.surfaceChip },
  stepLabel: { color: paper.color.textTertiary, ...paper.type.label },
  stepText: { color: paper.color.textPrimary, fontSize: 17, lineHeight: 22, fontWeight: '700' },
  check: { width: 44, height: 44, borderRadius: 999, borderWidth: 2, borderColor: '#DCE8FF59', alignItems: 'center', justifyContent: 'center' },
  controls: { flexDirection: 'row', gap: 8 },
  primary: { height: 56, borderRadius: 999, backgroundColor: paper.color.fabFill, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, overflow: 'hidden' },
  primaryText: { color: paper.color.bg, fontSize: 15, fontWeight: '800' },
  fuse: { position: 'absolute', left: 0, bottom: 0, height: 4, backgroundColor: paper.color.accentCobalt },
  secondary: { height: 56, paddingHorizontal: 22, borderRadius: 999, backgroundColor: paper.color.surfaceChip, flexDirection: 'row', alignItems: 'center', gap: 8 },
  secondaryText: { color: paper.color.textPrimary, fontSize: 15, fontWeight: '700' },
  hint: { color: paper.color.textSecondary, fontSize: 13, lineHeight: 18, textAlign: 'center' },
  confirmScrim: { ...StyleSheet.absoluteFill, backgroundColor: paper.color.scrim, justifyContent: 'flex-end', padding: 16, paddingBottom: 40 },
  confirm: { backgroundColor: paper.color.sheet, borderRadius: paper.radius.xl, borderWidth: 1, borderColor: paper.color.surfaceChip, padding: 20, gap: 10 },
});
