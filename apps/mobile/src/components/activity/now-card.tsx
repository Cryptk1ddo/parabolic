import { StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import type { FactorKey } from '@parabolic/scheduler';
import { Press } from '@/components/press';
import { Icon } from '@/design/primitives';
import { paper } from '@/design/paper-tokens';
import { haptic } from '@/design/motion';
import type { Chip, HeroWindow } from '@/state/activity-day';
import type { WhyLine } from '@/state/next-actions';

export const FACTOR_TONE: Record<FactorKey, string> = {
  energy_match: paper.color.path, time_fit: paper.color.accentCobalt, urgency: paper.color.accentYellow, strategic: paper.color.accentViolet,
  unblocks: paper.color.accentIndigo, completion: paper.color.path, switching: paper.color.textTertiary,
};

/** The window bar: the task's share filled, the rest dashed, the event that ends it as a post. */
export function WindowBar({ win, tone }: { win: HeroWindow; tone: string }) {
  if (win.fill == null) return null;
  return (
    <View style={{ gap: 8 }} accessible accessibilityLabel={`${win.left}. ${win.right}.`}>
      <View style={styles.bar}>
        {win.fill > 0 && <View style={[styles.fill, { flex: win.fill, backgroundColor: tone }]} />}
        {win.fill < 1 && <View style={[styles.spare, { flex: 1 - win.fill }]} />}
        <View style={styles.post} />
      </View>
      <View style={styles.labels}>
        <Text style={styles.label} numberOfLines={1}>{win.left}</Text>
        <Text style={[styles.label, { flexShrink: 1, textAlign: 'right' }]} numberOfLines={1}>{win.right}</Text>
      </View>
    </View>
  );
}

/**
 * The one thing to do now, inside its real window. The reason is always shown (rule 5); "Why first" adds every reason
 * with how much it counted. Done and Later live on the card, not behind the reasons.
 */
export function NowCard(p: {
  win: HeroWindow; title: string; meta: string; reason: string; chips: Chip[]; lines: WhyLine[]; weights: number[];
  why: boolean; onWhy: () => void; onOpen: () => void; onStart: (at: { x: number; y: number }) => void; onDone: () => void; onLater: () => void; startLabel: string;
}) {
  return (
    <View style={styles.card}>
      <View style={{ gap: 6 }}>
        <View style={styles.eyebrowRow}>
          <Text style={styles.eyebrow} numberOfLines={1}>{p.win.eyebrow}</Text>
          <Press to={0.94} accessibilityRole="button" accessibilityState={{ expanded: p.why }} accessibilityLabel={p.why ? 'Hide why' : 'Why this is first'}
            hitSlop={12} onPress={() => { haptic.tick(); p.onWhy(); }} style={styles.whyBtn}>
            <Text style={styles.whyText}>{p.why ? 'Hide why' : 'Why first'}</Text>
            <View style={{ transform: [{ rotate: p.why ? '90deg' : '0deg' }] }}><Icon n="right" s={11} c={paper.color.textSecondary} w={2.6} /></View>
          </Press>
        </View>
        <Press to={0.98} accessibilityRole="button" accessibilityLabel={`${p.title}. ${p.meta}. Open details.`} onPress={() => { haptic.tap(); p.onOpen(); }}>
          <Text style={styles.title}>{p.title}</Text>
        </Press>
        <Text style={styles.meta}>{p.meta}</Text>
      </View>

      <WindowBar win={p.win} tone={paper.color.accentCobalt} />

      <View style={{ gap: 10 }}>
        <Text style={styles.reason}>{p.reason}</Text>
        {p.why ? (
          <Animated.View entering={FadeIn.duration(160)} exiting={FadeOut.duration(100)}>
            {p.lines.map((l, i) => (
              <View key={l.key} style={styles.whyRow} accessible accessibilityLabel={`${l.title}. ${l.detail}`}>
                <View style={[styles.dot, { backgroundColor: FACTOR_TONE[l.key] }]} />
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={styles.whyTitle}>{l.title}</Text>
                  <Text style={styles.whyDetail}>{l.detail}</Text>
                </View>
                <View style={styles.weight}><View style={[styles.weightFill, { width: `${Math.round((p.weights[i] ?? 0) * 100)}%`, backgroundColor: FACTOR_TONE[l.key] }]} /></View>
              </View>
            ))}
            <Text style={styles.foot}>Bars show how much each reason counted. Nothing changes your plan until you approve it.</Text>
          </Animated.View>
        ) : p.chips.length > 0 && (
          <View style={styles.chips}>
            {p.chips.map(c => (
              <View key={c.key} style={styles.chip}>
                <View style={[styles.chipDot, { backgroundColor: FACTOR_TONE[c.key] }]} />
                <Text style={styles.chipText}>{c.label}</Text>
              </View>
            ))}
          </View>
        )}
      </View>

      <View style={styles.actions}>
        <Press to={0.96} accessibilityRole="button" accessibilityLabel={p.startLabel} onPress={e => { haptic.tap(); p.onStart({ x: e.nativeEvent.pageX, y: e.nativeEvent.pageY }); }} style={styles.start}>
          <Icon n="play" s={13} c={paper.color.bg} />
          <Text style={styles.startText} numberOfLines={1}>{p.startLabel}</Text>
        </Press>
        <Press to={0.92} accessibilityRole="button" accessibilityLabel={`Mark ${p.title} done`} onPress={() => { haptic.success(); p.onDone(); }} style={styles.round}>
          <Icon n="check" s={20} c={paper.color.path} w={2.6} />
        </Press>
        <Press to={0.92} accessibilityRole="button" accessibilityLabel="Later: ask again in an hour" onPress={() => { haptic.tick(); p.onLater(); }} style={styles.round}>
          <Icon n="clock" s={20} c={paper.color.textPrimary} w={2.2} />
        </Press>
      </View>
    </View>
  );
}

/** The card when nothing ranked fits: says so, says why, and names what comes next. */
export function NothingFitsCard({ win, title, sub, reason, tone }: { win: HeroWindow; title: string; sub: string; reason: string; tone: string }) {
  return (
    <View style={[styles.card, { borderColor: `${tone}40` }]}>
      <View style={{ gap: 6 }}>
        <Text style={[styles.eyebrow, { color: tone }]}>{win.eyebrow}</Text>
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.meta}>{sub}</Text>
      </View>
      {win.fill != null && <WindowBar win={{ ...win, fill: 0 }} tone={tone} />}
      <Text style={styles.reason}>{reason}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { padding: 20, gap: 16, borderRadius: 20, backgroundColor: '#0B1526', borderWidth: 1, borderColor: '#38A8FF33' },
  eyebrowRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  eyebrow: { flexShrink: 1, color: paper.color.accentCobalt, ...paper.type.label },
  whyBtn: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  whyText: { color: paper.color.textSecondary, ...paper.type.label },
  title: { color: paper.color.textPrimary, fontSize: 36, lineHeight: 40, fontWeight: '800', letterSpacing: -1 },
  meta: { color: paper.color.textSecondary, fontSize: 15, lineHeight: 21 },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 3, height: 20 },
  fill: { height: 12, borderRadius: 4 },
  spare: { height: 12, borderRadius: 4, backgroundColor: '#DCE8FF14', borderWidth: 1, borderColor: '#DCE8FF33', borderStyle: 'dashed' },
  post: { width: 4, height: 20, borderRadius: 2, backgroundColor: paper.color.accentIndigo },
  labels: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  label: { color: paper.color.textSecondary, fontSize: 13, lineHeight: 16, fontVariant: ['tabular-nums'] },
  reason: { color: paper.color.textPrimary, fontSize: 17, lineHeight: 24 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 28, paddingHorizontal: 10, borderRadius: 999, backgroundColor: paper.color.surfaceChip },
  chipDot: { width: 6, height: 6, borderRadius: 3 },
  chipText: { color: paper.color.textPrimary, fontSize: 13, fontWeight: '700' },
  whyRow: { flexDirection: 'row', gap: 12, paddingVertical: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: paper.color.hairline },
  dot: { width: 8, height: 8, borderRadius: 4, marginTop: 7 },
  whyTitle: { color: paper.color.textPrimary, fontSize: 15, lineHeight: 21, fontWeight: '700' },
  whyDetail: { color: paper.color.textSecondary, fontSize: 13, lineHeight: 18 },
  weight: { width: 48, height: 6, marginTop: 8, borderRadius: 3, backgroundColor: '#DCE8FF14', overflow: 'hidden' },
  weightFill: { height: 6, borderRadius: 3 },
  foot: { paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: paper.color.hairline, color: paper.color.textTertiary, fontSize: 13, lineHeight: 18 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: 4 },
  start: { flex: 1, height: 52, borderRadius: 999, backgroundColor: paper.color.fabFill, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 16 },
  startText: { color: paper.color.bg, fontSize: 15, fontWeight: '800' },
  round: { width: 52, height: 52, borderRadius: 999, backgroundColor: paper.color.surfaceChip, alignItems: 'center', justifyContent: 'center' },
});
