/**
 * Timings for the shared Insights chart parts, from the "Motion · new charts" frame in Paper.
 * Holding dims the other marks over 120 ms and letting go restores them over 200 ms; rows move on `spring.snappy`.
 * Reduce Motion shows everything at once, while holding and ticks still work.
 */
import { Easing, ReduceMotion, useAnimatedStyle, withTiming, type SharedValue } from 'react-native-reanimated';
import { spring } from '@/design/motion';

export const DIM_MS = 120;
export const RESTORE_MS = 200;
/** Opacity of the marks that are not held (the same as `health-chart.tsx`). */
export const DIMMED = 0.45;
/** Spring for rows opening and closing. */
export const rowSpring = spring.snappy;

/** Opacity for a mark while `held` is the held index (-1 when nothing is held), animated: dim in 120 ms, restore in 200 ms. */
export function holdOpacity(held: number, i: number) {
  'worklet';
  const dim = held >= 0 && held !== i;
  return withTiming(dim ? DIMMED : 1, { duration: dim ? DIM_MS : RESTORE_MS, easing: Easing.out(Easing.quad), reduceMotion: ReduceMotion.System });
}

/** Animated style that dims mark `i` while another mark is held. */
export function useHeldOpacity(held: SharedValue<number>, i: number) {
  return useAnimatedStyle(() => ({ opacity: holdOpacity(held.get(), i) }));
}
