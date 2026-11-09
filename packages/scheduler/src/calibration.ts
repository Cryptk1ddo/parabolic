/**
 * Calibration (spec section 8): fit the person's own weights for the research points and the hypothesis features
 * from their focus sessions and energy check-ins, and propose them only when they predict held-out sessions better.
 * A Bayesian linear probability model with a closed-form Gaussian posterior (ridge as a Gaussian prior). Pure:
 * the clock and the time zone are arguments, and nothing here is ever applied without `decideCalibration`.
 */
import { addDays, type CalibrationChange, type CalibrationWeights, type Decision, type FocusSession, type Id, type Instant, type Recommendation, type ScoreFactor } from '@parabolic/shared';
import { HYPOTHESIS_UNIT, type HypothesisFeatures, type HypothesisId } from './signals/hypotheses';

/** Prior mean of every research weight. research: heur.points */
export const RESEARCH_PRIOR_MEAN = 1;
/** Prior SD of every research weight. research: heur.points */
export const RESEARCH_PRIOR_SD = 0.35;
/** Prior SD of every hypothesis weight, centred on 0. research: peat.warmth, peat.pulse, peat.breathing, peat.stress_rhythm, peat.darkness */
export const HYPOTHESIS_PRIOR_SD = 0.25;
/** research: heur.points */
export const RESEARCH_WEIGHT_MIN = 0.5;
/** research: heur.points */
export const RESEARCH_WEIGHT_MAX = 2;
/** research: peat.warmth, peat.pulse, peat.breathing, peat.stress_rhythm, peat.darkness */
export const HYPOTHESIS_WEIGHT_MIN = -1;
/** research: peat.warmth, peat.pulse, peat.breathing, peat.stress_rhythm, peat.darkness */
export const HYPOTHESIS_WEIGHT_MAX = 1;
/** Focus sessions needed before any proposal. research: calib.brier */
export const MIN_SESSIONS = 20;
/** Energy check-ins needed before any proposal. research: calib.brier */
export const MIN_CHECK_INS = 10;
/** Share of the most recent sessions held out to score the weights. research: calib.brier */
export const HOLDOUT_SHARE = 0.2;
/** Hypothesis features that may carry a weight at once. research: peat.warmth, peat.pulse, peat.breathing, peat.stress_rhythm, peat.darkness */
export const MAX_HYPOTHESIS_WEIGHTS = 2;
/** Local days between proposals. research: heur.calibration */
export const PROPOSAL_INTERVAL_DAYS = 7;
/** One point of readiness is this much probability of a successful session. research: heur.calibration */
export const POINTS_TO_PROB = 0.01;
/** Noise variance of a session outcome (0 or 1). research: heur.calibration */
export const SESSION_NOISE_VAR = 0.25;
/** Noise variance of a check-in's energy, as a share of 100. research: heur.calibration */
export const CHECK_IN_NOISE_VAR = 0.04;
/** Prior SD of the intercepts and the demand-gap term, which are fitted and never stored. research: heur.calibration */
export const NUISANCE_PRIOR_SD = 1;
/** A hypothesis feature needs |z| at least this to be a candidate. research: heur.calibration */
export const HYPOTHESIS_MIN_Z = 2;
/** Smallest largest-change worth proposing. research: heur.calibration */
export const MIN_WEIGHT_CHANGE = 0.05;
/** Weights are rounded to this step. research: heur.calibration */
export const WEIGHT_STEP = 0.01;

/** A change of this many weight steps' worth fills a factor bar (value = |delta| / this, clamped to 0-1). research: heur.calibration */
export const FACTOR_FULL_DELTA = 1.5;

/** Fixed order, used for columns and to break ties. */
const HYPOTHESIS_ORDER: readonly HypothesisId[] = ['warmthTrend', 'pulseTrend', 'breathingTrend', 'earlyMorningArousal', 'darkWake', 'shortDays'];
const EPS = 1e-12;

export interface CalibrationSession {
  id: Id;
  startedAt: Instant;
  y: 0 | 1;
  points: Record<string, number | undefined>;
  hypotheses: HypothesisFeatures;
  /** Minutes the task wanted beyond the window, if known. Missing counts as 0. */
  demandGap?: number;
}

export interface CalibrationCheckIn {
  id: Id;
  recordedAt: Instant;
  /** 0-100. */
  energy: number;
  /** The caller must leave the `check_in` component out of these points (spec 8.1): the energy is the target. */
  points: Record<string, number | undefined>;
  hypotheses: HypothesisFeatures;
}

export type ProposalResult =
  | { status: 'proposed'; recommendation: Recommendation }
  | { status: 'none'; why: 'too_few_sessions' | 'too_few_check_ins' | 'too_soon' | 'degenerate' | 'not_better' | 'no_change' };

/** A session went well when the work got done and did not take longer than the person thought. */
export function sessionSuccess(s: FocusSession): 0 | 1 {
  return s.outcome === 'done' && s.estimateFeel !== 'longer' ? 1 : 0;
}

export function defaultWeights(researchIds: string[]): CalibrationWeights {
  const research: Record<string, number> = {};
  for (const id of researchIds) research[id] = RESEARCH_PRIOR_MEAN;
  const hypothesis: Record<string, number> = {};
  for (const id of HYPOTHESIS_ORDER) hypothesis[id] = 0;
  return { research, hypothesis };
}

/* ---------- Linear algebra (small, dense) ---------- */

/** Cholesky factor L (lower) of a symmetric positive-definite matrix. */
function cholesky(a: number[][]): number[][] {
  const n = a.length;
  const l: number[][] = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      let sum = a[i]![j]!;
      for (let k = 0; k < j; k++) sum -= l[i]![k]! * l[j]![k]!;
      l[i]![j] = i === j ? Math.sqrt(sum) : sum / l[j]![j]!; // invariant: A = prior precision + PSD, so sum > 0
    }
  }
  return l;
}

function cholSolve(l: number[][], b: number[]): number[] {
  const n = b.length;
  const y = new Array<number>(n).fill(0);
  for (let i = 0; i < n; i++) {
    let s = b[i]!;
    for (let k = 0; k < i; k++) s -= l[i]![k]! * y[k]!;
    y[i] = s / l[i]![i]!;
  }
  const x = new Array<number>(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let s = y[i]!;
    for (let k = i + 1; k < n; k++) s -= l[k]![i]! * x[k]!;
    x[i] = s / l[i]![i]!;
  }
  return x;
}

/* ---------- Model ---------- */

interface Row { feat: number[]; demand: number; checkIn: boolean; t: number; noise: number }

const bySession = (a: CalibrationSession, b: CalibrationSession): number => a.startedAt - b.startedAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const byCheckIn = (a: CalibrationCheckIn, b: CalibrationCheckIn): number => a.recordedAt - b.recordedAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

const clone = (w: CalibrationWeights): CalibrationWeights => ({ research: { ...w.research }, hypothesis: { ...w.hypothesis } });
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const clamp01 = (v: number): number => clamp(v, 0, 1);
const round = (v: number): number => Number((Math.round(v / WEIGHT_STEP) * WEIGHT_STEP).toFixed(Math.max(0, Math.ceil(-Math.log10(WEIGHT_STEP)))));

function featureVector(points: Record<string, number | undefined>, hyp: HypothesisFeatures, researchIds: string[]): number[] {
  return [...researchIds.map(id => points[id] ?? 0), ...HYPOTHESIS_ORDER.map(id => (hyp[id] ?? 0) * HYPOTHESIS_UNIT[id])]; // missing is 0, which every feature treats as neutral (rule 6)
}

function buildRows(sessions: CalibrationSession[], checkIns: CalibrationCheckIn[], researchIds: string[]): Row[] {
  return [
    ...[...sessions].sort(bySession).map(s => ({ feat: featureVector(s.points, s.hypotheses, researchIds), demand: s.demandGap ?? 0, checkIn: false, t: s.y, noise: SESSION_NOISE_VAR })),
    ...[...checkIns].sort(byCheckIn).map(c => ({ feat: featureVector(c.points, c.hypotheses, researchIds), demand: 0, checkIn: true, t: c.energy / 100, noise: CHECK_IN_NOISE_VAR })),
  ];
}

interface Posterior { mean: number[]; chol: number[][] }

/**
 * Posterior over [weights of `cols`..., a, a_c, c]. `fixed` holds the weights of every other feature column
 * (research ids then the six hypotheses); their contribution is subtracted from the target.
 */
function posterior(rows: Row[], cols: number[], prior: { mean: number[]; sd: number[] }, fixed: number[] | null): Posterior {
  const n = prior.mean.length;
  const precision = prior.sd.map(sd => 1 / (sd * sd));
  if (rows.length === 0) return { mean: [...prior.mean], chol: cholesky(Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? precision[i]! : 0)))) };
  const a: number[][] = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? precision[i]! : 0)));
  const b = prior.mean.map((m, i) => precision[i]! * m);
  for (const r of rows) {
    const x = [...cols.map(c => r.feat[c]! * POINTS_TO_PROB), r.checkIn ? 0 : 1, r.checkIn ? 1 : 0, r.demand * POINTS_TO_PROB];
    let t = r.t;
    if (fixed) t -= r.feat.reduce((s, v, i) => s + fixed[i]! * v, 0) * POINTS_TO_PROB;
    const w = 1 / r.noise;
    for (let i = 0; i < n; i++) {
      if (x[i] === 0) continue;
      b[i]! += w * x[i]! * t;
      for (let j = 0; j < n; j++) a[i]![j]! += w * x[i]! * x[j]!;
    }
  }
  const chol = cholesky(a);
  return { mean: cholSolve(chol, b), chol };
}

function priorFor(researchCount: number, hypCols: number[]): { mean: number[]; sd: number[] } {
  return {
    mean: [...new Array<number>(researchCount).fill(RESEARCH_PRIOR_MEAN), ...hypCols.map(() => 0), 0.5, 0.5, 0],
    sd: [...new Array<number>(researchCount).fill(RESEARCH_PRIOR_SD), ...hypCols.map(() => HYPOTHESIS_PRIOR_SD), NUISANCE_PRIOR_SD, NUISANCE_PRIOR_SD, NUISANCE_PRIOR_SD],
  };
}

const allIds = (sessions: CalibrationSession[], checkIns: CalibrationCheckIn[], extra: string[] = []): string[] => {
  const set = new Set(extra);
  for (const s of sessions) for (const k of Object.keys(s.points)) set.add(k);
  for (const c of checkIns) for (const k of Object.keys(c.points)) set.add(k);
  return [...set].sort();
};

/**
 * Posterior-mean weights. Fits all candidate hypothesis features, keeps at most two with |z| of 2 or more
 * (biggest first, ties in fixed order), and refits with only those; every other hypothesis weight is 0.
 * Research ids are the keys found in the rows plus `opts.researchIds`.
 */
export function fitWeights(
  sessions: CalibrationSession[],
  checkIns: CalibrationCheckIn[],
  opts: { hypothesisIds: HypothesisId[]; researchIds?: string[] },
): { weights: CalibrationWeights; z: Record<string, number> } {
  const researchIds = allIds(sessions, checkIns, opts.researchIds);
  const nr = researchIds.length;
  const weights = defaultWeights(researchIds);
  const z: Record<string, number> = {};
  const rows = buildRows(sessions, checkIns, researchIds);
  if (rows.length === 0) return { weights, z };

  const candidates = HYPOTHESIS_ORDER.filter(id => opts.hypothesisIds.includes(id));
  const colOf = (id: HypothesisId): number => nr + HYPOTHESIS_ORDER.indexOf(id);
  const researchCols = researchIds.map((_, i) => i);

  const first = posterior(rows, [...researchCols, ...candidates.map(colOf)], priorFor(nr, candidates.map(colOf)), null);
  candidates.forEach((id, k) => {
    const idx = nr + k;
    const e = new Array<number>(first.mean.length).fill(0);
    e[idx] = 1;
    const variance = cholSolve(first.chol, e)[idx]!; // (A^-1)_hh
    z[id] = first.mean[idx]! / Math.sqrt(variance);
  });

  const order = (id: string): number => HYPOTHESIS_ORDER.indexOf(id as HypothesisId);
  const picked = candidates
    .filter(id => Math.abs(z[id]!) >= HYPOTHESIS_MIN_Z)
    .sort((p, q) => {
      const d = Math.abs(z[q]!) - Math.abs(z[p]!);
      return Math.abs(d) > 1e-9 ? d : order(p) - order(q);
    })
    .slice(0, MAX_HYPOTHESIS_WEIGHTS);

  const final = posterior(rows, [...researchCols, ...picked.map(colOf)], priorFor(nr, picked.map(colOf)), null);
  researchIds.forEach((id, i) => { weights.research[id] = round(clamp(final.mean[i]!, RESEARCH_WEIGHT_MIN, RESEARCH_WEIGHT_MAX)); });
  picked.forEach((id, k) => { weights.hypothesis[id] = round(clamp(final.mean[nr + k]!, HYPOTHESIS_WEIGHT_MIN, HYPOTHESIS_WEIGHT_MAX)); });
  return { weights, z };
}

/** Fit the intercept and demand-gap term with the weights held fixed. */
function fitNuisance(sessions: CalibrationSession[], checkIns: CalibrationCheckIn[], weights: CalibrationWeights, researchIds: string[]): { a: number; c: number } {
  const rows = buildRows(sessions, checkIns, researchIds);
  const fixed = [...researchIds.map(id => weights.research[id] ?? RESEARCH_PRIOR_MEAN), ...HYPOTHESIS_ORDER.map(id => weights.hypothesis[id] ?? 0)];
  const p = posterior(rows, [], priorFor(0, []), fixed);
  return { a: p.mean[0]!, c: p.mean[2]! };
}

/** Mean squared error of the clamped predicted probability against the outcome. A research id with no weight counts as 1. */
export function brier(sessions: CalibrationSession[], weights: CalibrationWeights, nuisance: { a: number; c: number }): number {
  if (sessions.length === 0) return 0;
  let sum = 0;
  for (const s of sessions) {
    let pts = 0;
    for (const [id, v] of Object.entries(s.points)) if (v != null) pts += (weights.research[id] ?? RESEARCH_PRIOR_MEAN) * v;
    for (const id of HYPOTHESIS_ORDER) {
      const v = s.hypotheses[id];
      if (v != null) pts += (weights.hypothesis[id] ?? 0) * v * HYPOTHESIS_UNIT[id];
    }
    const p = clamp01(nuisance.a + POINTS_TO_PROB * pts + nuisance.c * POINTS_TO_PROB * (s.demandGap ?? 0));
    sum += (p - s.y) ** 2;
  }
  return sum / sessions.length;
}

export function proposeCalibration(input: {
  sessions: CalibrationSession[];
  checkIns: CalibrationCheckIn[];
  current: CalibrationWeights;
  lastProposedAt?: Instant;
  now: Instant;
  timeZone: string;
}): ProposalResult {
  const { checkIns, current, lastProposedAt, now, timeZone } = input;
  const sessions = [...input.sessions].sort(bySession);
  if (sessions.length < MIN_SESSIONS) return { status: 'none', why: 'too_few_sessions' };
  if (lastProposedAt != null && now < addDays(lastProposedAt, PROPOSAL_INTERVAL_DAYS, timeZone)) return { status: 'none', why: 'too_soon' };

  const heldOut = Math.ceil(sessions.length * HOLDOUT_SHARE);
  const train = sessions.slice(0, sessions.length - heldOut);
  const test = sessions.slice(sessions.length - heldOut);
  const same = (xs: CalibrationSession[]): boolean => xs.every(s => s.y === xs[0]!.y);
  if (same(train) || same(test)) return { status: 'none', why: 'degenerate' };

  const splitAt = test[0]!.startedAt;
  const trainCheckIns = checkIns.filter(c => c.recordedAt < splitAt);
  if (trainCheckIns.length < MIN_CHECK_INS) return { status: 'none', why: 'too_few_check_ins' };
  const researchIds = allIds(sessions, checkIns, Object.keys(current.research));

  const fit = fitWeights(train, trainCheckIns, { hypothesisIds: [...HYPOTHESIS_ORDER], researchIds });
  const proposed = fit.weights;
  const nCurrent = fitNuisance(train, trainCheckIns, current, researchIds);
  const nProposed = fitNuisance(train, trainCheckIns, proposed, researchIds);
  const brierCurrent = brier(test, current, nCurrent);
  const brierProposed = brier(test, proposed, nProposed);
  if (brierProposed >= brierCurrent - EPS) return { status: 'none', why: 'not_better' };

  const changes: { key: string; delta: number; from: number; to: number }[] = [];
  for (const id of researchIds) {
    const from = current.research[id] ?? RESEARCH_PRIOR_MEAN;
    const to = proposed.research[id]!;
    if (Math.abs(to - from) > 1e-9) changes.push({ key: id, delta: to - from, from, to });
  }
  for (const id of HYPOTHESIS_ORDER) {
    const from = current.hypothesis[id] ?? 0;
    const to = proposed.hypothesis[id]!;
    if (Math.abs(to - from) > 1e-9) changes.push({ key: id, delta: to - from, from, to });
  }
  const largest = changes.reduce((m, c) => (Math.abs(c.delta) > Math.abs(m) ? c.delta : m), 0);
  if (Math.abs(largest) < MIN_WEIGHT_CHANGE - 1e-9) return { status: 'none', why: 'no_change' };
  const top = changes.reduce((m, c) => (Math.abs(c.delta) > Math.abs(m.delta) ? c : m));

  const factors: ScoreFactor[] = changes.map(c => ({ key: c.key, label: c.key, value: clamp01(Math.abs(c.delta) / FACTOR_FULL_DELTA), weight: c.to, points: c.delta }));
  const hasData = (id: string): boolean =>
    sessions.some(s => (s.points[id] ?? s.hypotheses[id as HypothesisId]) != null) || checkIns.some(c => (c.points[id] ?? c.hypotheses[id as HypothesisId]) != null);
  const missingSignals = [...researchIds, ...HYPOTHESIS_ORDER].filter(id => !hasData(id));

  const recommendation: Recommendation = {
    id: `calibration-${now}`,
    createdAt: now,
    kind: 'calibrate',
    taskId: '', // no task: this recommendation changes weights, not the plan
    reason: `${top.key} would go from ${top.from} to ${top.to}. On the ${heldOut} most recent sessions, held out from the fit, the error drops from ${brierCurrent.toFixed(3)} to ${brierProposed.toFixed(3)}.`,
    factors,
    confidence: sessions.length < 40 ? 'low' : 'medium',
    inputs: { capacity: 0, capacityConfidence: 'medium', windowMin: 0, missingSignals },
    calibration: {
      previous: clone(current),
      proposed,
      brier: { current: brierCurrent, proposed: brierProposed },
      sessions: sessions.length,
      checkIns: checkIns.length,
    },
  };
  return { status: 'proposed', recommendation };
}

/**
 * Approve applies the proposal, dismiss keeps the current set. Undo restores `previous` only when this recommendation
 * was approved; otherwise the current set is returned unchanged. The caller must offer Undo only for the latest approval,
 * since `previous` is the set from before that approval. Approve and undo need `rec.calibration` and throw without it.
 */
export function decideCalibration(rec: Recommendation, decision: Decision, current: CalibrationWeights, at: Instant): { weights: CalibrationWeights; recommendation: Recommendation } {
  const change: CalibrationChange | undefined = rec.calibration;
  if ((decision === 'approved' || decision === 'undone') && !change) throw new Error('A calibration decision needs the recommendation\'s calibration.');
  const pick = decision === 'approved' ? change!.proposed : decision === 'undone' && rec.decision === 'approved' ? change!.previous : current; // invariant: change checked above
  return { weights: clone(pick), recommendation: { ...rec, decision, decidedAt: at } };
}
