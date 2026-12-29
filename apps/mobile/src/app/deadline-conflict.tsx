import { StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { Press } from '@/components/press';
import { Sheet } from '@/components/sheet';
import { Button, Icon } from '@/design/primitives';
import { haptic } from '@/design/motion';
import { paper } from '@/design/paper-tokens';
import { conflictWords, type ConflictLine } from '@/state/deadline-conflict';
import { useDeadlineConflict } from '@/state/engine';
import { useStore } from '@/state/store';

/**
 * The question the planner asks when tasks cannot all be done by their deadlines (PAR-153, decided 2026-11-17):
 * what fits, what would slip, least important first, and why. Nothing in the plan changes until the person
 * answers; "Not now" leaves every task as it is, and accepting can be undone from the toast.
 */
export default function DeadlineConflictSheet() {
  const conflict = useDeadlineConflict();
  const tasks = useStore(s => s.tasks);
  const now = useStore(s => s.now);
  const tz = useStore(s => s.settings.timeZone);
  const answer = useStore(s => s.answerDeadlineConflict);

  if (!conflict) return <Sheet title="Everything fits before it is due."><View /></Sheet>;
  const w = conflictWords(conflict, tasks, now, tz);
  const close = (decision: 'accepted' | 'declined') => {
    answer(conflict, decision);
    if (decision === 'accepted') haptic.success();
    router.back();
  };

  return (
    <Sheet tone="amber" contentStyle={styles.body} footer={{ label: w.accept, onPress: () => close('accepted') }} footerNote={w.note}
      footerExtra={<Button kind="secondary" label="Not now" onPress={() => close('declined')} />}>
      <View style={{ gap: 8 }}>
        <Text style={styles.eyebrow}>Deadlines · needs your answer</Text>
        <Text style={styles.title} accessibilityRole="header">{w.title}</Text>
        <Text style={styles.reason}>{w.reason}</Text>
      </View>

      {w.fit.length > 0 && (
        <View>
          <Text style={styles.label}>Would be done in time</Text>
          {w.fit.map(l => <Row key={l.id} line={l} icon="check" tone={paper.color.accentCobalt} />)}
        </View>
      )}

      <View>
        <Text style={styles.label}>Would slip, least important first</Text>
        {w.slip.map(l => <Row key={l.id} line={l} icon="clock" tone={paper.color.accentYellow} />)}
      </View>
      <Text style={styles.note}>Importance is the one you set on each task. To change which task waits, change how much it matters, or give one a time yourself.</Text>
    </Sheet>
  );
}

/** A task in the question. It opens that task's editor, where how much it matters is set; the question is recomputed on return. */
function Row({ line, icon, tone }: { line: ConflictLine; icon: 'check' | 'clock'; tone: string }) {
  return (
    <Press to={0.98} accessibilityRole="button" accessibilityLabel={`${line.title}. ${line.detail} Open to change how much it matters.`} style={styles.row}
      onPress={() => { haptic.tick(); router.push({ pathname: '/task-edit', params: { id: line.id } }); }}>
      <Icon n={icon} s={16} c={tone} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={styles.rowTitle}>{line.title}</Text>
        <Text style={styles.rowDetail}>{line.detail}</Text>
      </View>
      <View style={styles.chevron}><Icon n="right" s={16} c={paper.color.textTertiary} /></View>
    </Press>
  );
}

const styles = StyleSheet.create({
  body: { gap: 16 },
  eyebrow: { ...paper.type.eyebrow, color: paper.color.accentYellow, textTransform: 'uppercase' },
  title: { ...paper.type.headline, color: paper.color.textPrimary },
  reason: { color: paper.color.textSecondary, fontSize: 15, lineHeight: 22 },
  label: { color: paper.color.textSecondary, fontSize: 13, lineHeight: 16, fontWeight: '700', marginBottom: 4 },
  row: { flexDirection: 'row', gap: 12, paddingVertical: 12, minHeight: 44, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: paper.color.surfaceChip },
  rowTitle: { color: paper.color.textPrimary, fontSize: 15, lineHeight: 20, fontWeight: '700' },
  rowDetail: { color: paper.color.textSecondary, fontSize: 13, lineHeight: 18 },
  chevron: { alignSelf: 'center' },
  note: { color: paper.color.textTertiary, fontSize: 13, lineHeight: 18 },
});
