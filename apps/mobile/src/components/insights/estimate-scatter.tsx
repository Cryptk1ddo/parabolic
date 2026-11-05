import { useCallback, useMemo, useState } from 'react';
import { StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import Svg, { Circle, Line, Path, Text as SvgText } from 'react-native-svg';
import { useChartHold } from '@/components/insights/parts/use-chart-hold';
import { paper } from '@/design/paper-tokens';
import { estimateDayDate, type CheckedDay, type Line as Fit } from '@/state/estimate-check';

export const SCATTER_H = 208;
const DOT_R = 4.5;
const LEFT = 34, RIGHT = 8, TOP = 8, BOTTOM = 50;
export const MATCHED_COLOR = paper.color.accentCobalt;
export const MISSED_COLOR = paper.color.accentYellow;
/** The expected range: cobalt at 14%. */
export const RANGE_COLOR = `${paper.color.accentCobalt}24`;

/** The estimate axis comes from the data, with a little room at each end, and stays inside 0 to 100. */
export function estimateScale(estimates: number[]): { min: number; max: number } {
  if (!estimates.length) return { min: 0, max: 100 };
  const lo = Math.min(...estimates), hi = Math.max(...estimates);
  const pad = Math.max((hi - lo) * 0.06, 2);
  return { min: Math.max(0, Math.floor(lo - pad)), max: Math.min(100, Math.ceil(hi + pad)) };
}

export interface EstimateScatterProps {
  days: CheckedDay[];
  /** Null while collecting: plain dots, no line, no range. */
  line: Fit | null;
  band: number | null;
  misses: CheckedDay[];
  tz: string;
  onHold?(i: number | null): void;
  /** Said in the middle of the plot when there is no line yet. */
  placeholder?: string;
}

/** Each day as a dot: estimate across, share of the plan done up. The expected range and the line sit behind the dots. */
export function EstimateScatter({ days, line, band, misses, tz, onHold, placeholder }: EstimateScatterProps) {
  const [w, setW] = useState(0);
  const onLayout = (e: LayoutChangeEvent) => setW(Math.round(e.nativeEvent.layout.width));
  const scale = useMemo(() => estimateScale(days.map(d => d.estimate)), [days]);
  const plotW = Math.max(w - LEFT - RIGHT, 1);
  const plotH = SCATTER_H - TOP - BOTTOM;
  const sx = useCallback((v: number) => LEFT + ((v - scale.min) / Math.max(scale.max - scale.min, 1)) * plotW, [scale, plotW]);
  const sy = (s: number) => TOP + (1 - Math.min(1, Math.max(0, s))) * plotH;
  const x = useCallback((i: number) => sx(days[i]?.estimate ?? 0), [sx, days]);
  const { gesture } = useChartHold({ count: days.length, x, onChange: i => onHold?.(i) });
  const label = (d: CheckedDay) => misses.some(m => m.day === d.day);

  const edge = (v: number, off: number) => (line ? line.a + line.b * v + off : 0);
  const range = line && band != null
    ? `M${sx(scale.min)} ${sy(edge(scale.min, band))} L${sx(scale.max)} ${sy(edge(scale.max, band))} L${sx(scale.max)} ${sy(edge(scale.max, -band))} L${sx(scale.min)} ${sy(edge(scale.min, -band))} Z`
    : null;

  return (
    <View onLayout={onLayout} style={{ height: SCATTER_H }}>
      <GestureDetector gesture={gesture}>
        <View>
          {w > 0 && (
            <Svg width={w} height={SCATTER_H}>
              <Line x1={LEFT} x2={w - RIGHT} y1={sy(1)} y2={sy(1)} stroke={paper.color.hairline} />
              <Line x1={LEFT} x2={w - RIGHT} y1={sy(0)} y2={sy(0)} stroke={paper.color.hairline} />
              <SvgText x={0} y={sy(1) + 5} fontSize={13} fill={paper.color.textTertiary}>All</SvgText>
              <SvgText x={0} y={sy(0) + 1} fontSize={13} fill={paper.color.textTertiary}>Few</SvgText>
              {range ? <Path d={range} fill={RANGE_COLOR} /> : null}
              {line ? (
                <Line x1={sx(scale.min)} y1={sy(edge(scale.min, 0))} x2={sx(scale.max)} y2={sy(edge(scale.max, 0))} stroke={paper.color.textPrimary} strokeWidth={2} strokeLinecap="round" />
              ) : null}
              {days.map(d => (
                <Circle key={d.day} cx={sx(d.estimate)} cy={sy(d.share)} r={DOT_R} fill={d.matched === false ? MISSED_COLOR : MATCHED_COLOR} />
              ))}
              {days.filter(label).map(d => (
                <SvgText key={`l${d.day}`} x={Math.min(Math.max(sx(d.estimate), LEFT + 22), w - RIGHT - 22)} y={Math.max(sy(d.share) - 10, 12)} textAnchor="middle" fontSize={13} fontWeight="700" fill={paper.color.textPrimary}>
                  {estimateDayDate(d.day, tz).slice(4)}
                </SvgText>
              ))}
              <SvgText x={LEFT} y={SCATTER_H - 26} fontSize={13} fill={paper.color.textTertiary}>{`Low ${scale.min}`}</SvgText>
              <SvgText x={w - RIGHT} y={SCATTER_H - 26} textAnchor="end" fontSize={13} fill={paper.color.textTertiary}>{`Strong ${scale.max}`}</SvgText>
              <SvgText x={LEFT + plotW / 2} y={SCATTER_H - 6} textAnchor="middle" fontSize={13} fill={paper.color.textSecondary}>Morning estimate</SvgText>
            </Svg>
          )}
          {placeholder && w > 0 ? <View pointerEvents="none" style={[styles.center, { top: TOP, height: plotH, left: LEFT, width: plotW }]}><Text style={styles.placeholder}>{placeholder}</Text></View> : null}
        </View>
      </GestureDetector>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { position: 'absolute', alignItems: 'center', justifyContent: 'center' },
  placeholder: { color: paper.color.textSecondary, fontSize: 15, lineHeight: 22, textAlign: 'center' },
});
