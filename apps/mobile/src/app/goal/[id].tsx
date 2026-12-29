import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useShallow } from 'zustand/react/shallow';
import { formatUsd, isOverMonthlyLimit, monthlySpend } from '@parabolic/agent';
import { formatDuration, type Task } from '@parabolic/shared';
import { Press } from '@/components/press';
import { Screen } from '@/components/screen';
import { Button, Card, Icon, Toggle } from '@/design/primitives';
import { haptic } from '@/design/motion';
import { paper } from '@/design/paper-tokens';
import { planBrief } from '@/state/agent';
import { briefRows, dayLabel, failureLine, goalRun, goalSummary } from '@/state/goals';
import { cancelPlan, startPlan, usePlanConnection, waitLimitMs } from '@/state/plan-connection';
import { dueWords } from '@/state/profile';
import { useStore } from '@/state/store';

/**
 * One goal (Paper: "Goals / 3 Goal, before asking"): what it is, how it will be judged, and whatever it is waiting on.
 * Before a plan is asked for, the screen shows the exact brief that would be sent. A plan that comes back changes
 * nothing until it is approved on its own sheet, and the goal is met only when the person says so.
 */
export default function GoalScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { milestones, tasks, planProposals, agentEvents, projects, now, settings, monthlyLimitUsd } = useStore(useShallow(s => ({
    milestones: s.milestones, tasks: s.tasks, planProposals: s.planProposals, agentEvents: s.agentEvents, projects: s.projects, now: s.now, settings: s.settings, monthlyLimitUsd: s.assistantMonthlyLimitUsd,
  })));
  const achieve = useStore(s => s.achieveMilestone);
  const toast = useStore(s => s.showToast);
  const drop = useStore(s => s.dropMilestone);
  const reopen = useStore(s => s.reopenMilestone);
  const connection = usePlanConnection();
  const [shareObjective, setShareObjective] = useState(false);
  const mounted = useRef(true);
  useEffect(() => () => { mounted.current = false; }, []);

  const tz = settings.timeZone;
  const milestone = milestones.find(m => m.id === id);
  const summary = useMemo(() => (milestone ? goalSummary(milestone, tasks, planProposals, now, tz) : null), [milestone, tasks, planProposals, now, tz]);
  const run = useMemo(() => goalRun(id, agentEvents, now, waitLimitMs(connection)), [id, agentEvents, now, connection]);
  const brief = useMemo(() => (milestone ? planBrief({ projects, now, settings }, milestone, { projectName: shareObjective, notes: false }) : null),
    [milestone, projects, now, settings, shareObjective]);
  const spend = useMemo(() => monthlySpend(agentEvents, now, tz), [agentEvents, now, tz]);

  if (!milestone || !summary || !brief) return <Screen title="This goal no longer exists."><View /></Screen>;
  const project = projects.find(p => p.id === milestone.projectId);
  const mine = tasks.filter(t => t.milestoneId === milestone.id);
  const waiting = run.state === 'waiting';
  const failure = run.state === 'failed' ? failureLine(run.kind) : '';
  const pending = summary.pending;
  const overLimit = Boolean(connection && !connection.ignoreLimit && isOverMonthlyLimit(spend.usd, monthlyLimitUsd));

  const ask = (allowOverLimit = false) => {
    if (!connection) return;
    void startPlan(milestone.id, connection, { projectName: shareObjective }, undefined, { allowOverLimit }).then(outcome => {
      if (outcome.status === 'proposed') {
        haptic.success();
        if (mounted.current) router.push({ pathname: '/plan/[id]', params: { id: outcome.proposal.id } });
      } else if ((outcome.status === 'failed' && outcome.kind !== 'cancelled') || outcome.status === 'blocked') haptic.warn();
    });
  };
  const dropGoal = () => {
    haptic.tap();
    cancelPlan(milestone.id);
    drop(milestone.id);
  };
  const confirmMet = () => {
    // A request still running would answer a goal that is closed.
    cancelPlan(milestone.id);
    achieve(milestone.id);
    haptic.success();
    toast(`Goal met · ${milestone.title}`);
  };

  const taskList = (
    <>
      {mine.length > 0 && (
        <View style={styles.tasks}>
          <Text style={styles.section} accessibilityRole="header">Tasks</Text>
          {mine.map((t, i) => <TaskRow key={t.id} task={t} last={i === mine.length - 1} />)}
        </View>
      )}
      {milestone.status === 'open' && (
        <View style={styles.add}>
          <Button kind="secondary" label="Add a task" icon="plus" onPress={() => router.push({ pathname: '/capture', params: { milestoneId: milestone.id } })} />
        </View>
      )}
    </>
  );
  const askFor = (
    <>
      {summary.canAsk && !waiting && connection && !connection.consented && (
        <Card style={styles.block}>
          <Text style={styles.blockTitle}>Sending isn’t allowed yet</Text>
          <Text style={styles.body}>{connection.name} is saved, but nothing may be sent to it until you allow that for its address.</Text>
          <Button label="Open Assistant" onPress={() => router.push('/assistant')} />
        </Card>
      )}

      {summary.canAsk && !waiting && connection && connection.consented && (
        <View style={styles.ask}>
          <View style={styles.between}>
            <Text style={styles.section} accessibilityRole="header">What {connection.name} will get</Text>
            <Text style={styles.small}>Sent as written</Text>
          </View>
          <Card style={styles.rows}>
            {briefRows(brief).map((r, i, all) => (
              <View key={r.label} style={[styles.row, i < all.length - 1 && styles.rowLine]} accessible accessibilityLabel={`${r.label}: ${r.value}`}>
                <Text style={styles.rowLabel}>{r.label}</Text>
                <Text style={styles.rowValue}>{r.value}</Text>
              </View>
            ))}
          </Card>
          {project && <Toggle label="Include the objective’s name" hint={project.name} value={shareObjective} onChange={setShareObjective} />}
          <View style={styles.never}>
            <Icon n="lock" s={16} c={paper.color.textSecondary} />
            <Text style={styles.neverText}>Never sent: health data, check-ins, your calendar or your schedule. Parabolic fits the tasks into your days on this phone.</Text>
          </View>
          {failure ? <Text style={styles.failure} accessibilityLiveRegion="polite">{failure}</Text> : null}
          {overLimit && monthlyLimitUsd !== null ? (
            <Card style={styles.block}>
              <Text style={[styles.eyebrow, { color: paper.color.accentYellow }]}>Monthly limit reached</Text>
              <Text style={styles.blockTitle}>Spent {formatUsd(spend.usd)} of {formatUsd(monthlyLimitUsd)} this month</Text>
              <Text style={styles.body}>Nothing was sent. Ask anyway for this goal, or change your monthly limit in Assistant.</Text>
              <Button label={`Ask ${connection.name} anyway`} icon="send" onPress={() => ask(true)} />
              <Button kind="secondary" label="Change limit" onPress={() => router.push('/assistant')} />
            </Card>
          ) : (
            <>
              <Button label={`Ask ${connection.name} for a plan`} icon="send" onPress={() => ask(false)} />
              <Text style={styles.note}>
                {connection.where} Nothing changes until you approve the plan.
                {!connection.ignoreLimit && monthlyLimitUsd !== null && spend.usd > 0 ? ` This month: ${formatUsd(spend.usd)} of ${formatUsd(monthlyLimitUsd)}.` : ''}
              </Text>
            </>
          )}
        </View>
      )}

      {summary.canAsk && !waiting && !connection && (
        <Card style={styles.block}>
          <Text style={styles.blockTitle}>No assistant connected</Text>
          <Text style={styles.body}>A plan for a goal comes from an assistant you connect, such as Hermes on your own machine. Without one, add this goal’s tasks yourself with “Add a task”.</Text>
          <Button kind="secondary" label="Connect an assistant" onPress={() => router.push('/assistant')} />
        </Card>
      )}
    </>
  );

  return (
    <Screen title="">
      <View style={styles.head}>
        <Text style={styles.eyebrow}>Goal{project ? ` · ${project.name}` : ''}</Text>
        <Text style={styles.title} accessibilityRole="header">{milestone.title}</Text>
      </View>
      <View style={styles.doneWhen} accessible accessibilityLabel={`Done when: ${milestone.doneWhen}`}>
        <View style={styles.bar} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={styles.label}>Done when</Text>
          <Text style={styles.criterion}>{milestone.doneWhen}</Text>
        </View>
      </View>
      <View style={styles.meta}>
        <Icon n={summary.state === 'achieved' ? 'check' : 'flag'} s={16} c={paper.color.textSecondary} />
        <Text style={styles.metaText}>
          {summary.dueInDays !== undefined && milestone.deadline !== undefined ? `${dueWords(summary.dueInDays)}, ${dayLabel(milestone.deadline, tz)} · ` : ''}{summary.line}
        </Text>
      </View>

      {summary.state === 'to_confirm' && (
        <Card style={styles.block}>
          <Text style={[styles.eyebrow, { color: paper.color.accentYellow }]}>Needs you</Text>
          <Text style={styles.blockTitle}>{mine.length === 1 ? 'Its task is done.' : `All ${mine.length} tasks are done.`} Is this true?</Text>
          <Text style={styles.quote}>{milestone.doneWhen}</Text>
          <Button label="Yes, the goal is met" icon="check" onPress={confirmMet} />
          <Text style={styles.note}>Only you decide this. If it isn’t true yet, leave it open.</Text>
        </Card>
      )}

      {summary.state === 'plan_waiting' && pending && (
        <Card style={styles.block}>
          <Text style={[styles.eyebrow, { color: paper.color.accentYellow }]}>Plan ready · needs your approval</Text>
          <Text style={styles.blockTitle}>{pending.draft.tasks.length} {pending.draft.tasks.length === 1 ? 'task' : 'tasks'}</Text>
          <Text style={styles.body}>{pending.draft.summary}</Text>
          <Button label="Review plan" onPress={() => router.push({ pathname: '/plan/[id]', params: { id: pending.id } })} />
          <Text style={styles.note}>Nothing changes until you add the tasks.</Text>
        </Card>
      )}

      {summary.canAsk && waiting && (
        <Card style={styles.block}>
          <View style={styles.waiting} accessibilityLiveRegion="polite">
            <ActivityIndicator color={paper.color.accentCobalt} />
            <Text style={styles.blockTitle}>Waiting for {connection?.name ?? 'the assistant'}</Text>
          </View>
          <Text style={styles.body}>{run.repairing ? 'The first reply wasn’t usable, so it was asked once more. ' : ''}This can take a minute or two when the assistant works before it answers. You can leave this screen; the plan will be waiting on Home.</Text>
          <Button kind="secondary" label="Cancel request" onPress={() => cancelPlan(milestone.id)} />
        </Card>
      )}

      {/* A goal with tasks shows them before the offer to ask; an empty one leads with the offer. */}
      {mine.length > 0 ? <>{taskList}{askFor}</> : <>{askFor}{taskList}</>}

      {milestone.status === 'open' && !waiting && (
        <View style={styles.manage}>
          <Button kind="secondary" label="Edit goal" onPress={() => router.push({ pathname: '/goal-new', params: { id: milestone.id } })} />
          <Button kind="secondary" label="Drop goal" onPress={dropGoal} />
        </View>
      )}
      {milestone.status === 'dropped' && (
        <View style={styles.manage}>
          <Button label="Reopen goal" onPress={() => { haptic.tap(); reopen(milestone.id); }} />
        </View>
      )}
    </Screen>
  );
}

function doneWords(t: Task): string {
  if (t.verification?.method === 'criterion') return 'Done · you confirmed it';
  if (t.verification?.method === 'session') return 'Done · finished in a focus session';
  return 'Done';
}

function TaskRow({ task, last }: { task: Task; last: boolean }) {
  const done = task.status === 'done';
  const sub = done ? doneWords(task) : formatDuration(task.estimateMin);
  return (
    <Press to={0.985} accessibilityRole="button" accessibilityLabel={`${task.title}. ${sub}. Open task.`}
      onPress={() => { haptic.tap(); router.push({ pathname: '/task/[id]', params: { id: task.id } }); }} style={[styles.task, !last && styles.rowLine]}>
      <View style={[styles.box, done && styles.boxDone]}>{done && <Icon n="check" s={12} c={paper.color.bg} />}</View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[styles.taskTitle, done && { color: paper.color.textSecondary }]} numberOfLines={2}>{task.title}</Text>
        <Text style={styles.small}>{sub}</Text>
      </View>
      <Icon n="right" s={16} c={paper.color.textTertiary} />
    </Press>
  );
}

const styles = StyleSheet.create({
  head: { gap: 6, marginTop: 6 },
  eyebrow: { ...paper.type.eyebrow, color: paper.color.accentCobalt, textTransform: 'uppercase' },
  title: { ...paper.type.headline, color: paper.color.textPrimary },
  doneWhen: { flexDirection: 'row', gap: 12, marginTop: 4 },
  bar: { width: 3, borderRadius: 2, backgroundColor: paper.color.accentCobalt },
  label: { color: paper.color.textSecondary, fontSize: 13, lineHeight: 16, fontWeight: '700' },
  criterion: { color: paper.color.textPrimary, fontSize: 17, lineHeight: 24 },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  metaText: { flex: 1, color: paper.color.textSecondary, fontSize: 15, lineHeight: 22 },
  block: { gap: 12, marginTop: 12 },
  blockTitle: { color: paper.color.textPrimary, fontSize: 20, lineHeight: 26, fontWeight: '700', letterSpacing: -0.4 },
  body: { color: paper.color.textSecondary, fontSize: 15, lineHeight: 22 },
  quote: { color: paper.color.textPrimary, fontSize: 17, lineHeight: 24 },
  note: { color: paper.color.textSecondary, fontSize: 13, lineHeight: 18, textAlign: 'center' },
  waiting: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  ask: { gap: 10, marginTop: 16 },
  between: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 12 },
  section: { flex: 1, color: paper.color.textPrimary, fontSize: 20, lineHeight: 26, fontWeight: '700', letterSpacing: -0.4 },
  small: { color: paper.color.textTertiary, fontSize: 13, lineHeight: 18 },
  rows: { paddingVertical: 4, borderRadius: paper.radius.lg },
  row: { flexDirection: 'row', gap: 12, paddingVertical: 12 },
  rowLine: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: paper.color.surfaceChip },
  rowLabel: { width: 84, color: paper.color.textSecondary, fontSize: 13, lineHeight: 20, fontWeight: '700' },
  rowValue: { flex: 1, color: paper.color.textPrimary, fontSize: 15, lineHeight: 20 },
  never: { flexDirection: 'row', gap: 10, paddingHorizontal: 4 },
  neverText: { flex: 1, color: paper.color.textSecondary, fontSize: 13, lineHeight: 18 },
  failure: { color: paper.color.accentYellow, fontSize: 15, lineHeight: 21 },
  tasks: { marginTop: 16 },
  add: { marginTop: 12 },
  manage: { gap: 10, marginTop: 20 },
  task: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingVertical: 8 },
  taskTitle: { color: paper.color.textPrimary, fontSize: 15, lineHeight: 20, fontWeight: '700' },
  box: { width: 20, height: 20, borderRadius: 6, borderWidth: 1.5, borderColor: paper.color.surfaceSelected, alignItems: 'center', justifyContent: 'center' },
  boxDone: { backgroundColor: paper.color.textPrimary, borderColor: paper.color.textPrimary },
});
