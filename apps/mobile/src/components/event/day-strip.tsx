import { StyleSheet, Text, View } from 'react-native';
import { minuteOfDay, startOfDay, addDays, type EngineSettings, type Instant } from '@parabolic/shared';
import { paper } from '@/design/paper-tokens';
import { type StripBlock } from '@/state/event-editor';

/**
 * The day from the start to the end of the workday as one line: fixed events, approved tasks and the new event
 * (outlined), so it is clear where it lands. Decorative; the sentence beside it carries the information.
 */
export function DayStrip({ day, blocks, settings, width }: { day: Instant; blocks: StripBlock[]; settings: EngineSettings; width: number }) {
  const tz = settings.timeZone;
  const d0 = startOfDay(day, tz);
  const d1 = addDays(d0, 1, tz);
  const mins = (t: Instant) => (t >= d1 ? 24 * 60 : minuteOfDay(t, tz));
  // The workday, widened to take in anything outside it so no block is cut off.
  const lo = Math.floor(Math.min(settings.workdayStart, ...blocks.map(b => mins(b.start))) / 60) * 60;
  const hi = Math.ceil(Math.max(settings.workdayEnd, ...blocks.map(b => mins(b.end))) / 60) * 60;
  const px = (m: number) => ((m - lo) / (hi - lo)) * width;
  const ticks: number[] = [];
  for (let m = Math.ceil(lo / 180) * 180; m < hi; m += 180) ticks.push(m);
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View style={[styles.track, { width }]}>
        {blocks.map((b, i) => (
          <View key={i} style={[styles.block, { left: px(mins(b.start)), width: Math.max(4, px(mins(b.end)) - px(mins(b.start))) },
            b.kind === 'event' && { backgroundColor: paper.color.textSecondary + '59' },
            b.kind === 'task' && { backgroundColor: paper.color.accentCobalt + '59' },
            b.kind === 'draft' && styles.draft]} />
        ))}
      </View>
      <View style={{ width, height: 16, marginTop: 6 }}>
        {ticks.map(m => <Text key={m} style={[styles.tick, { left: Math.max(0, px(m) - 8) }]}>{String(m / 60).padStart(2, '0')}</Text>)}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  track: { height: 26, borderRadius: 8, backgroundColor: paper.color.surfaceChip, overflow: 'hidden' },
  block: { position: 'absolute', top: 0, bottom: 0, borderRadius: 8 },
  draft: { backgroundColor: paper.color.accentCobalt, borderWidth: 2, borderColor: paper.color.textPrimary },
  tick: { position: 'absolute', top: 0, color: paper.color.textTertiary, fontSize: 11, lineHeight: 14, fontVariant: ['tabular-nums'] },
});
