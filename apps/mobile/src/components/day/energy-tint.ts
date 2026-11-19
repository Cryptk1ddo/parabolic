import { paper } from '../../design/paper-tokens';

/** Mix two #RRGGBB colours. */
function mix(a: string, b: string, t: number) {
  const pa = [1, 3, 5].map(i => parseInt(a.slice(i, i + 2), 16));
  const pb = [1, 3, 5].map(i => parseInt(b.slice(i, i + 2), 16));
  return '#' + pa.map((v, i) => Math.round(v + (pb[i]! - v) * t).toString(16).padStart(2, '0')).join('');
}

/** Relative energy 0…1 → colour: steel at the day's low, cobalt mid, ice at the peak. */
export function energyColor(rel: number) {
  const c = paper.color;
  const t = Math.max(0, Math.min(1, rel));
  return t < 0.5 ? mix(c.textTertiary, c.accentCobalt, t / 0.5) : mix(c.accentCobalt, '#9ADBFF', (t - 0.5) / 0.5);
}

/** Scale a sample to 0…1 against the waking day's range. Asleep sits at the low (dark) end. */
export function relativeEnergy(value: number, lo: number, hi: number, asleep: boolean): number {
  if (asleep) return 0;
  const span = Math.max(hi - lo, 1);
  return Math.max(0, Math.min(1, (value - lo) / span));
}

export interface EnergyStop { offset: number; color: string }

/** Vertical gradient stops for the curve, 0 at the top of the gutter. Peaks are brighter, dips darker. */
export function energyGradientStops(pts: { rel: number; y: number }[], height: number): EnergyStop[] {
  const raw = pts.map(p => ({
    offset: height > 0 ? Math.max(0, Math.min(1, p.y / height)) : 0,
    color: energyColor(p.rel),
  }));
  const stops: EnergyStop[] = [];
  for (const s of raw) {
    const prev = stops[stops.length - 1];
    if (prev && Math.abs(prev.offset - s.offset) < 1e-4) stops[stops.length - 1] = s;
    else stops.push(s);
  }
  if (!stops.length) return [{ offset: 0, color: energyColor(0) }, { offset: 1, color: energyColor(0) }];
  if (stops[0]!.offset > 0) stops.unshift({ offset: 0, color: stops[0]!.color });
  if (stops[stops.length - 1]!.offset < 1) stops.push({ offset: 1, color: stops[stops.length - 1]!.color });
  return stops;
}

/** Capacity 0…100 at instant t, linearly interpolated on the day's samples. */
export function energyAt(points: { t: number; value: number }[], t: number): number {
  if (!points.length) return 0;
  if (t <= points[0]!.t) return points[0]!.value;
  const last = points[points.length - 1]!;
  if (t >= last.t) return last.value;
  for (let i = 1; i < points.length; i++) {
    const b = points[i]!;
    if (t <= b.t) {
      const a = points[i - 1]!;
      const u = (t - a.t) / Math.max(1, b.t - a.t);
      return a.value + (b.value - a.value) * u;
    }
  }
  return last.value;
}
