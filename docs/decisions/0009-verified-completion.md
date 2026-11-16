# 0009: Completion is verified by a criterion or a session, never by a model

- Status: Accepted (decision approved by Daniel on 2026-11-10; this wording still needs his read before merge)
- Date: 2026-11-10

## Context
Finishing a task is one tap with no record of how it was finished. A plan made by an agent needs a stronger answer to "was this done?", and the obvious shortcut, asking a model to judge, would send evidence off the phone and give a model an authority it does not have.

## Decision
1. A task may carry `doneWhen`, something the person can check.
2. Finishing a task that has `doneWhen` asks whether it is true. "Yes" records `verification = { method: 'criterion', at, criterion }`. "Not yet" leaves the task open.
3. Finishing a task through a focus session with outcome `done` records `verification = { method: 'session', at, sessionId }`.
4. A `Milestone` becomes `achieved` only when the person confirms its own `doneWhen`. The app may ask once every task of the milestone is done; it never decides.
5. No model judges completion, and no evidence of completion is sent anywhere.

## Consequences
- Tasks without `doneWhen` complete as they do today, with no `verification`.
- `task.verified` and `milestone.achieved` events record the method, not the content.
