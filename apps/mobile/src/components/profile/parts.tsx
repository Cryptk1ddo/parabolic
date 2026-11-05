import { Children, Fragment, isValidElement, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { router, type Href } from 'expo-router';
import { Press } from '@/components/press';
import { Card, Icon } from '@/design/primitives';
import { haptic } from '@/design/motion';
import { paper } from '@/design/paper-tokens';
import { HIT } from '@/design/tokens';

/** The accent an icon tile takes. Each part of the profile keeps one, so the hub and its page match. */
export type Tint = 'cyan' | 'path' | 'indigo' | 'violet' | 'amber' | 'danger' | 'plain';
export const TINT: Record<Tint, { ink: string; fill: string }> = {
  cyan: { ink: paper.color.accentCobalt, fill: paper.color.intelFill },
  path: { ink: paper.color.path, fill: paper.color.pathFill },
  indigo: { ink: paper.color.accentIndigo, fill: paper.color.indigoFill },
  violet: { ink: paper.color.accentViolet, fill: paper.color.violetFill },
  amber: { ink: paper.color.accentYellow, fill: paper.color.surfaceChip },
  danger: { ink: paper.color.danger, fill: paper.color.dangerFill },
  plain: { ink: paper.color.textPrimary, fill: paper.color.surfaceChip },
};

/** How a status line reads: a coloured dot says on, needs you, or off, before the words say it. */
export type Tone = 'on' | 'needs' | 'off' | 'demo';
const TONE: Record<Tone, string> = { on: paper.color.path, needs: paper.color.accentYellow, off: paper.color.textTertiary, demo: paper.color.accentYellow };

export function IconTile({ icon, tint, size = 40 }: { icon: string; tint: Tint; size?: number }) {
  return (
    <View style={[styles.tile, { width: size, height: size, backgroundColor: TINT[tint].fill }]}>
      <Icon n={icon} s={size * 0.5} c={TINT[tint].ink} w={1.9} />
    </View>
  );
}

export function StatusLine({ tone, children }: { tone?: Tone; children: string }) {
  return (
    <View style={styles.status}>
      {tone && <View style={[styles.dot, { backgroundColor: TONE[tone] }]} />}
      <Text style={styles.statusText} numberOfLines={2}>{children}</Text>
    </View>
  );
}

/**
 * A titled group: a small label, then one card of rows with inset hairlines between them.
 * `flush` drops the card padding so rows reach the edges.
 */
export function Group({ title, trailing, note, children, flush = true, inset = 74 }: { title?: string; trailing?: ReactNode; note?: string; children: ReactNode; flush?: boolean; inset?: number }) {
  const items = Children.toArray(children).filter(isValidElement);
  return (
    <View style={{ gap: 8 }}>
      {(title || trailing) && (
        <View style={styles.groupHead}>
          {title ? <Text style={styles.groupTitle} accessibilityRole="header">{title}</Text> : <View />}
          {trailing}
        </View>
      )}
      <Card style={flush ? styles.flush : undefined}>
        {flush ? items.map((c, i) => <Fragment key={i}>{i > 0 && <View style={[styles.inset, { marginLeft: inset }]} />}{c}</Fragment>) : children}
      </Card>
      {note ? <Text style={styles.note}>{note}</Text> : null}
    </View>
  );
}

/** A row that opens a page: tinted glyph, title, a live status line, an optional value, a chevron. */
export function NavRow({ icon, tint, title, status, tone, value, href, onPress }: {
  icon: string; tint: Tint; title: string; status: string; tone?: Tone; value?: string; href?: Href; onPress?(): void;
}) {
  return (
    <Press to={0.98} accessibilityRole="button" accessibilityLabel={`${title}${value ? `, ${value}` : ''}. ${status}`}
      onPress={() => { haptic.tap(); if (onPress) onPress(); else if (href) router.push(href); }} style={styles.row}>
      <IconTile icon={icon} tint={tint} />
      <View style={{ flex: 1, gap: 3 }}>
        <Text style={styles.rowTitle} numberOfLines={1}>{title}</Text>
        <StatusLine tone={tone}>{status}</StatusLine>
      </View>
      {value ? <Text style={styles.value} numberOfLines={1}>{value}</Text> : null}
      <Icon n="right" s={16} c={paper.color.textTertiary} w={2} />
    </Press>
  );
}

/** A still row inside a group: glyph, title, detail, and anything trailing (a switch, a pill, a stepper). */
export function InfoRow({ icon, tint = 'plain', title, detail, trailing, label }: { icon?: string; tint?: Tint; title: string; detail?: string; trailing?: ReactNode; label?: string }) {
  return (
    <View style={styles.row} accessible={trailing == null} accessibilityLabel={label ?? `${title}${detail ? `. ${detail}` : ''}`}>
      {icon && <IconTile icon={icon} tint={tint} size={36} />}
      <View style={{ flex: 1, gap: 3 }}>
        <Text style={styles.rowTitle}>{title}</Text>
        {detail ? <Text style={styles.detail}>{detail}</Text> : null}
      </View>
      {trailing}
    </View>
  );
}

/** One promise, with a tick: what the app does or never does with the person's data. */
export function Pledge({ children, icon = 'check', tint = 'path' }: { children: string; icon?: string; tint?: Tint }) {
  return (
    <View style={styles.promise} accessible accessibilityLabel={children}>
      <View style={styles.promiseMark}><Icon n={icon} s={16} c={TINT[tint].ink} w={2.2} /></View>
      <Text style={styles.promiseText}>{children}</Text>
    </View>
  );
}

/** A small rounded label: "Read only", "Allowed", "Demo data". */
export function Pill({ label, tint = 'plain' }: { label: string; tint?: Tint }) {
  return (
    <View style={[styles.pill, { backgroundColor: TINT[tint].fill }]}>
      <Text style={[styles.pillText, { color: TINT[tint].ink }]} numberOfLines={1}>{label}</Text>
    </View>
  );
}

/** A big number with its unit and a quiet label: the profile's one way to show a figure. */
export function Figure({ value, unit, label, color = paper.color.textPrimary }: { value: string; unit?: string; label: string; color?: string }) {
  return (
    <View style={{ gap: 2 }} accessible accessibilityLabel={`${label}: ${value}${unit ? ` ${unit}` : ''}`}>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 3 }}>
        <Text style={[styles.figure, { color }]}>{value}</Text>
        {unit ? <Text style={styles.unit}>{unit}</Text> : null}
      </View>
      <Text style={styles.figureLabel}>{label}</Text>
    </View>
  );
}

export const profileText = StyleSheet.create({
  lede: { color: paper.color.textSecondary, fontSize: 15, lineHeight: 22 },
  strong: { color: paper.color.textPrimary, fontWeight: '700' },
});

const styles = StyleSheet.create({
  tile: { borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  status: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  statusText: { color: paper.color.textSecondary, fontSize: 13, lineHeight: 17, flexShrink: 1 },
  groupHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 4, minHeight: 24 },
  groupTitle: { ...paper.type.eyebrow, color: paper.color.textTertiary, textTransform: 'uppercase' },
  flush: { paddingHorizontal: 0, paddingVertical: 4, gap: 0 },
  inset: { height: StyleSheet.hairlineWidth, backgroundColor: paper.color.surfaceChip, marginRight: 20 },
  note: { color: paper.color.textTertiary, fontSize: 13, lineHeight: 18, paddingHorizontal: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 20, paddingVertical: 14, minHeight: 72 },
  rowTitle: { color: paper.color.textPrimary, fontSize: 17, lineHeight: 22, fontWeight: '700', letterSpacing: -0.2 },
  detail: { color: paper.color.textSecondary, fontSize: 13, lineHeight: 18 },
  value: { color: paper.color.textSecondary, fontSize: 15, fontWeight: '700', fontVariant: ['tabular-nums'], maxWidth: 110 },
  promise: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, minHeight: 28 },
  promiseMark: { width: 24, height: 22, alignItems: 'center', justifyContent: 'center' },
  promiseText: { flex: 1, color: paper.color.textSecondary, fontSize: 15, lineHeight: 22 },
  pill: { borderRadius: 999, paddingHorizontal: 10, height: 24, justifyContent: 'center', minWidth: HIT / 2 },
  pillText: { fontSize: 13, fontWeight: '700' },
  figure: { fontSize: 30, lineHeight: 36, fontWeight: '700', letterSpacing: -0.9, fontVariant: ['tabular-nums'] },
  unit: { color: paper.color.textSecondary, fontSize: 15, fontWeight: '700' },
  figureLabel: { color: paper.color.textSecondary, fontSize: 13, lineHeight: 16 },
});
