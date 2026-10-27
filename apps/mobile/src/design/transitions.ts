/**
 * Screen transitions (PAR-030). Shared elements keep their identity as the surface changes; each
 * transition names one spring from motion.ts and is listed in the Paper "Home v2 / Transitions" board.
 * React Navigation cannot share a view between two routes, so the incoming screen's element
 * grows or sweeps into place with the same spring while the stack cross-fades underneath.
 */
import { FadeIn, FadeInDown, ReduceMotion, ZoomIn, type WithSpringConfig } from 'react-native-reanimated';
import { MORPH_STAGGER_MS, spring } from './motion';

const damping = (s: WithSpringConfig) => s.damping ?? 30;
const stiffness = (s: WithSpringConfig) => s.stiffness ?? 210;

export const enter = {
  /** Large surfaces rising into place: Activity feed cards, profile headers. */
  surface: (index = 0) => FadeInDown.delay(index * MORPH_STAGGER_MS).springify().damping(damping(spring.surface)).stiffness(stiffness(spring.surface)).reduceMotion(ReduceMotion.System),
  /** A control growing into the next screen: avatar → Profile, ring → Insights. */
  morph: () => ZoomIn.springify().damping(damping(spring.morph)).stiffness(stiffness(spring.morph)).reduceMotion(ReduceMotion.System),
  /** Plain cross-fade for content that must not move. */
  fade: () => FadeIn.reduceMotion(ReduceMotion.System),
};

/** Native-stack animation per route. */
export const stackAnimation = {
  feed: 'fade_from_bottom',
  insights: 'fade',
  you: 'fade_from_bottom',
  search: 'fade',
  focus: 'fade',
} as const;
