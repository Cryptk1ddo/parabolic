import { create } from 'zustand';
import { decide, demoSource, renameAgent, setPermission, type Decision, type HoldingSource, type Level, type Org } from './holding';

/**
 * The holding company on the phone (PAR-104). In memory, from demo data, until a real `HoldingSource` exists.
 * Every change goes through `decide`, `rename` or `setPermission` in `holding.ts`; `restore` is their undo.
 */
interface HoldingStore {
  org: Org | null;
  source: HoldingSource;
  load(now: number): void;
  decide(id: string, verdict: 'approved' | 'declined', now: number): { decision: Decision; undo: Org } | null;
  rename(agentId: string, name: string): void;
  setPermission(agentId: string, permissionId: string, level: Level): void;
  setSpendLimit(agentId: string, limit: number): void;
  restore(org: Org): void;
}

export const useHolding = create<HoldingStore>((set, get) => ({
  org: null,
  source: demoSource,
  load: now => { if (!get().org) set({ org: get().source.load(now) }); },
  decide: (id, verdict, now) => {
    const org = get().org;
    const r = org && decide(org, id, verdict, now);
    if (!r) return null;
    set({ org: r.org });
    return { decision: r.decision, undo: r.undo };
  },
  rename: (agentId, name) => set(s => (s.org ? { org: renameAgent(s.org, agentId, name) } : s)),
  setPermission: (agentId, permissionId, level) => set(s => (s.org ? { org: setPermission(s.org, agentId, permissionId, level) } : s)),
  setSpendLimit: (agentId, limit) => set(s => (s.org ? { org: { ...s.org, agents: s.org.agents.map(a => (a.id === agentId ? { ...a, spendLimit: limit } : a)) } } : s)),
  restore: org => set({ org }),
}));
