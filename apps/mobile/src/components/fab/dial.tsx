/**
 * The tap menu (Paper: "Round 6 / FAB open · hand-off" and "· motion"). The white circle stretches left into the
 * primary action, carrying its plus; a dark close disk is left where the circle sat, so the menu closes from the spot
 * that opened it. The other actions rise above on the blurred backdrop, right-aligned over one icon column, nearest
 * the thumb first.
 *
 * Every action grows out of the button: the pill stretches from the circle, and each row's disk leaves the button's
 * centre for its place, its label following. Closing folds it all back from wherever it is. Open and close only
 * retarget the same values with `withMomentum`, so turning round half way cannot jump.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import { AppState, BackHandler, Platform, Pressable, StyleSheet, Text, View, type GestureResponderEvent, type HostInstance, type LayoutChangeEvent } from 'react-native';
import Animated, { Easing, ReduceMotion, interpolate, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';
import { scheduleOnRN } from 'react-native-worklets';
import { BlurView } from 'expo-blur';
import { tapPoint, type Point } from '@/components/focus/open';
import { Press } from '@/components/press';
import { paper } from '@/design/paper-tokens';
import { Icon } from '@/design/primitives';
import { withMomentum } from '@/design/momentum';
import { MORPH_STAGGER_MS, fabSpring } from '@/design/motion';
import { LIST_GAP, ROW_GAP, ROW_H, diskDrop, listHeight, openDelay } from '@/state/dial';

export interface FabAction {
  key: string;
  title: string;
  subtitle: string;
  /** Icon name from the app's icon set, drawn in a small dark disk. */
  icon: string;
  /** The most-used action. The FAB stretches into it as a white pill, so its icon is the FAB's own plus. One per menu. */
  primary?: boolean;
  /** `at` is where the finger lifted, for actions that open from that point. */
  onPress(at?: Point): void;
}

const PILL_GAP = 10; // between the pill and the close disk
const DISK = 44; // a row's icon disk, centred in a FAB-wide slot
const GLYPH = 22;
const GLYPH_LEFT = 15; // keeps the plus exactly where it sat in the circle
const LABEL_LEFT = GLYPH_LEFT + GLYPH + 10;
const LABEL_RIGHT = 22;
const LABEL_FALLBACK = 88; // "Add a task" at 17/800, until it is measured
const FADE_MS = 200;
const DISK_FROM = 0.35; // a row's disk, as it leaves the button
const LABEL_FROM = 0.7; // how far along its way a disk is when its label starts to show
const LABEL_SLIDE = 12;
const SIDE = 24; // the list never runs closer than this to the left edge

const clamp01 = (x: number) => { 'worklet'; return Math.min(1, Math.max(0, x)); };
const BACKDROP = '#backdrop';

/** Says that a part has set off (`at` false) or has landed closed. */
type Landed = (key: string, at: boolean) => void;

/** One part's way out of the button (1) and back into it (0). */
function useMorph(open: boolean, delayMs: number, key: string, landed: Landed) {
  const v = useSharedValue(0);
  useEffect(() => {
    landed(key, false);
    v.set(open
      ? withMomentum(1, fabSpring.shell, { delayMs })
      : withMomentum(0, fabSpring.back, { done: finished => { 'worklet'; if (finished) scheduleOnRN(landed, key, true); } }));
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  return v;
}

export function Dial({ actions, blurTarget, open, fab, fabLeft, fabTop, onClose, onGone }: {
  actions: FabAction[]; blurTarget?: RefObject<HostInstance | null>;
  /** False while it folds away; `onGone` is called once it has. */
  open: boolean; fab: number; fabLeft: number; fabTop: number;
  onClose(after?: () => void): void; onGone(): void;
}) {
  const backdrop = useSharedValue(0);
  const labelW = useSharedValue(LABEL_FALLBACK);
  const primary = actions.find(a => a.primary) ?? actions[actions.length - 1];
  const rest = actions.filter(a => a !== primary);
  const listH = listHeight(rest.length);

  // The dial is gone once everything has landed, not just the first thing: springs of different lengths, staggered
  // out, do not finish together, and unmounting would cut off whatever is still on screen.
  const down = useRef(new Set<string>());
  const latest = useRef({ open, keys: [] as string[], onGone });
  useLayoutEffect(() => { latest.current = { open, keys: [BACKDROP, ...actions.map(a => a.key)], onGone }; });
  const landed = useCallback<Landed>((key, at) => {
    const parts = down.current;
    if (!at) { parts.delete(key); return; }
    if (parts.has(key)) return;
    parts.add(key);
    const now = latest.current;
    if (!now.open && now.keys.every(k => parts.has(k))) now.onGone();
  }, []);

  const pill = useMorph(open, 0, primary?.key ?? '', landed); // 0 is the circle, 1 is the pill
  useEffect(() => {
    landed(BACKDROP, false);
    // A plain fade of the layer: the blur inside it never changes, so Android does not re-blur as it goes.
    backdrop.set(withTiming(open ? 1 : 0, { duration: FADE_MS, easing: open ? Easing.out(Easing.quad) : Easing.in(Easing.quad), reduceMotion: ReduceMotion.System },
      finished => { 'worklet'; if (finished && !open) scheduleOnRN(landed, BACKDROP, true); }));
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!open || Platform.OS === 'web') return;
    const back = BackHandler.addEventListener('hardwareBackPress', () => { onClose(); return true; });
    // Leaving the app closes the menu.
    const app = AppState.addEventListener('change', state => { if (state === 'background' || state === 'inactive') onClose(); });
    return () => { back.remove(); app.remove(); };
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const backdropStyle = useAnimatedStyle(() => ({ opacity: backdrop.get() }));
  const pillStyle = useAnimatedStyle(() => {
    // Never short of the circle: the spring home passes 0, and a narrower pill would show a gap and move the plus.
    const g = Math.max(0, pill.get());
    const width = interpolate(g, [0, 1], [fab, LABEL_LEFT + labelW.get() + LABEL_RIGHT]);
    const right = interpolate(g, [0, 1], [fabLeft + fab, fabLeft - PILL_GAP]);
    return { left: right - width, width };
  });
  const labelStyle = useAnimatedStyle(() => ({ opacity: interpolate(pill.get(), [0.5, 0.9], [0, 1], 'clamp') }));
  // The close disk is uncovered as the pill leaves, so it follows the pill.
  const diskStyle = useAnimatedStyle(() => {
    const g = clamp01(pill.get());
    return { opacity: clamp01(g * 3), transform: [{ scale: interpolate(g, [0, 1], [0.6, 1]) }] };
  });
  const crossStyle = useAnimatedStyle(() => ({ transform: [{ rotate: `${interpolate(pill.get(), [0, 1], [-45, 0], 'clamp')}deg` }] }));

  const onLabel = (e: LayoutChangeEvent) => labelW.set(Math.ceil(e.nativeEvent.layout.width));

  if (!primary) return null;
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents={open ? 'auto' : 'none'} accessibilityViewIsModal>
      <Animated.View style={[StyleSheet.absoluteFill, backdropStyle]}>
        <Pressable accessibilityRole="button" accessibilityLabel="Close quick actions" onPress={() => onClose()} style={StyleSheet.absoluteFill}>
          <BlurView intensity={65} tint="dark" style={StyleSheet.absoluteFill}
            {...(Platform.OS === 'android' && blurTarget ? { blurTarget, blurMethod: 'dimezisBlurViewSdk31Plus' as const } : {})} />
          <View style={[StyleSheet.absoluteFill, { backgroundColor: paper.color.scrimSoft }]} />
        </Pressable>
      </Animated.View>

      {/* Placed from the top, like the FAB: the overlay can be taller than the window on edge-to-edge Android, so `bottom` would drift. */}
      <View pointerEvents="box-none" style={[styles.list, { left: SIDE, width: fabLeft + fab - SIDE, top: fabTop - LIST_GAP - listH }]}>
        {rest.map((a, i) => (
          <ActionRow key={a.key} action={a} open={open} order={rest.length - 1 - i} slot={fab} landed={landed}
            onPress={e => onClose(() => a.onPress(tapPoint(e)))} />
        ))}
      </View>

      <Animated.View style={[styles.disk, { left: fabLeft, top: fabTop, width: fab, height: fab, borderRadius: fab / 2 }, diskStyle]}>
        <Pressable accessibilityRole="button" accessibilityLabel="Close quick actions" onPress={() => onClose()} style={styles.center}>
          <Animated.View style={crossStyle}>
            <Svg width={20} height={20} viewBox="0 0 22 22">
              <Path d="M5.7 5.7l10.6 10.6M16.3 5.7L5.7 16.3" stroke={paper.color.textPrimary} strokeWidth={2.2} strokeLinecap="round" fill="none" />
            </Svg>
          </Animated.View>
        </Pressable>
      </Animated.View>

      <Animated.View style={[styles.pill, { top: fabTop, height: fab, borderRadius: fab / 2 }, pillStyle]}>
        <Pressable accessibilityRole="button" accessibilityLabel={`${primary.title}. ${primary.subtitle}`} onPress={e => onClose(() => primary.onPress(tapPoint(e)))} style={StyleSheet.absoluteFill}>
          <View style={[styles.glyph, { top: (fab - GLYPH) / 2 }]}>
            <Svg width={GLYPH} height={GLYPH} viewBox="0 0 22 22">
              <Path d="M11 3.5v15M3.5 11h15" stroke={paper.color.bg} strokeWidth={2.6} strokeLinecap="round" fill="none" />
            </Svg>
          </View>
          {/* Wider than the pill ever gets, so the label is measured at its natural width and only clipped while the pill grows. */}
          <Animated.View style={[styles.labelBox, labelStyle]}>
            <Text style={styles.pillLabel} numberOfLines={1} onLayout={onLabel}>{primary.title}</Text>
          </Animated.View>
        </Pressable>
      </Animated.View>
    </View>
  );
}

function ActionRow({ action, open, order, slot, landed, onPress }: {
  action: FabAction; open: boolean; order: number; slot: number; landed: Landed; onPress(e: GestureResponderEvent): void;
}) {
  const v = useMorph(open, openDelay(order, MORPH_STAGGER_MS), action.key, landed);
  const drop = diskDrop(order, slot);
  const diskStyle = useAnimatedStyle(() => {
    const t = v.get();
    return { opacity: clamp01(t * 4), transform: [{ translateY: drop * (1 - t) }, { scale: DISK_FROM + (1 - DISK_FROM) * t }] };
  });
  // Shown only near the end of the way, so on close the words go before the disk has really moved.
  const textStyle = useAnimatedStyle(() => {
    const t = clamp01((v.get() - LABEL_FROM) / (1 - LABEL_FROM));
    return { opacity: t, transform: [{ translateX: LABEL_SLIDE * (1 - t) }] };
  });
  return (
    <Press to={0.97} accessibilityRole="button" accessibilityLabel={`${action.title}. ${action.subtitle}`} onPress={onPress} style={styles.row}>
      <Animated.View style={[styles.rowText, textStyle]}>
        <Text style={styles.title} numberOfLines={1}>{action.title}</Text>
        <Text style={styles.sub} numberOfLines={1}>{action.subtitle}</Text>
      </Animated.View>
      <Animated.View style={[styles.slot, { width: slot, height: slot }, diskStyle]}>
        <View style={styles.iconDisk}>
          <Icon n={action.icon} s={20} c={paper.color.icon} />
        </View>
      </Animated.View>
    </Press>
  );
}

const styles = StyleSheet.create({
  list: { position: 'absolute', alignItems: 'flex-end', gap: ROW_GAP },
  row: { height: ROW_H, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 14 },
  rowText: { flexShrink: 1, alignItems: 'flex-end', gap: 2 },
  title: { color: paper.color.textPrimary, fontSize: 20, lineHeight: 24, fontWeight: '700', letterSpacing: -0.2 },
  sub: { color: paper.color.textSecondary, fontSize: 13, lineHeight: 16 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  // No `flex` here: in React Native `flex: 1` also sets flexBasis 0, which overrides the slot's width.
  slot: { flexShrink: 0, alignItems: 'center', justifyContent: 'center' },
  iconDisk: {
    alignItems: 'center', justifyContent: 'center', width: DISK, height: DISK, borderRadius: DISK / 2, backgroundColor: paper.color.surfaceSolid,
    borderWidth: StyleSheet.hairlineWidth, borderColor: paper.color.surfaceChip,
  },
  disk: { position: 'absolute', backgroundColor: paper.color.surfaceSolid, borderWidth: StyleSheet.hairlineWidth, borderColor: paper.color.surfaceChip },
  pill: { position: 'absolute', overflow: 'hidden', backgroundColor: paper.color.fabFill },
  glyph: { position: 'absolute', left: GLYPH_LEFT },
  labelBox: { position: 'absolute', left: LABEL_LEFT, top: 0, bottom: 0, width: 240, justifyContent: 'center', alignItems: 'flex-start' },
  pillLabel: { color: paper.color.bg, fontSize: 17, lineHeight: 22, fontWeight: '800', letterSpacing: -0.17 },
});
