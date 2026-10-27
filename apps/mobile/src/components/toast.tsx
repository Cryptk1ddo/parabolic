import { useEffect } from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';
import Animated, { FadeInDown, FadeOutDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon } from '@/design/primitives';
import { color, radius } from '@/design/tokens';
import { haptic } from '@/design/motion';
import { useStore } from '@/state/store';

/** One toast at a time. Undoable actions stay visible longer. */
export function ToastHost() {
  const toast = useStore(s => s.toast);
  const clear = useStore(s => s.clearToast);
  const insets = useSafeAreaInsets();
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(clear, toast.undo ? 5500 : 3200);
    return () => clearTimeout(t);
  }, [toast, clear]);
  if (!toast) return null;
  return (
    <Animated.View key={toast.id} entering={FadeInDown.springify().damping(30)} exiting={FadeOutDown}
      accessibilityLiveRegion="polite" accessibilityRole="alert"
      style={[styles.toast, { bottom: insets.bottom + 92 }]}>
      <Text style={styles.msg} numberOfLines={2}>{toast.message}</Text>
      {toast.undo && (
        <Pressable accessibilityRole="button" accessibilityLabel="Undo" hitSlop={8} style={styles.undo}
          onPress={() => { toast.undo?.(); clear(); haptic.tap(); }}>
          <Icon n="undo" s={14} c={color.bg} w={2} />
          <Text style={styles.undoLabel}>Undo</Text>
        </Pressable>
      )}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  toast: {
    position: 'absolute', left: 14, right: 14, backgroundColor: color.text, borderRadius: radius.lg + 1,
    paddingVertical: 12, paddingLeft: 16, paddingRight: 10, flexDirection: 'row', alignItems: 'center', gap: 12,
    shadowColor: '#000', shadowOpacity: 0.4, shadowRadius: 20, shadowOffset: { width: 0, height: 10 }, elevation: 12,
  },
  msg: { flex: 1, color: color.bg, fontSize: 13.5, fontWeight: '500', lineHeight: 18 },
  undo: { flexDirection: 'row', alignItems: 'center', gap: 5, height: 34, paddingHorizontal: 11, borderRadius: 10, backgroundColor: 'rgba(0,0,0,0.08)' },
  undoLabel: { color: color.bg, fontWeight: '700', fontSize: 13 },
});
