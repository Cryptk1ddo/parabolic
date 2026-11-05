import { type ReactNode } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BackButton } from '@/design/primitives';
import { paper } from '@/design/paper-tokens';

const C = paper.color;

/**
 * The frame of every pushed Holding co. screen (Paper: "Holding co. (Delegate)" 4, 5, 10, 11, 15):
 * back control and an optional right element in one 44 pt row, a scrolling body, and actions pinned at the bottom.
 */
export function HoldingFrame({ right, footer, children }: { right?: ReactNode; footer?: ReactNode; children: ReactNode }) {
  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom']}>
      <Svg style={StyleSheet.absoluteFill} pointerEvents="none" width="100%" height={420}>
        <Defs>
          <RadialGradient id="holding-frame" cx="50%" cy="0" rx="70%" ry="100%">
            <Stop offset="0" stopColor={C.accentIndigo} stopOpacity={0.22} />
            <Stop offset="1" stopColor={C.bg} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect x={0} y={0} width="100%" height={420} fill="url(#holding-frame)" />
      </Svg>
      <View style={styles.top}>
        <BackButton />
        {right}
      </View>
      <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">{children}</ScrollView>
      {footer ? <View style={styles.footer}>{footer}</View> : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.bg },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingTop: 8, minHeight: 52 },
  body: { paddingHorizontal: 16, paddingTop: 16, paddingBottom: 32 },
  footer: { flexDirection: 'row', gap: 8, paddingHorizontal: 16, paddingTop: 8, paddingBottom: 12 },
});
