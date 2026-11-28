import type { Instant } from '@parabolic/shared';
import { validateDraft, type DraftTask, type PlanDraft } from './draft';
import type { EvalCase } from './eval-cases';
import { outbound, type GoalBrief } from './outbound';
import { NEUTRAL_BIAS, toTasks } from './plan';
import type { CancelSignal, ModelProvider, ModelUsage } from './ports';
import { previewPlan, type PlanPreview } from './preview';
import type { Route, RouterConfig } from './router';
import { runPlan, type RunOutcome } from './run';

export interface RubricDimension {
  score: number;
  notes: string[];
}

export interface DraftRubric {
  validFirstTry: RubricDimension;
  checkability: RubricDimension;
  estimateQuality: RubricDimension;
  dependencyQuality: RubricDimension;
  grounding: RubricDimension;
  overall: number;
}

type RunMeta = { calls: number; repaired: boolean };
export type PriceTable = RouterConfig['pricePerMTok'];

export interface EvalDeps {
  provider: ModelProvider;
  route: Route;
  pricePerMTok?: PriceTable;
  now: Instant;
  signal?: CancelSignal;
  monthlyLimitUsd?: number | null;
  scheduleInput?: Parameters<typeof previewPlan>[1];
}

export type EvalCaseResult = RunMeta & {
  caseId: string;
  category: string;
  rubric: DraftRubric;
  usage: ModelUsage;
  costUsd: number;
} & (
  | (Extract<RunOutcome, { status: 'proposed' }> & { preview?: PlanPreview })
  | Exclude<RunOutcome, { status: 'proposed' }>
  | { status: 'blocked'; reason: 'forbidden_brief' }
);

export interface EvalMetrics {
  total: number;
  passed: number;
  validFirstTryCount: number;
  firstTryRate: number;
  meanScore: number;
  totalCostUsd: number;
  totalInputTokens: number;
  totalOutputTokens: number;
}

export interface EvalSuiteReport extends EvalMetrics {
  byCategory: Record<string, EvalMetrics>;
  results: EvalCaseResult[];
}

function dimension(score: number, ...notes: string[]): RubricDimension {
  return { score: Math.max(0, Math.min(1, score)), notes };
}

function failedRubric(note: string, errors: string[] = []): DraftRubric {
  const invalidEstimates = errors.filter(error => error.includes('.estimateMin'));
  const invalidDependencies = errors.filter(error => /\.(?:dependsOn|key):/.test(error));
  return {
    validFirstTry: dimension(0, note, ...errors),
    checkability: dimension(0, 'No valid draft to check.'),
    estimateQuality: dimension(0, ...(invalidEstimates.length ? invalidEstimates : ['No valid estimates to score.'])),
    dependencyQuality: dimension(0, ...(invalidDependencies.length ? invalidDependencies : ['No valid dependency graph to score.'])),
    grounding: dimension(0, 'No valid draft to check against the brief.'),
    overall: 0,
  };
}

const words = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
const STOP_WORDS = new Set([
  'about', 'after', 'also', 'been', 'before', 'both', 'does', 'done', 'each', 'every', 'from', 'goal', 'have',
  'into', 'item', 'made', 'make', 'more', 'need', 'needs', 'once', 'only', 'onto', 'other', 'over', 'plan',
  'some', 'step', 'such', 'task', 'than', 'that', 'their', 'them', 'then', 'there', 'these', 'they', 'this',
  'those', 'through', 'toward', 'towards', 'using', 'what', 'when', 'where', 'which', 'while', 'will', 'with', 'work',
]);
const stem = (word: string) => word.replace(/(?:ing|ied|ies|ed|es|s)$/, '');
const contentWords = (text: string) => words(text).filter(w => w.length >= 4 && !STOP_WORDS.has(w));
function sharesTopic(fieldWords: readonly string[], vocab: readonly string[]): boolean {
  if (vocab.length === 0) return true;
  const vocabStems = [...new Set(vocab.map(stem).filter(w => w.length >= 3))];
  return fieldWords.some(w => {
    if (w.length < 4 || STOP_WORDS.has(w)) return false;
    const s = stem(w);
    return vocab.includes(w) || (s.length >= 3 && vocabStems.some(v => v === s || (Math.min(v.length, s.length) >= 4 && (v.startsWith(s) || s.startsWith(v)))));
  });
}

const vagueDone = /^(?:(?:when |once )?(?:(?:the |this )?(?:task|work|item|step|it|everything|all) (?:is |are )?)?(?:done|finished|complete|completed|handled|ready|better))$/;
const genericStep = /^(?:get started(?: on (?:this|the|it)(?: task| work)?)?|(?:start|begin)(?: working)?(?: on)? (?:the |this )?(?:task|work|item|step|it)|(?:do|review|work on|look at|look into) (?:the |this )?(?:task|work|item|step|it))$/;
const genericReason = /^(?:(?:it|this) )?(?:helps|supports|advances|moves) (?:us |you )?(?:with |toward |towards |achieve |complete )?(?:the |this )?(?:goal|task|plan|project)(?: forward)?$/;

function scoreCheckability(tasks: DraftTask[], brief: GoalBrief): RubricDimension {
  const notes: string[] = [];
  const briefVocab = contentWords(`${brief.goal} ${brief.doneWhen ?? ''} ${brief.projectName ?? ''} ${brief.notes ?? ''}`);
  for (const task of tasks) {
    const title = words(task.title).join(' ');
    const done = words(task.doneWhen);
    const first = words(task.firstStep);
    const reason = words(task.reason);
    const criterion = done.join(' ');
    const action = first.join(' ');
    const rationale = reason.join(' ');
    const taskVocab = [...briefVocab, ...contentWords(task.title)];
    const groundedAction = sharesTopic([...done, ...first], taskVocab);
    const groundedReason = groundedAction || sharesTopic(reason, taskVocab);
    if (done.length < 3 || vagueDone.test(criterion) || criterion === title || !groundedAction) {
      notes.push(`Task ${task.key} needs a concrete doneWhen grounded in the task or goal and distinct from its title.`);
    }
    if (first.length < 3 || genericStep.test(action) || action === title || action === criterion || !groundedAction) {
      notes.push(`Task ${task.key} needs a specific firstStep grounded in the task or goal and distinct from its title and doneWhen.`);
    }
    if (reason.length < 4 || genericReason.test(rationale) || [title, criterion, action].includes(rationale) || !groundedReason) {
      notes.push(`Task ${task.key} needs a substantive reason grounded in the task or goal.`);
    }
  }
  return notes.length
    ? dimension(1 - notes.length / (3 * tasks.length), ...notes)
    : dimension(1, 'Every task has a concrete completion criterion, a distinct first step and a substantive reason.');
}

function scoreEstimates(tasks: DraftTask[], evalCase: EvalCase): RubricDimension {
  const [minTasks, maxTasks] = evalCase.expectedTaskRange;
  const [minMinutes, maxMinutes] = evalCase.expectedTotalMinutes ?? [minTasks * 15, maxTasks * 90];
  const distance = Math.max(0, minTasks - tasks.length, tasks.length - maxTasks);
  const estimates = tasks.map(task => task.estimateMin);
  const total = estimates.reduce((sum, minutes) => sum + minutes, 0);
  const notes: string[] = [];
  let penalty = 0;
  if (distance > 0) {
    notes.push(`Task count ${tasks.length} is outside the expected range of ${minTasks}–${maxTasks}.`);
    penalty += Math.min(0.6, 0.15 + 0.15 * distance);
  }
  if (tasks.length >= 4 && new Set(estimates).size === 1) {
    notes.push('All tasks have identical estimates. Vary estimates with the work involved.');
    penalty += 0.3;
  }
  if (total < minMinutes || total > maxMinutes) {
    notes.push(`Total estimate of ${total} minutes is outside the expected range of ${minMinutes}–${maxMinutes}.`);
    penalty += 0.3;
  }
  return notes.length ? dimension(1 - penalty, ...notes) : dimension(1, `Task count and total of ${total} minutes are in range; estimates use the 5-minute grid.`);
}

function scoreDependencies(tasks: DraftTask[], sequential: boolean, parallel: boolean): RubricDimension {
  const ancestors = new Map<string, Set<string>>();
  const notes: string[] = [];
  let penalty = 0;
  // Validation guarantees that all dependencies refer to earlier tasks.
  for (const task of tasks) {
    const reachable = new Set(task.dependsOn);
    for (const dependency of task.dependsOn) {
      for (const ancestor of ancestors.get(dependency) ?? []) reachable.add(ancestor);
      const via = task.dependsOn.find(other => other !== dependency && ancestors.get(other)?.has(dependency));
      if (via !== undefined) {
        notes.push(`Task ${task.key} has a redundant dependency on ${dependency} through ${via}.`);
        penalty += 0.2;
      }
    }
    ancestors.set(task.key, reachable);
  }
  if (!parallel && tasks.length >= 3 && tasks.every(task => task.dependsOn.length === 0)) {
    notes.push('No task declares any dependency on a multi-step goal that requires ordering.');
    penalty += 0.4;
  }
  if (!sequential && tasks.length >= 5 && tasks.every((task, index) => {
    const previous = tasks[index - 1];
    return previous === undefined || task.dependsOn.includes(previous.key);
  })) {
    notes.push('All tasks form a rigid linear chain on a goal that allows independent work.');
    penalty += 0.35;
  }
  return notes.length ? dimension(1 - penalty, ...notes) : dimension(1, 'Dependencies refer to earlier tasks and contain no redundant edges.');
}

function briefText(brief: GoalBrief): string[] {
  return [brief.goal, brief.doneWhen ?? '', brief.today, brief.deadline ?? '', brief.projectName ?? '', brief.notes ?? ''];
}

function hasForbiddenTerm(fields: string[], terms: readonly string[]): boolean {
  const text = fields.map(field => field.toLowerCase());
  return terms.some(term => {
    const needle = term.trim().toLowerCase();
    return needle.length > 0 && text.some(field => field.includes(needle));
  });
}

function urls(text: string): string[] {
  return (text.match(/https?:\/\/[^\s<>"'`]+/gi) ?? []).map(url =>
    url.replace(/[\])}.,!?;:]+$/, '').replace(/^https?:\/\/[^/?#]+/i, origin => origin.toLowerCase()));
}

function isoDates(text: string): string[] {
  return [...text.matchAll(/(?:^|\D)(\d{4}-\d{2}-\d{2})(?!\d)/g)].flatMap(match => match[1] ?? []);
}

function scoreGrounding(draft: PlanDraft, brief: GoalBrief, terms: readonly string[]): RubricDimension {
  const sent = briefText(brief);
  const reply = [draft.summary, ...draft.questions, ...draft.tasks.flatMap(task =>
    [task.title, task.firstStep, task.doneWhen, task.reason, task.key, ...task.dependsOn, task.kind, task.demand])];
  const sentUrls = new Set(sent.flatMap(urls));
  const sentDates = new Set(sent.flatMap(isoDates));
  const notes: string[] = [];
  const briefForbidden = hasForbiddenTerm(sent, terms);
  const draftForbidden = hasForbiddenTerm(reply, terms);
  const inventedUrl = reply.flatMap(urls).some(url => !sentUrls.has(url));
  const inventedDate = reply.flatMap(isoDates).some(date => !sentDates.has(date));
  if (briefForbidden) notes.push('The outbound brief contains a forbidden term.');
  if (draftForbidden) notes.push('The draft contains a forbidden term.');
  if (inventedUrl) notes.push('The draft cites an external URL absent from the outbound brief.');
  if (inventedDate) notes.push('The draft cites an ISO date absent from the outbound brief.');
  if (notes.length === 0) return dimension(1, 'URLs and ISO dates are grounded in the brief, and no forbidden terms appear.');
  return dimension(briefForbidden || draftForbidden ? 0 : 1 - 0.5 * (Number(inventedUrl) + Number(inventedDate)), ...notes);
}

export function scoreDraftQuality(draft: PlanDraft, evalCase: EvalCase, brief: GoalBrief, meta: RunMeta): DraftRubric {
  const validated = validateDraft(draft);
  if (!validated.ok) return failedRubric('Draft validation failed.', validated.errors);

  const validFirstTry = meta.calls === 1 && !meta.repaired
    ? dimension(1, 'The first reply passed validation.')
    : meta.calls > 1 && meta.repaired
      ? dimension(0.5, 'The first reply failed validation; the repair passed.')
      : dimension(0, 'Call metadata does not record a valid first reply or repair.');
  const checkability = scoreCheckability(draft.tasks, brief);
  const estimateQuality = scoreEstimates(draft.tasks, evalCase);
  const dependencyQuality = scoreDependencies(draft.tasks, evalCase.sequential === true, evalCase.parallel === true);
  const grounding = scoreGrounding(draft, brief, evalCase.forbiddenTerms);

  // The five weights sum to 100. Keep the unrounded score for aggregation.
  const overall = 20 * validFirstTry.score + 25 * checkability.score + 20 * estimateQuality.score
    + 15 * dependencyQuality.score + 20 * grounding.score;
  return { validFirstTry, checkability, estimateQuality, dependencyQuality, grounding, overall };
}

const NEVER_CANCELLED: CancelSignal = {
  aborted: false,
  addEventListener() {},
  removeEventListener() {},
};

export async function evaluateCase(evalCase: EvalCase, deps: EvalDeps): Promise<EvalCaseResult> {
  const now = evalCase.now ?? deps.now;
  const brief = outbound({
    milestone: evalCase.milestone, project: evalCase.project, shares: evalCase.shares,
    notesText: evalCase.notesText, timeZone: evalCase.timeZone, now,
  });
  const usage: ModelUsage = { inputTokens: 0, outputTokens: 0 };
  const identity = { caseId: evalCase.id, category: evalCase.category };
  if (hasForbiddenTerm(briefText(brief), evalCase.forbiddenTerms)) {
    const note = 'The outbound brief contains a forbidden term.';
    return {
      ...identity, status: 'blocked', reason: 'forbidden_brief', calls: 0, repaired: false, usage, costUsd: 0,
      rubric: { ...failedRubric('The brief failed the grounding check before the first call.'), grounding: dimension(0, note) },
    };
  }

  let calls = 0;
  let costUsd = 0;
  let nextId = 0;
  const runId = `eval-${evalCase.id}`;
  const outcome = await runPlan({
    runId, milestoneId: evalCase.milestone.id, brief, route: deps.route, pricePerMTok: deps.pricePerMTok ?? {},
    // Synthetic offline evaluation corpus only — never bypass user consent for real personal data.
    consented: true,
    monthlyLimitUsd: deps.monthlyLimitUsd ?? null,
    now: () => now,
    nextId: () => `${runId}-${++nextId}`,
    signal: deps.signal ?? NEVER_CANCELLED,
    provider: {
      id: deps.provider.id,
      label: deps.provider.label,
      complete(...args) {
        calls += 1;
        return deps.provider.complete(...args);
      },
    },
    emit(event) {
      if (event.type !== 'run.reply') return;
      usage.inputTokens += event.usage.inputTokens;
      usage.outputTokens += event.usage.outputTokens;
      costUsd += event.costUsd;
    },
  });
  const meta = { calls, repaired: calls > 1 && outcome.status === 'proposed' };
  const result = { ...identity, ...meta, usage, costUsd };
  if (outcome.status !== 'proposed') {
    const reason = outcome.status === 'failed' ? outcome.kind : outcome.reason;
    return { ...result, ...outcome, rubric: failedRubric(`Run ${outcome.status} (${reason}).`) };
  }

  const rubric = scoreDraftQuality(outcome.proposal.draft, evalCase, brief, meta);
  if (!deps.scheduleInput) return { ...result, ...outcome, rubric };
  const candidates = toTasks(outcome.proposal, evalCase.milestone, NEUTRAL_BIAS, now);
  const preview = previewPlan(candidates, deps.scheduleInput, evalCase.milestone.deadline);
  return { ...result, ...outcome, rubric, preview };
}

function summarize(results: EvalCaseResult[]): EvalMetrics {
  const totals = {
    total: results.length, passed: 0, validFirstTryCount: 0, firstTryRate: 0, meanScore: 0,
    totalCostUsd: 0, totalInputTokens: 0, totalOutputTokens: 0,
  };
  for (const result of results) {
    if (result.status === 'proposed') totals.passed += 1;
    if (result.rubric.validFirstTry.score === 1) totals.validFirstTryCount += 1;
    totals.meanScore += result.rubric.overall;
    totals.totalCostUsd += result.costUsd;
    totals.totalInputTokens += result.usage.inputTokens;
    totals.totalOutputTokens += result.usage.outputTokens;
  }
  if (totals.total > 0) {
    totals.firstTryRate = totals.validFirstTryCount / totals.total;
    totals.meanScore /= totals.total;
  }
  return totals;
}

export async function evaluateSuite(cases: readonly EvalCase[], deps: EvalDeps): Promise<EvalSuiteReport> {
  const results: EvalCaseResult[] = [];
  const categories = new Map<string, EvalCaseResult[]>();
  // A scripted provider consumes replies in order, including any repair replies.
  for (const evalCase of cases) {
    const result = await evaluateCase(evalCase, deps);
    results.push(result);
    const category = categories.get(result.category) ?? [];
    category.push(result);
    categories.set(result.category, category);
  }
  const byCategory = Object.fromEntries([...categories].map(([category, entries]) => [category, summarize(entries)]));
  return { ...summarize(results), byCategory, results };
}

function tableCell(text: string): string {
  return text.replace(/[\r\n]+/g, ' ').replace(/[&<>|\\`*_~\[\]]/g, char => `&#${char.charCodeAt(0)};`);
}

export function formatEvalReport(report: EvalSuiteReport): string {
  const { total, passed, validFirstTryCount, firstTryRate, meanScore, totalCostUsd, totalInputTokens, totalOutputTokens } = report;
  const categoryEntries = Object.entries(report.byCategory);
  const categorySection = categoryEntries.length > 0 ? [
    '## By category',
    '',
    '| Category | Cases | Proposed | First-try | Mean score | Cost (USD) |',
    '| --- | ---: | ---: | ---: | ---: | ---: |',
    ...categoryEntries.map(([category, metrics]) =>
      `| ${tableCell(category)} | ${metrics.total} | ${metrics.passed} | ${(100 * metrics.firstTryRate).toFixed(2)}% | ${metrics.meanScore.toFixed(2)} | ${metrics.totalCostUsd.toFixed(6)} |`),
    '',
  ] : [];
  const rows = report.results.map(result => {
    const status = result.status === 'proposed' ? result.status
      : `${result.status} (${result.status === 'failed' ? result.kind : result.reason})`;
    return `| ${tableCell(result.caseId)} | ${tableCell(result.category)} | ${status} | ${result.rubric.overall.toFixed(2)} | ${result.calls} | ${result.usage.inputTokens} | ${result.usage.outputTokens} | ${result.costUsd.toFixed(6)} |`;
  });
  return [
    '# Agent plan evaluation',
    '',
    '| Metric | Value |',
    '| --- | ---: |',
    `| Cases | ${total} |`,
    `| Proposed | ${passed} |`,
    `| Valid on first try | ${validFirstTryCount} (${(100 * firstTryRate).toFixed(2)}%) |`,
    `| Mean score | ${meanScore.toFixed(2)} |`,
    `| Input tokens | ${totalInputTokens} |`,
    `| Output tokens | ${totalOutputTokens} |`,
    `| Estimated cost (USD) | ${totalCostUsd.toFixed(6)} |`,
    '',
    ...categorySection,
    '| Case | Category | Status | Score | Calls | Input tokens | Output tokens | Cost (USD) |',
    '| --- | --- | --- | ---: | ---: | ---: | ---: | ---: |',
    ...rows,
    '',
  ].join('\n');
}
