import { memo, useState, type RefObject } from 'react';
import { Platform, Pressable, StyleSheet, View, useWindowDimensions, type HostInstance } from 'react-native';
import Animated, { useAnimatedProps, useAnimatedStyle, useReducedMotion } from 'react-native-reanimated';
import Svg, { Circle, Path } from 'react-native-svg';
import { GestureDetector, useCompetingGestures, usePanGesture, useTapGesture } from 'react-native-gesture-handler';
import { scheduleOnRN } from 'react-native-worklets';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { home } from '@/design/home-tokens';
import { withMomentum } from '@/design/momentum';
import { fabSpring, haptic } from '@/design/motion';
import { paper } from '@/design/paper-tokens';
import { Icon } from '@/design/primitives';
import { PHASE, WALKIE, dragAt, nextPhase } from '@/state/fab-hold';
import { Dial, type FabAction } from './fab/dial';
import { Dock, LockButtons, dockGeometry } from './fab/dock';
import { Panel } from './fab/panel';
import { useWalkie } from './fab/use-walkie';

export type { FabAction } from './fab/dial';

const GLYPH = 22;
const RING_R = 35; // the charge ring, 9 pt outside the button
const RING = 2 * Math.PI * RING_R;
const PRESSED = 0.86;
/** How far a tap may wander. */
const TAP_SLOP = 10;

const AnimatedCircle = Animated.createAnimatedComponent(Circle);
const clamp01 = (x: number) => { 'worklet'; return Math.min(1, Math.max(0, x)); };

/**
 * The quick-actions button. A tap opens the dial (`fab/dial.tsx`). Press and hold to talk (docs/PLAN_FAB.md): the
 * button becomes the orb of a walkie-talkie dock; let go and the words become a card to approve (`fab/panel.tsx`),
 * slide left to cancel, slide up to talk hands-free. With nothing to recognise speech, `onNoVoice` runs instead.
 * Every action stays reachable by a tap, so the hold is never the only way in.
 */
export const FabMenu = memo(function FabMenu({ actions, blurTarget, inset, onNoVoice }: {
  actions: FabAction[]; blurTarget?: RefObject<HostInstance | null>;
  /** Distance from the right and bottom edges; the portrait default is 25 and 50. Landscape sits closer to the corner. */
  inset?: { right: number; bottom: number };
  /** Talking was asked for and no recogniser is ready. Nothing was recorded. Without it, holding does nothing. */
  onNoVoice?(): void;
}) {
  const { width: W, height: H } = useWindowDimensions();
  const reduce = useReducedMotion();
  const insets = useSafeAreaInsets();
  const walkie = useWalkie(onNoVoice);
  const { mounted, mode, listening, answering } = walkie;
  const { phase, held, armed, shell, scale, ring, shock, orbX, orbY, red, lockShut, card, presence } = walkie.values;
  const [dial, setDial] = useState({ mounted: false, open: false });

  const fab = home.layout.fab;
  const fabLeft = W - (inset?.right ?? home.layout.fabRight) - fab;
  const fabTop = H - (inset?.bottom ?? home.layout.fabBottom) - fab;
  const g = dockGeometry(W, fabLeft, fabTop, fab);
  const talkable = onNoVoice != null && Platform.OS !== 'web';

  const show = () => { haptic.firm(); setDial({ mounted: true, open: true }); };
  const close = (after?: () => void) => { haptic.tap(); setDial(d => ({ ...d, open: false })); after?.(); };
  const gone = () => setDial(d => (d.open ? d : { mounted: false, open: false }));

  const { collapse, down, lifted, commit, release, cancel, interrupted, armedChanged, locked, talkHandsFree, closeCard } = walkie;
  const pan = usePanGesture({
    activateAfterLongPress: WALKIE.holdMs,
    onBegin: () => {
      'worklet';
      held.set(false);
      const p = phase.get();
      // While it listens, or after it has locked, a second touch means nothing.
      if (p === PHASE.live || p === PHASE.lock) return;
      phase.set(nextPhase(p, 'down'));
      scale.set(withMomentum(PRESSED, fabSpring.press));
      ring.set(withMomentum(1, fabSpring.ring));
      scheduleOnRN(down);
    },
    onActivate: () => {
      'worklet';
      const p = phase.get();
      const next = nextPhase(p, 'hold');
      if (!talkable || next !== PHASE.live || p === PHASE.live) return;
      held.set(true);
      phase.set(next);
      armed.set(false);
      presence.set(withMomentum(1, fabSpring.shell));
      orbX.set(0);
      orbY.set(0);
      red.set(withMomentum(0, fabSpring.drag));
      lockShut.set(withMomentum(0, fabSpring.lock));
      scale.set(withMomentum(1, fabSpring.orb, { velocity: 6 }));
      ring.set(withMomentum(0, fabSpring.ring));
      shell.set(withMomentum(1, fabSpring.shell));
      // The one value that is set back to replay: the shock ring fires once per commit.
      shock.set(0);
      shock.set(withMomentum(1, fabSpring.ring));
      scheduleOnRN(commit, false);
    },
    onUpdate: e => {
      'worklet';
      if (!held.get() || phase.get() !== PHASE.live) return;
      const d = dragAt(e.translationX, e.translationY, armed.get());
      if (d.armed !== armed.get()) {
        armed.set(d.armed);
        red.set(withMomentum(d.armed ? 1 : 0, fabSpring.drag));
        scheduleOnRN(armedChanged, d.armed);
      }
      if (d.lock) {
        phase.set(nextPhase(PHASE.live, 'lock'));
        orbX.set(withMomentum(0, fabSpring.drag));
        orbY.set(withMomentum(0, fabSpring.drag));
        lockShut.set(withMomentum(1, fabSpring.lock));
        scheduleOnRN(locked);
        return;
      }
      orbX.set(d.x);
      orbY.set(d.y);
    },
    onFinalize: e => {
      'worklet';
      const p = phase.get();
      if (!held.get()) {
        if (p === PHASE.live || p === PHASE.lock) return;
        phase.set(p === PHASE.arm ? nextPhase(p, 'up') : p);
        scale.set(withMomentum(1, fabSpring.press));
        ring.set(withMomentum(0, fabSpring.ring));
        scheduleOnRN(lifted);
        return;
      }
      held.set(false);
      if (p !== PHASE.live) return; // locked, or already dropped from JS
      const cancelled = armed.get();
      const after = nextPhase(p, e.canceled ? 'abort' : 'up', cancelled);
      phase.set(after);
      armed.set(false);
      // The finger's speed carries the orb home. Only the finished pan's event is typed without it.
      const vx = 'velocityX' in e ? Number(e.velocityX) : 0;
      const vy = 'velocityY' in e ? Number(e.velocityY) : 0;
      orbX.set(withMomentum(0, fabSpring.drag, { velocity: vx }));
      orbY.set(withMomentum(0, fabSpring.drag, { velocity: vy }));
      red.set(withMomentum(0, fabSpring.drag));
      collapse();
      if (after === PHASE.think) card.set(withMomentum(1, fabSpring.card));
      scheduleOnRN(e.canceled ? interrupted : cancelled ? cancel : release);
    },
  });
  const tap = useTapGesture({
    maxDuration: WALKIE.holdMs,
    maxDistance: TAP_SLOP,
    onActivate: () => {
      'worklet';
      const p = phase.get();
      if (p === PHASE.think || p === PHASE.reply) {
        phase.set(nextPhase(p, 'close'));
        collapse();
        scheduleOnRN(closeCard);
      } else if (p === PHASE.idle || p === PHASE.arm) scheduleOnRN(show);
    },
  });
  const gesture = useCompetingGestures(pan, tap);

  const orbStyle = useAnimatedStyle(() => ({ transform: [{ translateX: orbX.get() }, { translateY: orbY.get() }, { scale: scale.get() }] }));
  const ringStyle = useAnimatedStyle(() => ({ opacity: clamp01(ring.get() * 8) * (1 - clamp01(shell.get() * 4)) }));
  const ringProps = useAnimatedProps(() => ({ strokeDashoffset: RING * (1 - clamp01(ring.get())) }));
  const shockStyle = useAnimatedStyle(() => {
    const s = shock.get();
    return { opacity: s > 0 ? 1 - clamp01(s) : 0, transform: [{ scale: 1 + 2.4 * s }] };
  });
  const scrimStyle = useAnimatedStyle(() => ({ opacity: clamp01(shell.get() + card.get()) * clamp01(presence.get()) }));
  const plusStyle = useAnimatedStyle(() => ({ opacity: 1 - clamp01(shell.get()) }));
  const micStyle = useAnimatedStyle(() => ({ opacity: clamp01(shell.get()) * (1 - clamp01(lockShut.get())) }));
  const sendStyle = useAnimatedStyle(() => ({ opacity: clamp01(shell.get()) * clamp01(lockShut.get()) }));

  if (!actions.length) return null;
  const circle = { width: fab, height: fab, borderRadius: fab / 2 };
  const hidden = dial.mounted || mode === 'lock';
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      {mounted && (
        <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
          {/* While talking a stray tap must not lose words, so the scrim only swallows it. Afterwards it closes. */}
          <View style={StyleSheet.absoluteFill} pointerEvents={listening || answering ? 'auto' : 'none'}>
            <Animated.View style={[StyleSheet.absoluteFill, scrimStyle]}>
              <Pressable accessible={answering} accessibilityRole={answering ? 'button' : undefined} accessibilityLabel={answering ? 'Close' : undefined}
                onPress={answering ? () => walkie.closeCard() : undefined} style={[StyleSheet.absoluteFill, styles.scrim]} />
            </Animated.View>
          </View>
          <Dock g={g} values={walkie.values} listening={listening} locked={mode === 'lock'} turn={walkie.turn} />
          <Panel key={walkie.turn} g={g} top={insets.top + 8} shell={shell} card={card} presence={presence} heard={walkie.heard}
            listening={listening} armed={walkie.armed} locked={mode === 'lock'} capped={walkie.capped} lang={walkie.lang}
            reading={walkie.reading} said={walkie.reply} closing={mode === 'done'} onClose={() => walkie.closeCard(false)} />
        </View>
      )}

      {/* Always mounted: the hold's gesture lives on this view, which stays still while the orb inside it moves. */}
      <View pointerEvents="box-none" style={{ position: 'absolute', left: fabLeft, top: fabTop, width: fab, height: fab }}
        importantForAccessibility={hidden ? 'no-hide-descendants' : 'auto'} accessibilityElementsHidden={hidden}>
        <Animated.View pointerEvents="none" style={[styles.ring, { left: fab / 2 - RING_R - 3, top: fab / 2 - RING_R - 3 }, ringStyle]}>
          <Svg width={(RING_R + 3) * 2} height={(RING_R + 3) * 2}>
            <Circle cx={RING_R + 3} cy={RING_R + 3} r={RING_R} stroke={paper.color.hairline} strokeWidth={3} fill="none" />
            <AnimatedCircle cx={RING_R + 3} cy={RING_R + 3} r={RING_R} stroke={paper.color.accentCobalt} strokeWidth={3} strokeLinecap="round" fill="none"
              strokeDasharray={RING} animatedProps={ringProps} transform={`rotate(-90 ${RING_R + 3} ${RING_R + 3})`} />
          </Svg>
        </Animated.View>
        {mounted && !reduce && <Animated.View pointerEvents="none" style={[styles.shock, circle, shockStyle]} />}
        <GestureDetector gesture={gesture}>
          <View collapsable={false} accessible accessibilityRole="button" accessibilityLabel={answering ? 'Close' : 'Open quick actions'}
            accessibilityHint={talkable ? 'Hold to add a task by voice' : undefined}
            accessibilityActions={talkable ? [{ name: 'activate' }, { name: 'talk', label: 'Add a task by voice' }] : [{ name: 'activate' }]}
            onAccessibilityAction={e => { if (e.nativeEvent.actionName === 'activate') { if (answering) walkie.closeCard(); else show(); } else if (e.nativeEvent.actionName === 'talk' && !dial.open) talkHandsFree(); }}
            style={circle}>
            <Animated.View pointerEvents="none" style={[styles.orb, circle, orbStyle]}>
              <Animated.View style={[styles.glyph, plusStyle]}>
                <Svg width={GLYPH} height={GLYPH} viewBox="0 0 22 22">
                  <Path d="M11 3.5v15M3.5 11h15" stroke={paper.color.bg} strokeWidth={2.6} strokeLinecap="round" fill="none" />
                </Svg>
              </Animated.View>
              {mounted && (
                <>
                  <Animated.View style={[styles.glyph, micStyle]}><Icon n="mic" s={26} c={paper.color.bg} w={2.6} /></Animated.View>
                  <Animated.View style={[styles.glyph, sendStyle]}><Icon n="send" s={26} c={paper.color.bg} w={2.6} /></Animated.View>
                </>
              )}
            </Animated.View>
          </View>
        </GestureDetector>
      </View>

      {mode === 'lock' && <LockButtons g={g} onSend={walkie.send} onCancel={walkie.cancelButton} />}

      {dial.mounted && (
        <Dial actions={actions} blurTarget={blurTarget} open={dial.open} fab={fab} fabLeft={fabLeft} fabTop={fabTop} onClose={close} onGone={gone} />
      )}
    </View>
  );
});

const styles = StyleSheet.create({
  // Nearly solid: the words sit straight on it, and blurring under the waveform would cost a blur on every frame.
  scrim: { backgroundColor: paper.color.pill },
  ring: { position: 'absolute' },
  shock: { position: 'absolute', borderWidth: 2, borderColor: paper.color.accentCobalt },
  orb: { backgroundColor: paper.color.fabFill },
  glyph: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
});
