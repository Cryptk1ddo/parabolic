import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type Ref } from 'react';
import { StyleSheet } from 'react-native';
import Animated, { cancelAnimation, useAnimatedReaction, useAnimatedStyle, useSharedValue, withSpring, type SharedValue } from 'react-native-reanimated';
import { usePanGesture, useSimultaneousGestures, type SingleGesture } from 'react-native-gesture-handler';
import { scheduleOnRN } from 'react-native-worklets';
import type { Instant } from '@parabolic/shared';
import { PAGE_SETTLE, haptic } from '@/design/motion';
import { stripTarget } from '@/state/timeline';

/** How long after the strip comes into view the columns beyond each edge are drawn. */
const WARM_MS = 260;

export interface StripHandle { go(dir: -1 | 1): void }

/**
 * A strip of day columns that the finger drags sideways, as in Google Calendar's 3-day and week views.
 * `reach` columns are drawn beyond each edge. The strip lands on a multiple of `step` columns, and
 * `onCommit` names the new first day only once it has landed. Columns sit at fixed slots, so the
 * re-render that follows moves nothing on screen (the same idea as DateCarousel, by column instead of by page).
 */
export function useColumnStrip({ start, columns, step, reach, colW, enabled, alongside, shiftDays, onCommit, onPreview, handle, heading: told, wake }: {
  /** The first day on screen. A change from outside (Home, search, the view menu) swaps the columns in place. */
  start: Instant; columns: number; step: number; reach: number; colW: number; enabled: boolean; alongside: SingleGesture;
  shiftDays(day: Instant, n: number): Instant; onCommit(first: Instant): void; onPreview(first: Instant): void; handle: Ref<StripHandle>;
  /** The first day the strip is heading for, kept on the UI thread so the header's date follows without waiting for React. */
  heading: SharedValue<Instant>;
  /** Calls `fn` each time the strip comes into view, and at once if it already is. */
  wake(fn: () => void): () => void;
}) {
  const [shown, setShown] = useState({ slot: 0, day: start, seen: start });
  if (start !== shown.seen) setShown({ slot: shown.slot, day: start, seen: start });
  const pos = useSharedValue(0); // the slot of the first column on screen, fractional while moving
  const drawn = useSharedValue(0);
  const begin = useSharedValue(0);
  // The first day for each reachable slot, so the UI thread can name the one it is heading for.
  const firstDays = useSharedValue<Instant[]>([]);
  useLayoutEffect(() => {
    drawn.set(shown.slot);
    firstDays.set(Array.from({ length: reach * 2 + 1 }, (_, i) => shiftDays(shown.day, i - reach)));
    told.set(shown.day);
  }, [shown.slot, shown.day, reach, shiftDays, drawn, firstDays, told]);

  const shownRef = useRef(shown);
  useLayoutEffect(() => { shownRef.current = shown; }, [shown]);
  const commit = useCallback((target: number) => {
    const s = shownRef.current;
    if (target === s.slot) return;
    const first = shiftDays(s.day, target - s.slot);
    haptic.tick();
    setShown({ slot: target, day: first, seen: s.seen });
    onCommit(first);
  }, [shiftDays, onCommit]);

  const heading = useCallback((target: number) => {
    'worklet';
    const k = Math.max(-reach, Math.min(reach, Math.round(target - drawn.get())));
    const d = firstDays.get()[k + reach];
    if (d == null || d === told.get()) return;
    told.set(d);
    scheduleOnRN(onPreview, d);
  }, [reach, drawn, firstDays, told, onPreview]);
  useAnimatedReaction(() => Math.round(pos.get()), t => heading(t));
  const settle = useCallback((target: number) => {
    'worklet';
    const t = Math.max(drawn.get() - reach, Math.min(drawn.get() + reach, target));
    heading(t);
    pos.set(withSpring(t, PAGE_SETTLE, finished => { if (finished) scheduleOnRN(commit, t); }));
  }, [reach, drawn, heading, pos, commit]);
  // Only the days on screen are drawn until the strip is in view, so a launch on Home builds no more than that.
  // Turning the phone mounts the whole week at once, and the wait keeps that first frame light enough to land with
  // the rotation.
  const [warm, setWarm] = useState(false);
  useEffect(() => {
    let id: ReturnType<typeof setTimeout> | undefined;
    // After the rotation veil has lifted (about 200 ms), so the extra columns never land mid-fade.
    const off = wake(() => {
      clearTimeout(id);
      id = setTimeout(() => setWarm(true), WARM_MS);
    });
    return () => { off(); clearTimeout(id); };
  }, [wake]);
  useImperativeHandle(handle, () => ({
    go: (dir: -1 | 1) => {
      setWarm(true); // a press before the wait is over draws them now
      settle(Math.round(pos.get()) + dir * step);
    },
  }));

  // One config object until something it reads changes, so the gesture is not rebuilt on every render.
  const pan = usePanGesture(useMemo(() => ({
    enabled: enabled && warm, // nothing to swipe to until the neighbours are drawn
    maxPointers: 1, // two fingers zoom the hours
    activeOffsetX: [-12, 12],
    failOffsetY: [-10, 10], // a vertical drag scrolls the hours
    onActivate: () => {
      'worklet';
      // A finger landing mid-settle commits the days already reached, so the columns beyond them get drawn (see DateCarousel).
      const landed = Math.round(pos.get());
      if (landed !== drawn.get()) scheduleOnRN(commit, landed);
      cancelAnimation(pos);
      begin.set(pos.get());
    },
    onUpdate: e => {
      'worklet';
      const p = begin.get() - e.translationX / colW;
      pos.set(Math.max(drawn.get() - reach, Math.min(drawn.get() + reach, p)));
    },
    onDeactivate: e => {
      'worklet';
      settle(stripTarget({ base: drawn.get(), start: begin.get(), pos: pos.get(), vx: e.velocityX, colW, step, reach }));
    },
  }), [enabled, warm, pos, begin, drawn, commit, reach, colW, step, settle]));
  const gesture = useSimultaneousGestures(pan, alongside);
  // Every drawn column: the ones on screen and `reach` on each side, by slot and day.
  const slots = Array.from({ length: columns + reach * 2 }, (_, i) => {
    const k = i - reach;
    return { slot: shown.slot + k, day: shiftDays(shown.day, k), onScreen: k >= 0 && k < columns };
  }).filter(c => warm || c.onScreen);
  return { gesture, pos, slots };
}

/**
 * One column, placed by its own transform inside a box as wide as one column. Android does not deliver touches
 * to native views outside their parent's box, so columns are never laid out beside each other in a wide strip.
 */
export function StripColumn({ slot, pos, colW, onScreen, children }: { slot: number; pos: SharedValue<number>; colW: number; onScreen: boolean; children: ReactNode }) {
  const at = useAnimatedStyle(() => ({ transform: [{ translateX: (slot - pos.get()) * colW }] }));
  return (
    <Animated.View style={[styles.col, { width: colW }, at]}
      importantForAccessibility={onScreen ? 'auto' : 'no-hide-descendants'} accessibilityElementsHidden={!onScreen}>
      {children}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  col: { position: 'absolute', left: 0, top: 0, bottom: 0 },
});
