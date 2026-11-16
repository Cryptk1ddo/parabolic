/**
 * Everything Parabolic keeps about the person, as one JSON document they can save or send where they choose.
 * Pure. Calendar events are not included: they belong to the calendar, which is the source of truth.
 */
import { formatHM, toWall, type HealthSample, type Instant } from '@parabolic/shared';
import type { Kept } from './persistence';

export const EXPORT_FORMAT = 'parabolic-export';
// 2: estimateDays (PAR-120). 3: goals, planProposals, agentEvents (PAR-136).
export const EXPORT_VERSION = 3;

export function buildExport(s: Kept & { samples: HealthSample[] }, at: Instant, tz: string) {
  return {
    format: EXPORT_FORMAT,
    version: EXPORT_VERSION,
    exportedAt: new Date(at).toISOString(),
    timeZone: tz,
    settings: s.settings,
    estimateBias: s.bias,
    projects: s.projects,
    tasks: s.tasks,
    focusSessions: s.sessions,
    checkIns: s.reports,
    decisions: s.recommendations,
    estimateDays: s.estimateDays,
    goals: s.milestones,
    planProposals: s.planProposals,
    agentEvents: s.agentEvents,
    timeBlocks: s.events.filter(e => e.source === 'parabolic'),
    calendarIds: s.calendarIds,
    healthSamples: s.samples,
  };
}

/** `parabolic-export-2026-11-02-0930.json`, in the person's zone. */
export function exportFileName(at: Instant, tz: string): string {
  const w = toWall(at, tz);
  const p = (n: number) => String(n).padStart(2, '0');
  return `parabolic-export-${w.year}-${p(w.month)}-${p(w.day)}-${formatHM(at, tz).replace(':', '')}.json`;
}

/** What the person types to confirm deleting everything. */
export const DELETE_WORD = 'delete';
export const deleteConfirmed = (typed: string) => typed.trim().toLowerCase() === DELETE_WORD;
