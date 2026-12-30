/**
 * Hold-to-talk on the TinyASR module. Each recording keeps its own id, words and listeners, so one that is still
 * finishing and the next one never see each other's events. Nothing here logs or puts words in an error.
 */

import type { AsrModule, VoiceLang } from '../../modules/parabolic-asr/src';
import { recordVoiceError } from './diagnostics';
import { applyEvents, type Words } from './events';
import type { DictationProblem } from './transcript';

/** `sure` is false when only a partial was available. */
export interface Said { text: string; sure: boolean }

const FINISH_MS = 5000;
const NOTHING: Said = { text: '', sure: true };

/**
 * The native module remembers cancelled ids for as long as it lives, which outlasts a JS reload, so ids start
 * from the clock and not from zero. They fit a signed 32-bit int.
 */
export function createRecordingIds(now: () => number): () => number {
  let base: number | null = null;
  let count = 0;
  return () => {
    base ??= (Math.floor(now() / 100) % 2_000_000) * 1000;
    count += 1;
    return (base + count) % 2_147_483_647;
  };
}

const nextId = createRecordingIds(Date.now);

const problemOf = (e: unknown): DictationProblem => {
  switch ((e as { code?: unknown } | null)?.code) {
    case 'E_NO_PACK': return 'no_pack';
    case 'E_MIC_BUSY': return 'busy';
    case 'E_MIC_DENIED': return 'denied';
    case 'E_LANG': return 'language';
    default: return 'failed';
  }
};

interface Run {
  id: number;
  words: Words;
  opening: Promise<DictationProblem | null>;
  subs: { remove(): void }[];
  cancelled: boolean;
  /** Why the recording was lost. Its words are gone with it. */
  lost: DictationProblem | null;
}

const textOf = (w: Words): string => `${w.done} ${w.live}`.trim();

export function createTinySession(module: AsrModule, on: {
  heard(t: string): void; level(n: number): void; problem(p: DictationProblem): void; cap(): void;
}) {
  // The recording being made. One that `finish` took over is no longer here, and reports nothing to the screen.
  let current: Run | null = null;

  const close = (run: Run) => {
    for (const s of run.subs) s.remove();
    run.subs = [];
  };

  const drop = (run: Run) => {
    close(run);
    run.words = { done: '', live: '' };
    if (current === run) current = null;
  };

  const cancel = () => {
    const run = current;
    if (!run) return;
    run.cancelled = true;
    drop(run);
    module.cancel(run.id);
  };

  const listen = (run: Run) => [
    module.addListener('onSpeech', e => {
      if (e.id !== run.id) return;
      run.words = applyEvents(run.words, e.json);
      if (current === run) on.heard(textOf(run.words));
    }),
    module.addListener('onLevel', e => {
      if (e.id === run.id && current === run) on.level(e.level);
    }),
    module.addListener('onStopped', e => {
      if (e.id !== run.id) return;
      // At the cap the recording waits for `finish`; after anything else it is gone.
      if (e.reason === 'cap') { if (current === run) on.cap(); return; }
      recordVoiceError(`stopped:${e.reason}`);
      run.lost = e.reason === 'engine' ? 'failed' : 'interrupted';
      const shown = current === run;
      drop(run);
      if (shown) on.problem(run.lost);
    }),
  ];

  /** Opens the microphone. Returns why it could not, or null once it is open (or was cancelled first). */
  const start = (lang: VoiceLang): Promise<DictationProblem | null> => {
    cancel();
    const run: Run = { id: nextId(), words: { done: '', live: '' }, opening: Promise.resolve(null), subs: [], cancelled: false, lost: null };
    current = run;
    const open = async () => {
      try {
        recordVoiceError(null);
        run.subs = listen(run);
        await module.start(run.id, lang);
        return run.lost;
      } catch (e) {
        drop(run);
        if (run.cancelled) return null;
        const code = (e as { code?: unknown } | null)?.code;
        recordVoiceError(`start:${typeof code === 'string' ? code : 'unknown'}`);
        run.lost = problemOf(e);
        return run.lost;
      }
    };
    run.opening = open();
    return run.opening;
  };

  /** Stops recording and returns everything heard, the partial if the final pass does not complete. */
  const finish = async (): Promise<Said> => {
    const run = current;
    if (!run) return NOTHING;
    current = null;
    await run.opening;
    if (run.lost || run.cancelled) return NOTHING;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let complete = false;
    try {
      const last = await Promise.race([
        module.finish(run.id),
        new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), FINISH_MS); }),
      ]);
      run.words = applyEvents(run.words, last);
      complete = true;
    } catch {
      recordVoiceError('finish:timeout_or_error');
      // Frees the engine for the next recording; it may still be working on this one.
      module.cancel(run.id);
    } finally {
      clearTimeout(timer);
      close(run);
    }
    if (run.lost) return NOTHING;
    const text = textOf(run.words);
    return { text, sure: complete || !text };
  };

  return { start, finish, cancel };
}
