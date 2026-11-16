/** What the agent layer may do. The locked entries have no setting: nothing overrides them. */
export type Action = 'model.send_brief' | 'plan.propose' | 'plan.apply' | 'milestone.achieve'
  | 'health.read' | 'calendar.read' | 'calendar.write' | 'external.send';
export type Verdict = 'allow' | 'ask' | 'deny';

export const LOCKED: Partial<Record<Action, Verdict>> = {
  'plan.apply': 'ask',
  'milestone.achieve': 'ask',
  'health.read': 'deny',
  'calendar.read': 'deny',
  'calendar.write': 'deny',
  'external.send': 'deny',
};

/** `consented`: the person has recorded consent for the provider that would receive the brief. */
export function authorize(action: Action, consented: boolean): Verdict {
  const locked = LOCKED[action];
  if (locked !== undefined) return locked;
  if (action === 'model.send_brief') return consented ? 'allow' : 'ask';
  if (action === 'plan.propose') return 'allow';
  return 'deny';
}
