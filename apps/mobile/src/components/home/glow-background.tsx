import { useState } from 'react';
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg';
import { paper } from '@/design/paper-tokens';
import { home } from '@/design/home-tokens';

/**
 * Two stacked radial glows: a teal bloom at the top edge (brightest right of centre)
 * and a deeper blue band beneath it, fading to near-black by ~55% of the height.
 * Coordinates are in points so the glow keeps its shape on every screen size.
 */
export type Tone = keyof typeof home.aurora;

export function GlowBackground({ tone = 'morning' }: { tone?: Tone }) {
  const [size, setSize] = useState({ w: 402, h: 874 });
  const onLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    if (width && height) setSize({ w: width, h: height });
  };
  const { w, h } = size;
    const [teal, tealMid, blue, blueLow] = home.aurora[tone];
  return (
    <View style={StyleSheet.absoluteFill} onLayout={onLayout} pointerEvents="none">
      <Svg width={w} height={h}>
        <Defs>
          <RadialGradient id="blue" cx={w * 0.6} cy={h * 0.2} rx={w * 0.95} ry={h * 0.32} gradientUnits="userSpaceOnUse">
            <Stop offset="0" stopColor={blue} stopOpacity={1} />
            <Stop offset="0.5" stopColor={blueLow} stopOpacity={0.85} />
            <Stop offset="1" stopColor={paper.color.bg} stopOpacity={0} />
          </RadialGradient>
          <RadialGradient id="teal" cx={w * 0.76} cy={-h * 0.01} rx={w * 0.85} ry={h * 0.2} gradientUnits="userSpaceOnUse">
            <Stop offset="0" stopColor={teal} stopOpacity={1} />
            <Stop offset="0.45" stopColor={tealMid} stopOpacity={0.9} />
            <Stop offset="1" stopColor={tealMid} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect x={0} y={0} width={w} height={h} fill={paper.color.bg} />
        <Rect x={0} y={0} width={w} height={h} fill="url(#blue)" />
        <Rect x={0} y={0} width={w} height={h} fill="url(#teal)" />
      </Svg>
    </View>
  );
}
