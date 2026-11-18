import { describe, expect, it } from 'vitest';
import { sameJson, sameMap } from '../src/state/stable';

describe('keeping a value that did not change', () => {
  it('treats two maps with the same entries as the same, whatever order they were made in', () => {
    expect(sameMap(new Map([[1, 0.5], [2, 1]]), new Map([[2, 1], [1, 0.5]]))).toBe(true);
  });

  it('sees a changed value, a missing key and a different size', () => {
    expect(sameMap(new Map([[1, 0.5]]), new Map([[1, 0.6]]))).toBe(false);
    expect(sameMap(new Map([[1, 0.5]]), new Map([[2, 0.5]]))).toBe(false);
    expect(sameMap(new Map([[1, 0.5]]), new Map([[1, 0.5], [2, 1]]))).toBe(false);
  });

  it('treats lists of rows with the same words as the same, and any changed word as different', () => {
    const row = (title: string) => ({ id: 'a', title, at: 1 });
    expect(sameJson([row('Call')], [row('Call')])).toBe(true);
    expect(sameJson([row('Call')], [row('Call back')])).toBe(false);
    expect(sameJson([row('Call')], [row('Call'), row('Pay')])).toBe(false);
  });
});
