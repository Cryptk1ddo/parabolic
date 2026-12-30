/**
 * Adding a captured task, and taking back exactly that. Capture and the voice card both add through here.
 */
import type { EngineInput } from '@parabolic/scheduler';
import type { Instant, Task } from '@parabolic/shared';
import { addedLine, captureTask, defaultProject, type CaptureDraft } from './capture';
import { useStore } from './store';
import { UNDO_NOTE } from './voice-action';

/** `now` is the engine's, which moves only every five minutes, so it alone does not tell two tasks apart. */
export const newCaptureId = (now: Instant) => `c${now}-${Math.random().toString(36).slice(2, 10)}`;

/** Adds the task and says so. Returns the Undo, which the toast carries too. */
export function addCaptured(task: Task, slot: { start: Instant; end: Instant } | null | undefined, input: EngineInput): () => void {
  const line = addedLine(task, slot, input);
  useStore.getState().addTask(task);
  // The store may have given it another id; this is the task as it was stored.
  const added = useStore.getState().tasks[0];
  // Undo takes away only the task just added, and only while it is as it was added.
  const undo = () => {
    const s = useStore.getState();
    const current = s.tasks.find(t => t.id === added?.id);
    if (!current) return;
    if (current !== added || s.activeFocus?.taskId === current.id) { s.showToast(UNDO_NOTE.kept); return; }
    s.removeTask(current.id);
  };
  useStore.getState().showToast(line, undo);
  return undo;
}

/** A spoken task, added as Capture's untouched Add would add it. Check `draftStillFits` first. */
export function addDraft({ slot, ...draft }: CaptureDraft, input: EngineInput): () => void {
  const projectId = defaultProject(useStore.getState().projects, input.lastProjectId);
  return addCaptured(captureTask({ ...draft, id: newCaptureId(input.now), now: input.now, projectId, scheduledAt: slot?.start }), slot, input);
}
