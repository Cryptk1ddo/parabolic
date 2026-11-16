/**
 * Counts which components rendered in each React commit, the way React DevTools' profiler does: it walks the
 * committed tree, skips every subtree React left untouched, and counts a component when it was mounted or when
 * React ran it again. Nothing in the app is wrapped or changed.
 */
interface Fiber {
  tag: number; flags: number; alternate: Fiber | null; child: Fiber | null; sibling: Fiber | null;
  type: unknown; elementType: unknown;
}

const FUNCTION = 0, FORWARD_REF = 11, MEMO = 14, SIMPLE_MEMO = 15;
const PERFORMED_WORK = 1;

function nameOf(f: Fiber): string | null {
  const t = f.type as { name?: string; displayName?: string; render?: { name?: string; displayName?: string }; type?: { name?: string; displayName?: string } } | null;
  if (!t) return null;
  if (f.tag === FUNCTION || f.tag === SIMPLE_MEMO) return t.displayName ?? t.name ?? 'Anonymous';
  if (f.tag === FORWARD_REF) return t.displayName ?? t.render?.displayName ?? t.render?.name ?? 'ForwardRef';
  if (f.tag === MEMO) return t.displayName ?? t.type?.displayName ?? t.type?.name ?? 'Memo';
  return null;
}

export interface Tally { commits: number; renders: Map<string, number>; mounts: Map<string, number> }
let tally: Tally = { commits: 0, renders: new Map(), mounts: new Map() };
const bump = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) ?? 0) + 1);

function walk(first: Fiber | null): void {
  for (let f = first; f; f = f.sibling) {
    const prev = f.alternate;
    const name = nameOf(f);
    // Native stand-ins are named Host(...); they are not the app's components.
    const counted = name != null && !name.startsWith('Host(');
    if (prev === null) {
      if (counted) bump(tally.mounts, name);
      walk(f.child);
    } else {
      if (counted && (f.flags & PERFORMED_WORK) !== 0) bump(tally.renders, name);
      // Same child as before the commit: React did not touch anything below.
      if (f.child !== prev.child) walk(f.child);
    }
  }
}

export function onCommit(root: { current: unknown }): void {
  tally.commits++;
  walk((root.current as Fiber).child);
}

/** Starts a fresh count and returns the one that was running. */
export function take(): Tally {
  const t = tally;
  tally = { commits: 0, renders: new Map(), mounts: new Map() };
  return t;
}

export const total = (m: Map<string, number>) => [...m.values()].reduce((a, b) => a + b, 0);
export const top = (m: Map<string, number>, n = 8) => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => `${k}×${v}`).join(', ');
