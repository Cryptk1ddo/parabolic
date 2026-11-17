import { forwardRef, useCallback, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { cancelAnimation, useAnimatedReaction, useAnimatedStyle, useSharedValue, withSpring, type SharedValue } from 'react-native-reanimated';
import { GestureDetector, usePanGesture, useSimultaneousGestures, type SingleGesture } from 'react-native-gesture-handler';
import { scheduleOnRN } from 'react-native-worklets';
import type { Instant } from '@parabolic/shared';
import { PAGE_SETTLE, haptic } from '@/design/motion';

/** A sideways swipe changes the range once it travels this far (share of the width) or is flicked this fast (pt/s). */
const COMMIT_SHARE = 0.22;
const COMMIT_VELOCITY = 450;

export interface DateCarouselHandle { go(dir: -1 | 1): void }

/**
 * Three pages side by side: the range before, the current one and the range after, all rendered.
 * The finger drags the whole strip and the settle runs on the UI thread; only once the page has
 * landed does `onCommit` tell the app the day changed. Every page sits at its own slot, so the
 * re-render that follows moves nothing on screen. A neighbour is already drawn when it slides in.
 */
export const DateCarousel = forwardRef<DateCarouselHandle, {
  /** The selected day. A change from outside (Home, search, a view switch) swaps the pages in place. */
  day: Instant;
  /** Names the range a page shows, such as "month:Oct 2026". Pages keep their key while it holds, so picking another day in the same month re-renders instead of remounting. */
  pageKey(day: Instant): string;
  width: number;
  enabled: boolean;
  shift(day: Instant, dir: -1 | 1): Instant;
  onCommit(day: Instant): void;
  /** The day the carousel is heading for, told as soon as it is known (past halfway, or on release) so the header can follow at once. */
  onPreview(day: Instant): void;
  /** The same day, kept on the UI thread: the header's date reads it there and changes without waiting for React. */
  heading: SharedValue<Instant>;
  /** A page is not told whether it is the current one: that would re-render the pages that stay on every day change. */
  renderPage(day: Instant): ReactNode;
  /** A gesture that runs alongside the swipe, such as the Day view's pinch. */
  alongside: SingleGesture;
}>(function DateCarousel({ day, pageKey, width, enabled, shift, onCommit, onPreview, heading: told, renderPage, alongside }, ref) {
  // What is drawn: the slot of the current page and its day. Updated in one step, so pages never jump.
  const [shown, setShown] = useState({ slot: 0, day, seen: day });
  if (day !== shown.seen) setShown({ slot: shown.slot, day, seen: day }); // changed from outside: swap in place
  const pos = useSharedValue(0); // the slot on screen, fractional while moving
  const drawn = useSharedValue(0); // the slot React has drawn as current; its neighbours are drawn too
  const start = useSharedValue(0);
  // The days of the drawn pages (before, current, after), so the UI thread can name the one it is heading for.
  const days = useSharedValue<[Instant, Instant, Instant]>([shift(day, -1), day, shift(day, 1)]);
  useLayoutEffect(() => {
    drawn.set(shown.slot);
    days.set([shift(shown.day, -1), shown.day, shift(shown.day, 1)]);
    told.set(shown.day);
  }, [shown.slot, shown.day, shift, drawn, days, told]);
  /** Only the drawn neighbours can be landed on, so a quick second swipe never slides into an empty page. */
  const reachable = useCallback((target: number) => {
    'worklet';
    return Math.max(drawn.get() - 1, Math.min(drawn.get() + 1, target));
  }, [drawn]);

  const shownRef = useRef(shown);
  useLayoutEffect(() => { shownRef.current = shown; }, [shown]);
  const commit = useCallback((target: number) => {
    const s = shownRef.current;
    const dir = target > s.slot ? 1 : -1;
    if (target === s.slot) return;
    const next = shift(s.day, dir);
    haptic.tick();
    setShown({ slot: target, day: next, seen: s.seen });
    onCommit(next);
  }, [shift, onCommit]);

  /** Tells the header the day of the slot the carousel is heading for, once per change, in either direction. */
  const heading = useCallback((target: number) => {
    'worklet';
    const k = Math.max(-1, Math.min(1, Math.round(target - drawn.get())));
    const d = days.get()[k + 1]!; // k + 1 is 0, 1 or 2
    if (d === told.get()) return;
    told.set(d);
    scheduleOnRN(onPreview, d);
  }, [drawn, days, told, onPreview]);
  // While the finger drags, the header switches when the next page covers more than half the screen.
  useAnimatedReaction(() => Math.round(pos.get()), t => heading(t));

  const settle = useCallback((target: number) => {
    'worklet';
    heading(target); // the header changes on release; the page lands after
    pos.set(withSpring(target, PAGE_SETTLE, finished => {
      if (finished) scheduleOnRN(commit, target);
    }));
  }, [heading, pos, commit]);

  useImperativeHandle(ref, () => ({
    go: (dir: -1 | 1) => settle(reachable(Math.round(pos.get()) + dir)),
  }));

  // One config object until something it reads changes, so the gesture is not rebuilt on every render (see DayPage's pinch).
  const pan = usePanGesture(useMemo(() => ({
    enabled,
    maxPointers: 1, // two fingers are a pinch, never a page turn
    activeOffsetX: [-14, 14],
    failOffsetY: [-10, 10],
    onActivate: () => {
      'worklet';
      // A finger landing while the last page is still settling: that day counts now. Without this the change was
      // never committed (the cancelled settle reports nothing), the next page was not drawn, and this swipe could
      // only land where the last one did, so a quick second swipe did nothing.
      const landed = Math.round(pos.get());
      if (landed !== drawn.get()) scheduleOnRN(commit, landed);
      cancelAnimation(pos);
      start.set(pos.get());
    },
    onUpdate: e => {
      'worklet';
      pos.set(start.get() - e.translationX / width);
    },
    onDeactivate: e => {
      'worklet';
      const from = Math.round(start.get());
      const moved = -e.translationX / width;
      const dir = moved > COMMIT_SHARE || e.velocityX < -COMMIT_VELOCITY ? 1 : moved < -COMMIT_SHARE || e.velocityX > COMMIT_VELOCITY ? -1 : 0;
      settle(reachable(from + dir));
    },
  }), [enabled, width, pos, start, drawn, commit, settle, reachable]));
  const both = useSimultaneousGestures(pan, alongside);
  const pages = ([-1, 0, 1] as const).map(k => ({ k, day: k === 0 ? shown.day : shift(shown.day, k) }));
  return (
    <GestureDetector gesture={both}>
      <View style={styles.clip}>
        {pages.map(p => (
          <Page key={pageKey(p.day)} slot={shown.slot + p.k} pos={pos} width={width} current={p.k === 0}>
            {renderPage(p.day)}
          </Page>
        ))}
      </View>
    </GestureDetector>
  );
});

/**
 * Each page fills the carousel and is moved by its own transform. Laying pages out beside each other inside a
 * sliding strip looks the same, but Android does not deliver touches to native views outside their parent's box,
 * so the scroll view of any page but the first would never scroll.
 */
function Page({ slot, pos, width, current, children }: { slot: number; pos: SharedValue<number>; width: number; current: boolean; children: ReactNode }) {
  const at = useAnimatedStyle(() => ({ transform: [{ translateX: (slot - pos.get()) * width }] }));
  return (
    <Animated.View style={[StyleSheet.absoluteFill, at]} pointerEvents={current ? 'auto' : 'none'}
      importantForAccessibility={current ? 'auto' : 'no-hide-descendants'} accessibilityElementsHidden={!current}>
      {children}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  clip: { flex: 1, overflow: 'hidden' },
});
