/**
 * The text sent to a model. Limits and allowed values come from the same constants the validator uses.
 * Byte-stable: the same brief always gives the same strings.
 */
import {
  DEMANDS, DONE_WHEN_MAX, ESTIMATE_STEP_MIN, FIRST_STEP_MAX, KEY_MAX, KINDS, MAX_ESTIMATE_MIN, MAX_QUESTIONS, MAX_TASKS,
  MIN_ESTIMATE_MIN, MIN_TASKS, QUESTION_MAX, REASON_MAX, SUMMARY_MAX, TITLE_MAX,
} from './draft';
import type { GoalBrief } from './outbound';

export interface Prompt { system: string; user: string }

const SHAPE = `{
  "summary": string,
  "tasks": [
    {
      "key": string,
      "title": string,
      "kind": string,
      "demand": string,
      "estimateMin": integer,
      "dependsOn": string[],
      "firstStep": string,
      "doneWhen": string,
      "reason": string
    }
  ],
  "questions": string[]
}`;

export function systemText(): string {
  return [
    'You break a personal goal into small, checkable tasks.',
    'The user message is a JSON object describing the goal. Its fields: goal, doneWhen (optional), today and deadline (optional) as local dates YYYY-MM-DD, projectName (optional), notes (optional).',
    'Reply with JSON only: no prose, no code fence. Use exactly this shape and no other fields:',
    SHAPE,
    'Limits:',
    `- tasks: ${MIN_TASKS} to ${MAX_TASKS} items, in the order they should be done.`,
    `- key: 1 to ${KEY_MAX} lowercase letters or digits, unique within the reply, for example "t1".`,
    `- kind: one of ${KINDS.join(', ')}.`,
    `- demand: one of ${DEMANDS.join(', ')}.`,
    `- estimateMin: whole minutes, a multiple of ${ESTIMATE_STEP_MIN}, from ${MIN_ESTIMATE_MIN} to ${MAX_ESTIMATE_MIN}.`,
    '- dependsOn: keys of EARLIER tasks only, no repeats; use [] when the task can start at once.',
    `- summary: at most ${SUMMARY_MAX} characters.`,
    `- title: at most ${TITLE_MAX} characters.`,
    `- firstStep: the first physical action, at most ${FIRST_STEP_MAX} characters.`,
    `- doneWhen: something the person can check, at most ${DONE_WHEN_MAX} characters.`,
    `- reason: how the task moves the goal forward, at most ${REASON_MAX} characters.`,
    `- questions: at most ${MAX_QUESTIONS}, each at most ${QUESTION_MAX} characters; ask only what would change the plan.`,
    'Every string must be non-empty.',
    'Do not invent facts, deadlines or times. Do not set importance or schedule anything; the person and the app do that.',
  ].join('\n');
}

/** Every field a brief may carry, in the order sent. Anything else on the object is dropped. */
const BRIEF_FIELDS = ['goal', 'doneWhen', 'today', 'deadline', 'projectName', 'notes', 'engine'] as const satisfies readonly (keyof GoalBrief)[];

/** Added to the instructions only when the brief carries engine results, so every other request reads as before. */
const ENGINE_LINE = 'The user message also has engine: readiness (0 to 100, how much demanding work today supports) and focusMinutesToday (minutes of focused work that fit today). Use them to size the plan; do not repeat them.';

/** The same brief without engine results. */
export function withoutEngine(brief: GoalBrief): GoalBrief {
  if (brief.engine === undefined) return brief;
  const { engine: _engine, ...rest } = brief;
  return rest;
}

/** The names of the fields that will be sent: what the audit log records, never their values. */
export function briefFields(brief: GoalBrief): string[] {
  return BRIEF_FIELDS.filter(k => brief[k] !== undefined);
}

/** Deterministic JSON of the brief: fixed key order, only the listed keys that are present. */
export function briefJson(brief: GoalBrief): string {
  const o: Record<string, unknown> = {};
  for (const k of BRIEF_FIELDS) {
    const v = brief[k];
    if (v !== undefined) o[k] = v;
  }
  return JSON.stringify(o);
}

export function buildPrompt(brief: GoalBrief): Prompt {
  return { system: brief.engine ? `${systemText()}\n${ENGINE_LINE}` : systemText(), user: briefJson(brief) };
}

/** A second try after an invalid reply. Carries the brief and the error list only; the earlier reply is never repeated. */
export function buildRepair(brief: GoalBrief, errors: string[]): Prompt {
  const list = errors.map(e => `- ${e}`).join('\n');
  return {
    system: `${buildPrompt(brief).system}\nYour previous reply was rejected for these reasons:\n${list}\nReply again with corrected JSON only.`,
    user: briefJson(brief),
  };
}
