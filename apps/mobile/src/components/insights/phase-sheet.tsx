import { useEffect, useId } from 'react';
import { Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import Animated, { interpolate, useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { GestureDetector, GestureHandlerRootView, usePanGesture } from 'react-native-gesture-handler';
import { scheduleOnRN } from 'react-native-worklets';
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { formatDuration } from '@parabolic/shared';
import { haptic, spring } from '@/design/motion';
import { paper } from '@/design/paper-tokens';
import { PHASE_ESTIMATE_NOTE, PHASE_GUIDE, type GuidePhase } from '@/state/phase-guide';

const CLOSE_DRAG = 90;
const CLOSE_VELOCITY = 800;

/** A card whose tint fades diagonally: no border, no flat fill. */
function TintCard({ color, children }: { color: string; children: React.ReactNode }) {
  const id = useId().replace(/:/g, '');
  return (
    <View style={styles.card}>
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        <Svg width="100%" height="100%">
          <Defs>
            <LinearGradient id={id} x1="0" y1="0" x2="1" y2="1">
              <Stop offset="0" stopColor={color} stopOpacity={0.26} />
              <Stop offset="1" stopColor={color} stopOpacity={0.02} />
            </LinearGradient>
          </Defs>
          <Rect width="100%" height="100%" fill={`url(#${id})`} />
        </Svg>
      </View>
      {children}
    </View>
  );
}

/** A plain white line tick for the tips. */
function Tick() {
  return (
    <Svg width={20} height={20} viewBox="0 0 24 24" fill="none" accessibilityElementsHidden importantForAccessibility="no">
      <Path d="M5 12.5l4.5 4.5L19 7.5" stroke={paper.color.textPrimary} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

/**
 * A bottom module that slides up over the night page with what one sleep phase does and how to help it. Closes on a
 * scrim tap, a drag down, or Android back. Reduce Motion is honoured by the springs. Nothing is stored or sent.
 */
export function PhaseSheet({ phase, minutes, onClose }: { phase: GuidePhase | null; minutes: number; onClose(): void }) {
  const { height: H } = useWindowDimensions();
  const y = useSharedValue(H);
  const guide = phase ? PHASE_GUIDE[phase] : null;

  useEffect(() => {
    if (phase) y.set(withSpring(0, spring.surface));
  }, [phase, y]);

  const close = () => {
    haptic.tap();
    y.set(withSpring(H, { ...spring.settle, overshootClamping: true }, done => { if (done) scheduleOnRN(onClose); }));
  };

  const pan = usePanGesture({
    activeOffsetY: [-10, 10],
    onUpdate: e => {
      'worklet';
      y.set(Math.max(0, e.translationY));
    },
    onDeactivate: e => {
      'worklet';
      if (e.translationY > CLOSE_DRAG || e.velocityY > CLOSE_VELOCITY) {
        y.set(withSpring(H, { ...spring.settle, overshootClamping: true }, done => { if (done) scheduleOnRN(onClose); }));
      } else {
        y.set(withSpring(0, spring.settle));
      }
    },
  });

  const sheet = useAnimatedStyle(() => ({ transform: [{ translateY: y.get() }] }));
  const scrim = useAnimatedStyle(() => ({ opacity: interpolate(y.get(), [0, H], [1, 0], 'clamp') }));

  if (!phase || !guide) return null;
  const swatch = paper.phase[phase];

  return (
    <Modal transparent visible animationType="none" statusBarTranslucent onRequestClose={close}>
      <GestureHandlerRootView style={styles.root}>
        <Animated.View style={[StyleSheet.absoluteFill, styles.scrim, scrim]}>
          <Pressable style={StyleSheet.absoluteFill} accessibilityRole="button" accessibilityLabel="Close" onPress={close} />
        </Animated.View>
        <Animated.View style={[styles.sheet, { maxHeight: H * 0.85 }, sheet]}>
          <GestureDetector gesture={pan}>
            <View style={styles.grab} accessible accessibilityRole="button" accessibilityLabel="Close" onAccessibilityTap={close}>
              <View style={styles.grabber} />
            </View>
          </GestureDetector>
          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.body}>
            <TintCard color={swatch}>
              <View style={styles.titleRow}>
                <View style={[styles.swatch, { backgroundColor: swatch }]} />
                <Text style={styles.title} accessibilityRole="header">{guide.title}</Text>
              </View>
              <Text style={styles.minutes}>{formatDuration(minutes)} last night</Text>
            </TintCard>
            <Text style={styles.heading} accessibilityRole="header">What it does</Text>
            <Text style={styles.copy}>{guide.role}</Text>
            <Text style={styles.heading} accessibilityRole="header">How to help it</Text>
            {guide.tips.map(t => (
              <View key={t} style={styles.tip}>
                <Tick />
                <Text style={[styles.copy, styles.tipText]}>{t}</Text>
              </View>
            ))}
            <Text style={styles.note}>{PHASE_ESTIMATE_NOTE}</Text>
          </ScrollView>
        </Animated.View>
      </GestureHandlerRootView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: 'flex-end' },
  scrim: { backgroundColor: paper.color.scrim },
  sheet: { backgroundColor: paper.color.sheet, borderTopLeftRadius: paper.radius.xl, borderTopRightRadius: paper.radius.xl, overflow: 'hidden', paddingBottom: Platform.OS === 'android' ? 12 : 24 },
  grab: { height: 44, alignItems: 'center', justifyContent: 'center' },
  grabber: { width: 36, height: 4, borderRadius: 2, backgroundColor: paper.color.textTertiary },
  body: { paddingHorizontal: 20, paddingBottom: 16, gap: paper.space.md },
  card: { borderRadius: paper.radius.md, overflow: 'hidden', padding: paper.space.lg, gap: paper.space.xs },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  swatch: { width: 12, height: 12, borderRadius: 4 },
  title: { color: paper.color.textPrimary, ...paper.type.title },
  minutes: { color: paper.color.textSecondary, fontSize: 15, lineHeight: 20, fontVariant: ['tabular-nums'] },
  heading: { color: paper.color.textPrimary, ...paper.type.titleSm, paddingTop: paper.space.sm },
  copy: { color: paper.color.textSecondary, ...paper.type.bodyLg },
  tip: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  tipText: { flex: 1, marginTop: -1 },
  note: { color: paper.color.textTertiary, fontSize: 13, lineHeight: 18, paddingTop: paper.space.sm },
});
