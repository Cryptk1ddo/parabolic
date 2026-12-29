import { useEffect } from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';
import Animated, { FadeInDown, FadeOutDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon } from '@/design/primitives';

import { haptic } from '@/design/motion';
import { useStore } from '@/state/store';
import { paper } from '@/design/paper-tokens';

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
      <Text style={styles.msg} numberOfLines={3}>{toast.message}</Text>
      {toast.undo && (
        // Undo clears first: one that refuses says why in a new toast.
        <Pressable accessibilityRole="button" accessibilityLabel="Undo" hitSlop={8} style={styles.undo}
          onPress={() => { const { undo } = toast; clear(); undo?.(); haptic.tap(); }}>
          <Icon n="undo" s={14} c={paper.color.accentCobalt} />
          <Text style={styles.undoLabel}>Undo</Text>
        </Pressable>
      )}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  toast: {
    position: 'absolute', left: 14, right: 14, backgroundColor: paper.color.menu, borderWidth: 1, borderColor: paper.color.surfaceChip, borderRadius: 999,
    paddingVertical: 10, paddingLeft: 20, paddingRight: 10, minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 12,
    shadowColor: paper.color.shadow, shadowOpacity: 0.4, shadowRadius: 20, shadowOffset: { width: 0, height: 10 }, elevation: 12,
  },
  msg: { flex: 1, color: paper.color.textPrimary, fontSize: 15, fontWeight: '700', lineHeight: 18 },
  undo: { flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 44, paddingHorizontal: 12, borderRadius: 999 },
  undoLabel: { color: paper.color.accentCobalt, fontWeight: '700', fontSize: 15 },
});
