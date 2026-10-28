import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { Icon } from '@/design/primitives';
import { paper } from '@/design/paper-tokens';
import { useHandoffs } from '@/state/handoffs';
import { suggestions } from '@/state/delegate';
import { useStore } from '@/state/store';
import { Row, SectionTitle } from './rows';

const AUTONOMY = { draft: 'Draft for review', check_in: 'Check in', report: 'Do and report' } as const;

/** What was handed off, and what could be. A saved brief waits on the phone until an assistant is connected. */
export function TasksTab({ bottom }: { bottom: number }) {
  const tasks = useStore(s => s.tasks);
  const handoffs = useHandoffs(s => s.handoffs).filter(h => h.kind === 'task');
  const remove = useHandoffs(s => s.remove);
  const taken = new Set(handoffs.map(h => h.taskId));
  const list = suggestions(tasks.filter(t => !taken.has(t.id)));
  return (
    <ScrollView contentContainerStyle={[styles.body, { paddingBottom: bottom + 92 }]} showsVerticalScrollIndicator={false}>
      <SectionTitle>Handed off</SectionTitle>
      {handoffs.length ? handoffs.map((h, i) => (
        <Row key={h.id} last={i === handoffs.length - 1} label={`${h.title}. Brief saved, not sent.`}
          lead={<Icon n="clock" s={22} c={paper.color.accentYellow} w={1.8} />}
          title={h.title} sub={`Brief saved · ${AUTONOMY[h.autonomy]} · not sent`} action="Remove" onAction={() => remove(h.id)} />
      )) : <Text style={styles.empty}>Nothing handed off yet.</Text>}

      <SectionTitle>Suggested</SectionTitle>
      {list.map(({ task, d }, i) => (
        <Row key={task.id} last={i === list.length - 1} label={`${task.title}. ${d.label}. ${d.reason}`}
          lead={<Icon n="send" s={22} c={paper.color.textSecondary} w={1.8} />}
          title={task.title} sub={`${d.label}. ${d.reason}`} action="Hand off"
          onAction={() => router.push({ pathname: '/delegate-brief', params: { id: task.id } })} />
      ))}
      {!list.length && <Text style={styles.empty}>No open task fits a handoff right now.</Text>}

      <View style={styles.foot}>
        <Icon n="lock" s={15} c={paper.color.textTertiary} w={2} />
        <Text style={styles.footText}>Meetings and fixed events stay with you. Meals, energy and health never leave this phone.</Text>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  body: { paddingHorizontal: 20, paddingTop: 4 },
  empty: { color: paper.color.textSecondary, fontSize: 15, lineHeight: 21, paddingVertical: 12 },
  foot: { flexDirection: 'row', gap: 10, alignItems: 'flex-start', marginTop: 28 },
  footText: { flex: 1, color: paper.color.textTertiary, fontSize: 12, lineHeight: 17 },
});
