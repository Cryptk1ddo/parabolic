/**
 * What was just said, on its way to the preview sheet. Memory only: a command's words never go into route params (which
 * navigation keeps), the store or the database (AGENTS.md rule 7).
 */
import type { VoiceLang } from './language';

export interface Utterance { text: string; lang: VoiceLang; sure: boolean }

let held: Utterance | null = null;

export function holdUtterance(u: Utterance): void {
  held = u;
}

/** For a state initialiser, which React may run twice: reads without clearing. */
export const peekUtterance = (): Utterance | null => held;

/** Returns what is held and clears it. */
export function takeUtterance(): Utterance | null {
  const u = held;
  held = null;
  return u;
}
