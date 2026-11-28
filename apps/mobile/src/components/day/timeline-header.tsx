import { memo, useCallback, useEffect, useState, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { useAnimatedReaction, useAnimatedStyle, useSharedValue, withSpring, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import type { Instant } from '@parabolic/shared';
import { Press } from '@/components/press';
import { FlowNumber, FlowText } from '@/components/flow-number';
import { Icon } from '@/design/primitives';
import { paper } from '@/design/paper-tokens';
import { haptic, spring } from '@/design/motion';
import { useStore } from '@/state/store';

/** Height of the title row: tall enough for the 48 pt day figure and the month beside it. */
const TITLE_ROW = 52;
/** Space the header takes below the status bar, so content can start under it. */
export const HEADER_HEIGHT = 8 + TITLE_ROW + 12 + 34 + 12;

/** A lone calendar day ("19"), as opposed to a range ("20–22") or a month ("Oct"). */
function dayFigure(value: string): number | null {
  return /^[0-9]{1,2}$/.test(value) ? Number(value) : null;
}

export const SummaryChip = memo(function SummaryChip({ text }: { text: string }) {
  return <View style={styles.chip} accessible accessibilityLabel={text}><Text style={styles.chipText}>{text}</Text></View>;
});

/** Energy curve toggle isolated so flipping it re-renders only this chip and not the header or title. */
const EnergyToggleChip = memo(function EnergyToggleChip() {
  const energy = useStore(s => s.showEnergy);
  const onToggle = useCallback(() => {
    haptic.tick();
    const s = useStore.getState();
    s.setShowEnergy(!s.showEnergy);
  }, []);
  return (
    <Press accessibilityRole="switch" accessibilityState={{ checked: energy }} accessibilityLabel="Energy curve" hitSlop={6}
      onPress={onToggle} style={[styles.chip, energy && styles.chipOn]}>
      <Icon n="pulse" s={14} c={energy ? paper.color.textPrimary : paper.color.textSecondary} />
      <Text style={[styles.chipText, energy && { color: paper.color.accentCobalt }]}>Energy</Text>
    </Press>
  );
});

/**
 * Timeline header: title, the side-panel button, then a row of chips: the view dropdown,
 * what is open, the energy toggle (day view only) and the previous / next arrows.
 */
export const TimelineHeader = memo(function TimelineHeader({ top, big, small, titles, heading, titleDay, viewLabel, menuOpen, summary, showEnergyToggle, onMenu, onPrev, onNext, onSidePanel }: {
  /** `big` and `small` are the title in words, for the screen reader. What is drawn comes from `titles`. */
  top: number; big: string; small: string;
  /** Every title a swipe can reach from here, each with the days it stands for; `heading` picks one on the UI thread, `titleDay` when it names none. */
  titles: HeaderTitle[]; heading: SharedValue<Instant>; titleDay: Instant;
  viewLabel: string; menuOpen: boolean; summary: ReactNode;
  showEnergyToggle: boolean; onMenu(): void; onPrev(): void; onNext(): void; onSidePanel(): void;
}) {
  return (
    <View style={[styles.wrap, { paddingTop: top + 8 }]}>
      <View style={styles.row}>
        <View style={styles.titles} accessible accessibilityRole="header" accessibilityLabel={`${big} ${small}`}>
          <TitleFlow titles={titles} heading={heading} titleDay={titleDay} />
        </View>
        <Press accessibilityRole="button" accessibilityLabel="Open menu" onPress={() => { haptic.tap(); onSidePanel(); }}
          style={styles.menuBtn}>
          <Icon n="menu" s={22} c={paper.color.icon} />
        </Press>
      </View>

      <View style={styles.chips}>
        <Press accessibilityRole="button" accessibilityLabel={`View: ${viewLabel}`} accessibilityState={{ expanded: menuOpen }} hitSlop={6}
          onPress={() => { haptic.tick(); onMenu(); }} style={[styles.chip, menuOpen && styles.chipOpen]}>
          <Text style={styles.chipStrong}>{viewLabel}</Text>
          <Chevron open={menuOpen} />
        </Press>
        {typeof summary === 'string' ? <SummaryChip text={summary} /> : summary}
        {showEnergyToggle && <EnergyToggleChip />}
        <View style={{ flex: 1 }} />
        <Press accessibilityRole="button" accessibilityLabel="Previous" hitSlop={5} onPress={() => { haptic.tick(); onPrev(); }}
          style={[styles.arrow]}><Icon n="left" s={14} c={paper.color.icon} /></Press>
        <Press accessibilityRole="button" accessibilityLabel="Next" hitSlop={5} onPress={() => { haptic.tick(); onNext(); }}
          style={[styles.arrow]}><Icon n="right" s={14} c={paper.color.icon} /></Press>
      </View>
    </View>
  );
});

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
  const day = dayFigure(cur.big);
  return (
    <View style={styles.title} importantForAccessibility="no">
      {day != null
        ? <FlowNumber value={day} style={styles.big} containerStyle={styles.bigBox} />
        : <FlowText value={cur.big} style={styles.big} containerStyle={styles.bigBox} />}
      <FlowText value={cur.small} style={styles.small} containerStyle={styles.smallBox} />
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
  row: { flexDirection: 'row', alignItems: 'flex-end', gap: 12, height: TITLE_ROW },
  // In normal flow, not absolutely stacked: a 52 pt figure used to overflow the 44 pt row onto the month and chips.
  titles: { flex: 1, height: TITLE_ROW, justifyContent: 'flex-end', overflow: 'visible' },
  title: { flex: 1, flexDirection: 'row', alignItems: 'baseline', gap: 8, overflow: 'visible' },
  bigBox: { flexShrink: 0 },
  smallBox: { flexShrink: 0, flexWrap: 'nowrap' },
  big: { color: paper.color.textPrimary, fontSize: 48, lineHeight: 52, fontWeight: '800', letterSpacing: -1.92, fontVariant: ['tabular-nums'] },
  small: { color: paper.color.textSecondary, fontSize: 22, lineHeight: 28, fontWeight: '700', letterSpacing: -0.4 },
  menuBtn: { width: 42, height: 42, borderRadius: 999, backgroundColor: paper.color.surfaceGlassStrong, borderWidth: 1, borderColor: paper.color.surfaceChip, alignItems: 'center', justifyContent: 'center' },
  chips: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 34 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 34, paddingHorizontal: 12, borderRadius: 999, backgroundColor: paper.color.surfaceChip },
  chipOpen: { backgroundColor: paper.color.surfaceSelected },
  chipOn: { backgroundColor: paper.color.intelFill, borderWidth: 1, borderColor: paper.color.intelLine },
  chipStrong: { color: paper.color.textPrimary, fontSize: 15, fontWeight: '700' },
  chipText: { color: paper.color.textPrimary, fontSize: 13, fontWeight: '700' },
  arrow: { width: 34, height: 34, borderRadius: 999, backgroundColor: paper.color.surfaceGlassStrong, alignItems: 'center', justifyContent: 'center' },
});
