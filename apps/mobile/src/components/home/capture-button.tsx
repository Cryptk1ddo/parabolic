import { View } from 'react-native';
import Animated, { useAnimatedStyle, type SharedValue } from 'react-native-reanimated';
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { Press } from '@/components/press';
import { home } from '@/design/home-tokens';
import { paper } from '@/design/paper-tokens';

/**
 * The quick-actions button: a gradient circle (cyan to aqua) with an ink plus (Paper: "Round 4 / Readiness ring and FAB").
 * `rotate` (0 to 1) turns the plus into a cross, so when the panel it opens into has grown out of this circle the
 * button is already its close control. It answers the finger on touch-down, like the search pill.
 */
export function CaptureButton({ onPress, rotate, label = 'Add something' }: {
  onPress: () => void;
  /** 0 is a plus, 1 is a cross (turned 45 degrees). */
  rotate?: SharedValue<number>;
  label?: string;
}) {
  const d = home.layout.fab;
  const glyph = useAnimatedStyle(() => ({ transform: [{ rotate: `${Math.min(1, Math.max(0, rotate?.get() ?? 0)) * 45}deg` }] }));
  return (
    <Press to={0.94} accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={{ width: d, height: d, borderRadius: d / 2, alignItems: 'center', justifyContent: 'center', shadowColor: paper.color.accentCyan, shadowOpacity: 0.3, shadowRadius: 14, shadowOffset: { width: 0, height: 6 }, elevation: 8 }}>
      <Svg width={d} height={d} style={{ position: 'absolute' }}>
        <Defs>
          <LinearGradient id="fab" x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={paper.color.accentCyan} />
            <Stop offset="1" stopColor={paper.color.path} />
          </LinearGradient>
        </Defs>
        <Rect x={0} y={0} width={d} height={d} rx={d / 2} fill="url(#fab)" />
        <Rect x={0.5} y={0.5} width={d - 1} height={d - 1} rx={d / 2 - 0.5} fill="none" stroke="#FFFFFF" strokeOpacity={0.25} />
      </Svg>
      {/* Wrapped in a View so web stacks it above the absolutely positioned gradient. */}
      <View>
        <Animated.View style={glyph}>
          <Svg width={22} height={22} viewBox="0 0 22 22">
            <Path d="M11 3.5v15M3.5 11h15" stroke={paper.color.bg} strokeWidth={2.6} strokeLinecap="round" fill="none" />
          </Svg>
        </Animated.View>
      </View>
    </Press>
  );
}
