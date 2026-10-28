import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { day } from '@/design/day-tokens';
import { paper } from '@/design/paper-tokens';

type G = { size?: number; color?: string };
const C = day.color.icon;

/** High-demand block: deep work, meetings. */
export function BoltGlyph({ size = 18, color = C }: G) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M13.2 2.8L5.6 13.4h5.6l-1.4 7.8 7.6-10.6h-5.6l1.4-7.8z" stroke={color} strokeWidth={1.7} strokeLinejoin="round" fill="none" />
    </Svg>
  );
}

/** Light/admin block: a dashed ring, "doesn't need much of you". */
export function DashedRingGlyph({ size = 16, color = C }: G) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Circle cx={12} cy={12} r={8.5} stroke={color} strokeWidth={1.8} strokeDasharray="2.6 2.6" fill="none" />
    </Svg>
  );
}

/** Movement block. */
export function WalkGlyph({ size = 18, color = C }: G) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Circle cx={13.5} cy={4.2} r={1.8} fill={color} />
      <Path d="M11 21l1.7-5.6 2.6 2.4V21M9 11.5l1.6-3.4 3.1.6 1.8 3 2.4.9M12.7 15.4l1-4.6M10.6 8.1L7.8 9.6 7 12.6"
        stroke={color} strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" fill="none" />
    </Svg>
  );
}

export function StackGlyph({ size = 12, color = day.color.bufferText }: G) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M12 4l8 4-8 4-8-4zM4 12.5l8 4 8-4M4 16.5l8 4 8-4" stroke={color} strokeWidth={2} strokeLinejoin="round" fill="none" />
    </Svg>
  );
}

export function CheckSmallGlyph({ size = 14, color = day.color.energyHigh }: G) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M5 12.5l4.2 4.2L19 7" stroke={color} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" fill="none" />
    </Svg>
  );
}

export function MenuGlyph({ size = 18, color = paper.color.textPrimary }: G) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Rect x={4} y={7.2} width={16} height={2.6} rx={1.3} fill={color} />
      <Rect x={4} y={14.2} width={16} height={2.6} rx={1.3} fill={color} />
    </Svg>
  );
}

/**
 * Marker glyphs. Time runs down the screen and energy pushes the curve right,
 * so a rise points down-right and a dip down-left, as in the mockup.
 */
export function MarkerGlyph({ kind, size = 11, color }: { kind: 'inertia_end' | 'rise' | 'dip' | 'wind_down'; size?: number; color: string }) {
  if (kind === 'inertia_end') {
    return (
      <Svg width={size} height={size} viewBox="0 0 12 12">
        <Rect x={1} y={7} width={2} height={4} rx={0.6} fill={color} />
        <Rect x={5} y={4} width={2} height={7} rx={0.6} fill={color} />
        <Rect x={9} y={1} width={2} height={10} rx={0.6} fill={color} />
      </Svg>
    );
  }
  const d = kind === 'rise' ? 'M2.5 2.5l7 7M9.5 4.5v5h-5' : 'M9.5 2.5l-7 7M2.5 4.5v5h5';
  return (
    <Svg width={size} height={size} viewBox="0 0 12 12">
      <Path d={d} stroke={color} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" fill="none" />
    </Svg>
  );
}
