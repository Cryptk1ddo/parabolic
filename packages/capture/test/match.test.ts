import { describe, expect, it } from 'vitest';
import { matchTitle, titleScore } from '../src';

const tasks = (...titles: string[]) => titles.map((title, id) => ({ id, title }));
const result = (spoken: string, titles: string[]) => {
  const m = matchTitle(spoken, tasks(...titles));
  return m.kind === 'one' ? ['one', m.item.title] : m.kind === 'some' ? ['some', ...m.items.map(i => i.title)] : ['none'];
};

describe('matching a spoken title to a task', () => {
  it.each([
    ['the budget review', ['Budget review', 'Budget plan'], ['one', 'Budget review']],
    ['отчёте', ['Отчёт', 'Отчёт за квартал'], ['one', 'Отчёт']],
    ['квартального отчета', ['Квартальный отчёт'], ['one', 'Квартальный отчёт']],
    ['позвонит маме', ['Позвонить маме', 'Позвонить папе'], ['one', 'Позвонить маме']],
    ['budget', ['Budget review', 'Budget plan'], ['some', 'Budget plan', 'Budget review']],
    ['отчёт', ['Сдать отчёт за квартал'], ['some', 'Сдать отчёт за квартал']],
    ['call sam', ['Call Sara'], ['some', 'Call Sara']],
    ['report', ['Report', 'Report'], ['some', 'Report', 'Report']],
    ['зал', ['Купить молоко'], ['none']],
  ] as [string, string[], string[]][])('%s', (spoken, titles, expected) => {
    expect(result(spoken, titles)).toEqual(expected);
  });

  it('scores the pairs the thresholds were chosen with', () => {
    expect(titleScore('отчёт', 'Сдать отчёт за квартал')).toBeCloseTo(0.811, 3);
    expect(titleScore('call sam', 'Call Sara')).toBeCloseTo(0.775, 3);
    expect(titleScore('позвонить маме', 'Позвонить папе')).toBeCloseTo(0.846, 3);
  });

  it('lists at most three candidates, best first', () => {
    expect(result('budget', ['Budget plan for the year', 'Budget plan', 'Budget review', 'Budget meeting notes']))
      .toEqual(['some', 'Budget plan', 'Budget review', 'Budget meeting notes']);
  });

  it('matches nothing when nothing was said or there are no tasks', () => {
    expect(result('', ['Report'])).toEqual(['none']);
    expect(result('the', ['The'])).toEqual(['none']);
    expect(result('report', [])).toEqual(['none']);
  });
});
