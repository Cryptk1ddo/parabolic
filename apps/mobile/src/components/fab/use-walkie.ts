/**
 * The JS side of a hold (docs/PLAN_FAB.md): the dictation session, its turn number, timers, toasts, leaving the app
 * and the back button. The gesture in `fab-menu.tsx` moves the shared values; every step that needs JS lands here.
 */
import { useEffect, useRef, useState } from 'react';
import { AppState, BackHandler, Platform } from 'react-native';
import { useSharedValue } from 'react-native-reanimated';
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets';
import { withMomentum } from '@/design/momentum';
import { fabSpring, haptic } from '@/design/motion';
import { PHASE, WALKIE, dictatedTitle, nextPhase, type FabEvent, type Phase } from '@/state/fab-hold';
import { useStore } from '@/state/store';
import { recordVoiceError } from '@/voice/diagnostics';
import { DICTATION_PROBLEM, useDictation, type DictationProblem, type Said } from '@/voice/dictation';

const NOT_HEARD = 'Didn’t catch that. Nothing saved.';
const CANCELLED = 'Cancelled. Nothing saved.';

/** One hold, from the commit until its words are handed over or dropped. */
interface Session {
  turn: number;
  /** `start()` has answered. */
  open: boolean;
  /** Let go (or sent): the words are wanted. `early` if that was before the microphone had opened. */
  released: boolean;
  early: boolean;
  /** Who dropped the words: the person, or something that took the app or the touch away. */
  dropped: 'user' | 'system' | null;
  done: boolean;
  /** One message per hold: a second would replace the first. */
  told: boolean;
}

export type WalkieMode = 'off' | 'live' | 'lock' | 'done';

export function useWalkie(onDictated?: (said: Said) => void, onNoVoice?: () => void) {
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
  };
  const { phase, armed, shell, scale, ring, orbX, orbY, red, lockShut, level } = values;
  const dictation = useDictation(level);
  const [mounted, setMounted] = useState(false);
  const [mode, setMode] = useState<WalkieMode>('off');
  const [struck, setStruck] = useState(false);
  const [turnShown, setTurnShown] = useState(0);
  const turns = useRef(0);
  const session = useRef<Session | null>(null);
  const mountTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const landed = useRef(true); // the shell is a circle again

  const busy = () => session.current != null && !session.current.done;
  const clearMount = () => {
    if (mountTimer.current) clearTimeout(mountTimer.current);
    mountTimer.current = null;
  };
  /** The overlay goes once the shell has landed and no hold is using it; a new one may have begun meanwhile. */
  const unmountIfIdle = () => {
    if (!landed.current || busy()) return;
    setMounted(false);
    setMode('off');
  };
  const onLanded = () => { landed.current = true; unmountIfIdle(); };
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
    setMode('done');
    setStruck(false);
    unmountIfIdle();
  };

  const deliver = async (s: Session) => {
    // A recogniser that cannot even stop must not leave the hold open and silent.
    const said = await dictation.finish().catch(() => null);
    if (s.turn !== turns.current) return;
    // Only `think` is ours to close: a new hold may already have the button.
    step(PHASE.think, 'ready', 'close');
    end(s);
    if (!said) { say(s, DICTATION_PROBLEM.failed); return; }
    if (dictatedTitle(said.text)) { onDictated?.(said); return; }
    if (s.early) recordVoiceError('released_while_starting');
    say(s, NOT_HEARD);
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
    const s: Session = { turn: turns.current, open: false, released: false, early: false, dropped: null, done: false, told: false };
    session.current = s;
    landed.current = false;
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
    haptic.tap();
    setMode('done');
    if (s.open) void deliver(s);
  };
  const send = () => {
    step(PHASE.lock, 'send');
    landed.current = false;
    collapse();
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
    if (Platform.OS === 'web' || !onDictated || busy()) return;
    const p = phase.get();
    if (p !== PHASE.idle && p !== PHASE.think && p !== PHASE.reply) return;
    step(p, 'down', 'hold', 'lock');
    settle();
    lockShut.set(withMomentum(1, fabSpring.lock));
    shell.set(withMomentum(1, fabSpring.shell));
    commit(true);
  };

  /** A tap while the words are still being read closes it; nothing was saved. */
  const closeCard = () => {
    const s = session.current;
    if (!s || s.done) return;
    turns.current += 1;
    haptic.warn();
    say(s, CANCELLED);
    end(s);
  };

  const listening = mode === 'live' || mode === 'lock';
  // Both listeners outlive renders, so they call through a ref to the latest functions.
  const latest = useRef({ leftApp, cancelButton, cancel: dictation.cancel });
  useEffect(() => { latest.current = { leftApp, cancelButton, cancel: dictation.cancel }; });
  useEffect(() => {
    const sub = AppState.addEventListener('change', state => { if (state === 'background' || state === 'inactive') latest.current.leftApp(); });
    return () => {
      sub.remove();
      clearMount();
      if (busy()) latest.current.cancel();
      turns.current += 1;
    };
  }, []);
  useEffect(() => {
    if (!listening || Platform.OS === 'web') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { latest.current.cancelButton(); return true; });
    return () => sub.remove();
  }, [listening]);
  useEffect(() => { if (dictation.problem) gaveUp(dictation.problem.kind); }, [dictation.problem]); // eslint-disable-line react-hooks/exhaustive-deps

  return {
    values, mounted, mode, listening, armed: struck, turn: turnShown,
    heard: dictation.heard, capped: dictation.capped, lang: dictation.lang,
    collapse, down, lifted, commit, release, send, cancel, cancelButton, interrupted, armedChanged, locked, talkHandsFree, closeCard,
  };
}
