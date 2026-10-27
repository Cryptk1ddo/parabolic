import { Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { Icon, T } from '@/design/primitives';
import { color } from '@/design/tokens';
import { haptic } from '@/design/motion';

/** Top-left back control for screens opened from Home or Day. Falls back to Home on a cold start. */
export function BackHeader({ label = 'Back' }: { label?: string }) {
  return (
    <View style={styles.row}>
      <Pressable accessibilityRole="button" accessibilityLabel={label} hitSlop={8}
        onPress={() => { haptic.tap(); if (router.canGoBack()) router.back(); else router.replace('/'); }}
        style={({ pressed }) => [styles.btn, pressed && { opacity: 0.6 }]}>
        <Icon n="left" s={20} c={color.text} />
        <T v="body" c={color.text}>{label}</T>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { height: 44, justifyContent: 'center', paddingHorizontal: 8 },
  btn: { flexDirection: 'row', alignItems: 'center', gap: 2, height: 44, paddingRight: 12, alignSelf: 'flex-start' },
});
