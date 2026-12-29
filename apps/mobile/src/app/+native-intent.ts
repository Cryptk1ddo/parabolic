import { hiddenRoute } from '../state/labs';

/** Where a link from outside goes. One to a hidden screen opens Home instead: a production build does not have its route. */
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  return hiddenRoute(path) ? '/' : path;
}
