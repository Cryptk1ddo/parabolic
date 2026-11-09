import { describe, expect, it } from 'vitest';
import { HOUR, fromWall, type CalibrationWeights, type FocusSession } from '@parabolic/shared';
import {
  HYPOTHESIS_UNIT, HYPOTHESIS_WEIGHT_MAX, RESEARCH_WEIGHT_MAX, RESEARCH_WEIGHT_MIN, brier, decide, decideCalibration, defaultWeights, fitWeights, proposeCalibration, sessionSuccess,
  type CalibrationCheckIn, type CalibrationSession, type HypothesisFeatures, type HypothesisId, type ProposalResult,
} from '../src';
import { world } from './helpers';

const TZ = 'Europe/Rome';
const DAY = 24 * HOUR;
const T0 = fromWall(2026, 9, 1, 8, 0, TZ);
const ALL: HypothesisId[] = ['warmthTrend', 'pulseTrend', 'breathingTrend', 'earlyMorningArousal', 'darkWake', 'shortDays'];

/** Seeded LCG returning [0, 1). */
function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

interface Spec { n: number; truth: (pts: Record<string, number>, hyp: HypothesisFeatures) => number; seed?: number; start?: number }
/** Points uniform in +-20 (`sleep`) and +-10 (`hrv`). The outcome is 1 when the true probability beats a seeded draw. */
function makeSessions(spec: Spec, hyp: (r: () => number) => HypothesisFeatures = () => ({})): CalibrationSession[] {
  const r = lcg(spec.seed ?? 7);
  return Array.from({ length: spec.n }, (_, i) => {
    const points = { sleep: (r() * 2 - 1) * 20, hrv: (r() * 2 - 1) * 10 };
    const hypotheses = hyp(r);
    const p = spec.truth(points, hypotheses);
    return { id: `s${String(i).padStart(3, '0')}`, startedAt: (spec.start ?? T0) + i * DAY, y: (p > r() ? 1 : 0) as 0 | 1, points, hypotheses };
  });
}
/** Probability effect of hypothesis weights `w`, in the same scaled units the model uses (value * HYPOTHESIS_UNIT). */
const hypEffect = (h: HypothesisFeatures, w: Partial<Record<HypothesisId, number>>): number =>
  ALL.reduce((sum, k) => sum + 0.01 * (w[k] ?? 0) * (h[k] ?? 0) * HYPOTHESIS_UNIT[k], 0);
const clampP = (p: number): number => Math.min(0.98, Math.max(0.02, p));
const linear = (ws: number, wh: number) => (p: Record<string, number>) => 0.5 + 0.01 * (ws * (p.sleep ?? 0) + wh * (p.hrv ?? 0));
function makeCheckIns(n: number, start = T0): CalibrationCheckIn[] {
  const r = lcg(99);
  return Array.from({ length: n }, (_, i) => {
    const points = { sleep: (r() * 2 - 1) * 20, hrv: (r() * 2 - 1) * 10 };
    return { id: `c${String(i).padStart(3, '0')}`, recordedAt: start + i * DAY, energy: Math.round(100 * (0.5 + 0.01 * (1.8 * points.sleep + points.hrv))), points, hypotheses: {} };
  });
}
const NOW = T0 + 400 * DAY;
const propose = (sessions: CalibrationSession[], checkIns: CalibrationCheckIn[], extra: Partial<Parameters<typeof proposeCalibration>[0]> = {}): ProposalResult =>
  proposeCalibration({ sessions, checkIns, current: defaultWeights(['sleep', 'hrv']), now: NOW, timeZone: TZ, ...extra });
const good = () => makeSessions({ n: 200, truth: linear(1.8, 1) });

describe('fitWeights', () => {
  it('returns exactly the prior with no data, for any set of ids', () => {
    const r = lcg(3);
    for (let k = 0; k < 20; k++) {
      const ids = Array.from({ length: Math.floor(r() * 6) }, (_, i) => `id${i}_${Math.floor(r() * 100)}`);
      const { weights } = fitWeights([], [], { hypothesisIds: ALL, researchIds: ids });
      expect(weights).toEqual(defaultWeights([...new Set(ids)]));
    }
  });

  it('keeps the prior for a feature that is always missing', () => {
    const sessions = good().map(s => ({ ...s, points: { ...s.points, ghost: undefined } }));
    const { weights } = fitWeights(sessions, [], { hypothesisIds: ALL });
    expect(weights.research.ghost).toBeCloseTo(1, 12);
    for (const id of ALL) expect(weights.hypothesis[id]).toBe(0);
  });

  it('recovers a stronger sleep weight from 200 sessions and leaves hrv near 1', () => {
    const { weights } = fitWeights(good(), [], { hypothesisIds: ALL });
    expect(weights.research.sleep).toBeGreaterThan(1.3);
    expect(Math.abs((weights.research.hrv ?? 0) - 1)).toBeLessThan(0.25);
  });

  it('clamps research and hypothesis weights', () => {
    const up = fitWeights(makeSessions({ n: 1500, truth: p => 0.5 + 0.03 * (p.sleep ?? 0) }), [], { hypothesisIds: ALL });
    expect(up.weights.research.sleep).toBe(RESEARCH_WEIGHT_MAX);
    const down = fitWeights(makeSessions({ n: 1500, truth: p => 0.5 - 0.03 * (p.hrv ?? 0) }), [], { hypothesisIds: ALL });
    expect(down.weights.research.hrv).toBe(RESEARCH_WEIGHT_MIN);
    const hyp = fitWeights(makeSessions({ n: 1500, truth: (_p, h) => clampP(0.5 + hypEffect(h, { warmthTrend: 2 })) }, r => ({ warmthTrend: (r() * 2 - 1) * 0.3 })), [], { hypothesisIds: ALL });
    expect(hyp.weights.hypothesis.warmthTrend).toBe(HYPOTHESIS_WEIGHT_MAX);
  });

  it('keeps at most two hypothesis features, the truly strongest pair', () => {
    // Effect per feature = weight * half-range in points: warmth 0.1*15, pulse 0.2*15, breathing 0.6*20, darkWake 0.9*20.
    const w = { warmthTrend: 0.1, pulseTrend: 0.2, breathingTrend: 0.6, darkWake: 0.9 };
    const sessions = makeSessions(
      { n: 800, truth: (_p, h) => clampP(0.5 + hypEffect({ ...h, darkWake: (h.darkWake ?? 0) - 60 }, w)) },
      r => ({ warmthTrend: (r() * 2 - 1) * 0.3, pulseTrend: (r() * 2 - 1) * 3, breathingTrend: (r() * 2 - 1) * 1, darkWake: r() * 120 }),
    );
    const { weights } = fitWeights(sessions, [], { hypothesisIds: ALL });
    expect(ALL.filter(id => weights.hypothesis[id] !== 0)).toEqual(['breathingTrend', 'darkWake']);
  });

  it('breaks ties between equally strong hypothesis features in fixed order', () => {
    // The same scaled value in three features, so they are indistinguishable except by order.
    const sessions = makeSessions(
      { n: 1500, truth: (_p, h) => clampP(0.5 + hypEffect(h, { warmthTrend: 3 })) },
      r => { const v = (r() * 2 - 1) * 15; return { warmthTrend: v / HYPOTHESIS_UNIT.warmthTrend, pulseTrend: v / HYPOTHESIS_UNIT.pulseTrend, breathingTrend: v / HYPOTHESIS_UNIT.breathingTrend }; },
    );
    const { weights, z } = fitWeights(sessions, [], { hypothesisIds: ALL });
    expect(Math.abs(z.breathingTrend ?? 0)).toBeGreaterThanOrEqual(2);
    expect(weights.hypothesis.warmthTrend).not.toBe(0);
    expect(weights.hypothesis.pulseTrend).not.toBe(0);
    expect(weights.hypothesis.breathingTrend).toBe(0);
  });

  it('picks up a strong true effect in realistic units with the real constants', () => {
    const sessions = makeSessions(
      { n: 800, truth: (_p, h) => clampP(0.5 + hypEffect({ ...h, darkWake: (h.darkWake ?? 0) - 60 }, { darkWake: -0.8 })) },
      r => ({
        warmthTrend: (r() * 2 - 1) * 0.3, pulseTrend: (r() * 2 - 1) * 3, breathingTrend: (r() * 2 - 1) * 1,
        earlyMorningArousal: Math.floor(r() * 3), darkWake: r() * 120, shortDays: r() - 0.5,
      }),
    );
    const { weights } = fitWeights(sessions, [], { hypothesisIds: ALL });
    expect(weights.hypothesis.darkWake).toBeLessThan(-0.4);
    expect(weights.hypothesis.darkWake).toBeGreaterThan(-1.01);
    for (const id of ALL.filter(k => k !== 'darkWake')) expect(Math.abs(weights.hypothesis[id] ?? 0)).toBeLessThan(0.2);
  });
});

describe('brier', () => {
  const base: CalibrationSession = { id: 'b', startedAt: T0, y: 1, points: { sleep: 10 }, hypotheses: {} };
  const w = defaultWeights(['sleep']);
  it('is the squared error of the predicted probability', () => {
    expect(brier([base], w, { a: 0.5, c: 0 })).toBeCloseTo(0.16, 12); // p = 0.5 + 0.01 * 10
  });
  it('adds a hypothesis weight in scaled units, and ignores one at 0', () => {
    const s = { ...base, hypotheses: { warmthTrend: 0.2 } }; // 0.2 degC * 50 = 10 points
    expect(brier([s], w, { a: 0.5, c: 0 })).toBeCloseTo(0.16, 12);
    expect(brier([s], { ...w, hypothesis: { ...w.hypothesis, warmthTrend: 1 } }, { a: 0.5, c: 0 })).toBeCloseTo(0.09, 12); // p = 0.7
  });
});

describe('proposeCalibration', () => {
  it('proposes stronger weights when held-out sessions agree', () => {
    const r = propose(good(), makeCheckIns(15));
    expect(r.status).toBe('proposed');
    if (r.status !== 'proposed') return;
    const c = r.recommendation.calibration!;
    expect(r.recommendation.kind).toBe('calibrate');
    expect(c.proposed.research.sleep).toBeGreaterThan(1.3);
    expect(c.brier.proposed).toBeLessThan(c.brier.current);
    expect(r.recommendation.reason).toContain('sleep');
    expect(r.recommendation.factors.length).toBeGreaterThan(0);
  });

  it('proposes nothing when the held-out sessions contradict the training sessions', () => {
    const early = makeSessions({ n: 160, truth: linear(1.8, 1) });
    const late = makeSessions({ n: 40, truth: linear(-1.8, -1), seed: 11, start: T0 + 160 * DAY }).map((s, i) => ({ ...s, id: `z${i}` }));
    expect(propose([...early, ...late], makeCheckIns(15))).toEqual({ status: 'none', why: 'not_better' });
  });

  it('applies each gate', () => {
    const s = good();
    expect(propose(s.slice(0, 19), makeCheckIns(15))).toEqual({ status: 'none', why: 'too_few_sessions' });
    expect(propose(s, makeCheckIns(9))).toEqual({ status: 'none', why: 'too_few_check_ins' });
    // Check-ins at or after the split are not training data, so ten of them do not open the gate.
    const split = s[Math.floor(s.length * 0.8)]!.startedAt;
    expect(propose(s, makeCheckIns(10, split))).toEqual({ status: 'none', why: 'too_few_check_ins' });
    expect(propose(s, [...makeCheckIns(10), ...makeCheckIns(10, split).map(c => ({ ...c, id: `late${c.id}` }))]).status).toBe('proposed');
    expect(propose(s.map(x => ({ ...x, y: 1 as const })), makeCheckIns(15))).toEqual({ status: 'none', why: 'degenerate' });
    const last = fromWall(2026, 10, 21, 12, 0, TZ);
    expect(propose(s, makeCheckIns(15), { lastProposedAt: last, now: fromWall(2026, 10, 27, 12, 0, TZ) })).toEqual({ status: 'none', why: 'too_soon' });
    // Seven local days later, across the 25 Oct clock change, it passes.
    expect(propose(s, makeCheckIns(15), { lastProposedAt: last, now: fromWall(2026, 10, 28, 0, 30, TZ) }).status).toBe('proposed');
  });

  it('proposes nothing when the change is under the minimum', () => {
    const s = good();
    const first = propose(s, makeCheckIns(15));
    if (first.status !== 'proposed') throw new Error('expected a proposal');
    // Start 0.02 away from the fitted sleep weight: the refit moves one weight by 0.02, under MIN_WEIGHT_CHANGE.
    const p = first.recommendation.calibration!.proposed;
    const current = { ...p, research: { ...p.research, sleep: (p.research.sleep ?? 1) - 0.02 } };
    expect(propose(s, makeCheckIns(15), { current })).toEqual({ status: 'none', why: 'no_change' });
  });

  it('gives the same answer for a shuffled copy of the same input', () => {
    const s = good();
    const c = makeCheckIns(15);
    const shuffle = <T,>(xs: T[], seed: number): T[] => { const r = lcg(seed); return xs.map(x => [r(), x] as const).sort((a, b) => a[0] - b[0]).map(x => x[1]); };
    expect(propose(shuffle(s, 5), shuffle(c, 6))).toEqual(propose(s, c));
  });
});

describe('decideCalibration', () => {
  const proposal = (): { rec: ReturnType<typeof must>; current: CalibrationWeights } => {
    const current = defaultWeights(['sleep', 'hrv']);
    return { rec: must(propose(good(), makeCheckIns(15), { current })), current };
  };
  function must(r: ProposalResult) { if (r.status !== 'proposed') throw new Error('expected a proposal'); return r.recommendation; }

  it('approves to the proposal, undoes to the previous set exactly, and keeps current on dismiss', () => {
    const { rec, current } = proposal();
    const before = structuredClone(current);
    const approved = decideCalibration(rec, 'approved', current, NOW);
    expect(approved.weights).toEqual(rec.calibration!.proposed);
    expect(approved.recommendation.decision).toBe('approved');
    expect(approved.recommendation.decidedAt).toBe(NOW);
    const undone = decideCalibration(approved.recommendation, 'undone', approved.weights, NOW + 1);
    expect(undone.weights).toEqual(before);
    expect(decideCalibration(rec, 'dismissed', current, NOW).weights).toEqual(before);
    expect(current).toEqual(before);
  });

  it('undo of a dismissed recommendation leaves the current set unchanged', () => {
    const { rec, current } = proposal();
    const dismissed = decideCalibration(rec, 'dismissed', current, NOW);
    const undone = decideCalibration(dismissed.recommendation, 'undone', current, NOW + 1);
    expect(undone.weights).toEqual(current);
  });

  it('undo of a recommendation that was never approved does not roll weights back', () => {
    const { rec, current } = proposal();
    const later = { ...current, research: { ...current.research, sleep: 1.7 } };
    expect(decideCalibration(rec, 'undone', later, NOW).weights).toEqual(later);
  });

  it('approves and undoes only with a calibration payload', () => {
    const { rec, current } = proposal();
    const bare = { ...rec };
    delete bare.calibration;
    expect(() => decideCalibration(bare, 'approved', current, NOW)).toThrow();
    expect(() => decideCalibration({ ...bare, decision: 'approved' }, 'undone', current, NOW)).toThrow();
  });

  it('leaves tasks unchanged in the engine decide', () => {
    const { rec } = proposal();
    const w = world();
    for (const d of ['approved', 'dismissed', 'undone'] as const) {
      const out = decide(rec, d, w.tasks, w.events, NOW);
      expect(out.tasks).toBe(w.tasks);
      expect(out.recommendation.decision).toBe(d);
    }
  });
});

describe('sessionSuccess', () => {
  const base = { id: 'x', taskId: 't', startedAt: 0, endedAt: 1, plannedMin: 25, activeMin: 25, interruptions: 0 };
  it('counts done sessions that did not run long', () => {
    const f = (outcome: FocusSession['outcome'], estimateFeel?: FocusSession['estimateFeel']): FocusSession => ({ ...base, outcome, ...(estimateFeel ? { estimateFeel } : {}) });
    expect(sessionSuccess(f('done'))).toBe(1);
    expect(sessionSuccess(f('done', 'accurate'))).toBe(1);
    expect(sessionSuccess(f('done', 'longer'))).toBe(0);
    expect(sessionSuccess(f('partial'))).toBe(0);
  });
});
