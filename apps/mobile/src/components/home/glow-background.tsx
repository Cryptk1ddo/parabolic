import { useMemo, useState } from 'react';
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg';
import { paper } from '@/design/paper-tokens';
import { useRanking } from '@/state/engine';
import { dimSky, isLowCapacityDay, skyAt } from '@/state/sky';
import { useStore } from '@/state/store';
import { useWeather } from '@/state/weather';

/**
 * Two stacked radial glows, coloured by the day's sky: a bright bloom at the top edge (brightest right of
 * centre) and a deeper band beneath it, fading to near-black by ~55% of the height. A low-capacity day dims them.
 * Coordinates are in points so the glow keeps its shape on every screen size.
 */
export function GlowBackground() {
  const [size, setSize] = useState({ w: 402, h: 874 });
  const onLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    if (width && height) setSize({ w: width, h: height });
  };
  const { w, h } = size;
  const now = useStore(s => s.now);
  const tz = useStore(s => s.settings.timeZone);
  const place = useWeather(s => s.place);
  const { capacity } = useRanking();
  const low = isLowCapacityDay(capacity);
  const [bloom, bloomMid, band, bandLow] = useMemo(() => {
    const sky = skyAt(now, tz, place);
    return low ? dimSky(sky) : sky;
  }, [now, tz, place, low]);
  return (
    <View style={StyleSheet.absoluteFill} onLayout={onLayout} pointerEvents="none">
      <Svg width={w} height={h}>
        <Defs>
          <RadialGradient id="band" cx={w * 0.6} cy={h * 0.2} rx={w * 0.95} ry={h * 0.32} gradientUnits="userSpaceOnUse">
            <Stop offset="0" stopColor={band} stopOpacity={1} />
            <Stop offset="0.5" stopColor={bandLow} stopOpacity={0.85} />
            <Stop offset="1" stopColor={paper.color.bg} stopOpacity={0} />
          </RadialGradient>
          <RadialGradient id="bloom" cx={w * 0.76} cy={-h * 0.01} rx={w * 0.85} ry={h * 0.2} gradientUnits="userSpaceOnUse">
            <Stop offset="0" stopColor={bloom} stopOpacity={1} />
            <Stop offset="0.45" stopColor={bloomMid} stopOpacity={0.9} />
            <Stop offset="1" stopColor={bloomMid} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect x={0} y={0} width={w} height={h} fill={paper.color.bg} />
        <Rect x={0} y={0} width={w} height={h} fill="url(#band)" />
        <Rect x={0} y={0} width={w} height={h} fill="url(#bloom)" />
      </Svg>
    </View>
  );
}
