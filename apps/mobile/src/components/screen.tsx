import { type ReactNode } from 'react';
import { ScrollView, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { GlowBackground } from '@/components/home/glow-background';
import { BackButton, T } from '@/design/primitives';
import { paper } from '@/design/paper-tokens';

/** The frame every pushed screen shares: glow, round back control, large title, scrolling body. */
export function Screen({ title, children, embedded = false }: { title: string; children: ReactNode; embedded?: boolean }) {
  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <GlowBackground />
      <ScrollView contentContainerStyle={[styles.body, embedded && styles.embedded]} showsVerticalScrollIndicator={false}>
        {!embedded && <BackButton />}
        <T v="display" c={paper.color.textPrimary} style={styles.title} accessibilityRole="header">{title}</T>
        {children}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: paper.color.bg },
  body: { paddingHorizontal: paper.space.lg, paddingBottom: 48, gap: paper.space.md },
  embedded: { paddingTop: 12, paddingBottom: 170 },
  title: { ...paper.type.headline, marginTop: 6, marginBottom: 6 },
});
