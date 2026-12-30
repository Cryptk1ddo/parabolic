/**
 * The rules of the voice card, whatever it looks like. Nothing is written until `approve`, which acts on what is shown,
 * and a world that changed under the person's finger is said, never swapped quietly.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Id, Instant } from '@parabolic/shared';
import { haptic } from '@/design/motion';
import { draftStillFits } from '@/state/capture';
import { addDraft } from '@/state/capture-add';
import { todayPlan, useEngineInputWhile } from '@/state/engine';
import { useStore } from '@/state/store';
import { UNDO_NOTE, draftLine, movedLine, voicePreview, type Utterance, type VoicePreview, type VoiceWorld } from '@/state/voice-action';

/** How long after the last keystroke the words are read again. */
const REPARSE_MS = 300;

export interface Chosen { taskId?: Id; start?: Instant }
/** `refused`: what was shown is no longer true, nothing was written, and it can be approved again. */
export type Verdict = 'done' | 'refused' | 'ignored';

/** Everything a preview puts on screen, to tell when the world changed it under the person's finger. */
function signature(p: VoicePreview, w: VoiceWorld): string {
  switch (p.kind) {
    case 'move': return JSON.stringify([p.task.id, p.task.title, p.before, p.after, p.notes, p.rec.reason, p.rec.proposedStart]);
    case 'focus': return JSON.stringify([p.task.id, p.task.title, p.before, p.after, p.notes]);
    case 'times': return JSON.stringify([p.task.id, p.task.title, p.why, p.options]);
    case 'pick': return JSON.stringify([p.why, p.tasks.map(t => [t.id, t.title])]);
    // The slot follows the clock, so it can move with no one touching anything.
    case 'capture': return JSON.stringify([p.text, p.draft, p.draft && draftLine(p.draft, w)]);
    default: return JSON.stringify(p);
  }
}

interface State {
  said: Utterance | null;
  /** Stands for this utterance's card, so one approval cannot count for the next. */
  token: object;
  draft: string;
  text: string;
  chosen: Chosen;
  done: VoicePreview | null;
  stale: boolean;
  seen: { request: string; sig: string } | null;
}

const fresh = (said: Utterance | null, initial?: Chosen): State => ({
  said, token: {}, draft: said?.text ?? '', text: said?.text ?? '', chosen: initial ?? {}, done: null, stale: false, seen: null,
});

const noFocus = () => null;

export function useProposal(said: Utterance | null, initial?: Chosen) {
  const input = useEngineInputWhile(said != null);
  const activeFocus = useStore(said ? s => s.activeFocus : noFocus);
  const world = useMemo<VoiceWorld | null>(() => (input ? { input, todayPlan: todayPlan(input), activeFocus } : null), [input, activeFocus]);

  const [state, setState] = useState(() => fresh(said, initial));
  // New words start over in this very render, so the old card is never drawn with them.
  const s = state.said === said ? state : fresh(said, initial);
  const { draft, text, chosen, done } = s;
  // While an edit waits to be read, nothing on screen may be approved: it belongs to the old words.
  const pending = draft !== text;

  useEffect(() => {
    if (draft === text) return;
    const timer = setTimeout(() => setState(c => ({ ...c, text: draft, chosen: {} })), REPARSE_MS);
    return () => clearTimeout(timer);
  }, [draft, text]);

  const live = useMemo(() => (world && said ? voicePreview(text, said.lang, world, chosen) : null), [text, said, world, chosen]);
  // After Approve the card keeps showing what was approved while it closes.
  const shown = done ?? live;

  // The same words and choices showing something else means the world moved. Say so rather than swap it quietly.
  const request = JSON.stringify([text, chosen]);
  const sig = live && world ? signature(live, world) : null;
  const next = !done && sig != null && (s.seen?.request !== request || s.seen.sig !== sig)
    ? { ...s, stale: s.seen?.request === request, seen: { request, sig } }
    : s;
  if (next !== state) setState(next);

  /** Set in the tap itself: a second tap can come before the next render. */
  const approved = useRef<object | null>(null);
  const setDone = (p: VoicePreview | null) => setState(c => ({ ...c, done: p }));

  /** What was on screen is no longer true: nothing is written, and the preview is rebuilt from now. */
  const refuse = (): Verdict => {
    approved.current = null;
    setState(c => ({ ...c, done: null, stale: true }));
    useStore.getState().syncClock(Date.now());
    haptic.warn();
    return 'refused';
  };

  /** Focus writes nothing and goes nowhere: the host closes first, then opens `shown.task`. */
  const approve = (): Verdict => {
    if (!world || !shown || pending || done || approved.current === s.token) return 'ignored';
    const store = useStore.getState();
    switch (shown.kind) {
      case 'move': {
        approved.current = s.token;
        setDone(shown);
        if (store.applyVoiceMove(shown.rec, shown.seen)) return refuse();
        const { id, proposedStart } = shown.rec;
        if (proposedStart != null) store.showToast(movedLine(proposedStart, world), () => undoMove(id));
        return 'done';
      }
      case 'capture': {
        if (!shown.draft) return 'ignored';
        // The demo clock is the store's; the device's may have moved past the last sync.
        const now = store.clockMode === 'device' ? Date.now() : store.now;
        if (!draftStillFits(shown.draft, world.input.now, now, world.input.settings.timeZone)) return refuse();
        approved.current = s.token;
        setDone(shown);
        addDraft(shown.draft, world.input);
        return 'done';
      }
      case 'focus':
        approved.current = s.token;
        setDone(shown);
        return 'done';
      default:
        return 'ignored';
    }
  };

  return {
    world,
    shown,
    live,
    draft,
    /** The words last read; `draft` runs ahead of it while being typed. */
    text,
    setDraft: (t: string) => setState(c => ({ ...c, draft: t })),
    pending,
    chosen,
    choose: (c: Chosen) => setState(old => ({ ...old, chosen: c })),
    stale: next.stale,
    /** “Check this text”: dictation was unsure and the words are still as heard. */
    check: said != null && !said.sure && draft === said.text,
    approved: done != null,
    approve,
  };
}

/** Undo from the toast: it never claims more than the store did. */
export function undoMove(id: Id) {
  const s = useStore.getState();
  const rec = s.recommendations.find(r => r.id === id);
  const note = rec ? s.decideRecommendation(rec, 'undone') : 'kept';
  if (note) s.showToast(UNDO_NOTE[note]);
}
