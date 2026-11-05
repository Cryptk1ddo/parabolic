# Insights that explain today: design

Date: 2026-11-05
Status: awaiting review
Design source: Paper, file "Parabolic App", page "Insights v2 · proposed"

## 1. Goal

Replace the Insights subpages, which all share one template, with pages that answer "why is today like this, and does it matter?" Add deeper sleep analysis that connects the body to the work, which a wearable's own app cannot do because it does not know the plan.

A page succeeds when someone can read its first screen in a few seconds and say what happened, what it did to today, and how sure the app is.

### Decisions already made

- Main job of a page: explain today. History is evidence, not the subject.
- Structure: a bridge chart of how capacity was built, then a page with its own chart for each signal.
- Build the night breakdown, the links screen and the estimate check before debt, rhythm and phases over time.
- Design in Paper first. The frames are the visual reference for this spec.

## 2. Non-goals

- No changes to `WEIGHTS`, capacity formula constants or `LOW_CAPACITY_THRESHOLD`.
- Sleep phases, breathing rate, skin temperature and the sleep low point do not change capacity. They are shown as not counted.
- No logging of compounds, doses or interventions (rule 8), so links never use them.
- No streaks, scores to keep up or engagement mechanics (rule 9).
- No findings that read as a sleep disorder or a diagnosis. Planning support only.
- No LLM. All sentences come from pure, tested templates. No health data leaves the phone (rule 7).
- No claim in the product or in marketing that this beats another app. That needs a side-by-side comparison of the real apps, which has not been done.
- The main Insights page with the rings stays as it is, apart from its links.

## 3. Page shape

Every page follows the same order:

1. **Verdict:** what happened and what it did to today.
2. **Evidence:** the chart made for this signal.
3. **Working:** how it was read, what counted, and how sure it is.
4. **Footnote:** the honest limit of this page.

Two kinds of verdict, so the pages do not all look alike:

- **A measurement** leads with the number and one sentence: Today, Sleep, HRV, Resting heart rate, Tasks done, Suggestions, Estimates, Night breakdown, Sleep debt.
- **A finding** leads with a plain statement in large type: Phases over time, Rhythm, What goes with your sleep, One link, How often the estimate was right.

Visual rules: code colour tokens (the Paper tokens are stale until PAR-084). Cobalt for up or more, amber for down, over or attention, white only for now, last night or a held item, so white always means "this one". Text always uses text tokens, never a series colour. Amber is never darkened, because it turns brown. Information sits on the ground, not in cards. Numbers use tabular figures. Bars only appear when they start from a real baseline: a chart with a truncated scale uses dots. Two measures never share one plot.

Motion follows the "Motion · new charts" frame and the existing "chart motion" frame. The motion follows what the chart means: bridge steps fall one after another, then the total lands with a tick. The night wipes left to right with heart rate following. Dots fade in oldest first, with the average drawn over them. A link's range opens from its centre. Charts draw once when the page opens, nothing loops, and with Reduce Motion everything appears at once while holding and ticks still work.

## 4. Screens

### 4.1 First set

| Screen | Evidence | Route |
| --- | --- | --- |
| Today | Capacity bridge, the rest of the day's curve, then confidence and a link to the estimate check | `/insights-today` |
| Sleep | When you slept, against your usual times. Counted, watching and "Go deeper" sections | `/insight/sleep` |
| HRV | Line inside your own range | `/insight/hrv` |
| Resting heart rate | Bars above and below your usual | `/insight/rhr` |
| Tasks done | Strip of the day: done, meetings, planned. Planned tasks show their reason (rule 5) | `/insight/tasks` |
| Suggestions | Where each item was and is now, with its reason | `/insight/suggestions` |
| Estimates | One dot per session by kind of work, then what it means today | `/insight/estimate` |
| Night breakdown | Cycles, phases in lanes, a heart rate curve on the same axis, and each phase against your range | new, `/insight/night` |
| What goes with your sleep | Effect and likely range for each link | new, `/insight/links` |
| One link | Every day behind a link, and whether something else could explain it | new, `/insight/links/[id]` |
| How often the estimate was right | Morning estimate against the day, and where it missed | new, `/insight/estimate-check` |

### 4.2 Second set

Phases over time, sleep debt and rhythm, in that order. Each gets its own plan once the first set is on the Pixel. "Go deeper" on the Sleep page shows only the screens that exist. The estimate check is reached from Today, not from Sleep, because it is about capacity.

### 4.3 States

- **No signals:** the bridge starts at 65 and shows dashed "No reading" rows at 0 points, with "Not poor, just unknown" and a Check in button.
- **Learning:** a signal under `MIN_BASELINE_DAYS` earlier days (the same baseline the model uses, over 60 days) shows its readings and "3 of 5 nights", with no range, and counts 0 points. On the bridge the row stays dashed at 0 and says "Learning, 3 of 5" when there is a reading. With a baseline but few recent readings, a signal shows its number and points; it is learning only when the baseline is missing.
- **Sleep without a baseline:** sleep counts against 7 hours until a baseline exists, as the model does. The page says "Against 7 hours until it learns yours" and never calls that "your usual".
- **One usual:** the usual range for HRV, resting heart rate and sleep is the 10th to 90th percentile of the same 60 days as the baseline. The rows on Insights and the pages use that one range, so they say the same thing. A range statement is never followed by an average clause that points the other way.
- **No phases:** the night shows the session only, says it may include time awake, and says a missing phase is not a poor night.
- **Signals off:** the existing message.
- **Too few:** a statistic below its minimum says "Too few to say" and what it needs. It never shows a number.
- **No reading on a day:** a gap or dashed mark in every chart, never a zero or a low value.
- **Links collecting:** shows each link with its progress on both sides, such as "6 of 8 days" and "3 of 8 days". The heading says there is nothing to report yet, on purpose.
- **Estimate check collecting:** shows progress to 20 days and the days so far as plain dots, with no expected range and no day called right or wrong.
- **Night detail can't be read:** if Health Connect fails or a permission is off, the screen says so and offers Try again. Totals still show from stored stage minutes, as one divided bar and four rows. No other screen is affected.
- **Loading the night detail:** totals appear at once from stored data, and the chart draws in when the read returns.

### 4.4 Interaction

- Hold a chart to read a day or moment. The title becomes the readout, so the finger never covers it. Other marks dim, each step gives a light tick, and letting go restores everything.
- On the night breakdown, both charts share one time axis and follow the same finger.
- The bridge opens short: Start, Your body, Your check-in, Time of day, Meetings, Capacity now. Your body adds up the four signals, and tapping it shows them, each opening its own page where one exists.
- Tapping any other step explains it in place, with its own numbers: "You said energy 80 and tiredness 28, which scores 78. It counts for half, so it moved today by 14." Only one row is open at a time.
- Every chart has a Chart and List control. The list holds every value, and TalkBack starts on it.
- Phases over time has a 14, 30 or 60-night control.
- Charts that can be held say "hold to read" in their heading until the person has held one once. That flag is the only new setting.
- A day with a value of exactly zero gets a small neutral mark, so it never looks the same as a day with no reading.
- Tapping a link opens its own page. While holding on that page, the title reads that day's date, condition and outcome.
- Hit areas are at least 44 pt. Every chart has an accessibility summary and a list view for TalkBack, so no value depends on seeing the chart.

Reanimated, Gesture Handler and `react-native-svg` are already dependencies. No new dependency is expected, and the holding behaviour in `health-chart.tsx` is the starting point.

## 5. Capacity bridge

New pure function in `packages/scheduler`: `capacityParts(input, t)`, beside `createCapacityModel`.

It returns the start value, one part per step (sleep, HRV, resting heart rate, sleep consistency, movement, check-in, time of day, meetings), and the same `value` as `model.at(t)`. The "Your body" row is the sum of the signal steps, and it must still add up after rounding, whether folded or open. Each part also returns the inputs its explanation needs, so the text and the number cannot disagree.

How the steps add up, from the current formula:

- With signals and a check-in: start 50. Each signal is half its recovery delta. The check-in is half of (score − 50).
- With signals only: start 50, full deltas.
- With a check-in only: start at the check-in score, with no signal steps.
- With neither: start at `NEUTRAL_READINESS`.
- Then time of day = `base × (factor − 1)`, where factor includes wake inertia, and meetings = `−loadPenalty`.
- Rounding and clamps: parts are displayed with largest-remainder rounding, so the shown steps always add up to the shown value. If a clamp changed the result, a "Limit" row appears.

Every step that uses a signal says what it is against: "40 min short", "3 ms over usual".

Tests must include a generated-world check that the parts add up to `model.at(t).value`, a DST test, and tests for each of the four cases above. Because the bridge must never disagree with the model, any later readiness model change (readiness spec section 6) has to update `capacityParts` in the same change.

## 6. Data

### 6.1 Sleep phases and night heart rate

Today only minutes per phase and the night's lowest heart rate reach the store. The sequence needed for the night breakdown is read and discarded.

- **Sequence:** read from Health Connect when the screen opens, held in component state, and never put in the store or database.
- **Night heart rate:** read for that one night when the screen opens, reduced to 5-minute means, and held the same way. The existing promise stays true: "Only the lowest point of each night and when it came are kept."
- **Cycles:** `sleepCycles(segments)`, pure. A cycle ends at the end of a REM block. The count is computed when samples are mapped, so "usually 5" can come from the 60-day window without keeping any sequences. It is an approximation and gets a `heur.sleep_cycles` entry in the research register.
- **Contract:** the health provider needs a way to read one night's detail. This touches `packages/shared/src/contracts.ts`, so it needs human review.
- **Demo:** `packages/fixtures` gets a night with segments and a night with none.

Phases are estimates from a consumer band. They are always labelled "Estimated", and the screen says they do not change capacity.

### 6.2 Links

New pure module `packages/scheduler/src/links.ts`. Inputs are samples, sessions, tasks and events. There is no new stored data.

The list is fixed and written down in advance, so the app does not search for patterns until something looks significant:

| Condition | Outcome |
| --- | --- |
| Slept 7 h or more | Focused minutes the next day |
| Asleep before your usual bedtime | Deep work overrun the next day |
| A meeting after 18:00 | Time of falling asleep that night |
| HRV above your average | Tasks done that day |
| Weekend shift over 30 min | Lateness starting planned work on Monday |

Method:

- Difference in means, with a 90% Welch interval. No randomness, so the same input gives the same output.
- At least 8 days in each group, or 6 weeks for the weekend link. Below that: "Too few to say", with what it needs.
- "Looks real so far" only when the interval excludes zero and the difference passes a minimum size set per link. Otherwise "Can't tell yet".
- Days are not independent and calendars confound results, so the wording is always "goes with" and never "causes". The footnote says so.
- **Could something else explain it:** the two groups of days are compared on meeting hours, tasks planned and share of weekend days. A factor that differs by more than a set amount is named on the link's page, with "that may explain part of this". The result stays visible; it is not adjusted or hidden. A link with such a factor is never labelled "Looks real so far" without that line.
- History is limited by the 60-day Health Connect window. That is why the weekend link needs 6 of 8 weeks.

The thresholds and minimum sizes are heuristics and get `heur.links_*` register entries. Reasons always show alongside a link. Nothing here creates a recommendation or changes a plan.

### 6.3 Estimate check

There is no record of what the app estimated on a past day, so this screen cannot work backwards. It starts empty and fills up.

- New stored record, one per local date: `{ id, date, day, readiness, estimateAt10, plannedCount }`, where `id` and `date` are the date as `YYYY-MM-DD` and days are compared by date. It is written the first time the engine runs that day, once fresh health and calendar reads have finished (health also waits for last night's sleep until 10:00). `estimateAt10` is `model.at(10:00)`, so every day is compared at the same hour.
- Outcome: the share of the day's planned tasks done by the end of the day, from existing task records.
- From 20 days, fit a line of outcome against estimate with leave-one-out residuals. A day "matched" when its residual is within a fixed band of 0.2 of the plan's share either way (`ESTIMATE_MATCH_BAND`), so a poor estimate scores poorly. The drawn band is the line plus and minus 0.2. "Higher estimates do go with more done" needs the fitted rise across the observed estimates to be at least 0.15 of the plan (`ESTIMATE_MIN_RISE`). Below 20 days the screen shows how many days it has so far.
- "Where it missed" lists the largest misses with the facts of that day. A pattern sentence such as "tends to underrate you after a short night" needs at least 5 days with the same sign.

This adds a stored value derived from health data. It stays on the phone but has to be included in export and delete, so it needs human review. The screen's copy says it grades the estimate, never the person. This is a simple check, not the calibration engine in section 8 of the readiness spec. It changes no weights.

### 6.4 Second-set data

- **Debt:** uses the existing `sleep.debt` register entry: `DEBT_NIGHTS = 7`, `DEBT_DECAY = 0.8`. The screen shows time behind and does not add capacity points, which stays with readiness spec section 6.
- **Rhythm:** uses `sleepNights` and `regularity`, which exist. The `sleep.sri` caveat applies: it is approximated from session start and end times.
- **Phases over time:** uses stored `stages`. A change is reported only when the two halves of the window differ by more than a minimum size for that phase.

## 7. Page sentences

Pure functions in `apps/mobile/src/state/insights-*.ts`, tested per state. One verdict template per page and state, each returning the existing `ReasonPart[]` so emphasis stays consistent.

- A sentence may only state what the data shows. "Your best stretch left is 16:00 to 18:00" comes from the highest stretch of the remaining curve, and is omitted when the rest of the day is flat within 2 points.
- Every number in a sentence comes from the same inputs as the chart on that page.
- HRV and resting heart rate are only ever compared with the person's own baseline (rule 6).

## 8. Before building

Check on the Pixel first, since the answers change the first set:

1. Does Google Health write sleep stages to Health Connect for the Fitbit Air, and which ones? If REM or the sequence is missing, the night breakdown falls back to what arrives, and the no-phases state becomes the common case.
2. Does it write heart rate often enough to draw a night curve? If not, that chart is dropped and the low point stays as a row.
3. Which readings arrive at all, and under what package name?

The build for this check is already available. Work should also rebase on the colour work, since `integrate/fitbit-signals` does not yet have PAR-082 onward.

## 9. Build order

One issue per PR, each under about 400 changed lines where possible. Numbers start at PAR-109, because PAR-101 to PAR-108 are taken by the renumbering.

| Issue | Change | Needs human review |
| --- | --- | --- |
| PAR-109 | `capacityParts`, with the generated-world test | |
| PAR-110 | Today page with the bridge and its no-signals state | |
| PAR-111 | Shared parts: verdict, working rows, chart hold, list view | |
| PAR-112 | Sleep page | |
| PAR-113 | HRV and Resting heart rate pages, including learning states | |
| PAR-114 | Tasks done and Suggestions pages | |
| PAR-115 | Estimates page | |
| PAR-116 | Reading one night's detail, and `sleepCycles` | `contracts.ts`, health data handling |
| PAR-117 | Night breakdown, holding and no-phases states | |
| PAR-118 | `links.ts`, with register entries | |
| PAR-119 | What goes with your sleep, and the page for one link | |
| PAR-120 | Daily estimate record, with export and delete | Export and delete flows |
| PAR-121 | How often the estimate was right, with its link from Today | |

PAR-120 should ship early even though its screen comes last, because the record can only start collecting once it exists. Agents cannot do the physical Android check, so each PR says so.

## 10. Testing

- Pure logic gets vitest coverage that describes behaviour: bridge sums, cycles, link statistics, estimate matching and every sentence state.
- Any new time logic has a DST test, including the 25-hour day for the night breakdown.
- Determinism: same input, same output, with no `Date.now()` or `Math.random()` in the scheduler.
- Missing data: every function is tested with missing readings, and the result never lowers capacity or draws a low value.
- A privacy test checks that night segments and heart rate curves never reach the store or the database.
- Every chart's list view is tested to hold the same values as the chart. The night list must add up to the total time.
- Device check per screen: holding does not fight scrolling or the pager, charts stay legible at Pixel 10a width, and TalkBack can read every value.

## 11. Open items

- The Pixel answers in section 8.
- The check-in carries half of capacity, and the bridge makes that very visible. Whether to change it is a separate decision about weights.
- "Start" on the bridge is the engine's neutral score and may still read as jargon. Check it on the device.
- Mock names, times and reasons in the Paper frames are examples, not product copy for reasons.
- The Paper frames for Today and others use illustrative values. Where they differ from this spec, this spec wins.
