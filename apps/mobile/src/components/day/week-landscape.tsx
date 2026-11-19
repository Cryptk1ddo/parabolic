import { StyleSheet, Text, View } from 'react-native';
import { Icon } from '@/design/primitives';
import { paper } from '@/design/paper-tokens';
import { Press } from '@/components/press';
import { FlowNumber, FlowText } from '@/components/flow-number';
import { haptic } from '@/design/motion';

/** Height of the landscape top bar; the day names and hours start under it. */
export const LANDSCAPE_BAR = 48;

/**
 * The Week view's top bar with the phone on its side (Paper: "Timeline / Week · landscape v2 · Pixel 10a"):
 * readiness, the range, the view and load chips, the arrows and you, in one 40 pt row so the hours get the height.
 * The status bar is hidden in landscape, so it sits near the top edge; `left`/`right` keep it clear of the camera.
 */
export function LandscapeBar({ top, left, right, readiness, big, small, viewLabel, menuOpen, summary, overLabel, onMenu, onPrev, onNext, onReadiness, onProfile }: {
  top: number; left: number; right: number; readiness: number; big: string; small: string; viewLabel: string; menuOpen: boolean;
  summary: string; overLabel: string | null; onMenu(): void; onPrev(): void; onNext(): void; onReadiness(): void; onProfile(): void;
}) {
  return (
    <View style={[styles.bar, { top, left, right }]}>
      <Press accessibilityRole="button" accessibilityLabel={`Readiness ${Math.round(readiness)} of 100. Open insights.`} hitSlop={6}
        onPress={() => { haptic.tap(); onReadiness(); }} style={styles.badge}>
        <FlowNumber value={Math.round(readiness)} style={styles.badgeText} />
      </Press>
      <View style={styles.title} accessible accessibilityRole="header" accessibilityLabel={`${big} ${small}`}>
        <FlowText value={big} style={styles.big} />
        <FlowText value={small.slice(0, 3)} style={styles.small} />
      </View>
      <View style={styles.chips}>
        <Press accessibilityRole="button" accessibilityLabel={`View: ${viewLabel}`} accessibilityState={{ expanded: menuOpen }} hitSlop={8}
          onPress={() => { haptic.tick(); onMenu(); }} style={[styles.chip, menuOpen && styles.chipOpen]}>
          <Text style={styles.chipStrong}>{viewLabel}</Text>
          <Icon n="down" s={12} w={2.6} />
        </Press>
        <View style={styles.chip} accessible accessibilityLabel={summary}><Text style={styles.chipText}>{summary}</Text></View>
        {overLabel && <View style={[styles.chip, styles.chipOver]}><Text style={[styles.chipText, styles.chipOverText]}>{overLabel}</Text></View>}
      </View>
      <Press accessibilityRole="button" accessibilityLabel="Previous week" hitSlop={6} onPress={() => { haptic.tick(); onPrev(); }} style={styles.round}><Icon n="left" s={14} c={paper.color.icon} /></Press>
      <Press accessibilityRole="button" accessibilityLabel="Next week" hitSlop={6} onPress={() => { haptic.tick(); onNext(); }} style={styles.round}><Icon n="right" s={14} c={paper.color.icon} /></Press>
      <Press accessibilityRole="button" accessibilityLabel="You" hitSlop={6} onPress={() => { haptic.tap(); onProfile(); }} style={[styles.round, styles.avatar]}>
        <Text style={styles.avatarText}>D</Text>
      </Press>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { position: 'absolute', height: 40, flexDirection: 'row', alignItems: 'center', gap: 6 },
  badge: { width: 32, height: 32, borderRadius: 999, backgroundColor: paper.color.surfaceBadge, alignItems: 'center', justifyContent: 'center' },
  badgeText: { color: paper.color.textPrimary, fontSize: 13, fontWeight: '700', fontVariant: ['tabular-nums'] },
  title: { flexDirection: 'row', alignItems: 'baseline', gap: 6, marginLeft: 4 },
  big: { color: paper.color.textPrimary, fontSize: 22, lineHeight: 28, fontWeight: '800', letterSpacing: -0.66 },
  small: { color: paper.color.textSecondary, fontSize: 15, lineHeight: 20, fontWeight: '700' },
  chips: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6, paddingLeft: 10 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 28, paddingHorizontal: 10, borderRadius: 999, backgroundColor: paper.color.surfaceChip },
  chipOpen: { backgroundColor: paper.color.surfaceSelected },
  chipOver: { backgroundColor: paper.color.surfaceChip },
  chipStrong: { color: paper.color.textPrimary, fontSize: 13, fontWeight: '700' },
  chipText: { color: paper.color.textSecondary, fontSize: 13, fontWeight: '700' },
  chipOverText: { color: paper.color.accentYellow },
  round: { width: 32, height: 32, borderRadius: 999, backgroundColor: paper.color.surfaceChip, alignItems: 'center', justifyContent: 'center' },
  avatar: { backgroundColor: paper.color.surfaceGlassStrong, borderWidth: 1, borderColor: paper.color.surfaceChip, marginLeft: 4 },
  avatarText: { color: paper.color.textPrimary, fontSize: 15, fontWeight: '800' },
});
