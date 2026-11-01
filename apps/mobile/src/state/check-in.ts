/**
 * The daily check-in's rules. Two five-step answers (energy, tiredness) and optional notes become one
 * `SubjectiveReport` for the local day. Pure. Notes are the only free text (ADR 0005); nothing here leaves the phone.
 */
import { dayDiff, type Instant, type SubjectiveReport } from '@parabolic/shared';

export interface Level { label: string; value: number }

/** Five steps, evenly spread on the 0-100 scale the capacity model reads. */
export const ENERGY_LEVELS: Level[] = [
  { label: 'Drained', value: 10 }, { label: 'Low', value: 30 }, { label: 'Okay', value: 50 }, { label: 'Good', value: 70 }, { label: 'Great', value: 90 },
];
export const FATIGUE_LEVELS: Level[] = [
  { label: 'None', value: 10 }, { label: 'Mild', value: 30 }, { label: 'Some', value: 50 }, { label: 'High', value: 70 }, { label: 'Heavy', value: 90 },
];

export const NOTES_MAX = 500;

export interface CheckInInput { energy?: number; fatigue?: number; notes?: string }

/** The latest report recorded today, up to `now`; the same one the capacity model uses. */
export function todaysCheckIn(reports: SubjectiveReport[], now: Instant, tz: string): SubjectiveReport | undefined {
  return reports
    .filter(r => r.recordedAt <= now && dayDiff(now, r.recordedAt, tz) === 0)
    .sort((a, b) => b.recordedAt - a.recordedAt)[0];
}

/** The step nearest a stored value, so an earlier check-in (or one from another scale) prefills the form. */
export function nearestLevel(levels: Level[], value: number | undefined): number | undefined {
  if (value == null) return undefined;
  return levels.reduce((best, l) => (Math.abs(l.value - value) < Math.abs(best - value) ? l.value : best), levels[0]!.value);
}

/** A check-in needs at least one answer; notes alone say nothing the model can use. */
export function canSave(input: CheckInInput): boolean {
  return input.energy != null || input.fatigue != null;
}

/**
 * Records today's check-in. One report per local day: a second check-in replaces today's, earlier days stay as they were.
 * Notes are trimmed, capped and left out when empty.
 */
export function recordCheckIn(reports: SubjectiveReport[], input: CheckInInput, now: Instant, tz: string, id: string): SubjectiveReport[] {
  const notes = input.notes?.trim().slice(0, NOTES_MAX);
  const report: SubjectiveReport = {
    id, recordedAt: now,
    ...(input.energy != null ? { energy: input.energy } : {}),
    ...(input.fatigue != null ? { fatigue: input.fatigue } : {}),
    ...(notes ? { notes } : {}),
  };
  return [...reports.filter(r => !(r.recordedAt <= now && dayDiff(now, r.recordedAt, tz) === 0)), report];
}
