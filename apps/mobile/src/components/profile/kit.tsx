import { type ReactNode } from 'react';
import Animated from 'react-native-reanimated';
import { Pressable, ScrollView, StyleSheet, Switch, View, type StyleProp, type ViewStyle } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { GlowBackground } from '@/components/home/glow-background';
import { Icon, T } from '@/design/primitives';
import { paper } from '@/design/paper-tokens';
import { haptic } from '@/design/motion';
import { enter } from '@/design/transitions';

/** Shared frame for the Profile screens: glow, round back control, large title, scrolling body. */
export function ProfileScreen({ title, children }: { title: string; children: ReactNode }) {
  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <GlowBackground />
      <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back" hitSlop={4}
          onPress={() => { haptic.tap(); if (router.canGoBack()) router.back(); else router.replace('/'); }}
          style={({ pressed }) => [styles.back, pressed && { opacity: paper.opacity.pressed }]}>
          <Icon n="left" s={20} c={paper.color.icon} w={2} />
        </Pressable>
        <Animated.View entering={enter.surface()}>
          <T v="display" c={paper.color.textPrimary} style={styles.title} accessibilityRole="header">{title}</T>
        </Animated.View>
        {children}
      </ScrollView>
    </SafeAreaView>
  );
}

export function GlassCard({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function Caps({ children }: { children: ReactNode }) {
  return <T v="eyebrow" c={paper.color.textTertiary} style={styles.caps}>{children}</T>;
}

export function Note({ children }: { children: ReactNode }) {
  return <T v="caption" c={paper.color.textTertiary} style={styles.note}>{children}</T>;
}

export function Tag({ label }: { label: string }) {
  return (
    <View style={styles.tag}>
      <T v="caption" c={paper.color.accentYellow} style={{ fontWeight: '700' }}>{label}</T>
    </View>
  );
}

export function Hairline() {
  return <View style={styles.hairline} />;
}

export function ProgressBar({ value, label }: { value: number; label: string }) {
  return (
    <View accessibilityRole="progressbar" accessibilityLabel={label} accessibilityValue={{ min: 0, max: 100, now: Math.round(value * 100) }} style={styles.track}>
      <View style={[styles.fill, { width: `${Math.max(0, Math.min(1, value)) * 100}%` }]} />
    </View>
  );
}

export function Toggle({ label, hint, value, onChange }: { label: string; hint: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <View style={styles.toggleRow}>
      <View style={{ flex: 1, gap: 2 }}>
        <T v="body" c={paper.color.textPrimary} style={styles.rowTitle}>{label}</T>
        <T v="caption" c={paper.color.textSecondary} style={paper.type.caption}>{hint}</T>
      </View>
      <Switch value={value} onValueChange={v => { haptic.tick(); onChange(v); }} accessibilityLabel={label}
        trackColor={{ true: paper.color.path, false: paper.color.surfaceSelected }} thumbColor={paper.color.textPrimary} />
    </View>
  );
}

/** − value + pill. Both buttons are 44 pt tall and announce their effect. */
export function Stepper({ label, display, onStep }: { label: string; display: string; onStep: (dir: -1 | 1) => void }) {
  return (
    <View style={styles.stepper} accessibilityRole="adjustable" accessibilityLabel={label} accessibilityValue={{ text: display }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={e => onStep(e.nativeEvent.actionName === 'increment' ? 1 : -1)}>
      <Pressable accessibilityRole="button" accessibilityLabel={`${label}, less`} onPress={() => { haptic.tick(); onStep(-1); }} style={styles.stepBtn}>
        <Icon n="minus" s={16} c={paper.color.textPrimary} w={2} />
      </Pressable>
      <T v="body" c={paper.color.textPrimary} style={[styles.stepValue, { fontVariant: ['tabular-nums'] }]}>{display}</T>
      <Pressable accessibilityRole="button" accessibilityLabel={`${label}, more`} onPress={() => { haptic.tick(); onStep(1); }} style={styles.stepBtn}>
        <Icon n="plus" s={16} c={paper.color.textPrimary} w={2} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: paper.color.bg },
  body: { paddingHorizontal: paper.space.lg, paddingBottom: 48, gap: paper.space.md },
  back: { width: 44, height: 44, borderRadius: paper.radius.full, backgroundColor: paper.color.surfaceGlassStrong, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
  title: { ...paper.type.headline, marginTop: 6, marginBottom: 6 },
  card: { backgroundColor: paper.color.surfaceGlass, borderWidth: 1, borderColor: paper.color.surfaceChip, borderRadius: paper.radius.xl, padding: 20, gap: 14 },
  caps: { letterSpacing: 1.1 },
  note: { paddingHorizontal: 4 },
  tag: { backgroundColor: paper.color.priorityFill, borderRadius: paper.radius.full, paddingHorizontal: 10, height: 24, justifyContent: 'center' },
  hairline: { height: StyleSheet.hairlineWidth, backgroundColor: paper.color.surfaceChip },
  track: { height: 6, borderRadius: 3, backgroundColor: paper.color.surfaceChip, overflow: 'hidden' },
  fill: { height: 6, borderRadius: 3, backgroundColor: paper.color.accentCyan },
  toggleRow: { flexDirection: 'row', alignItems: 'center', gap: 16, minHeight: 44 },
  rowTitle: { ...paper.type.bodyLg, fontWeight: '700' },
  stepper: { flexDirection: 'row', alignItems: 'center', backgroundColor: paper.color.surfaceChip, borderRadius: paper.radius.full, height: 44, paddingHorizontal: 2 },
  stepBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  stepValue: { minWidth: 60, textAlign: 'center', fontWeight: '700' },
});
