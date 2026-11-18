import { useState } from 'react';

/**
 * Keeps the same object while its content does not change. A value worked out again on every clock tick is a new
 * object each time even when nothing in it moved, and a new object makes every memoised child render again.
 * Written with state and not a ref, so it stays legal for the React Compiler.
 */
export function useStable<T>(value: T, same: (a: T, b: T) => boolean): T {
  const [kept, setKept] = useState(value);
  if (kept === value || same(kept, value)) return kept;
  setKept(value);
  return value;
}

/** Equal when they print the same: for small lists of plain values, such as the rows of Home's activity stack. */
export const sameJson = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

export function sameMap<K, V>(a: Map<K, V>, b: Map<K, V>): boolean {
  if (a.size !== b.size) return false;
  for (const [k, v] of a) if (!b.has(k) || b.get(k) !== v) return false;
  return true;
}
