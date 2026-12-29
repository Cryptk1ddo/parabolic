import { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { addDays, dayDiff, formatDuration, formatHM, startOfDay, type Instant, type Task } from '@parabolic/shared';
import { useShallow } from 'zustand/react/shallow';
import { Press } from '@/components/press';
import { Sheet } from '@/components/sheet';
import { haptic } from '@/design/motion';
import { paper } from '@/design/paper-tokens';
import { dayReview } from '@/state/day-review';
import { useRangePlans } from '@/state/engine';
import { useStore } from '@/state/store';

/**
 * "Today so far" (PAR-163): what got done, what did not happen, and what tomorrow opens with. Each missed task waits
 * for an answer here; nothing is moved without a tap, and there is no score.
 */
export default function DayReviewSheet() {
  const { now, tz, tasks, sessions, focusing, complete, requeue } = useStore(useShallow(s => ({
    now: s.now, tz: s.settings.timeZone, tasks: s.tasks, sessions: s.sessions, focusing: s.activeFocus?.taskId, complete: s.complete, requeue: s.requeueMissed,
  })));
  const tomorrow = addDays(startOfDay(now, tz), 1, tz);
  const plans = useRangePlans(useMemo(() => [tomorrow], [tomorrow]));
  const review = useMemo(() => dayReview({ now, tz, tasks, sessions, plans: [plans[0] ?? []], focusing }), [now, tz, tasks, sessions, plans, focusing]);
  const n = review.missed.length;
  const putAll = () => {
    requeue(review.missed.map(t => t.id));
    haptic.success();
    router.back();
  };
  const done = (t: Task) => {
    // A task with its own "done when" is confirmed the same way it is everywhere else.
    if (t.doneWhen) router.push({ pathname: '/task-done', params: { id: t.id } });
    else complete(t.id);
  };

  return (
    <Sheet title="Today so far" contentStyle={styles.body} footer={{ label: n > 1 ? `Put all ${n} back in the queue` : n ? 'Put it back in the queue' : 'Close', onPress: n ? putAll : () => router.back() }}>
      <View style={styles.section}>
        <Text style={styles.label}>Done{review.focusMin > 0 ? ` · ${formatDuration(review.focusMin)} of focus` : ''}</Text>
        {review.done.map(t => <Text key={t.id} style={styles.line}>{t.title}</Text>)}
        {!review.done.length && <Text style={styles.quiet}>No tasks finished yet today.</Text>}
      </View>

      {n > 0 && (
        <View style={styles.section}>
          <Text style={styles.label}>Didn’t happen</Text>
          {review.missed.map(t => (
            <View key={t.id} style={styles.row}>
              <Text style={styles.line}>{t.title}</Text>
              {t.scheduledAt != null && <Text style={styles.quiet}>Planned {when(t.scheduledAt, now, tz)}</Text>}
              <View style={styles.actions}>
                <Action label="Done" task={t.title} onPress={() => done(t)} />
                <Action label="New time" task={t.title} onPress={() => router.push({ pathname: '/task/[id]', params: { id: t.id, later: '1' } })} />
                <Action label="Back in the queue" task={t.title} onPress={() => requeue([t.id])} />
              </View>
            </View>
          ))}
        </View>
      )}

      {review.tomorrow.length > 0 && (
        <View style={styles.section}>
          <Text style={styles.label}>Tomorrow starts with</Text>
          {review.tomorrow.map((b, i) => <Text key={i} style={styles.line}>{formatHM(b.start, tz)} {b.title}</Text>)}
        </View>
      )}
    </Sheet>
  );
}

/** "today 09:00", "yesterday 14:00", "3 days ago 10:00". */
function when(t: Instant, now: Instant, tz: string): string {
  const d = dayDiff(t, now, tz);
  return `${d === 0 ? 'today' : d === 1 ? 'yesterday' : `${d} days ago`} ${formatHM(t, tz)}`;
}

function Action({ label, task, onPress }: { label: string; task: string; onPress(): void }) {
  return (
    <Press to={0.95} accessibilityRole="button" accessibilityLabel={`${label}: ${task}`} onPress={() => { haptic.tap(); onPress(); }} style={styles.action}>
      <Text style={styles.actionText}>{label}</Text>
    </Press>
  );
}

const styles = StyleSheet.create({
  body: { gap: 20 },
  section: { gap: 8 },
  label: { color: paper.color.textSecondary, fontSize: 13, lineHeight: 16, fontWeight: '700' },
  row: { gap: 4, paddingBottom: 8 },
  line: { color: paper.color.textPrimary, fontSize: 15, lineHeight: 21, fontWeight: '700' },
  quiet: { color: paper.color.textSecondary, fontSize: 13, lineHeight: 18 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  action: { minHeight: 44, paddingHorizontal: 14, borderRadius: 999, backgroundColor: paper.color.surfaceChip, alignItems: 'center', justifyContent: 'center' },
  actionText: { color: paper.color.textPrimary, fontSize: 15, fontWeight: '700' },
});
