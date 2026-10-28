import { useEffect, useState, type RefObject } from 'react';
import { BackHandler, Platform, Pressable, StyleSheet, Text, View, useWindowDimensions, type HostInstance } from 'react-native';
import Animated, { Easing, ReduceMotion, interpolate, interpolateColor, useAnimatedStyle, useSharedValue, withSpring, withTiming, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { BlurView } from 'expo-blur';
import { Press } from '@/components/press';
import { home } from '@/design/home-tokens';
import { paper } from '@/design/paper-tokens';
import { Icon } from '@/design/primitives';
import { haptic, spring } from '@/design/motion';
import { CaptureButton } from './home/capture-button';

export interface FabAction {
  key: string;
  title: string;
  subtitle: string;
  /** Icon name from the app's icon set, and the tile colours it sits on. */
  icon: string;
  tone: { bg: string; fg: string };
  onPress(): void;
}

const ROW_H = 56;
const PAD = 12;
const PANEL_W = 270;
const PANEL_RADIUS = 30;
const OPEN_MS = 450;
const CLOSE_MS = 240;

/**
 * Quick actions. The gradient circle grows into one panel anchored to the same corner; the plus becomes the close
 * button where the circle sat, the rows rise in from the bottom, and everything behind blurs. Closing plays it back.
 * (Paper: "Round 4 / FAB open" and its motion notes.)
 */
export function FabMenu({ actions, blurTarget, inset }: {
  actions: FabAction[]; blurTarget?: RefObject<HostInstance | null>;
  /** Distance from the right and bottom edges; the portrait default is 25 and 50. Landscape sits closer to the corner. */
  inset?: { right: number; bottom: number };
}) {
  const { width: W, height: H } = useWindowDimensions();
  const [mounted, setMounted] = useState(false);
  const [open, setOpen] = useState(false);
  const backdrop = useSharedValue(0);
  const grow = useSharedValue(0); // the circle becoming the panel
  const rows = useSharedValue(0); // 0..1, the rows' own timeline

  const fab = home.layout.fab;
  const n = actions.length;
  const fabLeft = W - (inset?.right ?? home.layout.fabRight) - fab;
  const fabTop = H - (inset?.bottom ?? home.layout.fabBottom) - fab;
  const panelH = PAD + n * ROW_H + 8 + fab + PAD;
  const panelRight = fabLeft + fab + PAD;
  const panel = { left: panelRight - PANEL_W, top: fabTop + fab + PAD - panelH };

  const show = () => {
    setMounted(true);
    setOpen(true);
    haptic.firm();
    backdrop.set(withTiming(1, { duration: 220, reduceMotion: ReduceMotion.System }));
    grow.set(withSpring(1, spring.morph));
    rows.set(withTiming(1, { duration: OPEN_MS, easing: Easing.out(Easing.cubic), reduceMotion: ReduceMotion.System }));
  };
  const hide = (after?: () => void) => {
    setOpen(false);
    haptic.tap();
    rows.set(withTiming(0, { duration: CLOSE_MS, easing: Easing.in(Easing.quad), reduceMotion: ReduceMotion.System }));
    backdrop.set(withTiming(0, { duration: CLOSE_MS, reduceMotion: ReduceMotion.System }));
    grow.set(withSpring(0, { ...spring.morph, overshootClamping: true }, done => { if (done) scheduleOnRN(setMounted, false); }));
    after?.();
  };

  useEffect(() => {
    if (!open || Platform.OS === 'web') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { hide(); return true; });
    return () => sub.remove();
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const backdropStyle = useAnimatedStyle(() => ({ opacity: backdrop.get() }));
  const shell = useAnimatedStyle(() => {
    const g = grow.get();
    return {
      left: interpolate(g, [0, 1], [fabLeft, panel.left]),
      top: interpolate(g, [0, 1], [fabTop, panel.top]),
      width: interpolate(g, [0, 1], [fab, PANEL_W]),
      height: interpolate(g, [0, 1], [fab, panelH]),
      borderRadius: interpolate(g, [0, 1], [fab / 2, PANEL_RADIUS], 'clamp'),
      backgroundColor: interpolateColor(Math.min(1, Math.max(0, g)), [0, 0.4], [home.color.fabCool, paper.color.menu]),
      opacity: interpolate(g, [0, 0.05], [0, 1], 'clamp'),
    };
  });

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

      {mounted && (
        <Animated.View style={[styles.panel, shell]} accessibilityViewIsModal>
          {actions.map((a, i) => <ActionRow key={a.key} action={a} rows={rows} order={n - 1 - i} top={PAD + i * ROW_H} first={i === 0} onPress={() => hide(a.onPress)} />)}
        </Animated.View>
      )}

      <View style={{ position: 'absolute', left: fabLeft, top: fabTop }}>
        <CaptureButton rotate={grow} label={open ? 'Close quick actions' : 'Open quick actions'} onPress={() => (open ? hide() : show())} />
      </View>
    </View>
  );
}

function ActionRow({ action, rows, order, top, first, onPress }: { action: FabAction; rows: SharedValue<number>; order: number; top: number; first: boolean; onPress(): void }) {
  // Bottom row first, 40 ms (of the 450) apart, each rising 6 pt as it fades in.
  const start = 0.18 + order * (40 / OPEN_MS);
  const style = useAnimatedStyle(() => {
    const t = Math.max(0, Math.min(1, (rows.get() - start) / 0.4));
    return { opacity: t, transform: [{ translateY: 6 * (1 - t) }] };
  });
  return (
    <Animated.View style={[styles.row, { top }, style]}>
      <Press to={0.97} accessibilityRole="button" accessibilityLabel={`${action.title}. ${action.subtitle}`} onPress={onPress} style={[styles.rowPress, !first && styles.rowRule]}>
        <View style={[styles.tile, { backgroundColor: action.tone.bg }]}><Icon n={action.icon} s={20} c={action.tone.fg} w={1.8} /></View>
        <View style={{ flex: 1 }}>
          <Text style={styles.title} numberOfLines={1}>{action.title}</Text>
          <Text style={styles.sub} numberOfLines={1}>{action.subtitle}</Text>
        </View>
      </Press>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  panel: {
    position: 'absolute', overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth, borderColor: paper.color.surfaceChip,
    shadowColor: paper.color.shadow, shadowOpacity: 0.5, shadowRadius: 28, shadowOffset: { width: 0, height: 14 }, elevation: 12,
  },
  row: { position: 'absolute', left: 14, width: PANEL_W - 28, height: ROW_H },
  rowPress: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 },
  rowRule: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: paper.color.surfaceChip },
  tile: { width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  title: { color: paper.color.textPrimary, fontSize: 16, lineHeight: 20, fontWeight: '700' },
  sub: { color: paper.color.textSecondary, fontSize: 12.5, lineHeight: 16 },
});
