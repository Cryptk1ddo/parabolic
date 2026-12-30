/**
 * LiquidFab through its real gesture callbacks and the real engine, on made-up frames: what a person can press,
 * what the screen is told, and that every way out stops cleanly.
 */
import { act, createElement, createRef } from 'react';
import type { ReactTestInstance, ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import type { LiquidFabHandle, LiquidFabProps } from '@/components/liquid-fab';
import { take } from './perf/counter';
import { runFrames, withMounted } from './perf/setup';

type Touch = { handlerTag: number; numberOfTouches: number; allTouches: Point[]; changedTouches: Point[] };
type Point = { absoluteX: number; absoluteY: number };
type Touches = Record<'onTouchesDown' | 'onTouchesMove' | 'onTouchesUp' | 'onTouchesCancel', (e: Touch) => void>;

const AT = { absoluteX: 366, absoluteY: 835 };
const event = (dx = 0, dy = 0, fingers = 1): Touch => {
  const p = { absoluteX: AT.absoluteX + dx, absoluteY: AT.absoluteY + dy };
  return { handlerTag: 1, numberOfTouches: fingers, allTouches: [p], changedTouches: [p] };
};
const change = (key: string) => ({ key, title: `Task ${key}`, subtitle: 'Tomorrow 10:00', tag: 'New' });

async function fab(run: (p: Awaited<ReturnType<typeof make>>) => Promise<void>, initial: Partial<LiquidFabProps> = {}) {
  vi.resetModules();
  let touches: Touches | undefined;
  vi.doMock('react-native-gesture-handler', async () => (await import('./perf/stubs')).auto({
    GestureDetector: ({ children }: { children: unknown }) => children,
    useManualGesture: (c: Touches) => { touches = c; return {}; },
    GestureStateManager: { activate() {}, deactivate() {}, fail() {} },
  }));
  const p = await make(() => touches!, initial);
  await withMounted(p.element(), async tree => { p.tree = tree; await run(p); });
}

async function make(touches: () => Touches, initial: Partial<LiquidFabProps>) {
  const { LiquidFab } = await import('@/components/liquid-fab');
  const reactNative = await import('react-native');
  const { AppState, BackHandler, AccessibilityInfo } = reactNative;
  let size = { width: 412, height: 915, scale: 2.625, fontScale: 1 };
  vi.spyOn(reactNative, 'useWindowDimensions').mockImplementation(() => size);
  const apps = new Set<(s: string) => void>();
  const backs = new Set<() => boolean>();
  vi.spyOn(AppState, 'addEventListener').mockImplementation(((_: string, f: (s: string) => void) => { apps.add(f); return { remove: () => apps.delete(f) }; }) as never);
  vi.spyOn(BackHandler, 'addEventListener').mockImplementation(((_: string, f: () => boolean) => { backs.add(f); return { remove: () => backs.delete(f) }; }) as never);
  const announce = vi.spyOn(AccessibilityInfo, 'announceForAccessibility');
  const on = {
    add: vi.fn(), select: vi.fn(), talkStart: vi.fn(), talkEnd: vi.fn(), apply: vi.fn((): boolean | void => {}), discard: vi.fn(), settled: vi.fn(),
  };
  const level = { value: 0, get() { return this.value; }, set(v: number) { this.value = v; } };
  const ref = createRef<LiquidFabHandle>();
  let props: LiquidFabProps = {
    children: createElement('Page', { testID: 'page' }), ref,
    items: [{ key: 'event', title: 'Add event', subtitle: 'In the calendar', icon: null }, { key: 'focus', title: 'Start focus', icon: null }],
    level: level as never, transcript: '', changes: null,
    onAdd: on.add, onSelect: on.select, onTalkStart: on.talkStart, onTalkEnd: on.talkEnd, onApply: on.apply, onDiscard: on.discard, onSettled: on.settled,
    ...initial,
  };
  const go = (f: () => void) => act(async () => { f(); });
  const p = {
    tree: undefined as unknown as ReactTestRenderer,
    on, ref, level, announce,
    async rotate() { size = { ...size, width: size.height, height: size.width }; await p.set({}); },
    element: () => createElement(LiquidFab, props),
    async set(patch: Partial<LiquidFabProps>) { props = { ...props, ...patch }; await go(() => p.tree.update(p.element())); await runFrames(32); },
    hosts: (match: (n: ReactTestInstance) => boolean) => p.tree.root.findAll(n => typeof n.type === 'string' && match(n)),
    named: (label: string) => p.hosts(n => n.props.accessibilityLabel === label),
    has: (label: string) => p.named(label).length > 0,
    text: () => p.hosts(n => (n.type as unknown) === 'Text' || (n.type as unknown) === 'Animated.Text').map(n => n.children.filter((c): c is string => typeof c === 'string').join('')),
    /** Pressable by its accessibility label or by the words on it. */
    button(label: string) {
      return p.hosts(n => typeof n.props.onPress === 'function').find(n => n.props.accessibilityLabel === label
        || n.findAll(c => c.children.length === 1 && c.children[0] === label).length > 0);
    },
    async press(label: string, e: object = { nativeEvent: {} }) {
      const node = p.button(label);
      if (!node) throw new Error(`nothing to press called ${label}`);
      await go(() => (node.props.onPress as (x: object) => void)(e));
      await runFrames(32);
    },
    fabButton: () => p.hosts(n => n.props.testID === 'liquid-fab')[0]!,
    async action(actionName: string) {
      await go(() => (p.fabButton().props.onAccessibilityAction as (e: object) => void)({ nativeEvent: { actionName } }));
      await runFrames(400);
    },
    down: () => go(() => touches().onTouchesDown(event())),
    move: (dx: number, dy = 0) => go(() => touches().onTouchesMove(event(dx, dy))),
    up: () => go(() => touches().onTouchesUp(event(0, 0, 0))),
    systemCancel: () => go(() => touches().onTouchesCancel(event())),
    async tap() { await p.down(); await runFrames(64); await p.up(); await runFrames(600); },
    async hold() { await p.down(); await runFrames(320); },
    async lock() { await p.hold(); await p.move(0, -80); await p.up(); await runFrames(400); },
    async release() { await p.up(); await runFrames(64); },
    async reply(changes = [change('a')]) {
      await p.hold();
      await p.release();
      await p.set({ transcript: 'buy milk tomorrow', changes });
      await runFrames(1200);
    },
    async app(state: string) { await go(() => apps.forEach(f => f(state))); await runFrames(400); },
    async back() { await go(() => backs.forEach(f => f())); await runFrames(400); },
    backs,
    label: () => p.fabButton().props.accessibilityLabel as string,
  };
  return p;
}

describe('tap', () => {
  it('opens the dial, gives the chosen item with the finger’s point, and closes', async () => {
    await fab(async p => {
      expect(p.label()).toBe('Open quick actions');
      await p.tap();
      expect(p.label()).toBe('Close');
      await p.press('Add event', { nativeEvent: { pageX: 300, pageY: 700 } });
      expect(p.on.select).toHaveBeenCalledWith('event', { x: 300, y: 700 });
      expect(p.label()).toBe('Open quick actions');
      expect(p.on.talkStart).not.toHaveBeenCalled();
    });
  });

  it('adds from the pill', async () => {
    await fab(async p => {
      await p.tap();
      await p.press('Add a task');
      expect(p.on.add).toHaveBeenCalledTimes(1);
    });
  });
});

describe('hold', () => {
  it('starts once and sends on release', async () => {
    await fab(async p => {
      await p.hold();
      expect(p.on.talkStart).toHaveBeenCalledTimes(1);
      expect(p.text()).toContain('Listening');
      await p.release();
      expect(p.on.talkEnd.mock.calls).toEqual([['send', false]]);
      expect(p.text()).toContain('Thinking');
      expect(p.announce).toHaveBeenCalledWith('Thinking');
    });
  });

  it('cancels on a slide, and says it was not the system', async () => {
    await fab(async p => {
      await p.hold();
      await p.move(-130);
      await p.release();
      expect(p.on.talkEnd.mock.calls).toEqual([['cancel', false]]);
      await runFrames(3000);
      expect(p.on.settled).toHaveBeenCalledTimes(1);
    });
  });

  it('reports a system cancel as interrupted', async () => {
    await fab(async p => {
      await p.hold();
      await p.systemCancel();
      await runFrames(64);
      expect(p.on.talkEnd.mock.calls).toEqual([['cancel', true]]);
    });
  });

  it('uses the given words while listening and locked', async () => {
    await fab(async p => {
      await p.hold();
      expect(p.text()).toContain('Listening · EN');
      await p.move(0, -80);
      await p.up();
      await runFrames(64);
      expect(p.text()).toContain('Hands-free · EN');
      expect(p.label()).toBe('Send');
      expect(p.has('Cancel recording')).toBe(true);
    }, { talkStatus: { held: 'Listening · EN', locked: 'Hands-free · EN' } });
  });

  it('a lift from a touch that did not start the hold does not end the recording', async () => {
    await fab(async p => {
      await p.hold();
      await p.down();
      await p.up();
      await runFrames(64);
      expect(p.on.talkEnd).not.toHaveBeenCalled();
    });
  });
});

describe('the card', () => {
  it('stays when Apply is refused and leaves when it is accepted', async () => {
    await fab(async p => {
      await p.reply();
      p.on.apply.mockReturnValueOnce(false);
      await p.press('Apply change');
      expect(p.label()).toBe('Discard');
      await p.press('Apply change');
      expect(p.label()).toBe('Open quick actions');
      expect(p.on.apply).toHaveBeenCalledTimes(2);
      expect(p.on.discard).not.toHaveBeenCalled();
    });
  });

  it('offers Adjust, and presses on a row', async () => {
    const adjust = vi.fn();
    const changed = vi.fn();
    await fab(async p => {
      await p.reply();
      await p.press('Adjust');
      expect(adjust).toHaveBeenCalledTimes(1);
      const row = p.button('Task a, Tomorrow 10:00')!;
      expect(row.props.accessibilityHint).toBe('Adjust');
      await p.press('Task a, Tomorrow 10:00');
      expect(changed).toHaveBeenCalledWith('a');
      expect(p.has('You said: buy milk tomorrow')).toBe(true);
      expect(p.announce).toHaveBeenCalledWith('1 change ready. Task a. Tomorrow 10:00');
    }, { onAdjust: adjust, onChangePress: changed, applyLabel: undefined });
  });

  it('has no main button for choices, then takes the chosen one while still up', async () => {
    const changed = vi.fn();
    await fab(async p => {
      await p.reply([change('a'), change('b')]);
      expect(p.button('Apply 2 changes')).toBeUndefined();
      expect(p.button('Done')).toBeUndefined();
      expect(p.button('Discard')).toBeDefined();
      expect(p.button('Task b, Tomorrow 10:00')!.props.accessibilityHint).toBe('Choose');
      await p.set({ changes: [change('b')], canApply: true, applyLabel: 'Approve move', message: '1 change ready' });
      await runFrames(1000);
      expect(p.button('Approve move')).toBeDefined();
      expect(p.button('Task a, Tomorrow 10:00')).toBeUndefined();
      expect(p.label()).toBe('Discard');
    }, { canApply: false, message: 'Choose a task', onChangePress: changed });
  });

  it('shows the note politely', async () => {
    await fab(async p => {
      await p.reply();
      const note = p.hosts(n => n.props.accessibilityLiveRegion === 'polite');
      expect(note).toHaveLength(1);
      await act(async () => { (note[0]!.props.onLayout as (e: object) => void)({ nativeEvent: { layout: { height: 34 } } }); });
      await runFrames(500);
      await p.set({ note: undefined });
      expect(p.hosts(n => n.props.accessibilityLiveRegion === 'polite')).toHaveLength(0);
    }, { note: 'Ends after your working day.' });
  });

  it('offers Done when nothing changes, and Discard tells the screen', async () => {
    await fab(async p => {
      await p.reply([]);
      expect(p.button('Done')).toBeDefined();
      expect(p.button('Discard')).toBeUndefined();
      await p.press('Done');
      expect(p.on.discard).toHaveBeenCalledTimes(1);
    });
    await fab(async p => {
      await p.reply();
      await p.press('Discard');
      expect(p.on.discard).toHaveBeenCalledTimes(1);
      expect(p.on.apply).not.toHaveBeenCalled();
      expect(p.label()).toBe('Open quick actions');
    });
  });

  it('a tap between its controls keeps it, a tap beside it drops it', async () => {
    await fab(async p => {
      await p.reply();
      await p.press('Close', { nativeEvent: { pageX: 206, pageY: 700 } });
      expect(p.on.discard).not.toHaveBeenCalled();
      await p.press('Close', { nativeEvent: { pageX: 206, pageY: 100 } });
      expect(p.on.discard).toHaveBeenCalledTimes(1);
    });
  });

  it('a tap on the button drops it', async () => {
    await fab(async p => {
      await p.reply();
      await p.down();
      await p.up();
      await runFrames(400);
      expect(p.on.discard).toHaveBeenCalledTimes(1);
    });
  });
});

describe('leaving', () => {
  it('Back closes the dial, cancels a recording, and drops the card', async () => {
    await fab(async p => {
      await p.tap();
      await p.back();
      expect(p.label()).toBe('Open quick actions');
      await p.lock();
      await p.back();
      expect(p.on.talkEnd.mock.calls).toEqual([['cancel', false]]);
      await p.hold();
      await p.back();
      expect(p.on.talkEnd).toHaveBeenCalledTimes(2);
      await p.up();
      await runFrames(3000);
      await p.reply();
      await p.back();
      expect(p.on.discard).toHaveBeenCalledTimes(1);
      await runFrames(3000);
      expect(p.backs.size).toBe(0);
    });
  });

  it.each(['inactive', 'background'])('the app going %s ends an armed press, a recording and the dial', async state => {
    await fab(async p => {
      await p.down();
      await runFrames(96);
      await p.app(state);
      await runFrames(600);
      expect(p.on.talkStart).not.toHaveBeenCalled();
      await p.up();
      await runFrames(600);
      await p.hold();
      await p.app(state);
      expect(p.on.talkEnd.mock.calls).toEqual([['cancel', true]]);
      await p.up();
      await runFrames(3000);
      await p.lock();
      await p.app(state);
      expect(p.on.talkEnd.mock.calls).toEqual([['cancel', true], ['cancel', true]]);
      await runFrames(3000);
      await p.tap();
      await p.app(state);
      expect(p.label()).toBe('Open quick actions');
      await p.reply();
      await p.app(state);
      expect(p.label()).toBe('Discard');
      expect(p.on.discard).not.toHaveBeenCalled();
    });
  });

  it('ref.stop cancels a recording and drops a card without calling it a discard', async () => {
    await fab(async p => {
      await p.lock();
      await act(async () => { p.ref.current!.stop(); });
      await runFrames(3000);
      expect(p.on.talkEnd.mock.calls).toEqual([['cancel', false]]);
      await p.reply();
      await act(async () => { p.ref.current!.stop(); });
      await runFrames(400);
      expect(p.label()).toBe('Open quick actions');
      expect(p.on.discard).not.toHaveBeenCalled();
    });
  });

  it('hiding interrupts, takes the button off the screen and keeps the page', async () => {
    await fab(async p => {
      await p.lock();
      await p.set({ hidden: true });
      await runFrames(400);
      expect(p.on.talkEnd.mock.calls).toEqual([['cancel', true]]);
      const layer = p.hosts(n => n.props.pointerEvents === 'none' && n.props.importantForAccessibility === 'no-hide-descendants' && n.props.accessibilityElementsHidden === true);
      expect(layer[0]!.findAll(n => n.props.testID === 'liquid-fab').length).toBeGreaterThan(0);
      expect(layer[0]!.findAll(n => n.props.testID === 'page')).toHaveLength(0);
      expect(p.hosts(n => n.props.testID === 'page')).toHaveLength(1);
    });
  });
});

describe('TalkBack', () => {
  it('records hands-free from the action and sends from the button', async () => {
    await fab(async p => {
      expect(p.fabButton().props.accessibilityHint).toBe('Hold to add a task by voice');
      await p.action('talk');
      expect(p.on.talkStart).toHaveBeenCalledTimes(1);
      expect(p.label()).toBe('Send');
      await p.action('activate');
      expect(p.on.talkEnd.mock.calls).toEqual([['send', false]]);
    });
  });

  it('opens the dial from the plain action', async () => {
    await fab(async p => {
      await p.action('activate');
      expect(p.label()).toBe('Close');
    });
  });
});

describe('the engine inside the component', () => {
  it.each(['live', 'reply'] as const)('a rotation in %s resets and says what was lost', async phase => {
    await fab(async p => {
      if (phase === 'live') await p.hold(); else await p.reply();
      await p.rotate();
      await runFrames(200);
      expect(p.label()).toBe('Open quick actions');
      expect(p.on.settled).toHaveBeenCalledTimes(1);
      if (phase === 'live') expect(p.on.talkEnd.mock.calls).toEqual([['cancel', true]]);
      else expect(p.on.discard).toHaveBeenCalledTimes(1);
    });
  });

  it('stops asking for frames once unmounted', async () => {
    let frames: { mock: { calls: unknown[] } } | undefined;
    await fab(async p => {
      await p.lock();
      frames = vi.spyOn(globalThis, 'requestAnimationFrame');
    });
    await runFrames(200);
    expect(frames!.mock.calls.length).toBe(0);
  });

  it('hands the shader 36 and 40 numbers, on one canvas', async () => {
    await fab(async p => {
      await p.reply();
      expect(p.hosts(n => (n.type as unknown) === 'Skia.Canvas')).toHaveLength(1);
      const shader = p.hosts(n => (n.type as unknown) === 'Skia.Shader')[0]!;
      const u = (shader.props.uniforms as { get(): { U: number[]; W: number[] } }).get();
      expect([u.U.length, u.W.length]).toEqual([36, 40]);
    });
  });

  it('commits nothing to React while only frames and levels run', async () => {
    await fab(async p => {
      await p.hold();
      await runFrames(500);
      take();
      p.level.set(0.8);
      await runFrames(1000);
      expect(take().commits).toBe(0);
    });
  });

  it('offers nothing that deletes', async () => {
    await fab(async p => {
      const unsafe = () => p.hosts(n => typeof n.props.onPress === 'function' && /delete|trash/i.test(String(n.props.accessibilityLabel ?? '')));
      await p.hold();
      await p.move(-130);
      expect(unsafe()).toEqual([]);
      expect(p.text().join(' ')).not.toMatch(/delete|trash/i);
      await p.release();
    });
  });
});
