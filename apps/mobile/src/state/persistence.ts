/**
 * Keeps the store and the encrypted database in step (PAR-009). Store actions stay synchronous; every change to
 * what is kept is written in one transaction, in order. If a write fails, the store is reloaded from the database,
 * which holds exactly what was saved, and a toast says the change was undone.
 *
 * Kept: tasks, sessions, check-ins, decisions, estimate days, goals, plan proposals, the agent log, projects, the person's own time blocks and their settings.
 * Not kept: calendar events and health readings, which come from their providers on every launch, and anything
 * done in demo mode. Turning demo mode off reloads the person's own data.
 */
import type { StoreApi } from 'zustand';
import { applyChanges, clearAll, createRepositories, diffById, isEmpty, migrate, type Changes, type SqlDriver } from '@parabolic/database';
import type { FixedEvent } from '@parabolic/shared';
import { readActiveFocus } from './active-focus';
import type { AppStore } from './store';

/** Settings-like values saved under their own key, compared by identity. */
export const META_KEYS = ['settings', 'bias', 'lastProjectId', 'onboarded', 'calendarIds', 'healthConsent', 'assistantConsent', 'assistantMonthlyLimitUsd', 'lateAccepted', 'name', 'timelineView', 'showEnergy', 'chartHoldSeen', 'recentSearches', 'activeFocus'] as const;
type MetaKey = (typeof META_KEYS)[number];
export type Kept = Pick<AppStore, 'tasks' | 'sessions' | 'reports' | 'recommendations' | 'projects' | 'events' | 'estimateDays' | 'milestones' | 'planProposals' | 'agentEvents' | MetaKey>;

const own = (events: FixedEvent[]) => events.filter(e => e.source === 'parabolic');

/** The writes that take the database from `prev` to `next`. Pure. */
export function changesBetween(prev: Kept, next: Kept): Changes {
  const meta: Record<string, unknown> = {};
  for (const k of META_KEYS) if (prev[k] !== next[k]) meta[k] = next[k] ?? null;
  return {
    docs: {
      tasks: diffById(prev.tasks, next.tasks),
      sessions: diffById(prev.sessions, next.sessions),
      reports: diffById(prev.reports, next.reports),
      recommendations: diffById(prev.recommendations, next.recommendations),
      projects: diffById(prev.projects, next.projects),
      events: prev.events === next.events ? { upserts: [], removes: [] } : diffById(own(prev.events), own(next.events)),
      estimate_days: diffById(prev.estimateDays, next.estimateDays),
      milestones: diffById(prev.milestones, next.milestones),
      plan_proposals: diffById(prev.planProposals, next.planProposals),
      agent_events: diffById(prev.agentEvents, next.agentEvents),
    },
    meta,
  };
}

/** Everything kept, as writes onto an empty database. */
export function everything(s: Kept): Changes {
  const empty = { ...s, tasks: [], sessions: [], reports: [], recommendations: [], projects: [], events: [], estimateDays: [], milestones: [], planProposals: [], agentEvents: [] } as Kept;
  const c = changesBetween(empty, s);
  for (const k of META_KEYS) c.meta[k] = s[k] ?? null;
  return c;
}

/** Reads what was saved, or null for a database that has never been written. */
export async function load(db: SqlDriver): Promise<Partial<Kept> | null> {
  const repos = createRepositories(db);
  // The open session is only working state: text that is not even JSON is dropped rather than failing the load.
  // Read first, so an ordinary load writes nothing: it also runs to recover from a failed write.
  const broken = await db.all("SELECT key FROM meta WHERE key = 'activeFocus' AND NOT json_valid(value)");
  if (broken.length) await db.run("DELETE FROM meta WHERE key = 'activeFocus'");
  const meta = await repos.meta.all();
  if (!('settings' in meta)) return null;
  const [tasks, sessions, reports, recommendations, projects, events, estimateDays, milestones, planProposals, agentEvents] = await Promise.all([
    repos.tasks.list(), repos.sessions.list(), repos.reports.list(), repos.recommendations.list(), repos.projects.list(), repos.events.list(), repos.estimateDays.list(),
    repos.milestones.list(), repos.planProposals.list(), repos.agentEvents.list(),
  ]);
  const out: Partial<Kept> = { tasks, sessions, reports, recommendations, projects, events, estimateDays, milestones, planProposals, agentEvents };
  // An empty value (saved as null) is left out so the store keeps its own default, except a valid saved spend limit (null or > 0).
  for (const k of META_KEYS) {
    if (k === 'assistantMonthlyLimitUsd') {
      const v = meta[k];
      if (v === null || (typeof v === 'number' && Number.isFinite(v) && v > 0)) {
        out.assistantMonthlyLimitUsd = v;
      }
      continue;
    }
    // Null is set too, so reloading after a failed write does not keep a session that was never saved.
    if (k === 'activeFocus') {
      out.activeFocus = readActiveFocus(meta[k]);
      continue;
    }
    if (meta[k] != null) (out as Record<string, unknown>)[k] = meta[k];
  }
  return out;
}

export interface Persistence {
  /** Resolves when every write so far has finished (or failed and been rolled back). */
  flush(): Promise<void>;
  /** Empties the database and the store, after any pending writes, then saves the fresh first-launch state. */
  wipe(): Promise<void>;
  stop(): void;
}

/**
 * Migrates, then either loads the saved state into the store or saves the current (first-launch) state,
 * and from then on writes every change.
 */
export async function attachPersistence(store: StoreApi<AppStore>, db: SqlDriver): Promise<Persistence> {
  await migrate(db);
  let quiet = false; // true while the store is being filled from the database
  const fill = async () => {
    const saved = await load(db);
    quiet = true;
    try {
      if (saved) store.getState().hydrate(saved);
      store.getState().setDataLoaded(true);
    } finally { quiet = false; }
    return saved;
  };
  if (!(await fill())) await applyChanges(db, everything(store.getState()));

  let queue: Promise<void> = Promise.resolve();
  let failed = false;
  const unsubscribe = store.subscribe((next, prev) => {
    if (quiet || next.demo) return;
    if (prev.demo) { queue = queue.then(fill).then(() => undefined); return; }
    const c = changesBetween(prev, next);
    if (isEmpty(c)) return;
    queue = queue.then(() => applyChanges(db, c)).catch(() => {
      if (failed) return;
      failed = true;
      // Later writes may still land; reload once they have, so the store matches what was saved.
      queueMicrotask(() => {
        queue = queue.then(fill).then(
          () => { failed = false; store.getState().showToast('Couldn’t save that change, so it was undone.'); },
          () => { failed = false; },
        );
      });
    });
  });
  return {
    async flush() { for (let last; last !== queue;) { last = queue; await queue; } },
    wipe() {
      const done = queue.then(async () => {
        await clearAll(db);
        quiet = true;
        try { store.getState().wipe(); store.getState().setDataLoaded(true); } finally { quiet = false; }
        // Saved like a first launch, so what the person sets up next is loaded on the next launch.
        await applyChanges(db, everything(store.getState()));
      });
      queue = done.catch(() => undefined);
      return done;
    },
    stop: unsubscribe,
  };
}
