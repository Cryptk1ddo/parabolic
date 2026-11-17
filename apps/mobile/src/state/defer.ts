/**
 * Runs `work` once the screen that is being drawn now has reached the display: two frames on. Used for work the
 * first frame does not need (the off-screen pages, the first calendar and health reads), so start-up draws Home
 * first. Returns a function that cancels it.
 */
export function afterFirstFrame(work: () => void): () => void {
  let second = 0;
  const first = requestAnimationFrame(() => { second = requestAnimationFrame(work); });
  return () => { cancelAnimationFrame(first); cancelAnimationFrame(second); };
}
