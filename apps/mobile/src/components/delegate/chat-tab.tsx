import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Icon } from '@/design/primitives';
import { paper } from '@/design/paper-tokens';
import { haptic } from '@/design/motion';
import { useStore } from '@/state/store';
import type { BriefLine } from '@/state/delegate';

/**
 * One thread. It opens with the morning brief, computed on this phone. Until an assistant is connected the
 * composer says so instead of pretending to listen.
 */
export function ChatTab({ brief, bottom }: { brief: BriefLine[]; bottom: number }) {
  return (
    <View style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={[styles.body, { paddingBottom: bottom + 92 }]} showsVerticalScrollIndicator={false}>
        <View style={styles.label}>
          <Icon n="check" s={13} c={paper.color.textSecondary} w={2.4} />
          <Text style={styles.labelText}>Morning brief</Text>
        </View>
        {brief.length ? (
          <View style={styles.bubble} accessible accessibilityLabel={brief.map(l => `${l.tag}: ${l.text}`).join('. ')}>
            {brief.map(l => (
              <View key={l.tag} style={styles.bullet}>
                <Text style={styles.dot}>•</Text>
                <Text style={styles.line}>
                  <Text style={styles.tag}>{l.tag}</Text>
                  <Text style={styles.rest}>{`: ${l.text}`}</Text>
                </Text>
              </View>
            ))}
          </View>
        ) : (
          <View style={styles.bubble}><Text style={styles.line}>Nothing urgent. Your day is clear.</Text></View>
        )}
        <Text style={styles.note}>No assistant is connected, so nothing leaves this phone. This brief is worked out here from your tasks and calendar.</Text>
      </ScrollView>

      <Pressable accessibilityRole="button" accessibilityLabel="Message. No assistant is connected." accessibilityState={{ disabled: true }}
        onPress={() => { haptic.warn(); useStore.getState().showToast('No assistant is connected yet.'); }}
        style={[styles.composer, { bottom: bottom + 92 }]}>
        <Icon n="plus" s={20} c={paper.color.textTertiary} w={2} />
        <Text style={styles.placeholder}>Connect an assistant to message</Text>
        <View style={styles.send}><Icon n="send" s={16} c={paper.color.textTertiary} w={2.2} /></View>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  body: { paddingHorizontal: 20, paddingTop: 12, gap: 12 },
  label: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingLeft: 4 },
  labelText: { color: paper.color.textSecondary, fontSize: 13, fontWeight: '700' },
  bubble: { backgroundColor: paper.color.menu, borderRadius: 24, paddingHorizontal: 18, paddingVertical: 16, gap: 12 },
  bullet: { flexDirection: 'row', gap: 10 },
  dot: { color: paper.color.textSecondary, fontSize: 17, lineHeight: 24 },
  line: { flex: 1, color: paper.color.textPrimary, fontSize: 17, lineHeight: 24 },
  tag: { color: paper.color.accentCyan, fontWeight: '700' },
  rest: { color: paper.color.textPrimary, fontWeight: '400' },
  note: { color: paper.color.textTertiary, fontSize: 13, lineHeight: 18, paddingHorizontal: 4 },
  composer: { position: 'absolute', left: 16, right: 16, height: 52, borderRadius: 26, backgroundColor: paper.color.menu, flexDirection: 'row', alignItems: 'center', gap: 12, paddingLeft: 16, paddingRight: 8 },
  placeholder: { flex: 1, color: paper.color.textTertiary, fontSize: 16 },
  send: { width: 36, height: 36, borderRadius: 18, backgroundColor: paper.color.surfaceChip, alignItems: 'center', justifyContent: 'center' },
});
