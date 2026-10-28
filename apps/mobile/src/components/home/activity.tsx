import { Pressable, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { Icon } from '@/design/primitives';
import { paper } from '@/design/paper-tokens';
import { haptic } from '@/design/motion';
import type { ActivityItem } from '@/state/activity';

const label = (v: number | null) => (v == null ? 'No data' : v >= 75 ? 'Great' : v >= 55 ? 'Good' : v >= 40 ? 'Typical' : 'Low');
const ICON: Record<ActivityItem['kind'], string> = { done: 'check', focus: 'target', moved: 'right', added: 'plus', suggest: 'info', rain: 'umbrella', upcoming: 'calendar' };

/** Three small readings of how you are doing: recovery, how you feel, overall readiness. Missing data says so; it never reads as poor. */
export function StateChips({ recovery, subjective, readiness }: { recovery: number | null; subjective: number | null; readiness: number }) {
  const chips: { icon: string; name: string; value: number | null }[] = [
    { icon: 'pulse', name: 'Recovery', value: recovery },
    { icon: 'sliders', name: 'How you feel', value: subjective },
    { icon: 'target', name: 'Readiness', value: readiness },
  ];
  return (
    <View style={styles.chips}>
      {chips.map(c => (
        <View key={c.name} style={styles.chip} accessible accessibilityLabel={`${c.name}: ${label(c.value)}`}>
          <Icon n={c.icon} s={16} c={paper.color.textSecondary} w={2} />
          <Text style={styles.chipText}>{label(c.value)}</Text>
        </View>
      ))}
    </View>
  );
}

const TILE: Record<ActivityItem['kind'], { bg: string; fg: string; badge: string }> = {
  moved: { bg: paper.color.tileMoved, fg: paper.color.accentIndigo, badge: 'right' },
  suggest: { bg: paper.color.tileNeeds, fg: paper.color.accentYellow, badge: 'right' },
  added: { bg: paper.color.tileAdded, fg: paper.color.accentCyan, badge: 'plus' },
  done: { bg: paper.color.tileAdded, fg: paper.color.path, badge: 'check' },
  focus: { bg: paper.color.tileAdded, fg: paper.color.accentCyan, badge: 'play' },
  rain: { bg: paper.color.tileMoved, fg: paper.color.accentIndigo, badge: 'info' },
  upcoming: { bg: paper.color.tileMoved, fg: paper.color.accentIndigo, badge: 'info' },
};

/** What happened today, in the app's own words. Empty is a calm sentence, not a blank. The last row fades: older news matters less. */
export function ActivityStack({ items }: { items: ActivityItem[] }) {
  if (!items.length) return <Text style={styles.empty}>Nothing yet today. Your first finished task will show up here.</Text>;
  return (
    <View style={styles.stack}>
      {items.map((it, i) => {
        const t = TILE[it.kind];
        const faded = it.kind === 'upcoming' || (items.length > 1 && i === items.length - 1 && !items.some(x => x.kind === 'upcoming'));
        return (
          <View key={it.id} style={[styles.row, faded && { opacity: 0.5 }]} accessible accessibilityLabel={`${it.title} ${it.detail}`}>
            <View style={styles.tileWrap}>
              <View style={[styles.tile, { backgroundColor: t.bg }]}>
                <Icon n={ICON[it.kind]} s={20} c={t.fg} w={2} />
              </View>
              {it.kind !== 'upcoming' && <View style={styles.badge}><Icon n={t.badge} s={11} c={paper.color.bg} w={2.6} /></View>}
            </View>
            {it.kind === 'upcoming' ? (
              <View style={{ flex: 1 }}>
                <Text style={styles.text} numberOfLines={1}>
                  <Text style={styles.strong}>{it.title} </Text>
                  <Text style={styles.muted}>{it.detail}</Text>
                </Text>
                {it.sub ? <Text style={styles.sub}>{it.sub}</Text> : null}
              </View>
            ) : it.kind === 'suggest' ? (
              <Text style={styles.text} numberOfLines={2}>
                <Text style={[styles.strong, { color: paper.color.accentYellow }]}>Needs approval: </Text>
                <Text style={styles.muted}>move {it.title} to tomorrow?</Text>
              </Text>
            ) : (
              <Text style={styles.text} numberOfLines={2}>
                <Text style={styles.strong}>{it.title} </Text>
                <Text style={styles.muted}>{it.detail}</Text>
              </Text>
            )}
          </View>
        );
      })}
    </View>
  );
}

export function OpenActivity() {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Open Activity: your next actions" hitSlop={6}
      onPress={() => { haptic.tap(); router.push('/feed'); }} style={({ pressed }) => [styles.open, pressed && { opacity: paper.opacity.pressed }]}>
      <Text style={styles.openText}>Open Activity</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 40, paddingHorizontal: 14, borderRadius: 20, backgroundColor: paper.color.surfaceChip },
  chipText: { color: paper.color.textPrimary, fontSize: 15, fontWeight: '700' },
  stack: { gap: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  tileWrap: { width: 44, height: 44 },
  tile: { width: 40, height: 40, marginLeft: 4, marginTop: 4, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  badge: { position: 'absolute', left: -4, top: -2, width: 20, height: 20, borderRadius: 10, backgroundColor: paper.color.fabFill, alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1, fontSize: 17, lineHeight: 23 },
  strong: { color: paper.color.textPrimary, fontWeight: '700' },
  muted: { color: paper.color.textSecondary, fontWeight: '400' },
  sub: { color: paper.color.textSecondary, fontSize: 14, lineHeight: 18 },
  empty: { color: paper.color.textSecondary, fontSize: 15, lineHeight: 21 },
  open: { alignSelf: 'center', minHeight: 44, paddingHorizontal: 18, borderRadius: 22, backgroundColor: paper.color.surfaceChip, alignItems: 'center', justifyContent: 'center' },
  openText: { color: paper.color.textPrimary, fontSize: 15, fontWeight: '700' },
});
