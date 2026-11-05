import { StyleSheet, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useShallow } from 'zustand/react/shallow';
import { formatHM, WEEKDAY_SHORT, toWall } from '@parabolic/shared';
import { Press } from '@/components/press';
import { HoldingFrame } from '@/components/holding/frame';
import { useOrg } from '@/components/holding/hooks';
import { Icon } from '@/design/primitives';
import { paper } from '@/design/paper-tokens';
import { haptic } from '@/design/motion';
import { STATE_LABEL, cancelMission, type MissionState, type Step } from '@/state/holding';
import { useHolding } from '@/state/holding-store';
import { useStore } from '@/state/store';

const C = paper.color;
const TONE: Record<MissionState, string> = {
  proposed: C.textSecondary, awaiting: C.accentYellow, queued: C.textSecondary, running: C.accentCobalt,
  blocked: C.danger, failed: C.danger, completed: C.textPrimary, cancelled: C.textTertiary,
};

/**
 * One mission (Paper: "Holding co. (Delegate) / 4 Mission detail"): what done means, the plan's steps with
 * when and who, and what it has cost as the tool reported it. No percentage: a step is done, running, or queued.
 */
export default function MissionScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const org = useOrg();
  const { now, tz, toast } = useStore(useShallow(s => ({ now: s.now, tz: s.settings.timeZone, toast: s.showToast })));
  const m = org?.missions.find(x => x.id === id);
  if (!org || !m) {
    return <HoldingFrame><Text style={styles.title}>This mission no longer exists.</Text></HoldingFrame>;
  }
  const team = org.teams.find(t => t.id === m.teamId);
  const agent = org.agents.find(a => a.id === m.agentId);
  const decision = org.decisions.find(d => d.missionId === m.id);
  const open = m.state !== 'completed' && m.state !== 'cancelled';
  const when = (at: number) => `${WEEKDAY_SHORT[toWall(at, tz).weekday]} ${formatHM(at, tz)}`;

  const cancel = () => {
    const r = cancelMission(org, m.id, now);
    if (!r) return;
    haptic.tick();
    useHolding.getState().restore(r.org);
    toast(`Cancelled · ${m.title}`, () => useHolding.getState().restore(r.undo));
  };

  return (
    <HoldingFrame
      right={(
        <View style={[styles.pill, { borderColor: TONE[m.state] }]} accessible accessibilityLabel={`State: ${STATE_LABEL[m.state]}`}>
          <View style={[styles.pillDot, { backgroundColor: TONE[m.state] }]} />
          <Text style={[styles.pillLabel, { color: TONE[m.state] }]}>{STATE_LABEL[m.state]}</Text>
        </View>
      )}
      footer={open ? (
        <>
          <Press accessibilityRole="button" accessibilityLabel={`Cancel mission: ${m.title}`} style={[styles.btn, styles.btnSecondary]} onPress={cancel}>
            <Text style={styles.btnLabel}>Cancel mission</Text>
          </Press>
          {decision ? (
            <Press accessibilityRole="button" accessibilityLabel={`Decide: ${decision.title}`} style={[styles.btn, styles.btnPrimary]}
              onPress={() => { haptic.tap(); router.push({ pathname: '/holding/decision/[id]', params: { id: decision.id } }); }}>
              <Text style={[styles.btnLabel, { color: C.bg }]}>Decide</Text>
            </Press>
          ) : (
            <Press accessibilityRole="button" accessibilityLabel="Ask Atlas about this mission" style={[styles.btn, styles.btnPrimary]}
              onPress={() => { haptic.tap(); router.push('/delegate'); }}>
              <Text style={[styles.btnLabel, { color: C.bg }]}>Ask Atlas</Text>
            </Press>
          )}
        </>
      ) : undefined}>
      <Text style={styles.eyebrow}>Mission · {[team?.name, agent?.name].filter(Boolean).join(' · ')}{org.demo ? ' · Demo data' : ''}</Text>
      <Text style={styles.title} accessibilityRole="header">{m.title}</Text>
      {m.doneWhen ? <Text style={styles.body}>Done when: {m.doneWhen}</Text> : null}
      {m.state === 'blocked' || m.state === 'failed' ? (
        <View style={styles.blocker}>
          <Text style={[styles.body, { color: C.danger }]}>{STATE_LABEL[m.state]}: {m.blocker ?? 'no reason given'}</Text>
        </View>
      ) : null}
      {m.verdict === 'declined' ? <Text style={styles.body}>You declined it{m.note ? `: “${m.note}”` : ''}.</Text> : null}

      {m.steps?.length ? (
        <View style={styles.steps}>
          {m.steps.map((s, i) => <StepRow key={i} s={s} last={i === (m.steps?.length ?? 0) - 1} when={when} />)}
        </View>
      ) : (
        <Text style={[styles.meta, styles.noPlan]}>{m.report ? `${m.report.text} · ${m.report.source.label} ${formatHM(m.report.source.at, tz)}` : 'No plan or report yet.'}</Text>
      )}
      {m.spend ? <Text style={[styles.meta, styles.spend]}>{m.spend}</Text> : null}
    </HoldingFrame>
  );
}

function StepRow({ s, last, when }: { s: Step; last: boolean; when(at: number): string }) {
  const detail = s.at ? `${s.detail} ${when(s.at.at)}` : s.detail;
  return (
    <View style={styles.step} accessible accessibilityLabel={`${s.title}. ${s.state === 'done' ? 'Done' : s.state === 'running' ? 'In progress' : 'Queued'}. ${detail}`}>
      <View style={styles.rail}>
        {s.state === 'done' ? (
          <View style={[styles.node, { backgroundColor: C.textPrimary }]}><Icon n="check" s={12} c={C.bg} w={3} /></View>
        ) : s.state === 'running' ? (
          <View style={[styles.node, styles.nodeRun]}><View style={styles.nodeCore} /></View>
        ) : <View style={[styles.node, styles.nodeQueued]} />}
        {!last ? <View style={[styles.railLine, s.state === 'done' && { backgroundColor: C.eventOutline }]} /> : null}
      </View>
      <View style={styles.stepBody}>
        <Text style={[styles.stepTitle, s.state === 'running' && { color: C.accentCobalt }, s.state === 'queued' && { color: C.textSecondary }]}>{s.title}</Text>
        <Text style={styles.meta}>{detail}</Text>
        {s.artifact ? (
          <View style={styles.artifact}>
            <Icon n="branch" s={16} c={C.icon} />
            <Text style={[styles.stepTitle, styles.grow]} numberOfLines={1}>{s.artifact.label}</Text>
            <Text style={styles.meta}>{s.artifact.meta}</Text>
          </View>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1 },
  eyebrow: { color: C.textSecondary, fontSize: 13, lineHeight: 17 },
  title: { color: C.textPrimary, fontSize: 30, fontWeight: '800', letterSpacing: -0.9, lineHeight: 36, marginTop: 8 },
  body: { color: C.textSecondary, fontSize: 15, lineHeight: 21, marginTop: 10 },
  meta: { color: C.textTertiary, fontSize: 13, lineHeight: 17 },
  blocker: { marginTop: 12, padding: 14, borderRadius: 16, backgroundColor: '#FF7D6E1A' },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 7, height: 32, paddingHorizontal: 12, borderRadius: 999, borderWidth: StyleSheet.hairlineWidth, backgroundColor: C.surfaceGlass },
  pillDot: { width: 7, height: 7, borderRadius: 4 },
  pillLabel: { fontSize: 13, fontWeight: '700' },
  steps: { marginTop: 24 },
  step: { flexDirection: 'row', gap: 14 },
  rail: { width: 20, alignItems: 'center' },
  node: { width: 20, height: 20, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  nodeRun: { borderWidth: 2, borderColor: C.accentCobalt },
  nodeCore: { width: 8, height: 8, borderRadius: 4, backgroundColor: C.accentCobalt },
  nodeQueued: { borderWidth: 1.5, borderColor: C.textTertiary },
  railLine: { flex: 1, width: 1.5, backgroundColor: C.hairline, marginVertical: 2 },
  stepBody: { flex: 1, gap: 2, paddingBottom: 22 },
  stepTitle: { color: C.textPrimary, fontSize: 15, fontWeight: '700', lineHeight: 20 },
  artifact: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 10, minHeight: 44, paddingHorizontal: 14, borderRadius: 12, backgroundColor: C.surfaceChip },
  noPlan: { marginTop: 20 },
  spend: { marginTop: 4, paddingTop: 16, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.hairline },
  btn: { height: 52, borderRadius: 999, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 20 },
  btnPrimary: { flex: 1, backgroundColor: C.fabFill },
  btnSecondary: { backgroundColor: C.surfaceChip },
  btnLabel: { color: C.textPrimary, fontSize: 15, fontWeight: '700' },
});
