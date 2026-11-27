import { MINUTE, type Recommendation } from '@parabolic/shared';

export function calibrationRecords(taskId: string, now: number): Recommendation[] {
  const decisions = [undefined, 'approved', 'dismissed', 'undone'] as const;
  return ['', taskId].flatMap(id => decisions.map(decision => ({
    id: `calibration:${id}:${decision ?? 'pending'}`,
    kind: 'calibrate',
    taskId: id,
    createdAt: now,
    decision,
    decidedAt: decision ? now : undefined,
    proposedStart: id ? now + 60 * MINUTE : undefined,
    reason: 'Adjust the calibration.',
    factors: [],
    confidence: 'medium',
    inputs: { capacity: 60, capacityConfidence: 'medium', windowMin: 30, missingSignals: [] },
  })));
}
