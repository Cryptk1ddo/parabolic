# Research register and scenario suite: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Lay the foundation for research-grounded readiness. Every capacity constant gets a checked tag pointing to a research-register entry, and a labelled scenario suite defines what "right" means for readiness and ranking. This covers spec work items 1 and 2 and changes no behaviour.

**Architecture:** The register is Markdown under `docs/research/`. A test-only parser in `packages/scheduler/test/research/` validates it and checks the `// research:` tags in scheduler source. Scenario builders and scenario data live in `packages/fixtures/src/scenarios/` (pure, deterministic). One runner, `packages/scheduler/test/scenarios.test.ts`, evaluates them against the current `createCapacityModel`, `rankNow` and `planDays`.

**Tech Stack:** TypeScript (strict, `noUncheckedIndexedAccess`, `verbatimModuleSyntax`), Vitest 3, npm workspaces.

**Spec:** `docs/superpowers/specs/2026-11-04-readiness-research-design.md` (sections 4 and 9; section numbers refer to it).

**Issues and branch:** PAR-073 (register, tasks 1–2) and PAR-074 (scenarios, tasks 3–5). Work in the worktree `/Users/daniel/Downloads/parabolic-spec` on a new branch `feat/par-073-074-readiness-foundation`, created from `docs/readiness-research-spec`. There is no local `main`.

## Global Constraints

- AGENTS.md rule 1: nothing in `packages/scheduler/src` or `packages/shared/src` changes except `// research:` comments; no `Date.now()`, `Math.random()` or machine time zone anywhere in builders or scenarios.
- Tests run with `TZ=UTC` (vitest config); every instant comes from `@parabolic/shared` helpers with an explicit IANA zone.
- No `any`; no non-null `!` unless an invariant is commented; `import type` for types.
- Test names describe behaviour ("reads a short night lower than a usual one").
- Register ids match `^[a-z]+\.[a-z0-9_]+$`. Every entry is `Verified: no`. Do not write DOIs from memory.
- An expectation marked "now" in the scenario tables that fails against the current model is **not** fixed by editing the model or loosening the expectation. Mark it `todo: 'triage: <what was observed>'` and list it in the PR description for a human.
- `npm run ci` passes at the end of every task. No UI changes, so the Pixel check is "not applicable". Say so in the PR.
- Each issue's PR is about 400 changed lines; Markdown in `docs/research/` may push PAR-073 above that. Note it in the PR.

## Review Focus

1. A register id used in two files must be an error, not a silent override. Test in Task 1.
2. A `// research:` tag inside a multi-line JSDoc block above the constant must count; a tag naming a mistyped id must fail. Tests in Task 2.
3. A night that crosses the 25 Oct 2026 clock change must measure its length in epoch time, not wall-clock time. Test in Task 3.
4. HRV and resting-HR samples for a late-onset night (onset 02:00) must land on the wake day, or today's signals silently go missing. Test in Task 3.
5. Every ranked task in every ranking scenario must carry a non-empty `reason` (rule 5). Global assertion in Task 5.

---

### Task 1: Register files and parser (PAR-073)

**Files:**
- Create: `docs/research/README.md`, `hrv.md`, `sleep.md`, `circadian.md`, `illness.md`, `light.md`, `calibration.md`, `heuristics.md`, `peat.md` (all in `docs/research/`)
- Create: `packages/scheduler/test/research/register.ts`
- Test: `packages/scheduler/test/research-register.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export type Tier = 'research' | 'heuristic' | 'hypothesis';
  export interface RegisterEntry { id: string; file: string; tier: Tier; fields: Record<string, string>; verified: boolean }
  export function parseRegister(files: { name: string; text: string }[]): { entries: RegisterEntry[]; errors: string[] };
  export function loadRegister(): { entries: RegisterEntry[]; errors: string[] }; // reads docs/research/*.md except README.md via node:fs
  ```

**Entry format** (document it in `README.md`, with the verification process: a person reads the source, adds the DOI or edition, sets `Verified: yes`):

```md
## <id>
- Tier: research | heuristic | hypothesis
- Claim: …
- Sets: …
- Source: …
- Evidence: …            (optional)
- Population caveats: …  (optional)
- How we apply it: …
- Mainstream view: <id> | none   (required when Tier is hypothesis)
- Verified: yes | no
```

Required for every entry: `Tier`, `Claim`, `Sets`, `Source`, `How we apply it`, `Verified`. A heuristic's `Source` is the word `heuristic`.

**Entries to write** (claims and sources from spec 4.3; the "Sets" column is what the entry names):

| File | Id | Tier | Sets |
| --- | --- | --- | --- |
| hrv.md | `hrv.log`, `hrv.rolling7`, `hrv.swc`, `hrv.cv` | research | ln(RMSSD); 7-day mean ≥ 3 of 7; SWC_FACTOR = 0.5; 7-day CV strain signal |
| hrv.md | `rhr.band` | research | resting HR band, SWC logic |
| sleep.md | `sleep.need`, `sleep.debt`, `sleep.sri` | research | need clamp 420–540 min; debt with decay; regularity index |
| circadian.md | `circ.twoprocess`, `circ.chronotype`, `circ.inertia`, `circ.car` | research | τ 18.2 h / 4.2 h; midpoint phase; INERTIA_DEPTH, INERTIA_TAU_MIN, INERTIA_END_MIN; cortisol awakening response |
| illness.md | `illness.rhr`, `illness.temp_resp` | research | RHR above band ≥ 2 days; temperature and respiratory rate as second signal |
| light.md | `light.prc`, `light.solar` | research | light timing shifts the clock; solar equations |
| calibration.md | `stats.mad`, `calib.brier` | research | modified z cut-off 3.5; Brier score |
| heuristics.md | `heur.meeting_load`, `heur.labels`, `heur.points`, `heur.min_baseline_days`, `heur.reference_wake`, `heur.asleep_factor` | heuristic | meetingLoadPenalty; label thresholds and NEUTRAL_READINESS = 65; component magnitudes; MIN_BASELINE_DAYS = 5 (ADR 0004); REFERENCE_WAKE_HOUR = 7; ASLEEP_FACTOR = 0.55 |
| peat.md | `peat.warmth` (mainstream `none`), `peat.pulse` (`rhr.band`), `peat.breathing` (`illness.temp_resp`), `peat.stress_rhythm` (`circ.car`), `peat.darkness` (`light.prc`) | hypothesis | weight-0 features of spec section 7 |

Each Peat `Source` reads `Ray Peat; specific newsletter or book and year to be added at verification`.

- [ ] **Step 1: Write the failing parser tests** in `research-register.test.ts`, with inline strings:
  - `it('reads an entry with its tier and fields')`: one valid entry → `entries[0]` has `id: 'hrv.swc'`, `tier: 'research'`, `verified: false`, and `errors` is `[]`.
  - `it('reports an id used in two files')`: the same id in `a.md` and `b.md` → `errors` contains a message including the id and both file names.
  - `it('reports a missing required field')`: an entry without `How we apply it` → an error naming the id and the field.
  - `it('requires a mainstream view for a hypothesis')`: a hypothesis entry without `Mainstream view` → error; with `Mainstream view: nope.x` (an unknown id) → error; with `none` → no error.
  - `it('rejects a malformed id or tier')`: `## HRV swc` and `Tier: maybe` each give an error.
- [ ] **Step 2: Run** `npx vitest run packages/scheduler/test/research-register.test.ts`. Expected: FAIL (module not found).
- [ ] **Step 3: Implement `parseRegister` and `loadRegister`** in `test/research/register.ts`. Entries start at `## ` headings; fields are `- Key: value` lines until the next heading. `loadRegister` resolves the folder with `new URL('../../../../docs/research/', import.meta.url)`.
- [ ] **Step 4: Write the register files** from the table above.
- [ ] **Step 5: Add the repository check**: `it('keeps the research register valid')` → `loadRegister().errors` equals `[]` and `entries.length` is 29 (the table above). Also `console.info` the number of entries with `verified: false`.
- [ ] **Step 6: Run** `npx vitest run packages/scheduler/test/research-register.test.ts`. Expected: all PASS.
- [ ] **Step 7: Commit** `feat(PAR-073): research register with tiered, verifiable entries`.

### Task 2: Tag check on capacity constants (PAR-073)

**Files:**
- Modify: `packages/scheduler/src/capacity.ts` (comments only, on the 7 exported constants)
- Modify: `packages/scheduler/test/research/register.ts` (add `findTags`)
- Test: `packages/scheduler/test/research-register.test.ts`

**Interfaces:**
- Consumes: `loadRegister()` from Task 1.
- Produces:
  ```ts
  export interface ConstantTag { constant: string; line: number; ids: string[] }  // ids empty when untagged
  export function findTags(source: string): ConstantTag[];
  export const TAGGED_SOURCES: string[]; // repo-relative: 'packages/scheduler/src/capacity.ts' plus every .ts file under src/signals/ and src/readiness/ when those folders exist
  ```

**Rule:** every line matching `^export const ([A-Z][A-Z0-9_]*)\b` needs `research: <id>[, <id>…]` either on the same line after `//`, or anywhere in the contiguous comment block (`//` lines or one `/** … */` block) directly above it.

**Tags to add in `capacity.ts`:** `MIN_BASELINE_DAYS` → `heur.min_baseline_days`; `NEUTRAL_READINESS` → `heur.labels`; `REFERENCE_WAKE_HOUR` → `heur.reference_wake`; `INERTIA_DEPTH`, `INERTIA_TAU_MIN`, `INERTIA_END_MIN` → `circ.inertia`; `ASLEEP_FACTOR` → `heur.asleep_factor`.

- [ ] **Step 1: Write the failing tests:**
  - `it('finds a tag on the same line')`: `export const A = 1; // research: hrv.swc` → `[{ constant: 'A', ids: ['hrv.swc'], line: 1 }]`.
  - `it('finds a tag in the JSDoc block above')`: a three-line `/** … research: circ.inertia … */` block above `export const B = 2;` → ids `['circ.inertia']`.
  - `it('reads several ids')`: `// research: a.b, c.d` → `['a.b', 'c.d']`.
  - `it('reports an untagged constant')`: a blank line between the comment and the constant → `ids: []`.
  - `it('ignores lower-case and non-exported constants')`: `export const helper = 1` and `const CIRCADIAN = []` → `[]`.
  - `it('tags every capacity constant with a known register entry')`: for each file in `TAGGED_SOURCES`, every `findTags` result has `ids.length > 0` and every id is in `loadRegister().entries`. A failure message names the file, line and constant.
- [ ] **Step 2: Run** `npx vitest run packages/scheduler/test/research-register.test.ts`. Expected: FAIL (the last test lists the 7 untagged constants).
- [ ] **Step 3: Implement `findTags` and `TAGGED_SOURCES`**, then add the 7 tags to `capacity.ts` as comments only.
- [ ] **Step 4: Run** `npm run ci`. Expected: PASS, and `git diff --stat packages/scheduler/src` shows comment-only changes.
- [ ] **Step 5: Commit** `feat(PAR-073): every capacity constant points to its register entry`.

### Task 3: Scenario world builder (PAR-074)

**Files:**
- Create: `packages/fixtures/src/scenarios/world.ts`, `packages/fixtures/src/scenarios/index.ts`
- Modify: `packages/fixtures/src/index.ts` (add `export * from './scenarios';`)
- Test: `packages/fixtures/test/scenario-world.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export interface NightSpec { asleep: string; onset?: string; hrv?: number | null; rhr?: number | null; source?: string }
  export interface TaskSpec { id: string; minutes: number; demand: Demand; kind?: WorkKind; importance?: number; urgency?: number;
    due?: string; dependsOn?: string[]; status?: TaskStatus; snoozedUntil?: string; scheduledAt?: string }
  export interface EventSpec { id: string; from: string; to: string; kind?: EventKind; title?: string }
  export interface WorldSpec { date: string; clock: string; timeZone?: string; nights?: NightSpec[];
    checkIn?: { energy?: number; fatigue?: number; at?: string }; tasks?: TaskSpec[]; events?: EventSpec[]; adaptToHealth?: boolean }
  export interface ScenarioWorld { now: Instant; settings: EngineSettings; tasks: Task[]; events: FixedEvent[]; samples: HealthSample[]; reports: SubjectiveReport[] }
  export function duration(s: string): number;                       // '7h30' → 450, '5h' → 300, '45m' → 45
  export function nights(n: number, night: NightSpec, opts?: { wobble?: boolean }): NightSpec[];
  export function buildWorld(spec: WorldSpec): ScenarioWorld;
  ```

**Semantics:**
- `date` is `YYYY-MM-DD` and `clock` is `HH:MM` in `timeZone` (default `'Europe/Rome'`). `now = fromWall(…)`.
- `nights` is oldest first; the last element is the night that ends on `date`. The night k days before the last one starts at local `onset` (default `'23:30'`) on `date − (k + 1)` days. If onset is before `12:00`, it starts on `date − k` days instead (an after-midnight onset). End = start + `duration(asleep)` in epoch ms.
- Each night emits `sleep_duration` (value = minutes asleep, `start`/`end` as above). When given, it also emits `hrv_rmssd` and `resting_hr` with `start = end − 10 min`, `end = end`. Every sample has `quality: 'high'`, `source` defaulting to `'fixture'`, unit from `METRIC_UNIT`, and a deterministic id `${source}:${metric}:${start}`. Values are not rounded.
- `nights(n, night, { wobble: true })` (default on) varies each copy deterministically by index i: asleep ± up to 20 min, hrv × (1 ± up to 0.08), rhr ± up to 1.5 bpm. Use the same `Math.sin` wobble as `demo.ts`, with salts 1, 3 and 4. `wobble: false` returns n identical copies.
- Times in tasks: `'HH:MM'` on `date`, or `'D+n HH:MM'` n days later. Task defaults: `importance 50`, `urgency 20`, `kind 'admin'`, `projectId 'scenario'`, `status 'todo'`, `estimateMin = baseEstimateMin = minutes`, `steps []`, `skipCount 0`, `createdAt = updatedAt = date − 3 days`.
- Events: `source 'parabolic'`, `kind` default `'meeting'`, `title` default the id.
- Settings: `{ ...DEFAULT_SETTINGS, timeZone, adaptToHealth: spec.adaptToHealth ?? true }`. Check-in at `at` (default `'08:30'`) on `date`.

- [ ] **Step 1: Write the failing tests:**
  - `it('ends a 7h30 night from 23:30 at 07:00 on the scenario date')`.
  - `it('starts an after-midnight onset on the scenario date')`: onset `'02:00'`, asleep `'5h'` → start at 02:00 and end at 07:00 on `date`.
  - `it('puts HRV and resting HR on the wake day for a late onset')`: same night with `hrv: 60, rhr: 55` → `dayDiff(now, sample.end, tz) === 0` for both.
  - `it('measures a night across the 25 Oct 2026 clock change in epoch time')`: date `'2026-10-25'`, onset `'23:30'`, asleep `'7h30'` → `end − start === 450 * MINUTE` and `minuteOfDay(end, 'Europe/Rome') === 6 * 60`.
  - `it('builds the same world twice')`: `buildWorld(spec)` deep-equals a second call; `nights(5, …)` values differ from each other but match across calls.
  - `it('reads durations and relative times')`: `duration('7h30') === 450`, `duration('45m') === 45`; task `due: 'D+1 12:00'` → 12:00 local the next day.
- [ ] **Step 2: Run** `npx vitest run packages/fixtures/test/scenario-world.test.ts`. Expected: FAIL (module not found).
- [ ] **Step 3: Implement `world.ts`** to the semantics above. Throw an `Error` naming the bad string for a malformed time or duration.
- [ ] **Step 4: Run** the same command. Expected: PASS. Then `npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(PAR-074): deterministic scenario world builder`.

### Task 4: Readiness scenarios and runner (PAR-074)

**Files:**
- Create: `packages/fixtures/src/scenarios/types.ts`, `packages/fixtures/src/scenarios/readiness.ts`
- Create: `packages/scheduler/test/scenarios.test.ts`
- Modify: `packages/fixtures/src/scenarios/index.ts`

**Interfaces:**
- Consumes: `WorldSpec`, `buildWorld`, `nights` (Task 3); `createCapacityModel` from `@parabolic/scheduler`.
- Produces:
  ```ts
  export type ReadinessExpect =
    | { kind: 'lower_than' | 'not_lower_than' | 'equal_to' | 'less_confident_than'; other: WorldSpec }
    | { kind: 'readiness_is'; value: number }
    | { kind: 'strain'; value: boolean }
    | { kind: 'peak_later_than'; other: WorldSpec; byAtLeastMin: number };
  export interface ReadinessScenario { name: string; world: WorldSpec; expect: ReadinessExpect; todo?: string }
  export const READINESS_SCENARIOS: ReadinessScenario[];
  ```

**Runner semantics:** each scenario becomes one `it(name)`, or `it.todo(\`${name} (${todo})\`)` when `todo` is set. The estimate is `createCapacityModel({ samples, reports, events, settings, asOf: now }).at(now)`. Comparisons use `estimate.readiness`. Confidence order: low < medium < high. `strain` reads `'strain' in estimate ? estimate.strain : undefined` and expects strict equality. `peak` is the `minuteOfDay` of the largest `.exact` from 05:00 to 23:00 local on `date`, in 15-minute steps.

**Shorthands** (constants in `readiness.ts`): `USUAL = { asleep: '7h30', onset: '23:30', hrv: 64, rhr: 56 }`, `SHORT = { asleep: '5h', onset: '02:00', hrv: 64, rhr: 56 }`, `LONG = { …USUAL, asleep: '9h', onset: '22:00' }`, `base(n) = nights(n, USUAL)`, and the default world `{ date: '2026-10-20', clock: '10:40' }`.

**Scenarios** ("now" = expected to pass on the current model; otherwise `todo` names the spec work item):

| # | Name | world.nights (others default) | expect | When |
| --- | --- | --- | --- | --- |
| R1 | reads a short night lower than a usual one | base(27) + SHORT | lower_than base(27) + USUAL | now |
| R2 | reads three short nights lower than one | base(25) + SHORT ×3 | lower_than base(27) + SHORT | item 6 |
| R3 | restores readiness only partly after one long night | base(23) + SHORT ×4 + LONG | lower_than base(27) + LONG | item 6 |
| R4 | counts at least seven hours as sleep need | nights(28, {asleep '6h', onset '01:00', hrv 64, rhr 56}) | lower_than base(28) | item 6 |
| R5 | treats missing HRV as neutral, not poor | nights(28, {…USUAL, hrv: null}) | not_lower_than base(28) | now |
| R6 | is less confident without HRV | nights(28, {…USUAL, hrv: null}) | less_confident_than base(28) | now |
| R7 | reads a day with no wearable as neutral | `[]`, no check-in | readiness_is 65 | now |
| R8 | ignores an HRV dip inside the smallest worthwhile change | base(27) + {…USUAL, hrv 63} | equal_to base(27) + USUAL | item 6 |
| R9 | reads a large HRV drop lower than usual | base(27) + {…USUAL, hrv 45} | lower_than base(27) + USUAL | now |
| R10 | raises strain after days of high resting HR and low HRV | base(25) + {…USUAL, rhr 64, hrv 50} ×3 | strain true | item 8 |
| R11 | does not raise strain for one high resting HR day | base(27) + {…USUAL, rhr 64} | strain false | item 8 |
| R12 | places a night owl's peak later than an early riser's | nights(28, {…USUAL, onset '01:30'}) | peak_later_than nights(28, {…USUAL, onset '22:00'}), byAtLeastMin 60 | now |
| R13 | is less confident right after a device change | base(25) + nights(3, {…USUAL, source 'oura'}) | less_confident_than base(28) | item 4 |
| R14 | treats an implausible HRV outlier as missing | base(27) + {…USUAL, hrv 240} | equal_to base(27) + {…USUAL, hrv: null} | item 4 |
| R15 | measures sleep across the autumn clock change | date '2026-10-25', base(28) | equal_to date '2026-10-20', base(28) | now |
| R16 | reads a low-energy check-in lower than a high one | base(28), checkIn {energy 30, fatigue 70} | lower_than base(28), checkIn {energy 85, fatigue 15} | now |

- [ ] **Step 1: Write the types, the 16 scenarios and the runner**, plus `it('has unique scenario names')`.
- [ ] **Step 2: Run** `npx vitest run packages/scheduler/test/scenarios.test.ts --reporter=verbose`. Expected: R1, R5, R6, R7, R9, R12, R15, R16 PASS; the rest show as todo. Apply the triage rule (Global Constraints) to any "now" failure.
- [ ] **Step 3: Add the root script** `"scenarios": "vitest run packages/scheduler/test/scenarios.test.ts --reporter=verbose"` to `package.json`, then run `npm run scenarios`. Expected: the same table.
- [ ] **Step 4: Commit** `feat(PAR-074): readiness scenarios with direction and confidence expectations`.

### Task 5: Ranking scenarios (PAR-074)

**Files:**
- Create: `packages/fixtures/src/scenarios/ranking.ts`
- Modify: `packages/fixtures/src/scenarios/types.ts`, `packages/fixtures/src/scenarios/index.ts`, `packages/scheduler/test/scenarios.test.ts`

**Interfaces:**
- Consumes: Task 3 builders; `rankNow`, `planDays`, `dailyBudget`, `createCapacityModel` from `@parabolic/scheduler`.
- Produces:
  ```ts
  export interface RankingExpect {
    first?: string; before?: [string, string][]; notRanked?: string[]; blocked?: string[]; deferred?: string[];
    reasonIncludes?: { task: string; text: string }[]; capacityConfidence?: Confidence;
    plannedToday?: string[]; notPlannedToday?: string[];
  }
  export interface RankingScenario { name: string; world: WorldSpec; expect: RankingExpect; todo?: string }
  export const RANKING_SCENARIOS: RankingScenario[];
  ```

**Runner semantics:** input is `{ now, settings, tasks, events, capacity: createCapacityModel(…) }`. `rankNow(input)` gives `ranked`, `blocked` and `deferred` (ids via `.task.id`). Plans come from `planDays(input, 1, { budgetMin: dailyBudget(ranking.capacity.readiness) })[0]`, using the `taskId` of blocks. `before: [a, b]` means index of a < index of b in `ranked`, and both are present. Every scenario, not only those with `reasonIncludes`, also asserts that every `ranked[i].reason.trim()` is non-empty (Review Focus 5).

**Shorthands:** `TYPICAL = base(27) + USUAL` (from Task 4); `LOW = base(25) + SHORT ×3` with `checkIn {energy 25, fatigue 80}`; `RESTED = base(27) + {asleep '8h20', onset '22:40', hrv 74, rhr 53}` with `checkIn {energy 90, fatigue 10}`. Unlisted task fields take the builder defaults; `m` = medium demand.

| # | Name | World | Tasks / events | expect |
| --- | --- | --- | --- | --- |
| K1 | puts a task due today ahead of a more important one | TYPICAL | a {30, m, imp 60, due '13:00'}, b {30, m, imp 80} | first a; reasonIncludes a 'Due at 13:00 today.' |
| K2 | prefers light work in a short window at low capacity | LOW | event 11:10–12:00; light {25, low}, deep {90, high, kind deep, imp 55} | before [light, deep] |
| K3 | never ranks a blocked task | TYPICAL | a {30, m}, b {30, m, dependsOn [a]} | blocked [b]; notRanked [b] |
| K4 | ranks the task that unblocks others above an equal one | TYPICAL | a {30, m}, c {30, m}, b {30, m, dependsOn [a]}, d {30, m, dependsOn [a]} | before [a, c]; reasonIncludes a 'unblocks 2 tasks' |
| K5 | defers a snoozed task | TYPICAL | a {30, m, snoozedUntil '15:00'}, b {30, m} | deferred [a]; notRanked [a] |
| K6 | leaves finished tasks out | TYPICAL | a {30, m, status done}, b {30, m} | notRanked [a] |
| K7 | fits the task to a short opening between meetings | TYPICAL | event 11:05–12:00; short {20, m}, long {60, m} | first short |
| K8 | saves deep work for a strong morning | RESTED, clock '09:30' | deep {60, high, kind deep, imp 60}, admin {60, low, imp 60} | first deep; reasonIncludes deep 'It needs deep focus' |
| K9 | finds the opening on the autumn clock change day | TYPICAL, date '2026-10-25', clock '10:30' | event 11:00–12:00; fit {30, m}, nofit {45, m} | first fit |
| K10 | still explains every task without a wearable | nights [] | a {30, m}, b {30, low} | capacityConfidence low; reasonIncludes a 'Capacity is a rough estimate today' |
| K11 | keeps an approved time in the plan | TYPICAL | a {30, m, scheduledAt '15:00'}, b {30, m} | plannedToday [a] |
| K12 | leaves a long deep task out of a low-capacity day | LOW | deep {180, high, kind deep}, a {30, low}, b {30, low} | notPlannedToday [deep] |

All 12 are "now". Apply the triage rule to any failure.

- [ ] **Step 1: Write the types, the 12 scenarios and the ranking runner block** in `scenarios.test.ts`, including the global reason assertion.
- [ ] **Step 2: Run** `npm run scenarios`. Expected: K1–K12 PASS (or triaged), and the Task 4 results unchanged.
- [ ] **Step 3: Run** `npm run ci`. Expected: PASS.
- [ ] **Step 4: Commit** `feat(PAR-074): ranking scenarios with partial-order expectations`.
- [ ] **Step 5: Backlog.** Add PAR-073 and PAR-074 entries to `docs/product/backlog.md` in its existing style: what was built, that there is no behaviour or UI change, the Pixel check not applicable, all register entries `Verified: no`, and any triaged scenarios. Commit `docs: backlog entries for PAR-073 and PAR-074`.
