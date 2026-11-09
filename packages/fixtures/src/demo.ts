/**
 * Demo scenario: a founder balancing an AI startup, client work, training and study.
 * Everything is generated relative to a given local day so tests and the app
 * always see "today". Deterministic: no Math.random, no Date.now.
 */
import {
  DAY_MS, MINUTE, addDays, atMinuteOfDay, startOfDay,
} from './util';
import { sleepCycles } from '@parabolic/scheduler';
import { toWall } from '@parabolic/shared';
import type {
  Demand, EngineSettings, FixedEvent, HealthMetric, HealthSample, Instant, NightDetail, Project, SleepSegment, SleepStage, SleepStageMinutes, SubjectiveReport, Task, WorkKind,
} from '@parabolic/shared';
import { DEFAULT_SETTINGS, METRIC_UNIT } from '@parabolic/shared';

export const PROJECTS: Project[] = [
  { id: 'studio', name: 'DFRNT Studio', goal: 'Reach €10,000 monthly revenue' },
  { id: 'parabolic', name: 'Parabolic OS', goal: 'Ship the first functional MVP' },
  { id: 'physical', name: 'Physical Performance', goal: 'Strength-train three times a week for 12 weeks' },
  { id: 'polymath', name: 'Polymath Learning', goal: 'Complete the systems-thinking curriculum' },
];

type Due = [dayOffset: number, hhmm: string];
interface Seed {
  id: string; projectId: string; title: string; kind: WorkKind; demand: Demand;
  importance: number; urgency: number; estimateMin: number; due?: Due; dependsOn?: string[];
  description: string; firstStep: string; contribution: string; steps: string[]; milestoneId?: string; done?: boolean;
}

const SEEDS: Seed[] = [
  { id: 's1', projectId: 'studio', title: 'Build the acquisition engine', kind: 'deep', demand: 'high', importance: 92, urgency: 70, estimateMin: 50, due: [3, '18:00'], milestoneId: 's-m2',
    description: 'Set up the outreach system, refine the ICP and draft messaging for 20 prospects.',
    firstStep: 'Write the ICP in five lines: industry, size, trigger event, budget, buyer.',
    contribution: '20 qualified prospects ≈ 2 new retainers, the gap to €10k/mo.',
    steps: ['Define the ICP in five lines', 'Pull 20 prospects from the lead sheet', 'Draft an opener and two follow-ups', 'Add tracking columns to the sheet'] },
  { id: 's2', projectId: 'studio', title: 'Send Kova proposal revisions', kind: 'comms', demand: 'medium', importance: 84, urgency: 88, estimateMin: 25, due: [0, '14:30'], milestoneId: 's-m3',
    description: 'Kova asked for a phased scope and a lower first invoice before this afternoon’s review.',
    firstStep: 'Split the scope table into Phase 1 and Phase 2.',
    contribution: 'Kova is a €3,000/mo retainer, the largest single step to €10k.',
    steps: ['Split scope into two phases', 'Recalculate the Phase 1 fee', 'Rewrite the summary paragraph', 'Send and log it'] },
  { id: 's3', projectId: 'studio', title: 'Invoice Halden for October', kind: 'admin', demand: 'low', importance: 50, urgency: 78, estimateMin: 10, due: [1, '12:00'],
    description: 'Monthly retainer invoice. Hours are already logged.', firstStep: 'Duplicate last month’s invoice and update the period.',
    contribution: 'Keeps €2,400/mo of cash flow on schedule.', steps: ['Duplicate last invoice', 'Update period and hours', 'Send to Halden accounts'] },
  { id: 's4', projectId: 'studio', title: 'Draft the Kova rebrand case study', kind: 'creative', demand: 'high', importance: 68, urgency: 35, estimateMin: 60, due: [6, '18:00'], milestoneId: 's-m4',
    description: 'Turn the Kova project into a 600-word case study with three before/after visuals.', firstStep: 'List the three numbers that changed after the rebrand.',
    contribution: 'Case studies lift reply-to-call rates on outbound.', steps: ['List three outcome numbers', 'Write the problem paragraph', 'Pick visuals', 'Draft 600 words'] },
  { id: 's5', projectId: 'studio', title: 'Write outreach batch 1', kind: 'comms', demand: 'medium', importance: 85, urgency: 58, estimateMin: 40, due: [4, '18:00'], dependsOn: ['s1'], milestoneId: 's-m2',
    description: 'Personalised first emails to the top 10 prospects from the ICP list.', firstStep: 'Sort the prospect sheet by trigger event.',
    contribution: 'The first real test of the acquisition engine.', steps: ['Sort prospects', 'Emails 1–5', 'Emails 6–10', 'Schedule sends'] },
  { id: 's6', projectId: 'studio', title: 'Prepare the Halden call agenda', kind: 'comms', demand: 'low', importance: 62, urgency: 92, estimateMin: 15, due: [0, '11:45'],
    description: 'Monthly review: results, next month’s priorities, and the analytics upsell.', firstStep: 'Pull October’s three key metrics into the agenda doc.',
    contribution: 'A sharp review protects the retainer and opens the upsell.', steps: ['Pull three key metrics', 'List priorities', 'One line on the upsell'] },
  { id: 's7', projectId: 'studio', title: 'Rework the retainer pricing page', kind: 'creative', demand: 'medium', importance: 74, urgency: 30, estimateMin: 45, due: [9, '18:00'],
    description: 'Three tiers with clear scope, replacing the “contact us” page.', firstStep: 'Write the one-line promise for each tier.',
    contribution: 'Clear tiers shorten sales calls and anchor higher prices.', steps: ['Tier promises', 'Scope per tier', 'Prices', 'Update the page'] },
  { id: 'p1', projectId: 'parabolic', title: 'Design onboarding flow v2', kind: 'creative', demand: 'high', importance: 86, urgency: 52, estimateMin: 90, due: [5, '18:00'], milestoneId: 'p-m5',
    description: 'Connect calendar, set objectives, first recommendation. Setup under 90 seconds.', firstStep: 'Sketch the three screens on one page, no detail.',
    contribution: 'Onboarding is the last MVP screen without a design.', steps: ['Sketch screens', 'Write copy', 'Design calendar connect', 'Prototype the transition'] },
  { id: 'p2', projectId: 'parabolic', title: 'Implement capacity scoring on device', kind: 'deep', demand: 'high', importance: 95, urgency: 55, estimateMin: 90, due: [7, '18:00'], dependsOn: ['p4'], milestoneId: 'p-m4',
    description: 'Wire the scheduler package to real health samples.', firstStep: 'Write the adapter from HealthSample to DailySignals.',
    contribution: 'The core of the product.', steps: ['Adapter', 'Baselines', 'Tests for three scenarios', 'Wire to the feed'] },
  { id: 'p3', projectId: 'parabolic', title: 'Fix menu-bar sync bug #142', kind: 'deep', demand: 'medium', importance: 72, urgency: 74, estimateMin: 30, due: [2, '18:00'],
    description: 'Tasks completed on mobile reappear on macOS after sleep.', firstStep: 'Reproduce with the wake-from-sleep script and capture logs.',
    contribution: 'Blocks the waitlist demo recording.', steps: ['Reproduce', 'Find the stale cache path', 'Patch and add a regression test'] },
  { id: 'p4', projectId: 'parabolic', title: 'Freeze the MVP scope doc', kind: 'deep', demand: 'high', importance: 86, urgency: 64, estimateMin: 50, due: [2, '18:00'], milestoneId: 'p-m3',
    description: 'Decide what ships in v0.1 and what waits. One page, final.', firstStep: 'List every feature on one page and mark each in or out.',
    contribution: 'Unblocks on-device capacity scoring.', steps: ['List features', 'Mark in or out', 'Write non-goals', 'Set the v0.1 date'] },
  { id: 'p5', projectId: 'parabolic', title: 'Reply to beta tester feedback', kind: 'comms', demand: 'low', importance: 48, urgency: 55, estimateMin: 20, due: [3, '18:00'],
    description: 'Six threads waiting, two over a week old.', firstStep: 'Answer the two oldest threads first.',
    contribution: 'Keeps the waitlist warm before launch.', steps: ['Two oldest', 'Remaining four', 'Tag requests'] },
  { id: 'p6', projectId: 'parabolic', title: 'Record the 2-minute waitlist demo', kind: 'creative', demand: 'medium', importance: 72, urgency: 30, estimateMin: 35, due: [10, '18:00'], dependsOn: ['p3'], milestoneId: 'p-m6',
    description: 'Screen recording of feed → focus → completion.', firstStep: 'Write the six-beat script on one card.',
    contribution: 'First public proof that the MVP works.', steps: ['Script', 'Record two takes', 'Trim and export'] },
  { id: 'p7', projectId: 'parabolic', title: 'Triage GitHub issues', kind: 'admin', demand: 'low', importance: 38, urgency: 28, estimateMin: 15,
    description: 'Label and close stale issues.', firstStep: 'Close anything older than 30 days with no repro.', contribution: 'Keeps the backlog honest.', steps: ['Close stale', 'Label the rest'] },
  { id: 'f1', projectId: 'physical', title: 'Mobility and core, 20 minutes', kind: 'physical', demand: 'low', importance: 55, urgency: 52, estimateMin: 20, due: [0, '18:00'], milestoneId: 'ph-m3',
    description: 'Hips, thoracic spine, dead bugs.', firstStep: 'Lay out the mat and start the 90/90 hip flow.',
    contribution: 'Keeps you training three times a week without niggles.', steps: ['Hip flow', 'Thoracic rotations', 'Dead bugs', 'Side planks'] },
  { id: 'f2', projectId: 'physical', title: 'Plan strength block 3', kind: 'admin', demand: 'medium', importance: 60, urgency: 40, estimateMin: 25, due: [5, '18:00'], milestoneId: 'ph-m2',
    description: 'Four weeks of progression for squat, bench and row.', firstStep: 'Copy block 2 and raise top sets by 2.5 kg.',
    contribution: 'Next block starts Monday.', steps: ['Copy block 2', 'Set progression', 'Schedule sessions'] },
  { id: 'f3', projectId: 'physical', title: 'Meal prep for the week', kind: 'physical', demand: 'low', importance: 50, urgency: 58, estimateMin: 45, due: [1, '20:00'], milestoneId: 'ph-m3',
    description: 'Cook protein and grains for four days.', firstStep: 'Write the shopping list from the base template.',
    contribution: 'Protein targets stay on track on busy client days.', steps: ['Shopping list', 'Cook', 'Portion'] },
  { id: 'f4', projectId: 'physical', title: 'Ten-minute walk outside', kind: 'physical', demand: 'low', importance: 34, urgency: 40, estimateMin: 10, due: [0, '21:00'],
    description: 'Daylight and movement between work blocks.', firstStep: 'Shoes on, door open.', contribution: 'A deliberate reset between blocks.', steps: ['Walk for ten minutes'] },
  { id: 'l0', projectId: 'polymath', title: 'Read Thinking in Systems, ch. 3', kind: 'learning', demand: 'medium', importance: 54, urgency: 30, estimateMin: 50, done: true,
    description: 'Stocks, flows and delays.', firstStep: 'Open to page 1.', contribution: 'Module 5 reading.', steps: [] },
  { id: 'l1', projectId: 'polymath', title: 'Read Thinking in Systems, ch. 4', kind: 'learning', demand: 'medium', importance: 54, urgency: 26, estimateMin: 40,
    description: 'Why systems surprise us. 32 pages.', firstStep: 'Read the chapter summary, then start at page 1.', contribution: 'Reading for module 6 of 12.', steps: ['Summary', 'Pages 1–16', 'Pages 17–32', 'Mark three passages'] },
  { id: 'l2', projectId: 'polymath', title: 'Write the feedback-loops synthesis note', kind: 'creative', demand: 'high', importance: 64, urgency: 30, estimateMin: 30, dependsOn: ['l1'],
    description: 'One page linking feedback loops to the Parabolic engine.', firstStep: 'Write the one-sentence thesis.', contribution: 'Turns reading into a note you will reuse.', steps: ['Thesis', 'Map two loops', 'Link to the engine'] },
  { id: 'l3', projectId: 'polymath', title: 'Module 6 problem set', kind: 'learning', demand: 'high', importance: 58, urgency: 56, estimateMin: 50, due: [4, '18:00'],
    description: 'Five stock-and-flow modelling problems.', firstStep: 'Do problem 1 on paper first.', contribution: 'Completes module 6.', steps: ['Problem 1', 'Problems 2–3', 'Problems 4–5', 'Check answers'] },
  { id: 'l4', projectId: 'polymath', title: 'Review flashcards', kind: 'learning', demand: 'low', importance: 38, urgency: 44, estimateMin: 10,
    description: '38 cards due.', firstStep: 'Open the deck and start.', contribution: 'Keeps earlier modules retrievable.', steps: ['Review all due cards'] },
];

const hm = (s: string) => {
  const [h, m] = s.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};
const at = (day0: Instant, offset: number, hhmm: string, tz: string) => atMinuteOfDay(addDays(day0, offset, tz), hm(hhmm), tz);

export function demoTasks(day0: Instant, tz: string): Task[] {
  const created = addDays(day0, -3, tz);
  return SEEDS.map(s => ({
    id: s.id, title: s.title, description: s.description, projectId: s.projectId,
    importance: s.importance, urgency: s.urgency, estimateMin: s.estimateMin, baseEstimateMin: s.estimateMin,
    demand: s.demand, kind: s.kind, deadline: s.due ? at(day0, s.due[0], s.due[1], tz) : undefined,
    dependsOn: s.dependsOn ?? [], status: s.done ? 'done' : 'todo', firstStep: s.firstStep, contribution: s.contribution,
    milestoneId: s.milestoneId, steps: s.steps.map((text, i) => ({ id: `${s.id}-${i}`, text, done: false })),
    skipCount: 0, createdAt: created, updatedAt: created, completedAt: s.done ? at(day0, 0, '09:40', tz) : undefined,
  }));
}

type Ev = [id: string, title: string, detail: string, day: number, from: string, to: string, kind: FixedEvent['kind']];
const EVENTS: Ev[] = [
  ['e1', 'Morning routine', 'Walk and breakfast', 0, '07:30', '08:30', 'personal'],
  ['e2', 'Coffee with Elena', 'Investor intro', 0, '10:00', '10:30', 'meeting'],
  ['e3', 'Client call: Halden', 'Monthly review', 0, '11:45', '12:30', 'meeting'],
  ['e4', 'Lunch', 'Away from the desk', 0, '12:30', '13:30', 'personal'],
  ['e5', 'Design review: Kova', 'Brand system', 0, '15:00', '15:45', 'meeting'],
  ['e6', 'Gym: upper body', 'Block 2, week 7', 0, '18:30', '19:30', 'training'],
  ['e7', 'Dinner with friends', '', 0, '20:30', '22:00', 'personal'],
  ['t1', 'Kova kickoff', 'If signed', 1, '09:30', '10:30', 'meeting'],
  ['t2', 'Lunch', '', 1, '13:00', '14:00', 'personal'],
  ['t3', 'Podcast recording', 'Founders’ Table, ep. 12', 1, '16:00', '17:00', 'meeting'],
  ['t4', 'Gym: lower body', 'Block 2, week 7', 1, '18:30', '19:30', 'training'],
];

export function demoEvents(day0: Instant, tz: string): FixedEvent[] {
  return EVENTS.map(([id, title, detail, d, a, b, kind]) => ({
    id, title, detail: detail || undefined, start: at(day0, d, a, tz), end: at(day0, d, b, tz), source: 'device_calendar', calendarId: 'demo', kind,
  }));
}

/**
 * A weekly rhythm for the rest of the month so every calendar day has content.
 * Skips today and tomorrow, which `demoEvents` defines in detail.
 */
type Weekly = [weekday: number, title: string, from: string, to: string, kind: FixedEvent['kind']];
const WEEKLY: Weekly[] = [
  [1, 'Team standup', '09:30', '09:45', 'meeting'],
  [1, 'Gym: upper body', '18:30', '19:30', 'training'],
  [2, 'Client call: Halden', '11:00', '11:45', 'meeting'],
  [2, 'Deep-work block', '14:00', '16:00', 'personal'],
  [3, 'Kova sync', '10:00', '10:30', 'meeting'],
  [3, 'Product review', '16:00', '17:00', 'meeting'],
  [3, 'Gym: lower body', '18:30', '19:30', 'training'],
  [4, 'Investor coffee', '09:00', '09:45', 'meeting'],
  [4, 'Language lesson', '19:00', '20:00', 'personal'],
  [5, 'Weekly review', '16:00', '16:45', 'meeting'],
  [5, 'Gym: full body', '18:00', '19:00', 'training'],
  [5, 'Dinner out', '20:30', '22:00', 'personal'],
  [6, 'Long run', '09:00', '10:30', 'training'],
  [6, 'Brunch with Marta', '12:00', '13:30', 'personal'],
  [0, 'Family call', '18:00', '18:45', 'personal'],
];

export function demoMonthEvents(day0: Instant, tz: string, span = 35): FixedEvent[] {
  const out: FixedEvent[] = [];
  for (let d = -span; d <= span; d++) {
    if (d === 0 || d === 1) continue;
    const day = addDays(day0, d, tz);
    const wd = toWall(day, tz).weekday;
    for (const [w, title, a, b, kind] of WEEKLY) {
      if (w !== wd) continue;
      out.push({ id: `m${d}-${title}`, title, start: at(day0, d, a, tz), end: at(day0, d, b, tz), source: 'device_calendar', calendarId: 'demo', kind });
    }
  }
  return out;
}

/* ---------- Health: a personal baseline plus today's scenario ---------- */

export type Scenario = 'typical' | 'rested' | 'short_sleep' | 'no_wearable';

export interface TodaySignals {
  sleepMin: number; consistency: number; hrvMs: number; restingHr: number; steps: number;
  energy?: number; fatigue?: number;
}
export const SCENARIOS: Record<Exclude<Scenario, 'no_wearable'>, TodaySignals> = {
  typical: { sleepMin: 468, consistency: 82, hrvMs: 72, restingHr: 54, steps: 4200, energy: 78, fatigue: 22 },
  rested: { sleepMin: 500, consistency: 88, hrvMs: 73, restingHr: 53, steps: 6200, energy: 90, fatigue: 15 },
  short_sleep: { sleepMin: 310, consistency: 52, hrvMs: 52, restingHr: 62, steps: 2100, energy: 38, fatigue: 70 },
};
/** The personal norm the 28-day history oscillates around. */
export const BASELINE = { sleepMin: 450, hrvMs: 64, restingHr: 56 };

/** Deterministic wobble in [-1, 1]. */
const wobble = (i: number, salt: number) => Math.sin(i * 12.9898 + salt * 78.233) * 0.5 + Math.sin(i * 4.1414 + salt) * 0.5;

function sample(metric: HealthMetric, value: number, start: Instant, end: Instant, source = 'demo'): HealthSample {
  return { id: `${source}:${metric}:${start}`, metric, value: Math.round(value), unit: METRIC_UNIT[metric], source, start, end, quality: 'high' };
}

/** The demo night that arrives without phases, a few days back, so that state can be seen. */
export const DEMO_NIGHT_WITHOUT_STAGES = -3;

/** Stored shape of a night: minutes per phase and the cycle count. */
function nightSummary(segments: SleepSegment[]): { stages: SleepStageMinutes; cycles: number } {
  const of = (stage: SleepStage) => Math.round(segments.filter(s => s.stage === stage).reduce((n, s) => n + s.end - s.start, 0) / MINUTE);
  return { stages: { deep: of('deep'), rem: of('rem'), light: of('light'), awake: of('awake') }, cycles: sleepCycles(segments).length };
}

/** A plausible night: 90-minute cycles, deep early, REM growing later, one short waking in the third cycle. */
export function demoNightSegments(night: { start: Instant; end: Instant }): SleepSegment[] {
  const out: SleepSegment[] = [];
  const push = (stage: SleepStage, min: number, from: Instant): Instant => {
    const end = Math.min(night.end, from + min * MINUTE);
    if (end > from) out.push({ start: from, end, stage });
    return end;
  };
  let t = night.start;
  for (let cycle = 0; t < night.end; cycle++) {
    t = push('light', 20, t);
    t = push('deep', Math.max(8, 36 - cycle * 10), t);
    t = push('light', 22, t);
    if (cycle === 2) t = push('awake', 4, t);
    t = push('rem', 10 + cycle * 7, t);
  }
  return out;
}

/** The live read in demo mode. `staged` is false for a night that came without phases. */
export function demoNightDetail(night: { start: Instant; end: Instant }, staged: boolean): NightDetail {
  const heartRate: NightDetail['heartRate'] = [];
  const span = night.end - night.start;
  for (let at = night.start + 2.5 * MINUTE; at < night.end; at += 5 * MINUTE) {
    const x = (at - night.start) / span;
    heartRate.push({ at, bpm: Math.round(52 + 16 * (x - 0.55) * (x - 0.55) * 4 + wobble(Math.round(x * 100), 6)) });
  }
  return { start: night.start, end: night.end, segments: staged ? demoNightSegments(night) : [], heartRate };
}

/** 28 days of history (for baselines) plus today's readings for the scenario, all before `now`. */
export function demoHealth(day0: Instant, tz: string, scenario: Scenario, days = 28): HealthSample[] {
  if (scenario === 'no_wearable') return [];
  const out: HealthSample[] = [];
  const add = (d: number, s: Omit<TodaySignals, 'energy' | 'fatigue'>) => {
    const day = addDays(day0, d, tz);
    const wake = atMinuteOfDay(day, 7 * 60, tz);
    const night = sample('sleep_duration', s.sleepMin, wake - s.sleepMin * MINUTE, wake);
    out.push(d === DEMO_NIGHT_WITHOUT_STAGES ? night : { ...night, ...nightSummary(demoNightSegments(night)) });
    out.push(sample('sleep_consistency', s.consistency, wake - MINUTE, wake));
    out.push(sample('hrv_rmssd', s.hrvMs, wake - 4 * 60 * MINUTE, wake - 3 * 60 * MINUTE));
    out.push(sample('resting_hr', s.restingHr, wake - 4 * 60 * MINUTE, wake - 3 * 60 * MINUTE));
    out.push(sample('steps', s.steps, atMinuteOfDay(day, 8 * 60, tz), atMinuteOfDay(day, 10 * 60, tz)));
  };
  for (let d = -days; d < 0; d++) {
    add(d, {
      sleepMin: BASELINE.sleepMin + wobble(d, 1) * 40,
      consistency: 78 + wobble(d, 2) * 8,
      hrvMs: BASELINE.hrvMs + wobble(d, 3) * 7,
      restingHr: BASELINE.restingHr + wobble(d, 4) * 2,
      steps: 7000 + wobble(d, 5) * 2500,
    });
  }
  add(0, SCENARIOS[scenario]);
  return out;
}

export function demoReports(day0: Instant, tz: string, scenario: Scenario): SubjectiveReport[] {
  const s = scenario === 'no_wearable' ? SCENARIOS.typical : SCENARIOS[scenario];
  if (s.energy == null && s.fatigue == null) return [];
  return [{ id: `report:${day0}`, recordedAt: atMinuteOfDay(day0, 8 * 60 + 40, tz), energy: s.energy, fatigue: s.fatigue }];
}

export interface DemoWorld {
  day0: Instant;
  now: Instant;
  settings: EngineSettings;
  tasks: Task[];
  events: FixedEvent[];
  samples: HealthSample[];
  reports: SubjectiveReport[];
  projects: Project[];
}

/** A complete demo world for the local day containing `ref`, with the clock at `clock` (HH:MM). */
export function demoWorld(ref: Instant, opts: { timeZone?: string; clock?: string; scenario?: Scenario; adaptToHealth?: boolean } = {}): DemoWorld {
  const tz = opts.timeZone ?? DEFAULT_SETTINGS.timeZone;
  const day0 = startOfDay(ref, tz);
  const scenario = opts.scenario ?? 'typical';
  return {
    day0,
    now: atMinuteOfDay(day0, hm(opts.clock ?? '10:40'), tz),
    settings: { ...DEFAULT_SETTINGS, timeZone: tz, adaptToHealth: opts.adaptToHealth ?? scenario !== 'no_wearable' },
    tasks: demoTasks(day0, tz),
    events: demoEvents(day0, tz),
    samples: demoHealth(day0, tz, scenario),
    reports: demoReports(day0, tz, scenario),
    projects: PROJECTS,
  };
}

export { DAY_MS };
