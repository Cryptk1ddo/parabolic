# Fitbit Signal Layer Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fitbit data reaches the capacity model through one tested signal layer: one primary source per metric, implausible and outlying readings counted as missing, robust 60-day baselines, sleep timing features, and the new nightly readings (breathing rate, skin temperature, sleeping heart rate, sleep stages) read from Health Connect.

**Architecture:** A new pure module `packages/scheduler/src/signals/` takes over the per-day code now inline in `capacity.ts` (Task 1, no behaviour change). It then gains source selection and quality gates that every consumer goes through (Task 2), and a `SignalState` and sleep features that later readiness work reads (Task 3). The mobile Health Connect adapter gains three record types and keeps stage minutes (Task 4). Scoring formulas do not change in this plan; that is spec item 6.

**Tech Stack:** TypeScript strict, Vitest 3 (`TZ=UTC`), npm workspaces, Expo SDK 58, `react-native-health-connect` 4.1.3 (already installed; has `RespiratoryRate`, `SkinTemperature`, `HeartRate`).

**Spec:** `docs/superpowers/specs/2026-11-04-readiness-research-design.md` (sections 5.1–5.6, 10, 11; work items 3, 4, 5)

**Issues:** Task 1 = PAR-075 (item 3). Tasks 2–3 = PAR-076 (item 4). Task 4 = PAR-077 (item 5, native, human review).

## Global Constraints

- `packages/scheduler` and `packages/shared` stay pure: no React, RN, Expo, network, storage, `Date.now()`, `Math.random()` or machine zone (AGENTS.md rule 1).
- Day boundaries only through `@parabolic/shared` helpers with the settings zone; durations in epoch ms (rule 2). New time logic gets a DST test.
- Unknown is not poor: a rejected or missing reading counts as missing and never lowers capacity (rule 6, spec 5.2).
- Health data stays on the device (rule 7). The raw night-time heart-rate series is not stored (spec 5.6).
- Every exported `UPPER_CASE` constant in `src/signals/**` carries `research: <id>` on its line or in the comment block directly above it; the tag test enforces this (spec 4.2).
- Plausibility ranges, verbatim: RMSSD 5–250 ms, resting HR 30–120 bpm, sleep 60–960 min, steps 0–100 000, breathing 6–30 breaths/min, skin temperature −3 to +3 °C, sleeping heart rate 30–120 bpm.
- Outlier gate: modified z (`0.6745 × (x − median) / MAD`) with |z| ≤ 3.5, against the primary source's previous 60 days, once ≥ 14 days exist. HRV on ln scale.
- Baseline centre: median over up to 60 days before today, usable from 5 days (`MIN_BASELINE_DAYS`). Spread: 1.4826 × MAD, usable from 14 days.
- New UI copy: plain, active voice, sentence case.
- `npm run ci` passes after every task. Agents cannot do the Pixel check; each PR says so.

## Rulings this plan makes (spec silent or in tension)

1. **No new health storage.** Spec 5.3 says "storage keeps 60+ days in the encrypted database". Today Parabolic stores no health readings (`use-health-sync.ts`: "Readings are never saved by Parabolic"). Health Connect returns everything since the first grant plus 30 days before it, so reading 60 days covers the baseline once someone has been connected for 30 days. This plan raises `READ_DAYS` to 60 and adds no storage, so export, delete and consent flows don't change. Cost if wrong: new users wait 30 days for a full 60-day baseline. The 5- and 14-day thresholds still apply from day 5.
2. **The HRV sleep gate applies only when a night exists.** HRV is rejected when that day has a sleep night under 180 min. With no sleep data for the day (no permission or not worn), HRV is not gated. Otherwise denying sleep would make HRV useless.
3. **The outlier gate skips behavioural metrics.** It applies to `hrv_rmssd`, `resting_hr`, `respiratory_rate`, `skin_temp_delta` and `sleep_hr_min`. It does not apply to `sleep_duration`, `steps` or `sleep_hr_nadir_at`, where an extreme day is real (a 12-hour recovery sleep, a hike) and plausibility alone gates.
4. **The outlier gate is causal and skips a zero spread.** Each day is judged against primary-source days before it, so a day's validity never changes later. When MAD is 0 (identical values), the gate is skipped and `spread` is undefined.
5. **Primary source fallback.** When no source has data in the last 14 days, the source with the most days in the 60-day window is primary.
6. **Night heart rate comes with its companion.** `read('sleep_hr_min')` also returns that night's `sleep_hr_nadir_at` sample, because both come from the same records under one permission. This is documented in `health-connect.ts`; `contracts.ts` doesn't change.

## Review Focus

1. **Non-finite or negative values** from Health Connect (NaN, Infinity, −5 bpm). They are missing, and capacity is not lower than without them (Task 2 property test).
2. **Two sources on one day**, for example a phone's step counter beside the Fitbit, or a switch from one tracker to another mid-window. Only the primary source counts, and a switch lowers confidence (Task 2, scenarios).
3. **Identical values (MAD 0)**, as in the unwobbled scenario nights. Nothing is rejected, and the band stays normal (Tasks 2 and 3).
4. **The baseline boundaries of exactly 5 and 14 days.** The centre appears at 5 and the spread and gate at 14, not one day early (Tasks 2 and 3).
5. **Nights across 25 Oct 2026 (Europe/Rome) and 1 Nov 2026 (America/New_York).** Regularity and the night heart-rate fraction use epoch time, so a 25-hour day doesn't mark an hour as mismatched (Tasks 3 and 4).

---

### Task 1: Signals module, no behaviour change (PAR-075)

**Files:**
- Create: `packages/scheduler/src/signals/daily.ts`, `packages/scheduler/src/signals/index.ts`
- Modify: `packages/scheduler/src/capacity.ts` (remove the moved code, import from `./signals`), `packages/scheduler/src/index.ts` (add `export * from './signals';`)
- Test: `packages/scheduler/test/signals-boundary.test.ts`, temporary `packages/scheduler/test/signals-move.test.ts`

**Interfaces:**
- Produces, moved unchanged and still exported from `@parabolic/scheduler`:
  - Types: `DailySignals` and `PhysioBaseline`.
  - Constant: `MIN_BASELINE_DAYS` (keeping its `research: heur.min_baseline_days` tag).
  - Functions:
    - `dailyValues(samples: HealthSample[], metric: HealthMetric, timeZone: string, ref: Instant): Map<number, number>` (now exported);
    - `median(xs: number[]): number | undefined`;
    - `computeBaseline(samples, now, timeZone, days = 28): PhysioBaseline`;
    - `dailySeries(...)`, `signalsForDay(...)`, `wakeTime(...)`.

- [ ] **Step 1: Write the characterization test.** In `signals-move.test.ts`, for each `READINESS_SCENARIOS` world and the `world()` helper's `rested`, `typical` and `short_sleep` scenarios, take `createCapacityModel(...).at(now)` and `computeBaseline(...)`, then `expect(...).toMatchSnapshot()`.
- [ ] **Step 2: Record the snapshot.** Run `npx vitest run packages/scheduler/test/signals-move.test.ts`. Expected: PASS, with a new snapshot file written.
- [ ] **Step 3: Write the boundary test.** In `signals-boundary.test.ts` ("signals import nothing that performs I/O", spec 11), read every `.ts` file under `src/signals/`. Assert that each `from '…'` specifier is `@parabolic/shared` or starts with `./` or `../`. Also assert there are no matches for `/Date\.now|Math\.random|new Date\(\)/`. Then run it. Expected: FAIL, because `src/signals` does not exist (no files is a failure: assert `files.length > 0`).
- [ ] **Step 4: Move the code.** Move `median`, `dailyValues`, `computeBaseline`, `dailySeries`, `signalsForDay`, `wakeTime`, `DailySignals`, `PhysioBaseline` and `MIN_BASELINE_DAYS` into `signals/daily.ts`, byte for byte. `signals/index.ts` re-exports `./daily`. `capacity.ts` imports what it uses from `./signals`.
- [ ] **Step 5: Run the move and boundary tests.** Run `npx vitest run packages/scheduler/test/signals-move.test.ts packages/scheduler/test/signals-boundary.test.ts`. Expected: PASS, with the snapshot unchanged.
- [ ] **Step 6: Run CI.** Delete `signals-move.test.ts` and its snapshot; it guarded only the move. Then run `npm run ci`. Expected: exit 0, including the research tag test (which now scans `src/signals/daily.ts`).
- [ ] **Step 7: Commit.** Add a PAR-075 entry to `docs/product/backlog.md` ("Signals module, no behaviour change; agents cannot do the Pixel check"). Then `git commit -m "refactor(PAR-075): signals module takes the per-day health code from capacity"`.

### Task 2: Source selection, quality gates and robust baselines (PAR-076, part 1)

**Files:**
- Create: `packages/scheduler/src/signals/stats.ts`, `packages/scheduler/src/signals/quality.ts`
- Modify: `packages/scheduler/src/signals/daily.ts` (`dailyValues` goes through the gates; `computeBaseline` default `days = 60`), `docs/research/heuristics.md` (4 entries), `packages/scheduler/test/research-register.test.ts` (count 29 → 33), `packages/fixtures/src/scenarios/readiness.ts` (remove `todo` from the two `item 4` scenarios)
- Test: `packages/scheduler/test/signals-quality.test.ts`

**Interfaces:**
- Consumes: `dailyValues` and `median` from Task 1.
- Produces:
  - `stats.ts`:
    - `mad(xs: number[]): number | undefined` (median absolute deviation, raw);
    - `modifiedZ(x: number, xs: number[]): number | undefined` (undefined when `xs` is empty or MAD is 0);
    - `MAD_TO_SD = 1.4826` and `OUTLIER_Z = 3.5` (`research: stats.mad`).
  - `quality.ts` constants:
    - `PLAUSIBLE: Partial<Record<HealthMetric, [number, number]>>` (`research: heur.plausibility`), holding the Global Constraints ranges for the five existing metrics; Task 4 adds the new ones;
    - `GATED_METRICS: readonly HealthMetric[]` (`research: heur.plausibility`), holding ruling 3's list;
    - `PRIMARY_WINDOW_DAYS = 14` (`research: heur.primary_source`);
    - `HRV_MIN_ASLEEP_MIN = 180` (`research: heur.hrv_min_sleep`);
    - `BASELINE_DAYS = 60`, `SPREAD_MIN_DAYS = 14` and `OUTLIER_MIN_DAYS = 14` (`research: heur.baseline_window`).
  - `quality.ts` functions:
    - `primarySource(samples: HealthSample[], metric: HealthMetric, now: Instant, timeZone: string): string | undefined`;
    - `gatedDaily(samples: HealthSample[], metric: HealthMetric, now: Instant, timeZone: string): Map<number, { value: number; source: string; quality: 'ok' | 'rejected' }>`, keyed by day offset (0 = today), primary source only.
  - `dailyValues` keeps its signature and now returns only the `ok` days of `gatedDaily`, so `computeBaseline`, `signalsForDay`, `dailySeries` and the charts all see the same gated numbers.

- [ ] **Step 1: Write the failing tests.** In `signals-quality.test.ts`, build worlds with `buildWorld` and `nights` from `@parabolic/fixtures`. Use `const tz = 'Europe/Rome'` and `day(n)` for day offsets.

```ts
it('rejects readings outside the plausible range', () => {
  // hrv 4 and 251, rhr 29 and 121, sleep 59 and 961 min, steps 100001 → quality 'rejected'
  // hrv 5 and 250, rhr 30 and 120 → 'ok'
});
it('rejects non-finite values as missing', () => {
  // value NaN, Infinity, -Infinity for hrv_rmssd → not in dailyValues; gatedDaily quality 'rejected'
});
it('rejects HRV on a night under 180 minutes asleep, but not when there is no sleep data', () => {
  // night 2h59 with hrv 60 → rejected; night 3h00 → ok; same hrv sample with no sleep samples → ok
});
it('rejects an outlier only once 14 earlier days exist', () => {
  // 13 wobbled days then hrv 240 → ok; 14 wobbled days then hrv 240 → rejected
});
it('judges HRV outliers on the log scale', () => {
  // 30 wobbled days around 60 ms; a value of 30 ms (z on ln ≈ beyond 3.5 with wobble 8%) → rejected,
  // and modifiedZ(Math.log(30), lnValues) equals the gate's z
});
it('skips the outlier gate when all earlier values are identical', () => {
  // 20 unwobbled days of hrv 60, then hrv 70 → ok; modifiedZ(70, Array(20).fill(60)) → undefined
});
it('picks the source with the most days in the last 14, newest sample on a tie', () => {
  // fitbit 10 of last 14, phone 14 of last 14 for steps → 'phone'; 7 and 7 → the one with the latest sample
});
it('falls back to the source with most days in 60 when none is recent', () => {});
it('uses only the primary source for the baseline, so a new device starts fresh', () => {
  // 25 days 'fitbit' then 3 days 'oura' with hrv 30: computeBaseline(...).hrvMs is the fitbit median
});
it('treats a corrupted health sample exactly like a missing one', () => {
  // For each READINESS_SCENARIOS world (todo ones included) and each health sample in its last 3 days:
  // the estimate with that sample's value set to NaN, to -5 and to 1e6 equals (toEqual) the estimate with it removed.
  // (Spec 11 words this as "never lowers capacity below the value without that metric"; read literally that fails
  // for a genuinely low reading, so the plan pins the rule-6 meaning: corrupt = missing.)
});
it('builds the baseline centre from up to 60 earlier days, from 5 days', () => {
  // 4 earlier days → hrvMs undefined; 5 → defined; 70 days of data → days.hrv_rmssd === 60
});
```

- [ ] **Step 2: Run the tests.** Run `npx vitest run packages/scheduler/test/signals-quality.test.ts`. Expected: FAIL, because `gatedDaily`, `primarySource` and `modifiedZ` are not exported.
- [ ] **Step 3: Implement `stats.ts`, then `quality.ts`.** `gatedDaily` works per metric:
  1. Reduce each day to the primary source's value, using the existing per-source rule: steps are summed over the day; any other metric takes the day's latest sample.
  2. Apply plausibility to the day value. A non-finite value is implausible.
  3. Apply the HRV sleep gate (ruling 2). The night is `dailyValues`-equivalent `sleep_duration` for the same day from any source, read raw with no gates, to avoid recursion.
  4. Apply the outlier gate for `GATED_METRICS` (ruling 4). It is computed on `Math.log` for `hrv_rmssd`. The reference is the earlier `ok` days in the 60 days before.
  5. Make `dailyValues` delegate to it, and set `computeBaseline`'s default to `BASELINE_DAYS`.
- [ ] **Step 4: Add the register entries.** Add `heur.plausibility`, `heur.primary_source`, `heur.hrv_min_sleep` and `heur.baseline_window` to `docs/research/heuristics.md` in the existing entry format. Each has Tier heuristic, Source heuristic, Verified no, and a "How we apply it" that states the ruling above. Update the count in `research-register.test.ts` to 33.
- [ ] **Step 5: Re-enable the item 4 scenarios.** Remove `todo` from "item 4: source selection" and "item 4: quality gates" in `readiness.ts`.
- [ ] **Step 6: Run CI.** Run `npx vitest run packages/scheduler packages/fixtures`, then `npm run ci`. Expected: PASS; the scenario table shows 10 readiness scenarios running and 6 todo. If an existing test in `capacity.test.ts` or `apps/mobile/test/health-connect.test.ts` fails, read why. A test that asserted cross-source quality ranking ("keeps one night from each source, for the model to choose by quality") changes to assert primary-source choice. Note that in the ledger as a ruling. Any other failure is a bug in this task.
- [ ] **Step 7: Commit.** `git commit -m "feat(PAR-076): primary source, quality gates and 60-day robust baselines"`

### Task 3: SignalState and sleep features (PAR-076, part 2)

**Files:**
- Create: `packages/scheduler/src/signals/state.ts`, `packages/scheduler/src/signals/sleep.ts`
- Modify: `packages/scheduler/src/signals/index.ts`, `docs/product/backlog.md` (PAR-076 entry)
- Test: `packages/scheduler/test/signals-state.test.ts`, `packages/scheduler/test/signals-sleep.test.ts`

**Interfaces:**
- Consumes: `gatedDaily`, `primarySource`, `median`, `mad`, `MAD_TO_SD`, `BASELINE_DAYS`, `SPREAD_MIN_DAYS` and `MIN_BASELINE_DAYS` (Task 2).
- Produces:
  - `state.ts`:
    - `SignalState`, exactly as spec 5.4;
    - `ROLLING_DAYS = 7` and `ROLLING_MIN_VALUES = 3` (`research: hrv.rolling7`);
    - `SWC_FACTOR = 0.5` (`research: hrv.swc`);
    - `signalState(samples: HealthSample[], metric: HealthMetric, now: Instant, timeZone: string): SignalState`.
  - `sleep.ts`:
    - `interface SleepNight { day: number; asleepMin: number; onset: Instant; wake: Instant; midpoint: Instant }`;
    - `sleepNights(samples: HealthSample[], now: Instant, timeZone: string, days = 60): SleepNight[]` (oldest first; `ok` primary-source nights only);
    - `regularity(nights: SleepNight[], timeZone: string): number | undefined`;
    - `REGULARITY_STEP_MIN = 5` and `REGULARITY_MIN_NIGHTS = 5` (`research: sleep.sri`).
- Nothing in `capacity.ts` reads these yet; spec item 6 does.

- [ ] **Step 1: Write the failing tests.**

```ts
// signals-state.test.ts
it('reports today, a 7-day mean from 3 values, and the baseline centre', () => {
  // 20 days hrv; s.today === latest today ms; s.rolling7 defined; with only 2 values in the last 7 days → rolling7 undefined
});
it('compares HRV on the log scale', () => {
  // z === (Math.log(rolling7 geometric input) ...) — assert z equals (mean(ln last 7) − median(ln baseline)) / (1.4826 × mad(ln baseline))
});
it('reads normal inside the smallest worthwhile change', () => {
  // |z| = 0.49 → 'normal'; z = −0.51 → 'below'; z = 0.51 → 'above'
});
it('has no spread or band before 14 baseline days', () => {
  // 13 days → spread undefined, z undefined, band 'normal'; 14 → spread defined
});
it('has no spread when every baseline value is the same', () => {});
it('says missing when there is no reading today and rejected when today was gated out', () => {});
it('names the primary source', () => {});
// For resting HR and the other non-HRV metrics, today/rolling7/centre are on the raw scale.

// signals-sleep.test.ts
it('lists nights with onset, wake and midpoint from the primary source', () => {});
it('scores identical nights 100 and nights 12 hours apart near 0', () => {});
it('scores a 1-hour shift each night at about 92', () => {
  // 7h30 nights, onset advancing 60 min per night: mismatch ≈ 2 × 60 / 1440 → ≈ 91.7 (toBeCloseTo, 0)
});
it('needs 5 nights before it scores regularity', () => {});
it('scores the same bedtime across the autumn clock change as regular', () => {
  // Europe/Rome nights 23:30–07:00 wall time, 20–28 Oct 2026 → regularity ≥ 99
  // America/New_York nights 23:30–07:00, 28 Oct – 4 Nov 2026 → regularity ≥ 99
});
```

- [ ] **Step 2: Run the tests.** Run `npx vitest run packages/scheduler/test/signals-state.test.ts packages/scheduler/test/signals-sleep.test.ts`. Expected: FAIL, because the modules are missing.
- [ ] **Step 3: Implement `signalState`.**
  - `today` is the `ok` value for day 0.
  - `rolling7` is the mean of `ok` values for days −6..0, only for `hrv_rmssd` and `resting_hr`, with ≥ 3 values. For HRV the mean is taken on ln and reported back as `Math.exp` for display.
  - The baseline uses `ok` days −60..−1. `centre` is the median, from 5 days. `spread` is `MAD_TO_SD × mad`, from 14 days, and only when MAD > 0. Both are on ln for HRV, and `centre` is reported in ms via `exp`.
  - `z = (x − centre) / spread`, where `x` is `rolling7`, otherwise `today`, on the same scale.
  - `band` is `'normal'` when z is undefined or |z| < `SWC_FACTOR`.
  - `quality` is `'ok'`, `'rejected'` (today gated out) or `'missing'`.
- [ ] **Step 4: Implement `sleepNights` and `regularity`.** Build the nights from `ok` sleep days. For `regularity`, take each pair of consecutive local days (d − 1, d) that both have a night. For each step `m` of `REGULARITY_STEP_MIN` over the 24 h ending at day d's wake time, compare the asleep state at instant `t` with the state at `t − 24 h` of wall time (`addDays(t, -1, tz)`), not epoch minus 86 400 000. Then:

```
asleep(t) = some night with onset ≤ t < wake
matches = count of steps where asleep(t) === asleep(addDays(t, -1, tz))
regularity = round(100 × total matches / total steps over all pairs, 1)
undefined when fewer than REGULARITY_MIN_NIGHTS nights or no consecutive pair
```

- [ ] **Step 5: Run CI.** Run the Step 2 command, then `npm run ci`. Expected: PASS.
- [ ] **Step 6: Commit.** Add the PAR-076 backlog entry ("Primary source, quality gates, robust baselines, SignalState and sleep regularity; no change to scoring formulas; agents cannot do the Pixel check"). Then `git commit -m "feat(PAR-076): signal state with log-scale HRV bands and sleep regularity"`.

### Task 4: Health Connect: 60 days, sleep stages, breathing, skin temperature, sleeping heart rate (PAR-077, native, human review)

**Precondition:** the main checkout's uncommitted PAR-068 work changes `apps/mobile/src/app/health-connect.tsx` and `apps/mobile/app.json`, which this task also edits. Before starting, check `git -C /Users/daniel/Downloads/parabolic status --short apps/mobile/src/app/health-connect.tsx apps/mobile/app.json`. If either file is listed, stop and ask your human partner to commit that work first, so this branch can be rebased onto it.

**Files:**
- Modify:
  - `packages/shared/src/types.ts`: `HealthMetric`, `HealthUnit`, `METRIC_UNIT`, plus `SleepStageMinutes` and an optional `stages` on `HealthSample`.
  - `docs/architecture/data-model.md`: the new metric names.
  - `packages/scheduler/src/signals/quality.ts`: `PLAUSIBLE` and `GATED_METRICS` for the new metrics.
  - `apps/mobile/src/health/health-connect-map.ts`: `RECORD_TYPE`, `READ_DAYS = 60`, stage minutes, and three new reducers.
  - `apps/mobile/src/health/health-connect.ts`: `read` cases.
  - `apps/mobile/src/health/use-health-sync.ts`: the header comment says 60 days.
  - `apps/mobile/src/app/health-connect.tsx`: `WHY` rows.
  - `apps/mobile/app.json`: three permissions.
  - `docs/product/backlog.md`: PAR-077.
- Test: `apps/mobile/test/health-connect.test.ts`, `packages/scheduler/test/signals-quality.test.ts`

**Interfaces:**
- Consumes: `PLAUSIBLE` and `GATED_METRICS` (Task 2).
- Produces:
  - In `types.ts`:
    - `HealthMetric` adds `'respiratory_rate' | 'skin_temp_delta' | 'sleep_hr_min' | 'sleep_hr_nadir_at'`;
    - `HealthUnit` adds `'brpm' | 'degC' | 'frac'`;
    - `METRIC_UNIT`: `respiratory_rate: 'brpm'`, `skin_temp_delta: 'degC'`, `sleep_hr_min: 'bpm'`, `sleep_hr_nadir_at: 'frac'`;
    - `export interface SleepStageMinutes { deep: number; rem: number; light: number; awake: number }`;
    - `HealthSample.stages?: SleepStageMinutes` (sleep only; not scored).
  - In `health-connect-map.ts`:
    - `RECORD_TYPE` adds `respiratory_rate: 'RespiratoryRate'`, `skin_temp_delta: 'SkinTemperature'` and `sleep_hr_min: 'HeartRate'`;
    - `respiratorySamples(records: RespiratoryRecord[]): HealthSample[]`;
    - `skinTempSamples(records: SkinTempRecord[]): HealthSample[]`;
    - `nightHeartRate(night: HealthSample, records: HeartRateRecord[]): HealthSample[]`, which returns `[]` or `[sleep_hr_min, sleep_hr_nadir_at]`;
    - `SLEEP_HR_WINDOW_MIN = 5`.
  - `PLAUSIBLE` adds `respiratory_rate: [6, 30]`, `skin_temp_delta: [-3, 3]`, `sleep_hr_min: [30, 120]` and `sleep_hr_nadir_at: [0, 1]`. `GATED_METRICS` adds the first three.

- [ ] **Step 1: Write the failing tests** in `apps/mobile/test/health-connect.test.ts`, using the file's existing `oura`, `iso` and `at` helpers.

```ts
it('keeps sleep stage minutes on the night without scoring them', () => {
  // stages: awake(1) 10 min, light(4) 200, deep(5) 90, rem(6) 100, awake-in-bed(7) 5, out-of-bed(3) 4
  // → value 390, stages { deep: 90, rem: 100, light: 200, awake: 15 }; a session without stages has no `stages`
});
it('reads breathing rate per night and drops impossible values', () => {
  // rate 14.5 → { metric: 'respiratory_rate', value: 14.5, unit: 'brpm' }; rate 0 and NaN → dropped
});
it('reads skin temperature as the mean overnight change in Celsius', () => {
  // deltas [+0.2, +0.4] celsius → 0.3 degC; deltas in fahrenheit [+0.9] → 0.5; no deltas → dropped
});
it('reduces night heart rate to the lowest 5-minute mean and when it came', () => {
  // night 23:00–07:00, samples every minute at 60 bpm except 03:00–03:05 at 48 → sleep_hr_min 48,
  // sleep_hr_nadir_at ≈ (03:02:30 − 23:00) / 8 h ≈ 0.505 (toBeCloseTo, 2); both end at the night's end
});
it('ignores heart rate outside the night and from another source', () => {});
it('returns nothing when no 5-minute window has 3 samples', () => {});
it('measures the nadir across the autumn clock change in epoch time', () => {
  // Europe/Rome night 25 Oct 2026 23:00 (24 Oct) – 07:00: 9 h long; nadir at epoch start + 4.5 h → 0.5
});
it('asks for one permission per new record type and reads 60 days', () => {
  // RECORD_TYPE.respiratory_rate === 'RespiratoryRate' … ; READ_DAYS === 60
  // app.json android.permissions contains READ_RESPIRATORY_RATE, READ_SKIN_TEMPERATURE, READ_HEART_RATE
});
```

  In `signals-quality.test.ts`, add "gates the new nightly metrics": breathing 5.9 is rejected and 6 is ok; skin −3.1 is rejected and +3 is ok; sleeping HR 29 is rejected; a nadir of 1.01 is rejected.
- [ ] **Step 2: Run the tests.** Run `npx vitest run apps/mobile/test/health-connect.test.ts packages/scheduler/test/signals-quality.test.ts`. Expected: FAIL; the new functions don't exist, and the new metric names fail to type.
- [ ] **Step 3: Update shared types, plausibility and `data-model.md`.**
- [ ] **Step 4: Add the mapping reducers.**
  - Stage codes: awake is 1 and 7; light 4; deep 5; REM 6. The existing `ASLEEP` set is unchanged.
  - Skin temperature: `delta.unit === 'fahrenheit'` → ×5/9. The sample spans the record interval.
  - `nightHeartRate`:
    1. Take samples from records with the night's `source`, with time in [start, end), sorted.
    2. For each sample i, average the samples in [tᵢ, tᵢ + 5 min), needing ≥ 3.
    3. The lowest mean is `sleep_hr_min`, rounded to 0.1. `sleep_hr_nadir_at = (tᵢ + 2.5 min − start) / (end − start)`.
    4. Both samples get `start = end = night.end`, the night's `source` and quality `'medium'`. Ids are `hc:sleep_hr_min:<night.id>` and `hc:sleep_hr_nadir_at:<night.id>`.
- [ ] **Step 5: Wire the reads.** In `health-connect.ts`:
  - `respiratory_rate` and `skin_temp_delta` read their record types.
  - `sleep_hr_min` first reads `SleepSession` over the range through `sleepSamples`. Then, for each night, it reads `HeartRate` over that night's [start, end] only and returns `nightHeartRate(...)` flattened (ruling 6, documented in the file's header).
  - A module-level `Map<string, HealthSample[]>` keyed by night id keeps the reduced result between refreshes, so each night's series is read once per app session. The raw records are dropped after reduction.
  - Add `READ_DAYS = 60`.
  - In `app.json`, add `android.permission.health.READ_RESPIRATORY_RATE`, `android.permission.health.READ_SKIN_TEMPERATURE` and `android.permission.health.READ_HEART_RATE`.
- [ ] **Step 6: Add the `WHY` rows** in `health-connect.tsx`, with this copy:

```ts
respiratory_rate: { title: 'Breathing rate', why: 'Breaths per minute while you sleep, compared only with your own range.' },
skin_temp_delta: { title: 'Skin temperature', why: 'How warm your wrist was overnight against your own baseline. It is not a fever reading.' },
sleep_hr_min: { title: 'Heart rate during sleep', why: 'Only the lowest point of each night and when it came are kept. The rest is not saved.' },
```

- [ ] **Step 7: Run CI.** Run the Step 2 command, then `npm run ci`. Expected: PASS, including the Android and iOS bundle check.
- [ ] **Step 8: Commit.** Add the PAR-077 backlog entry. It says this needs human review (native permissions), and that agents cannot do the Pixel check: confirm Fitbit writes `RespiratoryRate`, `SkinTemperature` and `HeartRate` to Health Connect, and that the three new rows show granted. A type Fitbit doesn't write simply stays missing. Then `git commit -m "feat(PAR-077): read breathing rate, skin temperature and sleeping heart rate from Health Connect"`.
