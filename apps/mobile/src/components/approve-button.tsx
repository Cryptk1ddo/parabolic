import { useRef } from 'react';
import { Pressable, StyleSheet } from 'react-native';
import Animated, { interpolateColor, useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { Icon, T } from '@/design/primitives';

import { haptic, spring } from '@/design/motion';
import { paper } from '@/design/paper-tokens';

/** How long the confirmed state is held before the sheet closes. */
const HOLD_MS = 600;

/**
 * "Approve move": amber while it needs you, cools to green with a check once the move is applied.
 * `onApprove` returns false when the move failed (slot taken); the button stays amber then.
 */
export function ApproveButton({ onApprove, onDone }: { onApprove: () => boolean; onDone: () => void }) {
  const cooled = useSharedValue(0);
  const busy = useRef(false);

  const press = () => {
    if (busy.current) return;
    if (!onApprove()) return;
    busy.current = true;
    haptic.success();
    cooled.set(withSpring(1, spring.snappy));
    setTimeout(onDone, HOLD_MS);
  };

  const bg = useAnimatedStyle(() => ({ backgroundColor: interpolateColor(cooled.get(), [0, 1], [paper.color.fabFill, paper.color.accentCobalt]) }));
  const label = useAnimatedStyle(() => ({ opacity: 1 - cooled.get() }));
  const tick = useAnimatedStyle(() => ({ opacity: cooled.get(), transform: [{ scale: 0.6 + 0.4 * cooled.get() }] }));

  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Approve move" onPress={press}>
      <Animated.View style={[styles.btn, bg]}>
        <Animated.View style={label}><T v="body" c={paper.color.bg} style={styles.text}>Approve move</T></Animated.View>
        <Animated.View style={[styles.tick, tick]}><Icon n="check" s={20} c={paper.color.bg} w={2.6} /></Animated.View>
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  btn: { minHeight: 48, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  text: { fontWeight: '700' },
  tick: { position: 'absolute' },
});
