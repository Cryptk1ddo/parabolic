import { describe, expect, it } from 'vitest';
import { MINUTE, type FocusSession } from '@parabolic/shared';
import { BIAS_MAX, NEUTRAL_BIAS, applySession } from '../src';
import { world } from './helpers';

const session = (taskId: string, start: number, patch: Partial<FocusSession> = {}): FocusSession => ({
  id: `se-${taskId}`, taskId, startedAt: start, endedAt: start + 30 * MINUTE, plannedMin: 50, activeMin: 30,
  interruptions: 0, outcome: 'done', focusRating: 4, estimateFeel: 'accurate', ...patch,
});

describe('learning from sessions', () => {
  it('completes the task on a done outcome', () => {
    const w = world();
    const { tasks } = applySession(w.tasks, session('s1', w.now), NEUTRAL_BIAS, w.now);
    const t = tasks.find(x => x.id === 's1')!;
    expect(t.status).toBe('done');
    expect(t.completedAt).toBe(w.now + 30 * MINUTE);
  });

  it('re-estimates the remainder of a partial session that ran long', () => {
    const w = world();
    const { tasks, bias } = applySession(w.tasks, session('s1', w.now, { outcome: 'partial', estimateFeel: 'longer', remaining: 'emails' }), NEUTRAL_BIAS, w.now);
    const t = tasks.find(x => x.id === 's1')!;
    expect(t.status).toBe('in_progress');
    expect(t.estimateMin).toBe(40); // (50 - 30) * 1.4 + 10 = 38 → 40
    expect(t.remaining).toBe('emails');
    expect(bias.deep).toBeCloseTo(1.1);
    // Other unstarted deep tasks grow from their original estimate.
    expect(tasks.find(x => x.id === 'p4')!.estimateMin).toBe(55);
    // Other kinds untouched.
    expect(tasks.find(x => x.id === 's2')!.estimateMin).toBe(25);
  });

  it('never compounds and stays within bounds', () => {
    const w = world();
    let state = { tasks: w.tasks, bias: NEUTRAL_BIAS };
    for (let i = 0; i < 20; i++) {
      state = applySession(state.tasks, session('p3', w.now, { outcome: 'none', estimateFeel: 'longer' }), state.bias, w.now);
    }
    expect(state.bias.deep).toBe(BIAS_MAX);
    // p4 base is 50; at the cap it is 80, however many sessions ran.
    expect(state.tasks.find(x => x.id === 'p4')!.estimateMin).toBe(80);
  });
});
