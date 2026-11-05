import { StyleSheet, Text, View } from 'react-native';
import { Icon } from '@/design/primitives';
import { paper } from '@/design/paper-tokens';
import type { AgentStatus, Mark } from '@/state/holding';

const C = paper.color;

/** A team's mark for one open mission: dot running, diamond needs you, ring queued, cross blocked. Shape carries it, not only colour. */
export function MarkGlyph({ m }: { m: Mark }) {
  if (m === 'running') return <View style={[styles.mark, { backgroundColor: C.accentCobalt }]} />;
  if (m === 'queued') return <View style={[styles.mark, styles.ring]} />;
  if (m === 'needs') return <View style={[styles.diamond, { backgroundColor: C.accentYellow }]} />;
  return <Icon n="x" s={12} c={C.danger} w={2.6} />;
}

export const STATUS_WORDS: Record<AgentStatus, string> = {
  running: 'Running', needs: 'Needs you', queued: 'Queued', blocked: 'Blocked', idle: 'Idle', offline: 'Not connected',
};

/** One agent's status as a small dot. Idle draws nothing; not connected is a dashed ring. */
export function StatusDot({ s, ring }: { s: AgentStatus; ring?: string }) {
  const edge = ring ? { borderWidth: 1.5, borderColor: ring } : null;
  if (s === 'idle') return <View style={styles.dot} />;
  if (s === 'offline') return <View style={[styles.dot, styles.dashed]} />;
  if (s === 'queued') return <View style={[styles.dot, styles.ring, ring ? { backgroundColor: ring } : null]} />;
  const color = s === 'running' ? C.accentCobalt : s === 'needs' ? C.accentYellow : C.danger;
  return <View style={[styles.dot, { backgroundColor: color }, edge]} />;
}

/** The agent's initial in a circle, with its status dot on the shoulder (Paper: "10b Org chart · chart"). */
export function Avatar({ name, s, bg = C.sheet, size = 28 }: { name: string; s: AgentStatus; bg?: string; size?: number }) {
  const offline = s === 'offline';
  return (
    <View style={[styles.avatar, { width: size, height: size, borderRadius: size / 2 }, offline && styles.avatarOff]}>
      <Text style={[styles.initial, (offline || s === 'idle') && { color: C.textSecondary }]}>{name.slice(0, 1).toUpperCase()}</Text>
      {s !== 'idle' && !offline ? <View style={styles.shoulder}><StatusDot s={s} ring={bg} /></View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  mark: { width: 9, height: 9, borderRadius: 5 },
  ring: { borderWidth: 1.4, borderColor: C.textTertiary },
  diamond: { width: 7, height: 7, transform: [{ rotate: '45deg' }] },
  dot: { width: 9, height: 9, borderRadius: 5 },
  dashed: { borderWidth: 1, borderStyle: 'dashed', borderColor: C.textTertiary },
  avatar: { backgroundColor: C.avatar, alignItems: 'center', justifyContent: 'center' },
  avatarOff: { backgroundColor: 'transparent', borderWidth: 1, borderStyle: 'dashed', borderColor: C.textTertiary },
  initial: { color: C.textPrimary, fontSize: 13, fontWeight: '700' },
  shoulder: { position: 'absolute', right: -1, top: -1 },
});
