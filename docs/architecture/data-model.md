# Data model (MVP)

Source of truth for names: `packages/shared/src/types.ts`. All instants are epoch milliseconds (UTC); wall-clock values are derived with an explicit IANA zone from `EngineSettings.timeZone`.

| Entity | Key fields | Stored where | Synced |
| --- | --- | --- | --- |
| `Task` | importance, urgency, estimateMin, baseEstimateMin, demand, kind, deadline, dependsOn, status, scheduledAt, snoozedUntil, skipCount, repeat, milestoneId, proposalId, doneWhen, verification (`TaskVerification`: method `criterion` or `session`, at, criterion or sessionId) | SQLCipher | yes (ADR 0002) |
| `FixedEvent` | start, end, source, calendarId, kind | read live from device calendar; never written back. Time blocks made in Parabolic (source `parabolic`) are kept in SQLCipher | no |
| `Project` | name, goal | SQLCipher | yes (ADR 0002) |
| `Milestone` | projectId, title, doneWhen, deadline, importance, status (`open`, `achieved`, `dropped`), achievedAt. A goal the person states; the UI says "Goal" (ADR 0008) | SQLCipher (`milestones`); included in export and delete | no (waits on ADR 0002) |
| `PlanProposal` | milestoneId, source (provider, model), draft (`PlanDraft`: summary, tasks as `DraftTask`, questions), decision, decidedAt, taskIds. A model's validated draft awaiting the person's decision | SQLCipher (`plan_proposals`); included in export and delete | no |
| `AgentEvent` | type, runId, at, and per type: ids, counts, usage, cost, the names of the fields sent. Append-only audit log; never goal text, replies or errors | SQLCipher (`agent_events`); included in export and delete | no |
| `FocusSession` | startedAt, endedAt, plannedMin, activeMin, interruptions, outcome, focusRating, estimateFeel, capacityAtStart, plannedStart | SQLCipher | yes |
| `EstimateDay` | id and date (the local date when recorded, `YYYY-MM-DD`; one record per date), day (start of that local day), readiness, estimateAt10 (the capacity model's value at 10:00 local), plannedCount. Derived numbers only, no health reading. Compared by date, so a time zone change cannot move a day | SQLCipher (`estimate_days`); included in export and delete | **never** |
| `Recommendation` | kind, taskId, proposedStart/End, previousStart, reason, factors, confidence, inputs, decision, decidedAt | SQLCipher | yes |
| `HealthSample` | metric, value, unit, source, start, end, quality, stages (sleep only). Metrics: sleep_duration, sleep_consistency, hrv_rmssd, resting_hr, steps, respiratory_rate, skin_temp_delta, sleep_hr_min, sleep_hr_nadir_at | SQLCipher; idempotent on (source, metric, start, end) | **never** |
| `SubjectiveReport` | energy, fatigue, focus, mood, notes | SQLCipher | **never** |
| Settings | `EngineSettings`, estimate bias, onboarding done, view choices, `voiceLang` (`'en' \| 'ru' \| null`; null follows the phone's language; not in the export); key-value `meta` table | SQLCipher | no |
| `Consent` | permission, purpose, version, grantedAt, revokedAt. One for Health Connect (`healthConsent`) and one for the connected assistant (`assistantConsent`, for one address; ADR 0007) | SQLCipher (`meta`) | no |
| Connected assistant | name, address, model name, key | `expo-secure-store` only, as one item; never in SQLCipher, the export or a log. Deleted by Disconnect and by delete everything | **never** |

## Storage
`packages/database`: one table per entity holding the record as JSON under its id, plus identity columns and a unique key on `health_samples`. Migrations run in order by `PRAGMA user_version`. The app opens it with SQLCipher and a 32-byte key in `expo-secure-store`; `apps/mobile/src/state/persistence.ts` writes every store change in one transaction.

## Invariants (enforced by tests)
- `estimateMin` is always derived from `baseEstimateMin` × a bounded per-kind bias in [0.7, 1.6]; learning never compounds.
- `scheduledAt` changes only through an approved `Recommendation` or a direct user edit.
- `Recommendation.previousStart` makes every approved move exactly undoable.
- A task with open `dependsOn` is never ranked or planned before its blockers.
- When tasks cannot all be done by their deadlines, nothing is dropped or moved: the engine returns a `DeadlineConflict` (what is late, what to let slip, least important first, what then fits, why) and only the person's acceptance holds a task back. Accepted task ids are kept in `meta` as `lateAccepted` (PAR-153).
- Agent-proposed tasks are added only by `decidePlan(proposal, 'approved')`, without `scheduledAt`; undo restores the previous task list exactly. A model never sets importance, urgency, a deadline or a time (ADR 0008).
- `Task.verification` is set only by the person confirming `doneWhen` or by a focus session that ended `done`; a `Milestone` is `achieved` only by the person's confirmation (ADR 0009).
- The person can edit an open `Milestone` (title, doneWhen, deadline, importance), drop it and reopen it. None of this changes or deletes a task. Title and doneWhen are locked while a plan request runs or a plan waits. Dropping declines the waiting plan; its Undo restores that goal and its proposals only (PAR-158).
- A task the person adds or attaches by hand carries `milestoneId` and no `proposalId`, needs no `doneWhen`, and cannot repeat. Its goal belongs to the same project as the task. Hand-made tasks do not stop a plan being asked for, and their titles are never sent (PAR-159).
- No function in `packages/agent` that builds an outgoing request can receive health, check-in, capacity, calendar or estimate data (ADR 0007; boundary and leak tests).

## Not in the MVP
`substances`, `intervention_events` (ADR 0005), collaborative calendars, recurrence beyond daily, weekdays and one weekday a week (no RRULE).

## Repeating tasks
`Task.repeat` (`every: 'day' | 'weekday' | 'week'`, with `weekday` for weekly). Completing a repeating task creates the next occurrence as a new task (id `<first id>~<day>`), hidden by `snoozedUntil` until its day, keeping the times of day of its deadline and planned start; a planned start that would overlap protected time is dropped. Undoing the completion restores the previous task list exactly, which removes the new occurrence.
