/**
 * The demo world and night detail, from fixtures (PAR-167). Only a labs build loads this file: `_layout.tsx`
 * installs it behind the flag, and the tests install it in `test/setup-demo.ts`.
 */
import { demoMonthEvents, demoNightDetail, demoWorld, type Scenario } from '@parabolic/fixtures';
import { NEUTRAL_BIAS } from '@parabolic/scheduler';
import { MINUTE } from '@parabolic/shared';
import type { DemoSource } from './demo';
import { deviceTimeZone } from './device-time-zone';
import type { ClockMode, Data } from './store';

function world(scenario: Scenario, adaptToHealth: boolean | undefined, clockMode: ClockMode): Data {
  const ref = Date.now();
  const w = demoWorld(ref, { timeZone: deviceTimeZone(), scenario, clock: '10:40', adaptToHealth });
  return {
    demo: true,
    scenario,
    clockMode,
    now: clockMode === 'device' ? ref : w.now,
    day0: w.day0,
    settings: w.settings,
    projects: w.projects,
    tasks: w.tasks,
    events: [...w.events, ...demoMonthEvents(w.day0, w.settings.timeZone)],
    samples: w.samples,
    reports: w.reports,
    estimateDays: [],
    milestones: [], planProposals: [], agentEvents: [],
    sessions: [{
      id: 'seed-session', taskId: 'l0', startedAt: w.now - 115 * MINUTE, endedAt: w.now - 60 * MINUTE, plannedMin: 50, activeMin: 55,
      interruptions: 1, outcome: 'done', focusRating: 4, estimateFeel: 'longer',
    }],
    activeFocus: null,
    recommendations: [],
    repeatTimes: {},
    bias: NEUTRAL_BIAS,
    lastProjectId: 'polymath',
    skipped: [],
    lateAccepted: [],
    dismissedConflicts: [],
    toast: null,
    selectedDay: w.day0,
    dayLabels: [],
  };
}

export const demoWorldSource: DemoSource = { world, night: demoNightDetail };
