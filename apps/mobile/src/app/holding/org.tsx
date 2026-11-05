import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { Press } from '@/components/press';
import { HoldingFrame } from '@/components/holding/frame';
import { useOrg } from '@/components/holding/hooks';
import { Avatar, STATUS_WORDS, StatusDot } from '@/components/holding/marks';
import { Icon } from '@/design/primitives';
import { paper } from '@/design/paper-tokens';
import { haptic } from '@/design/motion';
import { agentStatus, board, teamAgents, teamCounts, teamRows, type Agent, type Org, type TeamRow } from '@/state/holding';
import { useStore } from '@/state/store';

const C = paper.color;
const LINE = 'rgba(220,232,255,0.2)';
const GAP = 28;

type View_ = 'chart' | 'list';

/**
 * Who works for you (Paper: "Holding co. (Delegate) / 10b Org chart · chart" and "10 Org chart"). You chair; Atlas
 * reports to you; every team reports to Atlas. Each dot is the agent’s own last report. Tap an agent to open it.
 */
export default function OrgScreen() {
  const org = useOrg();
  const [view, setView] = useState<View_>('chart');
  return (
    <HoldingFrame right={(
      <View style={styles.switch} accessibilityRole="radiogroup" accessibilityLabel="View">
        {(['chart', 'list'] as const).map(v => (
          <Press key={v} accessibilityRole="radio" accessibilityState={{ selected: view === v }} accessibilityLabel={v === 'chart' ? 'Chart' : 'List'}
            style={[styles.switchItem, view === v && styles.switchOn]} onPress={() => { if (view !== v) { haptic.tick(); setView(v); } }}>
            <Text style={[styles.switchLabel, view === v && { color: C.bg }]}>{v === 'chart' ? 'Chart' : 'List'}</Text>
          </Press>
        ))}
      </View>
    )}>
      <Text style={styles.title} accessibilityRole="header">Who works for you</Text>
      {org ? (
        <>
          <Text style={styles.sub}>{org.teams.length} teams, {org.agents.length} agents. Everyone reports to Atlas; Atlas reports to you.{org.demo ? ' Demo data.' : ''}</Text>
          {view === 'chart' ? <Chart org={org} /> : <List org={org} />}
          <Legend />
        </>
      ) : null}
    </HoldingFrame>
  );
}

const open = (a: Agent) => { haptic.tap(); router.push({ pathname: '/holding/agent/[id]', params: { id: a.id } }); };

function Chart({ org }: { org: Org }) {
  const name = useStore(s => s.name);
  const b = board(org);
  const rows = teamRows(org);
  const pairs: TeamRow[][] = [];
  for (let i = 0; i < rows.length; i += 2) pairs.push(rows.slice(i, i + 2));
  return (
    <View style={styles.chart}>
      <View style={styles.you} accessible accessibilityLabel="You, the chair">
        <View style={styles.youAvatar}><Text style={styles.initial}>{(name || 'Y').slice(0, 1).toUpperCase()}</Text></View>
        <Text style={styles.youLabel}>You, the chair</Text>
      </View>
      <View style={styles.vline} />
      <View style={styles.atlas} accessible accessibilityLabel={`Atlas, chief of staff. ${b.decisions} need you, ${b.running} running, ${b.blocked} blocked`}>
        <View style={styles.atlasHead}>
          <Icon n="spark" s={18} c={C.accentIndigo} w={2.2} />
          <Text style={styles.atlasName}>Atlas</Text>
          <Text style={styles.atlasRole}>· chief of staff</Text>
        </View>
        <Text style={styles.atlasLine}>Plans, assigns, checks in. Asks you first.</Text>
        <View style={styles.chips}>
          {b.decisions ? <Chip text={`${b.decisions} need you`} fg={C.accentYellow} bg={C.surfaceChip} /> : null}
          {b.running ? <Chip text={`${b.running} running`} fg={C.textSecondary} bg={C.surfaceChip} /> : null}
          {b.blocked ? <Chip text={`${b.blocked} blocked`} fg={C.danger} bg="#FF7D6E26" /> : null}
        </View>
      </View>
      <View style={styles.vline} />
      <View style={styles.grid}>
        {pairs.map((pair, i) => {
          const last = i === pairs.length - 1;
          return (
            <View key={i} style={styles.pair}>
              <View pointerEvents="none" style={[styles.spine, last ? { height: 23 } : { bottom: -14 }]} />
              <View pointerEvents="none" style={[styles.stub, pair.length === 1 && styles.stubHalf]} />
              {pair.map(r => <TeamCard key={r.team.id} org={org} row={r} />)}
              {pair.length === 1 ? <View style={styles.grow} /> : null}
            </View>
          );
        })}
      </View>
    </View>
  );
}

function Chip({ text, fg, bg }: { text: string; fg: string; bg: string }) {
  return <View style={[styles.chip, { backgroundColor: bg }]}><Text style={[styles.chipText, { color: fg }]}>{text}</Text></View>;
}

function TeamCard({ org, row }: { org: Org; row: TeamRow }) {
  const agents = teamAgents(org, row.team);
  const blocked = row.tone === 'blocked';
  const idle = row.tone === 'idle';
  const bg = blocked ? '#1A0F0E' : C.sheet;
  return (
    <View style={[styles.card, { backgroundColor: bg }, blocked && { borderColor: '#FF7D6E59' }, idle && { opacity: 0.72 }]}>
      <View style={styles.cardHead}>
        <Text style={[styles.cardTitle, idle && { color: C.textSecondary }]} numberOfLines={1} accessibilityRole="header">{row.team.name}</Text>
        <Text style={styles.small}>{agents.length} {agents.length === 1 ? 'agent' : 'agents'}</Text>
      </View>
      {agents.map(a => {
        const s = agentStatus(org, a.id);
        const lead = a.id === row.team.leadId;
        return (
          <Press key={a.id} to={0.97} accessibilityRole="button" accessibilityLabel={`${a.name}, ${lead ? 'lead' : a.role}, ${STATUS_WORDS[s]}. Open`}
            style={styles.agent} onPress={() => open(a)}>
            <Avatar name={a.name} s={s} bg={bg} />
            <View style={styles.grow}>
              <Text style={[styles.agentName, (s === 'offline' || idle) && { color: C.textSecondary }]} numberOfLines={1}>{a.name}</Text>
              <Text style={styles.small} numberOfLines={1}>{s === 'offline' ? 'Not connected' : `${lead ? 'Lead' : a.role} · ${a.runsOn.split(' on ')[0]}`}</Text>
            </View>
          </Press>
        );
      })}
      <View style={styles.grow} />
      <Text style={[styles.small, { color: blocked ? C.danger : idle ? C.textTertiary : C.textSecondary }]}>{blocked ? row.line : teamCounts(row)}</Text>
    </View>
  );
}

function List({ org }: { org: Org }) {
  return (
    <View style={styles.list}>
      {teamRows(org).map(r => (
        <View key={r.team.id}>
          <Text style={styles.listTeam} accessibilityRole="header">{r.team.name}</Text>
          {teamAgents(org, r.team).map(a => {
            const s = agentStatus(org, a.id);
            return (
              <Press key={a.id} to={0.98} accessibilityRole="button" accessibilityLabel={`${a.name}, ${a.role}, ${STATUS_WORDS[s]}. Open`} style={styles.listRow} onPress={() => open(a)}>
                <View style={styles.grow}>
                  <Text style={[styles.agentName, s === 'offline' && { color: C.textSecondary }]}>
                    {a.name}<Text style={styles.listRole}> · {a.id === r.team.leadId ? 'lead' : a.role.toLowerCase()}</Text>
                  </Text>
                  <Text style={styles.small}>{a.runsOn}</Text>
                </View>
                <StatusDot s={s} />
              </Press>
            );
          })}
        </View>
      ))}
    </View>
  );
}

function Legend() {
  const items = [['running', 'Running'], ['needs', 'Needs you'], ['queued', 'Queued'], ['blocked', 'Blocked'], ['offline', 'Offline']] as const;
  return (
    <View style={styles.legend}>
      <View style={styles.legendRow}>
        {items.map(([s, label]) => <View key={s} style={styles.legendItem}><StatusDot s={s} /><Text style={styles.small}>{label}</Text></View>)}
      </View>
      <Text style={styles.sub}>Each dot is the agent’s own last report. Tap an agent to rename it and set what it may do.</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1 },
  title: { color: C.textPrimary, fontSize: 30, fontWeight: '800', letterSpacing: -0.9, lineHeight: 34 },
  sub: { color: C.textSecondary, fontSize: 13, lineHeight: 17, marginTop: 6 },
  small: { color: C.textTertiary, fontSize: 11, lineHeight: 14 },
  switch: { flexDirection: 'row', padding: 3, gap: 2, borderRadius: 999, backgroundColor: C.surfaceChip },
  switchItem: { height: 38, paddingHorizontal: 16, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  switchOn: { backgroundColor: C.textPrimary },
  switchLabel: { color: C.textSecondary, fontSize: 13, fontWeight: '700' },
  chart: { alignItems: 'center', marginTop: 22 },
  you: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 36, paddingLeft: 4, paddingRight: 14, borderRadius: 999, backgroundColor: C.surfaceSolid },
  youAvatar: { width: 28, height: 28, borderRadius: 999, backgroundColor: C.avatar, alignItems: 'center', justifyContent: 'center' },
  initial: { color: C.textPrimary, fontSize: 13, fontWeight: '700' },
  youLabel: { color: C.textPrimary, fontSize: 13, fontWeight: '700' },
  vline: { width: 1.5, height: 18, backgroundColor: LINE },
  atlas: { width: 280, alignItems: 'center', gap: 6, paddingHorizontal: 16, paddingTop: 14, paddingBottom: 16, borderRadius: 20, backgroundColor: '#0E1A33', borderWidth: StyleSheet.hairlineWidth, borderColor: '#7C9CFF66' },
  atlasHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  atlasName: { color: C.textPrimary, fontSize: 17, fontWeight: '700' },
  atlasRole: { color: C.textTertiary, fontSize: 15 },
  atlasLine: { color: C.textSecondary, fontSize: 13, lineHeight: 16, textAlign: 'center' },
  chips: { flexDirection: 'row', gap: 6, paddingTop: 4 },
  chip: { height: 24, paddingHorizontal: 10, borderRadius: 999, justifyContent: 'center' },
  chipText: { fontSize: 11, fontWeight: '700' },
  grid: { alignSelf: 'stretch', gap: 14 },
  pair: { flexDirection: 'row', gap: GAP },
  spine: { position: 'absolute', left: '50%', marginLeft: -0.75, top: 0, width: 1.5, backgroundColor: LINE },
  stub: { position: 'absolute', top: 22, left: '50%', marginLeft: -GAP / 2, width: GAP, height: 1.5, backgroundColor: LINE },
  stubHalf: { width: GAP / 2 },
  card: { flex: 1, gap: 10, padding: 12, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, borderColor: C.hairline },
  cardHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6, minHeight: 20 },
  cardTitle: { flexShrink: 1, color: C.textPrimary, fontSize: 13, fontWeight: '700' },
  agent: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44 },
  agentName: { color: C.textPrimary, fontSize: 13, fontWeight: '700', lineHeight: 16 },
  list: { marginTop: 16 },
  listTeam: { color: C.textTertiary, fontSize: 13, fontWeight: '700', marginTop: 16, marginBottom: 2 },
  listRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52 },
  listRole: { color: C.textTertiary, fontWeight: '400' },
  legend: { marginTop: 22, gap: 4 },
  legendRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
});
