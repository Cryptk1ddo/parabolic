import { memo, useMemo } from 'react';
import Svg, { Defs, LinearGradient, Path, Stop } from 'react-native-svg';
import type { EnergyCurve } from '@parabolic/scheduler';
import { day } from '@/design/day-tokens';
import { paper } from '@/design/paper-tokens';

/** Mix two #RRGGBB colours. */
function mix(a: string, b: string, t: number) {
  const pa = [1, 3, 5].map(i => parseInt(a.slice(i, i + 2), 16));
  const pb = [1, 3, 5].map(i => parseInt(b.slice(i, i + 2), 16));
  return '#' + pa.map((v, i) => Math.round(v + (pb[i]! - v) * t).toString(16).padStart(2, '0')).join('');
}

/** Relative energy 0…1 → colour: amber at the day's low, yellow mid, green at the peak. */
export function energyColor(rel: number) {
  const c = paper.color;
  return rel < 0.5 ? mix(c.accentYellow, c.accentCyan, rel / 0.5) : mix(c.accentCyan, c.path, (rel - 0.5) / 0.5);
}

/**
 * The energy curve drawn down the left edge: time runs down, energy pushes the line
 * to the right. Scaled to the day's own range so the rhythm is visible; colour shows
 * where each moment sits within that range, and sleep is drawn in its own tint.
 */
export const EnergyGutter = memo(function EnergyGutter({ curve, yOf, height }: { curve: EnergyCurve; yOf(t: number): number; height: number }) {
  const { d, stops } = useMemo(() => {
    const wake = curve.wakeAt;
    // Scale to the core waking day (inertia over → 13 h awake), so dips sit left and peaks bulge right.
    // The early morning and late evening fall below that range and hug the left edge, as in the mockup.
    const H = 3_600_000;
    const settled = curve.points.filter(p => wake == null || (p.t >= wake + 110 * 60_000 && p.t <= wake + 13 * H));
    const ref = settled.length ? settled : curve.points;
    const lo = Math.min(...ref.map(p => p.value));
    const hi = Math.max(...ref.map(p => p.value));
    const span = Math.max(hi - lo, 1);
    const W = day.layout.gutter;
    const pts = curve.points.map(p => {
      const asleep = wake != null && p.t < wake;
      const rel = asleep ? 0 : Math.max(0, Math.min(1, (p.value - lo) / span));
      return { x: 2.5 + rel * (W - 5), y: yOf(p.t), rel, asleep };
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
    const st = pts.filter((_, i) => i % 2 === 0).map(p => ({
      offset: Math.max(0, Math.min(1, p.y / height)),
      color: p.asleep ? paper.color.accentViolet : energyColor(p.rel),
      opacity: p.asleep ? 0.55 : 1,
    }));
    return { d: path, stops: st };
  }, [curve, yOf, height]);

  return (
    <Svg width={day.layout.gutter} height={height} style={{ position: 'absolute', left: 0, top: 0 }} pointerEvents="none">
      <Defs>
        <LinearGradient id="energy" x1="0" y1="0" x2="0" y2={height} gradientUnits="userSpaceOnUse">
          {stops.map((s, i) => <Stop key={i} offset={s.offset} stopColor={s.color} stopOpacity={s.opacity} />)}
        </LinearGradient>
      </Defs>
      <Path d={d} stroke="url(#energy)" strokeWidth={7} strokeOpacity={0.18} fill="none" strokeLinecap="round" />
      <Path d={d} stroke="url(#energy)" strokeWidth={2.6} fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
});
