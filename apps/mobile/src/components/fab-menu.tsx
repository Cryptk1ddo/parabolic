import { useEffect, useState, type ReactNode, type RefObject } from 'react';
import { BackHandler, Platform, Pressable, StyleSheet, Text, View, useWindowDimensions, type HostInstance } from 'react-native';
import Animated, {
  interpolate, interpolateColor, useAnimatedStyle, useSharedValue, withDelay, withSpring, withTiming,
  type SharedValue, type DerivedValue,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { BlurView } from 'expo-blur';
import { home } from '@/design/home-tokens';
import { paper } from '@/design/paper-tokens';
import { MORPH_STAGGER_MS, haptic, spring } from '@/design/motion';
import { CaptureButton } from './home/capture-button';

export interface FabAction {
  key: string;
  title: string;
  subtitle: string;
  icon: ReactNode;
  onPress(): void;
}

const GAP = 8; // between sub-modals, and between the first one and the FAB
const CARD_H = 64;
const SIDE = 16;
const CARD_RADIUS = 22;
const CARD_BG = paper.color.menu;

/**
 * Floating action button with three sub-modals. Opening blurs everything behind,
 * then each sub-modal morphs out of the FAB's circle into its card, bottom one first,
 * 8 pt apart. Closing reverses it: top one first, all folding back into the FAB.
 */
export function FabMenu({ actions, glow, blurTarget, inset }: {
  actions: FabAction[]; glow: SharedValue<number> | DerivedValue<number>; blurTarget?: RefObject<HostInstance | null>;
  /** Distance from the right and bottom edges; the portrait default is 25 and 50. Landscape sits closer to the corner. */
  inset?: { right: number; bottom: number };
}) {
  const { width: W, height: H } = useWindowDimensions();
  const [mounted, setMounted] = useState(false);
  const [open, setOpen] = useState(false);
  const backdrop = useSharedValue(0);
  const p0 = useSharedValue(0);
  const p1 = useSharedValue(0);
  const p2 = useSharedValue(0);
  const p3 = useSharedValue(0);
  const progress = [p0, p1, p2, p3];

  const fab = home.layout.fab;
  const fabLeft = W - (inset?.right ?? home.layout.fabRight) - fab;
  const fabTop = H - (inset?.bottom ?? home.layout.fabBottom) - fab;

  const show = () => {
    setMounted(true);
    setOpen(true);
    haptic.firm();
    backdrop.set(withTiming(1, { duration: 220 }));
    progress.forEach((p, i) => p.set(withDelay(i * MORPH_STAGGER_MS, withSpring(1, spring.morph))));
  };
  const hide = (after?: () => void) => {
    setOpen(false);
    haptic.tap();
    const n = progress.length;
    progress.forEach((p, i) => {
      const delay = (n - 1 - i) * MORPH_STAGGER_MS; // top card leaves first
      p.set(withDelay(delay, withSpring(0, { ...spring.morph, overshootClamping: true }, done => {
        if (i === 0 && done) scheduleOnRN(setMounted, false);
      })));
    });
    backdrop.set(withDelay((n - 1) * MORPH_STAGGER_MS, withTiming(0, { duration: 240 })));
    after?.();
  };

  useEffect(() => {
    if (!open || Platform.OS === 'web') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { hide(); return true; });
    return () => sub.remove();
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const backdropStyle = useAnimatedStyle(() => ({ opacity: backdrop.value }));

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      {mounted && (
        <Animated.View style={[StyleSheet.absoluteFill, backdropStyle]}>
          <Pressable accessibilityRole="button" accessibilityLabel="Close menu" onPress={() => hide()} style={StyleSheet.absoluteFill}>
            <BlurView intensity={65} tint="dark" style={StyleSheet.absoluteFill}
              {...(Platform.OS === 'android' && blurTarget ? { blurTarget, blurMethod: 'dimezisBlurViewSdk31Plus' as const } : {})} />
            <View style={[StyleSheet.absoluteFill, { backgroundColor: paper.color.scrimSoft }]} />
          </Pressable>
        </Animated.View>
      )}

      {mounted && actions.slice(0, 4).map((a, i) => (
        <MorphCard key={a.key} action={a} progress={progress[i]!} from={{ left: fabLeft, top: fabTop, size: fab }}
          to={{ left: SIDE, top: fabTop - GAP - (i + 1) * CARD_H - i * GAP, width: W - SIDE * 2, height: CARD_H }}
          onPress={() => hide(a.onPress)} />
      ))}

      <View style={{ position: 'absolute', left: fabLeft, top: fabTop }}>
        <CaptureButton glow={glow} rotate={p0} label={open ? 'Close menu' : 'Open quick actions'} onPress={() => (open ? hide() : show())} />
      </View>
    </View>
  );
}

function MorphCard({ action, progress, from, to, onPress }: {
  action: FabAction; progress: SharedValue<number>;
  from: { left: number; top: number; size: number };
  to: { left: number; top: number; width: number; height: number };
  onPress(): void;
}) {
  const shell = useAnimatedStyle(() => {
    const p = progress.value;
    return {
      left: interpolate(p, [0, 1], [from.left, to.left]),
      top: interpolate(p, [0, 1], [from.top, to.top]),
      width: interpolate(p, [0, 1], [from.size, to.width]),
      height: interpolate(p, [0, 1], [from.size, to.height]),
      borderRadius: interpolate(p, [0, 1], [from.size / 2, CARD_RADIUS], 'clamp'),
      backgroundColor: interpolateColor(Math.min(1, Math.max(0, p)), [0, 1], [home.color.fab, CARD_BG]),
      opacity: interpolate(p, [0, 0.12], [0, 1], 'clamp'),
    };
  });
  const content = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, [0.55, 1], [0, 1], 'clamp'),
    transform: [{ translateY: interpolate(progress.value, [0.55, 1], [6, 0], 'clamp') }],
  }));
  return (
    <Animated.View style={[styles.card, shell]}>
      <Pressable accessibilityRole="button" accessibilityLabel={`${action.title}. ${action.subtitle}`} onPress={onPress}
        style={({ pressed }) => [StyleSheet.absoluteFill, pressed && { backgroundColor: paper.color.surfaceChip }]}>
        <Animated.View style={[styles.cardContent, content]}>
          <View style={styles.cardIcon}>{action.icon}</View>
          <View style={{ flex: 1 }}>
            <Text style={styles.cardTitle} numberOfLines={1}>{action.title}</Text>
            <Text style={styles.cardSub} numberOfLines={1}>{action.subtitle}</Text>
          </View>
        </Animated.View>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: {
    position: 'absolute', overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth, borderColor: paper.color.surfaceChip,
    shadowColor: paper.color.shadow, shadowOpacity: 0.35, shadowRadius: 18, shadowOffset: { width: 0, height: 8 }, elevation: 10,
  },
  cardContent: { flex: 1, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, gap: 12 },
  cardIcon: { width: 38, height: 38, borderRadius: 19, backgroundColor: paper.color.surfaceChip, alignItems: 'center', justifyContent: 'center' },
  cardTitle: { color: paper.color.textPrimary, fontSize: 16, fontWeight: '700', letterSpacing: -0.2 },
  cardSub: { color: paper.color.textSecondary, fontSize: 13, marginTop: 2 },
});
