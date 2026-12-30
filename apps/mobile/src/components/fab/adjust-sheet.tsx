/**
 * The voice card with all its controls, over everything. Not a route, so the words stay in memory.
 */
import { useEffect } from 'react';
import { BackHandler, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeInDown, ReduceMotion, useAnimatedKeyboard, useAnimatedStyle } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { spring } from '@/design/motion';
import { paper } from '@/design/paper-tokens';
import type { Utterance } from '@/state/voice-action';
import type { Chosen } from './use-proposal';
import { VoiceCard } from './voice-card';

const CARD_MAX = 420;
/** `landing(spring.settle)`, as a layout animation. */
const ENTER = FadeInDown.springify().damping(spring.settle.damping).stiffness(spring.settle.stiffness).mass(spring.settle.mass)
  .overshootClamping(1).reduceMotion(ReduceMotion.System);

export function AdjustSheet({ said, initial, onClose }: { said: Utterance; initial?: Chosen; onClose(): void }) {
  const insets = useSafeAreaInsets();
  const keyboard = useAnimatedKeyboard();
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { onClose(); return true; });
    return () => sub.remove();
  }, [onClose]);
  const lift = useAnimatedStyle(() => ({ paddingBottom: Math.max(insets.bottom, keyboard.height.get()) + paper.space.lg }));

  return (
    <View style={StyleSheet.absoluteFill} accessibilityViewIsModal>
      <Pressable style={[StyleSheet.absoluteFill, styles.scrim]} accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} />
      <Animated.View pointerEvents="box-none" style={[StyleSheet.absoluteFill, styles.frame, { paddingTop: insets.top + paper.space.lg }, lift]}>
        <Animated.View entering={ENTER} style={styles.surface}>
          <Svg width="100%" height="100%" style={StyleSheet.absoluteFill}>
            <Defs>
              <LinearGradient id="adjustCard" x1="0" y1="0" x2="1" y2="1">
                <Stop offset="0" stopColor={paper.color.accentCobalt} stopOpacity={0.22} />
                <Stop offset="0.65" stopColor={paper.color.accentCobalt} stopOpacity={0} />
              </LinearGradient>
            </Defs>
            <Rect width="100%" height="100%" fill="url(#adjustCard)" />
          </Svg>
          <ScrollView style={styles.scroll} contentContainerStyle={styles.pad} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            <VoiceCard said={said} initial={initial} onClose={onClose} />
          </ScrollView>
        </Animated.View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  scrim: { backgroundColor: paper.color.bg, opacity: 0.85 },
  frame: { justifyContent: 'flex-end', alignItems: 'center', paddingHorizontal: paper.space.lg },
  surface: { width: '100%', maxWidth: CARD_MAX, flexShrink: 1, backgroundColor: paper.color.sheet, borderRadius: paper.radius.lg, overflow: 'hidden' },
  scroll: { flexGrow: 0 },
  pad: { padding: paper.space.lg },
});
