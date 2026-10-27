import { type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { GlowBackground } from '@/components/home/glow-background';
import { Icon, T } from '@/design/primitives';
import { paper } from '@/design/paper-tokens';
import { haptic } from '@/design/motion';

export const STEP_COUNT = 5; // progress segments, shown on steps 1-5

/** Shared frame for the onboarding steps: glow, back and skip controls, progress, scrolling body, pinned footer. */
export function OnboardingFrame({ step, onBack, onSkip, title, subtitle, children, footer, scroll = true, large }: {
  step: number; large?: boolean; onBack?: () => void; onSkip?: () => void; title: string; subtitle?: string; children?: ReactNode; footer: ReactNode; scroll?: boolean;
}) {
  const bar = step >= 1 && step <= STEP_COUNT;
  const Body = scroll ? ScrollView : View;
  return (
    <SafeAreaView style={styles.screen}>
      <GlowBackground />
      {bar && (
        <View style={styles.top}>
          <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={() => { haptic.tap(); onBack?.(); }}
            style={({ pressed }) => [styles.back, pressed && { opacity: paper.opacity.pressed }]}>
            <Icon n="left" s={20} c={paper.color.icon} w={2} />
          </Pressable>
          <View style={styles.progress} accessibilityRole="progressbar" accessibilityLabel={`Step ${step} of ${STEP_COUNT}`}
            accessibilityValue={{ min: 0, max: STEP_COUNT, now: step }}>
            {Array.from({ length: STEP_COUNT }).map((_, i) => (
              <View key={i} style={[styles.seg, i < step && { backgroundColor: paper.color.accentCyan }]} />
            ))}
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel="Skip setup" onPress={() => { haptic.tick(); onSkip?.(); }} style={styles.skip}>
            <T v="body" c={paper.color.textSecondary} style={{ ...paper.type.label, fontWeight: '600' }}>Skip</T>
          </Pressable>
        </View>
      )}
      <Body style={{ flex: 1 }} {...(scroll ? { contentContainerStyle: styles.body, keyboardShouldPersistTaps: 'handled' as const, automaticallyAdjustKeyboardInsets: true } : {})}>
        <View style={[styles.copy, !scroll && styles.body]}>
          <T v="display" c={paper.color.textPrimary} accessibilityRole="header" style={[styles.title, large && styles.titleLarge]}>{title}</T>
          {subtitle ? <T v="body" c={paper.color.textSecondary} style={styles.subtitle}>{subtitle}</T> : null}
        </View>
        {children}
      </Body>
      <View style={styles.footer}>{footer}</View>
    </SafeAreaView>
  );
}

export function PillButton({ label, onPress, icon }: { label: string; onPress: () => void; icon?: string }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={() => { haptic.tap(); onPress(); }}
      style={({ pressed }) => [styles.pill, pressed && { opacity: paper.opacity.pressed }]}>
      {icon ? <Icon n={icon} s={16} c={paper.color.bg} w={2.2} /> : null}
      <T v="body" c={paper.color.bg} style={paper.type.button}>{label.toUpperCase()}</T>
    </Pressable>
  );
}

export function TextLink({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={() => { haptic.tick(); onPress(); }} style={styles.link}>
      <T v="body" c={paper.color.textSecondary} style={{ ...paper.type.label, fontWeight: '600' }}>{label}</T>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: paper.color.bg },
  top: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: paper.space.lg, paddingTop: 8, height: 60 },
  back: { width: 44, height: 44, borderRadius: paper.radius.full, backgroundColor: paper.color.surfaceGlassStrong, alignItems: 'center', justifyContent: 'center' },
  progress: { flex: 1, flexDirection: 'row', gap: 6 },
  seg: { flex: 1, height: 4, borderRadius: 2, backgroundColor: paper.color.surfaceSelected },
  skip: { minWidth: 44, height: 44, alignItems: 'flex-end', justifyContent: 'center' },
  body: { paddingHorizontal: paper.space.lg, paddingBottom: 24, gap: paper.space.lg },
  copy: { gap: 12, marginTop: 28 },
  title: { ...paper.type.headline, fontSize: 36, lineHeight: 40, letterSpacing: -1.1 },
  titleLarge: { fontSize: 48, lineHeight: 52, letterSpacing: -1.9 },
  subtitle: { ...paper.type.bodyLg, fontSize: 16, lineHeight: 22 },
  footer: { paddingHorizontal: paper.space.lg, paddingBottom: 12, gap: 4, alignItems: 'center' },
  pill: { alignSelf: 'stretch', minHeight: 56, borderRadius: paper.radius.full, backgroundColor: paper.color.textPrimary, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  link: { minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
});
