/**
 * Where demo data comes from (PAR-167). The app installs `demo-world.ts` only in a labs build, so no other build
 * carries the fixtures; without a source the store has no demo mode.
 */
import type { NightDetail, TimeRange } from '@parabolic/shared';
import type { Scenario } from '@parabolic/fixtures';
import type { ClockMode, Data } from './store';

export interface DemoSource {
  world(scenario: Scenario, adaptToHealth: boolean | undefined, clockMode: ClockMode): Data;
  night(night: TimeRange, staged: boolean): NightDetail;
}

let source: DemoSource | null = null;

export function installDemo(s: DemoSource): void {
  source = s;
}

export function demoSource(): DemoSource | null {
  return source;
}
