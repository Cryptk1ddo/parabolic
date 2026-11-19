/**
 * Motion system (PAR-003). Every animation uses one of these springs so the app
 * moves with one physical character. All of them respect the system Reduce Motion setting.
 */
import { ReduceMotion, type WithSpringConfig } from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';
import { Platform } from 'react-native';

export const spring = {
  /** Cards settling into place, sheet snaps. */
  settle: { damping: 40, stiffness: 380, mass: 0.9, reduceMotion: ReduceMotion.System } satisfies WithSpringConfig,
  /** Small controls: toggles, pills, press feedback. */
  snappy: { damping: 34, stiffness: 600, reduceMotion: ReduceMotion.System } satisfies WithSpringConfig,
  /** Large surfaces: the card-to-focus transition. */
  surface: { damping: 30, stiffness: 210, reduceMotion: ReduceMotion.System } satisfies WithSpringConfig,
  /** Shape morphs (FAB → sub-modal): quick, a touch of overshoot, no wobble. */
  morph: { damping: 24, stiffness: 300, mass: 0.85, reduceMotion: ReduceMotion.System } satisfies WithSpringConfig,
  /** The FAB stretching into its primary action (Paper: "Round 6 / FAB hand-off · motion"): about 4 pt of overshoot, then still. */
  handoff: { damping: 22, stiffness: 260, mass: 0.9, reduceMotion: ReduceMotion.System } satisfies WithSpringConfig,
  /** A screen growing out of the control that opened it (Insights from the readiness ring): lands in ~300 ms, ~3% past, then still. */
  zoom: { damping: 21, stiffness: 240, mass: 0.9, reduceMotion: ReduceMotion.System } satisfies WithSpringConfig,
  /** Progress values: rings and bars. */
  gauge: { damping: 20, stiffness: 120, reduceMotion: ReduceMotion.System } satisfies WithSpringConfig,
} as const;

/**
 * A spring that stops at its target instead of passing it: for things that leave the screen or close, where an
 * overshoot would show what lies beyond. One helper, so "no overshoot" is spelled the same everywhere.
 * A worklet: gesture callbacks on the UI thread call it synchronously (Home's review pull, the phase sheet).
 */
export const landing = <T extends WithSpringConfig>(s: T) => {
  'worklet';
  return { ...s, overshootClamping: true } satisfies WithSpringConfig;
};

/**
 * A page or strip sliding to its slot (the Timeline's days). Like `settle` without overshoot: past the slot nothing
 * is drawn yet. It also counts as arrived once it is within about a point of the slot. The default waits for a
 * far smaller remainder, about a quarter of a second after the page looks still, and the day only changes on arrival.
 */
export const PAGE_SETTLE = { ...landing(spring.settle), energyThreshold: 4e-6 } satisfies WithSpringConfig;

/** Horizontal distance (pt) a card must travel to commit a swipe. */
export const SWIPE_COMMIT = 110;
export const SWIPE_VELOCITY = 700;

/**
 * Press-and-hold on the quick-actions button, tuned in the FAB hold lab prototype.
 * A release before `commitMs` is a tap. After commit, keeping still on the button for `talkAfterMs` starts talking.
 */
export const hold = {
  chargeFromMs: 200,
  commitMs: 450,
  talkAfterMs: 580,
  /** Slide this far left while talking to cancel. */
  cancelSlidePt: 80,
  /** Peak opacity of the charge halo and the talking glow. */
  glow: 0.9,
} as const;

/**
 * Home's review pull starts against a detent: the first `breakPt` of finger travel moves Home only `givePt`-ish
 * (rubber band, about 11 pt at the break) with soft friction ticks, then it snaps free and catches up to the finger.
 */
export const detent = { breakPt: 36, givePt: 24 } as const;

/** Delay between sub-modals as they leave or return to the FAB. */
export const MORPH_STAGGER_MS = 45;

const safe = (f: () => Promise<void>) => {
  if (Platform.OS === 'web') return;
  f().catch(() => undefined);
};

export const haptic = {
  tick: () => safe(() => Haptics.selectionAsync()),
  tap: () => safe(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)),
  firm: () => safe(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)),
  success: () => safe(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)),
  warn: () => safe(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning)),
  /** Friction while pulling against a hold: very soft, made to repeat in quick succession. */
  friction: () => safe(() => Platform.OS === 'android'
    ? Haptics.performAndroidHapticsAsync(Haptics.AndroidHaptics.Segment_Frequent_Tick)
    : Haptics.selectionAsync()),
  /** Breaking free of that hold: one crisp click. */
  snap: () => safe(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Rigid)),
};
