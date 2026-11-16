/**
 * The only code that builds what leaves the phone. It takes planning types and nothing else:
 * no health sample, check-in, capacity value, calendar event or estimate record can reach it.
 */
import { dateKey, type Instant, type Milestone, type Project } from '@parabolic/shared';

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
}

export interface OutboundArgs {
  milestone: Milestone;
  project?: Project;
  now: Instant;
  timeZone: string;
  shares: { projectName: boolean; notes: boolean };
  notesText?: string;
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
  return out as GoalBrief;
}
