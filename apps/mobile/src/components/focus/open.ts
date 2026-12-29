import type { GestureResponderEvent } from 'react-native';
import { router } from 'expo-router';
import { focusTarget } from '@/state/active-focus';
import { useStore } from '@/state/store';

/** A point on screen, in window coordinates. */
export interface Point { x: number; y: number }

/** Where a press landed, for `openFocus`. */
export const tapPoint = (e: GestureResponderEvent): Point => ({ x: e.nativeEvent.pageX, y: e.nativeEvent.pageY });

/**
 * Opens Focus for a task. With `from`, the dial rises from that point, the control that started it (PAR-072);
 * without it, from the bottom centre. `replace` swaps the current screen, as "Save and start next" does.
 * While another task's session is open, that one is opened instead (PAR-164).
 */
export function openFocus(id: string, from?: Point, replace = false) {
  const s = useStore.getState();
  const target = focusTarget(s.activeFocus, s.tasks, id);
  if (target.blocked) s.showToast('Finish or discard this session first.');
  const params = from ? { id: target.id, ox: String(Math.round(from.x)), oy: String(Math.round(from.y)) } : { id: target.id };
  const href = { pathname: '/focus/[id]' as const, params };
  if (replace) router.replace(href);
  else router.push(href);
}
