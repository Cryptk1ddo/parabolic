# 0004: Read health data from the platform health store

- Status: Accepted
- Date: 2026-10-20

## Decision
Read sleep, HRV, resting heart rate and steps from **Health Connect** (Android) and **HealthKit** (iOS) through the `HealthProvider` contract. Do not build per-vendor OAuth integrations in the MVP.

## Why
Oura already writes these metrics to both stores; Whoop and Garmin write to Apple Health. One integration per platform replaces three or more vendor integrations. Vendor coverage of Health Connect is patchier than HealthKit, so verify each vendor before promising it.

## Rules
- Read-only. Missing permission returns an empty result, never an error.
- Every sample keeps `source` and `unit`; duplicates from multiple sources on the same day are resolved by quality, never summed (tested in `capacity.test.ts`).
- Health Connect normally exposes 30 days before first authorization; baselines need 5+ days and report how many days they used.
