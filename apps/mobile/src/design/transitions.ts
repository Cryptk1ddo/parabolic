/**
 * Transitions (PAR-030, redone). One rule: motion follows the finger, then settles with a named spring.
 *  - The three main pages (Insights, Home, Timeline) share one track. Every page's look is a pure
 *    function of the pager position, so it tracks the drag and reverses exactly (`pageStyle`).
 *  - Pushed screens (Activity feed, Profile, Settings, task detail) use the platform's own push and
 *    swipe-back. Nothing is layered on top of it: no zoom-ins, no staggered rises.
 *  - Search and Focus cross-fade; sheets are native sheets.
 */
import { Extrapolation, interpolate } from 'react-native-reanimated';

/**
 * Style for page `index` while the pager sits at `pos` (page units, 0…2). The page being left drifts
 * back and dims; the page arriving slides in from a slightly deeper layer. Worklet: call inside useAnimatedStyle.
 */
export function pageStyle(pos: number, index: number, width: number) {
  'worklet';
  const d = pos - index; // -1 right of the viewport … 0 centred … 1 left of it
  const a = Math.min(1, Math.abs(d));
  return {
    opacity: interpolate(a, [0, 1], [1, 0.35], Extrapolation.CLAMP),
    transform: [
      { translateX: d * width * 0.18 }, // parallax: the page moves at 82% of the track speed
      { scale: interpolate(a, [0, 1], [1, 0.94], Extrapolation.CLAMP) },
    ],
  };
}

/** Native-stack animation per route; the default push everywhere except these. */
export const stackAnimation = {
  search: 'fade',
  focus: 'fade',
} as const;
