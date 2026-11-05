/**
 * Labelled scenarios: what "right" means for readiness and ranking, written as partial expectations
 * (directions, orders, bands), never exact numbers, so tuning cannot game them.
 * `todo` names the spec work item that will make a scenario pass; the runner shows it as a todo until then.
 */
import type { Confidence } from '@parabolic/shared';
import type { WorldSpec } from './world';

export type ReadinessExpect =
  | { kind: 'lower_than' | 'not_lower_than' | 'equal_to' | 'less_confident_than'; other: WorldSpec }
  | { kind: 'readiness_is'; value: number }
  | { kind: 'strain'; value: boolean }
  | { kind: 'peak_later_than'; other: WorldSpec; byAtLeastMin: number };

export interface ReadinessScenario { name: string; world: WorldSpec; expect: ReadinessExpect; todo?: string }

export interface RankingExpect {
  first?: string; before?: [string, string][]; notRanked?: string[]; blocked?: string[]; deferred?: string[];
  reasonIncludes?: { task: string; text: string }[]; capacityConfidence?: Confidence;
  plannedToday?: string[]; notPlannedToday?: string[];
  /** The task's block in today's plan starts at this time ('HH:MM' on the scenario date). */
  plannedAt?: { task: string; at: string }[];
}

export interface RankingScenario { name: string; world: WorldSpec; expect: RankingExpect; todo?: string }
