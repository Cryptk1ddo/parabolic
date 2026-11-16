import { StyleSheet, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Sheet } from '@/components/sheet';
import { Button } from '@/design/primitives';
import { haptic } from '@/design/motion';
import { paper } from '@/design/paper-tokens';
import { useStore } from '@/state/store';

/**
 * Finishing a task that has its own "done when" (Paper: "Goals / 5 Done check"). The person reads the criterion and
 * says whether it holds; that answer is the verification (ADR 0009). "Not yet" leaves the task open.
 */
export default function TaskDoneSheet() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const task = useStore(s => s.tasks.find(t => t.id === id));
  const confirm = useStore(s => s.completeWithCriterion);

  if (!task || task.status === 'done' || !task.doneWhen) return <Sheet title="Nothing to confirm here."><View /></Sheet>;
  const yes = () => {
    confirm(task.id);
    haptic.success();
    router.back();
  };

  return (
    <Sheet tone="amber" contentStyle={styles.body} footer={{ label: 'Yes, mark it done', onPress: yes }}
      footerExtra={<Button kind="secondary" label="Not yet" onPress={() => router.back()} />}>
      <Text style={styles.eyebrow}>{task.title}</Text>
      <Text style={styles.title} accessibilityRole="header">Is this true?</Text>
      <View style={styles.quote} accessible accessibilityLabel={task.doneWhen}>
        <View style={styles.bar} />
        <Text style={styles.criterion}>{task.doneWhen}</Text>
      </View>
      <Text style={styles.note}>This is what “done” meant when the task was added.</Text>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  body: { gap: 10 },
  eyebrow: { ...paper.type.eyebrow, color: paper.color.accentYellow, textTransform: 'uppercase' },
  title: { ...paper.type.headline, color: paper.color.textPrimary },
  quote: { flexDirection: 'row', gap: 12, marginTop: 8 },
  bar: { width: 3, borderRadius: 2, backgroundColor: paper.color.accentYellow },
  criterion: { flex: 1, color: paper.color.textPrimary, fontSize: 22, lineHeight: 28, letterSpacing: -0.44 },
  note: { color: paper.color.textSecondary, fontSize: 13, lineHeight: 18, marginTop: 6 },
});
