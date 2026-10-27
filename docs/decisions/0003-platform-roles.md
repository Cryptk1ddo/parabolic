# 0003: Roles of the mobile app and the macOS menu-bar app

- Status: **Open, decision needed from Daniel**
- Date: 2026-10-20

## Context
A Tauri 2 menu-bar app already exists with the Capacity Engine, Oura and Google Calendar OAuth, a daily execution loop and an online learning loop. The roadmap starts a mobile app from zero and does not mention it.

## Options
| | A. Mobile replaces Tauri | B. Both, shared engine (recommended) | C. Mobile first, Tauri frozen |
| --- | --- | --- | --- |
| Engine | Port Capacity Engine to TS | One reference implementation, used by both | TS engine only |
| Sync in MVP | No | Yes (+60–90h) | No |
| Where deep work happens | Phone | Mac (focus), phone (capture, feed, health ingest) | Phone |
| Risk | Loses working tuning | Scope | Tauri drifts |

## Recommendation
B. Deep-work sessions happen at the desk; the phone is where capture, triage and health data live. Requires ADR 0002.

## What unblocks this
Access to the Tauri repository (to compare the Capacity Engine with `packages/scheduler/src/capacity.ts`) and a yes/no on sync in the MVP.
