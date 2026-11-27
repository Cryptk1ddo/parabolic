/** What the Next actions screen says about a ranked task. Pure: every line comes from the engine's own factors and nothing else. */
import { formatDeadline, formatDuration, formatHM, HOUR, type Instant, type Task } from '@parabolic/shared';
import { type CapacityEstimate, type FactorKey, type RankedTask, type Window } from '@parabolic/scheduler';
import type { TaskRecommendation } from './recommendations';

/** `points` is how much the factor added to the score, for the bars under "Why first". */
export interface WhyLine { key: FactorKey; title: string; detail: string; points: number }

export interface WhyContext {
  now: Instant;
  tz: string;
  window: Window | null;
  capacity: CapacityEstimate;
  projectName?: (id: string) => string | undefined;
}

/** Shown before the list is cut: the hero plus this many. The five-card checkpoint of the old feed stays (AGENTS.md rule 9). */
export const VISIBLE_AFTER = 4;

/**
 * Up to four reasons this task is first, strongest first, in plain words. A factor that does not help the task is not
 * dressed up as a reason; the one exception is energy, where a poor match is said out loud.
 */
export function whyLines(item: RankedTask, c: WhyContext): WhyLine[] {
  const t = item.task;
  const cap = c.capacity.value;
  const winMin = c.window?.minutes ?? 0;
  const until = c.window?.until ? ` before ${c.window.until}` : '';
  const f = (k: FactorKey) => item.factors.find(x => x.key === k);
  const out: WhyLine[] = [];
  const add = (k: FactorKey, title: string, detail: string) => out.push({ key: k, title, detail, points: f(k)?.points ?? 0 });

  const energy = f('energy_match');
  if (energy) {
    const rough = c.capacity.confidence === 'low' ? ', a rough estimate' : '';
    if (item.restorative) add('energy_match', 'Fits your energy', `Capacity is ${cap}${rough}. A short, light block helps more than forcing deep work.`);
    else if (energy.value >= 0.6) add('energy_match', 'Fits your energy', `Estimated capacity is ${cap}${rough}. ${t.demand === 'high' ? 'It needs deep focus.' : t.demand === 'medium' ? 'Moderate effort.' : 'Low effort.'}`);
    else add('energy_match', 'Demanding for your energy', `It needs more than your estimated capacity of ${cap}${rough}. It ranks here on other things.`);
  }
  if (c.window) {
    add('time_fit', item.fits ? 'Fits the time you have' : 'A first block fits now',
      item.fits ? `${formatDuration(t.estimateMin)} inside the ${formatDuration(winMin)} open${until}.` : `It needs ${formatDuration(t.estimateMin)}; ${formatDuration(winMin)} is open${until}.`);
  }
  const urgency = f('urgency');
  if (urgency && urgency.value >= 0.5) {
    if (t.deadline != null) {
      const soon = (t.deadline - c.now) / HOUR < 6 && t.deadline >= c.now;
      add('urgency', t.deadline < c.now ? 'It is past due' : 'It is due soon', soon ? `Due at ${formatHM(t.deadline, c.tz)} today.` : `Due ${formatDeadline(t.deadline, c.now, c.tz).replace(/^Today/, 'today')}.`);
    } else add('urgency', 'It is time-sensitive', 'You marked it as urgent.');
  }
  const strategic = f('strategic');
  if (strategic && strategic.value >= 0.7) {
    const p = c.projectName?.(t.projectId);
    add('strategic', 'It matters', p ? `High leverage for ${p}.` : 'You rated it as important.');
  }
  if (item.unblocks.length) add('unblocks', 'Unblocks other work', item.unblocks.length === 1 ? `Finishing it unblocks “${item.unblocks[0]!.title}”.` : `Finishing it unblocks ${item.unblocks.length} tasks.`);
  if (t.status === 'in_progress') add('completion', 'You already started it', t.remaining ? `Left to do: ${t.remaining}.` : 'Finishing is cheaper than starting something new.');
  const sw = f('switching');
  if (sw && sw.value === 1) add('switching', 'Same project as your last task', 'Less switching between kinds of work.');

  return out.sort((a, b) => b.points - a.points).slice(0, 4);
}

/** What a task's row says when nothing stronger applies. */
export const NEXT_IN_QUEUE = 'Next in your queue';

/** The short line under a task in the list: what is due soon, or the strongest reason. */
export function rowNote(item: RankedTask, c: WhyContext): string {
  const d = item.task.deadline;
  if (d != null && d >= c.now && (d - c.now) / HOUR < 72) return `Due ${formatDeadline(d, c.now, c.tz).replace(/^Today/, 'today')}`;
  const first = whyLines(item, c)[0];
  return first && first.title !== 'Demanding for your energy' ? first.title : NEXT_IN_QUEUE;
}

/** The title of an approval waiting for the person: "Move Gym to tomorrow 19:00". */
export function pendingTitle(rec: TaskRecommendation, tasks: Task[], now: Instant, tz: string): string {
  const name = tasks.find(t => t.id === rec.taskId)?.title ?? 'A task';
  if (rec.proposedStart == null) return `Move ${name}`;
  const tomorrow = rec.kind === 'defer_to_tomorrow';
  return `Move ${name} to ${tomorrow ? 'tomorrow ' : ''}${formatHM(rec.proposedStart, tz)}`;
}

