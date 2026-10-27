import { StyleSheet, Text } from 'react-native';
import Animated, { useAnimatedProps, useDerivedValue, withSpring } from 'react-native-reanimated';
import Svg, { Circle } from 'react-native-svg';
import { gaugeColor } from '@/components/home/capacity-gauge';
import { home } from '@/design/home-tokens';
import { paper } from '@/design/paper-tokens';
import { spring } from '@/design/motion';
import { enter } from '@/design/transitions';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);
const SIZE = 96;
const STROKE = 9;
const R = (SIZE - STROKE) / 2;
const C = 2 * Math.PI * R;

/** The Home readiness ring, grown up: it scales in from the Home gauge and its arc sweeps to today's value with spring.gauge. */
export function ReadinessRing({ value }: { value: number }) {
  const v = Math.max(0, Math.min(100, value));
  const sweep = useDerivedValue(() => withSpring(v / 100, spring.gauge), [v]);
  const props = useAnimatedProps(() => ({ strokeDashoffset: C * (1 - sweep.value) }));
  return (
    <Animated.View entering={enter.morph()} style={styles.wrap} accessible accessibilityLabel={`Readiness ${Math.round(v)} of 100`}>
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
