/**
 * The person's own changes to a draft before they approve it: remove a task, rename one, change its estimate.
 * Every result goes back through `validateDraft`, so an edited draft obeys the same rules as a model's reply.
 * Nothing here changes the plan; only `decidePlan` does (ADR 0008).
 */
import type { PlanDraft } from '@parabolic/shared';
import { MIN_TASKS, validateDraft, type DraftResult } from './draft';

export type DraftEdit =
  | { type: 'remove'; key: string }
  | { type: 'retitle'; key: string; title: string }
  | { type: 'estimate'; key: string; estimateMin: number };

export function editDraft(draft: PlanDraft, edit: DraftEdit): DraftResult {
  const target = draft.tasks.find(t => t.key === edit.key);
  if (!target) return { ok: false, errors: ['edit: no such task'] };

  if (edit.type === 'remove') {
    if (draft.tasks.length <= MIN_TASKS) return { ok: false, errors: [`tasks: must hold at least ${MIN_TASKS}`] };
    // A task that waited on the removed one now waits on what the removed one waited on, so the order still holds.
    const tasks = draft.tasks.filter(t => t.key !== edit.key).map(t => {
      if (!t.dependsOn.includes(edit.key)) return t;
      const dependsOn: string[] = [];
      for (const k of t.dependsOn.flatMap(d => (d === edit.key ? target.dependsOn : [d]))) if (!dependsOn.includes(k)) dependsOn.push(k);
      return { ...t, dependsOn };
    });
    return validateDraft({ ...draft, tasks });
  }

  const changed = edit.type === 'retitle' ? { ...target, title: edit.title.replace(/\s+/g, ' ').trim() } : { ...target, estimateMin: edit.estimateMin };
  return validateDraft({ ...draft, tasks: draft.tasks.map(t => (t === target ? changed : t)) });
}
