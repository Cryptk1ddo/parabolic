/**
 * The shape a model must return, and the check that decides whether to believe it.
 * The validator is hand-written; DRAFT_SCHEMA is the same contract for providers that accept a schema.
 * Error strings name a field path and the rule, never text taken from the reply.
 */
import type { Demand, DraftTask, PlanDraft, WorkKind } from '@parabolic/shared';

export type { DraftTask, PlanDraft };

export const MIN_TASKS = 1;
export const MAX_TASKS = 12;
export const MAX_QUESTIONS = 3;
export const MIN_ESTIMATE_MIN = 10;
export const MAX_ESTIMATE_MIN = 120;
export const ESTIMATE_STEP_MIN = 5;
export const KEY_PATTERN = '^[a-z0-9]{1,8}$';
export const KEY_MAX = 8;
export const SUMMARY_MAX = 200;
export const TITLE_MAX = 80;
export const FIRST_STEP_MAX = 120;
export const DONE_WHEN_MAX = 160;
export const REASON_MAX = 160;
export const QUESTION_MAX = 160;
/** Most errors returned for one reply, so a repair prompt stays small. */
export const MAX_ERRORS = 20;

export const KINDS: readonly WorkKind[] = ['deep', 'creative', 'admin', 'comms', 'physical', 'learning'];
export const DEMANDS: readonly Demand[] = ['low', 'medium', 'high'];

const NOT_BLANK = '\\S';
const str = (maxLength: number) => ({ type: 'string', minLength: 1, maxLength, pattern: NOT_BLANK });

export const DRAFT_SCHEMA: Record<string, unknown> = {
  type: 'object',
  additionalProperties: false,
  required: ['summary', 'tasks', 'questions'],
  properties: {
    summary: str(SUMMARY_MAX),
    tasks: {
      type: 'array',
      minItems: MIN_TASKS,
      maxItems: MAX_TASKS,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['key', 'title', 'kind', 'demand', 'estimateMin', 'dependsOn', 'firstStep', 'doneWhen', 'reason'],
        properties: {
          key: { type: 'string', pattern: KEY_PATTERN },
          title: str(TITLE_MAX),
          kind: { type: 'string', enum: [...KINDS] },
          demand: { type: 'string', enum: [...DEMANDS] },
          estimateMin: { type: 'integer', minimum: MIN_ESTIMATE_MIN, maximum: MAX_ESTIMATE_MIN, multipleOf: ESTIMATE_STEP_MIN },
          dependsOn: { type: 'array', maxItems: MAX_TASKS - 1, uniqueItems: true, items: { type: 'string', pattern: KEY_PATTERN } },
          firstStep: str(FIRST_STEP_MAX),
          doneWhen: str(DONE_WHEN_MAX),
          reason: str(REASON_MAX),
        },
      },
    },
    questions: { type: 'array', maxItems: MAX_QUESTIONS, items: str(QUESTION_MAX) },
  },
};

export type DraftResult = { ok: true; draft: PlanDraft } | { ok: false; errors: string[] };

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const SAFE_NAME = /^[A-Za-z0-9_]{1,30}$/;
const textOk = (v: unknown, max: number): v is string => typeof v === 'string' && v.trim().length > 0 && [...v].length <= max;
const keyRe = new RegExp(KEY_PATTERN);

export const TASK_FIELDS = ['key', 'title', 'kind', 'demand', 'estimateMin', 'dependsOn', 'firstStep', 'doneWhen', 'reason'] as const;
const DRAFT_FIELDS = ['summary', 'tasks', 'questions'] as const;

function unknownFields(o: Record<string, unknown>, known: readonly string[], path: string, errors: string[]) {
  for (const k of Object.keys(o)) {
    if (known.includes(k)) continue;
    errors.push(`${path}${SAFE_NAME.test(k) ? k : '<name>'}: unknown field`);
  }
}

export function validateDraft(raw: unknown): DraftResult {
  const errors: string[] = [];
  if (!isRecord(raw)) return { ok: false, errors: ['reply: must be an object'] };
  unknownFields(raw, DRAFT_FIELDS, '', errors);
  if (!textOk(raw.summary, SUMMARY_MAX)) errors.push(`summary: must be 1 to ${SUMMARY_MAX} characters`);

  const tasks: DraftTask[] = [];
  const earlier = new Set<string>();
  if (!Array.isArray(raw.tasks)) errors.push('tasks: must be an array');
  else {
    if (raw.tasks.length < MIN_TASKS || raw.tasks.length > MAX_TASKS) errors.push(`tasks: must hold ${MIN_TASKS} to ${MAX_TASKS} tasks`);
    raw.tasks.forEach((t: unknown, i: number) => {
      const p = `tasks[${i}]`;
      if (!isRecord(t)) { errors.push(`${p}: must be an object`); return; }
      unknownFields(t, TASK_FIELDS, `${p}.`, errors);
      const keyOk = typeof t.key === 'string' && keyRe.test(t.key);
      if (!keyOk) errors.push(`${p}.key: must be 1 to ${KEY_MAX} lowercase letters or digits`);
      else if (earlier.has(t.key as string)) errors.push(`${p}.key: must be unique`);
      if (!textOk(t.title, TITLE_MAX)) errors.push(`${p}.title: must be 1 to ${TITLE_MAX} characters`);
      if (typeof t.kind !== 'string' || !(KINDS as readonly string[]).includes(t.kind)) errors.push(`${p}.kind: must be one of ${KINDS.join(', ')}`);
      if (typeof t.demand !== 'string' || !(DEMANDS as readonly string[]).includes(t.demand)) errors.push(`${p}.demand: must be one of ${DEMANDS.join(', ')}`);
      const e = t.estimateMin;
      if (typeof e !== 'number' || !Number.isInteger(e) || e < MIN_ESTIMATE_MIN || e > MAX_ESTIMATE_MIN || e % ESTIMATE_STEP_MIN !== 0) {
        errors.push(`${p}.estimateMin: must be a multiple of ${ESTIMATE_STEP_MIN} between ${MIN_ESTIMATE_MIN} and ${MAX_ESTIMATE_MIN}`);
      }
      const deps = t.dependsOn;
      if (!Array.isArray(deps)) errors.push(`${p}.dependsOn: must be an array`);
      else {
        if (!deps.every((d: unknown) => typeof d === 'string' && earlier.has(d))) errors.push(`${p}.dependsOn: must list only keys of earlier tasks`);
        if (new Set(deps).size !== deps.length) errors.push(`${p}.dependsOn: must not repeat a key`);
      }
      if (!textOk(t.firstStep, FIRST_STEP_MAX)) errors.push(`${p}.firstStep: must be 1 to ${FIRST_STEP_MAX} characters`);
      if (!textOk(t.doneWhen, DONE_WHEN_MAX)) errors.push(`${p}.doneWhen: must be 1 to ${DONE_WHEN_MAX} characters`);
      if (!textOk(t.reason, REASON_MAX)) errors.push(`${p}.reason: must be 1 to ${REASON_MAX} characters`);
      if (keyOk) earlier.add(t.key as string);
      // A clean copy of the checked fields. Only used when there are no errors, so every cast below has been checked.
      tasks.push({
        key: t.key as string, title: t.title as string, kind: t.kind as WorkKind, demand: t.demand as Demand,
        estimateMin: t.estimateMin as number, dependsOn: Array.isArray(deps) ? [...(deps as string[])] : [],
        firstStep: t.firstStep as string, doneWhen: t.doneWhen as string, reason: t.reason as string,
      });
    });
  }

  if (!Array.isArray(raw.questions)) errors.push('questions: must be an array');
  else {
    if (raw.questions.length > MAX_QUESTIONS) errors.push(`questions: must hold at most ${MAX_QUESTIONS} questions`);
    raw.questions.forEach((q: unknown, i: number) => {
      if (!textOk(q, QUESTION_MAX)) errors.push(`questions[${i}]: must be 1 to ${QUESTION_MAX} characters`);
    });
  }

  if (errors.length) return { ok: false, errors: errors.slice(0, MAX_ERRORS) };
  return { ok: true, draft: { summary: raw.summary as string, tasks, questions: [...(raw.questions as string[])] } };
}

/** Strip an optional ```json fence, parse, then validate. */
export function parseDraft(text: string): DraftResult {
  const t = text.trim();
  const fenced = /^```[A-Za-z]*\s*\n?([\s\S]*?)\n?\s*```$/.exec(t);
  let value: unknown;
  try { value = JSON.parse(fenced ? (fenced[1] ?? '') : t); } catch { return { ok: false, errors: ['reply: not valid JSON'] }; }
  return validateDraft(value);
}
