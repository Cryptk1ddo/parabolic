import { useEffect, useRef, useState } from 'react';
import { Modal, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import Animated, { Extrapolation, interpolate, useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import { scheduleOnRN } from 'react-native-worklets';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { dayDiff, formatDuration, formatHM, WEEKDAY_SHORT, toWall, type Instant } from '@parabolic/shared';
import { tapPoint, type Point } from '@/components/focus/open';
import { Press } from '@/components/press';
import { Icon } from '@/design/primitives';
import { haptic, spring } from '@/design/motion';
import { paper } from '@/design/paper-tokens';
import type { ReviewItem } from '@/state/review';
import { TONE } from './review-row';

const HEADS: Record<ReviewItem['tone'], string> = { move: 'Suggested move', later: 'Move to tomorrow', start: 'Start now' };

function dayWord(t: Instant, now: Instant, tz: string) {
  const d = dayDiff(now, t, tz);
  return d === 0 ? 'Today' : d === 1 ? 'Tomorrow' : WEEKDAY_SHORT[toWall(t, tz).weekday] ?? '';
}

/**
 * One suggestion at a time, full screen (Paper: "Round 6 / Review pull · 4 Review card"). It grows out of its circle
 * in the row and shrinks back into it. Nothing changes until Approve; the reason is always on the card. The edges step
 * through the queue; there is no timer.
 */
export function ReviewCard({ items, index, origin, now, tz, onIndex, onDecide, onClose }: {
  items: ReviewItem[]; index: number | null;
  /** Window centre of item i's circle, where the card grows from and returns to. */
  origin(i: number): { x: number; y: number };
  now: Instant; tz: string;
  onIndex(i: number): void;
  /** Applies the decision. Returns false when it could not be applied (the slot is taken now). */
  /** `at` is where Start or Approve was tapped, so Focus can open from it. */
  onDecide(item: ReviewItem, decision: 'approved' | 'dismissed', at?: Point): boolean;
  onClose(): void;
}) {
  const { width: W, height: H } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const t = useSharedValue(0);
  const drag = useSharedValue(0);
  const closing = useRef(false);
  // The last item shown, so the card can shrink back into its circle after `index` has gone null.
  const [shown, setShown] = useState(0);
  if (index != null && index !== shown) setShown(index);
  const visible = index != null;
  const i = index ?? shown;
  const o = origin(i);

  useEffect(() => {
    if (!visible) return;
    closing.current = false;
    drag.set(0);
    t.set(0);
    t.set(withSpring(1, spring.surface));
  }, [visible, t, drag]);

  const close = () => {
    if (closing.current) return;
    closing.current = true;
    drag.set(withSpring(0, spring.settle));
    t.set(withSpring(0, { ...spring.surface, overshootClamping: true }, done => { if (done) scheduleOnRN(onClose); }));
  };
  // The queue shrinks as suggestions are decided; once it is empty the card goes home.
  useEffect(() => { if (visible && i >= items.length) close(); });

  const left = 16;
  const top = insets.top + 8;
  const cw = W - 32;
  const ch = H - top - insets.bottom - 16;
  const card = useAnimatedStyle(() => {
    const v = t.get();
    const d = drag.get();
    const s = 60;
    return {
      left: interpolate(v, [0, 1], [o.x - s / 2, left]),
      top: interpolate(v, [0, 1], [o.y - s / 2, top]),
      width: interpolate(v, [0, 1], [s, cw]),
      height: interpolate(v, [0, 1], [s, ch]),
      borderRadius: interpolate(v, [0, 1], [s / 2, 30], Extrapolation.CLAMP),
      transform: [{ translateY: d }, { scale: 1 - Math.min(0.1, d / 2000) }],
    };
  });
  const content = useAnimatedStyle(() => ({ opacity: interpolate(t.get(), [0.45, 1], [0, 1], Extrapolation.CLAMP) }));
  const scrim = useAnimatedStyle(() => ({ opacity: t.get() * (1 - Math.min(0.6, drag.get() / 400)) }));

  const pan = usePanGesture({
    activeOffsetY: 12,
    failOffsetX: [-14, 14],
    onUpdate: e => { 'worklet'; drag.set(Math.max(0, e.translationY)); },
    onDeactivate: e => {
      'worklet';
      if (drag.get() > 120 || e.velocityY > 800) scheduleOnRN(close);
      else drag.set(withSpring(0, spring.settle));
    },
  });

  const item = items[Math.min(i, items.length - 1)];
  const next = items[i + 1];
  const step = (d: number) => {
    const n = i + d;
    if (n < 0 || n >= items.length) return;
    haptic.tick();
    onIndex(n);
  };
  const decide = (decision: 'approved' | 'dismissed', at?: Point) => {
    if (!item || !onDecide(item, decision, at)) return;
    if (items.length <= 1) close();
  };

  const start = item?.rec.proposedStart;
  const startsNow = item?.tone === 'start' && (start == null || start <= now + 60_000);
  const was = item?.tone === 'start' ? undefined : item?.task.scheduledAt;
  const tone = item ? TONE[item.tone] : TONE.move;

  return (
    <Modal visible={visible} transparent animationType="none" statusBarTranslucent navigationBarTranslucent onRequestClose={close}>
      <Animated.View style={[StyleSheet.absoluteFill, styles.scrim, scrim]} />
      <GestureDetector gesture={pan}>
        <Animated.View style={[styles.card, { borderColor: tone.ring }, card]} accessibilityViewIsModal>
          {item && (
            <Animated.View style={[{ width: cw, height: ch }, styles.body, content]}>
              <View style={styles.progress}>
                {items.map((it, n) => <View key={it.rec.id} style={[styles.seg, { backgroundColor: n === i ? tone.ring : paper.color.surfaceSelected }]} />)}
              </View>

              <View style={styles.head}>
                <View style={[styles.mini, { borderColor: tone.ring }]}><View style={[styles.miniDisk, { backgroundColor: tone.fill }]} /></View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.headTitle}>{HEADS[item.tone]}</Text>
                  <Text style={styles.headSub}>{i + 1} of {items.length} to review</Text>
                </View>
                <Press to={0.94} accessibilityRole="button" accessibilityLabel="Close review" onPress={() => { haptic.tap(); close(); }} style={styles.close}>
                  <Icon n="x" s={16} c={paper.color.textPrimary} w={2.2} />
                </Press>
              </View>

              <View style={styles.proposal}>
                <Text style={styles.task}>{item.task.title}</Text>
                <View style={styles.times}>
                  {was != null && <Text style={styles.was}>{formatHM(was, tz)}</Text>}
                  {was != null && start != null && <Icon n="send" s={22} c={tone.ring} w={2.4} />}
                  <Text style={styles.now} accessibilityLabel={startsNow || start == null ? 'Now' : `New time ${formatHM(start, tz)}`}>{startsNow || start == null ? 'Now' : formatHM(start, tz)}</Text>
                </View>
                <Text style={styles.meta}>{item.tone === 'start' ? `${formatDuration(item.task.estimateMin)} of focus${startsNow || start == null ? '' : `, ${dayWord(start, now, tz).toLowerCase()} at ${formatHM(start, tz)}`}` : start != null ? `${dayWord(start, now, tz)} · still ${formatDuration(item.task.estimateMin)}` : formatDuration(item.task.estimateMin)}</Text>
              </View>

              <View style={styles.why}>
                <Text style={styles.whyTitle}>Why this, why now?</Text>
                <Text style={styles.whyText}>{item.rec.reason}</Text>
              </View>

              <View style={{ flex: 1 }}>
                {/* The edges step through the queue, like stories, but nothing advances on its own. */}
                <Press to={1} accessibilityRole="button" accessibilityLabel="Previous suggestion" disabled={i === 0} onPress={() => step(-1)} style={[styles.edge, { left: -20 }]} />
                <Press to={1} accessibilityRole="button" accessibilityLabel="Next suggestion" disabled={!next} onPress={() => step(1)} style={[styles.edge, { right: -20 }]} />
              </View>

              {next && (
                <Press to={0.98} accessibilityRole="button" accessibilityLabel={`Up next: ${next.task.title}`} onPress={() => step(1)} style={styles.upNext}>
                  <View style={[styles.mini, { borderColor: TONE[next.tone].ring, width: 32, height: 32 }]}><View style={[styles.miniDisk, { backgroundColor: TONE[next.tone].fill }]} /></View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.eyebrow}>UP NEXT</Text>
                    <Text style={styles.nextTitle} numberOfLines={1}>{next.task.title}</Text>
                  </View>
                  <Icon n="right" s={16} c={paper.color.textSecondary} w={2.2} />
                </Press>
              )}

              <View style={styles.actions}>
                <Press to={0.96} accessibilityRole="button" accessibilityLabel={`Not now: ${item.task.title}`} onPress={() => { haptic.tick(); decide('dismissed'); }} style={[styles.btn, styles.notNow]}>
                  <Text style={styles.notNowText}>Not now</Text>
                </Press>
                <Press to={0.96} accessibilityRole="button" accessibilityLabel={`${item.tone === 'start' ? 'Start focus' : 'Approve move'}: ${item.task.title}`} onPress={e => decide('approved', tapPoint(e))} style={[styles.btn, styles.approve]}>
                  <Text style={styles.approveText}>{item.tone === 'start' ? 'Start focus' : 'Approve move'}</Text>
                </Press>
              </View>
              <Text style={styles.hint}>Tap the edges to step through. Swipe down to close.</Text>
            </Animated.View>
          )}
        </Animated.View>
      </GestureDetector>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: { backgroundColor: paper.color.bg },
  card: { position: 'absolute', overflow: 'hidden', backgroundColor: paper.color.menu, borderWidth: StyleSheet.hairlineWidth },
  body: { paddingHorizontal: 20, paddingTop: 14, paddingBottom: 18 },
  progress: { flexDirection: 'row', gap: 4 },
  seg: { flex: 1, height: 3, borderRadius: 2 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingTop: 14 },
  mini: { width: 36, height: 36, borderRadius: 999, borderWidth: 2, padding: 2 },
  miniDisk: { flex: 1, borderRadius: 999 },
  headTitle: { color: paper.color.textPrimary, fontSize: 15, lineHeight: 18, fontWeight: '700' },
  headSub: { color: paper.color.textSecondary, fontSize: 13, lineHeight: 16 },
  close: { width: 44, height: 44, borderRadius: 999, backgroundColor: paper.color.surfaceChip, alignItems: 'center', justifyContent: 'center' },
  proposal: { paddingTop: 44, gap: 6 },
  task: { color: paper.color.textSecondary, fontSize: 17, lineHeight: 22 },
  times: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  was: { color: paper.color.dayMuted, fontSize: 30, lineHeight: 36, fontWeight: '700', letterSpacing: -0.9, textDecorationLine: 'line-through', fontVariant: ['tabular-nums'] },
  now: { color: paper.color.textPrimary, fontSize: 48, lineHeight: 52, fontWeight: '800', letterSpacing: -1.92, fontVariant: ['tabular-nums'] },
  meta: { color: paper.color.textSecondary, fontSize: 15, lineHeight: 22 },
  why: { marginTop: 28, padding: 16, gap: 6, borderRadius: 16, backgroundColor: paper.color.intelFill, borderWidth: 1, borderColor: paper.color.intelLine },
  whyTitle: { color: paper.color.accentCobalt, fontSize: 13, lineHeight: 16, fontWeight: '700' },
  whyText: { color: paper.color.textPrimary, fontSize: 15, lineHeight: 22 },
  edge: { position: 'absolute', top: 0, bottom: 0, width: 64 },
  upNext: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: paper.color.surfaceChip, marginBottom: 14 },
  eyebrow: { color: paper.color.textTertiary, fontSize: 11, lineHeight: 14, fontWeight: '700', letterSpacing: 0.88 },
  nextTitle: { color: paper.color.textPrimary, fontSize: 15, lineHeight: 20, fontWeight: '700' },
  actions: { flexDirection: 'row', gap: 10 },
  btn: { height: 52, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  notNow: { flex: 1, backgroundColor: paper.color.surfaceChip },
  notNowText: { color: paper.color.textPrimary, fontSize: 17, fontWeight: '700' },
  approve: { flex: 1.4, backgroundColor: paper.color.fabFill },
  approveText: { color: paper.color.bg, fontSize: 17, fontWeight: '800' },
  hint: { color: paper.color.textTertiary, fontSize: 13, lineHeight: 16, textAlign: 'center', marginTop: 14 },
});
