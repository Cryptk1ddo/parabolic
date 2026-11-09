/**
 * How the aura drifts, as fractions of the screen so it looks the same on any phone. The periods are unrelated
 * numbers, so the shape never quite repeats. The bright glow only moves sideways, upward and smaller: it never
 * reaches further down the screen than it sits at rest, because headlines sit below it.
 */
const TAU = Math.PI * 2;
const wave = (seconds: number, period: number) => {
  'worklet';
  return Math.sin((TAU * seconds) / period);
};

export interface DriftPose {
  bloomX: number; // of the width
  bloomY: number; // of the height, never positive
  bloomScale: number; // never above 1
  bandX: number; // of the width
  bandY: number; // of the height
}

export const DRIFT_AT_REST: DriftPose = { bloomX: 0, bloomY: 0, bloomScale: 1, bandX: 0, bandY: 0 };

export function driftPose(seconds: number): DriftPose {
  'worklet';
  return {
    bloomX: 0.138 * wave(seconds, 24),
    bloomY: -0.01 * (1 + wave(seconds, 31)),
    bloomScale: 0.97 + 0.03 * wave(seconds, 37),
    bandX: -0.097 * wave(seconds, 37),
    bandY: -0.02 * wave(seconds, 29),
  };
}
