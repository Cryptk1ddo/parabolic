import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { BackHandler, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { MONTH_NAMES, WEEKDAY_LETTERS_MON, addMonths, monthGrid, rowOf, startOfDay, toWall, type Instant } from '@parabolic/shared';
import { Press } from '@/components/press';
import { Icon } from '@/design/primitives';
import { paper } from '@/design/paper-tokens';
import { haptic, spring } from '@/design/motion';
import { useStore } from '@/state/store';
import { VIEW_OPTIONS, type TimelineView } from '@/state/timeline';

const PANEL_W = 320;
const DAY_H = 40;
const WEEK_H = DAY_H;
const DOW_H = 24;

/**
 * The Day view's menu: a dark side sheet ported from the explore demo. A collapsed week
 * expands to a month, with view shortcuts, the energy layer, and links to You and Calendars.
 * Caffeine logging is not included.
 */
export const DaySidePanel = memo(function DaySidePanel({
  open, selected, tz, view, onClose, onSelectDay, onSelectView, onYou, onCalendars,
}: {
  open: boolean;
  selected: Instant;
  tz: string;
  view: TimelineView;
  onClose(): void;
  onSelectDay(day: Instant): void;
  onSelectView(view: TimelineView): void;
  onYou(): void;
  onCalendars(): void;
}) {
  const insets = useSafeAreaInsets();
  const shown = useSharedValue(0); // from closed, so that the first opening animates too: the panel is built then
  const [mounted, setMounted] = useState(open);
  if (open && !mounted) setMounted(true);
  useEffect(() => {
    if (open) {
      shown.set(withSpring(1, spring.snappy));
      return;
    }
    shown.set(withSpring(0, spring.snappy, finished => {
      'worklet';
      if (finished) scheduleOnRN(setMounted, false);
    }));
  }, [open, shown]);
  useEffect(() => {
    if (!open) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { onClose(); return true; });
    return () => sub.remove();
  }, [open, onClose]);

  const sheet = useAnimatedStyle(() => ({
    transform: [{ translateX: (1 - shown.get()) * (PANEL_W + 40) }],
  }));
  const dim = useAnimatedStyle(() => ({ opacity: shown.get() }));

  if (!mounted) return null;
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      <Pressable accessibilityRole="button" accessibilityLabel="Dismiss menu" onPress={onClose} style={StyleSheet.absoluteFill}>
        <Animated.View pointerEvents="none" style={[styles.scrim, dim]} />
      </Pressable>
      <Animated.View
        accessibilityViewIsModal
        accessibilityRole="menu"
        accessibilityLabel="Day menu"
        style={[styles.panel, { paddingTop: insets.top + 4, paddingBottom: insets.bottom + 8, paddingRight: Math.max(insets.right, 16) }, sheet]}
      >
        <View style={styles.handle} accessible={false} />
        <View style={styles.bar}>
          <Text style={styles.heading} accessibilityRole="header">Menu</Text>
          <Press accessibilityRole="button" accessibilityLabel="Close menu" onPress={() => { haptic.tap(); onClose(); }} style={styles.close}>
            <Icon n="x" s={22} c={paper.color.icon} />
          </Press>
        </View>
        <ScrollView style={styles.body} contentContainerStyle={styles.bodyContent} showsVerticalScrollIndicator={false}>
          <MiniCalendar key={selected} selected={selected} tz={tz} onSelectDay={onSelectDay} />
          <View style={styles.sec}>
            <Text style={styles.secTitle}>View</Text>
            <View style={styles.seg} accessibilityRole="radiogroup" accessibilityLabel="Calendar view">
              {VIEW_OPTIONS.map(opt => {
                const on = view === opt.value;
                return (
                  <Press key={opt.value} accessibilityRole="radio" accessibilityState={{ selected: on }} accessibilityLabel={opt.label}
                    onPress={() => { haptic.tick(); onSelectView(opt.value); }} style={[styles.segBtn, on && styles.segOn]}>
                    <Text style={[styles.segText, on && styles.segTextOn]}>{opt.label}</Text>
                  </Press>
                );
              })}
            </View>
          </View>
          <View style={styles.sec}>
            <Text style={styles.secTitle}>Layers</Text>
            <EnergyLayerRow />
          </View>
          <View style={styles.sec}>
            <Text style={styles.secTitle}>Account</Text>
            <Press accessibilityRole="button" accessibilityLabel="You" onPress={() => { haptic.tap(); onYou(); }} style={styles.nav}>
              <Icon n="person" s={18} c={paper.color.icon} />
              <Text style={styles.navTitle}>You</Text>
              <Icon n="right" s={16} c={paper.color.textTertiary} />
            </Press>
            <Press accessibilityRole="button" accessibilityLabel="Calendars" onPress={() => { haptic.tap(); onCalendars(); }} style={styles.nav}>
              <Icon n="calendar" s={18} c={paper.color.icon} />
              <Text style={styles.navTitle}>Calendars</Text>
              <Icon n="right" s={16} c={paper.color.textTertiary} />
            </Press>
          </View>
        </ScrollView>
      </Animated.View>
    </View>
  );
});

const EnergyLayerRow = memo(function EnergyLayerRow() {
  const energy = useStore(s => s.showEnergy);
  const onToggle = useCallback(() => {
    haptic.tick();
    const s = useStore.getState();
    s.setShowEnergy(!s.showEnergy);
  }, []);
  return (
    <Press accessibilityRole="switch" accessibilityState={{ checked: energy }} accessibilityLabel="Energy curve"
      onPress={onToggle} style={styles.layer}>
      <Text style={styles.layerLabel}>Energy curve</Text>
      <View style={[styles.sw, energy && styles.swOn]}><View style={[styles.knob, energy && styles.knobOn]} /></View>
    </Press>
  );
});

function MiniCalendar({ selected, tz, onSelectDay }: {
  selected: Instant; tz: string; onSelectDay(day: Instant): void;
}) {
  const [monthAt, setMonthAt] = useState(selected);
  const [expanded, setExpanded] = useState(false);
  const grid = useMemo(() => monthGrid(monthAt, tz), [monthAt, tz]);
  const today = useStore(s => startOfDay(s.now, tz));
  const sel = startOfDay(selected, tz);
  const open = useSharedValue(expanded ? 1 : 0);
  useEffect(() => { open.set(withSpring(expanded ? 1 : 0, spring.settle)); }, [expanded, open]);
  const week = rowOf(grid, sel, tz);
  const body = useAnimatedStyle(() => {
    const weeks = grid.weeks.length;
    const h = WEEK_H + (weeks * DAY_H - WEEK_H) * open.get();
    return { height: h };
  });
  const shift = useAnimatedStyle(() => ({
    transform: [{ translateY: -week * DAY_H * (1 - open.get()) }],
  }));
  const chev = useAnimatedStyle(() => ({ transform: [{ rotate: `${open.get() * 180}deg` }] }));
  const label = `${MONTH_NAMES[grid.month - 1]} ${grid.year}`;

  return (
    <View style={styles.secFirst}>
      <View style={styles.miniHead}>
        <Press accessibilityRole="button" accessibilityLabel="Previous month" onPress={() => { haptic.tick(); setMonthAt(m => addMonths(m, -1, tz)); setExpanded(true); }} style={styles.miniNav}>
          <Icon n="left" s={16} c={paper.color.icon} />
        </Press>
        <Press accessibilityRole="button" accessibilityState={{ expanded }} accessibilityLabel={`${label}. ${expanded ? 'Show this week only' : 'Show the whole month'}`}
          onPress={() => { haptic.tick(); setExpanded(v => !v); }} style={styles.miniLabel}>
          <Text style={styles.miniLabelText}>{label}</Text>
          <Animated.View style={chev}><Icon n="down" s={14} c={paper.color.icon} /></Animated.View>
        </Press>
        <Press accessibilityRole="button" accessibilityLabel="Next month" onPress={() => { haptic.tick(); setMonthAt(m => addMonths(m, 1, tz)); setExpanded(true); }} style={styles.miniNav}>
          <Icon n="right" s={16} c={paper.color.icon} />
        </Press>
      </View>
      <View style={styles.dows} accessible={false}>
        {WEEKDAY_LETTERS_MON.map((d, i) => <Text key={`${d}${i}`} style={styles.dow}>{d}</Text>)}
      </View>
      <Animated.View style={[styles.miniBody, body]}>
        <Animated.View style={shift}>
          {grid.weeks.map(row => (
            <View key={row[0]!.day} style={styles.weekRow}>
              {row.map(c => {
                const on = c.day === sel;
                const isToday = c.day === today;
                return (
                  <Press key={c.day} accessibilityRole="button"
                    accessibilityLabel={`${toWall(c.day, tz).day}${on ? ', selected' : ''}${isToday ? ', today' : ''}${c.inMonth ? '' : ', outside month'}`}
                    onPress={() => { haptic.tap(); onSelectDay(c.day); }}
                    style={[styles.dayCell, on && styles.dayOn, isToday && !on && styles.dayToday]}
                  >
                    <Text style={[styles.dayText, !c.inMonth && styles.dayOut, on && styles.dayOnText]}>{c.date}</Text>
                  </Press>
                );
              })}
            </View>
          ))}
        </Animated.View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  scrim: { ...StyleSheet.absoluteFill, backgroundColor: paper.color.scrim, zIndex: 40 },
  panel: {
    position: 'absolute', top: 0, right: 0, bottom: 0, width: PANEL_W, maxWidth: '88%', zIndex: 41,
    backgroundColor: paper.color.sheet, borderTopLeftRadius: 28, borderBottomLeftRadius: 28,
    paddingLeft: 16, shadowColor: '#000', shadowOpacity: 0.55, shadowRadius: 28, shadowOffset: { width: -8, height: 0 }, elevation: 16,
  },
  handle: { position: 'absolute', left: 6, top: '50%', marginTop: -24, width: 4, height: 48, borderRadius: 2, backgroundColor: paper.color.grabber },
  bar: { flexDirection: 'row', alignItems: 'center', height: 52, paddingLeft: 8 },
  heading: { flex: 1, color: paper.color.textPrimary, fontSize: 22, fontWeight: '500' },
  close: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  body: { flex: 1 },
  bodyContent: { paddingBottom: 16 },
  secFirst: { paddingTop: 4, paddingBottom: 16 },
  sec: { paddingVertical: 16, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: paper.color.hairline },
  secTitle: { color: paper.color.textSecondary, fontSize: 11, fontWeight: '600', letterSpacing: 0.72, textTransform: 'uppercase', marginBottom: 10 },
  seg: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, backgroundColor: paper.color.surfaceSolid, borderRadius: 12, padding: 4 },
  segBtn: { minHeight: 40, paddingHorizontal: 10, borderRadius: 8, alignItems: 'center', justifyContent: 'center', flexGrow: 1 },
  segOn: { backgroundColor: paper.color.surfaceSelected },
  segText: { color: paper.color.textSecondary, fontSize: 13, fontWeight: '600' },
  segTextOn: { color: paper.color.textPrimary },
  layer: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  layerLabel: { color: paper.color.textPrimary, fontSize: 17 },
  sw: { width: 52, height: 32, borderRadius: 16, backgroundColor: paper.color.surfaceChip, justifyContent: 'center', paddingHorizontal: 4 },
  swOn: { backgroundColor: paper.color.accentCobalt },
  knob: { width: 24, height: 24, borderRadius: 12, backgroundColor: paper.color.textPrimary, transform: [{ translateX: 0 }] },
  knobOn: { transform: [{ translateX: 20 }] },
  nav: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 12 },
  navTitle: { flex: 1, color: paper.color.textPrimary, fontSize: 17, fontWeight: '500' },
  miniHead: { flexDirection: 'row', alignItems: 'center', marginBottom: 4 },
  miniNav: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  miniLabel: { flex: 1, minHeight: 40, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  miniLabelText: { color: paper.color.textPrimary, fontSize: 17, fontWeight: '600' },
  dows: { flexDirection: 'row' },
  dow: { flex: 1, height: DOW_H, textAlign: 'center', color: paper.color.textSecondary, fontSize: 11, fontWeight: '600' },
  miniBody: { overflow: 'hidden' },
  weekRow: { flexDirection: 'row', height: DAY_H },
  dayCell: { flex: 1, height: DAY_H, alignItems: 'center', justifyContent: 'center', borderRadius: 20 },
  dayOn: { backgroundColor: paper.color.accentCobalt },
  dayToday: { borderWidth: 1, borderColor: paper.color.accentCobalt },
  dayText: { color: paper.color.textPrimary, fontSize: 13, fontWeight: '500' },
  dayOut: { color: paper.color.textTertiary },
  dayOnText: { color: paper.color.bg, fontWeight: '700' },
});
