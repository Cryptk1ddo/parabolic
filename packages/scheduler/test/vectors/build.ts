/**
 * Golden vectors (PAR-145): inputs and the answers the TypeScript engine gives for them, as plain JSON.
 * They are a regression net today and the contract a second engine (a Rust core, or the Mac app's engine) must reproduce.
 * Everything comes from fixtures. No real health data may ever be put here (rule 7).
 * The worlds are small on purpose; the long benchmark worlds are checked against the reference planner in `plan-parity.test.ts`.
 *
 * Regenerate on purpose with `npm run vectors`; `npm test` fails when the engine's answers drift from the stored files.
 */
import {
  READINESS_SCENARIOS, RANKING_SCENARIOS, buildWorld, demoWorld, largeWorld, type Scenario, type ScenarioWorld,
} from '@parabolic/fixtures';
import {
  HOUR, MINUTE, addDays, atMinuteOfDay, dateKey, dayDiff, fromWall, minuteOfDay, offsetMinutes, startOfDay, toWall,
  type HealthMetric, type Recommendation,
} from '@parabolic/shared';
import {
  capacityParts, computeBaseline, createCapacityModel, dailyBudget, decide, energyCurve, freeIntervals, hypothesisFeatures,
  lowCapacityAdjustments, nextWindow, planDays, proposeMove, rankNow, recommendNow, signalState, signalsForDay, sleepNights,
  slotsFor, usualBand, wakeTime, type EngineInput, type Ranking,
} from '../../src';
import { buildMoreVectors } from './build-more';

const REF = Date.UTC(2026, 9, 20, 10, 0);
const DAY = 24 * HOUR;

/* ---------- Worlds: the inputs, stored once and referred to by name ---------- */

function worlds(): Record<string, ScenarioWorld> {
  const out: Record<string, ScenarioWorld> = {};
  const demo = (name: string, ref: number, opts: { scenario?: Scenario; clock?: string; timeZone?: string }) => {
    const { now, settings, tasks, events, samples, reports } = demoWorld(ref, opts);
    out[name] = { now, settings, tasks, events, samples, reports };
  };
  demo('demo/typical', REF, {});
  demo('demo/short-sleep-morning', REF, { scenario: 'short_sleep', clock: '08:40' });
  demo('demo/no-wearable', REF, { scenario: 'no_wearable' });
  // The plan crosses the night the clocks go back in New York (1 Nov 2026) and forward in Sydney (4 Oct 2026).
  demo('demo/new-york-clocks-back', Date.UTC(2026, 9, 31, 15), { timeZone: 'America/New_York', clock: '09:05' });
  demo('demo/sydney-clocks-forward', Date.UTC(2026, 9, 2, 23), { timeZone: 'Australia/Sydney', clock: '14:35' });
  const { now, settings, tasks, events, samples, reports } = largeWorld(REF, 3);
  out['large/69-tasks'] = { now, settings, tasks, events, samples, reports };
  READINESS_SCENARIOS.forEach((s, i) => { out[`readiness/${String(i + 1).padStart(2, '0')} ${s.name}`] = buildWorld(s.world); });
  RANKING_SCENARIOS.forEach((s, i) => { out[`ranking/${String(i + 1).padStart(2, '0')} ${s.name}`] = buildWorld(s.world); });
  return out;
}

/* ---------- Time ---------- */

const ZONES = ['Europe/Rome', 'America/New_York', 'Australia/Sydney', 'Asia/Tokyo', 'Asia/Kolkata'];
/** The six clock changes of 2026 in these zones, and two ordinary days. */
const DATES = [[1, 15], [3, 8], [3, 29], [4, 5], [7, 1], [10, 4], [10, 25], [11, 1]] as const;

function timeVectors() {
  const instants = [];
  for (const [month, day] of DATES) {
    for (let k = 0; k < 8; k++) {
      const t = Date.UTC(2026, month - 1, day, 0, 20) + k * 3 * HOUR;
      for (const zone of ZONES) {
        instants.push({
          t, zone, wall: toWall(t, zone), offsetMinutes: offsetMinutes(t, zone), dateKey: dateKey(t, zone), minuteOfDay: minuteOfDay(t, zone),
          startOfDay: startOfDay(t, zone), addDays: { '-1': addDays(t, -1, zone), '1': addDays(t, 1, zone), '7': addDays(t, 7, zone) },
          atMinuteOfDay: { '150': atMinuteOfDay(t, 150, zone), '1410': atMinuteOfDay(t, 1410, zone) },
          dayDiff: { '+20h': dayDiff(t, t + 20 * HOUR, zone), '+3d': dayDiff(t, t + 3 * DAY, zone), '-36h': dayDiff(t, t - 36 * HOUR, zone) },
        });
      }
    }
  }
  // Wall times that do not exist (clocks forward), happen twice (clocks back), and ordinary ones.
  const walls: [string, number, number, number, number][] = [
    ['Europe/Rome', 3, 29, 2, 30], ['Europe/Rome', 3, 29, 3, 0], ['Europe/Rome', 10, 25, 2, 30], ['Europe/Rome', 10, 25, 3, 0], ['Europe/Rome', 6, 1, 12, 0],
    ['America/New_York', 3, 8, 2, 30], ['America/New_York', 11, 1, 1, 30], ['America/New_York', 11, 1, 0, 0], ['America/New_York', 12, 31, 23, 59],
    ['Australia/Sydney', 10, 4, 2, 30], ['Australia/Sydney', 4, 5, 2, 30], ['Australia/Sydney', 1, 1, 0, 0],
    ['Asia/Tokyo', 3, 29, 2, 30], ['Asia/Kolkata', 10, 25, 2, 30],
  ];
  const fromWalls = walls.map(([zone, month, day, hour, minute]) => ({ zone, year: 2026, month, day, hour, minute, t: fromWall(2026, month, day, hour, minute, zone) }));
  return { instants, fromWall: fromWalls };
}

/* ---------- Signals and capacity ---------- */

const METRICS: HealthMetric[] = ['sleep_duration', 'hrv_rmssd', 'resting_hr'];

function signalVectors(w: ScenarioWorld) {
  const tz = w.settings.timeZone;
  return {
    signalsForDay: signalsForDay(w.samples, w.reports, w.now, tz),
    baseline: computeBaseline(w.samples, w.now, tz),
    wakeTime: wakeTime(w.samples, w.now, tz),
    hypothesisFeatures: hypothesisFeatures(w.samples, w.now, tz),
    signalState: Object.fromEntries(METRICS.map(m => [m, signalState(w.samples, m, w.now, tz)])),
    usualBand: Object.fromEntries(METRICS.map(m => [m, usualBand(w.samples, m, w.now, tz)])),
    sleepNights: sleepNights(w.samples, w.now, tz, 7),
  };
}

const capacityInputs = (w: ScenarioWorld) => ({ samples: w.samples, reports: w.reports, events: w.events, settings: w.settings, asOf: w.now });

function capacityVectors(w: ScenarioWorld) {
  const tz = w.settings.timeZone;
  const model = createCapacityModel(capacityInputs(w));
  const times = [w.now, ...[7, 10, 13, 16, 19, 22].map(h => atMinuteOfDay(w.now, h * 60, tz))];
  return {
    at: times.map(t => ({ t, estimate: model.at(t) })),
    parts: capacityParts(capacityInputs(w), w.now),
    energyCurve30: energyCurve(model, w.now, tz, 30), // every 30 minutes; the app's 10-minute curve is the same function
  };
}

/* ---------- Ranking and planning ---------- */

const engineInput = (w: ScenarioWorld): EngineInput => ({
  now: w.now, settings: w.settings, tasks: w.tasks, events: w.events, lastProjectId: 'polymath', capacity: createCapacityModel(capacityInputs(w)),
});

/** A ranking without the task records it carries: ids are enough to check it, and the inputs are stored once. */
function slimRanking(r: Ranking) {
  return {
    window: r.window, capacity: r.capacity,
    ranked: r.ranked.map(s => ({ taskId: s.task.id, score: s.score, fits: s.fits, restorative: s.restorative, unblocks: s.unblocks.map(t => t.id), factors: s.factors, reason: s.reason })),
    blocked: r.blocked.map(b => ({ taskId: b.task.id, blockers: b.blockers.map(t => t.id) })),
    deferred: r.deferred.map(d => ({ taskId: d.task.id, until: d.until })),
  };
}

function rankingVectors(w: ScenarioWorld) {
  const input = engineInput(w);
  return { rankNow: slimRanking(rankNow(input)), recommendNow: recommendNow(input), lowCapacityAdjustments: lowCapacityAdjustments(input) };
}

function planningVectors(w: ScenarioWorld) {
  const input = engineInput(w);
  const budgetMin = dailyBudget(input.capacity.at(input.now).readiness);
  const top = rankNow(input).ranked.slice(0, 3).map(s => s.task.id);
  const slots = top.map(taskId => ({ taskId, slots: slotsFor(taskId, input) }));

  // One full approval round trip: propose a move, approve it, undo it. Only the moved task is recorded.
  const first = slots.find(s => s.slots.length > 0);
  const slot = first?.slots[0];
  const rec: Recommendation | null = first && slot ? proposeMove(first.taskId, slot, input) : null;
  const moved = (tasks: EngineInput['tasks']) => tasks.find(t => t.id === rec?.taskId) ?? null;
  const approved = rec ? decide(rec, 'approved', w.tasks, w.events, w.now + MINUTE) : null;
  const undone = rec && approved ? decide(approved.recommendation, 'undone', approved.tasks, w.events, w.now + 2 * MINUTE) : null;

  return {
    budgetMin,
    nextWindow: nextWindow(w.now, w.events, w.tasks, w.settings),
    freeIntervalsToday: freeIntervals(w.now, w.now, w.events, w.tasks, w.settings),
    planDays: { budgeted3: planDays(input, 3, { budgetMin }), unbudgeted2: planDays(input, 2) },
    slotsFor: slots,
    move: rec && approved && undone
      ? { proposed: rec, approved: { recommendation: approved.recommendation, task: moved(approved.tasks) }, undone: { recommendation: undone.recommendation, task: moved(undone.tasks) } }
      : null,
  };
}

/* ---------- Files ---------- */

/** Every vector file, by file name. Pure: the same call gives the same files. */
export function buildVectors(): Record<string, unknown> {
  const all = worlds();
  const names = Object.keys(all);
  const withTasks = names.filter(n => (all[n]?.tasks.length ?? 0) > 0);
  const each = <T>(list: string[], fn: (w: ScenarioWorld) => T): Record<string, T> =>
    Object.fromEntries(list.map(n => [n, fn(all[n]!)])); // `list` holds keys of `all`
  return {
    'worlds.json': all,
    'time.json': timeVectors(),
    'signals.json': each(names, signalVectors),
    'capacity.json': each(names, capacityVectors),
    'ranking.json': each(withTasks, rankingVectors),
    'planning.json': each(withTasks, planningVectors),
    ...buildMoreVectors(all),
  };
}

/**
 * Stable text for a vector file: indented for the first levels so a change shows as a small diff,
 * then one record per line. `undefined` fields are dropped, as JSON does.
 */
export function formatVectors(value: unknown, depth = 3): string {
  const write = (v: unknown, level: number, pad: string): string => {
    if (level >= depth || v === null || typeof v !== 'object') return JSON.stringify(v) ?? 'null';
    const inner = `${pad}  `;
    if (Array.isArray(v)) return v.length ? `[\n${v.map(x => inner + write(x, level + 1, inner)).join(',\n')}\n${pad}]` : '[]';
    const entries = Object.entries(v).filter(([, x]) => x !== undefined);
    return entries.length ? `{\n${entries.map(([k, x]) => `${inner}${JSON.stringify(k)}: ${write(x, level + 1, inner)}`).join(',\n')}\n${pad}}` : '{}';
  };
  return `${write(value, 0, '')}\n`;
}
