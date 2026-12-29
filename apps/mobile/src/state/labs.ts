/**
 * Unfinished surfaces and demo data (PAR-167): Holding co., Delegate, the demo world, the demo clock and the benchmark.
 * A build without `EXPO_PUBLIC_PARABOLIC_LABS=1` shows none of them.
 *
 * Read `LABS` to decide what to show. To keep a module out of the bundle, write the condition out where the `require`
 * is: Metro drops it only when it can see the literal.
 */
export const LABS = process.env.EXPO_PUBLIC_PARABOLIC_LABS === '1';

/** True for a link to a screen this build hides. Such a link opens Home. */
export function hiddenRoute(path: string): boolean {
  if (LABS) return false;
  const route = path.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '').replace(/^\/+/, '');
  return /^(holding|delegate|delegate-brief)([/?#]|$)/.test(route);
}
