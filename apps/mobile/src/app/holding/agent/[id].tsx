import { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { formatHM } from '@parabolic/shared';
import { Press } from '@/components/press';
import { HoldingFrame } from '@/components/holding/frame';
import { useOrg } from '@/components/holding/hooks';
import { STATUS_WORDS, StatusDot } from '@/components/holding/marks';
import { Icon } from '@/design/primitives';
import { paper } from '@/design/paper-tokens';
import { haptic } from '@/design/motion';
import { STATE_LABEL, agentStatus, currentMission, permissionSummary, stepLine } from '@/state/holding';
import { useHolding } from '@/state/holding-store';
import { useStore } from '@/state/store';

const C = paper.color;

/**
 * One agent (Paper: "Holding co. (Delegate) / 5 Agent profile" and "6 Renaming"). Names are yours: rename it here.
 * Shows what it is on now, what it works through, and what it does alone versus asks first.
 */
export default function AgentScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const org = useOrg();
  const tz = useStore(s => s.settings.timeZone);
  const toast = useStore(s => s.showToast);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const agent = org?.agents.find(a => a.id === id);
  if (!org || !agent) return <HoldingFrame><Text style={styles.name}>This agent is no longer in your organisation.</Text></HoldingFrame>;

  const team = org.teams.find(t => t.agentIds.includes(agent.id));
  const status = agentStatus(org, agent.id);
  const m = currentMission(org, agent.id);
  const perms = permissionSummary(agent);

  const startRename = () => { haptic.tap(); setDraft(agent.name); setEditing(true); };
  const saveName = () => {
    const before = agent.name;
    const clean = draft.trim();
    setEditing(false);
    if (!clean || clean === before) return;
    useHolding.getState().rename(agent.id, clean);
    haptic.tick();
    toast(`Renamed to ${clean.slice(0, 24)}`, () => useHolding.getState().rename(agent.id, before));
  };

  return (
    <HoldingFrame right={org.demo ? <Text style={styles.meta}>Demo data</Text> : undefined}
      footer={agent.connected ? (
        <Press accessibilityRole="button" accessibilityLabel={`Give ${agent.name} work: opens Delegate`} style={styles.btnPrimary}
          onPress={() => { haptic.tap(); router.push('/delegate'); }}>
          <Text style={[styles.btnLabel, { color: C.bg }]}>Give {agent.name} work</Text>
        </Press>
      ) : undefined}>
      <Text style={styles.eyebrow}>{team ? `${team.name} · reports to Atlas` : 'Reports to you'}</Text>

      {editing ? (
        <View style={styles.renameRow}>
          <TextInput value={draft} onChangeText={setDraft} autoFocus maxLength={24} selectTextOnFocus returnKeyType="done" onSubmitEditing={saveName}
            accessibilityLabel="Agent name" style={styles.input} selectionColor={C.accentCobalt} disableFullscreenUI />
          <Press accessibilityRole="button" accessibilityLabel="Save name" style={styles.saveBtn} onPress={saveName}>
            <Text style={[styles.btnLabel, { color: C.bg }]}>Save</Text>
          </Press>
        </View>
      ) : (
        <View style={styles.nameRow}>
          <Text style={styles.name} accessibilityRole="header" numberOfLines={1}>{agent.name}</Text>
          <Press accessibilityRole="button" accessibilityLabel={`Rename ${agent.name}`} style={styles.chip} onPress={startRename}>
            <Icon n="pencil" s={14} c={C.textPrimary} w={2} />
            <Text style={styles.chipLabel}>Rename</Text>
          </Press>
        </View>
      )}
      {editing ? <Text style={styles.meta}>Only you see this name. Up to 24 characters.</Text> : null}
      <Text style={styles.body}>{agent.does ?? `${agent.role} · ${agent.runsOn}`}</Text>

      {m ? (
        <Press to={0.98} accessibilityRole="button" accessibilityLabel={`${m.title}. ${STATE_LABEL[m.state]}. Open mission`} style={styles.mission}
          onPress={() => { haptic.tap(); router.push({ pathname: '/holding/mission/[id]', params: { id: m.id } }); }}>
          <StatusDot s={status} />
          <View style={styles.grow}>
            <Text style={styles.rowTitle} numberOfLines={1}>{m.title}</Text>
            <Text style={styles.meta}>{[STATE_LABEL[m.state], stepLine(m)?.toLowerCase(), m.report ? `last word ${formatHM(m.report.source.at, tz)}` : null].filter(Boolean).join(' · ')}</Text>
          </View>
          <Icon n="right" s={16} c={C.textTertiary} w={2} />
        </Press>
      ) : (
        <View style={styles.mission}><StatusDot s={status} /><Text style={styles.meta}>{STATUS_WORDS[status]} · nothing assigned</Text></View>
      )}

      {agent.tools?.length ? (
        <>
          <Text style={styles.section} accessibilityRole="header">Works through</Text>
          {agent.tools.map((t, i, all) => (
            <View key={t.name} style={[styles.tool, i < all.length - 1 && styles.line]}>
              <Text style={styles.toolName}>{t.name}</Text>
              <Text style={[styles.meta, styles.toolDetail]} numberOfLines={1}>{t.detail}</Text>
            </View>
          ))}
        </>
      ) : null}

      {agent.permissions?.length ? (
        <>
          <View style={styles.tiles}>
            <View style={[styles.tile, { backgroundColor: '#3DEBB01A' }]}>
              <Text style={[styles.tileHead, { color: C.path }]}>Does alone</Text>
              <Text style={styles.tileBody}>{perms.alone.join(', ') || 'Nothing'}</Text>
            </View>
            <View style={[styles.tile, { backgroundColor: C.surfaceChip }]}>
              <Text style={[styles.tileHead, { color: C.accentYellow }]}>Asks you first</Text>
              <Text style={styles.tileBody}>{perms.ask.join(', ') || 'Nothing'}</Text>
            </View>
          </View>
          <Press accessibilityRole="button" accessibilityLabel={`Change what ${agent.name} may do`} style={styles.linkRow}
            onPress={() => { haptic.tap(); router.push({ pathname: '/holding/permissions/[id]', params: { id: agent.id } }); }}>
            <Text style={styles.link}>Change what {agent.name} may do</Text>
            <Icon n="right" s={16} c={C.accentCobalt} w={2} />
          </Press>
        </>
      ) : null}
    </HoldingFrame>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1 },
  eyebrow: { color: C.accentIndigo, fontSize: 13, fontWeight: '700', lineHeight: 17 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 4 },
  name: { flexShrink: 1, color: C.textPrimary, fontSize: 48, fontWeight: '800', letterSpacing: -1.9, lineHeight: 56 },
  renameRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 },
  input: { flex: 1, height: 56, paddingHorizontal: 16, borderRadius: 16, borderWidth: 1, borderColor: C.accentCobalt, backgroundColor: C.surfaceSolid, color: C.textPrimary, fontSize: 30, fontWeight: '800' },
  saveBtn: { height: 44, paddingHorizontal: 18, borderRadius: 999, backgroundColor: C.fabFill, alignItems: 'center', justifyContent: 'center' },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 36, paddingHorizontal: 12, borderRadius: 999, backgroundColor: C.surfaceChip },
  chipLabel: { color: C.textPrimary, fontSize: 13, fontWeight: '700' },
  body: { color: C.textSecondary, fontSize: 15, lineHeight: 21, marginTop: 8 },
  meta: { color: C.textTertiary, fontSize: 13, lineHeight: 17 },
  mission: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 20, minHeight: 64, paddingHorizontal: 16, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, borderColor: C.surfaceChip, backgroundColor: C.surfaceGlass },
  rowTitle: { color: C.textPrimary, fontSize: 15, fontWeight: '700', lineHeight: 20 },
  section: { color: C.textPrimary, fontSize: 20, fontWeight: '700', letterSpacing: -0.4, marginTop: 28, marginBottom: 4 },
  tool: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44 },
  line: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.hairline },
  toolName: { color: C.textPrimary, fontSize: 15 },
  toolDetail: { flex: 1, textAlign: 'right' },
  tiles: { flexDirection: 'row', gap: 8, marginTop: 24 },
  tile: { flex: 1, gap: 6, padding: 14, borderRadius: 16 },
  tileHead: { fontSize: 13, fontWeight: '700' },
  tileBody: { color: C.textPrimary, fontSize: 15, lineHeight: 21 },
  linkRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44, marginTop: 8 },
  link: { color: C.accentCobalt, fontSize: 15, fontWeight: '700' },
  btnPrimary: { flex: 1, height: 52, borderRadius: 999, backgroundColor: C.fabFill, alignItems: 'center', justifyContent: 'center' },
  btnLabel: { color: C.textPrimary, fontSize: 15, fontWeight: '700' },
});
