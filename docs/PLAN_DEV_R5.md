# Development round 5 (29 Dec 2026) implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: use superpowers:subagent-driven-development or superpowers:executing-plans, task by task. Steps use checkboxes.

**Goal:** make importance and goals editable by the person, so the planner's largest input is theirs, and cut what the app loads and builds just after launch.

**Architecture:** rules stay in pure functions (`state/*.ts`), changes go through store actions with an exact Undo, and screens only call them. The two speed tasks change when or whether code runs, never what is shown.

**Tech stack:** TypeScript strict, Expo SDK 58, React Native, Zustand, Reanimated, Vitest.

**Spec:** `AGENTS.md`, `docs/product/backlog.md` (PAR-138, PAR-153, decisions 14 and 15), ADR 0008, ADR 0009, `docs/perf/after-2026-11-17.md`.

**Numbering:** the repo has no earlier `PLAN_DEV_R*` file. The perf log records four dated passes (17, 18, 27 and 28 Nov), so this is round 5.

## Baseline ("before") and result ("after"), 29 Dec 2026

Before: `3b0be8d`. After: `d5e3387`, all six tasks and the review fixes. M1 Mac, Node 22.23, timed runs with no agents running. Nothing here was measured on the Pixel.

| Gate | Before | After |
| --- | --- | --- |
| Typecheck, lint, tests, Android and iOS bundles | Pass | Pass (the four `ci` steps, run side by side) |
| Tests | 103 files; 1,522 passed, 6 todo | 103 files; 1,560 passed, 6 todo |

| Bundle (`npm run perf:bundle`) | 17 Nov | Before | After |
| --- | ---: | ---: | ---: |
| Minified JS | 4,148 KB, 2,200 modules | 4,367 KB, 2,273 modules | 4,325 KB, 2,271 modules |
| Evaluated at start-up | 2,849 KB, 1,613 modules | 3,055 KB, 1,685 modules | **3,005 KB, 1,683 modules** |
| App code at start-up | 607 KB | 737 KB | **687 KB** |

The 17 Nov column is the previously committed `bundle-latest.json`. `packages/agent` was 74 KB at start-up, of which `eval-cases.ts` 44.7 and `eval.ts` 9.5. Removing those two saved 54 KB (measured at PAR-160); the round's features add about 4 KB back.

| Render (`npm run perf:render`) | Re-renders (Home), before | After | Mounts, before | After | Gestures, before | After | ms, before | After |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| First frame | 0 | 0 | 117 | 117 | 7 | 7 | 10.7 | 10.5 |
| After the first frame: pages beside Home | 16 (6) | 19 (6) | 382 | 382 | 50 | 50 | 26.8 | 28.4 |
| Timeline: next day | 61 (37) | 61 (37) | 104 | 104 | 20 | 20 | 3.5 | 3.6 |
| Swipe released | 24 (0) | 24 (0) | 0 | 0 | 0 | 0 | 0.3 | 0.4 |
| Third day in a row | 61 (37) | 61 (37) | 56 | 56 | 2 | 2 | 2.7 | 2.6 |
| Home: pick tomorrow | 61 (37) | 61 (37) | 104 | 104 | 22 | 22 | 3.0 | 3.1 |
| Home to Timeline | 6 (0) | 6 (0) | 1 | 1 | 2 | 2 | 0.1 | 0.2 |
| Switch to week view | 17 (0) | 17 (0) | 302 | 302 | 68 | 68 | 3.3 | 3.5 |
| Complete the top task | 84 (17) | 84 (17) | 40 | 40 | 18 | 18 | 2.3 | 2.4 |
| Five minutes pass | 56 (5) | 56 (5) | 10 | 10 | 0 | 0 | 1.3 | 1.4 |
| Energy curve off | 13 (0) | 13 (0) | 0 | 0 | 0 | 0 | 0.1 | 0.1 |
| Toast / unchanged calendar read | 1 / 0 | 1 / 0 | 0 | 0 | 0 | 0 | 0 | 0 |

| Longest single commit after the first frame (PAR-161), median of three alternating runs | Before | After | Change |
| --- | ---: | ---: | ---: |
| Warm | 25.3 ms | 13.1 ms | −48% |
| Cold (first run) | 37.2 ms | 18.9 ms | −49% |

Counts before the round match the fourth pass, except the week view: 302 mounts, up from 295 (its rain bands).

| Engine (`npm run bench`), median / p95 ms | Demo, 23 tasks: before | After | Heavy, 230: before | After | Extreme, 1,150: before | After |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Full refresh | 0.77 / 1.26 | 0.79 / 1.29 | 3.84 / 4.05 | 3.94 / 4.23 | 17.9 / 18.1 | 18.6 / 18.9 |
| `planDays(8)`, budgeted | 0.15 / 0.17 | 0.15 / 0.17 | 2.20 / 2.39 | 2.25 / 2.50 | 11.9 / 12.1 | 12.3 / 12.6 |
| `findDeadlineConflict(8)` | 0.15 / 0.17 | 0.16 / 0.18 | 4.61 / 4.73 | 4.71 / 4.85 | 24.9 / 25.1 | 25.7 / 26.6 |

No engine file changed this round, so the few per cent between the two engine columns is run-to-run variation.

Rust stays closed (D4): the deciding number is a Pixel measurement (PAR-143), and nobody has taken it yet.

## What the audit found

1. **Importance cannot be changed anywhere.** It carries 26 of the 100 ranking points, the largest weight, and it decides what PAR-153 suggests to let slip. Capture gives every task 60 (70 only for two demo projects), and the task editor has no field for it. Among hand-made tasks the deadline suggestion therefore falls back to "longest first". The deadline sheet also tells the person to "change how much it matters", which they cannot do.
2. **Goals are write-once.** A typo, a new date or an abandoned goal cannot be handled (backlog decision 14).
3. **Hand-made tasks cannot count toward a goal** (decision 15). With no assistant connected, the goal screen says "add this goal's tasks yourself", and those tasks never attach. Attaching alone would also hide "Ask for a plan", which shows only while a goal has no tasks.
4. **Search cannot find a goal**, the Assistant screen or the weather city.
5. **The offline evaluation suite ships in the app** and is evaluated on every launch: 54 KB that no screen uses, exported through `packages/agent/src/index.ts`.
6. **The Timeline builds three days in one block** just after launch. A scratch prototype that builds today first and its neighbours after changed the longest commit from 37.0 to 17.8 ms cold (one run) and from 9.8 to 4.4 ms warm (median of 15). Total mounts stayed at 382.

Code health: no `TODO` or `FIXME` in app or package source. `day-page.tsx` is 1,722 lines, the largest file by a factor of three.

## Decisions this plan assumes (confirm with the go)

- **Dropping a goal** keeps its open tasks on the list as ordinary tasks. A plan still waiting is declined. Undo restores both, and a dropped goal can be reopened later.
- **Editing a goal** never rewrites its tasks: they keep their own dates and importance. The name and "Done when" are locked while a request runs or a plan waits.
- **An attached task** needs no "Done when" of its own. A repeating task cannot be attached, because its next occurrence would keep the goal open for ever.

## Global constraints

- Work on `dev/r-dec29`. No push, no publishing, no spending, no network or server changes. No new dependency, native module, native build or Expo upgrade.
- Do not stop or restart Metro on :8081. Free disk is about 7 GB: worktrees link the existing `node_modules`; never run a second install.
- Never stage `.DS_Store`, `.agents/`, `.claude/`, `.codex/` or `.mcp.json`.
- `packages/scheduler` and `packages/shared` stay pure and are not edited this round. `WEIGHTS`, golden vectors, `types.ts` and `contracts.ts` are untouched.
- Nothing changes the plan without the person's action, and Undo restores the earlier state (rule 4). No task is dropped silently (PAR-153).
- Health data never enters agent or goal code (rule 7, D2). D1 stays parked.
- Copy: plain, active, sentence case. Touch targets at least 44 pt. No `any`; no unexplained `!`.
- Every task updates its backlog entry, says "Not yet checked on the physical Android device", and ends with typecheck, lint and tests green.
- Timed measurements (`bench`, `perf:render`) run alone. Other gates may run side by side.

## Review focus

1. A task whose importance is not one of the three presets (60, from Capture) is opened and saved unchanged: it stays 60. (Task 1)
2. A goal is dropped while its plan request is in flight: no plan appears afterwards. (Task 2)
3. Undo of a drop after another task changed: the goal returns and the newer change stays. (Task 2)
4. A goal whose only task is hand-made and done, with a plan waiting: the waiting plan shows first. (Task 3)
5. The person taps "Next" or swipes before the neighbour days exist: the day still changes, and no empty page shows. (Task 5)

## Tasks at a glance

| # | Ticket | Task | Kind | Model | Depends on |
| --- | --- | --- | --- | --- | --- |
| 1 | PAR-157 | Set how much a task matters, and answer a deadline conflict with it | Feature, UX | `claude-sonnet-5-6` | none |
| 2 | PAR-158 | Edit, drop and reopen a goal | Feature | `claude-sonnet-5-6` | none |
| 3 | PAR-159 | Count a hand-made task toward a goal | Feature, UX | `claude-sonnet-5-6` | 1, 2 |
| 4 | PAR-160 | Keep the evaluation suite out of the app bundle | Optimisation | `claude-haiku-5-5` | none |
| 5 | PAR-161 | Build today's Timeline first, its neighbours after | Optimisation | `claude-sonnet-5-6` | none |
| 6 | PAR-162 | Search finds goals and the missing screens | UX, mechanical | `claude-haiku-5-5` | none |

Tasks 1, 2, 4, 5 and 6 touch different source files and can run in separate worktrees. Task 3 follows 1 and 2 because it edits the same files. `backlog.md` is shared: each task appends only its own section, and the coordinator resolves the order when integrating.

---

### Task 1: Set how much a task matters (PAR-157)

**Why:** it gives the person the ranking's largest input, and makes the PAR-153 suggestion mean what it says.

**Files**
- Modify: `apps/mobile/src/state/task-edit.ts`, `state/goals.ts`, `app/task-edit.tsx`, `app/capture.tsx`, `app/task/[id].tsx`, `app/deadline-conflict.tsx`
- Test: `apps/mobile/test/task-edit.test.ts`, `goals.test.ts`, `deadline-conflict.test.ts`

**Interfaces**
- Consumes: `IMPORTANCE` (`some` 40, `a_lot` 65, `most` 90) and `IMPORTANCE_OPTIONS` from `state/goals.ts`.
- Produces: `importanceKey(n: number): ImportanceKey` in `state/goals.ts` (below 53 `some`, below 78 `a_lot`, else `most`); `TaskEdit.importance: number`.

- [ ] Write failing tests:
  - `importanceKey` for 52, 53, 77, 78 gives `some`, `a_lot`, `a_lot`, `most`.
  - `applyEdit(task60, editableFrom(task60), ctx).task.importance` is 60; with `importance: 90` it is 90.
  - `editProblem` refuses `NaN`, -1 and 101 with "Say how much it matters."
  - In the existing deadline world, `editTask('report', { ...editableFrom(report), importance: 95 })` gives a conflict whose `slip` no longer suggests holding `report` back (`until` unset or absent); the toast's Undo brings back the first conflict id.
- [ ] Run `npx vitest run apps/mobile/test/task-edit.test.ts apps/mobile/test/goals.test.ts apps/mobile/test/deadline-conflict.test.ts`. Expect failures on the new names.
- [ ] Add the field to `TaskEdit`, `editableFrom`, `editProblem` and `applyEdit`.
- [ ] Task editor: a "How much it matters" `Segmented` after Effort. It shows `importanceKey(edit.importance)` and writes `IMPORTANCE[key]` only when tapped.
- [ ] Capture: the same control inside the collapsed Edit panel, held in `over.importance`. Untouched, today's default stays.
- [ ] Task sheet: a "Matters" cell with the option's label.
- [ ] Deadline sheet: each row becomes a button that opens `/task-edit` for its task, with a chevron and the label suffix "Open to change how much it matters." The sheet already recomputes from the store on return.
- [ ] Run the tests, `npm run typecheck` and `npm run lint`. Commit `feat(mobile): PAR-157 set how much a task matters`.

**Acceptance:** importance can be set in Capture and the editor, and read on the task sheet. Ranking follows it. A conflict answers differently after an edit. No file in `packages/scheduler` changes.

### Task 2: Edit, drop and reopen a goal (PAR-158)

**Why:** a goal with a typo or a passed date is stuck today, and an abandoned one stays on Objectives.

**Files**
- Modify: `apps/mobile/src/state/agent.ts`, `state/goals.ts`, `app/goal-new.tsx`, `app/goal/[id].tsx`, `app/objectives.tsx`, `docs/architecture/data-model.md`
- Test: `apps/mobile/test/agent-slice.test.ts`, `goals.test.ts`, `persistence.test.ts`

**Interfaces**
- Produces, in `state/agent.ts` on `AgentActions`:
  - `editMilestone(id: Id, edit: GoalEdit): string | null` (what is wrong, or null once saved, with Undo)
  - `dropMilestone(id: Id): void` (with Undo)
  - `reopenMilestone(id: Id): void`
- Produces, in `state/goals.ts`: `interface GoalEdit { title: string; doneWhen: string; deadline: Instant | null; importance: number }`; `droppedGoals(projectId: Id, milestones: Milestone[]): Milestone[]`.

- [ ] Write failing tests:
  - An edit changes the four fields, trims text, leaves every task identical (`toBe`), and Undo restores the same milestone.
  - An empty name or "Done when" returns `goalProblem`'s sentence and changes nothing.
  - With a plan waiting, changing the name or "Done when" returns "Decide on the waiting plan first."; changing the date or importance is allowed.
  - Dropping sets `dropped`, declines the waiting proposal, logs `plan.decided` / `declined`, and leaves `tasks` identical.
  - Undo of a drop restores the goal and proposal, logs `undone`, and keeps a task added after the drop.
  - A request that resolves after its goal was dropped adds no proposal and returns `{ status: 'failed', kind: 'cancelled' }`.
  - `reopenMilestone` works only from `dropped`; editing or dropping an achieved goal does nothing.
  - Edited and dropped goals survive a reload from the database.
- [ ] Run those three test files. Expect failures.
- [ ] Implement the actions. Undo replaces only that milestone and its proposals, never the whole list. Drop and reopen have no log event of their own, because a new `AgentEvent` type needs review.
- [ ] `goal-new.tsx`: an optional `id` parameter edits that goal (title "Edit goal", button "Save changes"). A due date outside the presets shows as its own selected chip, as in the task editor. The objective is not editable. Note under Due: "Tasks already added keep their own dates."
- [ ] Goal screen: "Edit goal" and "Drop goal" for an open goal, both hidden while a request runs. Drop calls `cancelPlan(id)` first. Toast: "Dropped · {title}. Its tasks stay on your list." without the second sentence when there are none. A dropped goal shows "Reopen goal" and no request section.
- [ ] Objectives: a "Dropped goals · n" row under an objective's goals opens a list of them. It is absent at zero.
- [ ] Run the tests, typecheck and lint. Commit `feat(mobile): PAR-158 edit, drop and reopen a goal`.

**Acceptance:** every path above works and is tested. No task is ever deleted or changed by editing or dropping a goal. There is no new route and no shared-type change.

### Task 3: Count a hand-made task toward a goal (PAR-159)

**Why:** goals become useful without an assistant, which is how the app runs today.

**Files**
- Modify: `apps/mobile/src/state/task-edit.ts`, `state/goals.ts`, `app/task-edit.tsx`, `app/capture.tsx`, `app/goal/[id].tsx`, `docs/architecture/data-model.md`
- Test: `apps/mobile/test/task-edit.test.ts`, `goals.test.ts`

**Interfaces**
- Consumes: `TaskEdit` (Task 1) and the goal screen's actions (Task 2).
- Produces: `TaskEdit.milestoneId: Id | null`; `goalOptions(projectId: Id, milestones: Milestone[], currentId?: Id): Milestone[]` (open goals of that objective, plus the current one); `GoalSummary.canAsk: boolean`.

- [ ] Write failing tests:
  - `applyEdit` sets `milestoneId`, and removes the key when it is `null`.
  - `editProblem` with a repeat and a goal returns "A repeating task can't count toward a goal, because it never finishes."
  - `canAsk` is true for an open goal with no waiting plan and no task that has a `proposalId`, including one with only hand-made tasks. It is false once a plan was approved or waits, or the goal is closed.
  - With a waiting plan and all current tasks done, the state is `plan_waiting`, not `to_confirm`.
  - One hand-made task done gives `to_confirm`.
  - The brief for a goal with attached tasks equals the brief without them: their titles are never sent.
- [ ] Run both test files. Expect failures.
- [ ] Implement. In `goalSummary`, test `pending` before `to_confirm`.
- [ ] Task editor: a "Goal" chip row (None, then `goalOptions`). It is absent when there are none. Changing the project clears the goal. While "Repeats" is on, the row is replaced by the sentence above and the goal is cleared.
- [ ] Goal screen: "Add a task" opens `/capture?milestoneId={id}` for any open goal. The request, waiting and failure sections use `canAsk` instead of `state === 'no_plan'`.
- [ ] Capture with `milestoneId`: shows "Counts toward {goal}", uses the goal's project, and sets `contribution` to "Counts toward {goal}." Choosing another project, or writing a repeat, leaves the goal off and says so on that line.
- [ ] Run the tests, typecheck and lint. Commit `feat(mobile): PAR-159 count a hand-made task toward a goal`.

**Acceptance:** with no assistant, a person can add a goal, add tasks to it, finish them and confirm the goal. Asking for a plan still works after hand-made tasks exist.

### Task 4: Keep the evaluation suite out of the app bundle (PAR-160)

**Why:** 54 KB of test corpus is parsed and evaluated on every launch.

**Files**
- Modify: `packages/agent/src/index.ts`, `packages/agent/test/eval.test.ts`, `packages/agent/test/boundary.test.ts`

- [ ] Add a failing test to `boundary.test.ts`: `index.ts` exports neither `./eval` nor `./eval-cases`, and no other file in `src` imports them (except `eval.ts` importing `eval-cases`).
- [ ] Remove the two export lines. In `eval.test.ts` import `EVAL_GOALS` and `EvalCase` from `../src/eval-cases`, and `evaluateCase`, `evaluateSuite`, `formatEvalReport`, `scoreDraftQuality` from `../src/eval`. The files stay in `src`, so the purity checks still cover them.
- [ ] Run `npx vitest run packages/agent`, `npm run typecheck`, then `npm run perf:bundle`.
- [ ] Commit `perf(agent): PAR-160 keep the evaluation suite out of the app bundle`, with `docs/perf/bundle-latest.json`.

**Acceptance:** `packages/agent` at start-up falls from 74 KB to 22 KB or less, start-up code falls by at least 50 KB, and the same evaluation tests pass.

### Task 5: Build today's Timeline first, its neighbours after (PAR-161)

**Why:** the longest block after launch comes when the person first tries to swipe. D4's limit is a 50 ms block on the Pixel, and this one takes 37 ms cold on an M1 in a development build.

**Files**
- Modify: `apps/mobile/src/components/day/date-carousel.tsx`, `apps/mobile/test/perf/render.perf.tsx`, `apps/mobile/test/perf/render-smoke.test.ts`, `docs/perf/after-2026-11-17.md`

**Interfaces**
- Consumes: `afterFirstFrame(work): () => void` from `state/defer.ts`.
- Produces: two columns in the render report, `longest commit ms (median)` and `first run ms`.

- [ ] Add the two columns first, on unchanged code, and record the "before" from three separate `npm run perf:render` runs.
- [ ] Write failing smoke tests:
  - After the pager's deferred work but before the carousel's, one day page is mounted; after `flushFrames()` there are three.
  - "Next" pressed while only one is mounted ends on the next day once frames are flushed.
- [ ] In `DateCarousel`, render only the current page until `afterFirstFrame(() => startTransition(() => setNear(true)))`, then all three. Cancel on unmount.
- [ ] Until the neighbours are committed, a shared value keeps `reachable` at the drawn slot, so a swipe springs back instead of showing an empty page. A press or the start of a pan sets `near` at once. A pressed direction is kept and runs when the neighbours are drawn.
- [ ] Run the smoke test, then `npm run perf:render` alone, three times. Record before and after in the perf log.
- [ ] Commit `perf(timeline): PAR-161 build today first, its neighbours after`.

**Acceptance:** the longest commit after the first frame falls by at least 40%, both warm and cold, using the median of three runs. The final mount count is still 382. Re-renders and gestures in every other row do not rise. If it misses 40%, revert and record the result.

### Task 6: Search finds goals and the missing screens (PAR-162)

**Files**
- Modify: `apps/mobile/src/state/search.ts`, `apps/mobile/src/app/search.tsx`
- Test: `apps/mobile/test/search.test.ts`

**Interfaces**
- Produces: a `goals` value in `Group` and `Scope`, after `tasks` in `GROUP_ORDER`, label "Goals"; `SearchData.milestones: Milestone[]`.

- [ ] Write failing tests:
  - A goal is found by its title and by its objective's name, with target `/goal/{id}` and subtitle "{objective}".
  - A finished goal comes after open ones and reads "{objective} · met"; a dropped goal is not listed.
  - "hermes" finds Assistant (`/assistant`); "city" finds Weather city (`/weather-city`).
- [ ] Run `npx vitest run apps/mobile/test/search.test.ts`. Expect failures.
- [ ] Implement with the existing `rank`. Add both entries to `SETTINGS`. Pass `milestones` from the screen, and give the Goals group the existing `flag` icon and a scope chip.
- [ ] Run the tests, typecheck and lint. Commit `feat(mobile): PAR-162 search finds goals, the assistant and the weather city`.

**Acceptance:** the three tests pass, and results for the existing groups are unchanged.

---

## Result

| Ticket | Commit | Outcome |
| --- | --- | --- |
| PAR-157 | `7fc811f` | Done |
| PAR-160 | `43abd2d` | Done. 54 KB less at start-up (target 50) |
| PAR-158 | `200ed3f` | Done |
| PAR-162 | `a5105d5` | Done |
| PAR-159 | `d726cb6` | Done |
| PAR-161 | `0d133c2`, `b0b4c8a` | Done. −48% warm, −49% cold (target −40%) |
| Review | `d5e3387` | No blockers. Two edge cases fixed |

## Closing the round

- [x] Review the integrated diff once, with a model that did not write it.
- [x] Run `npm run ci`, then `perf:render`, `bench` and `perf:bundle`, and add an "After" column to the baseline tables.
- [x] Add these to `docs/product/pixel-session-checklist.md`: the importance control, both goal flows, a day swipe straight after a cold start, and TalkBack on the deadline rows.

## Considered and left out

- **"Add a buffer" (Estimates).** The app already lengthens later tasks of a kind, up to 1.6 times, when sessions feel longer than planned. A buffer built on the same sessions would count that overrun twice, and the page would offer it again after it was accepted. It needs a decision on which of the two owns the correction.
- **`planDays` skipping a task that is snoozed until later in the same opening.** A real gap, but the fix changes plans and the golden vectors, so it needs a decision.
- **A log entry for plan edits and undone verification.** Needs a new `AgentEvent` type in a reviewed file.
- **Splitting `day-page.tsx`.** Worth doing once the Pixel checks of the last gesture passes are signed off, so a regression can be traced.
- **Home re-rendering off screen on a day change** (37 of 61). Small in time (3.5 ms for the whole change), and it needs the phone to judge.
- **Hermes first request, PAR-143 timings, PAR-150 calibration, the paid evaluation, the Reanimated flag and inline requires.** Each waits on Daniel, the Pixel or an approval.
