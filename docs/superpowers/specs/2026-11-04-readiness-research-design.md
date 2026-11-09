# Research-grounded readiness: design

- Status: Draft for human review
- Date: 2026-11-04
- Covers: research register (E), scenario suite (A), signal layer (B), readiness model (C), personal calibration (D), hypothesis features (H)
- Touches reviewed areas (AGENTS.md): capacity formula constants, `packages/shared/src/types.ts` / `contracts.ts`, Health Connect record types and permissions

## 1. Goal

Parabolic should feel natural to use: the plan matches how the day actually goes, without the person tuning anything. Wearable data is the biggest lever. The aim is to process it better than vendor apps do, on the axes an app that reads platform summaries can win on:

1. Per-person statistics with honest confidence, instead of population thresholds.
2. Correct handling of sources (never mixing devices or measurement methods in one baseline).
3. Validation against the person's own outcomes, on the device.
4. Every number explained, every constant traceable to research.

We read summaries from Health Connect (and later HealthKit), not raw sensor streams, so we do not compete on sensor-level signal processing.

### What "right" means (ground truth)

Readiness is judged by how well it predicts **focus-session outcomes** (primary) and agrees with the **morning check-in** (secondary). The scenario suite (A) encodes expected behaviour before any personal data exists; calibration (D, section 8) measures the primary target once it does.

### Beta constraints

- Device: Pixel phone with a **Fitbit Air** as the only wearable, synced by the Google Health app. Fitbit's HRV is nightly RMSSD, which matches `hrv_rmssd`; this is assumed for the Air until checked on the device. No SDNN handling is needed for the beta.
- Respiratory rate, skin temperature and night-time heart rate are in scope (5.6). Which of them Google Health actually writes to Health Connect for the Air is confirmed on the device; a metric that is absent is simply missing (neutral).

## 2. Non-goals

- No medical claims or diagnoses. The strain flag (6.3) suggests lighter work; it never names a condition.
- No new prompts or questionnaires. Calibration uses check-ins and sessions that already exist.
- No neural networks and no cloud processing. Everything is pure TypeScript on the device (rules 1 and 7).
- No scoring of sleep stages in this design. Stage minutes are stored (5.6) and registered as weak evidence only.
- No intervention, supplement or dose data (rule 8, ADR 0005). This excludes the diet, thyroid, progesterone and supplement parts of Ray Peat's work; only his measurable physiological ideas are used (section 7).
- No streaks, readiness goals or score-chasing UI (rule 9).
- HealthKit (PAR-021) stays deferred; the signal layer is written so SDNN sources can be added later as their own metric, never converted into RMSSD.

## 3. Approach

Research priors plus bounded personal calibration. The model starts from published effects, so it is sensible on day 1. After enough sessions, a Bayesian update shifts component weights towards the person, within bounds, and only after the person approves it. A model learned purely from data was rejected: n-of-1 data is too small for months, and it is harder to explain (rule 5).

## 4. Research register (E)

### 4.1 Layout

`docs/research/` with one file per topic: `hrv.md`, `sleep.md`, `circadian.md`, `illness.md`, `light.md`, `calibration.md`, `heuristics.md`, `peat.md`.

Every entry has one evidence tier:

- `research`: published, peer-reviewed findings (meta-analysis, trial, observational, consensus). May set a constant with a non-zero effect.
- `heuristic`: a product choice with no strong basis. Labelled as such, never given an invented citation.
- `hypothesis`: an untested claim. May only define a feature whose prior weight is 0 (section 7). Each hypothesis entry also states the mainstream view of the same question, next to it.

Each entry:

```md
## hrv.swc
- Claim: Day-to-day changes in ln(RMSSD) smaller than 0.5 × the person's own SD are noise, not a real change.
- Sets: SWC_FACTOR = 0.5
- Source: Buchheit M. Monitoring training status with HR measures: do all roads lead to Rome? Front Physiol. 2014;5:73.
- Evidence: narrative review of athlete studies
- Population caveats: athletes; healthy adults
- How we apply it: band around the personal ln(RMSSD) baseline; no effect inside the band
- Verified: no
```

`heuristics.md` holds constants with no strong research basis (for example the meeting-load penalty and the label thresholds). They are labelled as heuristics, not given invented citations.

### 4.2 Enforcement

- Every exported numeric constant in `packages/scheduler/src/capacity.ts`, `signals/` and `readiness/` carries a `// research: <id>` comment.
- A test (`packages/scheduler/test/research-register.test.ts`) parses those files and the register. It fails if a constant has no tag or a tag names a missing entry.
- `Verified: no` is the default. An entry changes to `yes` only after a person has read the source. DOIs are added at verification and are not written from memory. CI reports the count of unverified entries but does not fail on it.

### 4.3 Starting entries

| Id | Constant(s) | Source |
| --- | --- | --- |
| `hrv.log` | ln transform of RMSSD | Plews et al. 2012, Eur J Appl Physiol |
| `hrv.rolling7` | 7-day rolling mean, ≥ 3 of 7 nights | Plews et al. 2013, Sports Med 43:773–781 |
| `hrv.swc` | SWC_FACTOR = 0.5 | Buchheit 2014, Front Physiol 5:73; Hopkins 2000, Sports Med |
| `hrv.cv` | 7-day CV as weak strain signal | Plews et al. 2012; Flatt & Esco (HRV CV papers) |
| `rhr.band` | resting HR band, same SWC logic | Buchheit 2014 |
| `stats.mad` | modified z, cut-off 3.5 | Iglewicz & Hoaglin 1993, *How to Detect and Handle Outliers* |
| `sleep.need` | need = personal median clamped to 420–540 min | Watson et al. 2015, Sleep 38(6):843–844 |
| `sleep.debt` | cumulative shortfall, decaying | Van Dongen et al. 2003, Sleep 26(2):117–126; Belenky et al. 2003, J Sleep Res 12:1–12; Kitamura et al. 2016, Sci Rep 6:35812 |
| `sleep.sri` | regularity index | Phillips et al. 2017, Sci Rep 7:3216; Windred et al. 2024, Sleep 47(1) |
| `circ.twoprocess` | Process S time constants | Borbély 1982, Hum Neurobiol 1:195–204; Daan, Beersma & Borbély 1984, Am J Physiol 246:R161–R183 |
| `circ.chronotype` | phase from habitual sleep midpoint | Roenneberg, Wirz-Justice & Merrow 2003, J Biol Rhythms 18(1):80–90 |
| `circ.inertia` | existing INERTIA_* constants | Åkerstedt & Folkard 1997, Chronobiol Int 14(2):115–123; Jewett et al. 1999, J Sleep Res |
| `illness.rhr` | RHR above band for ≥ 2 days | Radin et al. 2020, Lancet Digit Health 2(2):e85–e93; Mishra et al. 2020, Nat Biomed Eng 4:1208–1220 |
| `illness.temp_resp` | skin temperature and respiratory rate above band as second strain signal | Mishra et al. 2020; Radin et al. 2020 |
| `circ.car` | cortisol rise 30–45 min after waking is normal (mainstream view beside `peat.stress_rhythm`) | Pruessner et al. 1997, Life Sci 61:2539–2549; Clow et al. 2010, Neurosci Biobehav Rev 35:97–103 |
| `light.prc` | morning light advances, evening light delays the clock (mainstream view beside `peat.darkness`) | Khalsa et al. 2003, J Physiol 549:945–952; Gooley et al. 2011, J Clin Endocrinol Metab 96:E463–E472 |
| `light.solar` | sunrise, sunset, day length from coordinates | NOAA solar calculator equations; Meeus 1998, *Astronomical Algorithms* |
| `calib.brier` | Brier score for model comparison | Brier 1950, Mon Weather Rev 78:1–3 |
| `peat.warmth` | hypothesis: higher temperature trend = higher metabolic rate | Peat (newsletters, books); tier `hypothesis` |
| `peat.pulse` | hypothesis: higher resting pulse trend with warmth = higher metabolic rate | Peat; tier `hypothesis` |
| `peat.breathing` | hypothesis: slower breathing (CO₂ retention) is protective | Peat; tier `hypothesis` |
| `peat.stress_rhythm` | hypothesis: stress hormones rise in the early-morning hours when metabolism is low | Peat; tier `hypothesis` |
| `peat.darkness` | hypothesis: darkness and short days act as stressors | Peat; tier `hypothesis` |
| `heur.meeting_load` | meetingLoadPenalty constants | heuristic |
| `heur.labels` | capacity label thresholds, NEUTRAL_READINESS = 65 | heuristic |
| `heur.points` | point magnitudes per component (6.1) | heuristic within research direction |

## 5. Signal layer (B)

New pure module `packages/scheduler/src/signals/`. The per-day de-duplication, baseline and signal code now inline in `capacity.ts` moves here unchanged in behaviour first (work item 3), then gains the rules below.

### 5.1 Source selection

For each metric, the **primary source** is the source with the most days of data in the last 14 local days (tie: most recent sample). Baselines use only the primary source. A source with data today or yesterday goes ahead of one without (`heur.primary_source`), so a switch takes 2 days rather than a week. When the primary source changes, its baseline starts fresh: confidence drops and the reason says "New device, learning your range". Days from the old source are not averaged in.

### 5.2 Quality gates

A sample counts only if:

- it is within the plausibility range: RMSSD 5–250 ms, resting HR 30–120 bpm, sleep 60–960 min, steps 0–100 000;
- for HRV, the night it belongs to has ≥ 180 min asleep;
- it does not look far better than the primary source's last 60 days: modified z-score beyond 3.5 in the better direction (`stats.mad`), once ≥ 14 days exist. The deviation has a floor per metric, so a tight history does not make ordinary movement look extreme.

A reading far on the **worse** side counts, because a sick morning is what the model is for, but stays out of the baseline. Three days in a row in one direction are a real shift: from the third on they count, and all of them join the baseline (`heur.outlier_direction`). Changed after final review of PAR-076: the first version rejected both directions, which made the worst mornings read as missing and scored them above milder ones, and locked a metric out for weeks after a lasting change.

A rejected sample counts as **missing**. It never lowers capacity (rule 6).

### 5.3 Baselines

- HRV is handled as ln(RMSSD) throughout (`hrv.log`).
- `today`: the latest valid value of the current local day (sleep: the night ending today).
- `rolling7` for HRV and resting HR: mean of valid values in the last 7 local days including today, needing ≥ 3 values (`hrv.rolling7`).
- `baseline.centre`: median of valid values over up to 60 days before today. Usable from 5 days (`MIN_BASELINE_DAYS`, unchanged).
- `baseline.spread`: 1.4826 × MAD over the same window. Usable from 14 days. Before that the band is unknown, so `band` is `'normal'` and confidence is lower.
- Storage keeps 60+ days in the encrypted database. Health Connect's first read still gives about 30 days.

### 5.4 Output

```ts
interface SignalState {
  metric: HealthMetric;
  today?: number;          // ms, bpm, min or count; HRV in ms for display
  rolling7?: number;       // HRV and resting HR only
  baseline: { centre?: number; spread?: number; days: number };
  z?: number;              // (rolling7 or today − centre) / spread, on ln scale for HRV
  band: 'below' | 'normal' | 'above';  // 'normal' when |z| < SWC_FACTOR or z unknown
  quality: 'ok' | 'rejected' | 'missing';
  source?: string;
}
```

### 5.5 Sleep features

From sleep sessions (start, end, minutes asleep) of the primary source:

- `asleepMin`, `onset`, `wake`, `midpoint` per night;
- `regularity` (0–100): the estimated share of 24 hours where sleep or wake state matches the same clock time on the previous day, from session intervals. True SRI uses minute-level epochs; this approximation is noted in `sleep.sri`;
- `debtMin`: section 6.1.

### 5.6 Health Connect changes (native, human review)

- `READ_DAYS` and retention cover 60 days.
- Sleep stage minutes (deep, REM, light, awake) are kept on the sample as optional fields, not discarded. They are not scored.
- New metrics, each with a `HealthMetric`, unit, Health Connect read permission and rationale copy:
  - `respiratory_rate` (breaths/min, nightly);
  - `skin_temp_delta` (°C from the device's own baseline, nightly). This is wrist skin temperature, not core or oral temperature; the register says so;
  - `heart_rate` read during sleep sessions only, reduced on the phone to two nightly values: `sleep_hr_min` (lowest 5-minute mean) and `sleep_hr_nadir_at` (when it occurred, as a fraction of the night). The raw series is not stored.
- All three go through the same source selection, quality gates and baselines (5.1–5.3). Plausibility ranges: 6–30 breaths/min, −3 to +3 °C, 30–120 bpm.

### 5.7 Solar features

Pure functions in `packages/scheduler/src/signals/solar.ts` compute sunrise, sunset and day length for a date from the rounded coordinates the weather feature already keeps (`light.solar`). No network call and no new location permission. Without a stored place they are missing. Derived per day:

- `wakeBeforeSunriseMin`: max(0, sunrise − wake);
- `photoperiodRank` (0–1): the day's length within the year's range at that latitude.

## 6. Readiness model (C)

### 6.1 Day-level readiness

`readiness = NEUTRAL_READINESS + Σ wᵢ · pointsᵢ`, clamped 5–100, with `wᵢ = 1` until calibration (section 8). Each component returns points and a reason fragment. A missing component returns 0 points and adds to `missing`.

| Component | Points | Cap | Register |
| --- | --- | --- | --- |
| HRV trend | 0 inside ±SWC; else 6 × (z − sign(z) × 0.5), on ln(RMSSD) | ±12 | `hrv.*` |
| HRV variability | −2 when 7-day CV is above the person's 60-day CV band | −2 | `hrv.cv` |
| Resting HR | 0 inside ±SWC; else −4 × (z − sign(z) × 0.5) | ±8 | `rhr.band` |
| Sleep, acute | 10 per hour versus need (`sleep.need`) | −20, +5 | `sleep.need` |
| Sleep debt | −3 per hour of `debtMin` | −15 | `sleep.debt` |
| Regularity | −(70 − regularity) × 0.2 when regularity < 70 | −5 | `sleep.sri` |
| Check-in | (subjectiveScore − 65) × 0.5 | ±17 | `heur.points` |

Sleep debt: for the 7 nights before last night, `debtMin = Σ shortfallₖ × 0.8ᵏ` with `shortfallₖ = max(0, need − asleepMinₖ)`, k = 1…7. Last night is in the acute term only. A long night shrinks the acute term; it does not erase older shortfall, which matches the finding that recovery from restriction takes several nights. The 0.8 decay is a heuristic within the Kitamura 2016 range and is registered as such.

The magnitudes are priors (`heur.points`). Their direction comes from research; their size is what calibration adjusts and what the scenario suite constrains.

### 6.2 Confidence

- `high`: ≥ 3 components with data, HRV and resting HR baselines with spread (≥ 14 days), and no disagreement.
- `medium`: ≥ 2 components, or 1 component plus check-in.
- `low`: otherwise.
- **Disagreement** lowers confidence one step: a physiological component and sleep pointing in opposite directions by ≥ 6 points each. The reason names both ("HRV is above your usual range, but you slept 5 h").

### 6.3 Strain flag

Raised when resting HR is `above` its band on ≥ 2 consecutive days **and** HRV `rolling7` is `below` its band. `respiratory_rate` or `skin_temp_delta` above their bands count as a second signal in place of HRV (`illness.temp_resp`).

This is about **short-term jumps** (1–3 days against the 60-day baseline). The slow trend of the same signals over weeks is a separate hypothesis feature (section 7) and never raises or clears the flag. A fever is not read as good metabolism. The flag:

- produces a `Recommendation` proposing a lighter day (lower `dailyBudget`, low-demand tasks first). Nothing changes until it is approved; Undo restores the plan exactly (rule 4);
- uses plain, non-diagnostic copy: "Your resting heart rate has been higher than usual for two days. Lighter work might suit today.";
- is never sent anywhere (rule 7).

### 6.4 Intraday shape (two-process model)

Replaces the `CIRCADIAN` table.

- **Process S** is simulated from the last 3 nights of sleep sessions, starting at S = 0.5 at the first session's onset. Awake: `S ← 1 − (1 − S)·e^(−Δt/18.2 h)`. Asleep: `S ← S·e^(−Δt/4.2 h)` (`circ.twoprocess`). No sleep data: the reference schedule (wake 07:00, 8 h sleep).
- **Process C**: `C(t) = a₁·cos(2π(t − φ)/24) + a₂·cos(4π(t − φ − 3 h)/24)` with a₁ = 1, a₂ = 0.3, and peak phase φ = habitual midpoint + 12 h. Habitual midpoint is the median sleep midpoint over the last 14 nights (`circ.chronotype`), or 03:00 without data. The 3 h shift places the 12 h harmonic's dip after lunch.
- **Process W**: the existing sleep inertia factor.
- `alertness(t) = (C(t) − S(t))` mapped to 0–1 over the day's waking hours, then times inertia.
- The shape is **normalised to the day's mean over waking hours**, so `capacity(t) = readiness × (0.8 + 0.2 × shape(t)) × inertia − loadPenalty` keeps today's formula and range. Sleep loss counts once, in readiness, not again in the shape.

### 6.5 Interface

`CapacityModel.at(t)` and `CapacityEstimate` keep their fields. New optional fields: `components` (points and reason per component), `strain: boolean`. Ranking, planning and existing UI are unchanged by C.

## 7. Hypothesis features (H)

Ideas from Ray Peat's work, made testable on one person. Each feature has prior weight **0**: on day 1 it changes nothing. Only calibration (section 8) can give it weight, and only when it improves the held-out Brier score.

| Feature | Definition | Register | Mainstream view beside it |
| --- | --- | --- | --- |
| Warmth trend | 28-day mean of `skin_temp_delta` minus the previous 28 days | `peat.warmth` | — (skin temperature is a proxy, noted) |
| Pulse trend | 28-day mean of resting HR minus the previous 28 days, counted only when the warmth trend has the same sign | `peat.pulse` | `rhr.band`: higher than usual is strain |
| Breathing trend | 28-day mean of `respiratory_rate` minus the previous 28 days | `peat.breathing` | agrees in direction |
| Early-morning arousal | awake minutes in the last 2 h of the night, plus 1 if wake is ≥ 45 min before the habitual wake; also `sleep_hr_nadir_at` > 0.66 | `peat.stress_rhythm` | `circ.car` |
| Dark wake | `wakeBeforeSunriseMin` | `peat.darkness` | `light.prc` |
| Short days | 1 − `photoperiodRank` | `peat.darkness` | seasonal effects |

Rules:

- A feature's sign is learned, not assumed. The prior is centred on 0 with SD 0.25, so it needs consistent evidence to move.
- At most two hypothesis features carry weight at once, so the model cannot fit noise across all six.
- Each is shown in Health while it is being tested: "Testing on you: does waking in darkness affect your focus? Not enough data yet." Once it has weight, the reason fragment names it and its register entry, like any other component.
- Missing data makes the feature missing, never negative (rule 6).
- A scenario asserts that with all hypothesis weights at 0, readiness equals the model without them.

## 8. Personal calibration (D)

### 8.1 Data

- Primary: each finished focus session gives `y = 1` when `outcome === 'done'` and `estimateFeel !== 'longer'`, else `y = 0`. Features: component points and hypothesis feature values (section 7) at session start, task demand energy minus capacity.
  - Deviation (implemented): until work item 6 gives capacity components, the demand term is `demandGap` (minutes of the task beyond the window, scaled by `POINTS_TO_PROB`), not demand energy minus capacity. Check-in rows must leave the `check_in` component out of their points.
- Secondary: each check-in's energy, against the readiness computed without the check-in component.

### 8.2 Model

- Bayesian linear regression with a Gaussian prior centred on wᵢ = 1 (prior SD 0.35) for research components and on 0 (prior SD 0.25) for hypothesis features (section 7), updated in closed form. Deterministic and pure, in `packages/scheduler/src/calibration.ts`.
- No proposal before **20 sessions and 10 check-ins**.
- Each research weight is clamped to 0.5–2.0; each hypothesis weight to −1.0–1.0.
- Validation: the most recent 20% of sessions are held out. A new weight set is proposed only if its Brier score on them is lower than the current weights' (`calib.brier`).
- Proposed at most once per week.

### 8.3 Approval and display

- A card in Health: "Sleep predicts how your focus sessions go more than average. Count it more?" with **Approve** and **Keep as is**. Approval stores the weights; Undo restores the previous set exactly.
- Health shows "Tuned to you from 34 sessions" and each component's weight against the research default.

## 9. Scenario suite (A)

- Builders in `packages/fixtures/src/scenarios/`: `world({ now, timeZone, nights, hrv, rhr, checkIns, events, tasks })`, with helpers like `nights(7, { asleep: '7h30', onset: '23:30' })` and `shortNights(3, '5h')`.
- **Ranking scenarios (about 15)** state partial expectations: `first`, `before`, `notPlaced`, `reasonMentions`. Cases include a short window at low capacity, a deadline today, a blocked task, a dense meeting day, the 25 Oct DST day and a no-wearable day.
- **Readiness scenarios (about 15)** state direction, band, confidence and flag expectations, never exact values. Examples: three short nights read lower than one; missing HRV is not lower than neutral and is less confident; an HRV dip inside SWC reads normal; RHR above band for 3 days plus low HRV raises the strain flag; one long night after a debt only partly restores readiness; a night owl's peak is later than an early riser's; a device switch resets the baseline and lowers confidence.
- Expectations the current model cannot meet are `test.todo` until the work item that meets them.
- `packages/scheduler/test/scenarios.test.ts` runs in CI. `npm run scenarios` prints a pass table, the score any later tuning must improve.

## 10. Error handling

- Missing permission, missing metric or no data: the component is missing and neutral; confidence drops; never an error (ADR 0004).
- Clock or time-zone changes: all day boundaries use `@parabolic/shared` helpers with the settings zone; sleep sessions crossing a DST change are measured in epoch ms, never wall-clock hours.
- Corrupt or extreme values: rejected by quality gates (5.2), reported as missing.
- Calibration with degenerate data (all successes, all failures): no proposal.

## 11. Testing

- Unit tests per signal rule and component, including boundaries (exactly at SWC, exactly 5 and 14 baseline days).
- Property test: for any world, removing or corrupting any health sample never lowers capacity below the value without that metric.
- DST tests: sleep sessions across 25 Oct 2026 (Europe) and 1 Nov 2026 (US); the two-process simulation across both.
- The generated-world test in `engine.test.ts` keeps passing (rule 3).
- Privacy test: calibration and signals modules import nothing that performs I/O (lint boundary).
- Scenario suite (section 8).
- On-device check on the Pixel with the Fitbit Air for every work item. Agents cannot do this step; each PR says so.

## 12. Work order

Each is one `PAR-0xx` issue of about 400 changed lines.

1. Research register and tag-check test (E)
2. Scenario suite and `npm run scenarios` (A)
3. Signals module with no behaviour change; `capacity.ts` reads from it (B)
4. Source selection, quality gates, robust baselines, sleep features (B)
5. Health Connect: 60-day retention, sleep stages, respiratory rate, skin temperature, night-time heart rate (B, native, review)
6. Readiness components and confidence (C)
7. Two-process intraday shape (C)
8. Strain flag and its recommendation (C)
9. Solar features and hypothesis features at weight 0 (H)
10. Calibration engine, including hypothesis weights (D)
11. Calibration card, "Testing on you" rows and Health display (D, H)

Items 1–3 change nothing the person sees.

## 13. Open items

- Which of respiratory rate, skin temperature and heart rate Google Health writes to Health Connect for the Fitbit Air on the beta device (missing ones stay neutral).
- Whether the Air's sleep sessions reach Health Connect with stages. Without them, minutes asleep fall back to the whole session, including time awake.
- Whether the Air's HRV is nightly RMSSD, as assumed above.
- Which package name Google Health writes under, so the source shows by name.
- Every `peat.*` entry needs its specific source (newsletter or book title and year) filled in at verification.
- Later option, not in this design: the phone's ambient light sensor (Android only, new dependency, reads only while the app is open).
- Human verification of every register entry before item 6 merges.
- Review of `types.ts` / `contracts.ts` changes for new metrics and `CapacityEstimate` fields.
