import { View } from 'react-native';
import Animated, { useAnimatedStyle, type SharedValue } from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';
import { Press } from '@/components/press';
import { home } from '@/design/home-tokens';
import { paper } from '@/design/paper-tokens';

/**
 * The quick-actions button: a solid white circle with an ink plus, the same fill as the primary button
 * (Paper: "Round 5 / Home" and "Round 5 / FAB open"). `rotate` (0 to 1) turns the plus into a cross, so when the
 * panel it opens into has grown out of this circle the button is already its close control. It answers the
 * finger on touch-down, like the search pill.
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
    <Press to={0.94} accessibilityRole="button" accessibilityLabel={label} onPress={onPress}
      style={{ width: d, height: d, borderRadius: d / 2, backgroundColor: paper.color.fabFill, alignItems: 'center', justifyContent: 'center' }}>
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
