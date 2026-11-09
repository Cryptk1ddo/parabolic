/** What each sleep phase does and how to support it. Plain copy, behavioural tips only; nothing here is logged or sent. */
export type GuidePhase = 'deep' | 'rem' | 'light';

export type PhaseGuide = {
  title: string;
  role: string;
  tips: readonly [string, string, string];
};

export const PHASE_GUIDE: Record<GuidePhase, PhaseGuide> = {
  deep: {
    title: 'Deep sleep',
    role: 'Deep sleep is when the body does most of its physical repair. Growth hormone is released and the brain consolidates what you learned. Most of it comes in the first half of the night.',
    tips: [
      'Keep a consistent bedtime and wake time, so deep sleep arrives early in the night.',
      'Exercise during the day, and finish hard sessions a few hours before bed.',
      'Keep the room cool and dark, and leave a late meal or alcohol out of the evening.',
    ],
  },
  rem: {
    title: 'REM sleep',
    role: 'REM sleep helps the brain process emotions and fix memories. Most of it comes late in the night, so a cut-short morning costs REM first.',
    tips: [
      'Keep a consistent wake time, and give yourself enough time in bed to reach the morning cycles.',
      'Avoid alcohol late at night. It suppresses REM and breaks up sleep.',
      'Stop caffeine by early afternoon so it does not shorten your night.',
    ],
  },
  light: {
    title: 'Light sleep',
    role: 'Light sleep is the transition stage and the largest share of the night. It links the deeper phases, and the brief bursts of activity in it, called spindles, support learning.',
    tips: [
      'Wind down with dim light for the last hour, and put screens away.',
      'Keep the room cool, dark and quiet so you drift off and settle back quickly.',
      'Get daylight and movement earlier in the day to strengthen your sleep drive.',
    ],
  },
};

export const PHASE_ESTIMATE_NOTE = "Your band's phases are estimates, not a lab measurement.";

export function isGuidePhase(key: string): key is GuidePhase {
  return key === 'deep' || key === 'rem' || key === 'light';
}
