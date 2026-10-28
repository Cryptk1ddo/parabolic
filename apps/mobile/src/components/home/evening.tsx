import { Pressable, StyleSheet, Text, View } from 'react-native';
import { paper } from '@/design/paper-tokens';
import { haptic } from '@/design/motion';
import type { EveningSummary } from '@/state/evening';

const hours = (min: number) => (min < 60 ? { n: String(Math.round(min)), unit: ' min' } : { n: (Math.round(min / 6) / 10).toString(), unit: ' h' });

/** Evening Home: how the day went in three numbers, and a door to tomorrow. Replaces the state chips after 18:00. */
export function EveningCard({ s, onTomorrow }: { s: EveningSummary; onTomorrow(): void }) {
  const f = hours(s.focusMin);
  return (
    <View style={styles.wrap}>
      <View style={styles.tiles}>
        <View style={styles.tile} accessible accessibilityLabel={`${s.done} of ${s.total} tasks done`}>
          <Text style={styles.eyebrow}>DONE</Text>
          <Text style={styles.value}><Text style={{ color: paper.color.path }}>{s.done}</Text><Text style={styles.unit}> of {s.total}</Text></Text>
        </View>
        <View style={styles.tile} accessible accessibilityLabel={`Focused ${f.n}${f.unit === ' h' ? ' hours' : ' minutes'}`}>
          <Text style={styles.eyebrow}>FOCUS</Text>
          <Text style={styles.value}>{f.n}<Text style={styles.unit}>{f.unit}</Text></Text>
        </View>
        <View style={styles.tile} accessible accessibilityLabel={`Your day ends at ${s.dayEnds}`}>
          <Text style={styles.eyebrow}>DAY ENDS</Text>
          <Text style={[styles.value, { color: paper.color.accentViolet }]}>{s.dayEnds}</Text>
        </View>
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel={`Tomorrow preview, ${s.tomorrowCount} items`} onPress={() => { haptic.tap(); onTomorrow(); }}
        style={({ pressed }) => [styles.preview, pressed && { opacity: paper.opacity.pressed }]}>
        <Text style={styles.previewTitle}>Tomorrow preview</Text>
        <Text style={styles.count}>{s.tomorrowCount} {s.tomorrowCount === 1 ? 'ITEM' : 'ITEMS'}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 12 },
  tiles: { flexDirection: 'row', gap: 10 },
  tile: { flex: 1, minHeight: 64, borderRadius: 20, backgroundColor: paper.color.surfaceBadge, paddingHorizontal: 14, paddingVertical: 10, gap: 2, justifyContent: 'center' },
  eyebrow: { ...paper.type.eyebrow, color: paper.color.textSecondary },
  value: { color: paper.color.textPrimary, fontSize: 22, lineHeight: 28, fontWeight: '800', fontVariant: ['tabular-nums'] },
  unit: { color: paper.color.textSecondary, fontSize: 13, fontWeight: '400' },
  preview: { minHeight: 56, borderRadius: 22, borderWidth: 1, borderColor: paper.color.surfaceChip, backgroundColor: paper.color.surfaceGlass, paddingHorizontal: 18, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  previewTitle: { color: paper.color.textPrimary, fontSize: 16, fontWeight: '700' },
  count: { ...paper.type.eyebrow, color: paper.color.accentViolet },
});
