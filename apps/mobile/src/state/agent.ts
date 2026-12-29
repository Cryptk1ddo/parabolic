/**
 * The agent layer's part of the store (PAR-137): goals, plan proposals, verified completion. A slice of functions
 * over the store's `set`/`get`, spread into the store so `store.ts` stays small.
 *
 * This file reads goals, tasks, projects and settings only. It never reads the person's body or calendar signals,
 * so nothing here could put them in a brief (hard rule 7); `agent-preview.ts` is the one place that touches the plan engine.
 * Nothing changes the plan without approval: `decidePlanProposal` is the only place agent-proposed tasks are added.
 */
import {
  decidePlan, editDraft, mayReceiveDerived, monthlySpend, outbound, runPlan,
  type CancelSignal, type DerivedGate, type DraftEdit, type EngineSummary, type GoalBrief, type ModelProvider, type Route, type RouterConfig, type RunOutcome, type ServerOwnership,
} from '@parabolic/agent';
import type { AgentEvent, Id, Instant, Milestone, Project, Task } from '@parabolic/shared';
import { goalProblem, type GoalEdit } from './goals';
import type { AppStore } from './store';

type Patch = Partial<AppStore>;
type SetFn = (partial: Patch | ((s: AppStore) => Patch)) => void;
type GetFn = () => AppStore;

export interface PlanRequestDeps {
  provider: ModelProvider;
  route: Route;
  pricePerMTok: RouterConfig['pricePerMTok'];
  /** Whether the person has recorded consent for this provider. Storing it is a later ticket (PAR-139). */
  consented: boolean;
  shares: { projectName: boolean; notes: boolean };
  notesText?: string;
  signal: CancelSignal;
  /** Optional override for the monthly spend cap (PAR-140); defaults to the store's `assistantMonthlyLimitUsd`. */
  monthlyLimitUsd?: number | null;
  /** Explicit approval from the person to send this one request even when the monthly limit is reached. */
  allowOverLimit?: boolean;
  /**
   * Engine results the caller would like to include (decision D2, ADR 0011). They are sent only to a server the
   * person owns and has approved for it: `ownership` and `derivedConsented` decide, and both default to no.
   */
  engine?: EngineSummary;
  ownership?: ServerOwnership;
  derivedConsented?: boolean;
}

export interface AgentActions {
  /** Returns the new goal's id, or '' when the title is empty. */
  addMilestone(input: { title: string; doneWhen: string; projectId: Id; deadline?: Instant; importance: number }): Id;
  requestPlan(milestoneId: Id, deps: PlanRequestDeps): Promise<RunOutcome>;
  /**
   * The person's own change to a plan that still waits for them: remove a task, rename it, change its estimate.
   * It changes the proposal only, never the plan. False when the plan is already decided or the change is not allowed.
   */
  editPlanProposal(proposalId: Id, edit: DraftEdit): boolean;
  /** The only place agent-proposed tasks are added. Undo restores the plan exactly. */
  decidePlanProposal(proposalId: Id, decision: 'approved' | 'declined'): void;
  /** Completes a task that has a "done when" the person has just confirmed. Does nothing for a task without one. */
  completeWithCriterion(id: Id): void;
  /** Every plan request under way is ignored when it answers. */
  closePlanRequests(): void;
  /** Only from the person's confirmation. */
  achieveMilestone(id: Id): void;
  /**
   * Changes an open goal, never its tasks. Returns what is wrong, or null once saved, with Undo. The name and
   * "done when" are refused while a request runs or a plan waits, because the plan answers the old ones.
   */
  editMilestone(id: Id, edit: GoalEdit): string | null;
  /** Declines any waiting plan and keeps every task. With Undo. The caller cancels a running request. */
  dropMilestone(id: Id): void;
  /** Only from `dropped`. A declined plan stays declined. */
  reopenMilestone(id: Id): void;
}

/**
 * Open goals that have tasks, all of them done, and no plan waiting: the app may ask whether the goal is met. It
 * never decides.
 */
export function milestonesToConfirm(s: Pick<AppStore, 'milestones' | 'tasks' | 'planProposals'>): Milestone[] {
  return s.milestones.filter(m => {
    if (m.status !== 'open' || s.planProposals.some(p => p.milestoneId === m.id && p.decision === undefined)) return false;
    const mine = s.tasks.filter(t => t.milestoneId === m.id);
    return mine.length > 0 && mine.every(t => t.status === 'done');
  });
}

/**
 * The brief for a goal: exactly what a plan request sends. The goal screen shows this same value before sending,
 * so what is shown and what leaves cannot differ.
 */
export function planBrief(
  s: { projects: Project[]; now: Instant; settings: { timeZone: string } }, milestone: Milestone, shares: { projectName: boolean; notes: boolean }, notesText?: string,
  derived?: { summary: EngineSummary; gate: DerivedGate },
): GoalBrief {
  return outbound({ milestone, project: s.projects.find(p => p.id === milestone.projectId), now: s.now, timeZone: s.settings.timeZone, shares, notesText, derived });
}

let seq = 0;
/**
 * Unique within a launch by the counter. The random part keeps ids apart across launches even when the clock is
 * pinned (the developer demo clock), because a repeated run id would make a new proposal look like one already saved.
 */
const newId = (prefix: string, at: Instant) => `${prefix}-${at}-${++seq}${Math.random().toString(36).slice(2, 8)}`;

export function agentSlice(set: SetFn, get: GetFn): AgentActions {
  const log = (e: AgentEvent) => set(s => ({ agentEvents: [...s.agentEvents, e] }));
  const event = (runId: Id, body: DistributiveOmit<AgentEvent, 'id' | 'at' | 'runId'>) => {
    const at = get().now;
    log({ id: newId('evt', at), at, runId, ...body } as AgentEvent);
  };

  /** The requests running in this launch. `closed` marks one whose goal was dropped or met, so its reply is not used. */
  const inFlight = new Set<{ milestoneId: Id; closed: boolean }>();
  const closeRequests = (id: Id) => { for (const r of inFlight) if (r.milestoneId === id) r.closed = true; };
  /** Why the name and "done when" cannot change now, or null. */
  const wordsLocked = (id: Id): string | null => {
    if ([...inFlight].some(r => r.milestoneId === id)) return 'Cancel the plan request first.';
    if (get().planProposals.some(p => p.milestoneId === id && p.decision === undefined)) return 'Decide on the waiting plan first.';
    return null;
  };
  const replaceMilestone = (m: Milestone) => set(s => ({ milestones: s.milestones.map(x => (x.id === m.id ? m : x)) }));
  const planDecided = (proposalId: Id, decision: 'declined' | 'undone') =>
    event(proposalId.replace(/^plan-/, ''), { type: 'plan.decided', proposalId, decision });

  return {
    addMilestone(input) {
      const title = input.title.trim();
      if (!title) return '';
      const now = get().now;
      const id = newId('goal', now);
      const m: Milestone = {
        id, projectId: input.projectId, title, doneWhen: input.doneWhen.trim(),
        ...(input.deadline !== undefined ? { deadline: input.deadline } : {}),
        importance: Math.max(0, Math.min(100, input.importance)), status: 'open', createdAt: now,
      };
      set(s => ({ milestones: [...s.milestones, m] }));
      return id;
    },

    async requestPlan(milestoneId, deps) {
      const s = get();
      const milestone = s.milestones.find(m => m.id === milestoneId);
      if (!milestone || milestone.status !== 'open') return { status: 'failed', kind: 'bad_request' };
      const gate: DerivedGate = { ownership: deps.ownership, consented: deps.consented, derivedConsented: deps.derivedConsented === true };
      const brief = planBrief(s, milestone, deps.shares, deps.notesText, deps.engine ? { summary: deps.engine, gate } : undefined);
      const spentUsd = monthlySpend(s.agentEvents, s.now, s.settings.timeZone).usd;
      const monthlyLimitUsd = deps.monthlyLimitUsd !== undefined ? deps.monthlyLimitUsd : s.assistantMonthlyLimitUsd;
      const request = { milestoneId, closed: false };
      inFlight.add(request);
      const outcome = await runPlan({
        runId: newId('run', s.now), milestoneId, brief, provider: deps.provider, route: deps.route, pricePerMTok: deps.pricePerMTok,
        consented: deps.consented, monthlyLimitUsd, spentUsd, allowOverLimit: deps.allowOverLimit,
        derivedAllowed: mayReceiveDerived(gate), now: () => get().now, nextId: () => newId('evt', get().now), signal: deps.signal,
        // A plan for a closed goal is logged as a cancelled run, so the log never names a proposal that was not kept.
        emit: e => log(request.closed && e.type === 'plan.proposed' ? { id: e.id, at: e.at, runId: e.runId, type: 'run.failed', kind: 'cancelled' } : e),
      }).finally(() => { inFlight.delete(request); });
      if (request.closed) return { status: 'failed', kind: 'cancelled' };
      if (outcome.status === 'proposed') {
        const p = outcome.proposal;
        set(st => (st.planProposals.some(x => x.id === p.id) ? {} : { planProposals: [...st.planProposals, p] }));
      }
      return outcome;
    },

    editPlanProposal(proposalId, edit) {
      const proposal = get().planProposals.find(p => p.id === proposalId);
      if (!proposal || proposal.decision !== undefined) return false;
      const res = editDraft(proposal.draft, edit);
      if (!res.ok) return false;
      set(s => ({ planProposals: s.planProposals.map(p => (p.id === proposalId && p.decision === undefined ? { ...p, draft: res.draft } : p)) }));
      return true;
    },

    decidePlanProposal(proposalId, decision) {
      const s = get();
      const proposal = s.planProposals.find(p => p.id === proposalId);
      if (!proposal || proposal.decision !== undefined) return;
      const milestone = s.milestones.find(m => m.id === proposal.milestoneId);
      if (!milestone) return;
      const prevTasks = s.tasks;
      const runId = proposal.id.replace(/^plan-/, '');
      const res = decidePlan(proposal, decision, prevTasks, { milestone, bias: s.bias, at: s.now });
      set({ tasks: res.tasks, planProposals: s.planProposals.map(p => (p.id === proposalId ? res.proposal : p)), skipped: [] });
      event(runId, { type: 'plan.decided', proposalId, decision });
      const n = res.proposal.taskIds.length;
      get().showToast(decision === 'declined' ? 'Plan declined' : `Added ${n} ${n === 1 ? 'task' : 'tasks'}`, () => {
        set(st => ({ tasks: prevTasks, planProposals: st.planProposals.map(p => (p.id === proposalId ? proposal : p)), skipped: [] }));
        event(runId, { type: 'plan.decided', proposalId, decision: 'undone' });
      });
    },

    closePlanRequests() {
      for (const r of inFlight) r.closed = true;
    },

    completeWithCriterion(id) {
      const task = get().tasks.find(t => t.id === id);
      if (!task || task.status === 'done' || !task.doneWhen) return;
      get().complete(id);
      const at = get().now;
      const criterion = task.doneWhen;
      set(s => ({ tasks: s.tasks.map(t => (t.id === id ? { ...t, verification: { method: 'criterion' as const, at, criterion } } : t)) }));
      event(newId('verify', at), { type: 'task.verified', taskId: id, method: 'criterion' });
    },

    achieveMilestone(id) {
      const m = get().milestones.find(x => x.id === id);
      if (!m || m.status !== 'open') return;
      closeRequests(id);
      const at = get().now;
      set(s => ({ milestones: s.milestones.map(x => (x.id === id ? { ...x, status: 'achieved' as const, achievedAt: at } : x)) }));
      event(newId('achieve', at), { type: 'milestone.achieved', milestoneId: id });
    },

    editMilestone(id, edit) {
      const m = get().milestones.find(x => x.id === id);
      if (!m || m.status !== 'open') return 'Only an open goal can be changed.';
      const title = edit.title.trim();
      const doneWhen = edit.doneWhen.trim();
      const problem = goalProblem({ title, doneWhen, projectId: m.projectId });
      if (problem) return problem;
      const words = title !== m.title || doneWhen !== m.doneWhen;
      const locked = words ? wordsLocked(id) : null;
      if (locked) return locked;
      const importance = Math.max(0, Math.min(100, edit.importance));
      if (!words && importance === m.importance && (edit.deadline ?? undefined) === m.deadline) return null;
      const { deadline: _deadline, ...rest } = m;
      replaceMilestone({ ...rest, title, doneWhen, importance, ...(edit.deadline !== null ? { deadline: edit.deadline } : {}) });
      get().showToast('Changes saved', () => {
        // A request may have started on the new words since the save.
        const why = words ? wordsLocked(id) : null;
        if (why) get().showToast(`Not undone. ${why}`);
        else replaceMilestone(m);
      });
      return null;
    },

    dropMilestone(id) {
      const s = get();
      const m = s.milestones.find(x => x.id === id);
      if (!m || m.status !== 'open') return;
      closeRequests(id);
      const waiting = s.planProposals.filter(p => p.milestoneId === id && p.decision === undefined);
      replaceMilestone({ ...m, status: 'dropped' });
      set(st => ({ planProposals: st.planProposals.map(p => (waiting.includes(p) ? { ...p, decision: 'declined' as const, decidedAt: st.now } : p)) }));
      for (const p of waiting) planDecided(p.id, 'declined');
      const hasTasks = s.tasks.some(t => t.milestoneId === id);
      get().showToast(`Dropped · ${m.title}${hasTasks ? '. Its tasks stay on your list.' : ''}`, () => {
        replaceMilestone(m);
        set(st => ({ planProposals: st.planProposals.map(p => waiting.find(w => w.id === p.id) ?? p) }));
        for (const p of waiting) planDecided(p.id, 'undone');
      });
    },

    reopenMilestone(id) {
      const m = get().milestones.find(x => x.id === id);
      if (m?.status === 'dropped') replaceMilestone({ ...m, status: 'open' });
    },
  };
}

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

/** After `finishSession`: a session that ended `done` and left its task done is the task's verification. */
export function recordSessionVerification(set: SetFn, get: GetFn, session: { id: Id; taskId: Id; outcome: string; endedAt: Instant }): void {
  if (session.outcome !== 'done') return;
  const task: Task | undefined = get().tasks.find(t => t.id === session.taskId);
  if (!task || task.status !== 'done') return;
  const at = session.endedAt;
  set(s => ({ tasks: s.tasks.map(t => (t.id === task.id ? { ...t, verification: { method: 'session' as const, at, sessionId: session.id } } : t)) }));
  const now = get().now;
  set(s => ({ agentEvents: [...s.agentEvents, { id: newId('evt', now), at: now, runId: newId('verify', now), type: 'task.verified', taskId: task.id, method: 'session' }] }));
}
