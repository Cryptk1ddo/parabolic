/**
 * Golden vectors, second part (PAR-145): learning, calibration, links, sleep cycles, placement and formatting.
 * Same rules as `build.ts`: fixtures and seeded numbers only, never real health data (rule 7).
 */
import { demoNightSegments, type ScenarioWorld } from '@parabolic/fixtures';
import {
  HOUR, MINUTE, addDays, atMinuteOfDay, formatDeadline, formatDuration, formatHM, fromWall, startOfDay, toWall,
  type FixedEvent, type FocusSession, type HealthSample, type Recommendation, type SleepSegment, type Task,
} from '@parabolic/shared';
import {
  NEUTRAL_BIAS, applySession, computeLinks, createCapacityModel, decideCalibration, defaultWeights, nearestSlots, placementConflicts,
  proposeCalibration, rankNow, sleepCycles, slotAt, slotsFor, type CalibrationCheckIn, type CalibrationSession, type EngineInput, type EstimateBias,
} from '../../src';

/** Seeded numbers in [0, 1): the same sequence every time. */
function seeded(seed: number): () => number {
  let s = seed;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}

const engineInput = (w: ScenarioWorld): EngineInput => ({
  now: w.now, settings: w.settings, tasks: w.tasks, events: w.events, lastProjectId: 'polymath',
  capacity: createCapacityModel({ samples: w.samples, reports: w.reports, events: w.events, settings: w.settings, asOf: w.now }),
});

/** Tasks that differ from `before`, by id. Enough to check a change without storing the whole list twice. */
function changed(before: Task[], after: Task[]): Task[] {
  const was = new Map(before.map(t => [t.id, JSON.stringify(t)]));
  return after.filter(t => was.get(t.id) !== JSON.stringify(t));
}

/* ---------- Learning: applySession ---------- */

function learningVectors(w: ScenarioWorld) {
  const top = rankNow(engineInput(w)).ranked.slice(0, 3).map(s => s.task);
  const cases: { outcome: FocusSession['outcome']; estimateFeel?: FocusSession['estimateFeel']; activeMin: number }[] = [
    { outcome: 'done', estimateFeel: 'longer', activeMin: 50 },
    { outcome: 'partial', estimateFeel: 'shorter', activeMin: 20 },
    { outcome: 'none', estimateFeel: 'accurate', activeMin: 5 },
    { outcome: 'partial', activeMin: 35 },
  ];
  let bias: EstimateBias = { ...NEUTRAL_BIAS };
  let tasks = w.tasks;
  // One after another, so the bias and the re-estimates build on each other the way they do in the app.
  return cases.flatMap((c, i) => {
    const task = top[i % Math.max(1, top.length)];
    if (!task) return [];
    const session: FocusSession = {
      id: `session-${i + 1}`, taskId: task.id, startedAt: w.now + i * HOUR, endedAt: w.now + i * HOUR + c.activeMin * MINUTE,
      plannedMin: task.estimateMin, activeMin: c.activeMin, interruptions: i, outcome: c.outcome, estimateFeel: c.estimateFeel,
    };
    const at = session.endedAt;
    const result = applySession(tasks, session, bias, at);
    const row = { session, biasBefore: bias, at, biasAfter: result.bias, changedTasks: changed(tasks, result.tasks) };
    bias = result.bias;
    tasks = result.tasks;
    return [row];
  });
}

/* ---------- Calibration ---------- */

/** Outcomes and check-in energy that follow sleep and HRV points, with noise. */
function history(n: number): { sessions: CalibrationSession[]; checkIns: CalibrationCheckIn[]; now: number } {
  const r = seeded(7);
  const t0 = fromWall(2026, 1, 1, 8, 0, 'Europe/Rome');
  // Rounded, so the stored input is exactly the input used.
  const draw = () => ({ sleep: Math.round((r() * 2 - 1) * 200) / 10, hrv: Math.round((r() * 2 - 1) * 100) / 10 });
  const p = (pts: { sleep: number; hrv: number }) => 0.5 + 0.01 * (1.8 * pts.sleep + pts.hrv);
  const sessions = Array.from({ length: n }, (_, i) => {
    const points = draw();
    return { id: `s${String(i).padStart(4, '0')}`, startedAt: t0 + i * 6 * HOUR, y: (p(points) > r() ? 1 : 0) as 0 | 1, points, hypotheses: {} };
  });
  const checkIns = Array.from({ length: Math.ceil(n / 4) }, (_, i) => {
    const points = draw();
    return { id: `c${String(i).padStart(4, '0')}`, recordedAt: t0 + i * 24 * HOUR, energy: Math.round(100 * p(points)), points, hypotheses: {} };
  });
  return { sessions, checkIns, now: t0 + (n + 4) * 6 * HOUR };
}

function calibrationVectors() {
  const timeZone = 'Europe/Rome';
  const current = defaultWeights(['sleep', 'hrv']);
  return [12, 60, 240].map(n => {
    const h = history(n);
    const input = { ...h, current, timeZone };
    const outcome = proposeCalibration(input);
    const tooSoon = proposeCalibration({ ...input, lastProposedAt: h.now - 2 * 24 * HOUR });
    const rec: Recommendation | null = outcome.status === 'proposed' ? outcome.recommendation : null;
    const approved = rec ? decideCalibration(rec, 'approved', current, h.now + MINUTE) : null;
    const undone = approved ? decideCalibration(approved.recommendation, 'undone', approved.weights, h.now + 2 * MINUTE) : null;
    const rejected = rec ? decideCalibration(rec, 'rejected', current, h.now + MINUTE) : null;
    return { input, outcome, tooSoon, approved, undone, rejected };
  });
}

/* ---------- Links ---------- */

/** Forty days of sessions on the world's own tasks, one or two a day, with outcomes from a seeded sequence. */
function sessionsFor(w: ScenarioWorld): FocusSession[] {
  const r = seeded(11);
  const tz = w.settings.timeZone;
  const today = startOfDay(w.now, tz);
  const out: FocusSession[] = [];
  for (let d = 40; d >= 1; d--) {
    const day = addDays(today, -d, tz);
    const count = r() < 0.2 ? 0 : r() < 0.5 ? 1 : 2;
    for (let k = 0; k < count; k++) {
      const task = w.tasks[Math.floor(r() * w.tasks.length)];
      if (!task) continue;
      const startedAt = day + (9 + k * 4) * HOUR + Math.floor(r() * 12) * 5 * MINUTE;
      const activeMin = 15 + Math.floor(r() * 10) * 5;
      const roll = r();
      out.push({
        id: `link-session-${d}-${k}`, taskId: task.id, startedAt, endedAt: startedAt + activeMin * MINUTE, plannedMin: 45, activeMin,
        interruptions: Math.floor(r() * 3), outcome: roll < 0.55 ? 'done' : roll < 0.85 ? 'partial' : 'none',
        focusRating: (1 + Math.floor(r() * 5)) as 1 | 2 | 3 | 4 | 5,
      });
    }
  }
  return out;
}

function linksVectors(w: ScenarioWorld) {
  const tz = w.settings.timeZone;
  const sessions = sessionsFor(w);
  const base = { samples: w.samples, sessions, tasks: w.tasks, events: w.events, now: w.now, timeZone: tz };
  const calendarKnownFrom = addDays(startOfDay(w.now, tz), -30, tz);
  return {
    sessions, calendarKnownFrom,
    withCalendar: computeLinks({ ...base, calendarKnownFrom }),
    noCalendar: computeLinks({ ...base, calendarKnownFrom: null }),
    noSessions: computeLinks({ ...base, sessions: [], calendarKnownFrom }),
  };
}

/**
 * Eight weeks made to give the links something to find: nights of different lengths and bedtimes, HRV that moves,
 * some late meetings, later weekends, and sessions that go better after a longer night. Seeded, not from a person.
 */
function variedLinksInput() {
  const tz = 'Europe/Rome';
  const now = fromWall(2026, 11, 5, 10, 0, tz);
  const today = startOfDay(now, tz);
  const r = seeded(23);
  const task: Task = {
    id: 't', title: 'Vector task', projectId: 'p', importance: 50, urgency: 50, estimateMin: 60, baseEstimateMin: 60, demand: 'medium', kind: 'deep',
    dependsOn: [], status: 'todo', steps: [], skipCount: 0, createdAt: 0, updatedAt: 0,
  };
  const samples: HealthSample[] = [];
  const sessions: FocusSession[] = [];
  const events: FixedEvent[] = [];
  for (let d = 56; d >= 1; d--) {
    const day = addDays(today, -d, tz);
    const weekend = [0, 6].includes(toWall(day, tz).weekday);
    const asleep = 330 + Math.floor(r() * 16) * 10;
    const onset = atMinuteOfDay(addDays(day, -1, tz), 22 * 60 + Math.floor(r() * 10) * 10 + (weekend ? 50 : 0), tz);
    samples.push({ id: `night-${d}`, metric: 'sleep_duration', value: asleep, unit: 'min', source: 'vector', start: onset, end: onset + asleep * MINUTE });
    const morning = atMinuteOfDay(day, 7 * 60, tz);
    samples.push({ id: `hrv-${d}`, metric: 'hrv_rmssd', value: 38 + Math.floor(r() * 25), unit: 'ms', source: 'vector', start: morning, end: morning });
    if (r() < 0.3) events.push({ id: `late-${d}`, title: 'Late meeting', start: atMinuteOfDay(day, 18 * 60, tz), end: atMinuteOfDay(day, 19 * 60, tz), source: 'vector', kind: 'meeting' });
    if (r() < 0.9) {
      const startedAt = atMinuteOfDay(day, 10 * 60, tz);
      const activeMin = Math.max(5, Math.min(60, Math.round((asleep - 300) / 4 + r() * 20)));
      sessions.push({ id: `s-${d}`, taskId: 't', startedAt, endedAt: startedAt + activeMin * MINUTE, plannedMin: 60, activeMin, interruptions: 0, outcome: activeMin >= 45 ? 'done' : 'partial' });
    }
  }
  return { samples, sessions, tasks: [task], events, now, timeZone: tz, calendarKnownFrom: addDays(today, -60, tz) as number | null };
}

function variedLinksVectors() {
  const input = variedLinksInput();
  return { input, links: computeLinks(input), noCalendar: computeLinks({ ...input, calendarKnownFrom: null }) };
}

/* ---------- Sleep cycles ---------- */

function sleepCycleVectors() {
  const at = (h: number, m = 0) => Date.UTC(2026, 9, 19, 21, 0) + h * HOUR + m * MINUTE;
  const seg = (stage: SleepSegment['stage'], fromMin: number, toMin: number): SleepSegment => ({ stage, start: at(0, fromMin), end: at(0, toMin) });
  // The last night crosses the hour the clocks go back in Rome (25 Oct 2026, 01:00 UTC).
  const backNight = { start: Date.UTC(2026, 9, 24, 21, 30), end: Date.UTC(2026, 9, 25, 6, 30) };
  const nights: Record<string, SleepSegment[]> = {
    'demo night, 7h30': demoNightSegments({ start: at(0), end: at(7, 30) }),
    'demo night, 4h10': demoNightSegments({ start: at(1), end: at(5, 10) }),
    'demo night across clocks back': demoNightSegments(backNight),
    'no REM': [seg('light', 0, 60), seg('deep', 60, 150), seg('light', 150, 300)],
    'awake only': [seg('awake', 0, 45)],
    'REM block too short to end a cycle': [seg('light', 0, 80), seg('rem', 80, 83), seg('light', 83, 170), seg('rem', 170, 190), seg('light', 190, 300), seg('rem', 300, 320), seg('light', 320, 360)],
    'empty': [],
  };
  return Object.fromEntries(Object.entries(nights).map(([name, segments]) => [name, { segments, cycles: sleepCycles(segments) }]));
}

/* ---------- Placement ---------- */

function placementVectors(w: ScenarioWorld) {
  const input = engineInput(w);
  const top = rankNow(input).ranked.slice(0, 2).map(s => s.task);
  return top.map(task => {
    const near = w.now + 3 * HOUR;
    const free = slotsFor(task.id, input)[0];
    const starts = [w.now - MINUTE, w.now + 15 * MINUTE, near, ...(free ? [free.start] : []), ...(w.events[0] ? [w.events[0].start + 5 * MINUTE] : [])];
    return {
      taskId: task.id, minutes: task.estimateMin, near,
      nearestSlots: nearestSlots(near, task.estimateMin, w.events, w.tasks, w.settings, w.now, { excludeTaskId: task.id }),
      nearestSlotsTwoDays: nearestSlots(near, task.estimateMin, w.events, w.tasks, w.settings, w.now, { count: 5, days: 2 }),
      placementConflicts: starts.map(start => ({ start, conflicts: placementConflicts(start, task.estimateMin, w.events, w.tasks, task.id) })),
      slotAt: starts.map(start => ({ start, slot: slotAt(task.id, start, input) })),
    };
  });
}

/* ---------- Formatting ---------- */

function formatVectorsFor() {
  const zones = ['Europe/Rome', 'America/New_York', 'Asia/Kolkata'];
  const now = Date.UTC(2026, 9, 24, 21, 40);
  const offsets = [-26 * HOUR, -2 * HOUR, 20 * MINUTE, 3 * HOUR, 9 * HOUR, 30 * HOUR, 3 * 24 * HOUR, 9 * 24 * HOUR, 40 * 24 * HOUR];
  return {
    formatDuration: [0, 5, 45, 60, 61, 90, 125, 240, 1440].map(minutes => ({ minutes, text: formatDuration(minutes) })),
    formatHM: zones.flatMap(zone => [0, 7, 13].map(k => { const t = now + k * HOUR; return { t, zone, text: formatHM(t, zone) }; })),
    formatDeadline: zones.flatMap(zone => offsets.map(by => ({ deadline: now + by, now, zone, text: formatDeadline(now + by, now, zone) }))),
  };
}

/* ---------- Files ---------- */

export function buildMoreVectors(worlds: Record<string, ScenarioWorld>): Record<string, unknown> {
  const withTasks = Object.keys(worlds).filter(n => (worlds[n]?.tasks.length ?? 0) > 0);
  const demos = withTasks.filter(n => n.startsWith('demo/'));
  const each = <T>(list: string[], fn: (w: ScenarioWorld) => T): Record<string, T> =>
    Object.fromEntries(list.map(n => [n, fn(worlds[n]!)])); // `list` holds keys of `worlds`
  return {
    'learning.json': { applySession: each(demos, learningVectors), calibration: calibrationVectors(), links: { ...each(demos, linksVectors), 'synthetic/eight varied weeks': variedLinksVectors() } },
    'helpers.json': { sleepCycles: sleepCycleVectors(), format: formatVectorsFor(), placement: each(withTasks, placementVectors) },
  };
}
