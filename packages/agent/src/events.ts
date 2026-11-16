/** The audit log's run state machine. Pure: the caller passes the events of one run and the time. */
import type { AgentEvent } from '@parabolic/shared';

export type { AgentEvent };
export type RunState = 'drafting' | 'repairing' | 'proposed' | 'failed' | 'interrupted';

export function reduceRun(events: AgentEvent[], now: number, timeoutMs: number): RunState {
  if (events.some(e => e.type === 'plan.proposed')) return 'proposed';
  if (events.some(e => e.type === 'run.failed')) return 'failed';
  const last = events.reduce((m, e) => Math.max(m, e.at), -Infinity);
  if (events.length === 0 || now - last > timeoutMs) return 'interrupted';
  if (events.some(e => e.type === 'run.reply' && !e.valid)) return 'repairing';
  return 'drafting';
}
