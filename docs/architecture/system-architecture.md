# System architecture

How Parabolic is built today, where it is going, and what has to be measured before anything moves to Rust. Entity names and storage live in `data-model.md`; this file does not repeat them. Decisions are in `docs/decisions/`; the plan is in `docs/product/backlog.md` under "Architecture evolution".

Audited on 2026-11-11 against the working tree of `feat/par-131-137-agent-slice`.

Status words used here and in the backlog: **Implemented** (code and tests exist), **In progress** (code exists, not merged or not checked on a device), **Planned** (decided, not started), **Blocked** (waits on a named decision), **Proposed** (not decided).

## 1. What exists today

| Area | Where | Size | Status |
| --- | --- | --- | --- |
| Domain types, time, sun, calendar, repeat | `packages/shared` | about 750 lines of source | Implemented |
| Signals, capacity, ranking, day planner, links, calibration | `packages/scheduler` | about 2,550 lines of source, 2,450 of tests | Implemented. Calibration has no caller yet |
| Capture parser | `packages/capture` | 280 lines | Implemented |
| Encrypted document store | `packages/database` | about 250 lines | Implemented |
| Agent: brief, validation, proposals, model port, run log | `packages/agent` | about 600 lines | In progress (uncommitted) |
| App: routes, state, health, calendar, assistant adapter | `apps/mobile` | about 28,600 lines | Implemented, most of it not yet checked on the Pixel |
| Substance or pharmacokinetic code | none | 0 | Does not exist. ADR 0005 and rule 8 forbid it in the MVP |
| Rust | none in this repository | 0 | A Capacity Engine in Rust exists in the separate Tauri app (ADR 0003). It has not been compared with this one |
| Benchmarks, profiling | none | 0 | No device measurement of any kind has been recorded |
| Background tasks, notifications, Bluetooth | none | 0 | No dependency for any of them is installed |
| Native projects | generated | | `android/` and `ios/` are not in the repository (Continuous Native Generation). No local native module exists |

All domain computation is TypeScript. The scheduler is called from one file, `apps/mobile/src/state/engine.ts`, synchronously inside `useMemo`, and cached per input so each state change runs it once.

## 2. Layers

```mermaid
flowchart TB
  subgraph A["A. Presentation: React Native, Expo Router, Reanimated"]
    UI["Screens and components<br/>apps/mobile/src/app, components, design"]
  end
  subgraph B["B. Application: TypeScript"]
    Store["Store and actions<br/>state/store.ts"]
    Hooks["Engine hooks, cached per input<br/>state/engine.ts"]
    Consent["Consent, export, delete<br/>state/assistant.ts, storage/"]
    AgentState["Agent runs<br/>state/agent.ts"]
  end
  subgraph C["C. Core computation: pure, no clock, no I/O"]
    Shared["shared: types, time, sun"]
    Sched["scheduler: signals, capacity,<br/>ranking, planner, links, calibration"]
    Capture["capture: sentence parser"]
    Rust["parabolic-core in Rust<br/>PROPOSED, behind gate G1"]
  end
  subgraph D["D. Agent"]
    Agent["packages/agent: brief, validate,<br/>PlanProposal, decidePlan, run log"]
    Port["ModelProvider port<br/>openai_compatible adapter"]
    HermesAgent["Hermes Agent on the person's machine:<br/>model, tools, memory"]
  end
  subgraph E["E. Persistence"]
    DB["SQLCipher via expo-sqlite<br/>packages/database"]
    Keys["expo-secure-store:<br/>database key, assistant address and key"]
    Sync["Encrypted sync<br/>BLOCKED: ADR 0002, 0003"]
  end
  subgraph F["F. Platform"]
    HC["Health Connect, read-only"]
    HK["HealthKit<br/>PLANNED: PAR-021"]
    Cal["Device calendar, read-only"]
    Speech["On-device speech"]
    BG["Background tasks, notifications, BLE<br/>PROPOSED"]
  end

  UI --> Store
  UI --> Hooks
  Hooks --> Sched
  Store --> Sched
  Store --> Capture
  Sched --> Shared
  Sched -. "same inputs, same outputs" .-> Rust
  AgentState --> Agent
  Agent --> Sched
  Agent --> Port
  Port -- "goal text only, HTTPS, after consent" --> HermesAgent
  Store --> DB
  Consent --> Keys
  DB -.-> Sync
  HC -- "readings, in memory only" --> Store
  HK -.-> Store
  Cal -- "events, in memory only" --> Store
  Speech --> UI
```

Dashed lines are not built.

Two boundaries in this picture are rules, not preferences:

- **Health and anything derived from it stops at the phone.** Capacity, readiness, the placed schedule and check-ins never cross the `ModelProvider` port (rule 7, ADR 0007). The agent layer therefore cannot be given the engine's numbers while the model runs on a server, the person's own included. See decision D2 in section 7.
- **Nothing changes the plan without approval.** Engine output is a `Recommendation`, agent output is a `PlanProposal`, and only `decide` and `decidePlan` change tasks (rule 4, ADR 0008). A Rust core changes where the numbers are computed, never who approves them.

### Where each layer stands against the target

| Layer | Target | Today | Gap |
| --- | --- | --- | --- |
| A. Presentation | React Native, Expo, TypeScript | Implemented: Expo SDK 58, React Native 0.88, Reanimated 4, React Compiler on | Frame rate and start-up time never measured on the Pixel (PAR-007 acceptance still open) |
| B. Application | Workflow, events, permissions | Implemented: one store, every mutation an action, consent records, export and delete | No event bus and none needed yet. Engine runs on the JS thread |
| C. Core | Rust modules: physiology, substances, scheduler, prediction, core | Implemented in TypeScript, pure and tested. No Rust | See sections 4 to 6 |
| D. Agent | Hermes, routing, tools, memory, approval gates | In progress: one stateless call with one repair, validated on the phone; consent per address; append-only run log. Tools and memory live inside Hermes Agent, not on the phone | Not yet tried against a running Hermes. Spend (PAR-140) and eval (PAR-141) planned. Hand-off contract (ADR 0006) is a draft |
| E. Persistence | SQLite, secure storage, events, optional encrypted sync | Implemented: SQLCipher, key in secure store, agent events stored, no cloud backup | Sync is blocked on ADR 0003 |
| F. Platform | Health stores, wearables, BLE, notifications, calendar, background | Implemented: Health Connect (9 metrics, 60 days), calendar read-only, on-device speech | HealthKit deferred. Nothing runs while the app is closed. No BLE, no notifications |

## 3. Package dependencies

```mermaid
flowchart LR
  shared["@parabolic/shared"]
  scheduler["@parabolic/scheduler"]
  capture["@parabolic/capture"]
  database["@parabolic/database"]
  agent["@parabolic/agent"]
  fixtures["@parabolic/fixtures"]
  mobile["apps/mobile"]
  vectors["golden vectors (JSON)<br/>PAR-145"]
  core["core/ Rust workspace<br/>PAR-146"]
  bridge["local Expo module<br/>PAR-147"]

  scheduler --> shared
  capture --> shared
  database --> shared
  agent --> shared
  agent --> scheduler
  fixtures --> shared
  fixtures --> scheduler
  mobile --> shared
  mobile --> scheduler
  mobile --> capture
  mobile --> database
  mobile --> agent
  mobile --> fixtures
  scheduler -. "writes" .-> vectors
  core -. "must reproduce" .-> vectors
  bridge -.-> core
  mobile -. "behind a flag" .-> bridge
```

The Rust core never depends on TypeScript and the TypeScript packages never depend on Rust. They meet only at the golden vectors (tests) and at the local Expo module (run time, behind a flag). Deleting `core/` and the module returns the app to exactly what it is today.

## 4. Measured baseline

**Measured on 2026-11-11** with `npm run bench` (PAR-142): Node 22.23, Apple M1, V8 with JIT, median after warm-up. The three worlds are the demo world with its task list repeated 1, 10 and 50 times (`largeWorld` in `packages/fixtures`); events and health samples stay at the demo's 11 and 145. "Before" is the planner as it was; "after" is the planner with PAR-144, which gives identical plans.

| Operation | Demo: 23 tasks | Heavy: 230 tasks | Extreme: 1,150 tasks |
| --- | --- | --- | --- |
| Full refresh, before | 1.1 ms | 37 ms | 614 ms |
| Full refresh, after | 0.86 ms | 4.0 ms | 19 ms |
| `planDays(8)` with the daily budget, before | 0.48 ms | 34 ms | 591 ms |
| `planDays(8)` with the daily budget, after | 0.15 ms | 2.2 ms | 12.5 ms |
| `planDays(8)` with no budget, before | 0.45 ms | 69 ms | 1,270 ms |
| `planDays(8)` with no budget, after | 0.21 ms | 4.7 ms | 27 ms |
| `rankNow`, before | 0.06 ms | 0.91 ms | 12.3 ms |
| `rankNow`, after | 0.06 ms | 0.52 ms | 2.7 ms |
| `lowCapacityAdjustments` on a short-sleep morning, before | 0.37 ms | 11 ms | 218 ms |
| `lowCapacityAdjustments` on a short-sleep morning, after | 0.12 ms | 0.75 ms | 4.7 ms |

A full refresh is a fresh capacity model, the 8-day plan, the ranking, the recommendation, the adjustments and one energy curve.

These do not depend on the task count (145 samples):

| Operation | Median |
| --- | --- |
| `createCapacityModel` | 0.30 ms |
| `capacityParts` | 0.60 ms |
| `energyCurve`, one day | 0.17 ms |
| `hypothesisFeatures` | 0.11 ms |
| `proposeCalibration`, 200 sessions and 50 check-ins | 0.36 ms |
| `proposeCalibration`, 2,000 sessions and 500 check-ins | 3.3 ms |

What these numbers show:

1. **At the size of a real person's data the whole engine costs about a millisecond.** Nothing in signals, capacity, statistics or calibration is a bottleneck at any size tried.
2. **Only the day planner grew badly, and the cause was the algorithm, not the language.** For every placement `planDays` filtered and rescored every open task, `scoreTask` scanned all open tasks to count what a task unblocks, and the dependency check was a linear `tasks.find`. PAR-144 indexes tasks once, keeps a shrinking candidate list, and scores exactly only the candidates that a cheap bound says could still win. The heavy plan is 15 times faster and the extreme one 47 times, in TypeScript, with the same output.
3. **A person with 230 open tasks is unusual and one with 1,150 is not a product case.** The heavy world is the realistic upper bound to design for. After PAR-144 its full refresh is 4 ms in Node.

What these numbers do not show, and so stays a hypothesis until PAR-143:

- Time on the Pixel under the Hermes JavaScript engine. Hermes has no JIT; a slowdown of several times against V8 is commonly reported but has not been measured here. Even at 10 times, the demo-size refresh stays near one frame.
- The cost of `Intl.DateTimeFormat` on Hermes. A comment in `packages/shared/src/time.ts` calls it the slowest step in the engine and the file caches around it. On Android this is the most likely real cost.
- Start-up time, frame rate while swiping, memory and battery. None has been measured.
- Health Connect read time for 60 nights of heart rate. It is probably bounded by Health Connect's paging, not by arithmetic, so moving the arithmetic would not help.
- SQLCipher write time per store change.

## 5. Rust decision matrix

"Rust candidate" means "port if gate G1 is met for this workload", not "port".

| System | Lives in | Stay or move | Evidence | Note |
| --- | --- | --- | --- | --- |
| Screens, gestures, animation | TypeScript, Reanimated worklets on the UI thread | Stays | Rust cannot draw React Native views | Frame drops are fixed in the UI, not the engine |
| Store, actions, consent, export, delete | TypeScript | Stays | Orchestration, no arithmetic | |
| Capture parser | TypeScript | Stays | 280 lines, runs once per sentence | |
| Agent brief, validation, proposals | TypeScript | Stays | Time is the model call: seconds to two minutes against microseconds | Rust does nothing for model latency |
| Model call | Network, Hermes Agent on the person's machine | Server | ADR 0007 | |
| Persistence | SQLCipher through `expo-sqlite` | Stays native as it is | Already native code | Unmeasured; if writes are slow the fix is batching |
| Signals: gates, baselines, bands, sleep, cycles | TypeScript | Stays for now | 0.2 to 0.6 ms measured | Becomes a candidate only with raw streams, see below |
| Capacity model and capacity parts | TypeScript | Stays for now | 0.5 to 3.4 ms measured | Must move together with the planner if the planner moves, because the planner calls `capacity.at(t)` in its inner loop and a call per sample across the native boundary would cost more than it saves |
| Ranking | TypeScript | Stays | 0.06 ms measured | |
| Day planner `planDays` | TypeScript | **Fixed in TypeScript (PAR-144); candidate only if the Pixel still shows a problem** | 34 ms at 230 tasks before the fix, 2.2 ms after (Node) | Was the only measured growth problem |
| Calibration fit | TypeScript | Stays | 5.5 ms at ten times the realistic history; runs at most weekly | |
| Links and statistics | TypeScript | Stays | Small inputs, runs on one screen | |
| Constraint-based schedule optimiser | does not exist | **Strongest future candidate** | Hypothesis: search over placements is the one workload here that can need orders of magnitude more arithmetic | Prove on a TypeScript prototype that the greedy planner is not good enough first (PAR-152) |
| Raw wearable streams: beat-to-beat intervals, accelerometer | does not exist | **Candidate when it exists** | Hypothesis: tens of thousands of samples per night | Needs BLE, which is not approved (wrist concept) |
| Per-night heart-rate reduction | TypeScript, `health/health-connect-map.ts` | Stays until measured | Hypothesis: bounded by Health Connect paging | PAR-143 measures it |
| Substance simulation | does not exist | **Blocked** | ADR 0005, rule 8 | A one-compartment curve is a few hundred `exp` calls. Speed is not a reason to write it in Rust |
| Forecasting, trends | partly: trend features, calibration | Stays | Same sizes as calibration | |
| Time-zone arithmetic | TypeScript on `Intl` | Stays unless the planner moves | Hypothesis: slowest step on Hermes | A Rust port needs its own time-zone database, which can disagree with the phone's |
| Sharing one engine with the Mac app | Tauri app, separate repository | Decision D3 | ADR 0003 is open | This is a reuse argument, not a speed one, and is the strongest reason to have a Rust core at all |

Three things that are true whatever is decided:

- **Native speed is not app speed.** A call into Rust pays for serialising the input and the result and for a thread hop. For work that takes a millisecond in TypeScript the boundary can cost more than the work.
- **Off the UI thread does not need Rust.** The engine already runs off the UI thread; it runs on the JS thread. `react-native-worklets` is already installed and may be able to run it on a background runtime. Whether the engine can be loaded there is unverified.
- **Moving off the JS thread makes the engine asynchronous.** Today every hook returns a value in the same render. An asynchronous engine needs a pending state on every screen that shows a plan. That is a behaviour change and the largest hidden cost of any native or background engine.

## 6. Gates

Proposed thresholds. They need Daniel's agreement before they bind anything.

**G0, before any decision:** PAR-143 has produced device numbers.

**G1, before native Rust work starts (PAR-147):** one of these is true.
- After PAR-144, on the Pixel in a release build with real data, the full engine refresh is over 8 ms at the 95th percentile (half a frame at 60 Hz), or one engine call blocks the JS thread for more than 50 ms.
- A new workload is approved whose TypeScript prototype misses those budgets (the optimiser, raw streams).
- ADR 0003 is decided in favour of one engine shared with the Mac app.

**G2, to keep a Rust port after its pilot (PAR-148):** all of these are true.
- Every golden vector matches: identical integers, strings and ordering; raw floating-point values within 1e-9.
- End to end on the Pixel, including serialisation, the Rust path is at least 3 times faster at the 95th percentile than TypeScript on the heavy world, and the TypeScript path misses the G1 budget.
- No screen shows a new loading state for longer than 100 ms.
- The installed app grows by no more than 3 MB per ABI and the EAS build by no more than 5 minutes.
- `npm run ci` still passes for a contributor with no Rust toolchain installed.

If G2 fails, the module and the flag are deleted and TypeScript stays the only engine. During the pilot TypeScript remains the reference: the tests of record are the TypeScript tests.

## 7. Decisions that are Daniel's

| | Decision | Blocks |
| --- | --- | --- |
| D1 | Revisit ADR 0005. A substance engine needs dose records, which rule 8 forbids. ADR 0005 names what must come first: a privacy and regulatory review of intended purpose, a DPIA, and evidence that the core loop retains users | Phase 2 as written in the brief |
| D2 | May the person's own Hermes receive numbers derived from health (capacity, the placed schedule)? ADR 0007 says no and calls a change a separate decision. Without it, "the agent reasons over engine outputs" is only possible with a model running on the phone | Agent tool calls into the scheduler; Phase 5 as written |
| D3 | ADR 0003: the role of the Tauri app and its Rust Capacity Engine. Needs access to that repository | Sync (ADR 0002); the reuse argument for a Rust core |
| D4 | ADR 0010: the proposed way to bind Rust into the app | PAR-146, PAR-147 |
| D5 | The thresholds in section 6 | Every gate |
