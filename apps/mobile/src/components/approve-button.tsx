import { useRef } from 'react';
import { Pressable, StyleSheet } from 'react-native';
import Animated, { interpolateColor, useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { Icon, T } from '@/design/primitives';

import { haptic, spring } from '@/design/motion';
import { paper } from '@/design/paper-tokens';

/** How long the confirmed state is held before the sheet closes. */
const HOLD_MS = 600;

/**
 * "Approve move" (or `label`): amber while it needs you, cools to green with a check once the move is applied.
 * `onApprove` returns false when the move failed (slot taken); the button stays amber then.
 */
export function ApproveButton({ onApprove, onDone, label = 'Approve move', disabled = false }: { onApprove: () => boolean; onDone: () => void; label?: string; disabled?: boolean }) {
  const cooled = useSharedValue(0);
  const busy = useRef(false);

  const press = () => {
    if (busy.current || disabled) return;
    if (!onApprove()) return;
    busy.current = true;
    haptic.success();
    cooled.set(withSpring(1, spring.snappy));
    setTimeout(onDone, HOLD_MS);
  };

  const bg = useAnimatedStyle(() => ({ backgroundColor: interpolateColor(cooled.get(), [0, 1], [paper.color.fabFill, paper.color.accentCobalt]) }));
  const words = useAnimatedStyle(() => ({ opacity: 1 - cooled.get() }));
  const tick = useAnimatedStyle(() => ({ opacity: cooled.get(), transform: [{ scale: 0.6 + 0.4 * cooled.get() }] }));

  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }} disabled={disabled} onPress={press}>
      <Animated.View style={[styles.btn, bg, disabled && styles.off]}>
        <Animated.View style={words}><T v="body" c={paper.color.bg} style={styles.text}>{label}</T></Animated.View>
        <Animated.View style={[styles.tick, tick]}><Icon n="check" s={20} c={paper.color.bg} w={2.6} /></Animated.View>
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  btn: { minHeight: 48, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  text: { fontWeight: '700' },
  off: { opacity: 0.5 },
  tick: { position: 'absolute' },
});
