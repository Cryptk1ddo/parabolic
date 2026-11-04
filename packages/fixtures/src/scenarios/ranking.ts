/** Ranking scenarios (spec section 9): partial orders, membership and reasons, never exact scores. */
import { SHORT, USUAL, base, day } from './readiness';
import type { RankingScenario } from './types';
import { nights, type TaskSpec, type WorldSpec } from './world';

const TYPICAL = [...base(27), USUAL];
const LOW: Partial<WorldSpec> = { checkIn: { energy: 25, fatigue: 80 } };
const LOW_NIGHTS = [...base(25), ...nights(3, SHORT, { wobble: false })];
const RESTED = [...base(27), { asleep: '8h20', onset: '22:40', hrv: 74, rhr: 53 }];
const m = (id: string, minutes: number, extra: Partial<TaskSpec> = {}): TaskSpec => ({ id, minutes, demand: 'medium', ...extra });

export const RANKING_SCENARIOS: RankingScenario[] = [
  { name: 'puts a task due today ahead of a more important one',
    world: day(TYPICAL, { tasks: [m('a', 30, { importance: 60, due: '13:00' }), m('b', 30, { importance: 80 })] }),
    expect: { first: 'a', reasonIncludes: [{ task: 'a', text: 'Due at 13:00 today.' }] } },
  { name: 'prefers light work in a short window at low capacity',
    world: day(LOW_NIGHTS, { ...LOW, events: [{ id: 'm1', from: '11:10', to: '12:00' }],
      tasks: [m('light', 25, { demand: 'low' }), m('deep', 90, { demand: 'high', kind: 'deep', importance: 55 })] }),
    expect: { before: [['light', 'deep']] } },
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
  { name: 'finds the opening on the autumn clock change day',
    world: day(TYPICAL, { date: '2026-10-25', clock: '10:30', events: [{ id: 'm1', from: '11:00', to: '12:00' }], tasks: [m('fit', 30), m('nofit', 45)] }),
    expect: { first: 'fit' } },
  { name: 'still explains every task without a wearable',
    world: day([], { tasks: [m('a', 30), m('b', 30, { demand: 'low' })] }),
    expect: { capacityConfidence: 'low', reasonIncludes: [{ task: 'a', text: 'Capacity is a rough estimate today' }] } },
  { name: 'keeps an approved time in the plan',
    world: day(TYPICAL, { tasks: [m('a', 30, { scheduledAt: '15:00' }), m('b', 30)] }),
    expect: { plannedToday: ['a'] } },
  { name: 'leaves a long deep task out of a low-capacity day',
    world: day(LOW_NIGHTS, { ...LOW, tasks: [m('deep', 180, { demand: 'high', kind: 'deep' }), m('a', 30, { demand: 'low' }), m('b', 30, { demand: 'low' })] }),
    expect: { notPlannedToday: ['deep'] } },
];
