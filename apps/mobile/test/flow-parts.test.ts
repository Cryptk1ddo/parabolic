import { describe, expect, it } from 'vitest';
import { flowParts } from '../src/components/flow-parts';

describe('flowParts', () => {
  it('keeps a plain label as one text run', () => {
    expect(flowParts('November')).toEqual([{ kind: 'text', value: 'November' }]);
  });

  it('splits a day number from its month', () => {
    expect(flowParts('19')).toEqual([{ kind: 'num', value: 19, digits: 2 }]);
    expect(flowParts('Thu 19 Nov')).toEqual([
      { kind: 'text', value: 'Thu ' },
      { kind: 'num', value: 19, digits: 2 },
      { kind: 'text', value: ' Nov' },
    ]);
  });

  it('keeps a week range and a 24-hour span as separate numbers, including leading zeros', () => {
    expect(flowParts('18–20')).toEqual([
      { kind: 'num', value: 18, digits: 2 },
      { kind: 'text', value: '–' },
      { kind: 'num', value: 20, digits: 2 },
    ]);
    expect(flowParts('Today · 09:05–10:00')).toEqual([
      { kind: 'text', value: 'Today · ' },
      { kind: 'num', value: 9, digits: 2 },
      { kind: 'text', value: ':' },
      { kind: 'num', value: 5, digits: 2 },
      { kind: 'text', value: '–' },
      { kind: 'num', value: 10, digits: 2 },
      { kind: 'text', value: ':' },
      { kind: 'num', value: 0, digits: 2 },
    ]);
  });

  it('splits a duration into its hour and minute figures', () => {
    expect(flowParts('1h 30m')).toEqual([
      { kind: 'num', value: 1, digits: 1 },
      { kind: 'text', value: 'h ' },
      { kind: 'num', value: 30, digits: 2 },
      { kind: 'text', value: 'm' },
    ]);
  });
});
