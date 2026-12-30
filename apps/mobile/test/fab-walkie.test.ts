/**
 * Hold to talk, driven through the real gesture callbacks: nothing is recorded before the hold commits, nothing is
 * sent unless the person let go in place or pressed Send, and every way of not recording says why, once. Sent words
 * become a card, and nothing is written until it is approved.
 */
import { act, createElement, useSyncExternalStore } from 'react';
import type { ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { EPOCH, flushFrames, withMounted, world } from './perf/setup';

type Said = { text: string; sure: boolean };
type Problem = 'asked' | 'denied' | 'no_pack' | 'busy' | null;
type Pan = Record<'onBegin' | 'onActivate' | 'onUpdate' | 'onFinalize', (e?: unknown) => void>;

/** A microphone the test opens, answers and closes itself. */
function microphone() {
  let state = { heard: '', capped: false, problem: null as null | { kind: string; seq: number } };
  const subs = new Set<() => void>();
  const openings: ((p: Problem) => void)[] = [];
  const endings: ((s: Said) => void)[] = [];
  const mic = {
    start: vi.fn(() => new Promise<Problem>(r => { openings.push(r); })),
    finish: vi.fn(() => new Promise<Said>(r => { endings.push(r); })),
    cancel: vi.fn(),
    set(patch: Partial<typeof state>) { state = { ...state, ...patch }; subs.forEach(f => f()); },
    opening: (p: Problem = null, i = openings.length - 1) => act(async () => { openings[i]!(p); }),
    ending: (text: string, i = endings.length - 1) => act(async () => { endings[i]!({ text, sure: true }); }),
    useDictation() {
      const s = useSyncExternalStore(f => { subs.add(f); return () => subs.delete(f); }, () => state);
      return { ...s, lang: 'en', start: mic.start, finish: mic.finish, cancel: mic.cancel };
    },
  };
  return mic;
}

interface Phone {
  tree: ReactTestRenderer;
  mic: ReturnType<typeof microphone>;
  /** The words on the card, or null while there is no card. */
  card(): string | null;
  store: Awaited<ReturnType<typeof world>>['useStore'];
  navigated: unknown[];
  undo(): Promise<void>;
  noVoice: ReturnType<typeof vi.fn>;
  toasts: string[];
  buzz: Record<'commit' | 'arm' | 'snap' | 'tap' | 'warn' | 'firm' | 'tick', ReturnType<typeof vi.fn>>;
  touch(): Promise<void>;
  hold(): Promise<void>;
  drag(x: number, y?: number): Promise<void>;
  lift(canceled?: boolean): Promise<void>;
  tap(): Promise<void>;
  press(label: string): Promise<void>;
  action(name: string): Promise<void>;
  wait(ms: number): Promise<void>;
  app(state: string): Promise<void>;
  back(): Promise<void>;
  has(label: string): boolean;
  text(): string;
}

async function phone(run: (p: Phone) => Promise<void>, { talk = true } = {}) {
  vi.resetModules();
  const mic = microphone();
  let pan: Pan | undefined;
  let tapConfig: { onActivate(): void } | undefined;
  vi.doMock('@/voice/dictation', () => ({ useDictation: mic.useDictation, DICTATION_PROBLEM: { asked: 'asked', denied: 'denied', no_pack: 'no_pack', busy: 'busy', interrupted: 'interrupted' } }));
  vi.doMock('react-native-gesture-handler', async () => ({
    ...(await import('./perf/stubs')).auto({
      GestureDetector: ({ children }: { children: unknown }) => children,
      usePanGesture: (c: Pan) => { pan = c; return {}; },
      useTapGesture: (c: { onActivate(): void }) => { tapConfig = c; return {}; },
      useCompetingGestures: () => ({}),
    }),
  }));
  const { useStore } = await world();
  const { AppState, BackHandler } = await import('react-native');
  const listeners = new Set<(s: string) => void>();
  const backs = new Set<() => boolean>();
  vi.spyOn(AppState, 'addEventListener').mockImplementation(((_: string, f: (s: string) => void) => { listeners.add(f); return { remove: () => listeners.delete(f) }; }) as never);
  vi.spyOn(BackHandler, 'addEventListener').mockImplementation(((_: string, f: () => boolean) => { backs.add(f); return { remove: () => backs.delete(f) }; }) as never);
  const { haptic } = await import('@/design/motion');
  const buzz = Object.fromEntries((['commit', 'arm', 'snap', 'tap', 'warn', 'firm', 'tick'] as const).map(k => [k, vi.spyOn(haptic, k).mockImplementation(() => undefined)])) as unknown as Phone['buzz'];
  const toasts: string[] = [];
  let undo: (() => void) | undefined;
  useStore.setState(useStore.getInitialState(), true);
  useStore.setState(s => ({
    onboarded: true, storage: 'encrypted', dataLoaded: true, clockMode: 'device', now: Date.parse(EPOCH), tasks: [], events: [],
    settings: { ...s.settings, timeZone: 'Europe/Rome' }, showToast: (m: string, u?: () => void) => { toasts.push(m); undo = u; },
  }));
  const { router } = await import('expo-router');
  const navigated: unknown[] = [];
  vi.spyOn(router, 'push').mockImplementation(h => { navigated.push(h); });
  const noVoice = vi.fn();
  const { FabMenu } = await import('@/components/fab-menu');
  const actions = [{ key: 'task', title: 'Add a task', subtitle: 'Type it', icon: 'plus', primary: true, onPress() {} }];
  await withMounted(createElement(FabMenu, { actions, onNoVoice: talk ? noVoice : undefined }), async tree => {
    const go = (f: () => void) => act(async () => { f(); });
    const nodes = (label: string) => tree.root.findAll(n => typeof n.type === 'string' && n.props.accessibilityLabel === label);
    const p: Phone = {
      tree, mic, noVoice, toasts, buzz, store: useStore, navigated,
      card: () => (nodes('What you said')[0]?.props.value as string | undefined) ?? null,
      undo: () => go(() => undo?.()),
      touch: () => go(() => pan!.onBegin()),
      hold: () => go(() => { pan!.onBegin(); vi.advanceTimersByTime(260); pan!.onActivate(); }),
      drag: (x, y = 0) => go(() => pan!.onUpdate({ translationX: x, translationY: y })),
      lift: (canceled = false) => go(() => pan!.onFinalize({ canceled, velocityX: 0, velocityY: 0 })),
      tap: () => go(() => { pan!.onBegin(); tapConfig!.onActivate(); pan!.onFinalize({ canceled: true }); }),
      // The native control where there is one, so its own haptic runs; else the component that takes the label.
      press: label => go(() => {
        const node = nodes(label)[0] ?? tree.root.findAll(n => n.props.label === label && typeof n.props.onPress === 'function')[0];
        (node!.props.onPress as (e: unknown) => void)({ nativeEvent: {} });
      }),
      // The button itself, whichever name it goes by at the time.
      action: actionName => go(() => ([...nodes('Open quick actions'), ...nodes('Close')].find(n => n.props.onAccessibilityAction)!.props.onAccessibilityAction as (e: unknown) => void)({ nativeEvent: { actionName } })),
      wait: ms => go(() => { vi.advanceTimersByTime(ms); }),
      app: state => go(() => listeners.forEach(f => f(state))),
      back: () => go(() => { backs.forEach(f => f()); }),
      has: label => nodes(label).length > 0,
      text: () => tree.root.findAll(n => (n.type as unknown) === 'Text' || (n.type as unknown) === 'Animated.Text').map(n => n.children.filter((c): c is string => typeof c === 'string').join('')).join(' | '),
    };
    await run(p);
  });
}

const NOT_HEARD = 'Didn’t catch that. Nothing saved.';
const CANCELLED = 'Cancelled. Nothing saved.';
const READING = 'Reading what you said';
const SAID = 'buy milk tomorrow at 10:00';

/** Hold, let go, and have the recogniser answer at once; the card comes when the rows would have. */
async function reply(p: Phone, text = SAID) {
  await p.hold();
  await p.mic.opening();
  await p.lift();
  await p.mic.ending(text);
  await p.wait(260);
  await flushFrames();
}

describe('tap', () => {
  it('opens the dial without touching the microphone', async () => {
    await phone(async p => {
      await p.tap();
      expect(p.has('Add a task. Type it')).toBe(true);
      expect(p.mic.start).not.toHaveBeenCalled();
    });
  });

  it.each([false, true])('never opens the microphone when the finger leaves before the hold (system cancel: %s)', async canceled => {
    await phone(async p => {
      await p.touch();
      await p.wait(150);
      await p.lift(canceled);
      await p.wait(500);
      expect(p.mic.start).not.toHaveBeenCalled();
      expect(p.buzz.commit).not.toHaveBeenCalled();
      expect(p.toasts).toEqual([]);
    });
  });

  it('holding does nothing where talking is not offered', async () => {
    await phone(async p => {
      await p.hold();
      await p.action('talk');
      await p.lift();
      expect(p.mic.start).not.toHaveBeenCalled();
    }, { talk: false });
  });
});

describe('hold and release', () => {
  it('starts once, buzzes once and shows the words on a card on release', async () => {
    await phone(async p => {
      await p.hold();
      expect(p.mic.start).toHaveBeenCalledTimes(1);
      expect(p.buzz.commit).toHaveBeenCalledTimes(1);
      expect(p.text()).toContain('Slide left to cancel · up to lock');
      expect(p.text()).toContain('Listening…');
      await p.mic.opening();
      await act(async () => { p.mic.set({ heard: 'call Marco tomorrow' }); });
      await p.wait(45);
      await p.wait(45);
      await p.wait(45);
      expect(p.text()).toContain('call Marco tomorrow');
      await p.lift();
      await p.mic.ending('call Marco tomorrow');
      await p.wait(260);
      expect(p.card()).toBe('call Marco tomorrow');
      expect(p.toasts).toEqual([]);
      expect(p.buzz.tap).toHaveBeenCalledTimes(1);
    });
  });

  it('still shows the card when released while the microphone was opening', async () => {
    await phone(async p => {
      await p.hold();
      await p.lift();
      expect(p.mic.finish).not.toHaveBeenCalled();
      await p.mic.opening();
      await p.mic.ending('buy milk');
      await p.wait(260);
      expect(p.card()).toBe('buy milk');
    });
  });

  it('says once that nothing was heard', async () => {
    await phone(async p => {
      await p.hold();
      await p.lift();
      await p.mic.opening();
      await p.mic.ending('');
      expect(p.toasts).toEqual([NOT_HEARD]);
      expect(p.card()).toBeNull();
      const { useVoiceDiagnostics } = await import('@/voice/diagnostics');
      expect(useVoiceDiagnostics.getState().lastError).toBe('released_while_starting');
    });
  });

  it('drops the late answer of an older turn after a new hold while thinking', async () => {
    await phone(async p => {
      await p.hold();
      await p.mic.opening();
      await p.lift();
      await p.hold();
      await p.mic.opening();
      await p.mic.ending('old words', 0);
      await p.wait(1000);
      expect(p.card()).toBeNull();
      await p.lift();
      await p.mic.ending('new words');
      await p.wait(260);
      expect(p.card()).toBe('new words');
    });
  });

  it('closes on a tap while the words are still being read', async () => {
    await phone(async p => {
      await p.hold();
      await p.mic.opening();
      await p.lift();
      await p.tap();
      await p.mic.ending('call Marco');
      await p.wait(1000);
      expect(p.card()).toBeNull();
      expect(p.toasts).toEqual([CANCELLED]);
      expect(p.has('Add a task. Type it')).toBe(false);
    });
  });
});

describe('slide', () => {
  it('arms once, holds through jitter and cancels on release', async () => {
    await phone(async p => {
      await p.hold();
      await p.mic.opening();
      for (const x of [-60, -101, -99, -100, -95, -102]) await p.drag(x);
      expect(p.buzz.arm).toHaveBeenCalledTimes(1);
      expect(p.text()).toContain('Let go to cancel');
      await p.lift();
      expect(p.mic.cancel).toHaveBeenCalled();
      expect(p.mic.finish).not.toHaveBeenCalled();
      expect(p.card()).toBeNull();
      expect(p.toasts).toEqual([CANCELLED]);
      expect(p.buzz.warn).toHaveBeenCalledTimes(1);
    });
  });

  it('disarms when slid back, and then shows the card', async () => {
    await phone(async p => {
      await p.hold();
      await p.mic.opening();
      await p.drag(-110);
      await p.drag(-40);
      expect(p.text()).not.toContain('Let go to cancel');
      await p.lift();
      await p.mic.ending('call Marco');
      await p.wait(260);
      expect(p.card()).toBe('call Marco');
    });
  });

  it('locks on a drag up, and the finger lifting does not send; Send does', async () => {
    await phone(async p => {
      await p.hold();
      await p.mic.opening();
      await p.drag(0, -75);
      await p.drag(-120, 0);
      await p.lift();
      expect(p.buzz.snap).toHaveBeenCalledTimes(1);
      expect(p.buzz.arm).not.toHaveBeenCalled();
      expect(p.mic.finish).not.toHaveBeenCalled();
      expect(p.text()).toContain('Tap send to add');
      await p.press('Send');
      await p.mic.ending('call Marco');
      await p.wait(260);
      expect(p.card()).toBe('call Marco');
      expect(p.has('Send')).toBe(false);
    });
  });

  it.each(['×', 'back'])('drops the words with %s after locking', async how => {
    await phone(async p => {
      await p.hold();
      await p.mic.opening();
      await p.drag(0, -75);
      await p.lift();
      if (how === '×') await p.press('Cancel recording'); else await p.back();
      expect(p.mic.cancel).toHaveBeenCalled();
      expect(p.mic.finish).not.toHaveBeenCalled();
      expect(p.toasts).toEqual([CANCELLED]);
      expect(p.has('Send')).toBe(false);
    });
  });
});

describe('not recording says why, once', () => {
  it('never sends after a system cancel', async () => {
    await phone(async p => {
      await p.hold();
      await p.mic.opening();
      await p.lift(true);
      expect(p.mic.cancel).toHaveBeenCalled();
      expect(p.mic.finish).not.toHaveBeenCalled();
      expect(p.card()).toBeNull();
      expect(p.toasts).toEqual(['interrupted']);
    });
  });

  it.each(['live', 'lock'])('cancels when the app is left while %s', async how => {
    await phone(async p => {
      await p.hold();
      await p.mic.opening();
      if (how === 'lock') await p.drag(0, -75);
      await p.app('background');
      await p.lift();
      expect(p.mic.cancel).toHaveBeenCalled();
      expect(p.mic.finish).not.toHaveBeenCalled();
      expect(p.toasts).toEqual(['interrupted']);
      expect(p.has('Send')).toBe(false);
    });
  });

  it('stays quiet when the app is left before the hold, and the hold never takes', async () => {
    await phone(async p => {
      await p.touch();
      await p.app('inactive');
      await p.wait(400);
      expect(p.mic.start).not.toHaveBeenCalled();
    });
  });

  it.each(['asked', 'denied'] as const)('shows “%s” even though the dialog cancelled the touch and left the app', async problem => {
    await phone(async p => {
      await p.hold();
      await p.lift(true);
      await p.app('background');
      expect(p.toasts).toEqual([]);
      await p.mic.opening(problem);
      expect(p.toasts).toEqual([problem]);
    });
  });

  it.each(['asked', 'denied', 'busy'] as const)('says %s while the finger is still down, and release adds nothing', async problem => {
    await phone(async p => {
      await p.hold();
      await p.mic.opening(problem);
      await p.lift();
      expect(p.toasts).toEqual([problem]);
      expect(p.mic.finish).not.toHaveBeenCalled();
    });
  });

  it('hands no pack to onNoVoice, which has its own message', async () => {
    await phone(async p => {
      await p.hold();
      await p.lift();
      await p.mic.opening('no_pack');
      expect(p.noVoice).toHaveBeenCalledTimes(1);
      expect(p.toasts).toEqual([]);
    });
  });

  it('stops with one message when the microphone is taken mid-hold', async () => {
    await phone(async p => {
      await p.hold();
      await p.mic.opening();
      await act(async () => { p.mic.set({ problem: { kind: 'busy', seq: 1 } }); });
      await p.lift();
      expect(p.toasts).toEqual(['busy']);
      expect(p.buzz.warn).toHaveBeenCalledTimes(1);
      expect(p.mic.finish).not.toHaveBeenCalled();
    });
  });
});

describe('hands-free and the cap', () => {
  it('goes straight to lock with Send and Cancel', async () => {
    await phone(async p => {
      await p.action('talk');
      expect(p.mic.start).toHaveBeenCalledTimes(1);
      expect(p.has('Send')).toBe(true);
      expect(p.has('Cancel recording')).toBe(true);
      await p.action('talk');
      expect(p.mic.start).toHaveBeenCalledTimes(1);
      await p.mic.opening();
      await p.press('Send');
      await p.mic.ending('call Marco');
      await p.wait(260);
      expect(p.card()).toBe('call Marco');
    });
  });

  it('changes the hint at the cap and sends nothing by itself', async () => {
    await phone(async p => {
      await p.hold();
      await p.mic.opening();
      await act(async () => { p.mic.set({ capped: true }); });
      expect(p.text()).toContain('30 seconds is the most. Let go to add.');
      await p.drag(0, -75);
      expect(p.text()).toContain('30 seconds is the most. Tap send to add.');
      await p.wait(10_000);
      expect(p.mic.finish).not.toHaveBeenCalled();
      expect(p.card()).toBeNull();
    });
  });

  it('cancels the microphone when it unmounts', async () => {
    let cancel: ReturnType<typeof vi.fn> | undefined;
    await phone(async p => {
      await p.hold();
      await p.mic.opening();
      cancel = p.mic.cancel;
    });
    expect(cancel).toHaveBeenCalled();
  });
});

describe('the words become the card', () => {
  it('shows the task with its time on release and writes nothing', async () => {
    await phone(async p => {
      await reply(p);
      expect(p.card()).toBe(SAID);
      expect(p.text()).toContain('1 change ready');
      expect(p.text()).toContain('Task · Tomorrow 10:00–10:30');
      expect(p.text()).not.toContain('Slide left to cancel');
      expect(p.has('Close')).toBe(true);
      expect(p.buzz.tick).toHaveBeenCalledTimes(1);
      expect(p.store.getState().tasks).toEqual([]);
      expect(p.store.getState().recommendations).toEqual([]);
      expect(p.toasts).toEqual([]);
    });
  });

  it('shows no rows for a result that is in at once, and waits only until they would have opened', async () => {
    await phone(async p => {
      await p.hold();
      await p.mic.opening();
      await p.lift();
      await p.mic.ending(SAID);
      await p.wait(259);
      expect(p.card()).toBeNull();
      expect(p.text()).not.toContain(READING);
      await p.wait(1);
      expect(p.card()).toBe(SAID);
      expect(p.text()).not.toContain(READING);
    });
  });

  it('keeps the rows up for a moment when the result is a little late', async () => {
    await phone(async p => {
      await p.hold();
      await p.mic.opening();
      await p.lift();
      await p.wait(260);
      expect(p.text()).toContain(READING);
      await p.wait(40);
      await p.mic.ending(SAID);
      await p.wait(159);
      expect(p.card()).toBeNull();
      await p.wait(1);
      expect(p.card()).toBe(SAID);
      expect(p.text()).not.toContain(READING);
    });
  });

  it('adds no wait to a slow result', async () => {
    await phone(async p => {
      await p.hold();
      await p.mic.opening();
      await p.lift();
      await p.wait(3000);
      expect(p.text()).toContain(READING);
      expect(p.card()).toBeNull();
      await p.mic.ending(SAID);
      expect(p.card()).toBe(SAID);
    });
  });

  it('adds once on Approve, undoes exactly, then closes', async () => {
    await phone(async p => {
      await reply(p);
      await p.press('Add task');
      await p.press('Add task');
      expect(p.store.getState().tasks).toHaveLength(1);
      await p.undo();
      expect(p.store.getState().tasks).toEqual([]);
      await p.wait(600);
      expect(p.card()).toBeNull();
      expect(p.has('Close')).toBe(false);
      expect(p.buzz.warn).not.toHaveBeenCalled();
    });
  });

  it.each(['Decline', 'the scrim', 'back', 'the button', 'the screen reader action'])('closes with %s: one buzz, no message, nothing written', async how => {
    await phone(async p => {
      await reply(p);
      const taps = p.buzz.tap.mock.calls.length;
      if (how === 'Decline') await p.press('Decline');
      else if (how === 'the scrim') await p.press('Close');
      else if (how === 'back') await p.back();
      else if (how === 'the button') await p.tap();
      else await p.action('activate');
      expect(p.card()).toBeNull();
      expect(p.has('Close')).toBe(false);
      expect(p.has('Add a task. Type it')).toBe(false);
      expect(p.buzz.tap.mock.calls.length).toBeLessThanOrEqual(taps + 1);
      expect(p.buzz.warn).not.toHaveBeenCalled();
      expect(p.toasts).toEqual([]);
      expect(p.store.getState().tasks).toEqual([]);
    });
  });

  it.each(['the scrim', 'back'])('says nothing was saved when closed with %s while the words are read', async how => {
    await phone(async p => {
      await p.hold();
      await p.mic.opening();
      await p.lift();
      await p.mic.ending(SAID);
      if (how === 'the scrim') await p.press('Close'); else await p.back();
      await p.wait(1000);
      expect(p.card()).toBeNull();
      expect(p.toasts).toEqual([CANCELLED]);
    });
  });

  it('replaces the card with a new hold, saving nothing', async () => {
    await phone(async p => {
      await reply(p);
      await p.hold();
      expect(p.card()).toBeNull();
      expect(p.text()).toContain('Slide left to cancel');
      await p.mic.opening();
      await p.lift();
      await p.mic.ending('call Marco');
      await p.wait(260);
      expect(p.card()).toBe('call Marco');
      expect(p.store.getState().tasks).toEqual([]);
      expect(p.toasts).toEqual([]);
    });
  });

  it('replaces the card from the screen reader action too', async () => {
    await phone(async p => {
      await reply(p);
      // The button closes the card now, and says so.
      expect(p.has('Open quick actions')).toBe(false);
      await p.action('talk');
      expect(p.has('Open quick actions')).toBe(true);
      expect(p.card()).toBeNull();
      expect(p.has('Send')).toBe(true);
    });
  });

  it.each(['', 'add', '...'])('says once that nothing was heard for “%s”, with no card', async words => {
    await phone(async p => {
      await reply(p, words);
      expect(p.card()).toBeNull();
      expect(p.toasts).toEqual([NOT_HEARD]);
      expect(p.has('Close')).toBe(false);
    });
  });

  it('keeps the card when the app is left', async () => {
    await phone(async p => {
      await reply(p);
      await p.app('background');
      expect(p.card()).toBe(SAID);
      expect(p.toasts).toEqual([]);
    });
  });

  it('opens capture with the words on Adjust, and closes', async () => {
    await phone(async p => {
      await reply(p);
      await p.press('Adjust');
      expect(p.navigated).toEqual([{ pathname: '/capture', params: { title: 'Buy milk tomorrow at 10:00' } }]);
      expect(p.card()).toBeNull();
      expect(p.store.getState().tasks).toEqual([]);
    });
  });
});
