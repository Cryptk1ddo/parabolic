/** The words above the dock, typed in word by word, and the line that says what ends the talking. */
import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, type SharedValue } from 'react-native-reanimated';
import { paper } from '@/design/paper-tokens';
import { WALKIE, firstWords, wordCount } from '@/state/fab-hold';
import type { VoiceLang } from '@/voice/language';
import type { DockGeometry } from './dock';

const WORD_MS = 45;

export function talkHint(locked: boolean, armed: boolean, capped: boolean): string {
  if (locked) return capped ? '30 seconds is the most. Tap send to add.' : 'Tap send to add';
  if (armed) return 'Let go to cancel';
  return capped ? '30 seconds is the most. Let go to add.' : 'Slide left to cancel · up to lock';
}

export function Transcript({ g, top, shell, heard, listening, armed, locked, capped, lang }: {
  g: DockGeometry; top: number; shell: SharedValue<number>; heard: string;
  listening: boolean; armed: boolean; locked: boolean; capped: boolean; lang: VoiceLang;
}) {
  const reduce = useReducedMotion();
  const total = wordCount(heard);
  // A revised partial keeps the count, so words already on screen do not type in again.
  const [shown, setShown] = useState(0);
  useEffect(() => {
    if (reduce || shown >= total) return;
    const t = setTimeout(() => setShown(shown + 1), WORD_MS);
    return () => clearTimeout(t);
  }, [reduce, shown, total]);
  const words = firstWords(heard, reduce ? total : Math.max(shown, 1));
  const style = useAnimatedStyle(() => ({ opacity: Math.min(1, Math.max(0, shell.get())) }));
  // The same distance above the button in either orientation: 212 pt from the bottom in portrait.
  const bottom = g.fabTop - (WALKIE.transcriptBottom - 102);
  return (
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, style]}>
      {/* Bottom-aligned and clipped: a long sentence loses its first lines, never its last. */}
      <View style={[styles.words, { left: g.left, width: g.width, top, height: Math.max(0, bottom - top) }]}>
        <Text style={[styles.heard, !total && styles.listening, armed && styles.struck]}>{words || (listening ? 'Listening…' : '')}</Text>
      </View>
      {listening && (
        <View accessibilityLiveRegion="polite" style={[styles.hintRow, { left: g.left + 4, width: g.width - 66, top: g.top - 40 }]}>
          <Text style={[styles.hint, styles.hintText]}>{talkHint(locked, armed, capped)}</Text>
          <Text style={[styles.hint, styles.lang]}>{lang === 'ru' ? 'RU' : 'EN'}</Text>
        </View>
      )}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  words: { position: 'absolute', overflow: 'hidden', justifyContent: 'flex-end' },
  heard: { color: paper.color.textPrimary, fontSize: WALKIE.liveFont, lineHeight: 31, fontWeight: '700', letterSpacing: -0.3, textAlign: 'left' },
  listening: { color: paper.color.textTertiary },
  struck: { color: paper.color.textTertiary, textDecorationLine: 'line-through' },
  hintRow: { position: 'absolute', height: 32, flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  hint: { color: paper.color.textSecondary, fontSize: 13, lineHeight: 16 },
  hintText: { flexShrink: 1 },
  lang: { fontWeight: '700' },
});
