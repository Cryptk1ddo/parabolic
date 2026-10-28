import Svg, { Path } from 'react-native-svg';

/** A tiny trend line for a list row. Gaps are skipped, not drawn as zero. Decorative: the row says the numbers. */
export function Sparkline({ values, color, width = 56, height = 22 }: { values: (number | undefined)[]; color: string; width?: number; height?: number }) {
  const pts = values.map((v, i) => (v == null ? null : [i, v] as const)).filter((p): p is readonly [number, number] => p != null);
  if (pts.length < 2) return <Svg width={width} height={height} />;
  const lo = Math.min(...pts.map(p => p[1]));
  const hi = Math.max(...pts.map(p => p[1]));
  const span = hi - lo || 1;
  const pad = 3;
  const d = pts.map(([i, v], k) => `${k ? 'L' : 'M'}${(pad + (i / (values.length - 1)) * (width - pad * 2)).toFixed(1)} ${(height - pad - ((v - lo) / span) * (height - pad * 2)).toFixed(1)}`).join(' ');
  return (
    <Svg width={width} height={height} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Path d={d} fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}
