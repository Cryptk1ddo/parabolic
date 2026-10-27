import { memo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { interpolate, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import { scheduleOnRN } from 'react-native-worklets';
import { HOUR, formatDeadline, formatDuration } from '@parabolic/shared';
import type { RankedTask } from '@parabolic/scheduler';
import { DemandBars, Icon, T } from '@/design/primitives';
import { SWIPE_COMMIT, SWIPE_VELOCITY, haptic, spring } from '@/design/motion';
import { paper } from '@/design/paper-tokens';
import { font, projectHue, space } from '@/design/tokens';

export interface ActionCardProps {
  item: RankedTask;
  isTop: boolean;
  projectName: string;
  projectGoal: string;
  now: number;
  timeZone: string;
  /** Available height decides how much detail fits without clipping. */
  height: number;
  onStart(): void;
  onComplete(): void;
  onSnooze(): void;
  onSkip(): void;
  onOpen(): void;
  onLater(): void;
}

const priorityOf = (importance: number, urgency: number) => {
  const p = Math.max(importance, urgency);
  return p >= 85 ? 'High' : p >= 65 ? 'Medium' : 'Low';
};
const demandLabel = { low: 'Light', medium: 'Moderate', high: 'Deep focus' } as const;
const demandLevel = { low: 1, medium: 2, high: 3 } as const;

const c = paper.color;
const cyan = paper.aurora.colors[0];
/** Paper's caps label: SF, semibold, open tracking. Replaces the mono eyebrow on this card. */
const caps = { fontFamily: font.sans, fontSize: 12, lineHeight: 16, fontWeight: '700', letterSpacing: 1 } as const;

/**
 * Swipe right completes, swipe left asks "not now". The pan only activates on
 * clear horizontal movement and fails on vertical movement, so it never fights
 * the vertical pager.
 */
function ActionCardImpl(p: ActionCardProps) {
  const t = p.item.task;
  const x = useSharedValue(0);
  const roomy = p.height >= 600;
  const tight = p.height < 520;

  const pan = usePanGesture({
    activeOffsetX: [-18, 18],
    failOffsetY: [-12, 12],
    onUpdate: e => {
      'worklet';
      x.value = e.translationX;
    },
    onDeactivate: e => {
      'worklet';
      if (e.translationX > SWIPE_COMMIT || e.velocityX > SWIPE_VELOCITY) {
        x.value = withTiming(520, { duration: 180 }, done => {
          if (done) scheduleOnRN(p.onComplete);
        });
      } else if (e.translationX < -SWIPE_COMMIT || e.velocityX < -SWIPE_VELOCITY) {
        x.value = withSpring(0, spring.settle);
        scheduleOnRN(p.onLater);
      } else {
        x.value = withSpring(0, spring.settle);
      }
    },
  });

  const cardStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: x.value }, { rotate: `${interpolate(x.value, [-240, 240], [-3.5, 3.5])}deg` }],
  }));
  const doneStyle = useAnimatedStyle(() => ({ opacity: interpolate(x.value, [20, SWIPE_COMMIT], [0, 1], 'clamp') }));
  const laterStyle = useAnimatedStyle(() => ({ opacity: interpolate(x.value, [-SWIPE_COMMIT, -20], [1, 0], 'clamp') }));

  const urgent = t.deadline != null && t.deadline - p.now < 6 * HOUR;
  const prio = priorityOf(t.importance, t.urgency);
  const high = prio === 'High';
  const hue = projectHue[t.projectId] ?? c.textPrimary;
  const titleType = tight ? { fontSize: 23, lineHeight: 26, letterSpacing: -0.5 } : roomy ? paper.type.headline : paper.type.title;

  return (
    <View style={styles.wrap}>
      <View style={styles.under} pointerEvents="none">
        <Animated.View style={[styles.underItem, doneStyle]}>
          <Icon n="check" s={22} c={c.path} />
          <T v="eyebrow" c={c.path} style={caps}>Complete</T>
        </Animated.View>
        <Animated.View style={[styles.underItem, laterStyle]}>
          <T v="eyebrow" c={c.accentYellow} style={caps}>Not now</T>
          <Icon n="clock" s={22} c={c.accentYellow} />
        </Animated.View>
      </View>
      <GestureDetector gesture={pan}>
        <Animated.View style={[styles.card, tight && styles.cardTight, cardStyle]}>
          <Pressable accessibilityRole="button" accessibilityLabel={`${t.title}. Open details.`} accessibilityHint="Swipe right to complete, left for later"
            onPress={p.onOpen} onLongPress={() => { haptic.firm(); p.onOpen(); }} style={{ gap: tight ? 9 : 12, flexShrink: 1 }}>
            <View style={styles.top}>
              <View style={styles.proj}>
                <View style={[styles.dot, { backgroundColor: hue }]} />
                <T v="eyebrow" c={c.textSecondary} numberOfLines={1} style={caps}>{p.projectName}</T>
              </View>
              <View style={[styles.prio, high && styles.prioHigh]}>
                {high && <View style={styles.prioDot} />}
                <T v="caption" c={high ? c.accentYellow : c.textSecondary} style={{ fontFamily: font.sans, fontSize: paper.type.caption.fontSize, fontWeight: '700' }}>
                  {p.isTop ? 'Top pick · ' : ''}{prio} priority
                </T>
              </View>
            </View>
            <T v="title" c={c.textPrimary} style={{ fontFamily: font.sans, ...titleType }}>{t.title}</T>
            {roomy && t.description ? (
              <T v="callout" c={c.textSecondary} numberOfLines={2} style={{ fontFamily: font.sans, fontSize: paper.type.label.fontSize, lineHeight: 20 }}>{t.description}</T>
            ) : null}
            <View style={styles.meta}>
              <Meta label="Time"><Icon n="clock" s={13} c={c.textSecondary} /><T v="callout" c={c.textPrimary} style={styles.metaText}>{formatDuration(t.estimateMin)}</T></Meta>
              <Meta label="Demand"><DemandBars level={demandLevel[t.demand]} /><T v="callout" c={c.textPrimary} numberOfLines={1} style={styles.metaText}>{demandLabel[t.demand]}</T></Meta>
              <Meta label="Due">
                <Icon n="flag" s={13} c={urgent ? c.accentYellow : c.textSecondary} />
                <T v="callout" c={urgent ? c.accentYellow : c.textPrimary} numberOfLines={1} style={styles.metaText}>{t.deadline != null ? formatDeadline(t.deadline, p.now, p.timeZone) : 'None'}</T>
              </Meta>
            </View>
            <View style={styles.first}>
              <T v="eyebrow" c={c.textTertiary} style={caps}>{t.status === 'in_progress' ? 'Pick up where you left off' : 'Start with'}</T>
              <T v="body" c={c.textPrimary} numberOfLines={2} style={styles.firstText}>{t.status === 'in_progress' && t.remaining ? t.remaining : t.firstStep}</T>
            </View>
            {!tight && (
              <View style={styles.contrib}>
                <Icon n="target" s={14} c={c.textTertiary} />
                <T v="caption" c={c.textSecondary} numberOfLines={roomy ? 2 : 1} style={{ flex: 1, fontFamily: font.sans, fontSize: paper.type.caption.fontSize, lineHeight: 17 }}>
                  <T v="caption" c={c.textPrimary} style={{ fontFamily: font.sans, fontSize: paper.type.caption.fontSize, fontWeight: '700' }}>{p.projectGoal}. </T>{t.contribution}
                </T>
              </View>
            )}
            <View style={styles.why} accessibilityLabel={`Why this, why now: ${p.item.reason}`}>
              <View style={styles.whyHead}>
                <T v="eyebrow" c={cyan} style={{ ...caps, fontWeight: '700', letterSpacing: 1.2 }}>Why this, why now?</T>
                <T v="mono" c={c.textSecondary}>{p.item.score}<T v="mono" c={c.textTertiary} style={{ fontSize: 10 }}>/100</T></T>
              </View>
              <T v="body" c={c.textPrimary} numberOfLines={roomy ? 5 : tight ? 3 : 4} style={styles.whyText}>{p.item.reason}</T>
            </View>
          </Pressable>
          <View style={styles.foot}>
            <Pressable accessibilityRole="button" accessibilityLabel={`Start focus on ${t.title}`} onPress={() => { haptic.firm(); p.onStart(); }}
              style={({ pressed }) => [styles.cta, pressed && { transform: [{ scale: 0.98 }], opacity: paper.opacity.pressed }]}>
              <Icon n="play" s={15} c={c.bg} />
              <T v="body" c={c.bg} style={styles.ctaLabel}>Start focus</T>
            </Pressable>
            <View style={styles.acts}>
              <Act icon="check" label="Done" onPress={p.onComplete} />
              <Act icon="clock" label="Snooze" onPress={p.onSnooze} />
              <Act icon="x" label="Skip" onPress={p.onSkip} />
              <Act icon="calendar" label="Later" onPress={p.onLater} />
              <Act icon="more" label="More" onPress={p.onOpen} />
            </View>
          </View>
        </Animated.View>
      </GestureDetector>
    </View>
  );
}
export const ActionCard = memo(ActionCardImpl);

function Meta({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <View style={styles.metaCell}>
      <T v="caption" c={c.textTertiary} style={{ fontFamily: font.sans, fontSize: paper.type.caption.fontSize, lineHeight: 15 }}>{label}</T>
      <View style={styles.metaVal}>{children}</View>
    </View>
  );
}

function Act({ icon, label, onPress }: { icon: string; label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={() => { haptic.tap(); onPress(); }} style={styles.act} hitSlop={4}>
      {({ pressed }) => (
        <>
          <View style={[styles.actIcon, pressed && { backgroundColor: c.surfaceSelected }]}><Icon n={icon} s={17} c={c.textPrimary} /></View>
          <T v="caption" c={c.textSecondary} style={{ fontFamily: font.sans, fontSize: 12 }}>{label}</T>
        </>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1 },
  under: { ...StyleSheet.absoluteFill, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 26 },
  underItem: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  card: {
    flex: 1, backgroundColor: c.surfaceGlass, borderRadius: paper.radius.xl, borderWidth: 1, borderColor: c.surfaceChip,
    paddingHorizontal: 20, paddingTop: 20, paddingBottom: 14, justifyContent: 'space-between', overflow: 'hidden',
  },
  cardTight: { paddingHorizontal: 16, paddingTop: 16 },
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
  proj: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 },
  dot: { width: 8, height: 8, borderRadius: 2 },
  prio: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 24, paddingHorizontal: 10, borderRadius: paper.radius.full, backgroundColor: c.surfaceChip },
  prioHigh: { backgroundColor: c.priorityFill },
  prioDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: c.accentYellow },
  meta: { flexDirection: 'row', gap: 8 },
  metaCell: { flex: 1, minWidth: 0, gap: 2, paddingVertical: 9, paddingHorizontal: 12, borderRadius: paper.radius.sm, backgroundColor: c.surfaceChip },
  metaVal: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  metaText: { fontFamily: font.sans, fontSize: paper.type.label.fontSize, lineHeight: 18, fontWeight: '700' },
  first: { borderLeftWidth: 2, borderLeftColor: cyan, paddingLeft: 12, gap: 3 },
  firstText: { fontFamily: font.sans, fontSize: paper.type.label.fontSize, lineHeight: 20, fontWeight: '700' },
  contrib: { flexDirection: 'row', gap: 8, alignItems: 'flex-start' },
  why: { backgroundColor: c.intelFill, borderRadius: paper.radius.md, borderWidth: 1, borderColor: c.intelLine, paddingVertical: 12, paddingHorizontal: 14, gap: 6 },
  whyHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  whyText: { fontFamily: font.sans, fontSize: paper.type.label.fontSize, lineHeight: 20, fontWeight: '400' },
  foot: { gap: 10, marginTop: space.md },
  cta: { height: 52, borderRadius: paper.radius.full, backgroundColor: c.textPrimary, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9 },
  ctaLabel: { fontFamily: font.sans, fontWeight: '700', letterSpacing: 0.9, textTransform: 'uppercase', fontSize: 15 },
  acts: { flexDirection: 'row', justifyContent: 'space-between' },
  act: { flex: 1, alignItems: 'center', gap: 3, minHeight: 44 },
  actIcon: { width: 34, height: 34, borderRadius: 17, backgroundColor: c.surfaceChip, alignItems: 'center', justifyContent: 'center' },
});
