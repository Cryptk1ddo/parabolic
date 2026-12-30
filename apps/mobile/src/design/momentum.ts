/**
 * A spring that keeps its velocity when it turns around. Reanimated's `withSpring` zeroes a velocity that points
 * away from the new target, so a release just after the commit would stop the shell dead.
 */
import { defineAnimation, type AnimationObject } from 'react-native-reanimated';
import { stepSpring } from '../state/spring-step';

interface Momentum extends AnimationObject {
  current: number;
  velocity: number;
  lastTimestamp: number;
  startTime: number;
  /** False while `delayMs` runs. */
  moving: boolean;
  /** The size of this move, which says how small is negligible. */
  scale: number;
  previous: AnimationObject | null;
}

/** Negligible, as a share of the move; never smaller than rounding noise. */
const REST = 5e-4;
const FLOOR = 1e-6;

/**
 * Starts at the current value with the running animation's velocity, in either direction, plus `velocity`. During
 * `delayMs` the running animation carries on, so do not wrap this in `withDelay`, which hides that velocity.
 * Reduced motion lands at once.
 */
export function withMomentum(
  to: number,
  s: { stiffness: number; damping: number },
  o?: { velocity?: number; delayMs?: number; done?(finished?: boolean): void },
): number {
  'worklet';
  const delayMs = o?.delayMs ?? 0;
  return defineAnimation<AnimationObject>(to, () => {
    'worklet';
    const begin = (a: Momentum) => {
      'worklet';
      a.moving = true;
      a.previous = null;
      a.velocity += o?.velocity ?? 0;
      a.scale = Math.max(Math.abs(to - a.current), Math.abs(a.velocity) / Math.sqrt(s.stiffness));
    };

    const onStart = (a: Momentum, value: number, now: number, previous: AnimationObject | null) => {
      'worklet';
      // A finished animation stays on the shared value; its velocity is history.
      const running = previous && !previous.finished ? previous : null;
      a.current = a.reduceMotion ? to : value;
      a.velocity = running?.velocity ?? 0;
      a.lastTimestamp = running?.lastTimestamp || now;
      a.startTime = now;
      a.moving = false;
      a.previous = running;
      if (!a.reduceMotion && delayMs <= 0) begin(a);
    };

    const onFrame = (a: Momentum, now: number): boolean => {
      'worklet';
      if (a.reduceMotion) {
        a.current = to;
        a.velocity = 0;
        return true;
      }
      if (!a.moving) {
        if (now - a.startTime < delayMs) {
          const previous = a.previous;
          if (previous) {
            const finished = previous.onFrame?.(previous, now);
            a.current = previous.current as number;
            a.velocity = finished ? 0 : (previous.velocity ?? 0);
            if (finished) a.previous = null;
          }
          a.lastTimestamp = now;
          return false;
        }
        begin(a);
      }
      const [x, v] = stepSpring(a.current, a.velocity, to, s.stiffness, s.damping, now - a.lastTimestamp);
      a.lastTimestamp = now;
      const rest = Math.max(a.scale * REST, FLOOR);
      if (Math.abs(x - to) <= rest && Math.abs(v) <= rest * Math.sqrt(s.stiffness)) {
        a.current = to;
        a.velocity = 0;
        a.lastTimestamp = 0;
        return true;
      }
      a.current = x;
      a.velocity = v;
      return false;
    };

    return {
      // Without this, Reanimated skips an animation whose target is the current value, dropping `velocity`.
      isHigherOrder: true,
      onStart,
      onFrame,
      callback: o?.done,
      current: to,
      toValue: to,
      velocity: 0,
      lastTimestamp: 0,
      startTime: 0,
      moving: false,
      scale: 0,
      previous: null,
    };
  }) as unknown as number;
}
