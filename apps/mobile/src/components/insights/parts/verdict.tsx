import { StyleSheet, Text, View } from 'react-native';
import { paper } from '@/design/paper-tokens';
import type { ReasonPart } from '@/state/insights';

export interface VerdictProps {
  label?: string;
  /** A measurement leads with this number. */
  value?: string;
  unit?: string;
  /** A finding leads with this plain statement instead, when there is no `value`. */
  statement?: string;
  reason: ReasonPart[];
}

/** What happened and what it did to today: a number (or a statement) and one sentence. */
export function Verdict({ label, value, unit, statement, reason }: VerdictProps) {
  const spoken = `${label ? `${label}. ` : ''}${value != null ? `${value}${unit ? ` ${unit}` : ''}. ` : statement ? `${statement}. ` : ''}${reason.map(r => r.text).join('')}`;
  return (
    <View style={styles.wrap} accessible accessibilityRole="summary" accessibilityLabel={spoken}>
      {label ? <Text style={styles.label}>{label}</Text> : null}
      {value != null ? (
        <View style={styles.numberRow}>
          <Text style={styles.number}>{value}</Text>
          {unit ? <Text style={styles.unit}>{unit}</Text> : null}
        </View>
      ) : statement ? <Text style={styles.statement}>{statement}</Text> : null}
      <Text style={styles.reason}>
        {reason.map((r, i) => <Text key={i} style={r.strong ? styles.strong : undefined}>{r.text}</Text>)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: paper.space.sm },
  label: { color: paper.color.textSecondary, fontSize: 15, lineHeight: 20, fontWeight: '400' },
  numberRow: { flexDirection: 'row', alignItems: 'baseline', gap: paper.space.sm },
  number: { color: paper.color.textPrimary, fontSize: 72, lineHeight: 78, fontWeight: '800', letterSpacing: -2.16, fontVariant: ['tabular-nums'] },
  unit: { color: paper.color.textPrimary, fontSize: 22, lineHeight: 28, fontWeight: '700' },
  statement: { color: paper.color.textPrimary, fontSize: 36, lineHeight: 42, fontWeight: '800', letterSpacing: -0.9 },
  reason: { color: paper.color.textSecondary, fontSize: 20, lineHeight: 26, fontWeight: '400' },
  strong: { color: paper.color.textPrimary, fontWeight: '700' },
});
