import { useState } from 'react';
import { StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import type { Instant } from '@parabolic/shared';
import { Press } from '@/components/press';
import { haptic } from '@/design/motion';
import { Icon } from '@/design/primitives';
import { paper } from '@/design/paper-tokens';
import { moveText, wallMinute, type MovedItem } from '@/state/insights';

/** The axis of the "What moved in your day" rows, in wall minutes: 08:00 to 20:00. */
export const MOVE_AXIS = [8 * 60, 20 * 60] as const;
const TRACK_H = 20, DOT = 12, LINE_W = 2, ARROW = 16;

/** A time's place on the track, 0..1, clipped to the plot. */
export function movePlace(t: Instant, day: Instant, tz: string): number {
  const [lo, hi] = MOVE_AXIS;
  return Math.max(0, Math.min(1, (wallMinute(t, day, tz) - lo) / (hi - lo)));
}

/** One decided suggestion: its title and the move in words, a track showing the old and new time, and its reason. */
export function MovedRow({ item, day, tz, onPress, pressLabelSuffix }: {
  item: MovedItem; day: Instant; tz: string; onPress?: () => void; pressLabelSuffix?: string;
}) {
  const [w, setW] = useState(0);
  const onLayout = (e: LayoutChangeEvent) => setW(Math.round(e.nativeEvent.layout.width));
  const text = moveText(item, day, tz);
  // Centres sit half a dot in from the edge, so a clipped time is still drawn whole inside the plot.
  const span = Math.max(0, w - DOT);
  const px = (t: Instant) => DOT / 2 + movePlace(t, day, tz) * span;
  const from = item.from != null ? px(item.from) : null;
  const to = item.to != null && !item.toOtherDay ? px(item.to) : null;
  const edge = w - ARROW / 2;
  const lineEnd = item.toOtherDay ? edge : to;
  const lineStart = from ?? (item.toOtherDay ? null : to);
  const a = lineStart != null && lineEnd != null ? Math.min(lineStart, lineEnd) : null;
  const b = lineStart != null && lineEnd != null ? Math.max(lineStart, lineEnd) : null;

  const label = `${item.title}. ${text}.`;
  const body = (
    <>
      <View style={styles.head}>
        <Text style={[styles.title, !item.accepted && styles.declined]} numberOfLines={1}>{item.title}</Text>
        <Text style={styles.when}>{text}</Text>
      </View>
      <View style={styles.track} onLayout={onLayout}>
        {w > 0 && (
          <>
            <View style={styles.hair} />
            {item.accepted && a != null && b != null && b > a ? <View style={[styles.line, { left: a, width: b - a }]} /> : null}
            {from != null ? <View style={[styles.dot, styles.was, { left: from - DOT / 2 }]} /> : null}
            {to != null && item.accepted ? <View style={[styles.dot, styles.now, { left: to - DOT / 2 }]} /> : null}
            {item.accepted && item.toOtherDay ? <View style={[styles.arrow, { left: w - ARROW }]}><Icon n="right" s={ARROW} c={paper.color.accentCobalt} /></View> : null}
          </>
        )}
      </View>
      <Text style={styles.reason}>{item.reason}</Text>
    </>
  );
  if (!onPress) return <View style={styles.row} accessible accessibilityLabel={`${label} ${item.reason}`}>{body}</View>;
  return (
    <Press to={0.98} style={styles.row} accessibilityRole="button"
      accessibilityLabel={`${label} ${pressLabelSuffix ?? ''}`} accessibilityHint={item.reason}
      onPress={() => { haptic.tap(); onPress(); }}>
      {body}
    </Press>
  );
}

const styles = StyleSheet.create({
  row: { minHeight: 44, gap: paper.space.sm, paddingVertical: paper.space.md, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: paper.color.hairline },
  head: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: paper.space.md },
  title: { flex: 1, color: paper.color.textPrimary, fontSize: 15, lineHeight: 22, fontWeight: '700' },
  declined: { color: paper.color.textSecondary },
  when: { color: paper.color.textSecondary, fontSize: 15, lineHeight: 22, fontVariant: ['tabular-nums'] },
  track: { height: TRACK_H, justifyContent: 'center' },
  hair: { position: 'absolute', left: 0, right: 0, top: TRACK_H / 2 - StyleSheet.hairlineWidth / 2, height: StyleSheet.hairlineWidth, backgroundColor: paper.color.hairline },
  line: { position: 'absolute', top: TRACK_H / 2 - LINE_W / 2, height: LINE_W, backgroundColor: paper.color.accentCobalt },
  dot: { position: 'absolute', top: (TRACK_H - DOT) / 2, width: DOT, height: DOT, borderRadius: DOT / 2 },
  was: { borderWidth: 2, borderColor: paper.color.accentCobalt, backgroundColor: paper.color.bg },
  now: { backgroundColor: paper.color.accentCobalt },
  arrow: { position: 'absolute', top: (TRACK_H - ARROW) / 2, width: ARROW, height: ARROW, alignItems: 'center', justifyContent: 'center' },
  reason: { color: paper.color.textSecondary, fontSize: 13, lineHeight: 18 },
});
