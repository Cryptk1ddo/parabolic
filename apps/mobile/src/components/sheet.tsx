import { useId, type ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg';
import { Button, CloseButton, T } from '@/design/primitives';
import { paper } from '@/design/paper-tokens';

/** The glow at the top of a sheet takes the colour of what the sheet is for. */
const TONE = { cyan: paper.color.accentCobalt, indigo: paper.color.accentIndigo, amber: paper.color.accentYellow, violet: paper.color.accentViolet } as const;

/**
 * The frame of every bottom sheet (Paper: "Round 5 / Sheet" boards): a soft glow, a round close button, a large title,
 * a scrolling body and one pinned action that says what will happen. The surface is solid. The sheet's own grabber and
 * corners come from the route options in `_layout.tsx`.
 */
export function Sheet({ title, tone = 'cyan', footer, footerExtra, footerNote, contentStyle, children }: {
  title?: string;
  tone?: keyof typeof TONE;
  footer?: { label: string; onPress(): void; disabled?: boolean };
  /** Secondary actions under the pinned one, e.g. Decline. */
  footerExtra?: ReactNode;
  /** One quiet line above the pinned action. */
  footerNote?: string;
  contentStyle?: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  const id = useId().replace(/:/g, '');
  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.screen}>
      <View pointerEvents="none" style={styles.glow}>
        <Svg width="100%" height="100%">
          <Defs>
            <RadialGradient id={id} cx="50%" cy="0%" rx="70%" ry="100%">
              <Stop offset="0" stopColor={TONE[tone]} stopOpacity={0.2} />
              <Stop offset="1" stopColor={TONE[tone]} stopOpacity={0} />
            </RadialGradient>
          </Defs>
          <Rect width="100%" height="100%" fill={`url(#${id})`} />
        </Svg>
      </View>
      <View style={styles.top}><CloseButton /></View>
      <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={[styles.body, contentStyle]}>
        {title ? <T v="display" c={paper.color.textPrimary} accessibilityRole="header" style={styles.title}>{title}</T> : null}
        {children}
      </ScrollView>
      {footer && (
        <View style={styles.footer}>
          {footerNote ? <T v="caption" c={paper.color.textSecondary} style={{ textAlign: 'center' }}>{footerNote}</T> : null}
          <Button label={footer.label} onPress={footer.onPress} disabled={footer.disabled} />
          {footerExtra}
        </View>
      )}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: paper.color.sheet },
  glow: { position: 'absolute', left: 0, right: 0, top: 0, height: 220 },
  top: { paddingHorizontal: paper.space.lg, paddingTop: 24 },
  body: { paddingHorizontal: 20, paddingTop: 16, paddingBottom: 24, gap: 16 },
  title: { ...paper.type.headline },
  footer: { paddingHorizontal: paper.space.lg, paddingTop: 8, paddingBottom: 20, gap: 8 },
});
