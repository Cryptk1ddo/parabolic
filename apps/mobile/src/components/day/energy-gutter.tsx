import { memo, useMemo } from 'react';
import Svg, { Path } from 'react-native-svg';
import type { EnergyCurve } from '@parabolic/scheduler';
import { day } from '@/design/day-tokens';
import { paper } from '@/design/paper-tokens';

/** Mix two #RRGGBB colours. */
function mix(a: string, b: string, t: number) {
  const pa = [1, 3, 5].map(i => parseInt(a.slice(i, i + 2), 16));
  const pb = [1, 3, 5].map(i => parseInt(b.slice(i, i + 2), 16));
  return '#' + pa.map((v, i) => Math.round(v + (pb[i]! - v) * t).toString(16).padStart(2, '0')).join('');
}

/** Relative energy 0…1 → colour: steel at the day's low, cobalt mid, ice at the peak. */
export function energyColor(rel: number) {
  const c = paper.color;
  return rel < 0.5 ? mix(c.textTertiary, c.accentCobalt, rel / 0.5) : mix(c.accentCobalt, '#9ADBFF', (rel - 0.5) / 0.5);
}

/**
 * The energy curve down the left edge (Paper: "Timeline / Today"): time runs down and energy widens the cyan
 * fill out from the rail, edged by a dashed line. Scaled to the day's own range so the rhythm is visible;
 * asleep the fill is at its narrowest.
 */
export const EnergyGutter = memo(function EnergyGutter({ curve, yOf, height }: { curve: EnergyCurve; yOf(t: number): number; height: number }) {
  const { d, area } = useMemo(() => {
    const wake = curve.wakeAt;
    // Scale to the core waking day (inertia over → 13 h awake), so dips sit left and peaks bulge right.
    // The early morning and late evening fall below that range and hug the left edge, as in the mockup.
    const H = 3_600_000;
    const settled = curve.points.filter(p => wake == null || (p.t >= wake + 110 * 60_000 && p.t <= wake + 13 * H));
    const ref = settled.length ? settled : curve.points;
    const lo = Math.min(...ref.map(p => p.value));
    const hi = Math.max(...ref.map(p => p.value));
    const span = Math.max(hi - lo, 1);
    const R = day.layout.rail;
    // Most energy reaches 14 pt from the left edge; least leaves a 14 pt sliver against the rail.
    const pts = curve.points.map(p => {
      const asleep = wake != null && p.t < wake;
      const rel = asleep ? 0 : Math.max(0, Math.min(1, (p.value - lo) / span));
      return { x: R - 14 - rel * (R - 28), y: yOf(p.t) };
    });
    // Quadratic segments through midpoints: smooth without overshoot.
    let path = `M ${pts[0]!.x.toFixed(1)} ${pts[0]!.y.toFixed(1)}`;
    for (let i = 1; i < pts.length - 1; i++) {
      const a = pts[i]!;
      const b = pts[i + 1]!;
      path += ` Q ${a.x.toFixed(1)} ${a.y.toFixed(1)} ${((a.x + b.x) / 2).toFixed(1)} ${((a.y + b.y) / 2).toFixed(1)}`;
    }
    const last = pts[pts.length - 1]!;
    path += ` L ${last.x.toFixed(1)} ${last.y.toFixed(1)}`;
    const fill = `${path} L ${R} ${last.y.toFixed(1)} L ${R} ${pts[0]!.y.toFixed(1)} Z`;
    return { d: path, area: fill };
  }, [curve, yOf]);

  return (
    <Svg width={day.layout.gutter} height={height} style={{ position: 'absolute', left: 0, top: 0 }} pointerEvents="none">
      <Path d={area} fill={day.color.energyFill} />
      <Path d={d} stroke={day.color.energyLine} strokeWidth={1.6} strokeDasharray="3 3" strokeOpacity={0.85} fill="none" strokeLinecap="round" />
    </Svg>
  );
});
