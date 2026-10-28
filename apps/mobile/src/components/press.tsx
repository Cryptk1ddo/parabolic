import { type ReactNode } from 'react';
import { Pressable, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { spring } from '@/design/motion';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

/**
 * The tap response of the search pill, for any control: it answers the finger on touch-down, not on release.
 * Scales to `to` on spring.snappy and springs back, so a quick tap still reads as a press. Reduce Motion
 * is honoured by the spring itself.
 */
export function Press({ to = 0.94, style, children, onPressIn, onPressOut, ...rest }: Omit<PressableProps, 'style' | 'children'> & { to?: number; style?: StyleProp<ViewStyle>; children?: ReactNode }) {
  const s = useSharedValue(1);
  const anim = useAnimatedStyle(() => ({ transform: [{ scale: s.get() }] }));
  return (
    <AnimatedPressable
      {...rest}
      onPressIn={e => { s.set(withSpring(to, spring.snappy)); onPressIn?.(e); }}
      onPressOut={e => { s.set(withSpring(1, spring.snappy)); onPressOut?.(e); }}
      style={[style, anim]}>
      {children}
    </AnimatedPressable>
  );
}
