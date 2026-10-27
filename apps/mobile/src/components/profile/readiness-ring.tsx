import { StyleSheet, Text } from 'react-native';
import Animated, { Extrapolation, interpolate, useAnimatedProps, type SharedValue } from 'react-native-reanimated';
import Svg, { Circle } from 'react-native-svg';
import { gaugeColor } from '@/components/home/capacity-gauge';
import { home } from '@/design/home-tokens';
import { paper } from '@/design/paper-tokens';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);
const SIZE = 96;
const STROKE = 9;
const R = (SIZE - STROKE) / 2;
const C = 2 * Math.PI * R;

/**
 * Today's readiness. The arc is drawn by the pager: it is empty while Home is showing and sweeps to
 * the value as the Insights page arrives (pager position `pos`, 0 = Insights, 1 = Home), so it follows the finger.
 */
export function ReadinessRing({ value, pos }: { value: number; pos: SharedValue<number> }) {
  const v = Math.max(0, Math.min(100, value));
  const props = useAnimatedProps(() => ({ strokeDashoffset: C * (1 - (v / 100) * interpolate(pos.value, [0, 1], [1, 0], Extrapolation.CLAMP)) }));
  return (
    <Animated.View style={styles.wrap} accessible accessibilityLabel={`Readiness ${Math.round(v)} of 100`}>
      <Svg width={SIZE} height={SIZE} style={StyleSheet.absoluteFill}>
        <Circle cx={SIZE / 2} cy={SIZE / 2} r={R} stroke={home.color.gaugeOff} strokeWidth={STROKE} fill="none" />
        <AnimatedCircle cx={SIZE / 2} cy={SIZE / 2} r={R} stroke={gaugeColor(v)} strokeWidth={STROKE} fill="none" strokeLinecap="round"
          strokeDasharray={C} animatedProps={props} rotation={-90} origin={`${SIZE / 2}, ${SIZE / 2}`} />
      </Svg>
      <Text style={styles.num}>{Math.round(v)}</Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { width: SIZE, height: SIZE, alignItems: 'center', justifyContent: 'center', marginBottom: 8 },
  num: { color: paper.color.textPrimary, fontSize: 30, lineHeight: 36, fontWeight: '800', letterSpacing: -0.9, fontVariant: ['tabular-nums'] },
});
