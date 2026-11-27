/**
 * One run: build the brief, call the provider, validate, and on a validation failure call once more with the errors.
 * Two provider calls is the hard ceiling. There is no loop and no tool use. The model returns data; code decides.
 * Events carry ids, counts and field names, never the goal, the reply or the errors.
 */
import type { AgentEvent, Id, Instant, ModelUsage, PlanProposal, RunFailure } from '@parabolic/shared';
import { DRAFT_SCHEMA, parseDraft } from './draft';
import type { GoalBrief } from './outbound';
import { authorize } from './policy';
import type { CancelSignal, ModelProvider, ModelRequest, ModelResult } from './ports';
import { briefFields, buildPrompt, buildRepair, withoutEngine, type Prompt } from './prompt';
import { costUsd, type Route, type RouterConfig } from './router';
import { isOverMonthlyLimit } from './spend';

export interface RunDeps {
  runId: Id;
  milestoneId: Id;
  brief: GoalBrief;
  provider: ModelProvider;
  route: Route;
  pricePerMTok: RouterConfig['pricePerMTok'];
  /** Consent for this provider is recorded. */
  consented: boolean;
  /**
   * Optional monthly spend limit (PAR-140), checked once at run start before any provider call (a started run is
   * atomic up to `MAX_CALLS`). Blocks unless `allowOverLimit` is true.
   */
  monthlyLimitUsd?: number | null;
  spentUsd?: number;
  allowOverLimit?: boolean;
  /**
   * `mayReceiveDerived` said yes for this provider. Anything else, a missing value included, and the run removes
   * engine results from the brief before the first call: a second check behind the one in `outbound`.
   */
  derivedAllowed?: boolean;
  now: () => Instant;
  nextId: () => Id;
  emit: (e: AgentEvent) => void;
  signal: CancelSignal;
}

/** An event without the three fields every event shares. */
type EventBody = AgentEvent extends infer E ? (E extends AgentEvent ? Omit<E, 'id' | 'at' | 'runId'> : never) : never;

export type RunOutcome =
  | { status: 'proposed'; proposal: PlanProposal }
  | { status: 'failed'; kind: RunFailure }
  | { status: 'blocked'; reason: 'needs_consent' | 'over_limit' };

/** Most provider calls one run may make: the first, and one repair. */
export const MAX_CALLS = 2;

export async function runPlan(d: RunDeps): Promise<RunOutcome> {
  if (authorize('model.send_brief', d.consented) !== 'allow') return { status: 'blocked', reason: 'needs_consent' };
  if (d.allowOverLimit !== true && isOverMonthlyLimit(d.spentUsd ?? 0, d.monthlyLimitUsd ?? null)) {
    return { status: 'blocked', reason: 'over_limit' };
  }

  const brief = d.derivedAllowed === true ? d.brief : withoutEngine(d.brief);
  const emit = (e: EventBody) => d.emit({ id: d.nextId(), at: d.now(), runId: d.runId, ...e });
  const fail = (kind: RunFailure): RunOutcome => { emit({ type: 'run.failed', kind }); return { status: 'failed', kind }; };

  emit({ type: 'run.started', milestoneId: d.milestoneId, provider: d.provider.id, model: d.route.model, fields: briefFields(brief) });

  const call = async (p: Prompt): Promise<ModelResult> => {
    const req: ModelRequest = { job: 'plan.decompose', system: p.system, user: p.user, schema: DRAFT_SCHEMA, maxOutputTokens: d.route.maxOutputTokens, effort: d.route.effort };
    try { return await d.provider.complete(req, d.route.model, d.signal); } catch { return { status: 'failed', kind: 'server' }; }
  };

  let prompt = buildPrompt(brief);
  for (let attempt = 1; attempt <= MAX_CALLS; attempt++) {
    if (d.signal.aborted) return fail('cancelled');
    const result = await call(prompt);
    if (result.status === 'refused') return fail('refused');
    if (result.status === 'failed') return fail(result.kind);
    const parsed = parseDraft(result.text);
    const usage: ModelUsage = { inputTokens: result.usage.inputTokens, outputTokens: result.usage.outputTokens };
    emit({ type: 'run.reply', valid: parsed.ok, usage, costUsd: costUsd(usage, result.model, d.pricePerMTok), errorCount: parsed.ok ? 0 : parsed.errors.length });
    if (parsed.ok) {
      const proposal: PlanProposal = {
        id: `plan-${d.runId}`, milestoneId: d.milestoneId, createdAt: d.now(),
        source: { provider: d.provider.id, model: result.model }, draft: parsed.draft, taskIds: [],
      };
      emit({ type: 'plan.proposed', proposalId: proposal.id, taskCount: proposal.draft.tasks.length });
      return { status: 'proposed', proposal };
    }
    if (attempt === MAX_CALLS) return fail('invalid');
    prompt = buildRepair(brief, parsed.errors);
  }
  return fail('invalid');
}
