import { memo, useId, useMemo } from 'react';
import Svg, { Defs, LinearGradient, Path, Stop } from 'react-native-svg';
import type { EnergyCurve } from '@parabolic/scheduler';
import { day } from '@/design/day-tokens';
import { energyGradientStops, relativeEnergy } from './energy-tint';

export { energyColor, energyGradientStops, relativeEnergy } from './energy-tint';

/**
 * The energy curve down the left edge (Paper: "Timeline / Today"): time runs down and energy widens the fill
 * out from the rail. The stroke and wash are tinted from the day's own range so peaks read brighter and dips darker;
 * asleep the fill is at its narrowest.
 */
export const EnergyGutter = memo(function EnergyGutter({ curve, yOf, height }: { curve: EnergyCurve; yOf(t: number): number; height: number }) {
  const tintId = `enTint-${useId().replace(/:/g, '')}`;
  const { d, area, stops } = useMemo(() => {
    const wake = curve.wakeAt;
    // Scale to the core waking day (inertia over → 13 h awake), so dips sit left and peaks bulge right.
    // The early morning and late evening fall below that range and hug the left edge, as in the mockup.
    const H = 3_600_000;
    const settled = curve.points.filter(p => wake == null || (p.t >= wake + 110 * 60_000 && p.t <= wake + 13 * H));
    const ref = settled.length ? settled : curve.points;
    const lo = Math.min(...ref.map(p => p.value));
    const hi = Math.max(...ref.map(p => p.value));
    const R = day.layout.rail;
    // Most energy reaches 14 pt from the left edge; least leaves a 14 pt sliver against the rail.
    const pts = curve.points.map(p => {
      const asleep = wake != null && p.t < wake;
      const rel = relativeEnergy(p.value, lo, hi, asleep);
      return { x: R - 14 - rel * (R - 28), y: yOf(p.t), rel };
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
    return { d: path, area: fill, stops: energyGradientStops(pts, height) };
  }, [curve, yOf, height]);

  return (
    <Svg width={day.layout.gutter} height={height} style={{ position: 'absolute', left: 0, top: 0 }} pointerEvents="none">
      <Defs>
        <LinearGradient id={tintId} x1="0" y1="0" x2="0" y2={height} gradientUnits="userSpaceOnUse">
          {stops.map((s, i) => <Stop key={i} offset={s.offset} stopColor={s.color} />)}
        </LinearGradient>
      </Defs>
      <Path d={area} fill={`url(#${tintId})`} fillOpacity={0.22} />
      <Path d={d} stroke={`url(#${tintId})`} strokeWidth={1.6} strokeDasharray="3 3" strokeOpacity={0.95} fill="none" strokeLinecap="round" />
    </Svg>
  );
});
