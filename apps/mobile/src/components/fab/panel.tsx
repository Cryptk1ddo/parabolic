/**
 * The words above the dock and the card they become (docs/PLAN_FAB.md). One column that ends where the card ends:
 * `card` moves it from the live look to the card, and the content then opens to its own height. The words stay in
 * this component's props and state.
 */
import { useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, View, useWindowDimensions, type LayoutChangeEvent, type ScrollViewInstance } from 'react-native';
import Animated, { useAnimatedKeyboard, useAnimatedStyle, useReducedMotion, useSharedValue, type SharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { withMomentum } from '@/design/momentum';
import { fabSpring } from '@/design/motion';
import { paper } from '@/design/paper-tokens';
import { WALKIE, firstWords, wordCount } from '@/state/fab-hold';
import type { Utterance } from '@/state/voice-action';
import type { VoiceLang } from '@/voice/language';
import type { DockGeometry } from './dock';
import { VoiceCard } from './voice-card';

const WORD_MS = 45;
const CARD_MAX = 420;
const ROW_H = 56;
const LIVE_LINE = 31;
const LIVE_SPACING = -0.3;

const clamp01 = (x: number) => { 'worklet'; return Math.min(1, Math.max(0, x)); };
const mix = (a: number, b: number, k: number) => { 'worklet'; return a + (b - a) * k; };

export function talkHint(locked: boolean, armed: boolean, capped: boolean): string {
  if (locked) return capped ? '30 seconds is the most. Tap send to add.' : 'Tap send to add';
  if (armed) return 'Let go to cancel';
  return capped ? '30 seconds is the most. Let go to add.' : 'Slide left to cancel · up to lock';
}

export function Panel({ g, top, shell, card, presence, heard, listening, armed, locked, capped, lang, reading, said, closing, onClose }: {
  g: DockGeometry; top: number; shell: SharedValue<number>; card: SharedValue<number>; presence: SharedValue<number>;
  heard: string; listening: boolean; armed: boolean; locked: boolean; capped: boolean; lang: VoiceLang;
  /** The result is taking a while: rows stand in for it. */
  reading: boolean;
  said: Utterance | null; closing: boolean; onClose(): void;
}) {
  const reduce = useReducedMotion();
  const { width: W, height: H } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const keyboard = useAnimatedKeyboard();
  const total = wordCount(heard);
  // A revised partial keeps the count, so words already on screen do not type in again.
  const [shown, setShown] = useState(0);
  useEffect(() => {
    if (reduce || !listening || shown >= total) return;
    const t = setTimeout(() => setShown(shown + 1), WORD_MS);
    return () => clearTimeout(t);
  }, [reduce, listening, shown, total]);
  const words = firstWords(heard, reduce || !listening ? total : Math.max(shown, 1));

  // 104 pt from the bottom in portrait, the same distance above the button in either orientation.
  const bottom = g.fabTop - 2;
  const under = H - bottom;
  const rise = WALKIE.transcriptBottom - WALKIE.cardBottom;
  const cardWidth = Math.min(CARD_MAX, W - insets.left - insets.right - 2 * paper.space.lg);
  const cardLeft = W > H ? W - insets.right - paper.space.lg - cardWidth : (W - cardWidth) / 2;

  /** -1 until first measured, so the content lays out by itself where nothing measures it. */
  const height = useSharedValue(-1);
  const measured = (e: LayoutChangeEvent) => {
    const next = e.nativeEvent.layout.height;
    // Before the card this only remembers where it will open from.
    height.set(said && height.get() >= 0 ? withMomentum(next, fabSpring.row) : next);
  };
  const scroll = useRef<ScrollViewInstance>(null);
  useEffect(() => { if (said) scroll.current?.scrollTo({ y: 0, animated: false }); }, [said]);

  const fadeStyle = useAnimatedStyle(() => ({ opacity: clamp01(shell.get() + card.get()) * clamp01(presence.get()) }));
  const frameStyle = useAnimatedStyle(() => {
    const lift = Math.max(0, keyboard.height.get() + paper.space.sm - under);
    return { height: Math.max(0, bottom - lift - rise * (1 - card.get()) - top) };
  });
  const columnStyle = useAnimatedStyle(() => {
    const k = clamp01(card.get());
    return { marginLeft: mix(g.left, cardLeft, k), width: mix(g.width, cardWidth, k) };
  });
  const surfaceStyle = useAnimatedStyle(() => ({ opacity: clamp01(card.get()) }));
  const padStyle = useAnimatedStyle(() => ({ padding: paper.space.lg * clamp01(card.get()) }));
  // Not before the card is up: a measured height arrives frames late and would trail the words as they shrink.
  const opened = said != null;
  const clipStyle = useAnimatedStyle(() => (!opened || height.get() < 0 ? {} : { height: Math.max(0, height.get()) }));
  const wordStyle = useAnimatedStyle(() => {
    const k = clamp01(card.get());
    return { fontSize: mix(WALKIE.liveFont, WALKIE.cardFont, k), lineHeight: mix(LIVE_LINE, paper.type.bodyLg.lineHeight, k), letterSpacing: mix(LIVE_SPACING, 0, k) };
  });

  return (
    <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
      <Animated.View pointerEvents={said && !closing ? 'box-none' : 'none'} style={[styles.frame, { top, height: Math.max(0, bottom - rise - top) }, frameStyle]}>
        <Animated.View style={[styles.column, { marginLeft: g.left, width: g.width }, columnStyle, fadeStyle]}>
          <Animated.View style={[StyleSheet.absoluteFill, styles.surface, surfaceStyle]}>
            <Svg width="100%" height="100%">
              <Defs>
                <LinearGradient id="walkieCard" x1="0" y1="0" x2="1" y2="1">
                  <Stop offset="0" stopColor={paper.color.accentCobalt} stopOpacity={0.22} />
                  <Stop offset="0.65" stopColor={paper.color.accentCobalt} stopOpacity={0} />
                </LinearGradient>
              </Defs>
              <Rect width="100%" height="100%" fill="url(#walkieCard)" />
            </Svg>
          </Animated.View>
          <Animated.View style={[styles.pad, padStyle]}>
            <Animated.View style={[styles.clip, clipStyle]}>
              {/* While talking, a long sentence loses its first lines, never its last. */}
              <ScrollView ref={scroll} style={styles.scroll} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}
                onContentSizeChange={() => { if (!said) scroll.current?.scrollToEnd({ animated: false }); }}>
                <View onLayout={measured}>
                  {said ? <VoiceCard said={said} onClose={onClose} /> : (
                    <>
                      <Animated.Text textBreakStrategy="simple" style={[styles.heard, wordStyle, !total && styles.listening, armed && styles.struck]}>
                        {words || (listening ? 'Listening…' : '')}
                      </Animated.Text>
                      {reading && <Rows />}
                    </>
                  )}
                </View>
              </ScrollView>
            </Animated.View>
          </Animated.View>
        </Animated.View>
      </Animated.View>
      <Text accessibilityLiveRegion="polite" style={styles.announce}>{reading && !said ? 'Reading what you said' : ''}</Text>
      {listening && (
        <Animated.View pointerEvents="none" accessibilityLiveRegion="polite" style={[styles.hintRow, { left: g.left + 4, width: g.width - 66, top: g.top - 40 }, fadeStyle]}>
          <Text style={[styles.hint, styles.hintText]}>{talkHint(locked, armed, capped)}</Text>
          <Text style={[styles.hint, styles.lang]}>{lang === 'ru' ? 'RU' : 'EN'}</Text>
        </Animated.View>
      )}
    </View>
  );
}

/** The shape of the result that is coming: a title, its line and its badge. Screen readers hear one sentence instead. */
function Rows() {
  const reduce = useReducedMotion();
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {[0, 1].map(i => <Row key={i} delayMs={reduce ? 0 : i * WALKIE.staggerMs} />)}
    </View>
  );
}

function Row({ delayMs }: { delayMs: number }) {
  const open = useSharedValue(0);
  useEffect(() => { open.set(withMomentum(1, fabSpring.row, { delayMs })); }, [open, delayMs]);
  const style = useAnimatedStyle(() => ({ height: ROW_H * Math.max(0, open.get()), opacity: clamp01(open.get()) }));
  return (
    <Animated.View style={[styles.row, style]}>
      <View style={styles.rowBody}>
        <View style={styles.lines}>
          <View style={[styles.line, styles.lineTitle]} />
          <View style={[styles.line, styles.lineMeta]} />
        </View>
        <View style={styles.badge} />
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  frame: { position: 'absolute', left: 0, right: 0, justifyContent: 'flex-end' },
  column: { flexShrink: 1 },
  surface: { backgroundColor: paper.color.sheet, borderRadius: paper.radius.lg, overflow: 'hidden' },
  pad: { flexShrink: 1 },
  clip: { flexShrink: 1, overflow: 'hidden' },
  scroll: { flexGrow: 0 },
  // The card's field (`voice-card.tsx`) uses the same weight and break rule, so the words do not move when it takes over.
  heard: { color: paper.color.textPrimary, fontSize: WALKIE.liveFont, lineHeight: LIVE_LINE, fontWeight: '700', letterSpacing: LIVE_SPACING, textAlign: 'left', includeFontPadding: false },
  listening: { color: paper.color.textTertiary },
  struck: { color: paper.color.textTertiary, textDecorationLine: 'line-through' },
  row: { overflow: 'hidden' },
  rowBody: { height: ROW_H, flexDirection: 'row', alignItems: 'center', gap: paper.space.md },
  lines: { flex: 1, gap: paper.space.sm },
  line: { borderRadius: paper.radius.full, backgroundColor: paper.color.surfaceChip },
  lineTitle: { width: '70%', height: 14 },
  lineMeta: { width: '45%', height: 10 },
  badge: { width: 44, height: 20, borderRadius: paper.radius.full, backgroundColor: paper.color.surfaceBadge },
  announce: { position: 'absolute', width: 1, height: 1, color: 'transparent' },
  hintRow: { position: 'absolute', height: 32, flexDirection: 'row', alignItems: 'flex-end', gap: paper.space.sm },
  hint: { color: paper.color.textSecondary, fontSize: 13, lineHeight: 16 },
  hintText: { flexShrink: 1 },
  lang: { fontWeight: '700' },
});
