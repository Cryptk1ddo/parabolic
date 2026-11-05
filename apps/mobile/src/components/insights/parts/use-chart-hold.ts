import { useMemo } from 'react';
import { useSharedValue, type SharedValue } from 'react-native-reanimated';
import { usePanGesture } from 'react-native-gesture-handler';
import { scheduleOnRN } from 'react-native-worklets';
import { haptic } from '@/design/motion';
import { nearestIndex } from '@/state/chart-hold';
import { useStore } from '@/state/store';

export interface ChartHoldArgs {
  count: number;
  /** Position of item `i` along the chart's axis, in the same units as the touch. */
  x(i: number): number;
  /** The held index, or null once the finger lifts. */
  onChange(i: number | null): void;
  axis?: 'x' | 'y';
}

const markSeen = () => useStore.getState().setChartHoldSeen();

/**
 * Touch and hold to read one item of a chart. After a 120 ms hold the nearest item is read, each change of item
 * gives a light tick, and lifting the finger restores everything. `held` is the held index, or -1 when nothing is held.
 * The first hold also records that the person knows the gesture, so the "hold to read" hint can go.
 */
export function useChartHold(a: ChartHoldArgs): { gesture: ReturnType<typeof usePanGesture>; held: SharedValue<number> } {
  const { count, x, onChange, axis = 'x' } = a;
  const held = useSharedValue(-1);
  const positions = useMemo(() => Array.from({ length: count }, (_, i) => x(i)), [count, x]);
  const y = axis === 'y';

  const gesture = usePanGesture({
    activateAfterLongPress: 120,
    onActivate: e => {
      'worklet';
      const i = nearestIndex(y ? e.y : e.x, positions);
      if (i < 0) return;
      held.set(i);
      scheduleOnRN(haptic.tick);
      scheduleOnRN(markSeen);
      scheduleOnRN(onChange, i);
    },
    onUpdate: e => {
      'worklet';
      const i = nearestIndex(y ? e.y : e.x, positions);
      if (i >= 0 && i !== held.get()) {
        held.set(i);
        scheduleOnRN(haptic.tick);
        scheduleOnRN(onChange, i);
      }
    },
    onFinalize: () => {
      'worklet';
      if (held.get() < 0) return;
      held.set(-1);
      scheduleOnRN(onChange, null);
    },
  });
  return { gesture, held };
}
