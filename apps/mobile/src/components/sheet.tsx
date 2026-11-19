import { useId, useState, type ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View, useWindowDimensions, type StyleProp, type ViewStyle } from 'react-native';
import { router, usePathname } from 'expo-router';
import { ModalBottomSheet } from '@swmansion/react-native-bottom-sheet';
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg';
import { Button, CloseButton, T } from '@/design/primitives';
import { paper } from '@/design/paper-tokens';
import { ascendingSheetDetents, sheetOpenDetents } from '@/components/sheet-detents';

/** The glow at the top of a sheet: cobalt, or amber when the sheet is waiting on a decision. */
const TONE = { cobalt: paper.color.accentCobalt, amber: paper.color.accentYellow } as const;

/**
 * The frame of every bottom sheet (Paper: "Round 5 / Sheet" boards): a soft glow, a round close button, a large title,
 * a scrolling body and one pinned action that says what will happen. The surface is solid.
 * Snap points and the drag come from Software Mansion's native bottom sheet (`@swmansion/react-native-bottom-sheet`).
 */
export function Sheet({ title, tone = 'cobalt', footer, footerExtra, footerNote, contentStyle, children }: {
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
  const open = sheetOpenDetents(usePathname());
  const { height: sheetHeight } = useWindowDimensions();
  const detents = ascendingSheetDetents([0, open[0], open[1]], { sheetHeight });
  const [index, setIndex] = useState(1);
  const close = () => setIndex(0);
  return (
    <ModalBottomSheet
      detents={detents}
      index={Math.min(index, Math.max(0, detents.length - 1))}
      onIndexChange={i => setIndex(i)}
      onSettle={i => { if (i === 0) { if (router.canGoBack()) router.back(); else router.replace('/'); } }}
      onCloseRequest={close}
      scrimColor={paper.color.scrim}
      scrimAccessibilityLabel="Close"
      surfaceStyle={styles.surface}
      surface={<View style={[StyleSheet.absoluteFill, { backgroundColor: paper.color.sheet }]} />}
    >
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
        <View style={styles.grabber} />
        <View style={styles.top}><CloseButton onPress={close} /></View>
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
    </ModalBottomSheet>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  surface: { borderTopLeftRadius: 30, borderTopRightRadius: 30, borderCurve: 'continuous' },
  glow: { position: 'absolute', left: 0, right: 0, top: 0, height: 220 },
  grabber: { alignSelf: 'center', width: 36, height: 4, borderRadius: 2, backgroundColor: paper.color.grabber, marginTop: 8 },
  top: { paddingHorizontal: paper.space.lg, paddingTop: 12 },
  body: { paddingHorizontal: 20, paddingTop: 16, paddingBottom: 24, gap: 16 },
  title: { ...paper.type.headline },
  footer: { paddingHorizontal: paper.space.lg, paddingTop: 8, paddingBottom: 20, gap: 8 },
});
