import { Pressable, Text } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { home } from '@/design/home-tokens';

/**
 * Four-segment gauge, one segment per 25 points, centred on left, top, right, bottom.
 * Fills clockwise from the left segment; a partial segment fills proportionally.
 */
const SEGMENTS = 4;
const GAP_DEG = 26; // visible gap between segments, including round caps

function arc(cx: number, cy: number, r: number, a0: number, a1: number) {
  const rad = (a: number) => (a * Math.PI) / 180;
  const x0 = cx + r * Math.cos(rad(a0));
  const y0 = cy + r * Math.sin(rad(a0));
  const x1 = cx + r * Math.cos(rad(a1));
  const y1 = cy + r * Math.sin(rad(a1));
  const large = a1 - a0 > 180 ? 1 : 0;
  return `M ${x0.toFixed(2)} ${y0.toFixed(2)} A ${r} ${r} 0 ${large} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
}

export function gaugeColor(v: number) {
  return v >= 65 ? home.color.gaugeOn : v >= 50 ? home.color.gaugeMid : home.color.gaugeLow;
}

export function CapacityGauge({ value, onPress, size = home.layout.gauge }: { value: number; onPress?: () => void; size?: number }) {
  const stroke = size * 0.12;
  const r = size / 2 - stroke / 2 - 0.5;
  const c = size / 2;
  const on = gaugeColor(value);
  const span = 360 / SEGMENTS - GAP_DEG;
  const paths = Array.from({ length: SEGMENTS }).map((_, i) => {
    // Segment i starts at the lower-left diagonal (135°) and moves clockwise.
    const start = 135 + i * 90 + GAP_DEG / 2;
    const fill = Math.max(0, Math.min(1, value / 25 - i));
    return { start, end: start + span, mid: start + span * fill, fill };
  });
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`Estimated capacity ${value} of 100. Open your state.`} onPress={onPress} hitSlop={6}
      style={({ pressed }) => [{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }, pressed && { opacity: 0.8 }]}>
      <Svg width={size} height={size} style={{ position: 'absolute' }}>
        {paths.map((p, i) => (
          <Path key={`off${i}`} d={arc(c, c, r, p.start, p.end)} stroke={home.color.gaugeOff} strokeWidth={stroke} strokeLinecap="round" fill="none" />
        ))}
        {paths.filter(p => p.fill > 0).map((p, i) => (
          <Path key={`on${i}`} d={arc(c, c, r, p.start, p.mid)} stroke={on} strokeWidth={stroke} strokeLinecap="round" fill="none" />
        ))}
        <Circle cx={c} cy={c} r={size * 0.345} fill={home.color.gaugeCore} />
      </Svg>
      <Text style={[home.type.gauge, { color: home.color.gaugeText, fontVariant: ['tabular-nums'] }]}>{Math.round(value)}</Text>
    </Pressable>
  );
}
