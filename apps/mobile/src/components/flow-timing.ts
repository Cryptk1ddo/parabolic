import { Easing, type EasingFunction } from 'react-native-reanimated';

/**
 * Shared NumberFlow spin/transform timing.
 * Easing must come from react-native-reanimated (a worklet). A plain JS
 * ease-out cubic — `(t) => 1 - (1 - t) ** 3` — crashes with
 * "The easing function is not a worklet".
 */
export const FLOW_SPIN_TIMING: { duration: number; easing: EasingFunction } = {
  duration: 480,
  easing: Easing.out(Easing.cubic),
};
