/**
 * Plain-language reasons. Every recommendation the UI shows must come with
 * one of these; there is no unexplained suggestion.
 */
import { HOUR, formatDeadline, formatDuration, formatHM, type Instant } from '@parabolic/shared';
import type { CapacityEstimate } from './capacity';
import type { ScoredTask } from './score';

export interface ExplainContext {
  now: Instant;
  timeZone: string;
  windowMin: number;
  windowUntil?: string;
  capacity: CapacityEstimate;
  projectName?: (projectId: string) => string | undefined;
}

export function explain(r: ScoredTask, c: ExplainContext): string {
  const t = r.task;
  const cap = c.capacity.value;
  const until = c.windowUntil ? ` before ${c.windowUntil}` : '';
  const lines: string[] = [];

  lines.push(
    r.fits
      ? `Your calendar has a ${formatDuration(c.windowMin)} opening${until}. This takes about ${formatDuration(t.estimateMin)}.`
      : `It needs about ${formatDuration(t.estimateMin)} and you have ${formatDuration(c.windowMin)}${until}, so a first block fits now.`,
  );

  if (r.restorative) lines.push(`Your capacity estimate is low (${cap}). A short, light block will do more than forcing deep work.`);
  else if (t.demand === 'high' && cap >= 65) lines.push(`It needs deep focus, and your estimated capacity is ${cap}, one of today’s stronger windows.`);
  else if (t.demand === 'high') lines.push(`It is demanding for your current capacity (${cap}); it ranks here on strategic value, not energy fit.`);
  else if (t.demand === 'low' && cap < 50) lines.push(`You’re estimated at ${cap} capacity, so this is a lighter task instead of another deep-work session.`);
  else if (t.demand === 'medium') lines.push(`Moderate effort, a comfortable match for capacity ${cap}.`);
  else lines.push('Low effort and quick to close.');

  const extras: string[] = [];
  if (t.deadline != null) {
    const h = (t.deadline - c.now) / HOUR;
    if (h < 0) extras.push('It is past its deadline.');
    else if (h < 6) extras.push(`Due at ${formatHM(t.deadline, c.timeZone)} today.`);
    else if (h < 80) extras.push(`Due ${formatDeadline(t.deadline, c.now, c.timeZone).replace(/^Today/, 'today')}.`);
  }
  if (t.status === 'in_progress') extras.push(`You’ve already started it${t.remaining ? `; left: ${t.remaining}` : ''}.`);
  if (r.unblocks.length) extras.push(`Finishing it unblocks ${r.unblocks.length === 1 ? `“${r.unblocks[0]!.title}”` : `${r.unblocks.length} tasks`}.`);
  const pname = c.projectName?.(t.projectId);
  if (t.importance >= 80 && pname) extras.push(`High leverage for ${pname}.`);
  if (t.estimateMin !== t.baseEstimateMin) extras.push(`Estimate adjusted to ${formatDuration(t.estimateMin)} from your session feedback.`);

  const out = [...lines, ...extras.slice(0, 2)];
  if (c.capacity.confidence === 'low') {
    out.push(c.capacity.missing.length
      ? `Capacity is a rough estimate today (missing: ${c.capacity.missing.slice(0, 2).join(', ')}).`
      : 'Capacity is a rough estimate today.');
  }
  return out.join(' ');
}
