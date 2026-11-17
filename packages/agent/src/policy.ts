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

/**
 * Where a provider runs, as the person declared it when they connected it. Anything not declared is `remote`.
 * `user_owned` is a machine the person owns or runs themselves: a computer at home, their own server.
 */
export type ServerOwnership = 'remote' | 'user_owned';

/** What decides whether numbers worked out from health may leave the phone (decision D2, ADR 0011). */
export interface DerivedGate {
  ownership?: ServerOwnership;
  /** Consent to send the goal brief to this provider. */
  consented: boolean;
  /** A second, separate consent, for this provider, to receive numbers worked out from health. */
  derivedConsented: boolean;
}

/**
 * Engine results and anything worked out from health stay on the phone. The one exception: a server the person
 * owns, that they connected themselves, and for which they gave this consent on top of the consent to send a brief.
 * Every condition must hold; a missing answer is a no.
 */
export function mayReceiveDerived(g: DerivedGate | undefined): boolean {
  return g !== undefined && g.ownership === 'user_owned' && g.consented === true && g.derivedConsented === true;
}

/** `consented`: the person has recorded consent for the provider that would receive the brief. */
export function authorize(action: Action, consented: boolean): Verdict {
  const locked = LOCKED[action];
  if (locked !== undefined) return locked;
  if (action === 'model.send_brief') return consented ? 'allow' : 'ask';
  if (action === 'plan.propose') return 'allow';
  return 'deny';
}
