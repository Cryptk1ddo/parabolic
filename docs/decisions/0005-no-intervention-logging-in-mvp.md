# 0005: No intervention, compound or dose logging in the MVP

- Status: Accepted
- Date: 2026-10-20

## Decision
The MVP does not log medications, supplements, nootropics or peptides, and does not show safety information about them. A free-text `notes` field on the daily check-in is the only place a user can mention them.

## Why
None of the MVP success metrics (activation, week-one retention, suggestion usefulness, focus adoption) needs this data. It concentrates GDPR special-category, store-review and medical-device classification risk in a feature that cannot be validated with 15–30 pilot users.

## Revisit
Stage B, after: a privacy/regulatory review of intended purpose, a DPIA, and evidence that the core loop retains users.
