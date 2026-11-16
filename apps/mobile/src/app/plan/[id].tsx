import { useMemo, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useShallow } from 'zustand/react/shallow';
import { ESTIMATE_STEP_MIN, MAX_ESTIMATE_MIN, MIN_ESTIMATE_MIN, TITLE_MAX } from '@parabolic/agent';
import { formatDuration } from '@parabolic/shared';
import { Sheet } from '@/components/sheet';
import { Press } from '@/components/press';
import { Button, Icon, Stepper } from '@/design/primitives';
import { haptic } from '@/design/motion';
import { paper } from '@/design/paper-tokens';
import { proposalView } from '@/state/agent-preview';
import { useEngineInput } from '@/state/engine';
import { afterWords, planFit, planRows } from '@/state/goals';
import { usePlanConnection } from '@/state/plan-connection';
import { useStore } from '@/state/store';

/**
 * A plan an assistant drafted for a goal, waiting for the person (Paper: "Goals / 4 Plan to approve"). Every task
 * carries its reason and its own "done when". Where the tasks would land is worked out on the phone by the ordinary
 * day planner. Nothing changes until "Add n tasks", and the toast offers Undo.
 *
 * "Edit" lets the person remove a task, rename it or change its estimate first (agent-layer design, step 4). An edit
 * changes the waiting proposal only, and the fit line above is worked out again from what is left.
 */
export default function PlanSheet() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { planProposals, milestones, bias } = useStore(useShallow(s => ({ planProposals: s.planProposals, milestones: s.milestones, bias: s.bias })));
  const decide = useStore(s => s.decidePlanProposal);
  const edit = useStore(s => s.editPlanProposal);
  const [editing, setEditing] = useState(false);
  const input = useEngineInput();
  const connection = usePlanConnection();
  const proposal = planProposals.find(p => p.id === id);
  const milestone = milestones.find(m => m.id === proposal?.milestoneId);
  const tz = input.settings.timeZone;
  const view = useMemo(() => (proposal && milestone ? proposalView(proposal, milestone, bias, input, input.now) : null), [proposal, milestone, bias, input]);

  if (!proposal || !milestone || !view) return <Sheet title="This plan no longer exists."><View /></Sheet>;
  if (proposal.decision !== undefined) {
    return <Sheet title={proposal.decision === 'approved' ? 'This plan was added to your tasks.' : 'This plan was declined.'}><View /></Sheet>;
  }

  const rows = planRows(proposal, view.candidates);
  const n = rows.length;
  const fit = planFit(view.preview, n, milestone.deadline, input.now, tz);
  const warn = fit.tone === 'warn';
  const from = connection && connection.provider.id === proposal.source.provider ? connection.name : 'your assistant';
  const close = (decision: 'approved' | 'declined') => {
    decide(proposal.id, decision);
    if (decision === 'approved') haptic.success();
    router.back();
  };

  return (
    <Sheet tone="amber" contentStyle={styles.body}
      footer={{ label: `Add ${n} ${n === 1 ? 'task' : 'tasks'}`, onPress: () => close('approved') }}
      footerNote="Nothing changes until you add them. You can undo it."
      footerExtra={<Button kind="secondary" label="Decline plan" onPress={() => close('declined')} />}>
      <View style={{ gap: 8 }}>
        <Text style={styles.eyebrow}>Plan from {from} · needs your approval</Text>
        <Text style={styles.title} accessibilityRole="header">{n} {n === 1 ? 'task' : 'tasks'}, {formatDuration(view.preview.totalMin)}</Text>
        <Text style={styles.summary}>For “{milestone.title}”. {proposal.draft.summary}</Text>
      </View>

      <View style={[styles.fit, warn && styles.fitWarn]} accessible accessibilityLabel={`${fit.lead} ${fit.rest}`}>
        <Icon n="calendar" s={16} c={warn ? paper.color.accentYellow : paper.color.accentCobalt} />
        <Text style={styles.fitText}><Text style={styles.strong}>{fit.lead}</Text> {fit.rest}</Text>
      </View>

      <View>
        <View style={styles.listHead}>
          <Text style={styles.label}>Tasks</Text>
          <Press to={0.96} accessibilityRole="button" accessibilityLabel={editing ? 'Finish editing the tasks' : 'Edit the tasks before adding them'}
            onPress={() => { haptic.tap(); setEditing(e => !e); }} style={styles.editToggle}>
            <Text style={styles.editToggleText}>{editing ? 'Done editing' : 'Edit'}</Text>
          </Press>
        </View>
        {rows.map((r, i) => {
          const after = afterWords(r.after);
          const line = i < rows.length - 1 && styles.rowLine;
          if (editing) {
            const step = (dir: -1 | 1) => {
              const next = r.draftEstimateMin + dir * ESTIMATE_STEP_MIN;
              if (next >= MIN_ESTIMATE_MIN && next <= MAX_ESTIMATE_MIN) edit(proposal.id, { type: 'estimate', key: r.key, estimateMin: next });
            };
            return (
              <View key={r.key} style={[styles.row, line]}>
                <Text style={styles.number}>{r.n}</Text>
                <View style={{ flex: 1, gap: 10 }}>
                  <TitleField n={r.n} title={r.title} onSave={title => edit(proposal.id, { type: 'retitle', key: r.key, title })} />
                  <View style={styles.editRow}>
                    <Stepper label={`Estimate for task ${r.n}`} display={formatDuration(r.estimateMin)} onStep={step} />
                    {n > 1 && (
                      <Button kind="danger" compact label="Remove task" accessibilityLabel={`Remove task ${r.n}: ${r.title}`}
                        onPress={() => { edit(proposal.id, { type: 'remove', key: r.key }); }} />
                    )}
                  </View>
                </View>
              </View>
            );
          }
          return (
            <View key={r.key} style={[styles.row, line]} accessible
              accessibilityLabel={`Task ${r.n}: ${r.title}, ${formatDuration(r.estimateMin)}. ${r.reason} ${after} Done when: ${r.doneWhen}`}>
              <Text style={styles.number}>{r.n}</Text>
              <View style={{ flex: 1, gap: 4 }}>
                <View style={styles.rowHead}>
                  <Text style={styles.rowTitle}>{r.title}</Text>
                  <Text style={styles.estimate}>{formatDuration(r.estimateMin)}</Text>
                </View>
                <Text style={styles.reason}>{r.reason}{after ? ` ${after}` : ''}</Text>
                <Text style={styles.doneWhen}>Done when: {r.doneWhen}</Text>
              </View>
            </View>
          );
        })}
      </View>

      {proposal.draft.questions.length > 0 && (
        <View style={{ gap: 6 }}>
          <Text style={styles.label}>Left open by the assistant</Text>
          {proposal.draft.questions.map(q => <Text key={q} style={styles.reason}>{q}</Text>)}
        </View>
      )}
      <Text style={styles.doneWhen}>You set how much each task matters and when it is due through the goal. The assistant only drafted the tasks; it did not see your schedule.</Text>
    </Sheet>
  );
}

/** A task's name while editing. Saved when the field is left; a name that cannot be saved (empty) goes back to the old one. */
function TitleField({ n, title, onSave }: { n: number; title: string; onSave(title: string): boolean }) {
  const [text, setText] = useState(title);
  return (
    <TextInput value={text} onChangeText={setText} maxLength={TITLE_MAX} accessibilityLabel={`Name of task ${n}`} style={styles.input}
      placeholder="Task name" placeholderTextColor={paper.color.textTertiary} returnKeyType="done" submitBehavior="blurAndSubmit"
      onEndEditing={() => { if (!onSave(text)) setText(title); }} />
  );
}

const styles = StyleSheet.create({
  body: { gap: 16 },
  eyebrow: { ...paper.type.eyebrow, color: paper.color.accentYellow, textTransform: 'uppercase' },
  title: { ...paper.type.headline, color: paper.color.textPrimary },
  summary: { color: paper.color.textSecondary, fontSize: 15, lineHeight: 22 },
  fit: { flexDirection: 'row', gap: 10, paddingVertical: 12, paddingHorizontal: 14, borderRadius: paper.radius.md, backgroundColor: paper.color.intelFill, borderWidth: 1, borderColor: paper.color.intelLine },
  fitWarn: { backgroundColor: paper.color.surfaceChip, borderColor: paper.color.accentYellow },
  fitText: { flex: 1, color: paper.color.textPrimary, fontSize: 15, lineHeight: 21 },
  strong: { fontWeight: '700' },
  row: { flexDirection: 'row', gap: 12, paddingVertical: 14 },
  rowLine: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: paper.color.surfaceChip },
  number: { width: 20, color: paper.color.textTertiary, fontSize: 15, lineHeight: 20, fontWeight: '700', fontVariant: ['tabular-nums'] },
  rowHead: { flexDirection: 'row', alignItems: 'baseline', gap: 12 },
  rowTitle: { flex: 1, color: paper.color.textPrimary, fontSize: 15, lineHeight: 20, fontWeight: '700' },
  estimate: { color: paper.color.textSecondary, fontSize: 13, lineHeight: 20, fontVariant: ['tabular-nums'] },
  reason: { color: paper.color.textSecondary, fontSize: 13, lineHeight: 18 },
  doneWhen: { color: paper.color.textTertiary, fontSize: 13, lineHeight: 18 },
  label: { color: paper.color.textSecondary, fontSize: 13, lineHeight: 16, fontWeight: '700' },
  listHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  editToggle: { minHeight: 44, minWidth: 44, justifyContent: 'center', alignItems: 'flex-end' },
  editToggleText: { color: paper.color.accentCobalt, fontSize: 15, lineHeight: 20, fontWeight: '700' },
  input: { minHeight: 44, paddingHorizontal: 14, paddingVertical: 10, borderRadius: paper.radius.md, backgroundColor: paper.color.surfaceSolid, color: paper.color.textPrimary, fontSize: 15, lineHeight: 20, fontWeight: '700' },
  editRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
});
