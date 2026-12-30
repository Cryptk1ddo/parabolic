/**
 * The JS side of a hold (docs/PLAN_FAB.md): the dictation session, its turn number, timers, the card's content,
 * toasts, leaving the app and the back button. The words live in this state only. The gesture in `fab-menu.tsx` moves the shared values; every step that needs JS lands here.
 */
import { useEffect, useRef, useState } from 'react';
import { AppState, BackHandler, Platform } from 'react-native';
import { useSharedValue } from 'react-native-reanimated';
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets';
import { withMomentum } from '@/design/momentum';
import { fabSpring, haptic } from '@/design/motion';
import { PHASE, WALKIE, nextPhase, resolveWaitMs, type FabEvent, type Phase } from '@/state/fab-hold';
import { useStore } from '@/state/store';
import { saidNothing, type Utterance } from '@/state/voice-action';
import { recordVoiceError } from '@/voice/diagnostics';
import { DICTATION_PROBLEM, useDictation, type DictationProblem, type Said } from '@/voice/dictation';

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
  releasedAt: number;
  /** The card is up. */
  shown: boolean;
  /** Who dropped the words: the person, or something that took the app or the touch away. */
  dropped: 'user' | 'system' | null;
  done: boolean;
  /** One message per hold: a second would replace the first. */
  told: boolean;
}

export type WalkieMode = 'off' | 'live' | 'lock' | 'think' | 'reply' | 'done';

/** Talking is offered where there is somewhere to send a person whose phone cannot recognise speech. */
export function useWalkie(onNoVoice?: () => void) {
  const showToast = useStore(s => s.showToast);
  const values = {
    phase: useSharedValue<Phase>(PHASE.idle),
    held: useSharedValue(false), // this touch took the hold
    armed: useSharedValue(false),
    shell: useSharedValue(0), // 0 the button's circle, 1 the dock
    scale: useSharedValue(1),
    ring: useSharedValue(0),
    shock: useSharedValue(0),
    orbX: useSharedValue(0),
    orbY: useSharedValue(0),
    red: useSharedValue(0),
    lockShut: useSharedValue(0),
    level: useSharedValue(0),
    card: useSharedValue(0), // 0 the live words, 1 the card
    presence: useSharedValue(1), // 1 while the overlay is wanted
  };
  const { phase, armed, shell, scale, ring, orbX, orbY, red, lockShut, level, card, presence } = values;
  const dictation = useDictation(level);
  const [mounted, setMounted] = useState(false);
  const [mode, setMode] = useState<WalkieMode>('off');
  const [struck, setStruck] = useState(false);
  const [turnShown, setTurnShown] = useState(0);
  const [reply, setReply] = useState<Utterance | null>(null);
  const [reading, setReading] = useState(false);
  const turns = useRef(0);
  const session = useRef<Session | null>(null);
  const mountTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const skeletonTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const resultTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const landed = useRef(true); // the shell is a circle again
  const faded = useRef(true); // the overlay is not on its way out
  const lang = useRef(dictation.lang); // the language of the recording, for steps that outlive a render

  const busy = () => session.current != null && !session.current.done;
  const recording = () => busy() && !session.current?.released;
  const clearWaits = () => {
    if (skeletonTimer.current) clearTimeout(skeletonTimer.current);
    if (resultTimer.current) clearTimeout(resultTimer.current);
    skeletonTimer.current = resultTimer.current = null;
  };
  const clearMount = () => {
    if (mountTimer.current) clearTimeout(mountTimer.current);
    mountTimer.current = null;
  };
  /** The overlay goes once it and the shell have landed and no hold is using it; a new one may have begun meanwhile. */
  const unmountIfIdle = () => {
    if (!landed.current || !faded.current || busy()) return;
    setMounted(false);
    setMode('off');
    setReply(null);
    setReading(false);
    // Out of sight, ready for the next hold.
    card.set(0);
    presence.set(1);
  };
  const onLanded = () => { landed.current = true; unmountIfIdle(); };
  const onFaded = () => { faded.current = true; unmountIfIdle(); };
  const fadeOut = () => {
    faded.current = false;
    presence.set(withMomentum(0, fabSpring.back, { done: finished => { 'worklet'; if (finished) scheduleOnRN(onFaded); } }));
  };
  const collapse = () => {
    'worklet';
    shell.set(withMomentum(0, fabSpring.back, {
      delayMs: WALKIE.collapseMs,
      done: finished => { 'worklet'; if (finished) scheduleOnRN(onLanded); },
    }));
  };
  /** Everything the finger moved goes home. */
  const settle = () => {
    armed.set(false);
    scale.set(withMomentum(1, fabSpring.press));
    ring.set(withMomentum(0, fabSpring.ring));
    orbX.set(withMomentum(0, fabSpring.drag));
    orbY.set(withMomentum(0, fabSpring.drag));
    red.set(withMomentum(0, fabSpring.drag));
  };
  /**
   * Moves the phase from JS. Read and written in one step on the UI thread: from JS a new hold could land between the
   * two and be overwritten, and its finger lifting would then mean nothing while the microphone stays open.
   */
  const step = (from: Phase | null, ...events: FabEvent[]) => scheduleOnUI(() => {
    'worklet';
    let p = phase.get();
    if (from != null && p !== from) return;
    for (const e of events) p = nextPhase(p, e);
    phase.set(p);
  });
  const stopVisuals = () => {
    step(null, 'abort');
    settle();
    landed.current = false;
    collapse();
  };

  const say = (s: Session, message: string) => {
    if (s.told) return;
    s.told = true;
    showToast(message);
  };
  const end = (s: Session) => {
    s.done = true;
    clearWaits();
    // Once let go, the words no longer leave with the shell.
    if (s.released) fadeOut();
    setMode('done');
    setStruck(false);
    unmountIfIdle();
  };

  const show = (s: Session, said: Said) => {
    if (s.turn !== turns.current || s.done) return;
    s.shown = true;
    step(PHASE.think, 'ready');
    setReply({ text: said.text, sure: said.sure, lang: lang.current });
    setMode('reply');
    haptic.tick();
  };

  const deliver = async (s: Session) => {
    // A recogniser that cannot even stop must not leave the hold open and silent.
    const said = await dictation.finish().catch(() => null);
    if (s.turn !== turns.current || s.done) return;
    const { now, settings } = useStore.getState();
    if (!said || saidNothing(said.text, lang.current, { now, tz: settings.timeZone })) {
      // Only `think` is ours to close: a new hold may already have the button.
      step(PHASE.think, 'ready', 'close');
      end(s);
      if (said && s.early) recordVoiceError('released_while_starting');
      say(s, said ? NOT_HEARD : DICTATION_PROBLEM.failed);
      return;
    }
    const elapsed = Date.now() - s.releasedAt;
    // In before the rows were due: they never appear.
    if (elapsed <= WALKIE.rowsMs && skeletonTimer.current) clearTimeout(skeletonTimer.current);
    const wait = resolveWaitMs(elapsed);
    if (wait > 0) resultTimer.current = setTimeout(() => show(s, said), wait);
    else show(s, said);
  };

  const opened = (s: Session, problem: DictationProblem | null) => {
    if (s.turn !== turns.current) return; // a newer hold owns the microphone
    s.open = true;
    if (!problem) {
      // The permission dialog and leaving the app cancel first; say why once start() has had its own say.
      if (s.dropped === 'system') say(s, DICTATION_PROBLEM.interrupted);
      else if (!s.dropped && s.released) void deliver(s);
      return;
    }
    if (s.done && s.dropped !== 'system') return;
    if (!s.done) stopVisuals();
    end(s);
    if (problem === 'no_pack' && !s.dropped && onNoVoice) { s.told = true; onNoVoice(); return; }
    if (!s.dropped) haptic.warn();
    say(s, DICTATION_PROBLEM[problem]);
  };

  /** The finger went down: the overlay is built hidden, so the commit has nothing to build and a tap never pays for it. */
  const down = () => {
    clearMount();
    mountTimer.current = setTimeout(() => { mountTimer.current = null; setMounted(true); }, WALKIE.mountMs);
  };
  /** The finger left without a hold. */
  const lifted = () => {
    clearMount();
    unmountIfIdle();
  };

  const commit = (handsFree = false) => {
    clearMount();
    turns.current += 1;
    clearWaits();
    const s: Session = { turn: turns.current, open: false, released: false, early: false, releasedAt: 0, shown: false, dropped: null, done: false, told: false };
    session.current = s;
    landed.current = false;
    faded.current = true;
    // From a card it replaces, the look springs back. Set to 0 it would drop the scrim before the shell has opened.
    card.set(withMomentum(0, fabSpring.card));
    presence.set(withMomentum(1, fabSpring.shell));
    setReply(null);
    setReading(false);
    haptic.commit();
    setMounted(true);
    setMode(handsFree ? 'lock' : 'live');
    setStruck(false);
    setTurnShown(s.turn);
    void dictation.start().then(problem => opened(s, problem));
  };

  /** Let go in place, or Send: the words are wanted. */
  const release = () => {
    const s = session.current;
    if (!s || s.done || s.released) return;
    s.released = true;
    s.early = !s.open;
    s.releasedAt = Date.now();
    haptic.tap();
    setMode('think');
    skeletonTimer.current = setTimeout(() => setReading(true), WALKIE.rowsMs);
    if (s.open) void deliver(s);
  };
  const send = () => {
    step(PHASE.lock, 'send');
    landed.current = false;
    collapse();
    card.set(withMomentum(1, fabSpring.card));
    release();
  };

  /** Slid away, ×, or back: the person drops the words. */
  const cancel = () => {
    const s = session.current;
    if (!s || s.done) return;
    s.dropped = 'user';
    haptic.warn();
    dictation.cancel();
    say(s, CANCELLED);
    end(s);
  };
  const cancelButton = () => { stopVisuals(); cancel(); };

  /** The app left, or the system took the touch: never a send. */
  const interrupted = () => {
    const s = session.current;
    if (!s || s.done || s.released) return;
    s.dropped = 'system';
    dictation.cancel();
    if (s.open) say(s, DICTATION_PROBLEM.interrupted);
    end(s);
  };

  const leftApp = () => {
    clearMount();
    const s = session.current;
    if (s && !s.done && !s.released) { stopVisuals(); interrupted(); return; }
    if (phase.get() === PHASE.arm) {
      step(PHASE.arm, 'abort');
      settle();
      unmountIfIdle();
    }
  };

  /** The recogniser gave up after listening began (no language pack, microphone taken). */
  const gaveUp = (p: DictationProblem) => {
    const s = session.current;
    if (!s || s.done || s.released) return; // already finishing: what was heard still counts
    s.dropped = 'user';
    haptic.warn();
    dictation.cancel();
    say(s, DICTATION_PROBLEM[p]);
    stopVisuals();
    end(s);
  };

  const armedChanged = (a: boolean) => {
    setStruck(a);
    if (a) haptic.arm();
  };
  const locked = () => {
    setMode('lock');
    setStruck(false);
    haptic.snap();
  };

  /** Screen readers: talk without holding. Send and × are buttons. */
  const talkHandsFree = () => {
    if (Platform.OS === 'web' || !onNoVoice || recording()) return;
    const p = phase.get();
    if (p !== PHASE.idle && p !== PHASE.think && p !== PHASE.reply) return;
    step(p, 'down', 'hold', 'lock');
    settle();
    lockShut.set(withMomentum(1, fabSpring.lock));
    shell.set(withMomentum(1, fabSpring.shell));
    commit(true);
  };

  /**
   * A tap, the scrim, back or the card itself. Before the card is up it says nothing was saved; after, it just goes.
   * `buzz` is false where the control that asked has buzzed already, or nothing was pressed.
   */
  const closeCard = (buzz = true) => {
    const s = session.current;
    if (!s || s.done) return;
    turns.current += 1;
    step(null, 'close');
    if (!s.shown) { haptic.warn(); say(s, CANCELLED); }
    else if (buzz) haptic.tap();
    end(s);
  };

  const listening = mode === 'live' || mode === 'lock';
  const answering = mode === 'think' || mode === 'reply';
  // Both listeners outlive renders, so they call through a ref to the latest functions.
  const latest = useRef({ leftApp, cancelButton, closeCard, cancel: dictation.cancel });
  useEffect(() => {
    latest.current = { leftApp, cancelButton, closeCard, cancel: dictation.cancel };
    lang.current = dictation.lang;
  });
  useEffect(() => {
    const sub = AppState.addEventListener('change', state => { if (state === 'background' || state === 'inactive') latest.current.leftApp(); });
    return () => {
      sub.remove();
      clearMount();
      clearWaits();
      if (busy()) latest.current.cancel();
      turns.current += 1;
    };
  }, []);
  useEffect(() => {
    if (!(listening || answering) || Platform.OS === 'web') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (listening) latest.current.cancelButton(); else latest.current.closeCard();
      return true;
    });
    return () => sub.remove();
  }, [listening, answering]);
  useEffect(() => { if (dictation.problem) gaveUp(dictation.problem.kind); }, [dictation.problem]); // eslint-disable-line react-hooks/exhaustive-deps

  return {
    values, mounted, mode, listening, answering, armed: struck, turn: turnShown, reply, reading,
    heard: dictation.heard, capped: dictation.capped, lang: dictation.lang,
    collapse, down, lifted, commit, release, send, cancel, cancelButton, interrupted, armedChanged, locked, talkHandsFree, closeCard,
  };
}
