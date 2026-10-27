# 0001: Scheduler and capacity model are pure TypeScript packages

- Status: Accepted
- Date: 2026-10-20

## Context
Recommendations must be testable without a device, reproducible for any bug report, and reusable by more than one client (mobile now, possibly the macOS menu-bar app).

## Decision
`packages/scheduler` and `packages/shared` contain no UI, platform, storage, network or clock access. Callers pass `now`, settings (with an IANA time zone), tasks, events and a `CapacityModel`.

`CapacityModel` is an interface (`at(t) → CapacityEstimate`). The default implementation is `createCapacityModel`. Any other engine, including the existing Capacity Engine, can be plugged in by implementing that interface.

## Consequences
- Deterministic tests: 40 tests at Sprint 0, including 300 generated days across four zones and both 2026 DST transitions.
- The app's job is to gather inputs and render outputs; it never ranks or schedules on its own.
- If the Capacity Engine stays in Rust (Tauri), we either call it over FFI or keep one implementation as the reference and port. See ADR 0003.
