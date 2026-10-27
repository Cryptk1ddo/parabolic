import { View } from 'react-native';
import { GlassCard, Hairline, Note, ProfileScreen, ProgressBar } from '@/components/profile/kit';
import { T } from '@/design/primitives';
import { paper } from '@/design/paper-tokens';
import { useStore } from '@/state/store';

export default function ObjectivesScreen() {
  const projects = useStore(s => s.projects);
  const tasks = useStore(s => s.tasks);

  return (
    <ProfileScreen title="Objectives">
      <GlassCard style={{ paddingHorizontal: 0, paddingVertical: 6, gap: 0 }}>
        {projects.map((p, i) => {
          const mine = tasks.filter(t => t.projectId === p.id);
          const done = mine.filter(t => t.status === 'done').length;
          return (
            <View key={p.id}>
              {i > 0 && <View style={{ marginHorizontal: 20 }}><Hairline /></View>}
              <View style={{ gap: 10, paddingHorizontal: 20, paddingVertical: 18 }} accessible accessibilityLabel={`${p.name}. Goal: ${p.goal}. ${done} of ${mine.length} tasks done.`}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
                  <T v="heading" c={paper.color.textPrimary} style={{ fontSize: 18, lineHeight: 22, fontWeight: '700', letterSpacing: -0.36, flexShrink: 1 }}>{p.name}</T>
                  <T v="caption" c={paper.color.textSecondary} style={paper.type.caption}>{done} of {mine.length} done</T>
                </View>
                <T v="callout" c={paper.color.textSecondary} style={{ fontSize: 14, lineHeight: 18 }}>{p.goal}</T>
                <ProgressBar value={mine.length ? done / mine.length : 0} label={`${p.name} progress`} />
              </View>
            </View>
          );
        })}
      </GlassCard>
      <Note>Progress counts finished tasks, not time spent.</Note>
    </ProfileScreen>
  );
}
