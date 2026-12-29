import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { Extrapolation, interpolate, useAnimatedStyle, type SharedValue } from 'react-native-reanimated';
import { Icon } from '@/design/primitives';
import { paper } from '@/design/paper-tokens';
import { haptic } from '@/design/motion';
import { FIRST_PAGE, PAGE } from './pages';
import { LABS } from '@/state/labs';

/**
 * One control, three forms. On Home it is a "Search" pill. Swiping right to Holding co., it widens into
 * "Ask Atlas", which opens Delegate. Swiping left to the Timeline, the label fades, the magnifier shrinks
 * into a dot and the pill settles into three page dots. Every value is a function of the pager position
 * `pos` (0 Holding co., 1 Home, 2 Timeline), so it follows the finger and reverses exactly. Tapping a dot
 * goes to that page; tapping the current dot opens search. Without labs there is no Holding co.: two dots, no
 * "Ask Atlas", and pulling past Home changes nothing.
 */
export function PagerIndicator({ pos, page, bottom, onSearch, onAtlas, onPage }: {
  pos: SharedValue<number>; page: number; bottom: number; onSearch(): void; onAtlas(): void; onPage(n: number): void;
}) {
  // left = 0 on Home, 1 on Holding co.; right = 0 on Home, 1 on the Timeline
  const box = useAnimatedStyle(() => {
    const right = Math.min(1, Math.max(0, pos.value - PAGE.home));
    const left = Math.min(1, Math.max(0, PAGE.home - Math.max(FIRST_PAGE, pos.value)));
    return {
      width: right > 0 ? interpolate(right, [0, 0.5, 1], [100, 76, 74], Extrapolation.CLAMP) : interpolate(left, [0, 1], [100, 128], Extrapolation.CLAMP),
      height: interpolate(right, [0, 0.5, 1], [34, 30, 28], Extrapolation.CLAMP),
    };
  });
  const label = useAnimatedStyle(() => {
    const away = Math.min(1, Math.abs(Math.max(FIRST_PAGE, pos.value) - PAGE.home));
    return { opacity: interpolate(away, [0, 0.35], [1, 0], Extrapolation.CLAMP), transform: [{ scale: interpolate(away, [0, 0.35], [1, 0.7], Extrapolation.CLAMP) }] };
  });
  const atlas = useAnimatedStyle(() => {
    const left = Math.min(1, Math.max(0, PAGE.home - pos.value));
    return { opacity: interpolate(left, [0.4, 0.9], [0, 1], Extrapolation.CLAMP), transform: [{ scale: interpolate(left, [0.4, 0.9], [0.8, 1], Extrapolation.CLAMP) }] };
  });
  const dots = useAnimatedStyle(() => ({ opacity: interpolate(Math.min(1, Math.max(0, pos.value - PAGE.home)), [0.25, 0.8], [0, 1], Extrapolation.CLAMP) }));
  const useDot = (i: number) => useAnimatedStyle(() => ({
    width: interpolate(Math.abs(pos.value - i), [0, 1], [14, 7], Extrapolation.CLAMP),
    opacity: interpolate(Math.abs(pos.value - i), [0, 1], [0.95, 0.3], Extrapolation.CLAMP),
  }));
  const d0 = useDot(PAGE.holding);
  const d1 = useDot(PAGE.home);
  const d2 = useDot(PAGE.timeline);
  const names = ['Holding co.', 'Home', 'Timeline'].slice(FIRST_PAGE);

  return (
    <View pointerEvents="box-none" style={[styles.wrap, { bottom }]}>
      <Animated.View style={[styles.pill, box]}>
        <Animated.View pointerEvents="none" style={[styles.label, label]}>
          <Icon n="search" s={14} />
          <Text style={styles.labelText}>Search</Text>
        </Animated.View>
        {LABS && (
          <Animated.View pointerEvents="none" style={[styles.label, atlas]}>
            <Icon n="spark" s={14} />
            <Text style={styles.labelText}>Ask Atlas</Text>
          </Animated.View>
        )}
        <Animated.View pointerEvents="none" style={[styles.dots, dots]}>
          {LABS && <Animated.View style={[styles.dot, d0]} />}
          <Animated.View style={[styles.dot, d1]} />
          <Animated.View style={[styles.dot, d2]} />
        </Animated.View>
        {page === PAGE.home ? (
          <Pressable accessibilityRole="button" accessibilityLabel="Search" style={StyleSheet.absoluteFill} hitSlop={6}
            onPress={() => { haptic.tap(); onSearch(); }} />
        ) : page === PAGE.holding ? (
          <Pressable accessibilityRole="button" accessibilityLabel="Ask Atlas" accessibilityHint="Opens Delegate" style={StyleSheet.absoluteFill} hitSlop={6}
            onPress={() => { haptic.tap(); onAtlas(); }} />
        ) : (
          <View style={[StyleSheet.absoluteFill, styles.thirds]}>
            {names.map((n, i) => {
              const at = i + FIRST_PAGE;
              return (
                <Pressable key={n} accessibilityRole="button" accessibilityLabel={at === page ? `Page ${i + 1} of ${names.length}, ${n}. Search` : `Go to ${n}`} style={styles.third}
                  hitSlop={{ top: 8, bottom: 8, left: i === 0 ? 8 : 0, right: i === names.length - 1 ? 8 : 0 }}
                  onPress={() => { if (at === page) { haptic.tap(); onSearch(); } else { haptic.tick(); onPage(at); } }} />
              );
            })}
          </View>
        )}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  pill: { backgroundColor: paper.color.surfaceSolid, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', borderRadius: 16 },
  label: { position: 'absolute', flexDirection: 'row', alignItems: 'center', gap: 7 },
  labelText: { color: paper.color.textPrimary, fontSize: 15, fontWeight: '700' },
  dots: { position: 'absolute', flexDirection: 'row', alignItems: 'center', gap: 8 },
  dot: { height: 7, borderRadius: 4, backgroundColor: paper.color.textPrimary },
  thirds: { flexDirection: 'row' },
  third: { flex: 1 },
});
