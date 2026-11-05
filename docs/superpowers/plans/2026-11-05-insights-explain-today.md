# Insights That Explain Today Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the Insights subpages with pages that explain today, using a capacity bridge, a chart made for each signal, the night breakdown, links between sleep and work, and an estimate check.

**Architecture:** New logic is pure and tested: `capacityParts`, `sleepCycles` and `links` in `packages/scheduler`, `estimateCheck` and page sentences in `apps/mobile/src/state`. Screens only render those results. Night detail is read live through an optional provider method and held in component state, never in the store.

**Tech Stack:** TypeScript strict, Vitest 3 (`TZ=UTC`), npm workspaces, Expo SDK 58, Expo Router, Reanimated 4, Gesture Handler 3, `react-native-svg`. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-11-05-insights-explain-today-design.md`. **Design:** Paper file "Parabolic App", page "Insights v2 · proposed". Read each frame's exact values with `get_jsx` and `get_computed_styles`, not from screenshots. Where a frame and the spec differ, the spec wins.

**Issues:** PAR-109 to PAR-121. Task numbers below are the build order, so PAR-120 comes early on purpose.

## Global Constraints

- `packages/scheduler` and `packages/shared` stay pure: no React, RN, Expo, network, storage, `Date.now()`, `Math.random()` or machine zone (rule 1).
- Epoch ms plus an explicit IANA zone, through `@parabolic/shared` helpers. New time logic gets a DST test (rule 2).
- No change to `WEIGHTS`, capacity formula constants or `LOW_CAPACITY_THRESHOLD`.
- Nothing here creates a recommendation or changes a plan (rule 4). A ranked or planned task always shows its reason (rule 5).
- Missing readings are neutral: a gap or dashed mark, never zero or a low value, and they never lower capacity (rule 6). HRV and resting heart rate only compare with the person's own baseline.
- No health data leaves the phone, and none appears in logs (rule 7). No compound, dose or intervention fields (rule 8). No streaks or scores to keep up (rule 9).
- Night segments and the heart rate curve never reach the store or database.
- Colour: code tokens from `paper-tokens.ts`. Cobalt up or more, amber down, over or attention, white only for now, last night or a held item. Phases: light `#9FD6FF`, REM `#38A8FF`, deep `#2F6BFF`, awake `#FFB347`. Never darken amber. Add the phase colours as tokens.
- Charts: bars only from a real baseline, otherwise dots. Two measures never share a plot. Tabular figures for numbers. Hit areas at least 44 pt. UI copy is plain, active and in sentence case.
- Wording for links: "goes with", never "causes".
- Each task is one commit and one issue, under about 400 changed lines where possible. Each commit message says the device check has not been done, because agents cannot do it.
- New exported `UPPER_CASE` constants in tagged scheduler sources carry a `research:` tag with a matching `docs/research/` entry.
- Passing means `npm run ci` exits 0.

## Review Focus

- Clocks change during the night: a 25-hour night still draws, cycles count correctly, and the list adds up. Tested in Task 9.
- Capacity hits a clamp, such as a very low morning at the floor of 5: the steps still add up, through a "Limit" row. Tested in Task 1.
- A link where every day has the same value: zero variance gives "Can't tell yet", never `NaN` or a false "Looks real so far". Tested in Task 11.
- Demo mode is on, or the app first opens late in the day: demo never writes an estimate record, and a late first open still records the 10:00 estimate. Tested in Task 2.
- The person leaves the night screen, or changes night, while a read is running: the late result is ignored and no state is set after leaving. Tested in Task 10.

---

## Before Task 1

- [ ] **Do the Pixel check.** Install the [development build](https://expo.dev/artifacts/eas/InJtxHUGzHNmAqZpFQ1mdubx5qzINfC1AIZLC60oErI.apk), run Metro from the `parabolic-spec` worktree, and tap "Allow new readings". Record which readings arrive, whether sleep stages arrive and which ones, how often heart rate arrives, and the source package name. This is a person's step and it decides Tasks 9 and 10. If phases or heart rate don't arrive, update the spec before those tasks.

- [ ] **Create the branch.** In `/Users/daniel/Downloads/parabolic-spec`, make sure the colour work has landed, then create `feat/par-109-121-insights` from `integrate/fitbit-signals` and merge the latest colour branch into it. Resolve conflicts in `backlog.md` by keeping both sides.

Run: `npm run ci`
Expected: exit 0.

---

### Task 1: PAR-109 Capacity parts

**Files:**
- Create: `packages/scheduler/src/capacity-parts.ts`
- Modify: `packages/scheduler/src/index.ts`, `packages/scheduler/src/capacity.ts` (export the helpers it needs; constants unchanged)
- Test: `packages/scheduler/test/capacity-parts.test.ts`

**Interfaces:**
- Consumes: `CapacityInputs`, `createCapacityModel`, `recoveryScore`, `subjectiveScore`, `meetingLoadPenalty`, `circadian`, `inertiaFactor`.
- Produces:

```ts
export type CapacityPartKey = 'sleep' | 'hrv' | 'resting_hr' | 'sleep_consistency' | 'movement'
  | 'check_in' | 'time_of_day' | 'meetings' | 'limit';
export interface CapacityPart {
  key: CapacityPartKey;
  /** Exact points on the capacity scale. */
  points: number;
  /** Whole points after largest-remainder rounding. */
  shown: number;
  /** No reading or no baseline: 0 points, drawn dashed. */
  missing: boolean;
  /** What the explanation needs, so text and number cannot disagree. */
  facts: { value?: number; baseline?: number; energy?: number; fatigue?: number; score?: number; weight?: number; minutesLeft?: number };
}
export interface CapacityBreakdown { start: number; parts: CapacityPart[]; value: number; bodyShown: number; confidence: Confidence; usedSignals: number; hasCheckIn: boolean }
export function capacityParts(input: CapacityInputs, t: Instant): CapacityBreakdown;
```

- [ ] **Step 1: Write the failing tests**

```ts
it('builds today from the worked example', () => {
  // 41 nights at 7h12, HRV 48.7, resting 58. Last night 6h32, HRV 52, resting 59.6, 6,400 steps.
  // Energy 80, fatigue 28. Woke 06:40. Meetings 14:30-15:30 and 16:00-16:45. t = 14:00.
  const b = capacityParts(worked(), at('14:00'));
  expect(b.start).toBe(50);
  expect(shown(b)).toEqual({ sleep: -4, hrv: 3, resting_hr: -2, movement: 1, check_in: 14, time_of_day: -4, meetings: -3 });
  expect(b.bodyShown).toBe(-2);
  expect(b.value).toBe(55);
});
it('starts at the neutral score with no signals and no check-in', () => {
  const b = capacityParts(noSignals(), at('14:00'));
  expect(b.start).toBe(NEUTRAL_READINESS);
  expect(b.parts.filter(p => p.missing).map(p => p.key)).toEqual(expect.arrayContaining(['sleep', 'hrv', 'resting_hr', 'check_in']));
  expect(b.parts.filter(p => p.missing).every(p => p.shown === 0)).toBe(true);
});
it('counts signals in full when there is no check-in', () => { /* sleep shown -8 for the same night */ });
it('starts at the check-in score when there are no signals', () => { /* start 78, no signal steps counted */ });
it('adds a limit row when a clamp changed the result', () => { /* very low signals near the floor of 5: a limit part exists and the sum holds */ });
it('always adds up to the model across generated worlds', () => {
  for (const world of generatedWorlds(200)) {
    const b = capacityParts(world.input, world.t);
    expect(b.value).toBe(createCapacityModel(world.input).at(world.t).value);
    expect(b.start + b.parts.reduce((n, p) => n + p.shown, 0)).toBe(b.value);
  }
});
it('adds up on the day the clocks go back', () => { /* 25 Oct 2026, Europe/Rome */ });
```

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run packages/scheduler/test/capacity-parts.test.ts`
Expected: FAIL, module not found.

- [ ] **Step 3: Implement `capacityParts`**

Spec section 5 gives the four cases. Signal deltas come from the same arithmetic as `recoveryScore`: extract one helper both call, so they cannot drift, and keep `recoveryScore`'s results identical. `weight` is 0.5 with both a signal score and a check-in, otherwise 1. Time of day is `base × (factor − 1)`, including inertia. Meetings is `−loadPenalty`. If the exact sum differs from the unclamped result, add a `limit` part. Round with largest remainder so that `start + Σ shown === value`. `bodyShown` is the sum of `shown` over the five signal keys.

- [ ] **Step 4: Run the tests and the existing capacity tests**

Run: `npx vitest run packages/scheduler/test/capacity-parts.test.ts packages/scheduler/test/capacity.test.ts packages/scheduler/test/engine.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/scheduler docs/product/backlog.md
git commit -m "feat(PAR-109): capacity parts that always add up to the model"
```

Add a PAR-109 entry to `docs/product/backlog.md` in this and every later task, including its device check.

---

### Task 2: PAR-120 Daily estimate record

Ships early, because the record can only start collecting once it exists. **Needs human review:** export and delete flows.

**Files:**
- Modify: `packages/database/src/migrations.ts` (append a migration; never edit a shipped one), `packages/database/src/` repositories, `packages/shared/src/types.ts`
- Modify: `apps/mobile/src/state/persistence.ts`, `apps/mobile/src/state/export.ts`, `apps/mobile/src/state/store.ts`, `apps/mobile/src/app/data.tsx` (count row)
- Create: `apps/mobile/src/state/estimate-days.ts`
- Test: `apps/mobile/test/estimate-days.test.ts`, `apps/mobile/test/export-delete.test.ts`, `apps/mobile/test/persistence.test.ts`, `packages/database/test/database.test.ts`

**Interfaces:**
- Produces in `@parabolic/shared`: `interface EstimateDay { id: Id; day: Instant; readiness: number; estimateAt10: number; plannedCount: number }`, where `id` is the day's start as a string.
- Produces in the store: `estimateDays: EstimateDay[]`.
- Produces: `estimateDayFor(a: { input: EngineInput; plannedCount: number; existing: EstimateDay[] }): EstimateDay | null`, which returns null when today already has a record.

- [ ] **Step 1: Write the failing tests**

```ts
it('records the 10:00 estimate once a day', () => { /* second call the same day returns null */ });
it('records the 10:00 estimate even when first opened at 21:00', () => {
  expect(estimateDayFor(openedAt('21:00')).estimateAt10).toBe(model.at(at('10:00')).value);
});
it('never records in demo mode', () => { /* store in demo: estimateDays stays [] after an engine run */ });
it('uses the right 10:00 on the day the clocks go back', () => {});
it('includes estimate days in the export', () => { expect(buildExport(s, at, tz).estimateDays).toEqual(s.estimateDays); });
it('deletes estimate days with everything else', () => {});
it('migrates an existing database without losing tasks', () => {});
```

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run apps/mobile/test/estimate-days.test.ts packages/database/test/database.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement**

Add `estimate_days` as a document table in a new migration. Call `estimateDayFor` when the engine first runs each day, outside demo mode, with today's planned task count from the day plan. Bump `EXPORT_VERSION`. Add the count to the Your data screen.

- [ ] **Step 4: Run the tests**

Run: `npm test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git commit -am "feat(PAR-120): record each day's estimate, with export and delete"
```

---

### Task 3: PAR-111 Shared page parts

**Files:**
- Create in `apps/mobile/src/components/insights/parts/`: `verdict.tsx`, `working-row.tsx`, `chart-or-list.tsx`, `use-chart-hold.ts`, `chart-legend.tsx`, `motion.ts`
- Modify: `apps/mobile/src/design/paper-tokens.ts`, `apps/mobile/src/state/persistence.ts` (`META_KEYS`), `apps/mobile/src/state/store.ts`
- Create: `apps/mobile/src/state/chart-hold.ts`
- Test: `apps/mobile/test/chart-hold.test.ts`

**Interfaces:**
- `<Verdict label? value? unit? statement? reason={ReasonPart[]} />`: a number when `value` is set, otherwise a 36/42 `statement` (spec section 3).
- `<WorkingRow title detail? value? tint? onPress? />`: at least 44 pt, chevron when pressable.
- `<ChartOrList title hint? chart={...} list={...} summary={string} />`: Chart and List control. TalkBack focus starts on the list.
- `useChartHold(a: { count: number; x(i: number): number; onChange(i: number | null): void; axis?: 'x' | 'y' }): { gesture; held: SharedValue<number> }`: tick on each index change, restores on release.
- `nearestIndex(x: number, xs: number[]): number`, pure, in `state/chart-hold.ts`.
- Store: `chartHoldSeen: boolean`, saved in `META_KEYS`. The "hold to read" hint shows until it is true.

- [ ] **Step 1: Write failing tests for `nearestIndex`**, including the empty list, a position before the first item and a position after the last.

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run apps/mobile/test/chart-hold.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement.** Lift the gesture from `health-chart.tsx`. Timings come from the "Motion · new charts" frame: dim over 120 ms, restore over 200 ms, `spring.snappy` for rows. Reduce Motion shows everything at once, while holding and ticks still work. Add the phase colours as tokens.

- [ ] **Step 4: Run**

Run: `npm run typecheck && npx vitest run apps/mobile/test/chart-hold.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git commit -am "feat(PAR-111): shared parts for the Insights pages"
```

---

### Task 4: PAR-110 Today page

**Files:**
- Modify: `apps/mobile/src/app/insights-today.tsx`
- Create: `apps/mobile/src/components/insights/bridge.tsx`, `apps/mobile/src/state/insights-today.ts`
- Test: `apps/mobile/test/insights-today.test.ts`

**Interfaces:**
- Consumes: `capacityParts` (Task 1), parts (Task 3).
- Produces:
  - `todayVerdict(b: CapacityBreakdown, stretch: BestStretch | null): ReasonPart[]`
  - `bestStretch(curve: { t: Instant; value: number }[], now: Instant): BestStretch | null`, with `BestStretch = { start: Instant; end: Instant; value: number }`
  - `partExplanation(p: CapacityPart): string`
  - `bridgeRows(b: CapacityBreakdown, opened: CapacityPartKey | 'body' | null): BridgeRow[]`

- [ ] **Step 1: Write the failing tests**

```ts
it('explains the check-in with its own numbers', () => {
  expect(partExplanation(checkIn)).toBe('You said energy 80 and tiredness 28, which scores 78. It counts for half, so it moved today by 14.');
});
it('opens with the body folded, and the rows add up', () => { /* Start, Your body, Your check-in, Time of day, Meetings, Capacity now */ });
it('finds the best stretch left', () => { /* example curve: 16:00 to 18:00 at 60 */ });
it('says nothing about a stretch when the rest of the day is flat within 2 points', () => {});
it('says not poor, just unknown, with no signals', () => { expect(text(todayVerdict(none, null))).toContain('Not poor, just unknown'); });
it('shows missing rows at zero, never as a loss', () => {});
```

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run apps/mobile/test/insights-today.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement the page** from "Today · default, a row opened", "Today · how capacity was built" and "State · Today with no signals". One row open at a time. Your body lists its signals, and each opens its page where one exists. Keep the curve. Add How sure this is. Add the row to the estimate check in Task 13, not now. Keep today's sessions list below the curve only if it is not empty.

- [ ] **Step 4: Run**

Run: `npm test && npm run typecheck && npm run lint`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git commit -am "feat(PAR-110): Today explains how capacity was built"
```

---

### Task 5: PAR-112 Sleep page

**Files:**
- Modify: `apps/mobile/src/components/insights/health-detail.tsx` (route `sleep` to the new page)
- Create: `apps/mobile/src/components/insights/sleep-detail.tsx`, `apps/mobile/src/components/insights/night-windows-chart.tsx`, `apps/mobile/src/state/insights-sleep.ts`
- Test: `apps/mobile/test/insights-sleep.test.ts`

**Interfaces:**
- Consumes: `sleepNights`, `computeBaseline`, `capacityParts`, parts.
- Produces: `sleepPage(a: { samples: HealthSample[]; now: Instant; tz: string; breakdown: CapacityBreakdown }): SleepPage`, with `{ nights: (SleepNight | null)[]; usualOnset: { lo: number; hi: number } | null; usualWake: { lo: number; hi: number } | null; verdict: ReasonPart[]; pointsToday: number; watching: WatchRow[] }`.

- [ ] **Step 1: Write the failing tests**

```ts
it('says why the night was short and what it did to today', () => { /* "48 min later than usual", "4 points" */ });
it('keeps a null for a night with no reading', () => {});
it('lists breathing, skin temperature and lowest heart rate as not counted', () => {});
it('leaves out a watching row with no reading', () => {});
it('places a night across midnight correctly on the day the clocks go back', () => {});
```

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run apps/mobile/test/insights-sleep.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement from the "Sleep · last night" and "Sleep · holding a night" frames.** The list view gives each night's times and length. "Go deeper" shows only screens that exist, so it starts empty and each later task adds its row.

- [ ] **Step 4: Run**

Run: `npm test && npm run typecheck && npm run lint`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git commit -am "feat(PAR-112): Sleep shows when you slept and what it did to today"
```

---

### Task 6: PAR-113 HRV and Resting heart rate pages

**Files:**
- Modify: `apps/mobile/src/components/insights/health-detail.tsx`, `apps/mobile/src/components/insights/health-chart.tsx`
- Create: `apps/mobile/src/components/insights/usual-difference-chart.tsx`, `apps/mobile/src/state/insights-signal.ts`
- Test: `apps/mobile/test/insights-signal.test.ts`

**Interfaces:**
- Consumes: `signalState`, `dailySeries`, `MIN_BASELINE_DAYS`, `capacityParts`.
- Produces: `signalPage(a: { metric: 'hrv_rmssd' | 'resting_hr'; samples; now; tz; breakdown }): SignalPage`, with `{ state: 'ok' | 'learning' | 'none'; series: (number | undefined)[]; range: { lo: number; hi: number } | null; verdict: ReasonPart[]; points: number; nightsSoFar: number; daysOver: number; run: number }`.

- [ ] **Step 1: Write the failing tests**

```ts
it('says inside your usual range and the points it added', () => { /* 52 ms, range 44 to 54, 3 points */ });
it('counts days in a row over your usual', () => { /* resting: run 2, "the second day in a row" */ });
it('tells a day at exactly your usual from a day with no reading', () => {});
it('stays neutral while learning', () => { /* 3 of 5 nights: state learning, points 0, range null */ });
```

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run apps/mobile/test/insights-signal.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement from the "HRV · last night", "Resting heart rate · today" and "State · HRV still learning" frames.** A zero-difference day gets a small neutral dot. The Paper frames show the exact marks.

- [ ] **Step 4: Run**

Run: `npm test && npm run typecheck && npm run lint`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git commit -am "feat(PAR-113): HRV and resting heart rate against your own range"
```

---

### Task 7: PAR-114 Tasks done and Suggestions pages

**Files:**
- Modify: `apps/mobile/src/components/insights/activity-detail.tsx`, `apps/mobile/src/state/insights.ts`
- Create: `apps/mobile/src/components/insights/day-strip-chart.tsx`, `apps/mobile/src/components/insights/moved-row.tsx`
- Test: `apps/mobile/test/insights.test.ts`

**Interfaces:**
- Consumes: `PlanBlock[]` from `useDayPlan` (null beyond the plan's horizon, so treat null as no planned blocks), `doneOn`, recommendation records.
- Produces:
  - `dayBlocks(a: { day: Instant; tz: string; tasks: Task[]; sessions: FocusSession[]; events: FixedEvent[]; plan: PlanBlock[] }): DayBlock[]`, with `DayBlock = { kind: 'done' | 'planned' | 'meeting'; start: Instant; end: Instant; title: string; reason?: string }`
  - `movedItems(a: { day: Instant; tz: string; tasks: Task[]; recs: Recommendation[] }): MovedItem[]`, with `MovedItem = { id: Id; title: string; from: Instant | null; to: Instant | null; accepted: boolean; reason: string; toOtherDay: boolean }`

- [ ] **Step 1: Write the failing tests**

```ts
it('gives every planned task its reason', () => { expect(blocks.filter(b => b.kind === 'planned').every(b => b.reason)).toBe(true); });
it('keeps meetings separate from planned work', () => {});
it('shows where a suggestion was and is now', () => { /* from 11:00, to 13:00 */ });
it('marks a move to another day', () => { /* toOtherDay true */ });
it('keeps a declined suggestion in place with its reason', () => {});
it('places blocks by the wall clock on the day the clocks go back', () => {});
```

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run apps/mobile/test/insights.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement from the "Tasks done · today" and "Suggestions · today" frames.** Reasons come from real records; never invent one. If a planned task has no reason from the planner, use the same fallback the Activity screen uses. Empty states keep the current wording.

- [ ] **Step 4: Run**

Run: `npm test && npm run typecheck && npm run lint`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git commit -am "feat(PAR-114): Tasks done and Suggestions show the shape of the day"
```

---

### Task 8: PAR-115 Estimates page

**Files:**
- Modify: `apps/mobile/src/components/insights/activity-detail.tsx`, `apps/mobile/src/state/insights.ts`
- Create: `apps/mobile/src/components/insights/session-strip-chart.tsx`
- Test: `apps/mobile/test/insights.test.ts`

**Interfaces:**
- Consumes: `estimateOver`, `timeToStart`, `KIND_MIN_SESSIONS`.
- Produces: `sessionLanes(a: { now; tz; tasks; sessions; days: 14 }): SessionLane[]`, with `SessionLane = { kind: WorkKind; overs: number[]; avg: number | null }`, where `avg` is null under `KIND_MIN_SESSIONS`. Also `todayEffect(a: { lanes: SessionLane[]; plan: PlanBlock[]; tasks: Task[] }): { taskId: Id; title: string; plannedMin: number; likelyMin: number } | null`.

- [ ] **Step 1: Write the failing tests**

```ts
it('gives no average under the minimum sessions', () => { /* 2 sessions: avg null */ });
it('names the kind behind the overrun', () => { /* deep +12 */ });
it('works out what it means for a task left today', () => { /* 60 planned, about 72 */ });
it('returns nothing for today with no such task', () => {});
```

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run apps/mobile/test/insights.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement from the "Estimates · last 2 weeks" frame.** Solid dots, never semi-transparent amber. "Nothing here changes your plan" stays.

- [ ] **Step 4: Run**

Run: `npm test && npm run typecheck && npm run lint`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git commit -am "feat(PAR-115): Estimates shows each session and what it means today"
```

---

### Task 9: PAR-116 Night detail and cycles

**Needs human review:** `contracts.ts`, health data handling. Depends on the Pixel check. If phases don't arrive, this task delivers cycles only for sources that send them.

**Files:**
- Modify: `packages/shared/src/contracts.ts`, `packages/shared/src/types.ts`
- Create: `packages/scheduler/src/signals/cycles.ts`
- Modify: `packages/scheduler/src/signals/index.ts`, `apps/mobile/src/health/health-connect-map.ts`, `apps/mobile/src/health/health-connect.ts`, `packages/fixtures/src/mocks.ts`, `docs/research/sleep.md`
- Test: `packages/scheduler/test/signals-cycles.test.ts`, `apps/mobile/test/health-connect.test.ts`

**Interfaces:**
- Produces in `@parabolic/shared`:

```ts
export type SleepStage = 'awake' | 'light' | 'deep' | 'rem';
export interface SleepSegment { start: Instant; end: Instant; stage: SleepStage }
export interface NightDetail { start: Instant; end: Instant; segments: SleepSegment[]; heartRate: { at: Instant; bpm: number }[] }
export type NightRead = { status: 'ok'; detail: NightDetail } | { status: 'unavailable' };
// HealthProvider gains an optional method, so other providers are unaffected:
readNightDetail?(night: TimeRange): Promise<NightRead>;
// HealthSample gains: cycles?: number
```

- Produces: `sleepCycles(segments: SleepSegment[]): { start: Instant; end: Instant }[]`, with `MIN_REM_FOR_CYCLE_MIN` tagged `research: heur.sleep_cycles`.
- Produces: `nightSegments(stages, ...)` and `fiveMinuteMeans(records)` in `health-connect-map.ts`.

- [ ] **Step 1: Write the failing tests**

```ts
it('ends a cycle at the end of a REM block', () => { /* example night: 4 cycles, boundaries 01:42, 03:56, 05:40 */ });
it('counts one cycle for a night with no REM', () => {});
it('returns no cycles for no segments', () => {});
it('holds on a 25-hour night', () => { /* 25 Oct, Europe/Rome: durations add up in ms */ });
it('reduces heart rate to five-minute means', () => {});
it('reports unavailable when the read fails', () => {});
it('never puts segments or the heart rate curve on a sample', () => { expect(JSON.stringify(sleepSamples(records, tz, ref))).not.toContain('segments'); });
```

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run packages/scheduler/test/signals-cycles.test.ts apps/mobile/test/health-connect.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement.** Set `cycles` on the sleep sample at mapping time. `readNightDetail` reads that one night's sleep and heart rate records, never stores them, and catches failures as `unavailable`. Add the `heur.sleep_cycles` entry. Add a night with segments and a night with none to the mock and fixtures, and include stages in the demo world.

- [ ] **Step 4: Run**

Run: `npm test`
Expected: PASS, including `research-register.test.ts`.

- [ ] **Step 5: Commit**

```bash
git commit -am "feat(PAR-116): read one night's detail live and count sleep cycles"
```

---

### Task 10: PAR-117 Night breakdown

**Files:**
- Create: `apps/mobile/src/app/insight/night.tsx`, `apps/mobile/src/components/insights/night-chart.tsx`, `apps/mobile/src/components/insights/use-night-detail.ts`, `apps/mobile/src/state/insights-night.ts`
- Modify: `apps/mobile/src/app/_layout.tsx`, `apps/mobile/src/components/insights/sleep-detail.tsx`
- Test: `apps/mobile/test/insights-night.test.ts`

**Interfaces:**
- Consumes: `NightDetail`, `sleepCycles`, stored `stages` and `cycles`.
- Produces:
  - `useNightDetail(night: TimeRange | null): { state: 'loading' | 'ok' | 'unavailable' | 'none'; detail: NightDetail | null; retry(): void }`
  - `nightPage(a: { samples; now; tz; detail: NightDetail | null }): NightPage`, with `{ totals: SleepStageMinutes | null; ranges: Record<keyof SleepStageMinutes, { lo: number; hi: number } | null>; cycles: number | null; usualCycles: number | null; shape: ShapeRow[]; verdict: ReasonPart[]; list: NightListItem[] }`
  - `readoutAt(detail: NightDetail, t: Instant): { stage: SleepStage; cycle: number; bpm: number | null }`

- [ ] **Step 1: Write the failing tests**

```ts
it('says fewer cycles and which phase left its range', () => { /* "one fewer cycle", "REM fell below your range" */ });
it('adds the night list up to the total time', () => { /* example: 404 min */ });
it('reads a moment', () => { expect(readoutAt(detail, at('03:40'))).toEqual({ stage: 'rem', cycle: 2, bpm: 52 }); });
it('keeps totals when the detail cannot be read', () => {});
it('says a missing phase is not a poor night', () => {});
it('ignores a read that returns after leaving', () => { /* unmount during read: no state update */ });
it('ignores an older read when the night changes', () => {});
```

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run apps/mobile/test/insights-night.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement from the "Depth · Night breakdown", "· holding", "· No phases", "State · Night detail couldn't be read" and "Night breakdown · as a list" frames.** Totals appear at once from stored data, and the chart draws in when the read returns. Hold both charts on one axis. If heart rate is missing, leave out that chart and keep the low point as a row. Label phases "Estimated". Add the row to "Go deeper".

- [ ] **Step 4: Run**

Run: `npm test && npm run typecheck && npm run lint`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git commit -am "feat(PAR-117): the night breakdown, phase by phase"
```

---

### Task 11: PAR-118 Link statistics

**Files:**
- Create: `packages/scheduler/src/links.ts`
- Modify: `packages/scheduler/src/index.ts`, `docs/research/calibration.md`, `packages/scheduler/test/research/register.ts` (`TAGGED_SOURCES`)
- Test: `packages/scheduler/test/links.test.ts`

**Interfaces:**
- Produces:

```ts
export type LinkId = 'slept_7h' | 'asleep_before_usual' | 'meeting_after_18' | 'hrv_above_average' | 'weekend_shift';
export type LinkVerdict = 'looks_real' | 'cant_tell' | 'too_few';
export interface LinkDay { day: Instant; group: 'with' | 'without'; outcome: number }
export interface LinkOther { factor: 'meetings' | 'tasks_planned' | 'weekends'; withValue: number; withoutValue: number; differs: boolean }
export interface LinkResult { id: LinkId; verdict: LinkVerdict; difference: number | null; lo: number | null; hi: number | null; nWith: number; nWithout: number; needed: number; days: LinkDay[]; others: LinkOther[] }
export function computeLinks(a: { samples: HealthSample[]; sessions: FocusSession[]; tasks: Task[]; events: FixedEvent[]; now: Instant; timeZone: string }): LinkResult[];
export function welchInterval(a: number[], b: number[]): { difference: number; lo: number; hi: number } | null;
```

Tagged constants, `research: heur.links_*`: `LINK_MIN_DAYS = 8`, `LINK_MIN_WEEKS = 6`, `LINK_HOURS_THRESHOLD = 7`, `LINK_LATE_MEETING_HOUR = 18`, `WEEKEND_SHIFT_MIN = 30`, and `LINK_MIN_EFFECT = { slept_7h: 15, asleep_before_usual: 5, meeting_after_18: 15, hrv_above_average: 0.5, weekend_shift: 5 }`. `LINK_OTHER_LIMITS`: meetings 30 min, tasks 1, weekends 20 points. Use a fixed two-sided 90% t table by whole degrees of freedom.

- [ ] **Step 1: Write the failing tests**

```ts
it('computes a Welch interval that is the same every run', () => { /* a known example, with exact values */ });
it('says too few under 8 days on either side', () => {});
it('looks real only when the range clears zero and the effect is big enough', () => {});
it('cannot tell when the range crosses zero', () => {});
it('cannot tell from a small effect, even with a narrow range', () => {});
it('survives every day having the same value', () => { /* zero variance: cant_tell, no NaN */ });
it('flags weekends when the groups differ', () => { /* 6 of 18 against 1 of 12: differs true */ });
it('needs 6 weeks for the weekend link', () => {});
it('leaves out days with a missing reading, without treating them as low', () => {});
it('puts the next day in the right place across the clock change', () => {});
it('returns exactly the five links in order', () => {});
```

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run packages/scheduler/test/links.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement.** "Asleep before usual" uses the person's median onset over the window. Focused minutes come from sessions. Add the register entries.

- [ ] **Step 4: Run**

Run: `npx vitest run packages/scheduler/test/links.test.ts packages/scheduler/test/research-register.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git commit -am "feat(PAR-118): links between sleep and work, with honest ranges"
```

---

### Task 12: PAR-119 What goes with your sleep, and one link

**Files:**
- Create: `apps/mobile/src/app/insight/links/index.tsx`, `apps/mobile/src/app/insight/links/[id].tsx`, `apps/mobile/src/components/insights/link-range.tsx`, `apps/mobile/src/components/insights/link-days-chart.tsx`, `apps/mobile/src/state/insights-links.ts`
- Modify: `apps/mobile/src/app/_layout.tsx`, `apps/mobile/src/components/insights/sleep-detail.tsx`
- Test: `apps/mobile/test/insights-links.test.ts`

**Interfaces:**
- Consumes: `computeLinks`.
- Produces: `linksPage(results: LinkResult[]): { state: 'collecting' | 'ready'; lead: LinkResult | null; looksReal: LinkRow[]; cantTell: LinkRow[]; tooFew: LinkRow[]; statement: string | null }` and `linkDetail(result: LinkResult): { statement: string; reason: ReasonPart[]; othersLine: string | null }`.

- [ ] **Step 1: Write the failing tests**

```ts
it('leads with the clearest link', () => { expect(page.statement).toBe('You focus 38 min longer after 7 hours of sleep'); });
it('says nothing to report yet, on purpose, when all are too few', () => {});
it('never shows a number for a link with too few days', () => {});
it('states the range on a link page', () => { expect(detail.statement).toBe('Likely between 12 and 61 min more focus'); });
it('names another factor when one differs', () => { expect(detail.othersLine).toContain('that may explain part of this'); });
it('never uses the word causes', () => { /* every string from every link */ });
```

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run apps/mobile/test/insights-links.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement from the "Depth · What goes with your sleep", "Depth · One link in detail" and "State · Links collecting" frames.** Add the row to "Go deeper". Holding on a link page reads that day's date, condition and outcome.

- [ ] **Step 4: Run**

Run: `npm test && npm run typecheck && npm run lint`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git commit -am "feat(PAR-119): what goes with your sleep, and the days behind each link"
```

---

### Task 13: PAR-121 How often the estimate was right

**Files:**
- Create: `apps/mobile/src/state/estimate-check.ts`, `apps/mobile/src/app/insight/estimate-check.tsx`, `apps/mobile/src/components/insights/estimate-scatter.tsx`
- Modify: `apps/mobile/src/app/_layout.tsx`, `apps/mobile/src/app/insights-today.tsx`
- Test: `apps/mobile/test/estimate-check.test.ts`

**Interfaces:**
- Consumes: `EstimateDay` and `estimateDays` (Task 2), tasks, sleep samples.
- Produces:

```ts
export interface CheckedDay { day: Instant; estimate: number; share: number; matched: boolean | null; residual: number | null }
export const ESTIMATE_MIN_DAYS = 20;
export const PATTERN_MIN_DAYS = 5;
export function estimateCheck(a: { days: EstimateDay[]; tasks: Task[]; samples: HealthSample[]; now: Instant; tz: string }): {
  state: 'collecting' | 'ready'; daysSoFar: number; matched: number; total: number; days: CheckedDay[];
  line: { a: number; b: number } | null; misses: CheckedDay[]; pattern: string | null;
};
```

- [ ] **Step 1: Write the failing tests**

```ts
it('calls nothing right or wrong under 20 days', () => { /* 6 days: collecting, every matched null */ });
it('grades days with a leave-one-out line', () => { /* a day is not fitted to itself */ });
it('counts how many days matched', () => {});
it('lists the largest misses first', () => {});
it('needs 5 days the same way before stating a pattern', () => { /* 4 days: pattern null */ });
it('leaves out today and days with nothing planned', () => {});
it('caps the share at all of the plan', () => {});
it('never describes the person, only the estimate', () => { /* copy check */ });
```

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run apps/mobile/test/estimate-check.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement from the "Depth · How often the estimate was right" and "State · Estimate check collecting" frames.** The band is ±1.28 × the leave-one-out residual spread. Add the link row in How sure this is on Today. Short night in a pattern means at least 30 min under the person's usual.

- [ ] **Step 4: Run everything**

Run: `npm run ci`
Expected: exit 0.

- [ ] **Step 5: Commit**

```bash
git commit -am "feat(PAR-121): how often the estimate was right"
```

---

## Second set

Phases over time, sleep debt and rhythm each get their own plan after the first set is on the Pixel (spec section 4.2).
