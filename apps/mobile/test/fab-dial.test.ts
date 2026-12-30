/**
 * The morph dial: every action grows out of the button and folds back into it. Node has no UI thread, so what is
 * checked here is where things start, in which order they leave, and when the dial says it is gone.
 */
import { act, createElement } from 'react';
import type { ReactTestRenderer } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FabAction } from '../src/components/fab/dial';
import { LIST_GAP, ROW_GAP, ROW_H, diskDrop, listHeight, openDelay } from '../src/state/dial';
import { withMounted } from './perf/setup';

/** Springs that land only when a test says so. */
const springs: { to: number; delayMs: number; done?(finished: boolean): void }[] = [];
vi.doMock('@/design/momentum', () => ({
  withMomentum: (to: number, _s: unknown, o?: { delayMs?: number; done?(finished: boolean): void }) => {
    springs.push({ to, delayMs: o?.delayMs ?? 0, done: o?.done });
    return to;
  },
}));
beforeEach(() => { springs.length = 0; });

const land = async (which: typeof springs, finished = true) => { await act(async () => { which.forEach(s => s.done?.(finished)); }); };

const ran: string[] = [];
const actions: FabAction[] = ['Note', 'Event', 'Task'].map(title => ({
  key: title, title, subtitle: `New ${title}`, icon: 'plus', primary: title === 'Task', onPress: () => { ran.push(title); },
}));

async function dial(run: (tree: ReactTestRenderer, setOpen: (open: boolean) => Promise<void>, onGone: ReturnType<typeof vi.fn<() => void>>) => Promise<void>) {
  const { Dial } = await import('@/components/fab/dial');
  const onGone = vi.fn<() => void>();
  const node = (open: boolean) => createElement(Dial, {
    actions, open, onGone, fab: 52, fabLeft: 335, fabTop: 813,
    onClose: (after?: () => void) => { ran.push('close'); after?.(); },
  });
  ran.length = 0;
  await withMounted(node(true), async tree => {
    await run(tree, async open => { springs.length = 0; await act(async () => { tree.update(node(open)); }); }, onGone);
  });
}

const press = async (tree: ReactTestRenderer, label: string) => {
  const found = tree.root.findAll(n => n.props.accessibilityLabel === label && typeof n.props.onPress === 'function')[0];
  expect(found, label).toBeDefined();
  await act(async () => { (found!.props.onPress as (e: unknown) => void)({ nativeEvent: { pageX: 1, pageY: 2 } }); });
};

describe('where the dial grows from', () => {
  it.each([1, 2, 3, 4, 5])('starts every disk on the centre of the button (%i rows)', rows => {
    const fab = 52, fabTop = 800;
    const top = fabTop - LIST_GAP - listHeight(rows);
    for (let i = 0; i < rows; i++) {
      const centre = top + i * (ROW_H + ROW_GAP) + ROW_H / 2;
      expect(centre + diskDrop(rows - 1 - i, fab)).toBe(fabTop + fab / 2);
    }
  });

  it('sends the row nearest the thumb first', () => {
    expect([0, 1, 2].map(order => openDelay(order, 45))).toEqual([0, 45, 90]);
  });
});

describe('the dial', () => {
  it('shows every action with its label and staggers the rows from the thumb', async () => {
    await dial(async tree => {
      for (const a of actions) expect(tree.root.findAll(n => n.props.accessibilityLabel === `${a.title}. ${a.subtitle}`).length, a.title).toBeGreaterThan(0);
      // The rows from the top, then the pill.
      expect(springs.map(s => [s.to, s.delayMs])).toEqual([[1, 45], [1, 0], [1, 0]]);
    });
  });

  it.each(['Note', 'Task'])('closes first and then runs %s', async title => {
    await dial(async tree => {
      await press(tree, `${title}. New ${title}`);
      expect(ran).toEqual(['close', title]);
    });
  });

  it('is gone once, only after everything has landed', async () => {
    await dial(async (_tree, setOpen, onGone) => {
      await setOpen(false);
      expect(springs.map(s => [s.to, s.delayMs])).toEqual([[0, 0], [0, 0], [0, 0]]);
      // The pill lands before the rows.
      await land(springs.slice(-1));
      await land(springs.slice(0, 1));
      expect(onGone).not.toHaveBeenCalled();
      await land(springs.slice(1, 2));
      expect(onGone).toHaveBeenCalledTimes(1);
      await land(springs);
      expect(onGone).toHaveBeenCalledTimes(1);
    });
  });

  it('stays when reopened half way, and can close again', async () => {
    await dial(async (_tree, setOpen, onGone) => {
      await setOpen(false);
      const first = [...springs];
      await land(first.slice(0, 1));
      await setOpen(true);
      await land(first.slice(1), false); // replaced by the reopening
      await land(first.slice(1)); // or finished just before it, and reported late
      expect(onGone).not.toHaveBeenCalled();
      await setOpen(false);
      await land(springs.slice(1));
      expect(onGone).not.toHaveBeenCalled();
      await land(springs.slice(0, 1));
      expect(onGone).toHaveBeenCalledTimes(1);
    });
  });
});
