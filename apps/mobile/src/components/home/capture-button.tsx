import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, type DerivedValue, type SharedValue } from 'react-native-reanimated';
import Svg, { Circle, Defs, LinearGradient, RadialGradient, Stop } from 'react-native-svg';
import { home } from '@/design/home-tokens';
import { PlusGlyph } from './glyphs';

const GLOW = 16; // measured: the bloom fades out ~15 pt beyond the ring

/**
 * Dark button with a warm→cool gradient hairline. In the collapsed (week) state
 * the same colours bloom outward, as in the second mockup.
 */
export function CaptureButton({ onPress, glow, rotate, label = 'Capture a task' }: {
  onPress: () => void;
  glow: SharedValue<number> | DerivedValue<number>;
  /** 0 → "+", 1 → "×" (rotated 45°). */
  rotate?: SharedValue<number>;
  label?: string;
}) {
  const d = home.layout.fab;
  const total = d + GLOW * 2;
  const c = total / 2;
  const R = d / 2 + GLOW;
  const inner = (d / 2 - 1) / R;
  // Glow follows the calendar: none in month view, full bloom in week view.
  const glowStyle = useAnimatedStyle(() => ({ opacity: Math.max(0, Math.min(1, glow.value)) }));
  const plusStyle = useAnimatedStyle(() => ({ transform: [{ rotate: `${Math.min(1, Math.max(0, rotate?.value ?? 0)) * 45}deg` }] }));
  return (
    <View style={{ width: d, height: d }}>
      <Animated.View pointerEvents="none" style={[{ position: 'absolute', left: -GLOW, top: -GLOW, width: total, height: total }, glowStyle]}>
        <Svg width={total} height={total}>
          <Defs>
            <RadialGradient id="warm" cx={c - 5} cy={c - 5} r={R} gradientUnits="userSpaceOnUse">
              <Stop offset={inner} stopColor={home.color.fabWarm} stopOpacity={0.62} />
              <Stop offset={(inner + 1) / 2} stopColor={home.color.fabWarm} stopOpacity={0.16} />
              <Stop offset="1" stopColor={home.color.fabWarm} stopOpacity={0} />
            </RadialGradient>
            <RadialGradient id="cool" cx={c + 5} cy={c + 5} r={R} gradientUnits="userSpaceOnUse">
              <Stop offset={inner} stopColor={home.color.fabCool} stopOpacity={0.75} />
              <Stop offset={(inner + 1) / 2} stopColor={home.color.fabCool} stopOpacity={0.18} />
              <Stop offset="1" stopColor={home.color.fabCool} stopOpacity={0} />
            </RadialGradient>
          </Defs>
          <Circle cx={c} cy={c} r={c} fill="url(#warm)" />
          <Circle cx={c} cy={c} r={c} fill="url(#cool)" />
        </Svg>
      </Animated.View>
      <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress}
        style={({ pressed }) => [StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }, pressed && { transform: [{ scale: 0.94 }] }]}>
        <Svg width={d} height={d} style={{ position: 'absolute' }}>
          <Defs>
            <LinearGradient id="ring" x1="0" y1="0" x2="1" y2="1">
              <Stop offset="0" stopColor={home.color.fabWarm} />
              <Stop offset="0.5" stopColor="#5A4A3A" />
              <Stop offset="1" stopColor={home.color.fabCool} />
            </LinearGradient>
          </Defs>
          <Circle cx={d / 2} cy={d / 2} r={d / 2 - 0.75} fill={home.color.fab} stroke="url(#ring)" strokeWidth={1.5} />
        </Svg>
        {/* Wrapped in a View so web stacks it above the absolutely positioned ring. */}
        <Animated.View style={plusStyle}><PlusGlyph size={23} /></Animated.View>
      </Pressable>
    </View>
  );
}
