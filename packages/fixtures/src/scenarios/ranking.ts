/** Ranking scenarios (spec section 9): partial orders, membership and reasons, never exact scores. */
import { SHORT, USUAL, base, day } from './readiness';
import type { RankingScenario } from './types';
import { nights, type TaskSpec, type WorldSpec } from './world';

const TYPICAL = [...base(27), USUAL];
const LOW: Partial<WorldSpec> = { checkIn: { energy: 25, fatigue: 80 } };
const LOW_NIGHTS = [...base(25), ...nights(3, SHORT, { wobble: false })];
const RESTED = [...base(27), { asleep: '8h20', onset: '22:40', hrv: 74, rhr: 53 }];
const RESTED_CHECKIN: Partial<WorldSpec> = { checkIn: { energy: 90, fatigue: 10 } };
const m = (id: string, minutes: number, extra: Partial<TaskSpec> = {}): TaskSpec => ({ id, minutes, demand: 'medium', ...extra });
const LIGHT_OR_DEEP = [m('light', 25, { demand: 'low' }), m('deep', 60, { demand: 'high', kind: 'deep', importance: 60 })];
const LONG_DEEP = [m('deep', 180, { demand: 'high', kind: 'deep', importance: 70 }), m('a', 30, { demand: 'low' })];
const CLOCK_CHANGE: Partial<WorldSpec> = { date: '2026-10-25', clock: '10:30', tasks: [m('fit', 30), m('nofit', 45, { importance: 65 })] };

export const RANKING_SCENARIOS: RankingScenario[] = [
  { name: 'puts a task due today ahead of a more important one',
    world: day(TYPICAL, { tasks: [m('a', 30, { importance: 60, due: '13:00' }), m('b', 30, { importance: 80 })] }),
    expect: { first: 'a', reasonIncludes: [{ task: 'a', text: 'Due at 13:00 today.' }] } },
  // K2 and its contrast: the same two tasks swap order with capacity alone.
  { name: 'prefers light work at low capacity',
    world: day(LOW_NIGHTS, { ...LOW, tasks: LIGHT_OR_DEEP }), expect: { before: [['light', 'deep']] } },
  { name: 'prefers the same deep work on a rested day',
    world: day(RESTED, { ...RESTED_CHECKIN, tasks: LIGHT_OR_DEEP }), expect: { before: [['deep', 'light']] } },
  { name: 'never ranks a blocked task',
    world: day(TYPICAL, { tasks: [m('a', 30), m('b', 30, { dependsOn: ['a'] })] }),
    expect: { blocked: ['b'], notRanked: ['b'] } },
  { name: 'ranks the task that unblocks others above an equal one',
    world: day(TYPICAL, { tasks: [m('a', 30), m('c', 30), m('b', 30, { dependsOn: ['a'] }), m('d', 30, { dependsOn: ['a'] })] }),
    expect: { before: [['a', 'c']], reasonIncludes: [{ task: 'a', text: 'unblocks 2 tasks' }] } },
  { name: 'defers a snoozed task',
    world: day(TYPICAL, { tasks: [m('a', 30, { snoozedUntil: '15:00' }), m('b', 30)] }),
    expect: { deferred: ['a'], notRanked: ['a'] } },
  { name: 'leaves finished tasks out',
    world: day(TYPICAL, { tasks: [m('a', 30, { status: 'done' }), m('b', 30)] }),
    expect: { notRanked: ['a'] } },
  { name: 'fits the task to a short opening between meetings',
    world: day(TYPICAL, { events: [{ id: 'm1', from: '11:05', to: '12:00' }], tasks: [m('short', 20), m('long', 60)] }),
    expect: { first: 'short' } },
  { name: 'saves deep work for a strong morning',
    world: day(RESTED, { clock: '09:30', checkIn: { energy: 90, fatigue: 10 },
      tasks: [m('deep', 60, { demand: 'high', kind: 'deep', importance: 60 }), m('admin', 60, { demand: 'low', importance: 60 })] }),
    expect: { first: 'deep', reasonIncludes: [{ task: 'deep', text: 'It needs deep focus' }] } },
  // K9 and its contrast: only the 11:00 meeting on the clock-change day puts the shorter, less important task first.
  { name: 'finds the opening on the autumn clock change day',
    world: day(TYPICAL, { ...CLOCK_CHANGE, events: [{ id: 'm1', from: '11:00', to: '12:00' }] }), expect: { first: 'fit' } },
  { name: 'ranks the more important task first on the clock change day without the meeting',
    world: day(TYPICAL, CLOCK_CHANGE), expect: { first: 'nofit' } },
  { name: 'still explains every task without a wearable',
    world: day([], { tasks: [m('a', 30), m('b', 30, { demand: 'low' })] }),
    expect: { capacityConfidence: 'low', reasonIncludes: [{ task: 'a', text: 'Capacity is a rough estimate today' }] } },
  { name: 'keeps an approved time in the plan',
    world: day(TYPICAL, { tasks: [m('a', 30, { scheduledAt: '15:00' }), m('b', 30)] }),
    expect: { plannedToday: ['a'], plannedAt: [{ task: 'a', at: '15:00' }] } },
  // K12 and its contrast: the same long deep task is planned on a rested day.
  { name: 'leaves a long deep task out of a low-capacity day',
    world: day(LOW_NIGHTS, { ...LOW, tasks: LONG_DEEP }), expect: { notPlannedToday: ['deep'], plannedToday: ['a'] } },
  { name: 'plans the same long deep task on a rested day',
    world: day(RESTED, { ...RESTED_CHECKIN, tasks: LONG_DEEP }), expect: { plannedToday: ['deep', 'a'] } },
];
