import { type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { paper } from '@/design/paper-tokens';
import { haptic } from '@/design/motion';

/** A flat list row: leading glyph, title, one line of detail, a text action. Hairline underneath; no card. */
export function Row({ lead, title, sub, subColor, action, onAction, onPress, label, last }: {
  lead: ReactNode; title: string; sub: string; subColor?: string; action?: string; onAction?(): void; onPress?(): void; label: string; last?: boolean;
}) {
  const body = (
    <View style={[styles.row, !last && styles.line]}>
      <View style={styles.lead}>{lead}</View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={styles.title} numberOfLines={1}>{title}</Text>
        <Text style={[styles.sub, subColor ? { color: subColor } : null]} numberOfLines={2}>{sub}</Text>
      </View>
      {action ? (
        <Pressable accessibilityRole="button" accessibilityLabel={`${action}: ${title}`} hitSlop={8} onPress={() => { haptic.tap(); onAction?.(); }} style={styles.actionBox}>
          <Text style={styles.action}>{action}</Text>
        </Pressable>
      ) : null}
    </View>
  );
  if (!onPress) return <View accessible accessibilityLabel={label}>{body}</View>;
  return <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={() => { haptic.tap(); onPress(); }}>{body}</Pressable>;
}

export function SectionTitle({ children }: { children: string }) {
  return <Text style={styles.section} accessibilityRole="header">{children}</Text>;
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 68, paddingVertical: 10 },
  line: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: paper.color.surfaceChip },
  lead: { width: 24, alignItems: 'center' },
  title: { color: paper.color.textPrimary, fontSize: 17, fontWeight: '700', letterSpacing: -0.17 },
  sub: { color: paper.color.textSecondary, fontSize: 13, lineHeight: 17 },
  actionBox: { minHeight: 44, minWidth: 44, alignItems: 'flex-end', justifyContent: 'center' },
  action: { color: paper.color.accentCyan, fontSize: 15, fontWeight: '700' },
  section: { color: paper.color.textPrimary, fontSize: 20, fontWeight: '800', letterSpacing: -0.4, marginTop: 24, marginBottom: 4 },
});
