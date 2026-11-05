import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { WEEKDAY_SHORT, toWall } from '@parabolic/shared';
import { Press } from '@/components/press';
import { HoldingFrame } from '@/components/holding/frame';
import { useOrg } from '@/components/holding/hooks';
import { paper } from '@/design/paper-tokens';
import { haptic } from '@/design/motion';
import { history, historyGroups, historySummary, type Mission } from '@/state/holding';
import { useStore } from '@/state/store';

const C = paper.color;
const MONTH = 30 * 24 * 3_600_000;

/**
 * What the organisation finished in the last 30 days (Paper: "Holding co. (Delegate) / 11 Shipped history"),
 * including what you declined, with your note. Filter by team.
 */
export default function ShippedScreen() {
  const org = useOrg();
  const now = useStore(s => s.now);
  const tz = useStore(s => s.settings.timeZone);
  const [team, setTeam] = useState<string | undefined>(undefined);
  if (!org) return <HoldingFrame><View /></HoldingFrame>;
  const list = history(org, now - MONTH, team);
  const groups = historyGroups(list, now);
  const filters: { id: string | undefined; label: string }[] = [{ id: undefined, label: 'All teams' }, ...org.teams.map(t => ({ id: t.id, label: t.name }))];

  return (
    <HoldingFrame right={org.demo ? <Text style={styles.meta}>Demo data</Text> : undefined}>
      <Text style={styles.title} accessibilityRole="header">Shipped</Text>
      <Text style={styles.sub}>{historySummary(list)} in the last 30 days.</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.filters} contentContainerStyle={styles.filterRow}>
        {filters.map(f => {
          const on = f.id === team;
          return (
            <Press key={f.label} accessibilityRole="radio" accessibilityState={{ selected: on }} accessibilityLabel={f.label}
              style={[styles.filter, on && styles.filterOn]} onPress={() => { haptic.tick(); setTeam(f.id); }}>
              <Text style={[styles.filterLabel, on && { color: C.textPrimary }]}>{f.label}</Text>
            </Press>
          );
        })}
      </ScrollView>
      {groups.length ? groups.map(g => (
        <View key={g.title}>
          <Text style={styles.group} accessibilityRole="header">{g.title}</Text>
          {g.items.map(m => <Item key={m.id} m={m} lane={WEEKDAY_SHORT[toWall(m.doneAt ?? now, tz).weekday] ?? ''} agent={org.agents.find(a => a.id === m.agentId)?.name} />)}
        </View>
      )) : <Text style={[styles.meta, styles.empty]}>Nothing closed in the last 30 days{team ? ' for this team' : ''}.</Text>}
    </HoldingFrame>
  );
}

function Item({ m, lane, agent }: { m: Mission; lane: string; agent?: string }) {
  const closed = m.state === 'cancelled';
  const detail = closed
    ? [agent, m.verdict === 'declined' ? `you declined${m.note ? `: “${m.note}”` : ''}` : 'cancelled'].filter(Boolean).join(' · ')
    : [agent, m.output, m.verdict === 'approved' ? 'you approved' : null].filter(Boolean).join(' · ');
  return (
    <Press to={0.98} accessibilityRole="button" accessibilityLabel={`${lane}. ${m.title}. ${closed ? 'Not shipped. ' : ''}${detail}`} style={styles.row}
      onPress={() => { haptic.tap(); router.push({ pathname: '/holding/mission/[id]', params: { id: m.id } }); }}>
      <Text style={[styles.lane, closed && { color: C.textTertiary }]}>{lane}</Text>
      <View style={styles.grow}>
        <Text style={[styles.rowTitle, closed && styles.struck]}>{m.title}</Text>
        <Text style={styles.rowSub}>{detail}</Text>
      </View>
    </Press>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1, gap: 2 },
  title: { color: C.textPrimary, fontSize: 30, fontWeight: '800', letterSpacing: -0.9, lineHeight: 36 },
  sub: { color: C.textSecondary, fontSize: 15, lineHeight: 21, marginTop: 4 },
  meta: { color: C.textTertiary, fontSize: 13, lineHeight: 17 },
  filters: { marginTop: 16, marginHorizontal: -16 },
  filterRow: { gap: 8, paddingHorizontal: 16 },
  filter: { height: 38, paddingHorizontal: 14, borderRadius: 999, backgroundColor: C.surfaceChip, justifyContent: 'center' },
  filterOn: { backgroundColor: C.surfaceSelected },
  filterLabel: { color: C.textSecondary, fontSize: 13, fontWeight: '700' },
  group: { color: C.textTertiary, fontSize: 13, fontWeight: '700', marginTop: 22, marginBottom: 2 },
  row: { flexDirection: 'row', gap: 12, paddingVertical: 10, minHeight: 44 },
  lane: { width: 44, color: C.textSecondary, fontSize: 15, fontWeight: '700', lineHeight: 20 },
  rowTitle: { color: C.textPrimary, fontSize: 15, fontWeight: '700', lineHeight: 20 },
  struck: { color: C.textSecondary, textDecorationLine: 'line-through' },
  rowSub: { color: C.textSecondary, fontSize: 13, lineHeight: 16 },
  empty: { marginTop: 20 },
});
