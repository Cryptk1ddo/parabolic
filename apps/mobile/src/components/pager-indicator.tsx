import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { Extrapolation, interpolate, useAnimatedStyle, type SharedValue } from 'react-native-reanimated';
import { Icon } from '@/design/primitives';
import { paper } from '@/design/paper-tokens';
import { haptic } from '@/design/motion';

/**
 * One control, two forms. On Home it is a "Search" pill; as you swipe to the Timeline the label
 * fades, the magnifier shrinks into the first dot and the pill settles into two page dots.
 * Every value comes from the pager position `pos` (0 Home, 1 Timeline), so it follows the finger
 * and reverses exactly. Reanimated's Reduce Motion setting applies to the release spring in the pager.
 */
export function PagerIndicator({ pos, page, bottom, onSearch, onHome }: { pos: SharedValue<number>; page: number; bottom: number; onSearch(): void; onHome(): void }) {
  const box = useAnimatedStyle(() => ({
    width: interpolate(pos.value, [0, 0.5, 1], [100, 64, 72], Extrapolation.CLAMP),
    height: interpolate(pos.value, [0, 0.5, 1], [34, 30, 28], Extrapolation.CLAMP),
    borderRadius: 17,
  }));
  const label = useAnimatedStyle(() => ({
    opacity: interpolate(pos.value, [0, 0.35], [1, 0], Extrapolation.CLAMP),
    transform: [{ scale: interpolate(pos.value, [0, 0.35], [1, 0.7], Extrapolation.CLAMP) }],
  }));
  const dots = useAnimatedStyle(() => ({ opacity: interpolate(pos.value, [0.25, 0.8], [0, 1], Extrapolation.CLAMP) }));
  const first = useAnimatedStyle(() => ({ opacity: interpolate(pos.value, [0.5, 1], [0.9, 0.25], Extrapolation.CLAMP) }));
  const second = useAnimatedStyle(() => ({
    width: interpolate(pos.value, [0.4, 0.75, 1], [8, 14, 8], Extrapolation.CLAMP),
    opacity: interpolate(pos.value, [0.4, 1], [0.5, 0.9], Extrapolation.CLAMP),
  }));

  return (
    <View pointerEvents="box-none" style={[styles.wrap, { bottom }]}>
      <Animated.View style={[styles.pill, box]}>
        <Animated.View pointerEvents="none" style={[styles.label, label]}>
          <Icon n="search" s={14} c={paper.color.textPrimary} w={2.4} />
          <Text style={styles.labelText}>Search</Text>
        </Animated.View>
        <Animated.View pointerEvents="none" style={[styles.dots, dots]}>
          <Animated.View style={[styles.dot, first]} />
          <Animated.View style={[styles.dot, second]} />
        </Animated.View>
        {page === 0 ? (
          <Pressable accessibilityRole="button" accessibilityLabel="Search" style={StyleSheet.absoluteFill} hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
            onPress={() => { haptic.tap(); onSearch(); }} />
        ) : (
          <View style={[StyleSheet.absoluteFill, styles.halves]}>
            <Pressable accessibilityRole="button" accessibilityLabel="Page 1 of 2, Home" style={styles.half} hitSlop={{ top: 8, bottom: 8, left: 8, right: 0 }} onPress={() => { haptic.tick(); onHome(); }} />
            <Pressable accessibilityRole="button" accessibilityLabel="Page 2 of 2, Timeline. Search" style={styles.half} hitSlop={{ top: 8, bottom: 8, left: 0, right: 8 }} onPress={() => { haptic.tap(); onSearch(); }} />
          </View>
        )}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  pill: { backgroundColor: paper.color.surfaceChip, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  label: { position: 'absolute', flexDirection: 'row', alignItems: 'center', gap: 7 },
  labelText: { color: paper.color.textPrimary, fontSize: 14, fontWeight: '600' },
  dots: { position: 'absolute', flexDirection: 'row', alignItems: 'center', gap: 10 },
  dot: { height: 8, width: 8, borderRadius: 4, backgroundColor: paper.color.textPrimary },
  halves: { flexDirection: 'row' },
  half: { flex: 1 },
});
