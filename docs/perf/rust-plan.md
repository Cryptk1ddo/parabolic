# Rust plan: where a native module would pay, 2026-11-17

Decision D4 (Daniel, 2026-11-17): Rust is approved for whatever part of the app measurably improves speed, and only there. This is the data behind the choice, the candidates in order, and the result.

**Result: nothing is built yet.** No candidate shows a clear measured win today. The one measurement that could change that is on the Pixel (PAR-143), and it has not been taken.

## What was measured

All figures are medians in milliseconds, Node 22 on an Apple M-series laptop (`npm run bench`, `npm run perf:render`). The phone runs Hermes without a JIT, so the phone's figures will be several times higher; how many times is exactly what PAR-143 has to say.

### Where one action's JavaScript time goes

| Work, for one change of the plan (demo world, 23 tasks) | ms | Can Rust do it? |
| --- | ---: | --- |
| React rendering the screens (`perf:render`, "Complete the top task") | about 7 to 8.5 | No. It is React and the app's components |
| The whole engine refresh (capacity model, plan, ranking, adjustments, curve) | 0.78 | Yes |
| of which `planDays(8)` | 0.15 | Yes |
| of which `createCapacityModel` | 0.29 | Yes |
| of which `rankNow` | 0.05 | Yes |

The engine is about a tenth of one action's work. The JS-level pass on this branch went after the other nine tenths.

### The engine by world size, and the cost of the boundary

A native engine is called with the input written out and the result read back. The last column is only the JavaScript half of that, as JSON: the least a call could cost before Rust computes anything.

| World | Input size | Full refresh | `planDays(8)` | `rankNow` | Boundary, JS half only |
| --- | ---: | ---: | ---: | ---: | ---: |
| demo (23 tasks) | 42 KB | 0.78 | 0.15 | 0.05 | 0.14 |
| heavy (230 tasks) | 179 KB | 3.85 | 2.22 | 0.51 | 0.49 |
| extreme (1,150 tasks) | 791 KB | 18.0 | 12.0 | 2.61 | 1.86 |

Reading it:

- **Demo size, which is a real person's list:** writing the input out costs as much as planning in TypeScript (0.14 against 0.15). A Rust planner that took no time at all would save nothing.
- **Heavy:** the best case for the whole refresh as one call is 3.85 ms down to about 0.5 ms plus Rust's own parsing and computing: at most about 3 ms saved, on a list ten times a real one.
- **Extreme:** at most about 16 ms saved on a list fifty times a real one.

A binary format through UniFFI instead of JSON would lower the boundary cost, but it still has to walk and copy the same 42 to 791 KB of objects on every refresh.

## Candidates, in order

| # | Candidate | Measured hotspot | Expected gain | Build and APK impact | Verdict |
| --- | --- | --- | --- | --- | --- |
| 1 | The whole engine refresh as one coarse call (time, signals, capacity, scoring, `planDays`, ranking) | 0.78 ms demo, 3.85 heavy, 18.0 extreme | None at demo size. At most about 3 ms (heavy) and 16 ms (extreme) in Node; unknown on the phone | About 1,700 lines must move together, because the planner calls the capacity model in its inner loop. A local Expo module with UniFFI, a Rust toolchain in every build, a time-zone database in the binary. Estimate, not measured: 1 to 3 MB per ABI, several minutes per build. The engine becomes asynchronous, which touches every screen that shows a plan | **Not now.** Becomes the first candidate if gate G1 is met on the Pixel |
| 2 | `planDays` alone | 0.15 / 2.22 / 12.0 ms | Less than candidate 1: the planner would call back into the TypeScript capacity model, or the model moves too and it is candidate 1 | Same module and toolchain as 1 | **No.** Cannot be cut out on its own |
| 3 | `proposeCalibration` | 0.46 ms at 200 sessions, 4.8 ms at 2,000 | A few milliseconds, at most once a week, never during a gesture | Same module and toolchain | **No.** Not on any path a person waits on |
| 4 | The deadline check (PAR-153), built in TypeScript as `findDeadlineConflict` | Measured as built: 0.15 / 4.6 / 24.6 ms with one `planDays` inside. The app passes the plan it already has, so the extra is about 0 / 2.4 / 12.8 ms. The heavy and extreme worlds hold 72 and 525 late tasks on purpose | None that a person would feel at real list sizes. It runs once per engine refresh, not during a gesture | As 1 | **No.** The rule is decided and built (`6d40445`); it is cheap, and it calls `planDays`, so it moves with the planner or not at all. The earlier test-side prototype (0.31 / 8.3 / 147 ms) is not what was built |
| 5 | Raw wearable streams, a substance engine | Do not exist (D1 is parked) | Unknown | | **Not applicable** |

What Rust cannot touch at all, and where the time is: React rendering, Fabric commits during animation, start-up module evaluation. `docs/perf/after-2026-11-17.md` covers those.

## When to build candidate 1

The existing gates in `docs/architecture/system-architecture.md` stand, now with D4's approval behind them:

- **G1 (start):** on the Pixel, release build, the person's real data: the full engine refresh is over 8 ms at the 95th percentile, or one engine call blocks the JS thread for more than 50 ms. Settings → Timings records exactly these marks (`engine.model`, `engine.plan`, `engine.rank`, `engine.adjustments`, `engine.curve`).
- **G2 (keep):** every golden vector matches; at least 3 times faster end to end including the boundary; no more than 3 MB per ABI and 5 minutes of build; `npm run ci` still passes without Rust installed.

If the phone turns out about ten times slower than this laptop, the demo-size refresh is about 8 ms: right on G1's line. That is why the number is needed, and why guessing either way would be wrong.

## What is ready for it

- Golden vectors for every engine function (`packages/scheduler/test/vectors/`, PAR-145), so a port can be checked value by value.
- The benchmark with a boundary row (`npm run bench`).
- The timing marks and the Timings screen (PAR-143).
- A Rust toolchain on this machine (cargo 1.96), with no Android targets installed. A native module cannot be built or run here: it needs an EAS or local Android build, which this pass was told not to start.

## What Daniel does next

1. A `preview` build on the Pixel, Settings → Timings, "Record timings" on, use the app for a few minutes on real data, share the table.
2. If the engine refresh p95 is over 8 ms: candidate 1 starts with PAR-146 (the Rust workspace and parity tests, no app dependency), then PAR-147 (the bridge spike).
3. If it is under: Rust stays parked for the engine, and the time goes to the Reanimated flag and the Home split instead.
