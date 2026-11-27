import { createElement } from 'react';
import { expect, it } from 'vitest';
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
