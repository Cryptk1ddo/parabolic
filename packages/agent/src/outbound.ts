/**
 * The only code that builds what leaves the phone. It takes planning types and nothing else:
 * no health sample, check-in, capacity value, calendar event or estimate record can reach it.
 */
import { dateKey, type Instant, type Milestone, type Project } from '@parabolic/shared';
import { mayReceiveDerived, type DerivedGate } from './policy';

/**
 * The only engine results a brief can carry: two numbers worked out on the phone, partly from health. Never a
 * reading, a check-in, an event or the placed schedule. Sent only where `mayReceiveDerived` allows (ADR 0011).
 */
export interface EngineSummary {
  /** Today's readiness, 0 to 100. */
  readiness: number;
  /** Minutes of focused work the planner would place today. */
  focusMinutesToday: number;
}

export interface GoalBrief {
  goal: string;
  doneWhen?: string;
  /** Local dates, 'YYYY-MM-DD'. No instant, no time zone. */
  today: string;
  deadline?: string;
  /** Only if ticked. */
  projectName?: string;
  /** Only if ticked. */
  notes?: string;
  /** Only for a server the person owns and has approved for it. Absent for every other provider. */
  engine?: EngineSummary;
}

export interface OutboundArgs {
  milestone: Milestone;
  project?: Project;
  now: Instant;
  timeZone: string;
  shares: { projectName: boolean; notes: boolean };
  notesText?: string;
  /** Engine results the caller would like to include, with what decides whether they may leave. Left out: nothing is sent. */
  derived?: { summary: EngineSummary; gate: DerivedGate };
}

const present = (s: string | undefined): s is string => s !== undefined && s.trim().length > 0;

export function outbound(a: OutboundArgs): GoalBrief {
  const { milestone: m } = a;
  // Built in a fixed order so the field names reported in the audit log are stable.
  const out: Partial<GoalBrief> = { goal: m.title };
  if (present(m.doneWhen)) out.doneWhen = m.doneWhen;
  out.today = dateKey(a.now, a.timeZone);
  if (m.deadline !== undefined) out.deadline = dateKey(m.deadline, a.timeZone);
  if (a.shares.projectName && present(a.project?.name)) out.projectName = a.project.name;
  if (a.shares.notes && present(a.notesText)) out.notes = a.notesText;
  // The gate sits here, in the one place a request is built, so no caller can send these by passing them in.
  if (a.derived && mayReceiveDerived(a.derived.gate)) {
    const { readiness, focusMinutesToday } = a.derived.summary;
    if (Number.isFinite(readiness) && Number.isFinite(focusMinutesToday)) out.engine = { readiness: Math.round(readiness), focusMinutesToday: Math.round(focusMinutesToday) };
  }
  return out as GoalBrief;
}
