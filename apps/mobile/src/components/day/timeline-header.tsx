import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { useAnimatedReaction, useAnimatedStyle, useSharedValue, withSpring, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import type { Instant } from '@parabolic/shared';
import { Press } from '@/components/press';
import { FlowNumber, FlowText } from '@/components/flow-number';
import { Icon } from '@/design/primitives';
import { paper } from '@/design/paper-tokens';
import { haptic, spring } from '@/design/motion';

/** Space the header takes below the status bar, so content can start under it. */
export const HEADER_HEIGHT = 8 + 44 + 12 + 34 + 12;

/**
 * Timeline header: readiness badge, title, avatar, then a row of chips: the view dropdown,
 * what is open, the energy toggle (day view only) and the previous / next arrows.
 */
export function TimelineHeader({ top, big, small, titles, heading, titleDay, readiness, viewLabel, menuOpen, summary, energy, onEnergy, onMenu, onPrev, onNext, onReadiness, onProfile }: {
  /** `big` and `small` are the title in words, for the screen reader. What is drawn comes from `titles`. */
  top: number; big: string; small: string;
  /** Every title a swipe can reach from here, each with the days it stands for; `heading` picks one on the UI thread, `titleDay` when it names none. */
  titles: HeaderTitle[]; heading: SharedValue<Instant>; titleDay: Instant;
  readiness: number; viewLabel: string; menuOpen: boolean; summary: string;
  energy: boolean | null; onEnergy(): void; onMenu(): void; onPrev(): void; onNext(): void; onReadiness(): void; onProfile(): void;
}) {
  return (
    <View style={[styles.wrap, { paddingTop: top + 8 }]}>
      <View style={styles.row}>
        <Press accessibilityRole="button" accessibilityLabel={`Readiness ${Math.round(readiness)} of 100. Open insights.`} hitSlop={4}
          onPress={() => { haptic.tap(); onReadiness(); }} style={[styles.badge]}>
          <FlowNumber value={Math.round(readiness)} style={styles.badgeText} />
        </Press>
        <View style={styles.titles} accessible accessibilityRole="header" accessibilityLabel={`${big} ${small}`}>
          <TitleFlow titles={titles} heading={heading} titleDay={titleDay} />
        </View>
        <Press accessibilityRole="button" accessibilityLabel="You" onPress={() => { haptic.tap(); onProfile(); }}
          style={[styles.avatar]}>
          <Text style={styles.avatarText}>D</Text>
        </Press>
      </View>

      <View style={styles.chips}>
        <Press accessibilityRole="button" accessibilityLabel={`View: ${viewLabel}`} accessibilityState={{ expanded: menuOpen }} hitSlop={6}
          onPress={() => { haptic.tick(); onMenu(); }} style={[styles.chip, menuOpen && styles.chipOpen]}>
          <Text style={styles.chipStrong}>{viewLabel}</Text>
          <Chevron open={menuOpen} />
        </Press>
        <View style={styles.chip} accessible accessibilityLabel={summary}><Text style={styles.chipText}>{summary}</Text></View>
        {energy != null && (
          <Press accessibilityRole="switch" accessibilityState={{ checked: energy }} accessibilityLabel="Energy curve" hitSlop={6}
            onPress={() => { haptic.tick(); onEnergy(); }} style={[styles.chip, energy && styles.chipOn]}>
            <Icon n="pulse" s={14} c={energy ? paper.color.textPrimary : paper.color.textSecondary} />
            <Text style={[styles.chipText, energy && { color: paper.color.accentCobalt }]}>Energy</Text>
          </Press>
        )}
        <View style={{ flex: 1 }} />
        <Press accessibilityRole="button" accessibilityLabel="Previous" hitSlop={5} onPress={() => { haptic.tick(); onPrev(); }}
          style={[styles.arrow]}><Icon n="left" s={14} c={paper.color.icon} /></Press>
        <Press accessibilityRole="button" accessibilityLabel="Next" hitSlop={5} onPress={() => { haptic.tick(); onNext(); }}
          style={[styles.arrow]}><Icon n="right" s={14} c={paper.color.icon} /></Press>
      </View>
    </View>
  );
}

export interface HeaderTitle { key: string; big: string; small: string; days: Instant[] }

/**
 * The visible title, in one place so its digits can roll (the explore demo's NumberFlow) when the day changes.
 * `heading` still updates on the UI thread at the swipe release; we copy it to React on the next frame so the
 * roll can start. Stacked opacity titles could change on that same UI-thread frame, but they could not roll.
 */
function TitleFlow({ titles, heading, titleDay }: { titles: HeaderTitle[]; heading: SharedValue<Instant>; titleDay: Instant }) {
  const [head, setHead] = useState(titleDay);
  useAnimatedReaction(() => heading.get(), (h, prev) => { if (h !== prev) scheduleOnRN(setHead, h); });
  const cur = titles.find(t => t.days.includes(head)) ?? titles.find(t => t.days.includes(titleDay)) ?? titles[0];
  if (!cur) return null;
  return (
    <View style={styles.title} importantForAccessibility="no">
      <FlowText value={cur.big} style={styles.big} />
      <FlowText value={cur.small} style={styles.small} />
    </View>
  );
}

/** The dropdown arrow turns over with the menu instead of snapping. */
function Chevron({ open }: { open: boolean }) {
  const r = useSharedValue(0);
  useEffect(() => { r.set(withSpring(open ? 1 : 0, spring.snappy)); }, [open, r]);
  const style = useAnimatedStyle(() => ({ transform: [{ rotate: `${r.get() * 180}deg` }] }));
  return <Animated.View style={style}><Icon n="down" s={12} w={2.6} /></Animated.View>;
}

const styles = StyleSheet.create({
  // Opaque: the grid scrolls under it, and nothing may show through.
  wrap: { position: 'absolute', left: 0, right: 0, top: 0, paddingHorizontal: 16, paddingBottom: 12, gap: 12, zIndex: 5, backgroundColor: paper.color.bg, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: paper.color.surfaceChip },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, height: 44 },
  badge: { width: 36, height: 36, borderRadius: 999, backgroundColor: paper.color.surfaceBadge, alignItems: 'center', justifyContent: 'center' },
  badgeText: { color: paper.color.textPrimary, fontSize: 15, fontWeight: '700', fontVariant: ['tabular-nums'] },
  // As tall as the big figure's line, so the stacked titles sit where a single one did.
  titles: { flex: 1, height: 52 },
  title: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  big: { color: paper.color.textPrimary, fontSize: 48, lineHeight: 52, fontWeight: '800', letterSpacing: -1.92 },
  small: { color: paper.color.textSecondary, fontSize: 22, lineHeight: 28, fontWeight: '700', letterSpacing: -0.4 },
  avatar: { width: 42, height: 42, borderRadius: 999, backgroundColor: paper.color.surfaceGlassStrong, borderWidth: 1, borderColor: paper.color.surfaceChip, alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: paper.color.textPrimary, fontSize: 20, fontWeight: '700' },
  chips: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 34 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 34, paddingHorizontal: 12, borderRadius: 999, backgroundColor: paper.color.surfaceChip },
  chipOpen: { backgroundColor: paper.color.surfaceSelected },
  chipOn: { backgroundColor: paper.color.intelFill, borderWidth: 1, borderColor: paper.color.intelLine },
  chipStrong: { color: paper.color.textPrimary, fontSize: 15, fontWeight: '700' },
  chipText: { color: paper.color.textPrimary, fontSize: 13, fontWeight: '700' },
  arrow: { width: 34, height: 34, borderRadius: 999, backgroundColor: paper.color.surfaceGlassStrong, alignItems: 'center', justifyContent: 'center' },
});
