/**
 * The walkie-talkie dock: the shell that stretches out of the button, the waveform, the timer, the lock capsule and
 * the hands-free buttons. Everything that moves runs on the UI thread; only the timer has state, once a second.
 */
import { memo, useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { useAnimatedStyle, useFrameCallback, useReducedMotion, useSharedValue, type SharedValue } from 'react-native-reanimated';
import Svg, { Defs, Path, RadialGradient, Rect, Stop } from 'react-native-svg';
import { paper } from '@/design/paper-tokens';
import { withMomentum } from '@/design/momentum';
import { fabSpring } from '@/design/motion';
import { WALKIE } from '@/state/fab-hold';
import { BARS, restingWave, stepWave, type Wave } from '@/state/waveform';

const SIDE_SLOT = 66; // the timer on the left, the orb on the right
const CAPSULE_W = 44;
const CAPSULE_H = 64;
const GLOW = 112;
const BAR_H = 36;

const clamp01 = (x: number) => { 'worklet'; return Math.min(1, Math.max(0, x)); };

export interface DockGeometry { left: number; top: number; width: number; fabLeft: number; fabTop: number; fab: number }

/** Concentric with the button: 6 pt past it on the right, so the orb never leaves the thumb. Placed from the top. */
export function dockGeometry(W: number, fabLeft: number, fabTop: number, fab: number): DockGeometry {
  const right = fabLeft + fab + 6;
  const width = Math.min(WALKIE.dockW, W - (W - right) - 28);
  return { left: right - width, top: fabTop + fab / 2 - WALKIE.dockH / 2, width, fabLeft, fabTop, fab };
}

export interface DockValues {
  shell: SharedValue<number>; level: SharedValue<number>; red: SharedValue<number>; lockShut: SharedValue<number>;
  orbX: SharedValue<number>; orbY: SharedValue<number>;
}

export const Dock = memo(function Dock({ g, values, listening, locked, turn }: {
  g: DockGeometry; values: DockValues; listening: boolean; locked: boolean; turn: number;
}) {
  const { shell, level, red, lockShut, orbX, orbY } = values;
  const reduce = useReducedMotion();
  const wave = useSharedValue<Wave>(restingWave());
  // A new function identity would register the frame callback again on every render.
  const tick = useCallback((f: { timeSincePreviousFrame: number | null }) => {
    'worklet';
    wave.set(stepWave(wave.get(), level.get(), f.timeSincePreviousFrame ?? 0, reduce));
  }, [wave, level, reduce]);
  const frame = useFrameCallback(tick, false);
  useEffect(() => {
    if (listening) wave.set(restingWave());
    frame.setActive(listening);
  }, [listening, frame, wave]);

  const shellStyle = useAnimatedStyle(() => {
    const s = shell.get();
    const height = g.fab + (WALKIE.dockH - g.fab) * s;
    return {
      opacity: clamp01(s * 4),
      left: g.fabLeft + (g.left - g.fabLeft) * s,
      width: g.fab + (g.width - g.fab) * s,
      top: g.fabTop + (g.top - g.fabTop) * s,
      height, borderRadius: height / 2,
    };
  });
  const contentStyle = useAnimatedStyle(() => ({ opacity: clamp01((shell.get() - 0.6) / 0.3) }));
  const redStyle = useAnimatedStyle(() => ({ opacity: 0.28 * clamp01(red.get()) }));
  const glowStyle = useAnimatedStyle(() => {
    const l = clamp01(level.get());
    return {
      opacity: clamp01(shell.get()) * l * (1 - clamp01(red.get())),
      transform: [{ translateX: orbX.get() }, { translateY: orbY.get() }, { scale: reduce ? 1 : 0.8 + 0.4 * l }],
    };
  });
  const capsuleStyle = useAnimatedStyle(() => ({ opacity: clamp01((shell.get() - 0.6) / 0.3) }));
  const fillStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: CAPSULE_H * (1 - Math.max(clamp01(lockShut.get()), clamp01(-orbY.get() / WALKIE.lockAt))) }],
  }));
  const shackleStyle = useAnimatedStyle(() => ({ transform: [{ translateY: -3 * (1 - lockShut.get()) }] }));

  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Animated.View style={[styles.shell, shellStyle]}>
        <Animated.View style={[StyleSheet.absoluteFill, styles.red, redStyle]} />
        {/* Laid out at the dock's full size and pinned right, so nothing reflows while the shell stretches. */}
        <Animated.View style={[styles.content, { width: g.width }, contentStyle]}>
          <View style={styles.slot}>{!locked && <Timer key={turn} running={listening} />}</View>
          <View style={styles.bars}>
            {Array.from({ length: BARS }, (_, i) => <Bar key={i} i={i} wave={wave} />)}
          </View>
        </Animated.View>
      </Animated.View>

      <Animated.View style={[styles.glow, { left: g.fabLeft + (g.fab - GLOW) / 2, top: g.fabTop + (g.fab - GLOW) / 2 }, glowStyle]}>
        <Svg width={GLOW} height={GLOW}>
          <Defs>
            <RadialGradient id="walkieGlow" cx="50%" cy="50%" r="50%">
              <Stop offset="0.3" stopColor={paper.color.accentCobalt} stopOpacity={0.55} />
              <Stop offset="1" stopColor={paper.color.accentCobalt} stopOpacity={0} />
            </RadialGradient>
          </Defs>
          <Rect width={GLOW} height={GLOW} fill="url(#walkieGlow)" />
        </Svg>
      </Animated.View>

      <Animated.View style={[styles.capsule, { left: g.fabLeft + (g.fab - CAPSULE_W) / 2, top: g.top - 8 - CAPSULE_H }, capsuleStyle]}>
        <Animated.View style={[StyleSheet.absoluteFill, styles.fill, fillStyle]} />
        <Animated.View style={shackleStyle}>
          <Svg width={20} height={10} viewBox="0 0 20 10">
            <Path d="M5.5 10V6a4.5 4.5 0 0 1 9 0v4" stroke={paper.color.textPrimary} strokeWidth={2.5} strokeLinecap="round" fill="none" />
          </Svg>
        </Animated.View>
        <Svg width={20} height={13} viewBox="0 0 20 13">
          <Path d="M5 1.5h10a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-6a2 2 0 0 1 2-2z" stroke={paper.color.textPrimary} strokeWidth={2.5} strokeLinejoin="round" fill="none" />
        </Svg>
      </Animated.View>
    </View>
  );
});

/** Starts at the commit (it is keyed by the turn). */
function Timer({ running }: { running: boolean }) {
  const [s, setS] = useState(0);
  useEffect(() => {
    if (!running || s >= 30) return;
    const t = setTimeout(() => setS(s + 1), 1000);
    return () => clearTimeout(t);
  }, [running, s]);
  return <Text style={styles.timer}>{`0:${String(s).padStart(2, '0')}`}</Text>;
}

function Bar({ i, wave }: { i: number; wave: SharedValue<Wave> }) {
  const style = useAnimatedStyle(() => ({ transform: [{ scaleY: Math.max(0.1, wave.get().bars[i] ?? 0) }] }));
  return <Animated.View style={[styles.bar, style]} />;
}

/** Hands-free: the orb is Send, and × takes the timer's place. Both sit above the button. */
export function LockButtons({ g, onSend, onCancel }: { g: DockGeometry; onSend(): void; onCancel(): void }) {
  const x = useSharedValue(20);
  useEffect(() => { x.set(withMomentum(0, fabSpring.lock)); }, [x]);
  const style = useAnimatedStyle(() => ({ opacity: clamp01(1 - x.get() / 20), transform: [{ translateX: x.get() }] }));
  return (
    <>
      <Animated.View style={[styles.cancel, { left: g.left + 10, top: g.top + (WALKIE.dockH - 44) / 2 }, style]}>
        <Pressable accessibilityRole="button" accessibilityLabel="Cancel recording" onPress={onCancel} style={styles.center}>
          <Svg width={20} height={20} viewBox="0 0 22 22">
            <Path d="M5.7 5.7l10.6 10.6M16.3 5.7L5.7 16.3" stroke={paper.color.textPrimary} strokeWidth={2.6} strokeLinecap="round" fill="none" />
          </Svg>
        </Pressable>
      </Animated.View>
      <Pressable accessibilityRole="button" accessibilityLabel="Send" onPress={onSend}
        style={{ position: 'absolute', left: g.fabLeft, top: g.fabTop, width: g.fab, height: g.fab, borderRadius: g.fab / 2 }} />
    </>
  );
}

const styles = StyleSheet.create({
  shell: { position: 'absolute', overflow: 'hidden', backgroundColor: paper.color.surfaceSolid },
  red: { backgroundColor: paper.color.danger },
  content: { position: 'absolute', right: 0, top: 0, bottom: 0, flexDirection: 'row', alignItems: 'center', paddingRight: SIDE_SLOT },
  slot: { width: SIDE_SLOT, paddingLeft: 18 },
  timer: { color: paper.color.textSecondary, fontSize: 15, fontWeight: '700', fontVariant: ['tabular-nums'] },
  bars: { flex: 1, height: BAR_H, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  bar: { width: 3, height: BAR_H, borderRadius: 2, backgroundColor: paper.color.textPrimary },
  glow: { position: 'absolute', width: GLOW, height: GLOW },
  capsule: { position: 'absolute', width: CAPSULE_W, height: CAPSULE_H, borderRadius: 999, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: paper.color.surfaceSolid },
  fill: { backgroundColor: paper.color.accentCobalt },
  cancel: { position: 'absolute', width: 44, height: 44 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
});
