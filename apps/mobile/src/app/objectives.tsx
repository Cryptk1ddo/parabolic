import { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { Card, Icon, Ring } from '@/design/primitives';
import { Screen } from '@/components/screen';
import { Press } from '@/components/press';
import { profileText } from '@/components/profile/parts';
import { haptic } from '@/design/motion';
import { paper } from '@/design/paper-tokens';
import { projectHue } from '@/design/tokens';
import { useEngineInput } from '@/state/engine';
import { dueWords, objectiveSummary, type ObjectiveSummary } from '@/state/profile';
import { useStore } from '@/state/store';

const FALLBACK = [paper.color.accentCobalt, paper.color.path, paper.color.accentIndigo, paper.color.accentViolet];

/** Every objective with how far it has come and the one task that moves it next. */
export default function ObjectivesScreen() {
  const input = useEngineInput();
  const projects = useStore(s => s.projects);
  const tz = input.settings.timeZone;
  const list = useMemo(() => projects.map(p => objectiveSummary({ project: p, tasks: input.tasks, now: input.now, tz })), [projects, input.tasks, input.now, tz]);
  const open = list.reduce((n, s) => n + s.open, 0);
  const done = list.reduce((n, s) => n + s.done, 0);
  const total = list.reduce((n, s) => n + s.total, 0);

  return (
    <Screen title="Objectives">
      {list.length > 0 ? (
        <Text style={profileText.lede}>
          <Text style={profileText.strong}>{list.length} {list.length === 1 ? 'objective' : 'objectives'}</Text>, {open} open {open === 1 ? 'task' : 'tasks'}
          {total ? `, ${Math.round((done / total) * 100)}% of all tasks done.` : '.'} Ranking favours tasks that move these forward.
        </Text>
      ) : (
        <Card style={styles.empty}>
          <Icon n="target" s={28} c={paper.color.accentCobalt} />
          <Text style={styles.name}>No objectives yet</Text>
          <Text style={profileText.lede}>Objectives come from the areas you picked during setup. Each task belongs to one, and ranking weighs how much it moves that objective.</Text>
        </Card>
      )}
      {list.map((s, i) => <Objective key={s.project.id} s={s} hue={projectHue[s.project.id] ?? FALLBACK[i % FALLBACK.length] ?? paper.color.accentCobalt} />)}
      {list.length > 0 && <Text style={styles.note}>Progress counts finished tasks, not time spent.</Text>}
    </Screen>
  );
}

function Objective({ s, hue }: { s: ObjectiveSummary; hue: string }) {
  const pct = Math.round(s.progress * 100);
  const urgent = s.dueInDays != null && s.dueInDays <= 1;
  const next = s.next;
  return (
    <Card style={styles.card}>
      <View style={styles.head} accessible accessibilityLabel={`${s.project.name}. ${s.project.goal}. ${s.done} of ${s.total} tasks done, ${pct} percent.`}>
        <Ring value={pct} size={56} stroke={4} tone={hue} label={<Text style={styles.pct}>{pct}<Text style={styles.pctSign}>%</Text></Text>} />
        <View style={{ flex: 1, gap: 3 }}>
          <Text style={styles.name}>{s.project.name}</Text>
          {s.project.goal ? <Text style={styles.goal}>{s.project.goal}</Text> : null}
        </View>
      </View>

      {next ? (
        <Press to={0.985} accessibilityRole="button" accessibilityLabel={`Next: ${next.title}${s.dueInDays != null ? `. ${dueWords(s.dueInDays)}` : ''}. Open task.`}
          onPress={() => { haptic.tap(); router.push({ pathname: '/task/[id]', params: { id: next.id } }); }} style={styles.next}>
          <View style={[styles.nextBar, { backgroundColor: hue }]} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={styles.nextLabel}>Next</Text>
            <Text style={styles.nextTitle} numberOfLines={2}>{next.title}</Text>
          </View>
          {s.dueInDays != null && <Text style={[styles.due, urgent && { color: paper.color.accentYellow }]}>{dueWords(s.dueInDays)}</Text>}
          <Icon n="right" s={16} c={paper.color.textTertiary} w={2} />
        </Press>
      ) : (
        <View style={styles.next}>
          <Icon n="check" s={18} c={paper.color.path} w={2.2} />
          <Text style={[styles.goal, { flex: 1 }]}>{s.total ? 'Nothing open. Everything here is done.' : 'No tasks yet. Add one with the plus on Home.'}</Text>
        </View>
      )}

      <View style={styles.counts}>
        <Count n={s.open} label="open" />
        <Count n={s.done} label="done" />
        <View style={styles.segments} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {Array.from({ length: Math.min(s.total, 12) }, (_, k) => (
            <View key={k} style={[styles.segment, k < Math.round(s.progress * Math.min(s.total, 12)) && { backgroundColor: hue }]} />
          ))}
        </View>
      </View>
    </Card>
  );
}

function Count({ n, label }: { n: number; label: string }) {
  return <Text style={styles.count}><Text style={styles.countN}>{n}</Text> {label}</Text>;
}

const styles = StyleSheet.create({
  empty: { alignItems: 'flex-start', gap: 10 },
  card: { gap: 16 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  pct: { color: paper.color.textPrimary, fontSize: 15, fontWeight: '700', fontVariant: ['tabular-nums'] },
  pctSign: { color: paper.color.textSecondary, fontSize: 11, fontWeight: '700' },
  name: { color: paper.color.textPrimary, fontSize: 20, lineHeight: 24, fontWeight: '700', letterSpacing: -0.4 },
  goal: { color: paper.color.textSecondary, fontSize: 15, lineHeight: 20 },
  next: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingVertical: 10, paddingHorizontal: 14, borderRadius: 16, backgroundColor: paper.color.surfaceChip },
  nextBar: { width: 3, alignSelf: 'stretch', borderRadius: 2 },
  nextLabel: { ...paper.type.eyebrow, color: paper.color.textTertiary, textTransform: 'uppercase' },
  nextTitle: { color: paper.color.textPrimary, fontSize: 15, lineHeight: 20, fontWeight: '700' },
  due: { color: paper.color.textSecondary, fontSize: 13, fontWeight: '700' },
  counts: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  count: { color: paper.color.textSecondary, fontSize: 13 },
  countN: { color: paper.color.textPrimary, fontWeight: '700', fontVariant: ['tabular-nums'] },
  segments: { flex: 1, flexDirection: 'row', gap: 3, justifyContent: 'flex-end' },
  segment: { flex: 1, maxWidth: 14, height: 4, borderRadius: 2, backgroundColor: paper.color.surfaceSelected },
  note: { color: paper.color.textTertiary, fontSize: 13, lineHeight: 18, paddingHorizontal: 4 },
});
