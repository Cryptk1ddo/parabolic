import { describe, expect, it } from 'vitest';
import {
  HOLD_FAB, HOLD_NONE, HOLD_PILL, PHASE, WALKIE, dictatedTitle, dragAt, firstWords, holdRowTop, holdTarget, nextPhase, resolveWaitMs,
  wordCount, type FabEvent, type HoldLayout, type Phase,
} from '../src/state/fab-hold';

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

describe('nextPhase', () => {
  const { idle, arm, live, lock, think, reply } = PHASE;
  const EVENTS: FabEvent[] = ['down', 'move', 'hold', 'up', 'lock', 'send', 'ready', 'close', 'abort'];
  const moves: [Phase, FabEvent, Phase][] = [
    [idle, 'down', arm],
    [arm, 'hold', live], [arm, 'up', idle], [arm, 'move', idle], [arm, 'abort', idle],
    [live, 'up', think], [live, 'lock', lock], [live, 'abort', idle],
    [lock, 'send', think], [lock, 'abort', idle],
    [think, 'ready', reply], [think, 'hold', live], [think, 'close', idle], [think, 'abort', idle],
    [reply, 'hold', live], [reply, 'close', idle], [reply, 'abort', idle],
  ];

  it('follows every row of the state table', () => {
    for (const [from, event, to] of moves) expect(nextPhase(from, event), `${from} ${event}`).toBe(to);
  });

  it('stays put for every event that means nothing in a phase', () => {
    for (const phase of Object.values(PHASE)) {
      for (const event of EVENTS) {
        if (event !== 'abort' && !moves.some(([from, e]) => from === phase && e === event)) expect(nextPhase(phase, event), `${phase} ${event}`).toBe(phase);
      }
    }
  });

  it('cancels on release while armed, and will not lock then', () => {
    expect(nextPhase(live, 'up', true)).toBe(idle);
    expect(nextPhase(live, 'lock', true)).toBe(live);
  });
});

describe('dragAt', () => {
  it('follows the finger left and up, only as far as the track goes', () => {
    expect(dragAt(-40, -20, false)).toEqual({ x: -40, y: -20, armed: false, lock: false });
    expect(dragAt(-500, -500, false)).toMatchObject({ x: -WALKIE.dragMax, y: -WALKIE.lockAt });
    expect(dragAt(30, 30, false)).toMatchObject({ x: 0, y: 0 });
  });

  it('arms at 100 pt and disarms only at 88, so a trembling finger cannot buzz twice', () => {
    expect(dragAt(-99, 0, false).armed).toBe(false);
    expect(dragAt(-100, 0, false).armed).toBe(true);
    expect(dragAt(-89, 0, true).armed).toBe(true);
    expect(dragAt(-88, 0, true).armed).toBe(false);
  });

  it('locks on a drag up, not while armed or when more left than up', () => {
    expect(dragAt(-20, -70, false).lock).toBe(true);
    expect(dragAt(0, -69, false).lock).toBe(false);
    expect(dragAt(-110, -120, false).lock).toBe(false);
    expect(dragAt(-95, -90, true).lock).toBe(false);
    expect(dragAt(-80, -75, false).lock).toBe(false);
  });
});

describe('resolveWaitMs', () => {
  it('waits for the rows to open, then for the skeleton to have been seen', () => {
    expect([0, 100, 260, 261, 459, 460, 5000].map(resolveWaitMs)).toEqual([260, 160, 0, 199, 1, 0, 0]);
  });
});

describe('firstWords', () => {
  it('gives the words so far with single spaces', () => {
    expect(wordCount('  call   Marco\n tomorrow ')).toBe(3);
    expect(wordCount('   ')).toBe(0);
    expect(firstWords('  call   Marco\n tomorrow ', 2)).toBe('call Marco');
    expect(firstWords('call  Marco', 9)).toBe('call Marco');
    expect(firstWords('call Marco', 0)).toBe('');
  });
});
