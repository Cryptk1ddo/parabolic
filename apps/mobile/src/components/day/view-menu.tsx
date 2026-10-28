import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, FadeOut, withSpring, withTiming } from 'react-native-reanimated';
import { Press } from '@/components/press';
import { Icon } from '@/design/primitives';
import { paper } from '@/design/paper-tokens';
import { haptic, spring } from '@/design/motion';
import { VIEW_OPTIONS, type TimelineView } from '@/state/timeline';

/** The menu grows out of the chip it hangs from: a short rise and scale on the same spring as every small control. */
const popIn = () => {
  'worklet';
  return {
    initialValues: { opacity: 0, transform: [{ translateY: -8 }, { scale: 0.94 }] },
    animations: { opacity: withTiming(1, { duration: 120 }), transform: [{ translateY: withSpring(0, spring.snappy) }, { scale: withSpring(1, spring.snappy) }] },
  };
};

/** The view dropdown. Its scrim covers everything under the chip row; tapping it closes the menu. */
export function ViewMenu({ top, value, hints, onSelect, onClose }: {
  top: number; value: TimelineView; hints: Record<TimelineView, string>; onSelect(v: TimelineView): void; onClose(): void;
}) {
  return (
    <>
      <Animated.View entering={FadeIn.duration(140)} exiting={FadeOut.duration(120)} style={[styles.scrim, { top }]}>
        <Pressable accessibilityRole="button" accessibilityLabel="Close view menu" style={StyleSheet.absoluteFill} onPress={onClose} />
      </Animated.View>
      <Animated.View entering={popIn} exiting={FadeOut.duration(100)} style={[styles.menu, { top: top + 6 }]} accessibilityViewIsModal>
        {VIEW_OPTIONS.map(o => {
          const on = o.value === value;
          return (
            <Press key={o.value} to={0.97} accessibilityRole="menuitem" accessibilityState={{ selected: on }} accessibilityLabel={`${o.label}, ${hints[o.value]}`}
              onPress={() => { haptic.tick(); onSelect(o.value); }} style={[styles.item, on && styles.itemOn]}>
              <View style={{ flex: 1, gap: 1 }}>
                <Text style={styles.label}>{o.label}</Text>
                <Text style={styles.hint}>{hints[o.value]}</Text>
              </View>
              {on && <Icon n="check" s={16} c={paper.color.accentCyan} w={2.6} />}
            </Press>
          );
        })}
        <View style={styles.rule} />
        <Text style={styles.note}>The energy curve shows in Today only.</Text>
      </Animated.View>
    </>
  );
}

const styles = StyleSheet.create({
  scrim: { position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: paper.color.scrim, zIndex: 6 },
  menu: { position: 'absolute', left: 16, width: 244, backgroundColor: paper.color.menu, borderRadius: paper.radius.lg + 2, borderWidth: 1, borderColor: paper.color.surfaceChip, padding: 6, zIndex: 7 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52, paddingHorizontal: 12, borderRadius: paper.radius.md },
  itemOn: { backgroundColor: paper.color.surfaceChip },
  label: { color: paper.color.textPrimary, fontSize: 16, fontWeight: '700' },
  hint: { color: paper.color.textSecondary, fontSize: 12, fontWeight: '400' },
  rule: { height: StyleSheet.hairlineWidth, backgroundColor: paper.color.surfaceChip, marginVertical: 4, marginHorizontal: 12 },
  note: { color: paper.color.textTertiary, fontSize: 12, fontWeight: '400', paddingHorizontal: 12, paddingTop: 4, paddingBottom: 8 },
});
