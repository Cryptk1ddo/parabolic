/**
 * The plus button of the main screens: the real VoiceFab, LiquidFab, engine, store and parser, with a scripted
 * microphone. Nothing is recorded before the hold commits, nothing is sent unless the person let go in place or
 * pressed Send, every way of not recording says why, once, and nothing is written until it is approved.
 */
import { act, createElement, useSyncExternalStore } from 'react';
import type { ReactTestInstance, ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { addDays, atMinuteOfDay, type Task } from '@parabolic/shared';
import type { LiquidFabProps } from '@/components/liquid-fab';
import { EPOCH, runFrames, withMounted, world } from './perf/setup';

type Said = { text: string; sure: boolean };
type Problem = 'asked' | 'denied' | 'no_pack' | 'busy' | null;
type Touch = { handlerTag: number; numberOfTouches: number; allTouches: Point[]; changedTouches: Point[] };
type Point = { absoluteX: number; absoluteY: number };
type Touches = Record<'onTouchesDown' | 'onTouchesMove' | 'onTouchesUp' | 'onTouchesCancel', (e: Touch) => void>;

const AT = { absoluteX: 366, absoluteY: 835 };
const event = (dx = 0, dy = 0, fingers = 1): Touch => {
  const p = { absoluteX: AT.absoluteX + dx, absoluteY: AT.absoluteY + dy };
  return { handlerTag: 1, numberOfTouches: fingers, allTouches: [p], changedTouches: [p] };
};

/** A microphone the test opens, answers and closes itself. As the real one, start and cancel empty what was heard. */
function microphone() {
  let state = { heard: '', capped: false, lang: 'en', problem: null as null | { kind: string; seq: number } };
  const subs = new Set<() => void>();
  const openings: ((p: Problem) => void)[] = [];
  const endings: { resolve(s: Said): void; reject(e: Error): void }[] = [];
  const set = (patch: Partial<typeof state>) => { state = { ...state, ...patch }; subs.forEach(f => f()); };
  const mic = {
    start: vi.fn(() => { set({ heard: '', capped: false }); return new Promise<Problem>(r => { openings.push(r); }); }),
    finish: vi.fn(() => new Promise<Said>((resolve, reject) => { endings.push({ resolve, reject }); })),
    cancel: vi.fn(() => set({ heard: '', capped: false })),
    set,
    opening: (p: Problem = null, i = openings.length - 1) => act(async () => { openings[i]!(p); }),
    ending: (text: string, sure = true, i = endings.length - 1) => act(async () => { endings[i]!.resolve({ text, sure }); }),
    failing: () => act(async () => { endings[endings.length - 1]!.reject(new Error('no')); }),
    useDictation() {
      const s = useSyncExternalStore(f => { subs.add(f); return () => subs.delete(f); }, () => state);
      return { ...s, start: mic.start, finish: mic.finish, cancel: mic.cancel };
    },
  };
  return mic;
}

const NOW = Date.parse(EPOCH);
const TZ = 'Europe/Rome';
/** `days` from today at a wall time in Rome. */
const at = (days: number, h: number, m = 0) => atMinuteOfDay(addDays(NOW, days, TZ), h * 60 + m, TZ);
const task = (id: string, title: string, patch: Partial<Task> = {}): Task => ({
  id, title, projectId: 'p', importance: 50, urgency: 50, estimateMin: 30, baseEstimateMin: 30, demand: 'medium', kind: 'admin',
  dependsOn: [], status: 'todo', steps: [], skipCount: 0, createdAt: NOW, updatedAt: NOW, scheduledAt: at(0, 17), ...patch,
});
const report = task('r', 'Write report');
/** Similar titles; a title match offers three at most, a name that matches nothing offers every task. */
const reports = ['one', 'two', 'three', 'four', 'five'].map(n => task(n, `Write report ${n}`));

const NOT_HEARD = 'Didn’t catch that. Nothing saved.';
const CANCELLED = 'Cancelled. Nothing saved.';
const CHANGED = 'This changed while you were looking. Check it again.';
const SAID = 'buy milk tomorrow at 10:00';
const MOVE = 'move write report to tomorrow at 15:00';

async function phone(run: (p: Awaited<ReturnType<typeof make>>) => Promise<void>, tasks: Task[] = []) {
  vi.resetModules();
  const mic = microphone();
  let touches: Touches | undefined;
  vi.doMock('@/voice/dictation', () => ({ useDictation: mic.useDictation, DICTATION_PROBLEM: { asked: 'asked', denied: 'denied', no_pack: 'no_pack', busy: 'busy', failed: 'failed', interrupted: 'interrupted' } }));
  vi.doMock('react-native-gesture-handler', async () => (await import('./perf/stubs')).auto({
    GestureDetector: ({ children }: { children: unknown }) => children,
    useManualGesture: (c: Touches) => { touches = c; return {}; },
    GestureStateManager: { activate() {}, deactivate() {}, fail() {} },
  }));
  const p = await make(mic, () => touches!, tasks);
  await withMounted(p.element, async tree => { p.tree = tree; await run(p); });
}

async function make(mic: ReturnType<typeof microphone>, touches: () => Touches, tasks: Task[]) {
  const { useStore } = await world();
  const { AppState, BackHandler } = await import('react-native');
  const apps = new Set<(s: string) => void>();
  const backs: (() => boolean)[] = [];
  vi.spyOn(AppState, 'addEventListener').mockImplementation(((_: string, f: (s: string) => void) => { apps.add(f); return { remove: () => apps.delete(f) }; }) as never);
  vi.spyOn(BackHandler, 'addEventListener').mockImplementation(((_: string, f: () => boolean) => { backs.push(f); return { remove: () => { const i = backs.indexOf(f); if (i >= 0) backs.splice(i, 1); } }; }) as never);
  const toasts: string[] = [];
  let undo: (() => void) | undefined;
  useStore.setState(useStore.getInitialState(), true);
  useStore.setState(s => ({
    onboarded: true, storage: 'encrypted', dataLoaded: true, clockMode: 'device', now: NOW, tasks, events: [],
    settings: { ...s.settings, timeZone: TZ }, showToast: (m: string, u?: () => void) => { toasts.push(m); undo = u; },
  }));
  const { router } = await import('expo-router');
  const navigated: unknown[] = [];
  vi.spyOn(router, 'push').mockImplementation(h => { navigated.push(h); });
  const { VoiceFab } = await import('@/components/fab/voice-fab');
  const { LiquidFab } = await import('@/components/liquid-fab');
  const { VoiceCard } = await import('@/components/fab/voice-card');
  let renders = 0;
  const Page = () => { renders++; return createElement('Page'); };
  const go = (f: () => void) => act(async () => { f(); });
  const p = {
    element: createElement(VoiceFab, { children: createElement(Page) }),
    tree: undefined as unknown as ReactTestRenderer,
    mic, toasts, navigated, store: useStore,
    renders: () => renders,
    fab: () => p.tree.root.findByType(LiquidFab).props as LiquidFabProps,
    sheet: () => p.tree.root.findAllByType(VoiceCard)[0],
    hosts: (match: (n: ReactTestInstance) => boolean) => p.tree.root.findAll(n => typeof n.type === 'string' && match(n)),
    named: (label: string) => p.hosts(n => n.props.accessibilityLabel === label),
    has: (label: string) => p.named(label).length > 0,
    text: () => p.hosts(n => (n.type as unknown) === 'Text' || (n.type as unknown) === 'Animated.Text').map(n => n.children.filter((c): c is string => typeof c === 'string').join('')).join(' | '),
    /** The words of the card, read out as one sentence; null without a card. */
    card: () => (p.hosts(n => String(n.props.accessibilityLabel).startsWith('You said: '))[0]?.props.accessibilityLabel as string | undefined)?.slice('You said: '.length) ?? null,
    button: (label: string) => p.hosts(n => typeof n.props.onPress === 'function').find(n => n.props.accessibilityLabel === label
      || n.findAll(c => c.children.length === 1 && c.children[0] === label).length > 0),
    async press(label: string, e: object = { nativeEvent: {} }) {
      const node = p.button(label);
      if (!node) throw new Error(`nothing to press called ${label}`);
      await go(() => (node.props.onPress as (x: object) => void)(e));
      await runFrames(32);
    },
    fabButton: () => p.hosts(n => n.props.testID === 'liquid-fab')[0]!,
    label: () => p.fabButton().props.accessibilityLabel as string,
    async action(actionName: string) {
      await go(() => (p.fabButton().props.onAccessibilityAction as (e: object) => void)({ nativeEvent: { actionName } }));
      await runFrames(400);
    },
    down: () => go(() => touches().onTouchesDown(event())),
    move: (dx: number, dy = 0) => go(() => touches().onTouchesMove(event(dx, dy))),
    up: () => go(() => touches().onTouchesUp(event(0, 0, 0))),
    async systemCancel() { await go(() => touches().onTouchesCancel(event())); await runFrames(64); },
    async tap() { await p.down(); await runFrames(64); await p.up(); await runFrames(600); },
    async hold() { await p.down(); await runFrames(320); },
    async lock() { await p.hold(); await p.move(0, -80); await p.up(); await runFrames(400); },
    async release() { await p.up(); await runFrames(64); },
    /** Hold, let go, and have the recogniser answer; then let the card form. */
    async reply(words = SAID, sure = true) {
      await p.hold();
      await p.mic.opening();
      await p.release();
      await p.mic.ending(words, sure);
      await runFrames(1400);
    },
    wait: (ms: number) => runFrames(ms),
    async app(state: string) { await go(() => apps.forEach(f => f(state))); await runFrames(400); },
    /** As Android: the latest listener takes it. */
    async back() { await go(() => { backs[backs.length - 1]?.(); }); await runFrames(400); },
    undo: () => go(() => undo?.()),
  };
  return p;
}

type Phone = Awaited<ReturnType<typeof make>>;
const idle = (p: Phone) => expect(p.label()).toBe('Open quick actions');
const unwritten = (p: Phone, tasks: Task[]) => {
  expect(p.store.getState().tasks).toEqual(tasks);
  expect(p.store.getState().recommendations).toEqual([]);
};

describe('tap', () => {
  it('opens the dial without touching the microphone', async () => {
    await phone(async p => {
      await p.tap();
      expect(p.label()).toBe('Close');
      expect(p.fab().items.map(i => i.key)).toEqual(['event', 'focus', 'next']);
      expect(p.mic.start).not.toHaveBeenCalled();
      // The button's centre is level with the page pill.
      expect(p.fab()).toMatchObject({ rightInset: 0, bottomInset: 20 });
    });
  });

  it.each([false, true])('never opens the microphone when the finger leaves before the hold (system cancel: %s)', async canceled => {
    await phone(async p => {
      await p.down();
      await p.wait(100);
      if (canceled) await p.systemCancel(); else await p.up();
      await p.wait(600);
      expect(p.mic.start).not.toHaveBeenCalled();
      expect(p.toasts).toEqual([]);
    });
  });

  it('runs each dial action and the pill', async () => {
    const quick = async () => (await import('@/state/create-focus'));
    await phone(async p => {
      const create = vi.spyOn(await quick(), 'requestQuickCreate');
      const pick = async (label: string, e?: object) => { await p.tap(); await p.press(label, e); await p.wait(600); };
      await pick('Add an event');
      expect(create).toHaveBeenLastCalledWith('event');
      await pick('Add a task');
      expect(create).toHaveBeenLastCalledWith('task');
      await pick('Next actions');
      await pick('Start focus', { nativeEvent: { pageX: 300, pageY: 700 } });
      expect(p.navigated).toEqual(['/feed', { pathname: '/focus/[id]', params: { id: 'r', ox: '300', oy: '700' } }]);
      expect(p.mic.start).not.toHaveBeenCalled();
    }, [task('r', 'Write report', { scheduledAt: undefined })]);
  });

  it('goes to the ranked list when there is nothing to focus on', async () => {
    await phone(async p => {
      await p.tap();
      await p.press('Start focus');
      expect(p.navigated).toEqual(['/feed']);
    });
  });
});

describe('hold and release', () => {
  it('starts once, shows the words as they come, and puts a new task with its time and reason on the card', async () => {
    await phone(async p => {
      await p.hold();
      expect(p.mic.start).toHaveBeenCalledTimes(1);
      expect(p.text()).toContain('Listening · EN');
      expect(p.fab().changes).toBeNull();
      await p.mic.opening();
      await act(async () => { p.mic.set({ heard: 'buy milk' }); });
      expect(p.fab().transcript).toBe('buy milk');
      await p.release();
      // Still there after the recording ends, whatever the recogniser holds by then.
      await act(async () => { p.mic.set({ heard: '' }); });
      expect(p.fab().transcript).toBe('buy milk');
      expect(p.fab().changes).toBeNull();
      await p.mic.ending(SAID);
      await p.wait(1400);
      expect(p.card()).toBe(SAID);
      expect(p.fab().changes).toEqual([expect.objectContaining({ title: 'Buy milk', tag: 'NEW', subtitle: expect.stringContaining('Tomorrow 10:00–10:30') })]);
      expect(p.text()).toContain('1 change ready');
      expect(p.fab().note).toBeTruthy();
      expect(p.text()).toContain(p.fab().note);
      expect(p.button('Add task')).toBeDefined();
      expect(p.toasts).toEqual([]);
      unwritten(p, []);
    });
  });

  it('still shows the card when released while the microphone was opening', async () => {
    await phone(async p => {
      await p.hold();
      await p.release();
      expect(p.mic.finish).not.toHaveBeenCalled();
      await p.mic.opening();
      await p.mic.ending(SAID);
      await p.wait(1400);
      expect(p.card()).toBe(SAID);
    });
  });

  it.each(['', 'add', '...'])('says once that nothing was heard for “%s”, with no card', async words => {
    await phone(async p => {
      await p.reply(words);
      expect(p.card()).toBeNull();
      expect(p.toasts).toEqual([NOT_HEARD]);
      idle(p);
    });
  });

  it('records that nothing was heard because the finger left early', async () => {
    await phone(async p => {
      await p.hold();
      await p.release();
      await p.mic.opening();
      await p.mic.ending('');
      expect(p.toasts).toEqual([NOT_HEARD]);
      const { useVoiceDiagnostics } = await import('@/voice/diagnostics');
      expect(useVoiceDiagnostics.getState().lastError).toBe('released_while_starting');
    });
  });

  it('says once that it could not finish', async () => {
    await phone(async p => {
      await p.hold();
      await p.mic.opening();
      await p.release();
      await p.mic.failing();
      await p.wait(2000);
      expect(p.toasts).toEqual(['failed']);
      expect(p.card()).toBeNull();
      idle(p);
    });
  });

  it('drops the late answer of an older turn', async () => {
    await phone(async p => {
      await p.hold();
      await p.mic.opening();
      await p.release();
      await p.tap();
      await p.hold();
      await p.mic.opening();
      await p.mic.ending('old words', true, 0);
      await p.wait(1000);
      expect(p.card()).toBeNull();
      await p.release();
      await p.mic.ending(SAID);
      await p.wait(1400);
      expect(p.card()).toBe(SAID);
      expect(p.toasts).toEqual([CANCELLED]);
    });
  });

  it.each(['the button', 'back'])('says nothing was saved when dropped with %s while the words are read', async how => {
    await phone(async p => {
      await p.hold();
      await p.mic.opening();
      await p.release();
      if (how === 'back') await p.back(); else await p.tap();
      await p.mic.ending(SAID);
      await p.wait(2000);
      expect(p.card()).toBeNull();
      expect(p.toasts).toEqual([CANCELLED]);
      idle(p);
      unwritten(p, []);
    });
  });

  it('closes the microphone when the card is dropped while it is still opening', async () => {
    await phone(async p => {
      await p.hold();
      await p.release();
      await p.tap();
      expect(p.mic.cancel).toHaveBeenCalled();
      await p.mic.opening();
      expect(p.mic.finish).not.toHaveBeenCalled();
      expect(p.toasts).toEqual([CANCELLED]);
    });
  });

  it('keeps nothing once the card has left', async () => {
    await phone(async p => {
      await p.reply();
      await p.press('Discard');
      // Still what it was while it fades.
      expect(p.fab().transcript).toBe(SAID);
      expect(p.fab().changes).toHaveLength(1);
      await p.wait(3000);
      expect(p.fab().transcript).toBe('');
      expect(p.fab().changes).toBeNull();
    });
  });
});

describe('slide', () => {
  it('cancels once past the line, through jitter', async () => {
    await phone(async p => {
      await p.hold();
      await p.mic.opening();
      for (const x of [-60, -101, -99, -100, -95, -102, -130]) await p.move(x);
      await p.release();
      expect(p.mic.cancel).toHaveBeenCalled();
      expect(p.mic.finish).not.toHaveBeenCalled();
      expect(p.toasts).toEqual([CANCELLED]);
      expect(p.card()).toBeNull();
      idle(p);
    });
  });

  it('disarms when slid back, and then shows the card', async () => {
    await phone(async p => {
      await p.hold();
      await p.mic.opening();
      await p.move(-130);
      await p.move(-40);
      await p.release();
      await p.mic.ending(SAID);
      await p.wait(1400);
      expect(p.card()).toBe(SAID);
    });
  });

  it('locks on a drag up, and the finger lifting does not send; Send does', async () => {
    await phone(async p => {
      await p.hold();
      await p.mic.opening();
      await p.move(0, -80);
      await p.up();
      await p.wait(400);
      expect(p.mic.finish).not.toHaveBeenCalled();
      expect(p.text()).toContain('Hands-free · EN');
      expect(p.label()).toBe('Send');
      await p.down();
      await p.release();
      await p.mic.ending(SAID);
      await p.wait(1400);
      expect(p.card()).toBe(SAID);
    });
  });

  it.each(['×', 'back'])('drops the words with %s after locking', async how => {
    await phone(async p => {
      await p.lock();
      await p.mic.opening();
      if (how === '×') await p.press('Cancel recording'); else await p.back();
      await p.wait(600);
      expect(p.mic.cancel).toHaveBeenCalled();
      expect(p.mic.finish).not.toHaveBeenCalled();
      expect(p.toasts).toEqual([CANCELLED]);
      idle(p);
    });
  });
});

describe('not recording says why, once', () => {
  it('never sends after a system cancel', async () => {
    await phone(async p => {
      await p.hold();
      await p.mic.opening();
      await p.systemCancel();
      expect(p.mic.cancel).toHaveBeenCalled();
      expect(p.mic.finish).not.toHaveBeenCalled();
      expect(p.card()).toBeNull();
      expect(p.toasts).toEqual(['interrupted']);
    });
  });

  it.each([['background', 'live'], ['inactive', 'live'], ['background', 'lock'], ['inactive', 'lock']])('cancels when the app goes %s while %s', async (state, how) => {
    await phone(async p => {
      if (how === 'lock') await p.lock(); else await p.hold();
      await p.mic.opening();
      await p.app(state);
      await p.up();
      expect(p.mic.cancel).toHaveBeenCalled();
      expect(p.mic.finish).not.toHaveBeenCalled();
      expect(p.toasts).toEqual(['interrupted']);
      idle(p);
    });
  });

  it('stays quiet when the app is left before the hold, and the hold never takes', async () => {
    await phone(async p => {
      await p.down();
      await p.wait(96);
      await p.app('inactive');
      await p.wait(400);
      expect(p.mic.start).not.toHaveBeenCalled();
      expect(p.toasts).toEqual([]);
    });
  });

  it.each(['asked', 'denied'] as const)('shows “%s” even though the dialog cancelled the touch and left the app', async problem => {
    await phone(async p => {
      await p.hold();
      await p.systemCancel();
      await p.app('background');
      expect(p.toasts).toEqual([]);
      await p.mic.opening(problem);
      expect(p.toasts).toEqual([problem]);
    });
  });

  it('says it was interrupted when the dialog was not the reason', async () => {
    await phone(async p => {
      await p.hold();
      await p.systemCancel();
      await p.mic.opening();
      expect(p.toasts).toEqual(['interrupted']);
      expect(p.mic.finish).not.toHaveBeenCalled();
    });
  });

  it.each(['asked', 'denied', 'busy'] as const)('says %s while the finger is still down, and release adds nothing', async problem => {
    await phone(async p => {
      await p.hold();
      await p.mic.opening(problem);
      await p.release();
      await p.wait(1000);
      expect(p.toasts).toEqual([problem]);
      expect(p.mic.finish).not.toHaveBeenCalled();
      idle(p);
    });
  });

  it.each(['asked', 'denied', 'busy'] as const)('says %s after the finger left, and takes the card away', async problem => {
    await phone(async p => {
      await p.hold();
      await p.release();
      await p.mic.opening(problem);
      await p.wait(2000);
      expect(p.toasts).toEqual([problem]);
      expect(p.card()).toBeNull();
      idle(p);
    });
  });

  it.each(['held', 'released'])('hands no pack to the voice screen with one message (%s)', async when => {
    await phone(async p => {
      await p.hold();
      if (when === 'released') await p.release();
      await p.mic.opening('no_pack');
      await p.wait(2000);
      expect(p.navigated).toHaveLength(1);
      expect(p.toasts).toHaveLength(1);
      idle(p);
    });
  });

  it('stops with one message when the microphone is taken mid-hold', async () => {
    await phone(async p => {
      await p.hold();
      await p.mic.opening();
      await act(async () => { p.mic.set({ problem: { kind: 'busy', seq: 1 } }); });
      await p.release();
      expect(p.toasts).toEqual(['busy']);
      expect(p.mic.finish).not.toHaveBeenCalled();
      idle(p);
    });
  });
});

describe('hands-free and the cap', () => {
  it('records from the screen reader action and sends from the button', async () => {
    await phone(async p => {
      await p.action('talk');
      expect(p.mic.start).toHaveBeenCalledTimes(1);
      expect(p.label()).toBe('Send');
      expect(p.has('Cancel recording')).toBe(true);
      await p.action('talk');
      expect(p.mic.start).toHaveBeenCalledTimes(1);
      await p.mic.opening();
      await p.action('activate');
      await p.mic.ending(SAID);
      await p.wait(1400);
      expect(p.card()).toBe(SAID);
    });
  });

  it('says so at the cap and sends nothing by itself', async () => {
    await phone(async p => {
      await p.hold();
      await p.mic.opening();
      await act(async () => { p.mic.set({ capped: true }); });
      await p.wait(64);
      expect(p.text()).toContain('30 seconds is the most. Let go to add.');
      await p.move(0, -80);
      await p.up();
      await p.wait(10_000);
      expect(p.text()).toContain('30 seconds is the most. Tap send to add.');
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

describe('the card', () => {
  it('adds once on Add task, undoes exactly, then closes', async () => {
    await phone(async p => {
      await p.reply();
      const add = p.button('Add task')!.props.onPress as () => void;
      await act(async () => { add(); add(); });
      expect(p.store.getState().tasks).toHaveLength(1);
      // What was approved is what it shows while it leaves.
      expect(p.fab().changes).toEqual([expect.objectContaining({ title: 'Buy milk', tag: 'NEW' })]);
      // Adjusting it now would add a second copy.
      await act(async () => { p.fab().onAdjust!(); });
      expect(p.navigated).toEqual([]);
      await p.undo();
      expect(p.store.getState().tasks).toEqual([]);
      await p.wait(3000);
      idle(p);
      expect(p.fab().changes).toBeNull();
    });
  });

  it('moves on Approve move and undoes exactly', async () => {
    await phone(async p => {
      await p.reply(MOVE);
      expect(p.fab().changes).toEqual([expect.objectContaining({ title: 'Write report', tag: 'MOVE', subtitle: 'Today 17:00 → Tomorrow 15:00–15:30' })]);
      unwritten(p, [report]);
      await p.press('Approve move');
      expect(p.store.getState().tasks[0]?.scheduledAt).toBe(at(1, 15));
      await p.undo();
      expect(p.store.getState().tasks[0]).toBe(report);
    }, [report]);
  });

  it('keeps the card and says it changed when Apply is refused', async () => {
    await phone(async p => {
      await p.reply(MOVE);
      const approve = p.button('Approve move')!.props.onPress as () => void;
      const edited = { ...report, updatedAt: NOW + 1 };
      // The task changes between the render and the tap.
      await act(async () => { p.store.setState({ tasks: [edited] }); approve(); });
      await p.wait(600);
      expect(p.label()).toBe('Discard');
      expect(p.fab().note).toContain(CHANGED);
      expect(p.button('Approve move')).toBeDefined();
      expect(p.store.getState().tasks).toEqual([edited]);
      expect(p.toasts).toEqual([]);
    }, [report]);
  });

  it('opens focus on Start focus and writes nothing', async () => {
    await phone(async p => {
      await p.reply('start focus on write report');
      await p.press('Start focus');
      expect(p.navigated).toEqual([{ pathname: '/focus/[id]', params: { id: 'r' } }]);
      unwritten(p, [report]);
    }, [report]);
  });

  it('a rotation drops the card and keeps nothing of it', async () => {
    await phone(async p => {
      await p.reply();
      const reactNative = await import('react-native');
      vi.spyOn(reactNative, 'useWindowDimensions').mockReturnValue({ width: 915, height: 412, scale: 2.625, fontScale: 1 });
      await act(async () => { p.tree.update(createElement(p.element.type, { ...p.element.props })); });
      await p.wait(600);
      idle(p);
      expect(p.fab().transcript).toBe('');
      expect(p.fab().changes).toBeNull();
      expect(p.toasts).toEqual([]);
    });
  });

  it.each(['Discard', 'the backdrop', 'back', 'the button', 'the screen reader action'])('closes with %s: no message, nothing written', async how => {
    await phone(async p => {
      await p.reply();
      if (how === 'Discard') await p.press('Discard');
      else if (how === 'the backdrop') await p.press('Close', { nativeEvent: { pageX: 206, pageY: 40 } });
      else if (how === 'back') await p.back();
      else if (how === 'the button') await p.tap();
      else await p.action('activate');
      await p.wait(3000);
      expect(p.card()).toBeNull();
      idle(p);
      expect(p.toasts).toEqual([]);
      unwritten(p, []);
    });
  });

  it('keeps the card when the app is left', async () => {
    await phone(async p => {
      await p.reply();
      await p.app('background');
      expect(p.card()).toBe(SAID);
      expect(p.toasts).toEqual([]);
    });
  });

  it('offers up to three choices with no apply button, and writes nothing until Apply', async () => {
    const two = reports.slice(0, 2);
    await phone(async p => {
      await p.reply(MOVE);
      expect(p.fab().changes).toHaveLength(2);
      expect(p.fab().canApply).toBe(false);
      expect(p.text()).toContain('Choose a task');
      expect(p.button('Approve move')).toBeUndefined();
      await p.press('Write report two, Today 17:00');
      await p.wait(600);
      expect(p.fab().changes).toEqual([expect.objectContaining({ key: 'two', tag: 'MOVE' })]);
      unwritten(p, two);
      await p.press('Approve move');
      expect(p.store.getState().tasks[1]?.scheduledAt).toBe(at(1, 15));
      expect(p.store.getState().tasks[0]).toBe(two[0]);
    }, two);
  });

  it('shows all of five candidates behind Adjust', async () => {
    await phone(async p => {
      await p.reply('move xylophone lesson to tomorrow at 15:00');
      expect(p.fab().changes).toHaveLength(3);
      expect(p.fab().note).toContain('Adjust shows all 5.');
      await p.press('Adjust');
      expect(p.button('Show all')).toBeUndefined();
      for (const t of reports) expect(p.button(`${t.title}, Today 17:00`), t.title).toBeDefined();
      unwritten(p, reports);
    }, reports);
  });

  it.each(['delete write report', 'удали отчёт'])('never writes or offers to apply “%s”', async words => {
    await phone(async p => {
      if (words.startsWith('у')) await act(async () => { p.mic.set({ lang: 'ru' }); });
      await p.reply(words);
      expect(p.fab().canApply).toBe(false);
      expect(p.button('Approve move')).toBeUndefined();
      expect(p.button('Add task')).toBeUndefined();
      expect(p.fab().changes).toEqual([]);
      await p.press('Done');
      unwritten(p, [report]);
    }, [report]);
  });

  it('reads Russian words as Russian', async () => {
    await phone(async p => {
      await act(async () => { p.mic.set({ lang: 'ru' }); });
      await p.hold();
      expect(p.text()).toContain('Listening · RU');
      await p.mic.opening();
      await p.release();
      await p.mic.ending('купить молоко завтра в 10:00');
      await p.wait(1400);
      expect(p.fab().changes).toEqual([expect.objectContaining({ title: 'Купить молоко', tag: 'NEW', subtitle: expect.stringContaining('Tomorrow 10:00') })]);
    });
  });

  it('takes “Did you mean” and then needs Apply', async () => {
    await phone(async p => {
      await p.reply('mode write report to tomorrow at 15:00', false);
      expect(p.fab().note).toContain('Check this text.');
      await p.press(`Did you mean “${MOVE}”?`);
      await p.wait(600);
      expect(p.fab().transcript).toBe(MOVE);
      expect(p.fab().note).not.toContain('Check this text.');
      expect(p.button('Approve move')).toBeDefined();
      unwritten(p, [report]);
    }, [report]);
  });
});

describe('Adjust', () => {
  it.each([true, false])('takes a new task to capture, from the button or its row (button: %s)', async button => {
    await phone(async p => {
      await p.reply(SAID, false);
      if (button) await p.press('Adjust'); else await p.press(`Buy milk, ${p.fab().changes![0]!.subtitle}`);
      await p.wait(3000);
      expect(p.navigated).toEqual([{ pathname: '/capture', params: { title: 'Buy milk tomorrow at 10:00', check: '1' } }]);
      idle(p);
      expect(p.sheet()).toBeUndefined();
      expect(p.toasts).toEqual([]);
      unwritten(p, []);
    });
  });

  it('opens the whole card for a move, keeping the choice, and hides the pages from TalkBack', async () => {
    const two = reports.slice(0, 2);
    await phone(async p => {
      await p.reply(MOVE);
      await p.press('Write report two, Today 17:00');
      await p.press('Adjust');
      await p.wait(3000);
      idle(p);
      expect(p.sheet()!.props).toMatchObject({ said: { text: MOVE, lang: 'en', sure: true }, initial: { taskId: 'two' } });
      expect(p.hosts(n => n.props.importantForAccessibility === 'no-hide-descendants' && n.findAll(c => c.props.testID === 'liquid-fab').length > 0)).not.toHaveLength(0);
      // The other task and the other times are there at once.
      expect(p.button('Hide choices')).toBeDefined();
      expect(p.button('Write report one, Today 17:00')).toBeDefined();
      // The card stays when the app is left.
      await p.app('background');
      expect(p.sheet()).toBeDefined();
      await p.press('Approve move');
      await p.wait(2000);
      expect(p.store.getState().tasks[1]?.scheduledAt).toBe(at(1, 15));
      expect(p.sheet()).toBeUndefined();
    }, two);
  });

  it.each(['Close', 'back', 'Decline'])('closes the card over everything with %s and writes nothing', async how => {
    await phone(async p => {
      await p.reply('start focus on write report');
      await p.press(`Write report, ${p.fab().changes![0]!.subtitle}`);
      await p.wait(2000);
      expect(p.sheet()).toBeDefined();
      if (how === 'back') await p.back(); else await p.press(how);
      expect(p.sheet()).toBeUndefined();
      expect(p.toasts).toEqual([]);
      unwritten(p, [report]);
    }, [report]);
  });
});

describe('privacy and work', () => {
  it('never logs what was said', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map(k => vi.spyOn(console, k));
    await phone(async p => {
      await p.reply('zebra secret words');
      await p.press('Adjust');
      await p.reply('delete zebra secret');
      await p.press('Adjust');
    });
    for (const spy of spies) expect(JSON.stringify(spy.mock.calls)).not.toContain('zebra');
  });

  it('does not render the pages again while words arrive', async () => {
    await phone(async p => {
      await p.hold();
      await p.mic.opening();
      for (const heard of ['buy', 'buy milk', 'buy milk tomorrow']) await act(async () => { p.mic.set({ heard }); });
      await p.release();
      await p.mic.ending(SAID);
      await p.wait(1400);
      expect(p.renders()).toBe(1);
    });
  });
});
