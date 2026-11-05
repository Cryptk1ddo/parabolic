import type { GestureResponderEvent } from 'react-native';
import { router } from 'expo-router';

/** A point on screen, in window coordinates. */
export interface Point { x: number; y: number }

/** Where a press landed, for `openFocus`. */
export const tapPoint = (e: GestureResponderEvent): Point => ({ x: e.nativeEvent.pageX, y: e.nativeEvent.pageY });

/**
 * Opens Focus for a task. With `from`, the dial rises from that point, the control that started it (PAR-072);
 * without it, from the bottom centre. `replace` swaps the current screen, as "Save and start next" does.
 */
export function openFocus(id: string, from?: Point, replace = false) {
  const params = from ? { id, ox: String(Math.round(from.x)), oy: String(Math.round(from.y)) } : { id };
  const href = { pathname: '/focus/[id]' as const, params };
  if (replace) router.replace(href);
  else router.push(href);
}
