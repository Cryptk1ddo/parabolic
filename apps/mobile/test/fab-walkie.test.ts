/**
 * Hold to talk, driven through the real gesture callbacks: nothing is recorded before the hold commits, nothing is
 * sent unless the person let go in place or pressed Send, and every way of not recording says why, once.
 */
import { act, createElement, useSyncExternalStore } from 'react';
import type { ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { withMounted, world } from './perf/setup';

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
  said: ReturnType<typeof vi.fn>;
  noVoice: ReturnType<typeof vi.fn>;
  toasts: string[];
  buzz: Record<'commit' | 'arm' | 'snap' | 'tap' | 'warn' | 'firm', ReturnType<typeof vi.fn>>;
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
  const buzz = Object.fromEntries((['commit', 'arm', 'snap', 'tap', 'warn', 'firm'] as const).map(k => [k, vi.spyOn(haptic, k).mockImplementation(() => undefined)])) as unknown as Phone['buzz'];
  const toasts: string[] = [];
  useStore.setState({ showToast: (m: string) => { toasts.push(m); } });
  const said = vi.fn();
  const noVoice = vi.fn();
  const { FabMenu } = await import('@/components/fab-menu');
  const actions = [{ key: 'task', title: 'Add a task', subtitle: 'Type it', icon: 'plus', primary: true, onPress() {} }];
  await withMounted(createElement(FabMenu, { actions, onDictated: talk ? said : undefined, onNoVoice: noVoice }), async tree => {
    const go = (f: () => void) => act(async () => { f(); });
    const nodes = (label: string) => tree.root.findAll(n => typeof n.type === 'string' && n.props.accessibilityLabel === label);
    const p: Phone = {
      tree, mic, said, noVoice, toasts, buzz,
      touch: () => go(() => pan!.onBegin()),
      hold: () => go(() => { pan!.onBegin(); vi.advanceTimersByTime(260); pan!.onActivate(); }),
      drag: (x, y = 0) => go(() => pan!.onUpdate({ translationX: x, translationY: y })),
      lift: (canceled = false) => go(() => pan!.onFinalize({ canceled, velocityX: 0, velocityY: 0 })),
      tap: () => go(() => { pan!.onBegin(); tapConfig!.onActivate(); pan!.onFinalize({ canceled: true }); }),
      press: label => go(() => (nodes(label)[0]!.props.onPress as (e: unknown) => void)({ nativeEvent: {} })),
      action: actionName => go(() => (nodes('Open quick actions')[0]!.props.onAccessibilityAction as (e: unknown) => void)({ nativeEvent: { actionName } })),
      wait: ms => go(() => { vi.advanceTimersByTime(ms); }),
      app: state => go(() => listeners.forEach(f => f(state))),
      back: () => go(() => { backs.forEach(f => f()); }),
      has: label => nodes(label).length > 0,
      text: () => tree.root.findAll(n => (n.type as unknown) === 'Text').map(n => n.children.filter((c): c is string => typeof c === 'string').join('')).join(' | '),
    };
    await run(p);
  });
}

const NOT_HEARD = 'Didn’t catch that. Nothing saved.';
const CANCELLED = 'Cancelled. Nothing saved.';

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

  it('holding does nothing without somewhere to put the words', async () => {
    await phone(async p => {
      await p.hold();
      await p.action('talk');
      await p.lift();
      expect(p.mic.start).not.toHaveBeenCalled();
    }, { talk: false });
  });
});

describe('hold and release', () => {
  it('starts once, buzzes once and sends the words on release', async () => {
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
      expect(p.said).toHaveBeenCalledWith({ text: 'call Marco tomorrow', sure: true });
      expect(p.toasts).toEqual([]);
      expect(p.buzz.tap).toHaveBeenCalledTimes(1);
    });
  });

  it('still sends when released while the microphone was opening', async () => {
    await phone(async p => {
      await p.hold();
      await p.lift();
      expect(p.mic.finish).not.toHaveBeenCalled();
      await p.mic.opening();
      await p.mic.ending('buy milk');
      expect(p.said).toHaveBeenCalledTimes(1);
    });
  });

  it('says once that nothing was heard', async () => {
    await phone(async p => {
      await p.hold();
      await p.lift();
      await p.mic.opening();
      await p.mic.ending('');
      expect(p.toasts).toEqual([NOT_HEARD]);
      expect(p.said).not.toHaveBeenCalled();
      const { useVoiceDiagnostics } = await import('@/voice/diagnostics');
      expect(useVoiceDiagnostics.getState().lastError).toBe('released_while_starting');
    });
  });

  it('drops the late answer of an older turn', async () => {
    await phone(async p => {
      await p.hold();
      await p.mic.opening();
      await p.lift();
      await p.hold();
      await p.mic.opening();
      await p.mic.ending('old words', 0);
      expect(p.said).not.toHaveBeenCalled();
      await p.lift();
      await p.mic.ending('new words');
      expect(p.said).toHaveBeenCalledTimes(1);
      expect(p.said).toHaveBeenCalledWith({ text: 'new words', sure: true });
    });
  });

  it('closes on a tap while the words are still being read', async () => {
    await phone(async p => {
      await p.hold();
      await p.mic.opening();
      await p.lift();
      await p.tap();
      await p.mic.ending('call Marco');
      expect(p.said).not.toHaveBeenCalled();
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
      expect(p.said).not.toHaveBeenCalled();
      expect(p.toasts).toEqual([CANCELLED]);
      expect(p.buzz.warn).toHaveBeenCalledTimes(1);
    });
  });

  it('disarms when slid back, and then sends', async () => {
    await phone(async p => {
      await p.hold();
      await p.mic.opening();
      await p.drag(-110);
      await p.drag(-40);
      expect(p.text()).not.toContain('Let go to cancel');
      await p.lift();
      await p.mic.ending('call Marco');
      expect(p.said).toHaveBeenCalledTimes(1);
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
      expect(p.said).toHaveBeenCalledTimes(1);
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
      expect(p.said).not.toHaveBeenCalled();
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
      expect(p.said).toHaveBeenCalledTimes(1);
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
      expect(p.said).not.toHaveBeenCalled();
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
