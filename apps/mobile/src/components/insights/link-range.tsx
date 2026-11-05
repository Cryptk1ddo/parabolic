import { useState } from 'react';
import { StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import { Press } from '@/components/press';
import { haptic } from '@/design/motion';
import { paper } from '@/design/paper-tokens';
import { linkRangeScale, type LinkRow } from '@/state/insights-links';

export const RANGE_H = 22, BAR_H = 6, DOT_R = 6;

/** The likely range as a bar, no difference as a hairline and the best estimate as a dot, on a scale of this row's own. */
export function LinkRange({ range, solid }: { range: NonNullable<LinkRow['range']>; solid: boolean }) {
  const [w, setW] = useState(0);
  const onLayout = (e: LayoutChangeEvent) => setW(Math.round(e.nativeEvent.layout.width));
  const scale = linkRangeScale(range.lo, range.diff, range.hi);
  const px = (v: number) => scale.place(v) * w;
  const from = px(range.lo), to = Math.max(px(range.hi), from + BAR_H);
  const dotX = Math.min(w - DOT_R, Math.max(DOT_R, px(range.diff)));
  const color = solid ? paper.color.accentCobalt : paper.color.textTertiary;
  return (
    <View style={styles.range} onLayout={onLayout} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      {w > 0 ? (
        <>
          <View style={[styles.zero, { left: Math.round(px(0)) }]} />
          <View style={[styles.bar, { left: from, width: to - from, backgroundColor: color }]} />
          <View style={[styles.dot, { left: dotX - DOT_R }, solid ? styles.dotSolid : { borderColor: color, borderWidth: 2 }]} />
        </>
      ) : null}
    </View>
  );
}

/** One link on the list: condition and effect, the outcome with day counts, and the range. A link with too few days shows what it still needs. */
export function LinkListRow({ row, onPress }: { row: LinkRow; onPress(): void }) {
  const real = row.verdict === 'looks_real';
  const label = `${row.condition}${row.effect ? `: ${row.effect}` : ''}. ${row.detail}. ${row.need ?? `${real ? 'Looks real' : "Can't tell yet"}. Likely range ${row.rangeText}.`}${row.confound ? ` ${row.confound}` : ''} Open the days behind it.`;
  return (
    <Press to={0.98} accessibilityRole="button" accessibilityLabel={label} onPress={() => { haptic.tap(); onPress(); }} style={styles.row}>
      <View style={styles.top}>
        <Text style={[styles.cond, !real && styles.regular]} numberOfLines={2}>{row.condition}</Text>
        {row.effect ? <Text style={[styles.effect, real ? styles.strong : styles.soft]}>{row.effect}</Text>
          : <Text style={styles.need}>{row.need}</Text>}
      </View>
      <Text style={styles.detail}>{row.detail}</Text>
      {row.confound ? <Text style={styles.detail}>{row.confound}</Text> : null}
      {row.range ? <LinkRange range={row.range} solid={real} /> : null}
    </Press>
  );
}

const styles = StyleSheet.create({
  row: { minHeight: 44, paddingVertical: paper.space.sm, gap: 2 },
  top: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: paper.space.md },
  cond: { flex: 1, color: paper.color.textPrimary, fontSize: 17, lineHeight: 24, fontWeight: '700' },
  regular: { fontWeight: '400' },
  effect: { fontSize: 17, lineHeight: 24, fontVariant: ['tabular-nums'], textAlign: 'right' },
  strong: { color: paper.color.textPrimary, fontWeight: '700' },
  soft: { color: paper.color.textSecondary, fontWeight: '400' },
  need: { color: paper.color.textSecondary, fontSize: 13, lineHeight: 18, textAlign: 'right' },
  detail: { color: paper.color.textSecondary, fontSize: 13, lineHeight: 18 },
  range: { height: RANGE_H, marginTop: paper.space.xs, justifyContent: 'center' },
  zero: { position: 'absolute', top: 0, bottom: 0, width: 1, backgroundColor: paper.color.planLine },
  bar: { position: 'absolute', top: (RANGE_H - BAR_H) / 2, height: BAR_H, borderRadius: 3 },
  dot: { position: 'absolute', top: (RANGE_H - DOT_R * 2) / 2, width: DOT_R * 2, height: DOT_R * 2, borderRadius: DOT_R, backgroundColor: paper.color.bg },
  dotSolid: { backgroundColor: paper.color.textPrimary },
});
