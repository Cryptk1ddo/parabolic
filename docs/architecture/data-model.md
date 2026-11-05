# Data model (MVP)

Source of truth for names: `packages/shared/src/types.ts`. All instants are epoch milliseconds (UTC); wall-clock values are derived with an explicit IANA zone from `EngineSettings.timeZone`.

| Entity | Key fields | Stored where | Synced |
| --- | --- | --- | --- |
| `Task` | importance, urgency, estimateMin, baseEstimateMin, demand, kind, deadline, dependsOn, status, scheduledAt, snoozedUntil, skipCount, repeat | SQLCipher | yes (ADR 0002) |
| `FixedEvent` | start, end, source, calendarId, kind | read live from device calendar; never written back. Time blocks made in Parabolic (source `parabolic`) are kept in SQLCipher | no |
| `Project` | name, goal | SQLCipher | yes (ADR 0002) |
| `FocusSession` | startedAt, endedAt, plannedMin, activeMin, interruptions, outcome, focusRating, estimateFeel, capacityAtStart, plannedStart | SQLCipher | yes |
| `EstimateDay` | id and date (the local date when recorded, `YYYY-MM-DD`; one record per date), day (start of that local day), readiness, estimateAt10 (the capacity model's value at 10:00 local), plannedCount. Derived numbers only, no health reading. Compared by date, so a time zone change cannot move a day | SQLCipher (`estimate_days`); included in export and delete | **never** |
| `Recommendation` | kind, taskId, proposedStart/End, previousStart, reason, factors, confidence, inputs, decision, decidedAt | SQLCipher | yes |
| `HealthSample` | metric, value, unit, source, start, end, quality, stages (sleep only). Metrics: sleep_duration, sleep_consistency, hrv_rmssd, resting_hr, steps, respiratory_rate, skin_temp_delta, sleep_hr_min, sleep_hr_nadir_at | SQLCipher; idempotent on (source, metric, start, end) | **never** |
| `SubjectiveReport` | energy, fatigue, focus, mood, notes | SQLCipher | **never** |
| Settings | `EngineSettings`, estimate bias, onboarding done, view choices; key-value `meta` table | SQLCipher | no |
| `Consent` | permission, purpose, version, grantedAt, revokedAt | SQLCipher | no |

## Storage
`packages/database`: one table per entity holding the record as JSON under its id, plus identity columns and a unique key on `health_samples`. Migrations run in order by `PRAGMA user_version`. The app opens it with SQLCipher and a 32-byte key in `expo-secure-store`; `apps/mobile/src/state/persistence.ts` writes every store change in one transaction.

## Invariants (enforced by tests)
- `estimateMin` is always derived from `baseEstimateMin` × a bounded per-kind bias in [0.7, 1.6]; learning never compounds.
- `scheduledAt` changes only through an approved `Recommendation` or a direct user edit.
- `Recommendation.previousStart` makes every approved move exactly undoable.
- A task with open `dependsOn` is never ranked or planned before its blockers.

## Not in the MVP
`substances`, `intervention_events` (ADR 0005), collaborative calendars, recurrence beyond daily, weekdays and one weekday a week (no RRULE).

## Repeating tasks
`Task.repeat` (`every: 'day' | 'weekday' | 'week'`, with `weekday` for weekly). Completing a repeating task creates the next occurrence as a new task (id `<first id>~<day>`), hidden by `snoozedUntil` until its day, keeping the times of day of its deadline and planned start; a planned start that would overlap protected time is dropped. Undoing the completion restores the previous task list exactly, which removes the new occurrence.
