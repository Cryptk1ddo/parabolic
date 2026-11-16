/**
 * Runs before every render-count test: installs the commit listener React DevTools would use. It must exist
 * before React's renderer loads. The native modules are swapped for stand-ins at the top of the test file.
 */
import { onCommit } from './counter';

(globalThis as Record<string, unknown>).__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
  isDisabled: false, supportsFiber: true, renderers: new Map(), inject: () => 1, checkDCE() {},
  onCommitFiberRoot: (_id: number, root: { current: unknown }) => onCommit(root),
  onCommitFiberUnmount() {}, onPostCommitFiberRoot() {},
};
(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
(globalThis as Record<string, unknown>).__DEV__ = false;
// Nothing here may reach a network: the weather refresh asks and is told it is offline.
globalThis.fetch = () => Promise.reject(new Error('offline: render harness'));
// Frames do not exist here. A frame callback runs on the next timer tick.
globalThis.requestAnimationFrame = (f: (t: number) => void) => setTimeout(() => f(performance.now()), 0) as unknown as number;
globalThis.cancelAnimationFrame = (id?: number | null) => { if (id != null) clearTimeout(id); };
