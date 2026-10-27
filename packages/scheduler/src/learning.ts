/**
 * Learning from session feedback. Deliberately simple and bounded:
 * a per-kind multiplier on estimates, clamped to [0.7, 1.6].
 */
import { MINUTE, type FocusSession, type Instant, type Task, type WorkKind } from '@parabolic/shared';

export type EstimateBias = Record<WorkKind, number>;
export const NEUTRAL_BIAS: EstimateBias = { deep: 1, creative: 1, admin: 1, comms: 1, physical: 1, learning: 1 };
export const BIAS_MIN = 0.7;
export const BIAS_MAX = 1.6;

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
export const roundTo5 = (m: number) => Math.max(5, Math.round(m / 5) * 5);

export function biasFactor(feel: FocusSession['estimateFeel']): number {
  return feel === 'longer' ? 1.1 : feel === 'shorter' ? 0.92 : 1;
}

export interface LearnResult {
  tasks: Task[];
  bias: EstimateBias;
}

/**
 * Apply one finished session:
 *  - the session's task is completed, or its remaining estimate is re-computed;
 *  - the kind's bias moves by the estimate feedback;
 *  - untouched, not-yet-started tasks of the same kind are re-estimated from their original estimate.
 */
export function applySession(tasks: Task[], session: FocusSession, bias: EstimateBias, at: Instant): LearnResult {
  const task = tasks.find(t => t.id === session.taskId);
  if (!task) return { tasks, bias };
  const f = biasFactor(session.estimateFeel);
  const newBias = { ...bias, [task.kind]: clamp(bias[task.kind] * f, BIAS_MIN, BIAS_MAX) };
  const longer = session.estimateFeel === 'longer';

  const next = tasks.map(t => {
    if (t.id === task.id) {
      if (session.outcome === 'done') {
        return { ...t, status: 'done' as const, completedAt: session.endedAt, scheduledAt: undefined, remaining: undefined, updatedAt: at };
      }
      const left = session.outcome === 'partial'
        ? roundTo5(Math.max(10, (t.estimateMin - session.activeMin) * (longer ? 1.4 : 1) + (longer ? 10 : 0)))
        : roundTo5(t.estimateMin * (longer ? 1.2 : 1));
      return { ...t, status: 'in_progress' as const, estimateMin: left, remaining: session.remaining ?? t.remaining, scheduledAt: undefined, updatedAt: at };
    }
    if (f !== 1 && t.kind === task.kind && t.status === 'todo') {
      return { ...t, estimateMin: roundTo5(t.baseEstimateMin * newBias[task.kind]), updatedAt: at };
    }
    return t;
  });
  return { tasks: next, bias: newBias };
}

/** Minutes of a session that actually happened, excluding pauses. */
export const sessionMinutes = (s: FocusSession) => Math.max(0, Math.round((s.endedAt - s.startedAt) / MINUTE));
