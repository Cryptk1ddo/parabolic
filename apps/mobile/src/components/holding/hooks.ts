import { useEffect } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { shipped, type Mission, type Org } from '@/state/holding';
import { useHolding } from '@/state/holding-store';
import { useStore } from '@/state/store';
import { haptic } from '@/design/motion';

/**
 * Approve or decline a decision, from the card on Holding co. or the decision sheet. Both say the same thing:
 * approving queues the mission (the agent picks it up on its next report; nothing pretends it already ran),
 * declining cancels it. Each toast undoes exactly.
 */
export function useDecide() {
  return (id: string, verdict: 'approved' | 'declined'): boolean => {
    const { org, decide, restore } = useHolding.getState();
    const { now, showToast } = useStore.getState();
    const d = org?.decisions.find(x => x.id === id);
    const agent = org?.agents.find(a => a.id === org.missions.find(m => m.id === d?.missionId)?.agentId);
    const r = decide(id, verdict, now);
    if (!r) return false;
    haptic.tick();
    const who = agent?.name ?? 'The agent';
    showToast(verdict === 'approved' ? `Approved · ${who} picks it up on its next report` : `Declined · ${r.decision.title} is cancelled`, () => restore(r.undo));
    return true;
  };
}

/** The org, loaded on first use, so a screen opened directly (after a restart, from search) still has it. */
export function useOrg(): Org | null {
  const org = useHolding(s => s.org);
  const load = useHolding(s => s.load);
  useEffect(() => { if (!org) load(useStore.getState().now); }, [org, load]);
  return org;
}

const WEEK = 7 * 24 * 3_600_000;

export function useShippedThisWeek(org: Org): Mission[] {
  return useStore(useShallow(s => shipped(org, s.now - WEEK)));
}
