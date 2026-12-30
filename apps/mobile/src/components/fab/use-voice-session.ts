/**
 * The JS side of one hold on LiquidFab: the dictation session, its turn number, the words and every message about
 * them. The words live in this state only. LiquidFab owns the phase, the gesture, the haptics and leaving the app;
 * this can only ask it to `stop()`.
 */
import { useEffect, useRef, useState } from 'react';
import { useSharedValue } from 'react-native-reanimated';
import { useStore } from '@/state/store';
import { saidNothing, type Utterance } from '@/state/voice-action';
import { recordVoiceError } from '@/voice/diagnostics';
import { DICTATION_PROBLEM, useDictation, type DictationProblem } from '@/voice/dictation';

const NOT_HEARD = 'Didn’t catch that. Nothing saved.';
const CANCELLED = 'Cancelled. Nothing saved.';

/** One hold, from the commit until its card closes or its words are dropped. */
interface Session {
  turn: number;
  /** `start()` has answered. */
  open: boolean;
  /** Let go (or sent): the words are wanted. `early` if that was before the microphone had opened. */
  released: boolean;
  early: boolean;
  /** The words are on the card. */
  shown: boolean;
  /** Who dropped the words: the person, or something that took the app or the touch away. */
  dropped: 'user' | 'system' | null;
  done: boolean;
  /** One message per hold: a second would replace the first. */
  told: boolean;
}

export function useVoiceSession({ stop, onNoVoice }: { stop(): void; onNoVoice(): void }) {
  const showToast = useStore(s => s.showToast);
  const level = useSharedValue(0);
  const dictation = useDictation(level);
  const [words, setWords] = useState('');
  const [said, setSaid] = useState<Utterance | null>(null);
  // Partials are latched: LiquidFab still shows them after the recording ends, when `heard` may already be empty.
  const [heard, setHeard] = useState(dictation.heard);
  if (heard !== dictation.heard) {
    setHeard(dictation.heard);
    if (dictation.heard) setWords(dictation.heard);
  }
  const turns = useRef(0);
  const session = useRef<Session | null>(null);
  /** The turn whose card has already left the screen. */
  const gone = useRef(0);
  const lang = useRef(dictation.lang); // the language of the recording, for steps that outlive a render

  const busy = () => session.current != null && !session.current.done;
  const clear = () => { setWords(''); setSaid(null); };
  const say = (s: Session, message: string) => {
    if (s.told) return;
    s.told = true;
    showToast(message);
  };
  const close = (s: Session) => {
    s.done = true;
    // A rotation takes the card off the screen before it says the words were dropped.
    if (gone.current === s.turn) clear();
  };

  const deliver = async (s: Session) => {
    // A recogniser that cannot even stop must not leave the hold open and silent.
    const result = await dictation.finish().catch(() => null);
    if (s.turn !== turns.current || s.done) return;
    const { now, settings } = useStore.getState();
    if (!result || saidNothing(result.text, lang.current, { now, tz: settings.timeZone })) {
      close(s);
      stop();
      if (result && s.early) recordVoiceError('released_while_starting');
      say(s, result ? NOT_HEARD : DICTATION_PROBLEM.failed);
      return;
    }
    s.shown = true;
    setWords(result.text);
    setSaid({ text: result.text, sure: result.sure, lang: lang.current });
  };

  const opened = (s: Session, problem: DictationProblem | null) => {
    if (s.turn !== turns.current) return; // a newer hold owns the microphone
    s.open = true;
    if (!problem) {
      // The permission dialog and leaving the app cancel first; say why once start() has had its own say.
      if (s.dropped === 'system') say(s, DICTATION_PROBLEM.interrupted);
      else if (!s.done && s.released) void deliver(s);
      return;
    }
    if (s.done && s.dropped !== 'system') return;
    const live = !s.done;
    // Done before `stop()`, so the cancel it sends back means nothing.
    close(s);
    if (live) stop();
    if (problem === 'no_pack' && !s.dropped) { s.told = true; onNoVoice(); return; }
    say(s, DICTATION_PROBLEM[problem]);
  };

  const start = () => {
    turns.current += 1;
    const s: Session = { turn: turns.current, open: false, released: false, early: false, shown: false, dropped: null, done: false, told: false };
    session.current = s;
    clear();
    void dictation.start().then(problem => opened(s, problem));
  };

  /** `interrupted`: the system or the app took the recording, which is never a send. */
  const end = (reason: 'send' | 'cancel', interrupted = false) => {
    const s = session.current;
    if (!s || s.done) return;
    if (reason === 'send') {
      if (s.released) return;
      s.released = true;
      s.early = !s.open;
      if (s.open) void deliver(s);
      return;
    }
    s.dropped = interrupted ? 'system' : 'user';
    dictation.cancel();
    // While it is still opening, `start()`'s answer explains an interruption.
    if (!interrupted) say(s, CANCELLED);
    else if (s.open) say(s, DICTATION_PROBLEM.interrupted);
    close(s);
  };

  /** The person dropped the card. Before it had words they are told nothing was saved; after, it just goes. */
  const discard = () => {
    const s = session.current;
    if (!s || s.done) return;
    if (!s.shown) {
      s.dropped = 'user';
      dictation.cancel(); // also stops a microphone still opening
      say(s, CANCELLED);
    }
    close(s);
  };

  /** The words have been acted on, or handed elsewhere. False if there was nothing left to finish. */
  const finishSession = () => {
    const s = session.current;
    if (!s || s.done) return false;
    close(s);
    return true;
  };

  /** Everything from the last recording has left the screen. */
  const settled = () => {
    gone.current = session.current?.turn ?? 0;
    if (!busy()) clear();
  };

  /** The recogniser gave up after listening began (no language pack, microphone taken). */
  const gaveUp = (p: DictationProblem) => {
    const s = session.current;
    if (!s || s.done || s.released) return; // already finishing: what was heard still counts
    s.dropped = 'user';
    dictation.cancel();
    say(s, DICTATION_PROBLEM[p]);
    close(s);
    stop();
  };

  const latest = useRef(dictation.cancel);
  useEffect(() => {
    latest.current = dictation.cancel;
    lang.current = dictation.lang;
  });
  useEffect(() => () => {
    if (busy()) latest.current();
    turns.current += 1;
  }, []);
  useEffect(() => { if (dictation.problem) gaveUp(dictation.problem.kind); }, [dictation.problem]); // eslint-disable-line react-hooks/exhaustive-deps

  return { level, words, said, lang: dictation.lang, capped: dictation.capped, start, end, discard, finishSession, active: busy, settled };
}
