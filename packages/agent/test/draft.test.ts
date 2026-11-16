import { describe, expect, it } from 'vitest';
import { DRAFT_SCHEMA, parseDraft, validateDraft, type PlanDraft } from '../src';

const task = (key: string, over: Record<string, unknown> = {}) => ({
  key, title: `Task ${key}`, kind: 'deep', demand: 'medium', estimateMin: 30, dependsOn: [] as string[],
  firstStep: 'Open the file', doneWhen: 'The outline exists', reason: 'Moves the goal forward', ...over,
});
const draft = (over: Record<string, unknown> = {}) => ({ summary: 'A short plan', tasks: [task('t1'), task('t2', { dependsOn: ['t1'] }), task('t3')], questions: [] as string[], ...over });
const withTask = (i: number, over: Record<string, unknown>) => draft({ tasks: [task('t1'), task('t2'), task('t3')].map((t, j) => (j === i ? { ...t, ...over } : t)) });

/** A tiny JSON Schema checker for the keywords DRAFT_SCHEMA uses. */
function check(schema: Record<string, unknown>, v: unknown): boolean {
  const s = schema as {
    type?: string; properties?: Record<string, Record<string, unknown>>; required?: string[]; additionalProperties?: boolean;
    items?: Record<string, unknown>; minItems?: number; maxItems?: number; minLength?: number; maxLength?: number;
    enum?: unknown[]; pattern?: string; minimum?: number; maximum?: number; multipleOf?: number; uniqueItems?: boolean;
  };
  if (s.type === 'object') {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) return false;
    const o = v as Record<string, unknown>;
    for (const r of s.required ?? []) if (!(r in o)) return false;
    for (const k of Object.keys(o)) {
      const sub = s.properties?.[k];
      if (!sub) { if (s.additionalProperties === false) return false; continue; }
      if (!check(sub, o[k])) return false;
    }
    return true;
  }
  if (s.type === 'array') {
    if (!Array.isArray(v)) return false;
    if (s.minItems != null && v.length < s.minItems) return false;
    if (s.maxItems != null && v.length > s.maxItems) return false;
    if (s.uniqueItems && new Set(v).size !== v.length) return false;
    return !s.items || v.every(x => check(s.items as Record<string, unknown>, x));
  }
  if (s.type === 'string') {
    if (typeof v !== 'string') return false;
    const n = [...v].length;
    if (s.minLength != null && n < s.minLength) return false;
    if (s.maxLength != null && n > s.maxLength) return false;
    if (s.pattern && !new RegExp(s.pattern, 'u').test(v)) return false;
    return !s.enum || s.enum.includes(v);
  }
  if (s.type === 'integer') {
    if (typeof v !== 'number' || !Number.isInteger(v)) return false;
    if (s.minimum != null && v < s.minimum) return false;
    if (s.maximum != null && v > s.maximum) return false;
    return s.multipleOf == null || v % s.multipleOf === 0;
  }
  return false;
}

interface Case { name: string; raw: unknown; error?: string; schemaRejects?: boolean }
const long = (n: number) => 'x'.repeat(n);
const twelve = Array.from({ length: 12 }, (_, i) => task(`k${i}`));
const CASES: Case[] = [
  { name: 'a valid draft', raw: draft() },
  { name: 'twelve tasks', raw: draft({ tasks: twelve }) },
  { name: 'no questions field values', raw: draft({ questions: ['Which tool?', 'By when?', 'Who reviews?'] }) },
  { name: 'thirteen tasks', raw: draft({ tasks: [...twelve, task('k12')] }), error: 'tasks: must hold 1 to 12 tasks', schemaRejects: true },
  { name: 'no tasks', raw: draft({ tasks: [] }), error: 'tasks: must hold 1 to 12 tasks', schemaRejects: true },
  { name: 'tasks not an array', raw: draft({ tasks: 'nope' }), error: 'tasks: must be an array', schemaRejects: true },
  { name: 'an unknown kind', raw: withTask(1, { kind: 'wizardry' }), error: 'tasks[1].kind: must be one of', schemaRejects: true },
  { name: 'an unknown demand', raw: withTask(0, { demand: 'extreme' }), error: 'tasks[0].demand: must be one of', schemaRejects: true },
  { name: 'an estimate off the 5-minute grid', raw: withTask(2, { estimateMin: 33 }), error: 'tasks[2].estimateMin: must be a multiple of 5 between 10 and 120', schemaRejects: true },
  { name: 'an estimate under 10', raw: withTask(2, { estimateMin: 5 }), error: 'tasks[2].estimateMin: must be a multiple of 5 between 10 and 120', schemaRejects: true },
  { name: 'an estimate over 120', raw: withTask(0, { estimateMin: 125 }), error: 'tasks[0].estimateMin: must be a multiple of 5 between 10 and 120', schemaRejects: true },
  { name: 'a string estimate', raw: withTask(0, { estimateMin: '30' }), error: 'tasks[0].estimateMin: must be a multiple of 5 between 10 and 120', schemaRejects: true },
  { name: 'a dependency on a missing key', raw: withTask(1, { dependsOn: ['zz'] }), error: 'tasks[1].dependsOn: must list only keys of earlier tasks' },
  { name: 'a dependency on a later key', raw: withTask(0, { dependsOn: ['t2'] }), error: 'tasks[0].dependsOn: must list only keys of earlier tasks' },
  { name: 'a self dependency', raw: withTask(1, { dependsOn: ['t2'] }), error: 'tasks[1].dependsOn: must list only keys of earlier tasks' },
  { name: 'a cycle', raw: draft({ tasks: [task('t1', { dependsOn: ['t2'] }), task('t2', { dependsOn: ['t1'] })] }), error: 'tasks[0].dependsOn: must list only keys of earlier tasks' },
  { name: 'a repeated dependency', raw: withTask(2, { dependsOn: ['t1', 't1'] }), error: 'tasks[2].dependsOn: must not repeat a key', schemaRejects: true },
  { name: 'a repeated key', raw: draft({ tasks: [task('t1'), task('t1')] }), error: 'tasks[1].key: must be unique' },
  { name: 'a key with capitals', raw: withTask(0, { key: 'T1' }), error: 'tasks[0].key: must be 1 to 8 lowercase letters or digits', schemaRejects: true },
  { name: 'a key over 8 characters', raw: withTask(0, { key: 'abcdefghi' }), error: 'tasks[0].key: must be 1 to 8 lowercase letters or digits', schemaRejects: true },
  { name: 'a long title', raw: withTask(0, { title: long(81) }), error: 'tasks[0].title: must be 1 to 80 characters', schemaRejects: true },
  { name: 'a blank title', raw: withTask(1, { title: '   ' }), error: 'tasks[1].title: must be 1 to 80 characters', schemaRejects: true },
  { name: 'a long first step', raw: withTask(0, { firstStep: long(121) }), error: 'tasks[0].firstStep: must be 1 to 120 characters', schemaRejects: true },
  { name: 'a long done-when', raw: withTask(0, { doneWhen: long(161) }), error: 'tasks[0].doneWhen: must be 1 to 160 characters', schemaRejects: true },
  { name: 'a missing reason', raw: withTask(0, { reason: undefined }), error: 'tasks[0].reason: must be 1 to 160 characters', schemaRejects: true },
  { name: 'a long summary', raw: draft({ summary: long(201) }), error: 'summary: must be 1 to 200 characters', schemaRejects: true },
  { name: 'four questions', raw: draft({ questions: ['a', 'b', 'c', 'd'] }), error: 'questions: must hold at most 3 questions', schemaRejects: true },
  { name: 'a long question', raw: draft({ questions: [long(161)] }), error: 'questions[0]: must be 1 to 160 characters', schemaRejects: true },
  { name: 'an extra field on the draft', raw: draft({ importance: 90 }), error: 'importance: unknown field', schemaRejects: true },
  { name: 'an extra field on a task', raw: withTask(2, { deadline: 5 }), error: 'tasks[2].deadline: unknown field', schemaRejects: true },
  { name: 'a missing questions field', raw: (() => { const d: Record<string, unknown> = draft(); delete d.questions; return d; })(), error: 'questions: must be an array', schemaRejects: true },
  { name: 'an array instead of an object', raw: [], error: 'reply: must be an object', schemaRejects: true },
  { name: 'null', raw: null, error: 'reply: must be an object', schemaRejects: true },
];

describe('validateDraft', () => {
  it('has a table of at least 20 cases', () => expect(CASES.length).toBeGreaterThanOrEqual(20));

  for (const c of CASES) {
    it(c.error ? `rejects ${c.name} with a named error` : `accepts ${c.name}`, () => {
      const r = validateDraft(c.raw);
      if (c.error) {
        expect(r.ok).toBe(false);
        if (!r.ok) expect(r.errors.some(e => e.startsWith(c.error!)), r.errors.join(' | ')).toBe(true);
      } else {
        expect(r.ok).toBe(true);
      }
    });

    it(`agrees with DRAFT_SCHEMA on ${c.name}`, () => {
      const ok = check(DRAFT_SCHEMA, JSON.parse(JSON.stringify(c.raw ?? null)));
      expect(ok).toBe(!c.schemaRejects);
    });
  }

  it('reports every error it finds, not only the first', () => {
    const r = validateDraft(draft({ tasks: [task('t1', { estimateMin: 7, kind: 'x' }), task('t2', { title: '' })] }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.length).toBe(3);
  });

  it('never copies reply text into an error beyond a field path', () => {
    const secret = 'SECRET-GOAL-TEXT';
    const r = validateDraft({ ...draft({ tasks: [task('t1', { title: long(81) + secret, kind: secret, firstStep: secret + long(130), dependsOn: [secret], key: secret })] }), [`${secret}${secret}${secret}`]: 1 });
    expect(r.ok).toBe(false);
    if (!r.ok) for (const e of r.errors) expect(e).not.toContain(secret);
  });

  it('returns a draft that equals the input when valid', () => {
    const r = validateDraft(draft());
    expect(r.ok && r.draft).toEqual(draft() as PlanDraft);
  });
});

describe('parseDraft', () => {
  it('parses plain JSON', () => expect(parseDraft(JSON.stringify(draft())).ok).toBe(true));
  it('strips a json code fence', () => expect(parseDraft('```json\n' + JSON.stringify(draft()) + '\n```').ok).toBe(true));
  it('strips a bare code fence and surrounding space', () => expect(parseDraft('  ```\n' + JSON.stringify(draft()) + '\n```  ').ok).toBe(true));
  it('says "reply: not valid JSON" without echoing the text', () => {
    const r = parseDraft('Sure! Here is SECRET plan');
    expect(r).toEqual({ ok: false, errors: ['reply: not valid JSON'] });
  });
  it('validates after parsing', () => {
    const r = parseDraft(JSON.stringify(draft({ tasks: [] })));
    expect(r.ok).toBe(false);
  });
});
