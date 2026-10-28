import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { formatDeadline } from '@parabolic/shared';
import { Icon } from '@/design/primitives';
import { paper } from '@/design/paper-tokens';
import { haptic } from '@/design/motion';
import { delegability } from '@/state/delegate';
import { useHandoffs, type Autonomy } from '@/state/handoffs';
import { useStore } from '@/state/store';

const LEVELS: { id: Autonomy; label: string; blurb: string }[] = [
  { id: 'draft', label: 'Draft', blurb: 'It writes a draft and stops. You read it before anything is attached.' },
  { id: 'check_in', label: 'Check in', blurb: 'It works in steps and asks you at each decision.' },
  { id: 'report', label: 'Do and report', blurb: 'It does the work and reports back. Sending, booking and paying still wait for you.' },
];

/** Prepare a brief: how far it may go, and exactly what it would receive. Saved on the phone; nothing is sent. */
export default function Brief() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const task = useStore(s => s.tasks.find(t => t.id === id));
  const now = useStore(s => s.now);
  const tz = useStore(s => s.settings.timeZone);
  const [level, setLevel] = useState<Autonomy>('draft');
  const [notes, setNotes] = useState(true);
  const [deadline, setDeadline] = useState(true);
  if (!task) return <View style={styles.body}><Text style={styles.title}>This task no longer exists.</Text></View>;
  const d = delegability(task);
  const blurb = LEVELS.find(l => l.id === level)!.blurb;

  const save = () => {
    useHandoffs.getState().save({ id: `h:${task.id}`, kind: 'task', title: task.title, taskId: task.id, autonomy: level, shares: { notes, deadline }, savedAt: now });
    haptic.success();
    useStore.getState().showToast('Brief saved. Nothing was sent: no assistant is connected.', () => useHandoffs.getState().remove(`h:${task.id}`));
    router.back();
  };

  return (
    <View style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        <Text style={styles.title}>{task.title}</Text>
        <Text style={styles.sub}>{d.label}. {d.reason}</Text>

        <Text style={styles.section}>How much it does alone</Text>
        <View style={styles.seg} accessibilityRole="radiogroup">
          {LEVELS.map(l => (
            <Pressable key={l.id} accessibilityRole="radio" accessibilityState={{ selected: l.id === level }} accessibilityLabel={l.label} onPress={() => { haptic.tick(); setLevel(l.id); }}
              style={[styles.segItem, l.id === level && styles.segOn]}>
              <Text style={[styles.segText, l.id === level && { color: paper.color.textPrimary, fontWeight: '700' }]}>{l.label}</Text>
            </Pressable>
          ))}
        </View>
        <Text style={styles.blurb}>{blurb}</Text>

        <Text style={styles.section}>It would receive</Text>
        <Check on={notes} onPress={() => setNotes(v => !v)} title="Title and notes" sub={task.description ?? task.title} />
        <Check on={deadline} onPress={() => setDeadline(v => !v)} title="Deadline" sub={task.deadline != null ? formatDeadline(task.deadline, now, tz) : 'None set'} last />

        <Text style={styles.section}>Stays on this phone</Text>
        <Locked title="Calendar" sub="Never shared" />
        <Locked title="Meals, energy and health" sub="Never leave this phone" last />
      </ScrollView>

      <View style={styles.bar}>
        <Text style={styles.barNote}>Nothing is sent: no assistant is connected. The brief is saved here.</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Save brief" onPress={save} style={({ pressed }) => [styles.primary, pressed && { opacity: paper.opacity.pressed }]}>
          <Text style={styles.primaryText}>Save brief</Text>
        </Pressable>
      </View>
    </View>
  );
}

function Check({ on, onPress, title, sub, last }: { on: boolean; onPress(): void; title: string; sub: string; last?: boolean }) {
  return (
    <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={`${title}. ${sub}`} onPress={() => { haptic.tick(); onPress(); }} style={[styles.row, !last && styles.line]}>
      <View style={[styles.box, on && { backgroundColor: paper.color.accentCyan, borderColor: paper.color.accentCyan }]}>{on && <Icon n="check" s={14} c={paper.color.bg} w={2.6} />}</View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={styles.rowTitle}>{title}</Text>
        <Text style={styles.rowSub} numberOfLines={2}>{sub}</Text>
      </View>
    </Pressable>
  );
}

function Locked({ title, sub, last }: { title: string; sub: string; last?: boolean }) {
  return (
    <View accessible accessibilityLabel={`${title}. ${sub}`} style={[styles.row, !last && styles.line]}>
      <View style={styles.box0}><Icon n="lock" s={18} c={paper.color.textTertiary} w={1.8} /></View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[styles.rowTitle, { color: paper.color.textSecondary }]}>{title}</Text>
        <Text style={[styles.rowSub, { color: paper.color.textTertiary }]}>{sub}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  body: { paddingHorizontal: 20, paddingTop: 20, paddingBottom: 140 },
  title: { color: paper.color.textPrimary, fontSize: 30, lineHeight: 36, fontWeight: '800', letterSpacing: -0.9 },
  sub: { color: paper.color.textSecondary, fontSize: 15, lineHeight: 21, marginTop: 6 },
  section: { color: paper.color.textPrimary, fontSize: 17, fontWeight: '700', letterSpacing: -0.17, marginTop: 20, marginBottom: 8 },
  seg: { flexDirection: 'row', height: 40, borderRadius: 12, backgroundColor: paper.color.menu, padding: 2 },
  segItem: { flex: 1, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  segOn: { backgroundColor: paper.color.surfaceSelected },
  segText: { color: paper.color.textSecondary, fontSize: 13, fontWeight: '500' },
  blurb: { color: paper.color.textSecondary, fontSize: 14, lineHeight: 20, marginTop: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 56, paddingVertical: 6 },
  line: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: paper.color.surfaceChip },
  box: { width: 24, height: 24, borderRadius: 12, borderWidth: 1.6, borderColor: paper.color.textTertiary, alignItems: 'center', justifyContent: 'center' },
  box0: { width: 24, alignItems: 'center' },
  rowTitle: { color: paper.color.textPrimary, fontSize: 17, fontWeight: '700', letterSpacing: -0.17 },
  rowSub: { color: paper.color.textSecondary, fontSize: 13, lineHeight: 17 },
  bar: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 20, paddingTop: 12, paddingBottom: 28, gap: 8, backgroundColor: paper.color.sheet, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: paper.color.surfaceChip },
  barNote: { color: paper.color.textSecondary, fontSize: 13, textAlign: 'center' },
  primary: { height: 52, borderRadius: 26, backgroundColor: paper.color.fabFill, alignItems: 'center', justifyContent: 'center' },
  primaryText: { color: paper.color.bg, fontSize: 16, fontWeight: '700' },
});
