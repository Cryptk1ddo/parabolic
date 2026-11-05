import { StyleSheet, Text, View } from 'react-native';
import { paper } from '@/design/paper-tokens';

export interface LegendItem {
  label: string;
  color: string;
  /** A dashed swatch for a range or a missing reading. */
  dashed?: boolean;
  /** A round swatch: filled, or only an outline for "was" marks. */
  dot?: 'filled' | 'outlined';
}

/** Colour key under a chart. Labels use text tokens; only the swatch carries the series colour. */
export function ChartLegend({ items }: { items: LegendItem[] }) {
  return (
    <View style={styles.row} accessible accessibilityLabel={`Key: ${items.map(i => i.label).join(', ')}`}>
      {items.map(i => (
        <View key={i.label} style={styles.item}>
          <View style={[styles.swatch, i.dot && styles.round, i.dot === 'outlined' ? { borderColor: i.color, borderWidth: 2 } : i.dashed ? { borderColor: i.color, borderWidth: 1.5, borderStyle: 'dashed' } : { backgroundColor: i.color }]} />
          <Text style={styles.label}>{i.label}</Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', columnGap: paper.space.lg, rowGap: paper.space.xs },
  item: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  swatch: { width: 10, height: 10, borderRadius: 3 },
  round: { width: 12, height: 12, borderRadius: 6 },
  label: { color: paper.color.textSecondary, fontSize: 13, lineHeight: 16 },
});
