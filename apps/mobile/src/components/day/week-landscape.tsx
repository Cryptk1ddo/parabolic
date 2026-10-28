import { useEffect, useRef } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, type ScrollViewInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MINUTE, toWall, startOfDay, type Instant } from '@parabolic/shared';
import { Icon } from '@/design/primitives';
import { day } from '@/design/day-tokens';
import { paper } from '@/design/paper-tokens';
import { haptic } from '@/design/motion';
import type { DayData } from './timeline-views';

const SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const LETTER = ['S', 'M', 'T', 'W', 'T', 'F', 'S'] as const;
const PER_HOUR = 48;
const RAIL = 34;

/**
 * The Week view when the phone is on its side: one header row, a 34 pt hour rail and seven equal columns,
 * titles only in the blocks. Tapping a day header opens that day. Mirrors "Timeline / Week · landscape" in Paper.
 */
export function WeekLandscape({ data, tz, now, from, to, readiness, big, small, viewLabel, menuOpen, summary, overLabel, onMenu, onPrev, onNext, onReadiness, onProfile, onOpenDay }: {
  data: DayData[]; tz: string; now: Instant; from: number; to: number; readiness: number; big: string; small: string; viewLabel: string; menuOpen: boolean;
  summary: string; overLabel: string | null; onMenu(): void; onPrev(): void; onNext(): void; onReadiness(): void; onProfile(): void; onOpenDay(d: Instant): void;
}) {
  const insets = useSafeAreaInsets();
  const side = Math.max(insets.left, insets.right, 28) + 16;
  const scroller = useRef<ScrollViewInstance>(null);
  const today = startOfDay(now, tz);
  const height = (to - from) * PER_HOUR;
  const nowY = ((now - (today + from * 60 * MINUTE)) / MINUTE / 60) * PER_HOUR;

  useEffect(() => { scroller.current?.scrollTo({ y: Math.max(0, nowY - 60), animated: false }); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <View style={[styles.root, { paddingTop: Math.max(insets.top, 10) }]}>
      <View style={[styles.header, { paddingHorizontal: side }]}>
        <Pressable accessibilityRole="button" accessibilityLabel={`Readiness ${Math.round(readiness)} of 100. Open insights.`} hitSlop={6}
          onPress={() => { haptic.tap(); onReadiness(); }} style={styles.badge}>
          <Text style={styles.badgeText}>{Math.round(readiness)}</Text>
        </Pressable>
        <View style={styles.title} accessible accessibilityRole="header" accessibilityLabel={`${big} ${small}`}>
          <Text style={styles.big}>{big}</Text>
          <Text style={styles.small}>{small}</Text>
        </View>
        <View style={styles.chips}>
          <Pressable accessibilityRole="button" accessibilityLabel={`View: ${viewLabel}`} accessibilityState={{ expanded: menuOpen }} hitSlop={6}
            onPress={() => { haptic.tick(); onMenu(); }} style={[styles.chip, menuOpen && { backgroundColor: paper.color.surfaceSelected }]}>
            <Text style={styles.chipStrong}>{viewLabel}</Text>
            <Icon n="down" s={12} c={paper.color.textPrimary} w={2.6} />
          </Pressable>
          <View style={styles.chip} accessible accessibilityLabel={summary}><Text style={styles.chipText}>{summary}</Text></View>
          {overLabel && <View style={[styles.chip, { backgroundColor: paper.color.priorityFill }]}><Text style={[styles.chipText, { color: paper.color.accentYellow }]}>{overLabel}</Text></View>}
        </View>
        <View style={{ flex: 1 }} />
        <Pressable accessibilityRole="button" accessibilityLabel="Previous week" hitSlop={5} onPress={() => { haptic.tick(); onPrev(); }} style={styles.arrow}><Icon n="left" s={14} c={paper.color.icon} w={2.2} /></Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Next week" hitSlop={5} onPress={() => { haptic.tick(); onNext(); }} style={styles.arrow}><Icon n="right" s={14} c={paper.color.icon} w={2.2} /></Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="You" hitSlop={6} onPress={() => { haptic.tap(); onProfile(); }} style={styles.avatar}>
          <Text style={styles.avatarText}>D</Text>
        </Pressable>
      </View>

      <View style={[styles.colHeads, { paddingLeft: side + RAIL, paddingRight: side }]}>
        {data.map(d => {
          const w = toWall(d.day, tz);
          const isToday = d.day === today;
          return (
            <Pressable key={d.day} accessibilityRole="button" accessibilityLabel={`${SHORT[w.weekday]} ${w.day}${isToday ? ', today' : ''}. Open this day.`}
              onPress={() => { haptic.tick(); onOpenDay(d.day); }} style={styles.colHead}>
              <Text style={[styles.letter, isToday && { color: paper.color.accentCyan }]}>{LETTER[w.weekday]}</Text>
              <View style={[styles.dateDot, isToday && { backgroundColor: paper.color.accentCyan }]}>
                <Text style={[styles.dateNum, isToday && { color: paper.color.bg }]}>{w.day}</Text>
              </View>
              <View style={styles.loadTrack} accessibilityLabel={`Load ${Math.round(d.ratio * 100)} percent`}>
                <View style={[styles.loadFill, { width: `${Math.min(1, d.ratio) * 100}%`, backgroundColor: d.ratio > 1 ? paper.color.accentYellow : paper.color.path }]} />
              </View>
            </Pressable>
          );
        })}
      </View>

      <ScrollView ref={scroller} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 90 }}>
        <View style={{ height, marginLeft: side, marginRight: side }}>
          {Array.from({ length: to - from + 1 }, (_, i) => from + i).map(h => (
            <View key={h} pointerEvents="none" style={[styles.hourRow, { top: (h - from) * PER_HOUR }]}>
              <Text style={styles.hourLabel}>{h % 12 || 12}</Text>
              <View style={styles.hourLine} />
            </View>
          ))}
          <View style={[styles.cols, { left: RAIL }]}>
            {data.map(d => {
              const top0 = d.day + from * 60 * MINUTE;
              return (
                <View key={d.day} style={styles.col}>
                  {d.items.map(it => {
                    const top = ((it.start - top0) / MINUTE / 60) * PER_HOUR;
                    const h = Math.max(14, ((it.end - it.start) / MINUTE / 60) * PER_HOUR - 2);
                    if (top + h < 0 || top > height) return null;
                    return (
                      <View key={it.id} accessibilityLabel={`${it.title}, ${it.fixed ? 'fixed' : 'flexible'}`}
                        style={[styles.blk, { top, height: h, backgroundColor: day.block[it.tone][1], }, !it.fixed && styles.blkPlanned]}>
                        {it.past && <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: paper.color.bg, opacity: 0.45, borderRadius: 8 }]} />}
                        <Text numberOfLines={h > 40 ? 2 : 1} style={styles.blkText}>{it.title}</Text>
                      </View>
                    );
                  })}
                </View>
              );
            })}
          </View>
          {nowY >= 0 && nowY <= height && (
            <View pointerEvents="none" style={[styles.now, { top: nowY - 1, left: RAIL - 4 }]}>
              <View style={styles.nowDot} /><View style={styles.nowLine} />
            </View>
          )}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, height: 46 },
  badge: { width: 34, height: 34, borderRadius: 17, backgroundColor: paper.color.surfaceBadge, alignItems: 'center', justifyContent: 'center' },
  badgeText: { color: paper.color.textPrimary, fontSize: 14, fontWeight: '700', fontVariant: ['tabular-nums'] },
  title: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  big: { color: paper.color.textPrimary, fontSize: 30, lineHeight: 36, fontWeight: '800', letterSpacing: -1.2 },
  small: { color: paper.color.textSecondary, fontSize: 18, lineHeight: 24, fontWeight: '700' },
  chips: { flexDirection: 'row', alignItems: 'center', gap: 8, marginLeft: 6 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 30, paddingHorizontal: 12, borderRadius: 15, backgroundColor: paper.color.surfaceChip },
  chipStrong: { color: paper.color.textPrimary, fontSize: 12, fontWeight: '700' },
  chipText: { color: paper.color.textSecondary, fontSize: 12, fontWeight: '700' },
  arrow: { width: 34, height: 34, borderRadius: 17, backgroundColor: paper.color.surfaceChip, alignItems: 'center', justifyContent: 'center' },
  avatar: { width: 34, height: 34, borderRadius: 17, backgroundColor: paper.color.surfaceGlassStrong, borderWidth: 1, borderColor: paper.color.surfaceChip, alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: paper.color.textPrimary, fontSize: 15, fontWeight: '800' },
  colHeads: { flexDirection: 'row' },
  colHead: { flex: 1, alignItems: 'center', gap: 1, minHeight: 48, paddingTop: 2 },
  letter: { color: paper.color.textSecondary, fontSize: 10, fontWeight: '700', letterSpacing: 1.2 },
  dateDot: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  dateNum: { color: paper.color.textPrimary, fontSize: 15, fontWeight: '800', fontVariant: ['tabular-nums'] },
  loadTrack: { width: 36, height: 3, borderRadius: 2, backgroundColor: paper.color.surfaceChip, overflow: 'hidden', marginTop: 2 },
  loadFill: { height: 3, borderRadius: 2 },
  hourRow: { position: 'absolute', left: 0, right: 0, height: 0 },
  hourLabel: { position: 'absolute', left: 0, top: -8, width: RAIL - 6, textAlign: 'right', color: paper.color.textSecondary, fontSize: 11, fontWeight: '700', fontVariant: ['tabular-nums'] },
  hourLine: { position: 'absolute', left: RAIL, right: 0, top: 0, height: StyleSheet.hairlineWidth, backgroundColor: paper.color.eventOutline },
  cols: { position: 'absolute', top: 0, right: 0, bottom: 0, flexDirection: 'row' },
  col: { flex: 1, borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: paper.color.surfaceChip },
  blk: { position: 'absolute', left: 3, right: 3, borderRadius: 8, paddingHorizontal: 6, paddingVertical: 3, overflow: 'hidden' },
  blkPlanned: { borderWidth: 1, borderColor: paper.color.surfaceSelected },
  blkText: { color: day.color.title, fontSize: 10, fontWeight: '700', lineHeight: 13 },
  now: { position: 'absolute', right: 0, flexDirection: 'row', alignItems: 'center', height: 2 },
  nowDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: paper.color.accentCyan, marginRight: -2 },
  nowLine: { flex: 1, height: 2, backgroundColor: paper.color.accentCyan },
});
