/**
 * What a card says about a preview, as plain data. Pure: every look of the voice card words it the same way.
 */
import type { Id, Instant } from '@parabolic/shared';
import { dictatedTitle } from './fab-hold';
import { dayTime, draftLine, type VoicePreview, type VoiceWorld } from './voice-action';

/** How many candidates are offered before the rest. */
export const FIRST_PICKS = 3;
export const NOTHING = 'Nothing changed';
/** Said when the world changed what is on screen, so it is not swapped quietly. */
export const CHANGED = 'This changed while you were looking. Check it again.';
export const CHECK = 'Check this text';

export const changesReady = (n: number) => `${n} ${n === 1 ? 'change' : 'changes'} ready`;

export function header(p: VoicePreview): string {
  switch (p.kind) {
    case 'move': case 'focus': return changesReady(1);
    case 'capture': return p.draft ? changesReady(1) : NOTHING;
    case 'times': return 'Choose a time';
    case 'pick': return 'Choose a task';
    case 'problem': return NOTHING;
  }
}

export function badge(p: VoicePreview): 'NEW' | 'MOVE' | 'FOCUS' | 'CARRY' | null {
  switch (p.kind) {
    case 'move': return p.carry ? 'CARRY' : 'MOVE';
    case 'focus': return 'FOCUS';
    case 'capture': return p.draft ? 'NEW' : null;
    default: return null;
  }
}

export function title(p: VoicePreview): string {
  switch (p.kind) {
    case 'move': case 'focus': case 'times': return p.task.title;
    case 'pick': return 'Which task?';
    case 'problem': return p.title;
    case 'capture': return p.draft?.title ?? (dictatedTitle(p.text) || 'No words yet');
  }
}

/** Why this is what is shown (AGENTS.md rule 5). */
export function reason(p: VoicePreview): string {
  switch (p.kind) {
    case 'move': return p.rec.reason;
    case 'focus': return 'You asked to start focus on it. Nothing is saved until the session starts.';
    case 'times': case 'pick': return p.why;
    case 'problem': return p.detail;
    case 'capture':
      if (!p.draft) return 'This is too short for a task title. Finish it in capture.';
      return p.draft.slot?.reason ?? 'There is no free time for it yet, so it joins your queue.';
  }
}

export interface ReplyRow {
  key: string;
  title: string;
  subtitle?: string;
  tag?: 'NEW' | 'MOVE' | 'FOCUS' | 'CARRY';
  /** What tapping the row chooses, or the words it puts in the field. Choosing writes nothing. */
  pick?: { taskId?: Id; start?: Instant } | { text: string };
}

export interface ReplyView {
  rows: ReplyRow[];
  message: string;
  note: string;
  canApply: boolean;
  applyLabel?: string;
  /** Where Adjust goes: to Capture, or to choices on the card. */
  adjust: 'capture' | 'card';
}

function rowsFor(p: VoicePreview, w: VoiceWorld): ReplyRow[] {
  const tag = badge(p) ?? undefined;
  switch (p.kind) {
    case 'move': case 'focus':
      return [{ key: p.task.id, title: p.task.title, subtitle: `${p.before} → ${p.after}`, tag }];
    case 'capture':
      return p.draft ? [{ key: 'new', title: p.draft.title, subtitle: draftLine(p.draft, w), tag }] : [];
    case 'times':
      return p.options.slice(0, FIRST_PICKS).map(start => ({
        key: `${p.task.id}:${start}`, title: dayTime(start, w), subtitle: p.task.title, pick: { taskId: p.task.id, start },
      }));
    case 'pick':
      return p.tasks.slice(0, FIRST_PICKS).map(t => ({
        key: t.id, title: t.title, subtitle: t.scheduledAt == null ? 'No time yet' : dayTime(t.scheduledAt, w), pick: { taskId: t.id },
      }));
    case 'problem':
      return p.meant == null ? [] : [{ key: 'meant', title: `Did you mean “${p.meant}”?`, pick: { text: p.meant } }];
  }
}

export function replyView(p: VoicePreview, w: VoiceWorld, o: { stale: boolean; check: boolean }): ReplyView {
  const applyLabel = p.kind === 'move' ? 'Approve move' : p.kind === 'focus' ? 'Start focus' : p.kind === 'capture' && p.draft ? 'Add task' : undefined;
  const more = p.kind === 'pick' && p.tasks.length > FIRST_PICKS ? ` Adjust shows all ${p.tasks.length}.` : '';
  return {
    rows: rowsFor(p, w),
    message: p.kind === 'problem' ? p.title : header(p),
    note: [
      ...(o.stale ? [CHANGED] : []),
      ...(o.check ? [`${CHECK}.`] : []),
      ...(p.kind === 'move' || p.kind === 'focus' ? p.notes : []),
      `${reason(p)}${more}`,
    ].join('\n'),
    canApply: applyLabel != null,
    ...(applyLabel != null ? { applyLabel } : {}),
    adjust: p.kind === 'capture' ? 'capture' : 'card',
  };
}
