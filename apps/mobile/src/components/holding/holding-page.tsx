import { memo, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import Svg, { Defs, LinearGradient, RadialGradient, Rect, Stop } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { WEEKDAY_SHORT, formatHM, toWall } from '@parabolic/shared';
import { Press } from '@/components/press';
import { Icon } from '@/design/primitives';
import { paper } from '@/design/paper-tokens';
import { haptic } from '@/design/motion';
import { agentStatus, board, boardLines, currentMission, teamAgents, teamRows, type Decision, type Mark, type Org, type TeamRow } from '@/state/holding';
import { useDecide, useOrg, useShippedThisWeek } from './hooks';
import { MarkGlyph, StatusDot } from './marks';
import { useStore } from '@/state/store';

const C = paper.color;

/**
 * The AI-led holding company: the page left of Home (PAR-104; Paper: "Holding co. (Delegate) / 1 Live").
 * You manage outcomes, not agents: what needs you, what is running, what is stuck, what shipped.
 * Counts are counts of real records; nothing here shows a percentage or made-up activity.
 */
export const HoldingPage = memo(function HoldingPage() {
  const insets = useSafeAreaInsets();
  const tz = useStore(s => s.settings.timeZone);
  const org = useOrg();

  return (
    <View style={styles.root}>
      <Glow />
      <ScrollView contentContainerStyle={[styles.content, { paddingTop: insets.top + 12 }]} showsVerticalScrollIndicator={false}>
        <View style={styles.header}>
          <View style={styles.grow}>
            <Text style={styles.title} accessibilityRole="header">Holding co.</Text>
            <Text style={styles.sub}>Run by Atlas, your chief of staff</Text>
          </View>
          <Press accessibilityRole="button" accessibilityLabel="Who works for you: the org chart" hitSlop={4} style={styles.orgBtn}
            onPress={() => { haptic.tap(); router.push('/holding/org'); }}>
            <Icon n="org" s={22} c={C.icon} />
          </Press>
        </View>
        {org ? <Body org={org} tz={tz} /> : null}
      </ScrollView>
    </View>
  );
});

const Body = memo(function Body({ org, tz }: { org: Org; tz: string }) {
  const b = board(org);
  const lines = boardLines(b);
  const rows = useMemo(() => teamRows(org), [org]);
  const report = org.lastReport ? `Last report from ${org.lastReport.label} ${formatHM(org.lastReport.at, tz)}` : 'No report from Atlas yet';

  if (b.empty) {
    return (
      <View style={styles.empty}>
        <Text style={styles.emptyTitle}>Nothing connected yet</Text>
        <Text style={styles.body}>Atlas has no agents to run. Connect an assistant and it will show here, with what it is doing and what it needs from you.</Text>
      </View>
    );
  }

  return (
    <>
      <View style={styles.boardWrap} accessible accessibilityLabel={lines.map(l => l.lead + l.rest).join(' ')}>
        <Text style={styles.board}>
          {lines.map((l, i) => (
            <Text key={i}>
              <Text style={[styles.boardLead, l.tone === 'needs' && { color: C.accentYellow }, l.tone === 'blocked' && { color: C.danger }]}>{l.lead}</Text>
              {l.rest}{i < lines.length - 1 ? '\n' : ''}
            </Text>
          ))}
        </Text>
        <Text style={styles.meta}>{report}{org.demo ? ' · Demo data' : ''}</Text>
      </View>

      {org.decisions[0] ? <DecisionCard key={org.decisions[0].id} org={org} d={org.decisions[0]} /> : null}

      <View style={styles.section}>
        <View style={styles.sectionHead}>
          <Text style={styles.sectionTitle} accessibilityRole="header">The organisation</Text>
          <Text style={styles.meta}>{org.teams.length} teams · {org.agents.length} agents</Text>
        </View>
        {rows.map((r, i) => <TeamLine key={r.team.id} org={org} row={r} last={i === rows.length - 1} />)}
      </View>

      <ShippedSection org={org} tz={tz} />

      <View style={styles.privacy}>
        <Icon n="lock" s={15} c={C.textTertiary} />
        <Text style={[styles.meta, styles.grow]}>Agents see only what each brief shares. Your calendar, energy and health stay on this phone.</Text>
      </View>
    </>
  );
});

const ShippedSection = memo(function ShippedSection({ org, tz }: { org: Org; tz: string }) {
  const done = useShippedThisWeek(org);
  return (
    <View style={styles.section}>
      <View style={styles.sectionHead}>
        <Text style={styles.sectionTitle} accessibilityRole="header">Shipped this week</Text>
        <Press accessibilityRole="button" accessibilityLabel="See everything shipped" hitSlop={8} onPress={() => { haptic.tap(); router.push('/holding/shipped'); }}>
          <Text style={styles.link}>See all</Text>
        </Press>
      </View>
      {done.length ? done.map(m => {
        const agent = org.agents.find(a => a.id === m.agentId);
        const at = m.doneAt ?? 0;
        return (
          <View key={m.id} style={styles.shipped} accessible accessibilityLabel={`${m.title}. ${agent?.name ?? ''} ${m.output ?? ''}`}>
            <Text style={styles.shippedDay}>{WEEKDAY_SHORT[toWall(at, tz).weekday]}</Text>
            <View style={styles.grow}>
              <Text style={styles.rowTitle}>{m.title}</Text>
              <Text style={styles.rowSub}>{[agent?.name, m.output].filter(Boolean).join(' · ')}</Text>
            </View>
          </View>
        );
      }) : <Text style={[styles.rowSub, styles.shippedEmpty]}>Nothing finished in the last seven days.</Text>}
    </View>
  );
});

/** The first decision waiting for you. "Look closer" opens the full decision: what it touches, costs, and the way back. */
const DecisionCard = memo(function DecisionCard({ org, d }: { org: Org; d: Decision }) {
  const decideIt = useDecide();
  const mission = org.missions.find(m => m.id === d.missionId);
  const agent = org.agents.find(a => a.id === mission?.agentId);
  const team = org.teams.find(t => t.id === mission?.teamId);
  const index = org.decisions.indexOf(d) + 1;

  return (
    <View style={styles.card}>
      <Wash />
      <View style={styles.cardHead}>
        <Text style={styles.cardEyebrow}>Needs you · {index} of {org.decisions.length}</Text>
        <Text style={styles.meta}>{[agent?.name, team?.name].filter(Boolean).join(' · ')}</Text>
      </View>
      <View style={styles.cardText}>
        <Text style={styles.cardTitle}>{d.title}</Text>
        <Text style={styles.body}>{d.why} {d.reversible}</Text>
      </View>
      <View style={styles.cardActions}>
        <Press accessibilityRole="button" accessibilityLabel={d.action} style={[styles.btn, styles.btnPrimary]} onPress={() => decideIt(d.id, 'approved')}>
          <Text style={[styles.btnLabel, { color: C.bg }]}>{d.action}</Text>
        </Press>
        <Press accessibilityRole="button" accessibilityLabel="Look closer: what it touches, costs, and how to undo it" style={[styles.btn, styles.btnSecondary]}
          onPress={() => { haptic.tap(); router.push({ pathname: '/holding/decision/[id]', params: { id: d.id } }); }}>
          <Text style={styles.btnLabel}>Look closer</Text>
        </Press>
      </View>
    </View>
  );
});

const MARK_WORDS: Record<Mark, string> = { running: 'running', needs: 'needs you', queued: 'queued', blocked: 'blocked' };

/** One team: lead, what it is doing in its own words, one mark per open mission. Tap to see its agents. */
function TeamLine({ org, row, last }: { org: Org; row: TeamRow; last: boolean }) {
  const [open, setOpen] = useState(false);
  const counts = row.marks.reduce<Partial<Record<Mark, number>>>((a, m) => ({ ...a, [m]: (a[m] ?? 0) + 1 }), {});
  const spoken = (Object.keys(counts) as Mark[]).map(m => `${counts[m]} ${MARK_WORDS[m]}`).join(', ') || 'idle';
  const idle = row.tone === 'idle';
  return (
    <View style={!last && styles.rowLine}>
      <Press to={0.98} accessibilityRole="button" accessibilityState={{ expanded: open }}
        accessibilityLabel={`${row.team.name}, led by ${row.lead?.name ?? 'no one'}. ${row.line}. ${spoken}.`}
        style={styles.row} onPress={() => { haptic.tap(); setOpen(o => !o); }}>
        <View style={styles.grow}>
          <Text style={[styles.rowTitle, idle && { color: C.textSecondary }]}>
            {row.team.name}<Text style={styles.rowLead}> · {row.lead?.name ?? 'No lead'}</Text>
          </Text>
          <Text style={[styles.rowSub, row.tone === 'blocked' && { color: C.danger }, idle && { color: C.textTertiary }]} numberOfLines={2}>{row.line}</Text>
        </View>
        <View style={styles.marks}>
          {row.marks.length ? row.marks.map((m, i) => <MarkGlyph key={i} m={m} />) : <Text style={styles.meta}>Idle</Text>}
        </View>
      </Press>
      {open ? (
        <View style={styles.agents}>
          {teamAgents(org, row.team).map(a => {
            const m = currentMission(org, a.id);
            return (
              <Press key={a.id} to={0.98} accessibilityRole="button" accessibilityLabel={`${a.name}, ${a.role}. ${m ? m.title : 'Nothing assigned'}. Open profile`}
                style={styles.agent} onPress={() => { haptic.tap(); router.push({ pathname: '/holding/agent/[id]', params: { id: a.id } }); }}>
                <StatusDot s={agentStatus(org, a.id)} />
                <Text style={[styles.rowSub, styles.agentName, !a.connected && { color: C.textTertiary }]}>{a.name}</Text>
                <Text style={[styles.rowSub, styles.grow]} numberOfLines={1}>{m ? m.title : `${a.role} · ${a.runsOn}`}</Text>
                <Icon n="right" s={14} c={C.textTertiary} />
              </Press>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

/** Indigo light from the top-left corner (Paper: radial, 140% × 90% at 0 0). */
function Glow() {
  return (
    <Svg style={StyleSheet.absoluteFill} pointerEvents="none" width="100%" height={620}>
      <Defs>
        <RadialGradient id="holding-glow" cx="0" cy="0" rx="560" ry="560" gradientUnits="userSpaceOnUse">
          <Stop offset="0" stopColor="#38A8FF" stopOpacity={0.55} />
          <Stop offset="0.26" stopColor="#0B62E8" stopOpacity={0.3} />
          <Stop offset="0.46" stopColor="#073A9C" stopOpacity={0.18} />
          <Stop offset="0.7" stopColor={C.bg} stopOpacity={0} />
        </RadialGradient>
      </Defs>
      <Rect x={0} y={0} width="100%" height={620} fill="url(#holding-glow)" />
    </Svg>
  );
}

/** The decision card's cobalt wash, strongest top-left. */
function Wash() {
  return (
    <Svg style={StyleSheet.absoluteFill} pointerEvents="none" width="100%" height="100%">
      <Defs>
        <LinearGradient id="holding-wash" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor="#0C3F9C" stopOpacity={0.86} />
          <Stop offset="1" stopColor={C.bg} stopOpacity={1} />
        </LinearGradient>
      </Defs>
      <Rect x={0} y={0} width="100%" height="100%" fill="url(#holding-wash)" />
    </Svg>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  content: { paddingHorizontal: 16, paddingBottom: 160 },
  grow: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48 },
  orgBtn: { width: 44, height: 44, borderRadius: 999, backgroundColor: C.surfaceGlass, borderWidth: StyleSheet.hairlineWidth, borderColor: C.surfaceChip, alignItems: 'center', justifyContent: 'center' },
  link: { color: C.accentCobalt, fontSize: 13, fontWeight: '700', lineHeight: 17 },
  title: { color: C.textPrimary, fontSize: 30, fontWeight: '800', letterSpacing: -0.9, lineHeight: 34 },
  sub: { color: C.textSecondary, fontSize: 13, lineHeight: 16 },
  boardWrap: { gap: 10, paddingTop: 28, paddingBottom: 22 },
  board: { color: C.textSecondary, fontSize: 30, letterSpacing: -0.9, lineHeight: 36 },
  boardLead: { color: C.textPrimary, fontWeight: '700' },
  meta: { color: C.textTertiary, fontSize: 13, lineHeight: 17 },
  body: { color: C.textSecondary, fontSize: 15, lineHeight: 21 },
  card: { borderRadius: 20, padding: 16, gap: 14, overflow: 'hidden' },
  cardHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  cardEyebrow: { color: C.accentYellow, fontSize: 13, fontWeight: '700', lineHeight: 16 },
  cardText: { gap: 6 },
  cardTitle: { color: C.textPrimary, fontSize: 17, fontWeight: '700', lineHeight: 22 },
  cardActions: { flexDirection: 'row', gap: 8 },
  btn: { height: 44, borderRadius: 999, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 18 },
  btnPrimary: { flex: 1, backgroundColor: C.fabFill },
  btnSecondary: { backgroundColor: C.surfaceChip },
  btnLabel: { color: C.textPrimary, fontSize: 15, fontWeight: '700' },
  section: { paddingTop: 30 },
  sectionHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', paddingBottom: 6 },
  sectionTitle: { color: C.textPrimary, fontSize: 20, fontWeight: '700', letterSpacing: -0.4, lineHeight: 26 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60, paddingVertical: 8 },
  rowLine: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.hairline },
  rowTitle: { color: C.textPrimary, fontSize: 15, fontWeight: '700', lineHeight: 20 },
  rowLead: { color: C.textTertiary, fontWeight: '400' },
  rowSub: { color: C.textSecondary, fontSize: 13, lineHeight: 16 },
  marks: { width: 64, flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: 6 },
  agents: { paddingBottom: 8 },
  agent: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44 },
  agentName: { width: 76, color: C.textPrimary, fontWeight: '700' },
  shipped: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingVertical: 10 },
  shippedDay: { width: 44, color: C.textSecondary, fontSize: 15, fontWeight: '700', lineHeight: 20 },
  shippedEmpty: { paddingVertical: 10 },
  privacy: { flexDirection: 'row', gap: 10, paddingTop: 22, alignItems: 'flex-start' },
  empty: { paddingTop: 28, gap: 8 },
  emptyTitle: { color: C.textPrimary, fontSize: 22, fontWeight: '700' },
});
