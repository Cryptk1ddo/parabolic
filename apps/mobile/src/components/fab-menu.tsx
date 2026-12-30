import { memo, useEffect, useRef, useState, type RefObject } from 'react';
import { AppState, BackHandler, Platform, Pressable, StyleSheet, Text, View, useWindowDimensions, type GestureResponderEvent, type HostInstance, type LayoutChangeEvent } from 'react-native';
import Animated, {
  Easing, ReduceMotion, interpolate, useAnimatedProps, useAnimatedReaction, useAnimatedStyle, useDerivedValue, useReducedMotion, useSharedValue,
  withDelay, withSpring, withTiming, type SharedValue,
} from 'react-native-reanimated';
import Svg, { Circle, Defs, LinearGradient, Path, RadialGradient, Rect, Stop } from 'react-native-svg';
import { GestureDetector, useCompetingGestures, usePanGesture, useTapGesture } from 'react-native-gesture-handler';
import { scheduleOnRN } from 'react-native-worklets';
import { BlurView } from 'expo-blur';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { tapPoint, type Point } from '@/components/focus/open';
import { Press } from '@/components/press';
import { home } from '@/design/home-tokens';
import { paper } from '@/design/paper-tokens';
import { Icon } from '@/design/primitives';
import { MORPH_STAGGER_MS, haptic, hold, landing, spring } from '@/design/motion';
import { HOLD_FAB, HOLD_NONE, HOLD_PILL, dictatedTitle, holdTarget } from '@/state/fab-hold';
import { useStore } from '@/state/store';
import { recordVoiceError } from '@/voice/diagnostics';
import { DICTATION_PROBLEM, useDictation, type DictationProblem, type Said } from '@/voice/dictation';

export interface FabAction {
  key: string;
  title: string;
  subtitle: string;
  /** Icon name from the app's icon set, drawn in a small dark disk. */
  icon: string;
  /** The most-used action. The FAB stretches into it as a white pill, so its icon is the FAB's own plus. One per menu. */
  primary?: boolean;
  /** `at` is where the finger lifted (tap or hold-and-release), for actions that open from that point. */
  onPress(at?: Point): void;
}

const ROW_H = 60;
const ROW_GAP = 4;
const LIST_GAP = 20; // between the lowest row and the pill
const PILL_GAP = 10; // between the pill and the close disk
const DISK = 44; // a row's icon disk, centred in a FAB-wide slot
const GLYPH = 22;
const GLYPH_LEFT = 15; // keeps the plus exactly where it sat in the circle
const LABEL_LEFT = GLYPH_LEFT + GLYPH + 10;
const LABEL_RIGHT = 22;
const LABEL_FALLBACK = 88; // "Add a task" at 17/800, until it is measured
const ROWS_FROM_MS = 70;
const CLOSE_MS = 140;
const SIDE = 24; // the list never runs closer than this to the left edge
const RING_R = 35; // the charge ring, 9 pt outside the button
const RING = 2 * Math.PI * RING_R;
const HALO = 180;
const GLOW_H = 260; // the light along the bottom edge while talking
const BARS = [0.55, 0.85, 1, 0.75, 0.5];

const AnimatedCircle = Animated.createAnimatedComponent(Circle);
const fade = (ms: number, ease: (t: number) => number) => withTiming(0, { duration: ms, easing: ease, reduceMotion: ReduceMotion.System });
const clamp01 = (x: number) => { 'worklet'; return Math.min(1, Math.max(0, x)); };

type Talk = 'idle' | 'starting' | 'abandoned' | 'live';

/**
 * Quick actions (Paper: "Round 6 / FAB open · hand-off" and "· motion"). The white circle stretches left into the
 * primary action, carrying its plus; a dark close disk is left where the circle sat, so the menu closes from the spot
 * that opened it. The other actions rise above on the blurred backdrop, right-aligned over one icon column, nearest
 * the thumb first. Closing folds the pill back into the circle.
 *
 * Press and hold (FAB hold lab): a ring charges round the button, and at `hold.commitMs` the menu blooms under the
 * finger. Slide to an action and let go to run it; let go on the button to keep the menu open; let go anywhere else
 * to cancel. Keeping still on the button starts talking (`onDictated`): letting go opens Capture with the words,
 * sliding left cancels. With nothing to recognise speech, `onNoVoice` runs instead. Every action stays reachable by tapping, so the hold is never the only way in.
 */
export const FabMenu = memo(function FabMenu({ actions, blurTarget, inset, onDictated, onNoVoice }: {
  actions: FabAction[]; blurTarget?: RefObject<HostInstance | null>;
  /** Distance from the right and bottom edges; the portrait default is 25 and 50. Landscape sits closer to the corner. */
  inset?: { right: number; bottom: number };
  /** Receives what was said. Without it, holding still does nothing more. */
  onDictated?(said: Said): void;
  /** Talking was asked for and no recogniser is ready. Nothing was recorded. */
  onNoVoice?(): void;
}) {
  const { width: W, height: H } = useWindowDimensions();
  const reduce = useReducedMotion();
  const showToast = useStore(s => s.showToast);
  const insets = useSafeAreaInsets();
  const [mounted, setMounted] = useState(false);
  const [open, setOpen] = useState(false);
  const [talking, setTalking] = useState(false);
  const [armed, setArmed] = useState(false);
  const backdrop = useSharedValue(0);
  const pill = useSharedValue(0); // 0 is the circle, 1 is the pill
  const disk = useSharedValue(0);
  const labelW = useSharedValue(LABEL_FALLBACK);
  // The hold.
  const pressed = useSharedValue(0);
  const charge = useSharedValue(0); // eased, 0 to 1 by commit
  const phase = useSharedValue(0); // 0 idle or opened by a tap, 1 picking, 2 talking
  const target = useSharedValue(HOLD_NONE);
  const cancelArmed = useSharedValue(0);
  const voice = useSharedValue(0);
  const level = useSharedValue(0);
  const talk = useRef<Talk>('idle');
  const turns = useRef(0); // a newer hold outdates what an older start() answers
  const talkTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const handsFree = useRef(false);
  const [handsFreeOn, setHandsFree] = useState(false);
  const dictation = useDictation(level);

  const fab = home.layout.fab;
  const fabLeft = W - (inset?.right ?? home.layout.fabRight) - fab;
  const fabTop = H - (inset?.bottom ?? home.layout.fabBottom) - fab;
  const primary = actions.find(a => a.primary) ?? actions[actions.length - 1];
  const rest = actions.filter(a => a !== primary);
  const listH = rest.length * ROW_H + Math.max(0, rest.length - 1) * ROW_GAP;
  const talkable = onDictated != null && Platform.OS !== 'web';
  const layout = { fabLeft, fabTop, fab, rows: rest.length, rowH: ROW_H, rowGap: ROW_GAP, listGap: LIST_GAP, side: SIDE, pillGap: PILL_GAP };

  const bloom = () => {
    setMounted(true);
    setOpen(true);
    haptic.firm();
    backdrop.set(withTiming(1, { duration: 200, easing: Easing.out(Easing.quad), reduceMotion: ReduceMotion.System }));
    pill.set(withSpring(1, spring.handoff));
    disk.set(withDelay(40, withSpring(1, spring.snappy), ReduceMotion.System));
  };
  const show = () => bloom();
  const hide = (after?: () => void) => {
    clearTalkTimer();
    if (talk.current === 'live' || talk.current === 'starting') dictation.cancel();
    if (talk.current === 'starting') talk.current = 'abandoned';
    else talk.current = 'idle';
    phase.set(0);
    target.set(HOLD_NONE);
    cancelArmed.set(0);
    voice.set(withSpring(0, spring.snappy));
    handsFree.current = false;
    setHandsFree(false);
    setTalking(false);
    setArmed(false);
    setOpen(false);
    haptic.tap();
    backdrop.set(fade(200, Easing.in(Easing.quad)));
    disk.set(fade(200, Easing.in(Easing.quad)));
    pill.set(withSpring(0, landing(spring.handoff), done => { if (done) scheduleOnRN(setMounted, false); }));
    after?.();
  };

  function clearTalkTimer() {
    if (talkTimer.current) clearTimeout(talkTimer.current);
    talkTimer.current = null;
  }
  const armTalk = () => {
    clearTalkTimer();
    if (talkable) talkTimer.current = setTimeout(() => { void startTalk(); }, hold.talkAfterMs);
  };

  const commit = () => { bloom(); if (talkable) dictation.prepare(); armTalk(); };
  const onTarget = (t: number) => {
    haptic.tick();
    if (t === HOLD_FAB) armTalk(); else clearTalkTimer();
  };
  const onArm = (a: boolean) => { setArmed(a); haptic.tick(); };

  /** Talking stopped while the menu is still up: back to picking under the finger, or to the open menu. */
  const stopTalking = () => {
    talk.current = 'idle';
    phase.set(handsFree.current ? 0 : 1);
    if (handsFree.current) target.set(HOLD_NONE);
    handsFree.current = false;
    setHandsFree(false);
    setTalking(false);
    setArmed(false);
    cancelArmed.set(0);
    voice.set(withSpring(0, spring.snappy));
  };

  const startTalk = async () => {
    talkTimer.current = null;
    if (phase.get() !== 1 || target.get() !== HOLD_FAB) return;
    phase.set(2);
    talk.current = 'starting';
    setTalking(true);
    haptic.tap();
    voice.set(withSpring(1, spring.morph));
    const turn = ++turns.current;
    const problem = await dictation.start();
    if (turn !== turns.current) return; // a newer hold owns the menu and has already cancelled this one
    const abandoned = (talk.current as Talk) === 'abandoned'; // hide() may have run while start() awaited
    if (problem === 'no_pack') {
      talk.current = 'idle';
      if (!abandoned) { hide(); onNoVoice?.(); }
      return;
    }
    if (problem) {
      showToast(DICTATION_PROBLEM[problem]);
      if (!abandoned && phase.get() === 2) { haptic.warn(); stopTalking(); } else talk.current = 'idle';
      return;
    }
    if (abandoned) { dictation.cancel(); talk.current = 'idle'; return; }
    talk.current = 'live';
  };

  /** The recogniser gave up after listening began (no language pack, microphone taken). */
  function onProblem(p: DictationProblem) {
    if (talk.current !== 'live' || phase.get() !== 2) return; // already finishing: what was heard still counts
    dictation.cancel();
    haptic.warn();
    showToast(DICTATION_PROBLEM[p]);
    stopTalking();
  }

  /** Ends talking and hands the words to Capture. */
  const finishTalk = () => {
    talk.current = 'idle'; // hand the session to finish() so hide() doesn't cancel it
    hide();
    void dictation.finish().then(said => {
      if (!dictatedTitle(said.text)) { showToast('Didn’t catch that. Nothing saved.'); return; }
      haptic.success();
      onDictated?.(said);
    });
  };

  /** Screen readers: talk without holding. Tap the button to add, or anywhere else to cancel. */
  const talkHandsFree = () => {
    if (!talkable || mounted) return;
    handsFree.current = true;
    setHandsFree(true);
    bloom();
    phase.set(1);
    target.set(HOLD_FAB);
    void startTalk();
  };

  /** The finger lifted after the hold committed. */
  const release = (p: number, t: number, x: number, y: number) => {
    const at = { x, y };
    clearTalkTimer();
    if (p === 1) {
      const row = t >= 0 ? rest[t] : undefined;
      if (row) hide(() => row.onPress(at));
      else if (t === HOLD_PILL) hide(primary ? () => primary.onPress(at) : undefined);
      else if (t === HOLD_FAB) { phase.set(0); target.set(HOLD_NONE); } // stays open, as after a tap
      else hide();
      return;
    }
    if (talk.current === 'starting') { recordVoiceError('released_while_starting'); hide(); return; }
    if (cancelArmed.get() === 1) { hide(); haptic.warn(); showToast('Cancelled. Nothing saved.'); return; }
    finishTalk();
  };

  const finger = useSharedValue({ x: 0, y: 0 });
  const pan = usePanGesture({
    activateAfterLongPress: hold.commitMs,
    onBegin: () => {
      'worklet';
      pressed.set(withSpring(1, spring.snappy));
      charge.set(withDelay(hold.chargeFromMs, withTiming(1, { duration: hold.commitMs - hold.chargeFromMs, easing: Easing.in(Easing.quad), reduceMotion: ReduceMotion.Never })));
    },
    onActivate: () => {
      'worklet';
      phase.set(1);
      target.set(HOLD_FAB);
      scheduleOnRN(commit);
    },
    onUpdate: e => {
      'worklet';
      if (phase.get() === 1) {
        const t = holdTarget(fabLeft + e.x, fabTop + e.y, { ...layout, pillW: LABEL_LEFT + labelW.get() + LABEL_RIGHT });
        finger.set({ x: fabLeft + e.x, y: fabTop + e.y });
        if (t !== target.get()) { target.set(t); scheduleOnRN(onTarget, t); }
      } else if (phase.get() === 2) {
        const a = e.translationX < -hold.cancelSlidePt ? 1 : 0;
        if (a !== cancelArmed.get()) { cancelArmed.set(a); scheduleOnRN(onArm, a === 1); }
      }
    },
    onFinalize: () => {
      'worklet';
      pressed.set(withSpring(0, spring.snappy));
      charge.set(withTiming(0, { duration: 160 }));
      const p = phase.get();
      if (p !== 0) scheduleOnRN(release, p, target.get(), finger.get().x, finger.get().y);
    },
  });
  const tap = useTapGesture({ maxDuration: hold.commitMs, onActivate: () => { 'worklet'; scheduleOnRN(show); } });
  const gesture = useCompetingGestures(pan, tap);

  // Two light ticks while charging (a third of the way and two thirds, in time), then the firm commit.
  useAnimatedReaction(() => { const c = charge.get(); return c >= 4 / 9 ? 2 : c >= 1 / 9 ? 1 : 0; }, (n, prev) => {
    if (prev != null && n > prev && phase.get() === 0 && pressed.get() > 0.5) scheduleOnRN(haptic.tick);
  });

  useEffect(() => {
    if (!open || Platform.OS === 'web') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { hide(); return true; });
    return () => sub.remove();
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  // Leaving the app closes the menu and drops what was being said.
  useEffect(() => {
    if (!open) return;
    const sub = AppState.addEventListener('change', state => { if (state === 'background' || state === 'inactive') hide(); });
    return () => sub.remove();
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (dictation.problem) onProblem(dictation.problem.kind); }, [dictation.problem]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { clearTalkTimer(); if (talk.current !== 'idle') dictation.cancel(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // The button and its charge.
  const fabStyle = useAnimatedStyle(() => {
    const swell = reduce ? 0 : 0.07 * clamp01((charge.get() - 0.25) / 0.75);
    return { transform: [{ scale: 1 - 0.06 * pressed.get() + swell }] };
  });
  const ringStyle = useAnimatedStyle(() => ({ opacity: phase.get() === 0 ? clamp01(charge.get() * 8) : 0 }));
  const ringProps = useAnimatedProps(() => ({ strokeDashoffset: RING * (1 - Math.sqrt(charge.get())) }));
  const haloStyle = useAnimatedStyle(() => {
    const c = phase.get() === 0 ? charge.get() : 0;
    return { opacity: hold.glow * c, transform: [{ scale: reduce ? 1 : 0.55 + 0.6 * c }] };
  });

  // Picking: the row under the finger lifts, the rest step back.
  const focus = useDerivedValue<number>(() => withSpring(phase.get() === 1 && (target.get() >= 0 || target.get() === HOLD_PILL) ? 1 : 0, spring.snappy));
  const pillSel = useDerivedValue<number>(() => withSpring(phase.get() === 1 && target.get() === HOLD_PILL ? 1 : 0, spring.snappy));

  const backdropStyle = useAnimatedStyle(() => ({ opacity: backdrop.get() }));
  const pillStyle = useAnimatedStyle(() => {
    const g = pill.get();
    const width = interpolate(g, [0, 1], [fab, LABEL_LEFT + labelW.get() + LABEL_RIGHT]);
    const right = interpolate(g, [0, 1], [fabLeft + fab, fabLeft - PILL_GAP]);
    const s = pillSel.get();
    return { left: right - width, width, opacity: (1 - voice.get()) * (1 - 0.55 * focus.get() * (1 - s)), transform: [{ scale: 1 + 0.04 * s }] };
  });
  const labelStyle = useAnimatedStyle(() => ({ opacity: interpolate(pill.get(), [0.5, 0.9], [0, 1], 'clamp') }));
  const diskStyle = useAnimatedStyle(() => {
    const d = disk.get();
    return { opacity: Math.min(1, Math.max(0, d)), transform: [{ scale: interpolate(d, [0, 1], [0.6, 1]) }] };
  });
  const crossStyle = useAnimatedStyle(() => ({
    opacity: 1 - voice.get(),
    transform: [{ rotate: `${interpolate(disk.get(), [0, 1], [-45, 0], 'clamp')}deg` }],
  }));

  // Talking.
  const voiceStyle = useAnimatedStyle(() => ({ opacity: clamp01(voice.get()) }));
  const glowStyle = useAnimatedStyle(() => ({ opacity: hold.glow * clamp01(voice.get()) * (0.6 + 0.4 * level.get()) * (1 - cancelArmed.get()) }));
  const glowCancelStyle = useAnimatedStyle(() => ({ opacity: hold.glow * clamp01(voice.get()) * cancelArmed.get() }));
  const wordsStyle = useAnimatedStyle(() => ({ opacity: clamp01(voice.get()), transform: [{ translateY: reduce ? 0 : 12 * (1 - voice.get()) }] }));

  // Picking: say what the hold can do, once the finger is in it.
  const pickHintStyle = useAnimatedStyle(() => ({ opacity: withTiming(phase.get() === 1 ? 1 : 0, { duration: 160 }) }));

  const onLabel = (e: LayoutChangeEvent) => labelW.set(Math.ceil(e.nativeEvent.layout.width));

  if (!primary) return null;
  const accent = armed ? paper.color.danger : paper.color.accentCobalt;
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      {/* Always mounted: the hold's gesture lives on this view and has to survive the menu opening over it. */}
      <View style={{ position: 'absolute', left: fabLeft, top: fabTop, width: fab, height: fab }}
        importantForAccessibility={mounted ? 'no-hide-descendants' : 'auto'} accessibilityElementsHidden={mounted}>
        <Animated.View pointerEvents="none" style={[{ position: 'absolute', left: (fab - HALO) / 2, top: (fab - HALO) / 2, width: HALO, height: HALO }, haloStyle]}>
          <Svg width={HALO} height={HALO}>
            <Defs>
              <RadialGradient id="halo" cx="50%" cy="50%" r="50%">
                <Stop offset="0" stopColor={paper.color.accentCobalt} stopOpacity={0.55} />
                <Stop offset="0.4" stopColor={paper.color.accentCobalt} stopOpacity={0.22} />
                <Stop offset="1" stopColor={paper.color.accentCobalt} stopOpacity={0} />
              </RadialGradient>
            </Defs>
            <Rect width={HALO} height={HALO} fill="url(#halo)" />
          </Svg>
        </Animated.View>
        <Animated.View pointerEvents="none" style={[styles.ring, { left: fab / 2 - RING_R - 3, top: fab / 2 - RING_R - 3 }, ringStyle]}>
          <Svg width={(RING_R + 3) * 2} height={(RING_R + 3) * 2}>
            <Circle cx={RING_R + 3} cy={RING_R + 3} r={RING_R} stroke={paper.color.hairline} strokeWidth={3} fill="none" />
            <AnimatedCircle cx={RING_R + 3} cy={RING_R + 3} r={RING_R} stroke={paper.color.accentCobalt} strokeWidth={3} strokeLinecap="round" fill="none"
              strokeDasharray={RING} animatedProps={ringProps} transform={`rotate(-90 ${RING_R + 3} ${RING_R + 3})`} />
          </Svg>
        </Animated.View>
        <GestureDetector gesture={gesture}>
          <Animated.View accessible accessibilityRole="button" accessibilityLabel="Open quick actions"
            accessibilityHint={talkable ? 'Hold to pick an action, or hold still to add a task by voice' : 'Hold to pick an action'}
            accessibilityActions={talkable ? [{ name: 'activate' }, { name: 'talk', label: 'Add a task by voice' }] : [{ name: 'activate' }]}
            onAccessibilityAction={e => { if (e.nativeEvent.actionName === 'activate') show(); else if (e.nativeEvent.actionName === 'talk') talkHandsFree(); }}
            style={[styles.fab, { width: fab, height: fab, borderRadius: fab / 2 }, fabStyle]}>
            <Svg width={GLYPH} height={GLYPH} viewBox="0 0 22 22">
              <Path d="M11 3.5v15M3.5 11h15" stroke={paper.color.bg} strokeWidth={2.6} strokeLinecap="round" fill="none" />
            </Svg>
          </Animated.View>
        </GestureDetector>
      </View>

      {mounted && (
        <View style={StyleSheet.absoluteFill} pointerEvents={open ? 'auto' : 'none'} accessibilityViewIsModal>
          <Animated.View style={[StyleSheet.absoluteFill, backdropStyle]}>
            <Pressable accessibilityRole="button" accessibilityLabel="Close quick actions" onPress={() => hide()} style={StyleSheet.absoluteFill}>
              <BlurView intensity={65} tint="dark" style={StyleSheet.absoluteFill}
                {...(Platform.OS === 'android' && blurTarget ? { blurTarget, blurMethod: 'dimezisBlurViewSdk31Plus' as const } : {})} />
              <View style={[StyleSheet.absoluteFill, { backgroundColor: paper.color.scrimSoft }]} />
            </Pressable>
          </Animated.View>

          {talking && (
            <>
              <Animated.View pointerEvents="none" style={[styles.glow, { top: H - GLOW_H, width: W }, glowStyle]}>
                <EdgeGlow id="glow" w={W} from={paper.color.accentCobalt} to={paper.color.accentCobalt} />
              </Animated.View>
              <Animated.View pointerEvents="none" style={[styles.glow, { top: H - GLOW_H, width: W }, glowCancelStyle]}>
                <EdgeGlow id="glowCancel" w={W} from={paper.color.danger} to={paper.color.danger} />
              </Animated.View>
              <Animated.View pointerEvents="none" accessibilityLiveRegion="polite"
                style={[styles.words, { left: SIDE, width: fabLeft + fab - SIDE, height: fabTop - 24 }, wordsStyle]}>
                <Text style={[styles.heard, !dictation.heard && styles.listening, armed && styles.struck]}>{dictation.heard || 'Listening…'}</Text>
                <View style={styles.hintRow}>
                  <Text style={[styles.talkHint, styles.hintText]}>{talkHint(handsFreeOn, armed, dictation.capped)}</Text>
                  <Text style={[styles.talkHint, styles.lang]}>{dictation.lang === 'ru' ? 'RU' : 'EN'}</Text>
                </View>
              </Animated.View>
            </>
          )}

          <Animated.View pointerEvents="none" style={[styles.pickHint, { top: insets.top + 12 }, pickHintStyle]}>
            <View style={styles.pickHintPill}>
              <Text style={styles.pickHintText}>{talkable ? 'Slide to an action · keep still to talk' : 'Slide to an action and let go'}</Text>
            </View>
          </Animated.View>

          {/* Placed from the top, like the FAB: the overlay can be taller than the window on edge-to-edge Android, so `bottom` would drift. */}
          <View pointerEvents="box-none" style={[styles.list, { left: SIDE, width: fabLeft + fab - SIDE, top: fabTop - LIST_GAP - listH }]}>
            {rest.map((a, i) => (
              <ActionRow key={a.key} action={a} open={open && !talking} order={rest.length - 1 - i} index={i} target={target} focus={focus} slot={fab} onPress={e => hide(() => a.onPress(tapPoint(e)))} />
            ))}
          </View>

          <Animated.View style={[styles.disk, { left: fabLeft, top: fabTop, width: fab, height: fab, borderRadius: fab / 2 }, talking && { borderColor: accent, borderWidth: 2 }, diskStyle]}>
            <Pressable accessibilityRole="button" accessibilityLabel={talking ? 'Add what you said' : 'Close quick actions'}
              onPress={() => (talking && talk.current === 'live' ? finishTalk() : hide())} style={styles.center}>
              <Animated.View style={crossStyle}>
                <Svg width={20} height={20} viewBox="0 0 22 22">
                  <Path d="M5.7 5.7l10.6 10.6M16.3 5.7L5.7 16.3" stroke={paper.color.textPrimary} strokeWidth={2.2} strokeLinecap="round" fill="none" />
                </Svg>
              </Animated.View>
              {talking && (
                <Animated.View style={[StyleSheet.absoluteFill, styles.center, voiceStyle]}>
                  <View style={styles.bars}>
                    {BARS.map((k, i) => <Bar key={i} k={k} i={i} level={level} color={accent} />)}
                  </View>
                </Animated.View>
              )}
            </Pressable>
          </Animated.View>

          <Animated.View style={[styles.pill, { top: fabTop, height: fab, borderRadius: fab / 2 }, pillStyle]}>
            <Pressable accessibilityRole="button" accessibilityLabel={`${primary.title}. ${primary.subtitle}`} onPress={e => hide(() => primary.onPress(tapPoint(e)))} style={StyleSheet.absoluteFill}>
              <View style={[styles.glyph, { top: (fab - GLYPH) / 2 }]}>
                <Svg width={GLYPH} height={GLYPH} viewBox="0 0 22 22">
                  <Path d="M11 3.5v15M3.5 11h15" stroke={paper.color.bg} strokeWidth={2.6} strokeLinecap="round" fill="none" />
                </Svg>
              </View>
              {/* Wider than the pill ever gets, so the label is measured at its natural width and only clipped while the pill grows. */}
              <Animated.View style={[styles.labelBox, labelStyle]}>
                <Text style={styles.pillLabel} numberOfLines={1} onLayout={onLabel}>{primary.title}</Text>
              </Animated.View>
            </Pressable>
          </Animated.View>
        </View>
      )}
    </View>
  );
});

/** What ends the talking, said under the words. */
function talkHint(handsFree: boolean, armed: boolean, capped: boolean): string {
  if (handsFree) return capped ? '30 seconds is the most. Tap the button to add.' : 'Tap the button to add · tap outside to cancel';
  if (armed) return 'Let go to cancel';
  return capped ? '30 seconds is the most. Let go to add.' : 'Let go to add · slide left to cancel';
}

/** Light rising from the bottom edge while talking. */
function EdgeGlow({ id, w, from, to }: { id: string; w: number; from: string; to: string }) {
  return (
    <Svg width={w} height={GLOW_H}>
      <Defs>
        <LinearGradient id={id} x1="0" y1="1" x2="0" y2="0">
          <Stop offset="0" stopColor={from} stopOpacity={0.42} />
          <Stop offset="0.45" stopColor={to} stopOpacity={0.18} />
          <Stop offset="1" stopColor={to} stopOpacity={0} />
        </LinearGradient>
      </Defs>
      <Rect width={w} height={GLOW_H} fill={`url(#${id})`} />
    </Svg>
  );
}

/** One bar of the talking meter; neighbours move out of step so it reads as a voice, not a pulse. */
function Bar({ k, i, level, color }: { k: number; i: number; level: SharedValue<number>; color: string }) {
  const style = useAnimatedStyle(() => ({ height: 4 + 18 * k * level.get() * (i % 2 ? 0.8 : 1) }));
  return <Animated.View style={[styles.bar, { backgroundColor: color }, style]} />;
}

function ActionRow({ action, open, order, index, target, focus, slot, onPress }: {
  action: FabAction; open: boolean; order: number; index: number; target: SharedValue<number>; focus: Readonly<SharedValue<number>>; slot: number; onPress(e: GestureResponderEvent): void;
}) {
  // Nearest the thumb first, 45 ms apart, each rising 16 pt as it fades in; on close they all sink and fade together.
  const v = useSharedValue(0);
  useEffect(() => {
    v.set(open
      ? withDelay(ROWS_FROM_MS + order * MORPH_STAGGER_MS, withSpring(1, spring.settle), ReduceMotion.System)
      : fade(CLOSE_MS, Easing.in(Easing.quad)));
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const sel = useDerivedValue(() => withSpring(target.get() === index ? 1 : 0, spring.snappy));
  const style = useAnimatedStyle(() => {
    const t = v.get();
    const s = sel.get();
    return {
      opacity: Math.min(1, Math.max(0, t)) * (1 - 0.55 * focus.get() * (1 - s)),
      transform: [{ translateY: 16 * (1 - t) }, { scale: 1 + 0.04 * s }],
    };
  });
  const ringStyle = useAnimatedStyle(() => ({ opacity: sel.get() }));
  return (
    <Animated.View style={style}>
      <Press to={0.97} accessibilityRole="button" accessibilityLabel={`${action.title}. ${action.subtitle}`} onPress={onPress} style={styles.row}>
        <View style={styles.rowText}>
          <Text style={styles.title} numberOfLines={1}>{action.title}</Text>
          <Text style={styles.sub} numberOfLines={1}>{action.subtitle}</Text>
        </View>
        <View style={[styles.slot, { width: slot, height: slot }]}>
          <View style={styles.iconDisk}>
            <Icon n={action.icon} s={20} c={paper.color.icon} />
            <Animated.View pointerEvents="none" style={[styles.selRing, ringStyle]} />
          </View>
        </View>
      </Press>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  list: { position: 'absolute', alignItems: 'flex-end', gap: ROW_GAP },
  row: { height: ROW_H, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 14 },
  rowText: { flexShrink: 1, alignItems: 'flex-end', gap: 2 },
  title: { color: paper.color.textPrimary, fontSize: 20, lineHeight: 24, fontWeight: '700', letterSpacing: -0.2 },
  sub: { color: paper.color.textSecondary, fontSize: 13, lineHeight: 16 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  // No `flex` here: in React Native `flex: 1` also sets flexBasis 0, which overrides the slot's width.
  slot: { flexShrink: 0, alignItems: 'center', justifyContent: 'center' },
  iconDisk: {
    alignItems: 'center', justifyContent: 'center', width: DISK, height: DISK, borderRadius: DISK / 2, backgroundColor: paper.color.surfaceSolid,
    borderWidth: StyleSheet.hairlineWidth, borderColor: paper.color.surfaceChip,
  },
  selRing: { position: 'absolute', left: -1, top: -1, right: -1, bottom: -1, borderRadius: DISK / 2 + 1, borderWidth: 1.5, borderColor: paper.color.accentCobalt },
  disk: { position: 'absolute', backgroundColor: paper.color.surfaceSolid, borderWidth: StyleSheet.hairlineWidth, borderColor: paper.color.surfaceChip },
  pill: { position: 'absolute', overflow: 'hidden', backgroundColor: paper.color.fabFill },
  glyph: { position: 'absolute', left: GLYPH_LEFT },
  labelBox: { position: 'absolute', left: LABEL_LEFT, top: 0, bottom: 0, width: 240, justifyContent: 'center', alignItems: 'flex-start' },
  pillLabel: { color: paper.color.bg, fontSize: 17, lineHeight: 22, fontWeight: '800', letterSpacing: -0.17 },
  fab: { backgroundColor: paper.color.fabFill, alignItems: 'center', justifyContent: 'center' },
  ring: { position: 'absolute' },
  glow: { position: 'absolute', left: 0, height: GLOW_H },
  words: { position: 'absolute', top: 0, justifyContent: 'flex-end', alignItems: 'flex-end', gap: 8 },
  heard: { color: paper.color.textPrimary, fontSize: 22, lineHeight: 28, fontWeight: '700', letterSpacing: -0.2, textAlign: 'right' },
  listening: { color: paper.color.textTertiary },
  struck: { color: paper.color.textTertiary, textDecorationLine: 'line-through' },
  talkHint: { color: paper.color.textSecondary, fontSize: 13, lineHeight: 16 },
  hintRow: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8 },
  hintText: { flexShrink: 1, textAlign: 'right' },
  lang: { fontWeight: '700' },
  pickHint: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  pickHintPill: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: 999, backgroundColor: paper.color.surfaceSolid },
  pickHintText: { color: paper.color.textSecondary, fontSize: 13, lineHeight: 16, fontWeight: '600' },
  bars: { flexDirection: 'row', alignItems: 'center', gap: 3, height: 22 },
  bar: { width: 3, borderRadius: 2 },
});
