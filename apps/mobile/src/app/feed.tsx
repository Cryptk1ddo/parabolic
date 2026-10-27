import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Pressable, StyleSheet, View, type LayoutChangeEvent, type ListViewToken } from 'react-native';
import Animated, { FadeIn, FadeOut, LinearTransition } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { formatDuration, formatHM, toWall, WEEKDAY_SHORT } from '@parabolic/shared';
import type { RankedTask, Ranking } from '@parabolic/scheduler';
import { ActionCard } from '@/components/action-card';
import { enter } from '@/design/transitions';
import { GlowBackground } from '@/components/home/glow-background';
import { Button, Icon, IconButton, Ring, T } from '@/design/primitives';
import { paper } from '@/design/paper-tokens';
import { color, radius } from '@/design/tokens';
import { haptic } from '@/design/motion';
import { useRanking } from '@/state/engine';
import { useShallow } from 'zustand/react/shallow';
import { useStore } from '@/state/store';
import { BackHeader } from '@/components/back-header';

/** After this many cards the feed asks the user to choose instead of scrolling on. */
const BROWSE_LIMIT = 5;

type Item = { kind: 'task'; r: RankedTask; index: number } | { kind: 'checkpoint' } | { kind: 'end' };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export default function FeedScreen() {
  const ranking = useRanking();
  const { now, settings, projects } = useStore(useShallow(s => ({ now: s.now, settings: s.settings, projects: s.projects })));
  const complete = useStore(s => s.complete);
  const skip = useStore(s => s.skip);
  const snooze = useStore(s => s.snooze);
  const tz = settings.timeZone;

  const [height, setHeight] = useState(0);
  const [revealAll, setRevealAll] = useState(false);
  const [index, setIndex] = useState(0);
  const list = useRef<FlatList<Item>>(null);

  const items: Item[] = useMemo(() => {
    const tasks = ranking.ranked.map((r, i) => ({ kind: 'task' as const, r, index: i }));
    if (!tasks.length) return [{ kind: 'end' }];
    if (!revealAll && tasks.length > BROWSE_LIMIT) return [...tasks.slice(0, BROWSE_LIMIT), { kind: 'checkpoint' }];
    return [...tasks, { kind: 'end' }];
  }, [ranking.ranked, revealAll]);

  const shift = useRerankNotice(ranking);
  useEffect(() => {
    if (shift) list.current?.scrollToOffset({ offset: 0, animated: true });
  }, [shift]);

  const onLayout = (e: LayoutChangeEvent) => setHeight(Math.round(e.nativeEvent.layout.height));
  // Must keep the same identity for the list's lifetime; setIndex is stable.
  const onViewable = useCallback(({ viewableItems }: { viewableItems: ListViewToken[] }) => {
    const first = viewableItems[0];
    if (first?.index != null) {
      setIndex(first.index);
      haptic.tick();
    }
  }, []);

  const project = useCallback((id: string) => projects.find(p => p.id === id), [projects]);
  const top = ranking.ranked[0];
  const cardHeight = Math.max(0, height - 34);

  const renderItem = ({ item }: { item: Item }) => (
    <Animated.View entering={item.kind === 'task' && item.index < 3 ? enter.surface(item.index) : undefined}
      style={{ height, paddingHorizontal: 14, paddingTop: 4, paddingBottom: 30 }}>
      {item.kind === 'task' && (
        <ActionCard
          item={item.r}
          isTop={item.index === 0}
          projectName={project(item.r.task.projectId)?.name ?? ''}
          projectGoal={project(item.r.task.projectId)?.goal ?? ''}
          now={now}
          timeZone={tz}
          height={cardHeight}
          onStart={() => router.push(`/focus/${item.r.task.id}`)}
          onComplete={() => complete(item.r.task.id)}
          onSnooze={() => snooze(item.r.task.id, 60)}
          onSkip={() => skip(item.r.task.id)}
          onOpen={() => router.push(`/task/${item.r.task.id}`)}
          onLater={() => router.push(`/task/${item.r.task.id}?later=1`)}
        />
      )}
      {item.kind === 'checkpoint' && top && (
        <Checkpoint top={top} rest={ranking.ranked.length - BROWSE_LIMIT} onReveal={() => setRevealAll(true)} />
      )}
      {item.kind === 'end' && <EndCard ranking={ranking} onTop={() => list.current?.scrollToOffset({ offset: 0, animated: true })} />}
      {item.kind === 'task' && item.index === 0 && items.length > 1 && (
        <View style={styles.hint} pointerEvents="none">
          <Icon n="up" s={13} c={color.textTertiary} />
          <T v="caption" c={color.textTertiary} style={{ fontSize: 11 }}>Swipe up for the next action · right to complete</T>
        </View>
      )}
    </Animated.View>
  );

  const w = toWall(now, tz);
  const win = ranking.window;
  const avail = !win ? 'No opening left in the next two days'
    : win.current ? `In ${win.current.title} until ${formatHM(win.current.end, tz)} · then ${formatDuration(win.minutes)} free`
      : win.tomorrow ? `Today is full · next opening tomorrow ${formatHM(win.start, tz)}`
        : win.later ? `Next opening ${formatHM(win.start, tz)} · ${formatDuration(win.minutes)}`
          : `${formatDuration(win.minutes)} free${win.until ? ` · until ${win.until} at ${formatHM(win.end, tz)}` : ''}`;

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <GlowBackground />
      <BackHeader />
      <View style={styles.head}>
        <View>
          <T v="callout" c={color.textSecondary}>{WEEKDAY_SHORT[w.weekday]}, {w.day} {MONTHS[w.month - 1]}</T>
          <T v="mono" style={{ fontSize: 17 }}>{formatHM(now, tz)} <T v="eyebrow" c={color.textTertiary} style={{ fontSize: 9 }}>demo clock</T></T>
        </View>
        <View style={styles.headRight}>
        <IconButton icon="plus" label="Capture a task" tint={color.text} onPress={() => router.push('/capture')} />
        <Pressable accessibilityRole="button" accessibilityLabel={`Estimated capacity ${ranking.capacity.value}, ${ranking.capacity.label}. Open insights.`}
          onPress={() => router.push('/insights')} style={styles.ready}>
          <View style={{ alignItems: 'flex-end' }}>
            <T v="callout" style={{ fontWeight: '700' }}>{ranking.capacity.label}</T>
            <T v="caption" c={color.textSecondary} style={{ fontSize: 11 }}>
              {ranking.capacity.recovery == null ? 'self-reported' : 'est. capacity'}{ranking.capacity.confidence === 'low' ? ' · rough' : ''}
            </T>
          </View>
          <Ring value={ranking.capacity.value} />
        </Pressable>
        </View>
      </View>
      <View style={styles.avail}>
        <Icon n="calendar" s={14} c={color.sage} />
        <T v="caption" c={color.textSecondary} numberOfLines={1} style={{ flex: 1 }}>{avail}</T>
      </View>
      {shift && (
        <Animated.View entering={FadeIn} exiting={FadeOut} layout={LinearTransition} style={styles.shift} accessibilityLiveRegion="polite">
          <Icon n="layers" s={14} c={color.sage} />
          <T v="caption" style={{ flex: 1, lineHeight: 17 }}>{shift}</T>
        </Animated.View>
      )}
      <View style={styles.stage} onLayout={onLayout}>
        {height > 0 && (
          <FlatList
            ref={list}
            data={items}
            keyExtractor={it => (it.kind === 'task' ? it.r.task.id : it.kind)}
            renderItem={renderItem}
            pagingEnabled
            snapToInterval={height}
            decelerationRate="fast"
            disableIntervalMomentum
            showsVerticalScrollIndicator={false}
            getItemLayout={(_, i) => ({ length: height, offset: height * i, index: i })}
            onViewableItemsChanged={onViewable}
            viewabilityConfig={{ itemVisiblePercentThreshold: 60 }}
            windowSize={3}
            initialNumToRender={2}
          />
        )}
        <View style={styles.rail} pointerEvents="none">
          {items.map((it, i) => (
            <View key={i} style={[styles.railDot, i === index && styles.railOn, it.kind !== 'task' && { backgroundColor: color.emberLine }]} />
          ))}
        </View>
      </View>
    </SafeAreaView>
  );
}

/** Announces when the top recommendation changes, and why. */
function useRerankNotice(r: Ranking): string | null {
  const topId = r.ranked[0]?.task.id;
  const cap = r.capacity.value;
  const prev = useRef({ topId, cap });
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    const p = prev.current;
    prev.current = { topId, cap };
    if (!topId || !p.topId || p.topId === topId) return;
    const title = r.ranked[0]!.task.title;
    setMsg(Math.abs(p.cap - cap) >= 5
      ? `Capacity ${p.cap} → ${cap}. “${title}” moved to the top.`
      : `“${title}” is now the best use of the next ${formatDuration(r.window?.minutes ?? 60)}.`);
    const t = setTimeout(() => setMsg(null), 7000);
    return () => clearTimeout(t);
  }, [topId, cap]); // eslint-disable-line react-hooks/exhaustive-deps
  return msg;
}

function Checkpoint({ top, rest, onReveal }: { top: RankedTask; rest: number; onReveal: () => void }) {
  return (
    <View style={styles.meta}>
      <T v="eyebrow" c={color.textSecondary}>Checkpoint</T>
      <T v="title">You’ve seen five options.</T>
      <T v="callout" c={color.textSecondary}>
        More scrolling rarely makes the choice easier. The strongest option right now is still{' '}
        <T v="callout">“{top.task.title}”</T>. Pick it, change your inputs, or step away on purpose.
      </T>
      <View style={{ marginTop: 'auto', gap: 8 }}>
        <Button label={`Start the top pick · ${formatDuration(top.task.estimateMin)}`} icon="play" onPress={() => router.push(`/focus/${top.task.id}`)} />
        <Button kind="secondary" label="Adjust energy and constraints" onPress={() => router.push('/settings')} />
        <Button kind="ghost" label={`Show the remaining ${rest} tasks`} onPress={onReveal} />
      </View>
    </View>
  );
}

function EndCard({ ranking, onTop }: { ranking: Ranking; onTop: () => void }) {
  const tz = useStore(s => s.settings.timeZone);
  const empty = ranking.ranked.length === 0;
  return (
    <View style={styles.meta}>
      <T v="eyebrow" c={color.textSecondary}>{empty ? 'Queue clear' : 'End of queue'}</T>
      <T v="title">{empty ? 'Nothing left that fits right now.' : 'That’s everything you can act on.'}</T>
      {ranking.blocked.length > 0 && (
        <View style={{ gap: 6 }}>
          <T v="eyebrow" c={color.textTertiary}>Waiting on dependencies</T>
          {ranking.blocked.map(b => (
            <T key={b.task.id} v="callout" c={color.textSecondary}>{b.task.title} · after “{b.blockers[0]!.title}”</T>
          ))}
        </View>
      )}
      {ranking.deferred.length > 0 && (
        <View style={{ gap: 6 }}>
          <T v="eyebrow" c={color.textTertiary}>Moved later</T>
          {ranking.deferred.map(d => <T key={d.task.id} v="callout" c={color.textSecondary}>{d.task.title} · {formatHM(d.until, tz)}</T>)}
        </View>
      )}
      <View style={{ marginTop: 'auto', gap: 8 }}>
        {!empty && <Button kind="secondary" label="Back to the top pick" onPress={onTop} />}
        <Button kind="secondary" label="Capture something new" onPress={() => router.push('/capture')} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20, paddingTop: 6 },
  ready: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44 },
  avail: { flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 20, marginTop: 10 },
  shift: { flexDirection: 'row', alignItems: 'center', gap: 9, marginHorizontal: 16, marginTop: 8, padding: 10, borderRadius: radius.md, backgroundColor: color.sageDim, borderWidth: 1, borderColor: color.sageLine },
  stage: { flex: 1, marginTop: 8 },
  hint: { position: 'absolute', bottom: 8, left: 0, right: 0, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 6 },
  rail: { position: 'absolute', right: 4, top: 0, bottom: 0, justifyContent: 'center', gap: 5 },
  railDot: { width: 3, height: 3, borderRadius: 2, backgroundColor: color.textTertiary },
  railOn: { height: 14, backgroundColor: color.text },
  meta: { flex: 1, backgroundColor: paper.color.surfaceGlass, borderRadius: paper.radius.xl, borderWidth: 1, borderColor: paper.color.surfaceChip, padding: 20, gap: 14 },
  headRight: { flexDirection: 'row', alignItems: 'center', gap: 4 },
});

