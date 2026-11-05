import { type ReactNode } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { GlowBackground } from '@/components/home/glow-background';
import { BackButton, T } from '@/design/primitives';
import { Press } from '@/components/press';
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
          <BackButton onPress={onBack} />
          <View style={styles.progress} accessibilityRole="progressbar" accessibilityLabel={`Step ${step} of ${STEP_COUNT}`}
            accessibilityValue={{ min: 0, max: STEP_COUNT, now: step }}>
            {Array.from({ length: STEP_COUNT }).map((_, i) => (
              <View key={i} style={[styles.seg, i < step && { backgroundColor: paper.color.accentCobalt }]} />
            ))}
          </View>
          <Press to={0.96} accessibilityRole="button" accessibilityLabel="Skip setup" onPress={() => { haptic.tick(); onSkip?.(); }} style={styles.skip}>
            <T v="body" c={paper.color.textSecondary} style={{ ...paper.type.label, fontWeight: '700' }}>Skip</T>
          </Press>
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

export function TextLink({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Press to={0.96} accessibilityRole="button" accessibilityLabel={label} onPress={() => { haptic.tick(); onPress(); }} style={styles.link}>
      <T v="body" c={paper.color.textSecondary} style={{ ...paper.type.label, fontWeight: '700' }}>{label}</T>
    </Press>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: paper.color.bg },
  top: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: paper.space.lg, paddingTop: 8, height: 60 },
  progress: { flex: 1, flexDirection: 'row', gap: 6 },
  seg: { flex: 1, height: 4, borderRadius: 2, backgroundColor: paper.color.surfaceSelected },
  skip: { minWidth: 44, height: 44, alignItems: 'flex-end', justifyContent: 'center' },
  body: { paddingHorizontal: paper.space.lg, paddingBottom: 24, gap: paper.space.lg },
  copy: { gap: 12, marginTop: 28 },
  title: { ...paper.type.headline, fontSize: 36, lineHeight: 40, letterSpacing: -1.1 },
  titleLarge: { fontSize: 48, lineHeight: 52, letterSpacing: -1.9 },
  subtitle: { ...paper.type.bodyLg, fontSize: 15, lineHeight: 22 },
  footer: { paddingHorizontal: paper.space.lg, paddingBottom: 12, gap: 4, alignItems: 'center' },
  link: { minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
});
