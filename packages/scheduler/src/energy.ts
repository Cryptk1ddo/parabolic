/**
 * The day's energy curve: the capacity model sampled across a local day, without
 * the meeting-load penalty (so it shows the person, not their calendar), plus
 * labelled turning points for the timeline.
 *
 * Same model as the readiness score, so the curve and the number never disagree.
 */
import { MINUTE, addDays, startOfDay, type Instant } from '@parabolic/shared';
import { INERTIA_END_MIN, type CapacityModel } from './capacity';

export interface EnergyPoint {
  t: Instant;
  /** 0-100, capacity without meeting load. */
  value: number;
}

export type EnergyMarkerKind = 'inertia_end' | 'rise' | 'dip' | 'wind_down';

export interface EnergyMarker {
  kind: EnergyMarkerKind;
  t: Instant;
  value: number;
  label: string;
}

export interface EnergyCurve {
  points: EnergyPoint[];
  markers: EnergyMarker[];
  wakeAt: Instant | null;
  peak: EnergyPoint | null;
  low: EnergyPoint | null;
}

/**
 * A swing smaller than this (in capacity points) is noise, not a rise or dip.
 * Time of day moves capacity by at most ±10% in the current prior, so real
 * afternoon rises are ~3 points; raise this if the prior's amplitude grows.
 */
export const MIN_SWING = 2.5;
/** After this many hours awake, a falling segment is the evening wind-down rather than a dip. */
export const WIND_DOWN_AFTER_H = 12.5;

const LABEL: Record<EnergyMarkerKind, string> = {
  inertia_end: 'end of sleep inertia',
  rise: 'energy rise',
  dip: 'energy dip',
  wind_down: 'wind-down',
};

const round5 = (t: Instant) => Math.round(t / (5 * MINUTE)) * 5 * MINUTE;

export function energyCurve(model: CapacityModel, day: Instant, timeZone: string, stepMin = 10): EnergyCurve {
  const start = startOfDay(day, timeZone);
  const end = addDays(day, 1, timeZone); // 23, 24 or 25 hours: DST-safe
  const points: EnergyPoint[] = [];
  let wakeAt: Instant | null = null;
  for (let t = start; t < end; t += stepMin * MINUTE) {
    const e = model.at(t);
    if (e.wakeAt != null) wakeAt = e.wakeAt;
    points.push({ t, value: Math.min(100, e.exact + e.loadPenalty) });
  }

  const markers: EnergyMarker[] = [];
  const awakeFrom = wakeAt ?? start;
  if (wakeAt != null) {
    const t = round5(wakeAt + INERTIA_END_MIN * MINUTE);
    if (t < end) markers.push({ kind: 'inertia_end', t, value: valueAt(points, t), label: LABEL.inertia_end });
  }
  const settled = wakeAt != null ? wakeAt + INERTIA_END_MIN * MINUTE : start;

  // Split the awake part of the day into monotone segments, ignoring wiggles below MIN_SWING.
  const awake = points.filter(p => p.t >= awakeFrom);
  for (const seg of segments(awake)) {
    const swing = Math.abs(seg[seg.length - 1]!.value - seg[0]!.value);
    if (swing < MIN_SWING || seg[0]!.t < settled) continue;
    const rising = seg[seg.length - 1]!.value > seg[0]!.value;
    // Label the moment the change is steepest: that is when it is felt.
    let best = 1;
    for (let i = 1; i < seg.length; i++) {
      if (Math.abs(seg[i]!.value - seg[i - 1]!.value) > Math.abs(seg[best]!.value - seg[best - 1]!.value)) best = i;
    }
    const at = seg[best]!;
    const hoursAwake = wakeAt != null ? (at.t - wakeAt) / (60 * MINUTE) : 0;
    const kind: EnergyMarkerKind = rising ? 'rise' : hoursAwake >= WIND_DOWN_AFTER_H ? 'wind_down' : 'dip';
    markers.push({ kind, t: round5(at.t), value: at.value, label: LABEL[kind] });
  }

  const awakePts = awake.length ? awake : points;
  const peak = awakePts.reduce<EnergyPoint | null>((a, p) => (!a || p.value > a.value ? p : a), null);
  const low = awakePts.reduce<EnergyPoint | null>((a, p) => (!a || p.value < a.value ? p : a), null);
  return { points, markers: markers.sort((a, b) => a.t - b.t), wakeAt, peak, low };
}

function valueAt(points: EnergyPoint[], t: Instant): number {
  return points.reduce((a, p) => (Math.abs(p.t - t) < Math.abs(a.t - t) ? p : a), points[0]!).value;
}

/** Monotone runs with hysteresis: direction only flips after a reversal of at least MIN_SWING / 2. */
function segments(points: EnergyPoint[]): EnergyPoint[][] {
  if (points.length < 2) return [];
  const out: EnergyPoint[][] = [];
  let seg: EnergyPoint[] = [points[0]!];
  let dir = 0;
  let extreme = points[0]!;
  for (let i = 1; i < points.length; i++) {
    const p = points[i]!;
    const d = p.value - extreme.value;
    if (dir === 0) {
      if (Math.abs(d) >= MIN_SWING / 2) dir = Math.sign(d);
      seg.push(p);
      if (dir !== 0) extreme = p;
      continue;
    }
    if (Math.sign(d) === dir || d === 0) {
      seg.push(p);
      if ((dir > 0 && p.value >= extreme.value) || (dir < 0 && p.value <= extreme.value)) extreme = p;
    } else if (Math.abs(d) >= MIN_SWING / 2) {
      // Reversal: close the segment at the extreme and start a new one from it.
      const cut = seg.indexOf(extreme);
      out.push(seg.slice(0, cut + 1));
      seg = [...seg.slice(cut), p];
      dir = -dir;
      extreme = p;
    } else {
      seg.push(p);
    }
  }
  out.push(seg);
  return out.filter(s => s.length >= 2);
}
