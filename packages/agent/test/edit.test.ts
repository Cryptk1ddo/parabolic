import { describe, expect, it } from 'vitest';
import type { PlanDraft } from '@parabolic/shared';
import { editDraft, validateDraft } from '../src';

const dt = (key: string, over: Record<string, unknown> = {}) => ({
  key, title: `Task ${key}`, kind: 'deep' as const, demand: 'medium' as const, estimateMin: 45, dependsOn: [] as string[],
  firstStep: `Start ${key}`, doneWhen: `${key} is done`, reason: `Because ${key} matters`, ...over,
});
const draft = (): PlanDraft => ({
  summary: 's', questions: [],
  tasks: [dt('a'), dt('b', { dependsOn: ['a'] }), dt('c', { dependsOn: ['b'] }), dt('d', { dependsOn: ['a', 'c'] })],
});
const deepFreeze = <T,>(o: T): T => { if (typeof o === 'object' && o) { Object.values(o).forEach(deepFreeze); Object.freeze(o); } return o; };
const ok = (r: ReturnType<typeof editDraft>): PlanDraft => { if (!r.ok) throw new Error(r.errors.join('; ')); return r.draft; };

describe('editing a draft before approving it', () => {
  it('removes a task and leaves the rest in order', () => {
    const out = ok(editDraft(draft(), { type: 'remove', key: 'd' }));
    expect(out.tasks.map(t => t.key)).toEqual(['a', 'b', 'c']);
  });

  it('hands a removed task’s own dependencies to the tasks that waited on it, so the order still holds', () => {
    const out = ok(editDraft(draft(), { type: 'remove', key: 'b' }));
    expect(out.tasks.map(t => t.key)).toEqual(['a', 'c', 'd']);
    expect(out.tasks.find(t => t.key === 'c')?.dependsOn).toEqual(['a']);
    expect(out.tasks.find(t => t.key === 'd')?.dependsOn).toEqual(['a', 'c']);
  });

  it('does not repeat a dependency a task already had', () => {
    const out = ok(editDraft(draft(), { type: 'remove', key: 'c' }));
    expect(out.tasks.find(t => t.key === 'd')?.dependsOn).toEqual(['a', 'b']);
  });

  it('refuses to remove the last task: declining the plan is the way to add nothing', () => {
    const one: PlanDraft = { summary: 's', questions: [], tasks: [dt('a')] };
    expect(editDraft(one, { type: 'remove', key: 'a' }).ok).toBe(false);
  });

  it('renames a task, trimmed and on one line', () => {
    const out = ok(editDraft(draft(), { type: 'retitle', key: 'b', title: '  Call   the\nprinter ' }));
    expect(out.tasks[1]?.title).toBe('Call the printer');
  });

  it('refuses an empty or over-long title', () => {
    expect(editDraft(draft(), { type: 'retitle', key: 'b', title: '   ' }).ok).toBe(false);
    expect(editDraft(draft(), { type: 'retitle', key: 'b', title: 'x'.repeat(81) }).ok).toBe(false);
  });

  it('changes an estimate only to a value a model could also have given', () => {
    expect(ok(editDraft(draft(), { type: 'estimate', key: 'a', estimateMin: 60 })).tasks[0]?.estimateMin).toBe(60);
    for (const bad of [5, 125, 47, 45.5, Number.NaN]) expect(editDraft(draft(), { type: 'estimate', key: 'a', estimateMin: bad }).ok).toBe(false);
  });

  it('refuses a task that is not in the draft', () => {
    expect(editDraft(draft(), { type: 'remove', key: 'zz' }).ok).toBe(false);
    expect(editDraft(draft(), { type: 'retitle', key: 'zz', title: 'x' }).ok).toBe(false);
  });

  it('never changes the draft it was given, and always returns one that passes the reply check', () => {
    const d = deepFreeze(draft());
    for (const e of [{ type: 'remove', key: 'b' }, { type: 'retitle', key: 'a', title: 'New' }, { type: 'estimate', key: 'c', estimateMin: 20 }] as const) {
      const out = ok(editDraft(d, e));
      expect(validateDraft(out)).toEqual({ ok: true, draft: out });
    }
    expect(d).toEqual(draft());
  });

  it('touches nothing but the field edited', () => {
    const out = ok(editDraft(draft(), { type: 'estimate', key: 'b', estimateMin: 30 }));
    expect(out).toEqual({ ...draft(), tasks: draft().tasks.map(t => (t.key === 'b' ? { ...t, estimateMin: 30 } : t)) });
  });
});
