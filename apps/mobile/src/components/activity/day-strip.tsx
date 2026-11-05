import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { paper } from '@/design/paper-tokens';
import type { DayStrip as Strip, StripKind } from '@/state/activity-day';

const H = 30;

/** Fills and outlines per kind. Done is path green, fixed is indigo, planned is an outline, a pending move is amber. */
const LOOK: Record<StripKind, object> = {
  done: { backgroundColor: paper.color.accentCobalt, borderRadius: 2 },
  event: { backgroundColor: paper.color.textSecondary, opacity: 0.75 },
  task: { borderWidth: 1.5, borderColor: '#F7FAFF80' },
  now: { backgroundColor: paper.color.accentCobalt },
  from: { borderWidth: 1.5, borderColor: paper.color.accentYellow, borderStyle: 'dashed', opacity: 0.6 },
  to: { borderWidth: 1.5, borderColor: paper.color.accentYellow, backgroundColor: paper.color.surfaceChip },
};

/** Today in one bar: what's fixed, what got done, what the plan holds, and where now is (Paper: "Round 7 / Activity"). */
export function DayStrip({ strip, label, tone = paper.color.accentCobalt }: { strip: Strip; label: string; tone?: string }) {
  const [w, setW] = useState(0);
  const px = (f: number) => Math.round(f * w);
  return (
    <View accessible accessibilityLabel={label} style={styles.wrap}>
      <View style={styles.track} onLayout={e => setW(e.nativeEvent.layout.width)}>
        {w > 0 && (
          <>
            {strip.now != null && <View style={[styles.past, { width: px(strip.now) }]} />}
            {strip.segments.map(s => (
              <View key={s.id} style={[styles.seg, { left: px(s.x), width: Math.max(4, px(s.w)) }, s.kind === 'done' && styles.tick, LOOK[s.kind]]} />
            ))}
            {strip.now != null && <View style={[styles.now, { left: px(strip.now) - 1, backgroundColor: tone }]} />}
          </>
        )}
      </View>
      <View style={styles.ticks}>
        {w > 0 && strip.ticks.map((t, i) => {
          const edge = i === 0 ? 0 : i === strip.ticks.length - 1 ? -16 : -8;
          return <Text key={t.label + i} style={[styles.tickText, { left: px(t.x) + edge }]}>{t.label}</Text>;
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 6 },
  track: { height: H, borderRadius: 8, backgroundColor: paper.color.surfaceChip, overflow: 'hidden' },
  past: { position: 'absolute', left: 0, top: 0, bottom: 0, backgroundColor: '#DCE8FF0D' },
  seg: { position: 'absolute', top: 6, height: H - 12, borderRadius: 3 },
  tick: { width: 4 },
  now: { position: 'absolute', top: 0, width: 2, height: H },
  ticks: { height: 14 },
  tickText: { position: 'absolute', width: 16, textAlign: 'center', color: paper.color.textTertiary, fontSize: 11, lineHeight: 14, fontWeight: '700', fontVariant: ['tabular-nums'] },
});
