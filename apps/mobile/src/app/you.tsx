import { Pressable, StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { router, type Href } from 'expo-router';
import { dayDiff } from '@parabolic/shared';
import { GlassCard, Hairline, Note, ProfileScreen } from '@/components/profile/kit';
import { Icon, T } from '@/design/primitives';
import { paper } from '@/design/paper-tokens';
import { haptic } from '@/design/motion';
import { enter } from '@/design/transitions';
import { useEngineInput } from '@/state/engine';
import { useStore } from '@/state/store';

export default function YouScreen() {
  const input = useEngineInput();
  const sessions = useStore(s => s.sessions);
  const tz = input.settings.timeZone;
  const doneToday = input.tasks.filter(t => t.status === 'done' && t.completedAt != null && dayDiff(t.completedAt, input.now, tz) === 0).length;
  const focusedMin = sessions.filter(s => dayDiff(s.endedAt, input.now, tz) === 0).reduce((sum, s) => sum + s.activeMin, 0);
  const capacity = input.capacity.at(input.now).value;
  const open = input.tasks.filter(t => t.status === 'todo' || t.status === 'in_progress').length;
  const projects = useStore(s => s.projects.length);
  const scenario = useStore(s => s.scenario);

  return (
    <ProfileScreen title="Profile">
      <View style={styles.who}>
        <Animated.View entering={enter.morph()} style={styles.avatar}><T v="title" c={paper.color.textPrimary}>D</T></Animated.View>
        <View style={{ gap: 4, flex: 1 }}>
          <T v="title" c={paper.color.textPrimary} style={paper.type.headline}>Daniel</T>
          <View style={styles.privacy}>
            <View style={styles.dot} />
            <T v="caption" c={paper.color.textSecondary} style={paper.type.caption}>Private · everything stays on this phone</T>
          </View>
        </View>
      </View>

      <GlassCard style={styles.stats}>
        <Stat value={String(doneToday)} label="Done today" />
        <Stat value={String(focusedMin)} unit="min" label="Focused" divider />
        <Stat value={String(capacity)} label="Capacity now" accent divider />
      </GlassCard>

      <GlassCard style={styles.menu}>
        <MenuRow icon="target" title="Objectives" sub={`${projects} projects · ${open} open tasks`} href="/objectives" />
        <Hairline />
        <MenuRow icon="pulse" title="Health intelligence" sub={scenario === 'no_wearable' ? 'No device · self-report only' : 'No wearable · simulated signals'} href="/health" />
        <Hairline />
        <MenuRow icon="sliders" title="Settings" sub="Workday, clock, demo data" href="/settings" />
      </GlassCard>

      <View style={styles.lockRow}>
        <Icon n="lock" s={18} c={paper.color.textTertiary} />
        <View style={{ flex: 1 }}>
          <Note>Tasks, sessions and health signals are stored on this phone. Nothing is uploaded. Parabolic is planning support, not medical advice.</Note>
        </View>
      </View>
    </ProfileScreen>
  );
}

function Stat({ value, unit, label, divider, accent }: { value: string; unit?: string; label: string; divider?: boolean; accent?: boolean }) {
  return (
    <View style={[styles.stat, divider && styles.statDivider]} accessible accessibilityLabel={`${label}: ${value}${unit ? ` ${unit}` : ''}`}>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 4 }}>
        <T v="display" c={accent ? paper.color.accentCyan : paper.color.textPrimary} style={{ ...paper.type.headline, fontVariant: ['tabular-nums'] }}>{value}</T>
        {unit ? <T v="body" c={paper.color.textSecondary} style={paper.type.bodyLg}>{unit}</T> : null}
      </View>
      <T v="caption" c={paper.color.textSecondary} style={paper.type.caption}>{label}</T>
    </View>
  );
}

function MenuRow({ icon, title, sub, href }: { icon: string; title: string; sub: string; href: Href }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${title}. ${sub}`} onPress={() => { haptic.tap(); router.push(href); }}
      style={({ pressed }) => [styles.row, pressed && { opacity: paper.opacity.pressed }]}>
      <View style={styles.iconTile}><Icon n={icon} s={20} c={paper.color.textPrimary} /></View>
      <View style={{ flex: 1, gap: 2 }}>
        <T v="heading" c={paper.color.textPrimary} style={{ fontSize: 18, lineHeight: 22, fontWeight: '700', letterSpacing: -0.36 }}>{title}</T>
        <T v="caption" c={paper.color.textSecondary} style={paper.type.caption}>{sub}</T>
      </View>
      <Icon n="right" s={18} c={paper.color.textTertiary} w={2} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  who: { flexDirection: 'row', alignItems: 'center', gap: 16, marginBottom: 4 },
  avatar: { width: 64, height: 64, borderRadius: 32, backgroundColor: paper.color.surfaceGlassStrong, borderWidth: 1, borderColor: paper.color.surfaceChip, alignItems: 'center', justifyContent: 'center' },
  privacy: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: paper.color.path },
  stats: { flexDirection: 'row', paddingHorizontal: 0, paddingVertical: 20, gap: 0 },
  stat: { flex: 1, gap: 2, paddingLeft: 20 },
  statDivider: { borderLeftWidth: 1, borderLeftColor: paper.color.surfaceChip },
  menu: { paddingHorizontal: 0, paddingVertical: 8, gap: 0 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 20, paddingVertical: 16, minHeight: 72 },
  iconTile: { width: 40, height: 40, borderRadius: 20, backgroundColor: paper.color.surfaceChip, alignItems: 'center', justifyContent: 'center' },
  lockRow: { flexDirection: 'row', gap: 12, paddingHorizontal: 6, alignItems: 'flex-start' },
});
