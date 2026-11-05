import { StyleSheet, Text, View } from 'react-native';
import Animated, { Easing, ReduceMotion, interpolate, useAnimatedProps, useAnimatedReaction, useAnimatedStyle, useSharedValue, withDelay, withTiming, type SharedValue } from 'react-native-reanimated';
import Svg, { Circle } from 'react-native-svg';
import { scheduleOnRN } from 'react-native-worklets';
import { gaugeColor } from '@/components/home/capacity-gauge';
import { haptic } from '@/design/motion';
import { paper } from '@/design/paper-tokens';
import { type RingData } from '@/state/insights';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);
const SIZE = 104;
const STROKE = 9;
const R = (SIZE - STROKE) / 2;
const C = 2 * Math.PI * R;
/** Each ring takes this long to draw; the next starts when it ends. */
export const RING_DRAW_MS = 600;

/**
 * The three rings (Readiness, Focus, Rest). They draw in one after another when the Insights page arrives
 * (pager position `pos`, 0 = Insights) and empty again once Home is back, so every visit shows the draw once.
 * A ring with no reading is a dashed empty circle: unknown is never drawn as low.
 */
export function InsightRings({ rings, readiness, pos }: { rings: RingData[]; readiness: number; pos: SharedValue<number> }) {
  return (
    <View style={styles.row}>
      {rings.map((r, i) => (
        <Ring key={r.key} data={r} index={i} last={i === rings.length - 1} pos={pos}
          color={r.key === 'readiness' ? gaugeColor(readiness) : r.key === 'focus' ? paper.color.accentCobalt : paper.color.textSecondary} />
      ))}
    </View>
  );
}

function Ring({ data, index, last, pos, color }: { data: RingData; index: number; last: boolean; pos: SharedValue<number>; color: string }) {
  const draw = useSharedValue(0);
  const fraction = data.fraction;
  useAnimatedReaction(() => pos.get(), (cur, prev) => {
    if (cur < 0.2 && (prev == null || prev >= 0.2)) {
      draw.set(withDelay(index * RING_DRAW_MS, withTiming(1, { duration: RING_DRAW_MS, easing: Easing.out(Easing.cubic), reduceMotion: ReduceMotion.System }, done => {
        if (done && last) scheduleOnRN(haptic.tap);
      })));
    } else if (cur > 0.85 && (prev == null || prev <= 0.85)) {
      draw.set(0);
    }
  });
  const arc = useAnimatedProps(() => ({ strokeDashoffset: C * (1 - (fraction ?? 0) * draw.get()) }), [fraction]);
  const fade = useAnimatedStyle(() => ({ opacity: interpolate(draw.get(), [0, 0.35], [0, 1], 'clamp') }));
  const unknown = fraction == null;
  return (
    <View style={styles.col} accessible accessibilityLabel={`${data.label} ${unknown ? 'unknown' : data.value}. ${data.caption}`}>
      <View style={styles.ring}>
        <Svg width={SIZE} height={SIZE} style={StyleSheet.absoluteFill}>
          {unknown ? (
            <AnimatedCircle cx={SIZE / 2} cy={SIZE / 2} r={R} stroke={paper.color.eventOutline} strokeWidth={STROKE} fill="none" strokeLinecap="round" strokeDasharray="2 9" />
          ) : (
            <>
              <Circle cx={SIZE / 2} cy={SIZE / 2} r={R} stroke={paper.color.surfaceChip} strokeWidth={STROKE} fill="none" />
              <AnimatedCircle cx={SIZE / 2} cy={SIZE / 2} r={R} stroke={color} strokeWidth={STROKE} fill="none" strokeLinecap="round"
                strokeDasharray={C} animatedProps={arc} rotation={-90} origin={`${SIZE / 2}, ${SIZE / 2}`} />
            </>
          )}
        </Svg>
        <Animated.Text numberOfLines={1} adjustsFontSizeToFit
          style={[styles.value, data.key === 'readiness' && styles.valueBig, unknown && { color: paper.color.textTertiary }, fade]}>{data.value}</Animated.Text>
      </View>
      <Text style={styles.label}>{data.label}</Text>
      <Text style={styles.caption} numberOfLines={2}>{data.caption}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginVertical: 8 },
  col: { width: '32%', alignItems: 'center', gap: 2 },
  ring: { width: SIZE, height: SIZE, alignItems: 'center', justifyContent: 'center', marginBottom: 8 },
  value: { color: paper.color.textPrimary, width: SIZE - 24, textAlign: 'center', fontSize: 22, lineHeight: 30, fontWeight: '800', letterSpacing: -0.8, fontVariant: ['tabular-nums'] },
  valueBig: { fontSize: 30, lineHeight: 40, letterSpacing: -1 },
  label: { color: paper.color.textPrimary, fontSize: 15, lineHeight: 20, fontWeight: '700' },
  caption: { color: paper.color.textSecondary, fontSize: 13, lineHeight: 16, textAlign: 'center' },
});
