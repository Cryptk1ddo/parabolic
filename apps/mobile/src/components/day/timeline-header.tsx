import { StyleSheet, Text, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { useEffect } from 'react';
import { Press } from '@/components/press';
import { Icon } from '@/design/primitives';
import { paper } from '@/design/paper-tokens';
import { haptic, spring } from '@/design/motion';

/** Space the header takes below the status bar, so content can start under it. */
export const HEADER_HEIGHT = 8 + 44 + 12 + 34 + 12;

/**
 * Timeline header: readiness badge, title, avatar, then a row of chips: the view dropdown,
 * what is open, the energy toggle (day view only) and the previous / next arrows.
 */
export function TimelineHeader({ top, big, small, readiness, viewLabel, menuOpen, summary, energy, onEnergy, onMenu, onPrev, onNext, onReadiness, onProfile }: {
  top: number; big: string; small: string; readiness: number; viewLabel: string; menuOpen: boolean; summary: string;
  energy: boolean | null; onEnergy(): void; onMenu(): void; onPrev(): void; onNext(): void; onReadiness(): void; onProfile(): void;
}) {
  return (
    <View style={[styles.wrap, { paddingTop: top + 8 }]}>
      <View style={styles.row}>
        <Press accessibilityRole="button" accessibilityLabel={`Readiness ${Math.round(readiness)} of 100. Open insights.`} hitSlop={4}
          onPress={() => { haptic.tap(); onReadiness(); }} style={[styles.badge]}>
          <Text style={styles.badgeText}>{Math.round(readiness)}</Text>
        </Press>
        <View style={styles.title} accessible accessibilityRole="header" accessibilityLabel={`${big} ${small}`}>
          <Text style={styles.big}>{big}</Text>
          <Text style={styles.small}>{small}</Text>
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
            <Icon n="pulse" s={14} c={energy ? paper.color.accentCobalt : paper.color.textSecondary} w={2} />
            <Text style={[styles.chipText, energy && { color: paper.color.accentCobalt }]}>Energy</Text>
          </Press>
        )}
        <View style={{ flex: 1 }} />
        <Press accessibilityRole="button" accessibilityLabel="Previous" hitSlop={5} onPress={() => { haptic.tick(); onPrev(); }}
          style={[styles.arrow]}><Icon n="left" s={14} c={paper.color.icon} w={2.2} /></Press>
        <Press accessibilityRole="button" accessibilityLabel="Next" hitSlop={5} onPress={() => { haptic.tick(); onNext(); }}
          style={[styles.arrow]}><Icon n="right" s={14} c={paper.color.icon} w={2.2} /></Press>
      </View>
    </View>
  );
}

/** The dropdown arrow turns over with the menu instead of snapping. */
function Chevron({ open }: { open: boolean }) {
  const r = useSharedValue(0);
  useEffect(() => { r.set(withSpring(open ? 1 : 0, spring.snappy)); }, [open, r]);
  const style = useAnimatedStyle(() => ({ transform: [{ rotate: `${r.get() * 180}deg` }] }));
  return <Animated.View style={style}><Icon n="down" s={12} c={paper.color.textPrimary} w={2.6} /></Animated.View>;
}

const styles = StyleSheet.create({
  // Opaque: the grid scrolls under it, and nothing may show through.
  wrap: { position: 'absolute', left: 0, right: 0, top: 0, paddingHorizontal: 16, paddingBottom: 12, gap: 12, zIndex: 5, backgroundColor: paper.color.bg, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: paper.color.surfaceChip },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, height: 44 },
  badge: { width: 36, height: 36, borderRadius: 999, backgroundColor: paper.color.surfaceBadge, alignItems: 'center', justifyContent: 'center' },
  badgeText: { color: paper.color.textPrimary, fontSize: 15, fontWeight: '700', fontVariant: ['tabular-nums'] },
  title: { flex: 1, flexDirection: 'row', alignItems: 'baseline', gap: 8 },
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
