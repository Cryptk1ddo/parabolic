import { describe, expect, it } from 'vitest';
import { HOLD_FAB, HOLD_NONE, HOLD_PILL, dictatedTitle, holdRowTop, holdTarget, type HoldLayout } from '../src/state/fab-hold';

// A 360 × 760 portrait screen with the app's default inset: the button sits at (283, 658).
const L: HoldLayout = { fabLeft: 283, fabTop: 658, fab: 52, rows: 4, rowH: 60, rowGap: 4, listGap: 20, side: 24, pillW: 157, pillGap: 10 };
const mid = (i: number) => holdRowTop(L, i) + L.rowH / 2;

describe('holdTarget', () => {
  it('stays on the button while the finger rests where the hold began', () => {
    expect(holdTarget(309, 684, L)).toBe(HOLD_FAB);
    expect(holdTarget(330, 700, L)).toBe(HOLD_FAB);
  });

  it('stacks the rows upwards from just above the button, nearest the thumb last', () => {
    expect(holdRowTop(L, 3) + L.rowH).toBe(L.fabTop - L.listGap);
    expect(holdTarget(300, mid(3), L)).toBe(3);
    expect(holdTarget(300, mid(0), L)).toBe(0);
  });

  it('picks a row anywhere across its width, including its label', () => {
    expect(holdTarget(60, mid(1), L)).toBe(1);
  });

  it('picks the primary pill to the left of the button', () => {
    expect(holdTarget(200, 684, L)).toBe(HOLD_PILL);
  });

  it('picks nothing above the list or far to the left, so letting go there cancels', () => {
    expect(holdTarget(300, holdRowTop(L, 0) - 40, L)).toBe(HOLD_NONE);
    expect(holdTarget(4, mid(2), L)).toBe(HOLD_NONE);
    expect(holdTarget(40, 684, L)).toBe(HOLD_NONE);
  });

  it('treats the gap between two rows as part of one of them', () => {
    const gap = holdRowTop(L, 2) - L.rowGap / 2;
    expect([1, 2]).toContain(holdTarget(300, gap, L));
  });
});

describe('dictatedTitle', () => {
  it('turns spoken words into a tidy task title', () => {
    expect(dictatedTitle('  call the dentist   about Thursday. ')).toBe('Call the dentist about Thursday');
  });

  it('returns nothing when nothing was heard', () => {
    expect(dictatedTitle('   ')).toBe('');
  });
});
