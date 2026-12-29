import { act, createElement } from 'react';
import type { ReactTestInstance, ReactTestRenderer } from 'react-test-renderer';
import { expect, it } from 'vitest';
import { addDays } from '@parabolic/shared';
import { flushFrames, withMounted, world } from './setup';

it('mounts Home and its deferred Timeline and Holding pages in Node', async () => {
  const { start, App } = await world();
  start();
  await withMounted(createElement(App), async tree => {
    expect(JSON.stringify(tree.toJSON())).toMatch(/Good (morning|afternoon|evening)\./);

    await flushFrames();
    const hasControl = (label: string) => tree.root.findAll(node => node.props.accessibilityLabel === label).length > 0;
    expect(hasControl('Next')).toBe(true);
    expect(hasControl('Who works for you: the org chart')).toBe(true);
  });
});

/** The Timeline's carousel, found by the two props only it has. */
const carouselOf = (tree: ReactTestRenderer) => tree.root.findAll(n => typeof n.props.onPreview === 'function' && typeof n.props.renderPage === 'function')[0];
const pageCount = (carousel: ReactTestInstance | undefined) =>
  carousel?.findAll(n => typeof n.type === 'function' && (n.type as { name?: string }).name === 'Page').length ?? 0;

/** Start-up stopped after the pager built the Timeline (two frames on) and before the carousel built its neighbours. */
async function beforeNeighbours(run: (tree: ReactTestRenderer, moved: () => { days: number; pages: number }) => Promise<void>) {
  const { useStore, start, App } = await world();
  start();
  await withMounted(createElement(App), async tree => {
    await flushFrames(2);
    expect(pageCount(carouselOf(tree))).toBe(1);
    const { selectedDay, settings } = useStore.getState();
    const moved = () => ({
      days: [-2, -1, 0, 1, 2].find(n => addDays(selectedDay, n, settings.timeZone) === useStore.getState().selectedDay) ?? NaN,
      pages: pageCount(carouselOf(tree)),
    });
    await run(tree, moved);
  });
}

const nextButton = (tree: ReactTestRenderer) =>
  tree.root.findAll(n => n.props.accessibilityLabel === 'Next' && typeof n.props.onPress === 'function')[0]!.props.onPress as () => void;

/** The carousel's swipe, as the gesture stand-in keeps it: the config the component handed to Gesture Handler. */
function swipeOf(tree: ReactTestRenderer) {
  const detector = carouselOf(tree)!.findAll(n => n.props.gesture?.g !== undefined)[0]!;
  return detector.props.gesture.g[0].c as { onActivate(): void; onDeactivate(e: { translationX: number; velocityX: number }): void };
}

it('builds today first and the neighbouring days after', async () => {
  await beforeNeighbours(async (_tree, moved) => {
    await flushFrames();
    expect(moved()).toEqual({ days: 0, pages: 3 });
  });
});

it('keeps a press of Next made before the neighbours exist and runs it once', async () => {
  await beforeNeighbours(async (tree, moved) => {
    await act(async () => { nextButton(tree)(); });
    await flushFrames();
    expect(moved()).toEqual({ days: 1, pages: 3 });
  });
});

it('keeps a swipe released before the neighbours exist and runs it once', async () => {
  await beforeNeighbours(async (tree, moved) => {
    const swipe = swipeOf(tree);
    // One act: the release happens before React has committed the neighbours the touch asked for.
    await act(async () => { swipe.onActivate(); swipe.onDeactivate({ translationX: -300, velocityX: 0 }); });
    await flushFrames();
    expect(moved()).toEqual({ days: 1, pages: 3 });
  });
});

it('cancels the waiting work when the Timeline is taken away first', async () => {
  await beforeNeighbours(async () => {});
  await flushFrames(); // the carousel's frame was cancelled, so nothing runs on the unmounted tree
});
