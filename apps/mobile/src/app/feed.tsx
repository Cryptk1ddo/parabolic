import { useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, FadeOut, LinearTransition, ReduceMotion } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { useShallow } from 'zustand/react/shallow';
import { formatDuration, formatHM } from '@parabolic/shared';
import type { FactorKey, Ranking } from '@parabolic/scheduler';
import { BackHeader } from '@/components/back-header';
import { GlowBackground } from '@/components/home/glow-background';
import { PAGE } from '@/components/pages';
import { Press } from '@/components/press';
import { Icon, IconButton, Ring } from '@/design/primitives';
import { haptic } from '@/design/motion';
import { paper } from '@/design/paper-tokens';
import { color } from '@/design/tokens';
import { usePendingAdjustments, useRanking } from '@/state/engine';
import { VISIBLE_AFTER, pendingTitle, rowNote, whyLines } from '@/state/next-actions';
import { useStore } from '@/state/store';

const DOT: Record<FactorKey, string> = {
  energy_match: paper.color.path, time_fit: paper.color.accentCyan, urgency: paper.color.accentYellow, strategic: paper.color.accentViolet,
  unblocks: paper.color.accentIndigo, completion: paper.color.path, switching: paper.color.textTertiary,
};
const layout = LinearTransition.springify().damping(26).stiffness(260).reduceMotion(ReduceMotion.System);

/**
 * Next actions: one thing to do now with the reason on request, a short ranked list after it, and anything that
 * needs an approval last. The old card feed is gone; its five-option checkpoint is kept as the cut after the list.
 */
export default function FeedScreen() {
  const ranking = useRanking();
  const pending = usePendingAdjustments();
  const { now, settings, projects, tasks } = useStore(useShallow(s => ({ now: s.now, settings: s.settings, projects: s.projects, tasks: s.tasks })));
  const { complete, skip, snooze, decide, toast, requestPage } = useStore(useShallow(s => ({
    complete: s.complete, skip: s.skip, snooze: s.snooze, decide: s.decideRecommendation, toast: s.showToast, requestPage: s.requestPage,
  })));
  const tz = settings.timeZone;
  const [why, setWhy] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const shift = useRerankNotice(ranking);

  const ctx = useMemo(() => ({ now, tz, window: ranking.window, capacity: ranking.capacity, projectName: (id: string) => projects.find(p => p.id === id)?.name }), [now, tz, ranking.window, ranking.capacity, projects]);
  const top = ranking.ranked[0];
  const rest = ranking.ranked.slice(1);
  const shown = showAll ? rest : rest.slice(0, VISIBLE_AFTER);
  const lines = useMemo(() => (top ? whyLines(top, ctx) : []), [top, ctx]);

  const win = ranking.window;
  const avail = !win ? 'No opening left in the next two days'
    : win.current ? `In ${win.current.title} until ${formatHM(win.current.end, tz)} · then ${formatDuration(win.minutes)} free`
      : win.tomorrow ? `Today is full · next opening tomorrow ${formatHM(win.start, tz)}`
        : win.later ? `Next opening ${formatHM(win.start, tz)} · ${formatDuration(win.minutes)}`
          : `${formatDuration(win.minutes)} free${win.until ? ` · until ${win.until} at ${formatHM(win.end, tz)}` : ''}`;

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <GlowBackground />
      <View style={styles.bar}>
        <BackHeader />
        <View style={styles.barRight}>
          <IconButton icon="plus" label="Capture a task" tint={color.text} onPress={() => router.push('/capture')} />
          <Press to={0.94} accessibilityRole="button" accessibilityLabel={`Estimated capacity ${ranking.capacity.value}, ${ranking.capacity.label}. Open insights.`}
            onPress={() => { haptic.tap(); requestPage(PAGE.insights); router.back(); }} style={styles.ready}>
            <Ring value={ranking.capacity.value} />
          </Press>
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        <Text style={styles.title} accessibilityRole="header">Next actions</Text>
        <Text style={styles.avail} numberOfLines={2}>{avail}</Text>
        {shift && (
          <Animated.View entering={FadeIn} exiting={FadeOut} layout={layout} style={styles.shift} accessibilityLiveRegion="polite">
            <Icon n="layers" s={14} c={paper.color.accentCyan} />
            <Text style={styles.shiftText}>{shift}</Text>
          </Animated.View>
        )}

        {top ? (
          <Animated.View layout={layout} style={{ gap: 12 }}>
            <Press to={0.98} accessibilityRole="button" accessibilityLabel={`${top.task.title}. Open details.`} onPress={() => { haptic.tap(); router.push(`/task/${top.task.id}`); }}>
              <Text style={styles.hero}>{top.task.title}</Text>
            </Press>
            <Text style={styles.reason}>{top.reason}</Text>
            <View style={styles.actions}>
              <Press to={0.94} accessibilityRole="button" accessibilityLabel={`Start ${top.task.title}`} onPress={() => { haptic.tap(); router.push(`/focus/${top.task.id}`); }} style={styles.start}>
                <Text style={styles.startText}>Start</Text>
              </Press>
              <Press to={0.94} accessibilityRole="button" accessibilityState={{ expanded: why }} accessibilityLabel="Why this, why now?" onPress={() => { haptic.tick(); setWhy(w => !w); }} style={[styles.whyBtn, why && styles.whyOn]}>
                <Text style={styles.whyText}>Why this, why now?</Text>
              </Press>
            </View>

            {why && (
              <Animated.View entering={FadeIn.duration(160)} exiting={FadeOut.duration(100)} style={{ gap: 0 }}>
                <Text style={styles.h}>Why {top.task.title} is first</Text>
                {lines.map((l, i) => (
                  <View key={l.key} style={[styles.whyRow, i === lines.length - 1 && styles.last]}>
                    <View style={[styles.dot, { backgroundColor: DOT[l.key] }]} />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.whyTitle}>{l.title}</Text>
                      <Text style={styles.sub}>{l.detail}</Text>
                    </View>
                  </View>
                ))}
                <View style={styles.actions}>
                  <Press to={0.94} accessibilityRole="button" accessibilityLabel="Mark done" onPress={() => { haptic.success(); complete(top.task.id); toast(`Done: ${top.task.title}.`); setWhy(false); }} style={styles.chip}><Text style={styles.chipText}>Done</Text></Press>
                  <Press to={0.94} accessibilityRole="button" accessibilityLabel="Not now, ask again in an hour" onPress={() => { haptic.tick(); snooze(top.task.id, 60); toast('Back in an hour.'); setWhy(false); }} style={styles.chip}><Text style={styles.chipText}>Not now</Text></Press>
                  <Press to={0.94} accessibilityRole="button" accessibilityLabel="Show the next one" onPress={() => { haptic.tick(); skip(top.task.id); setWhy(false); }} style={styles.chip}><Text style={styles.chipText}>Show the next one</Text></Press>
                </View>
                <Text style={styles.foot}>Ranking uses energy fit, deadline and effort. Nothing changes your plan until you approve it.</Text>
              </Animated.View>
            )}
          </Animated.View>
        ) : (
          <View style={{ gap: 10 }}>
            <Text style={styles.hero}>Nothing left that fits right now.</Text>
            <Text style={styles.reason}>Everything open is waiting on something, or has been moved later. Capture something new, or take the break.</Text>
          </View>
        )}

        {shown.length > 0 && (
          <Animated.View layout={layout}>
            <Text style={styles.h}>After that</Text>
            {shown.map((r, i) => (
              <Press key={r.task.id} to={0.98} accessibilityRole="button" accessibilityLabel={`${i + 2}. ${r.task.title}. ${rowNote(r, ctx)}. ${formatDuration(r.task.estimateMin)}. Open details.`}
                onPress={() => { haptic.tap(); router.push(`/task/${r.task.id}`); }} style={[styles.row, i === shown.length - 1 && !(!showAll && rest.length > VISIBLE_AFTER) && styles.last]}>
                <Text style={styles.rank}>{i + 2}</Text>
                <View style={{ flex: 1 }}>
                  <Text style={styles.rowTitle} numberOfLines={1}>{r.task.title}</Text>
                  <Text style={styles.sub} numberOfLines={1}>{rowNote(r, ctx)}</Text>
                </View>
                <Text style={styles.rowMeta}>{formatDuration(r.task.estimateMin)}</Text>
              </Press>
            ))}
            {!showAll && rest.length > VISIBLE_AFTER && (
              <View style={styles.cut}>
                <Text style={styles.sub}>These are the five strongest. Showing more rarely makes the choice easier.</Text>
                <Press to={0.94} accessibilityRole="button" accessibilityLabel={`Show the remaining ${rest.length - VISIBLE_AFTER} tasks`} onPress={() => { haptic.tick(); setShowAll(true); }} style={styles.more}>
                  <Text style={styles.chipText}>Show the remaining {rest.length - VISIBLE_AFTER}</Text>
                </Press>
              </View>
            )}
          </Animated.View>
        )}

        {pending.length > 0 && (
          <Animated.View layout={layout}>
            <Text style={styles.h}>Waiting for you</Text>
            {pending.map(rec => (
              <View key={rec.id} style={styles.wait}>
                <View style={styles.tile}><Icon n="right" s={20} c={paper.color.accentYellow} w={2} /></View>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={styles.rowTitle}>{pendingTitle(rec, tasks, now, tz)}</Text>
                  <Text style={styles.sub}>{rec.reason}</Text>
                  <View style={[styles.actions, { marginTop: 8 }]}>
                    <Press to={0.94} accessibilityRole="button" accessibilityLabel={`Approve: ${pendingTitle(rec, tasks, now, tz)}`}
                      onPress={() => {
                        try {
                          decide(rec, 'approved');
                          haptic.success();
                          toast(`${pendingTitle(rec, tasks, now, tz)}. Fixed events untouched.`, () => decide({ ...rec, decision: 'approved' }, 'undone'));
                        } catch (e) {
                          haptic.warn();
                          toast(e instanceof Error ? e.message : 'That move no longer fits.');
                        }
                      }} style={styles.approve}>
                      <Text style={styles.approveText}>Approve</Text>
                    </Press>
                    <Press to={0.94} accessibilityRole="button" accessibilityLabel={`Not now: ${pendingTitle(rec, tasks, now, tz)}`}
                      onPress={() => { haptic.tick(); decide(rec, 'dismissed'); }} style={styles.chip}>
                      <Text style={styles.chipText}>Not now</Text>
                    </Press>
                  </View>
                </View>
              </View>
            ))}
          </Animated.View>
        )}

        {(ranking.blocked.length > 0 || ranking.deferred.length > 0) && (
          <Animated.View layout={layout} style={{ gap: 6 }}>
            <Text style={styles.h}>Not available right now</Text>
            {ranking.blocked.map(b => <Text key={b.task.id} style={styles.sub}>{b.task.title} · after “{b.blockers[0]!.title}”</Text>)}
            {ranking.deferred.map(d => <Text key={d.task.id} style={styles.sub}>{d.task.title} · back at {formatHM(d.until, tz)}</Text>)}
          </Animated.View>
        )}
      </ScrollView>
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
    const text = Math.abs(p.cap - cap) >= 5
      ? `Capacity ${p.cap} → ${cap}. “${title}” moved to the top.`
      : `“${title}” is now the best use of the next ${formatDuration(r.window?.minutes ?? 60)}.`;
    const show = setTimeout(() => setMsg(text), 0);
    const hide = setTimeout(() => setMsg(null), 7000);
    return () => { clearTimeout(show); clearTimeout(hide); };
  }, [topId, cap]); // eslint-disable-line react-hooks/exhaustive-deps
  return msg;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: paper.color.bg },
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingRight: 16 },
  barRight: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  ready: { minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center' },
  body: { paddingHorizontal: paper.space.lg, paddingBottom: 48, gap: 20 },
  title: { color: paper.color.textPrimary, ...paper.type.headline },
  avail: { color: paper.color.textSecondary, fontSize: 14, lineHeight: 19, marginTop: -14 },
  shift: { flexDirection: 'row', alignItems: 'center', gap: 9, padding: 10, borderRadius: paper.radius.md, backgroundColor: paper.color.intelFill, borderWidth: 1, borderColor: paper.color.intelLine },
  shiftText: { flex: 1, color: paper.color.textPrimary, fontSize: 13, lineHeight: 17 },
  hero: { color: paper.color.textPrimary, fontSize: 38, lineHeight: 42, fontWeight: '800', letterSpacing: -1.2 },
  reason: { color: paper.color.textSecondary, fontSize: 17, lineHeight: 24 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  start: { height: 48, paddingHorizontal: 26, borderRadius: 24, backgroundColor: paper.color.fabFill, alignItems: 'center', justifyContent: 'center' },
  startText: { color: paper.color.bg, fontSize: 16, fontWeight: '700' },
  whyBtn: { height: 48, paddingHorizontal: 22, borderRadius: 24, backgroundColor: paper.color.surfaceChip, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'transparent' },
  whyOn: { backgroundColor: paper.color.intelFill, borderColor: paper.color.intelLine },
  whyText: { color: paper.color.textPrimary, fontSize: 16, fontWeight: '700' },
  h: { color: paper.color.textPrimary, fontSize: 18, lineHeight: 24, fontWeight: '700', paddingBottom: 6 },
  whyRow: { flexDirection: 'row', gap: 14, paddingVertical: 13, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: paper.color.surfaceChip },
  last: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: paper.color.surfaceChip },
  dot: { width: 8, height: 8, borderRadius: 4, marginTop: 7 },
  whyTitle: { color: paper.color.textPrimary, fontSize: 16, lineHeight: 21, fontWeight: '700' },
  sub: { color: paper.color.textSecondary, fontSize: 14, lineHeight: 19 },
  chip: { minHeight: 44, paddingHorizontal: 18, borderRadius: 22, backgroundColor: paper.color.surfaceChip, alignItems: 'center', justifyContent: 'center' },
  chipText: { color: paper.color.textPrimary, fontSize: 15, fontWeight: '700' },
  foot: { color: paper.color.textTertiary, fontSize: 13, lineHeight: 18, marginTop: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 62, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: paper.color.surfaceChip },
  rank: { width: 20, color: paper.color.textTertiary, fontSize: 17, fontVariant: ['tabular-nums'] },
  rowTitle: { color: paper.color.textPrimary, fontSize: 17, lineHeight: 22, fontWeight: '700' },
  rowMeta: { color: paper.color.textSecondary, fontSize: 15, fontVariant: ['tabular-nums'] },
  cut: { gap: 10, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: paper.color.surfaceChip, alignItems: 'flex-start' },
  more: { minHeight: 44, paddingHorizontal: 18, borderRadius: 22, backgroundColor: paper.color.surfaceChip, alignItems: 'center', justifyContent: 'center' },
  wait: { flexDirection: 'row', gap: 14, paddingVertical: 12 },
  tile: { width: 44, height: 44, borderRadius: 14, backgroundColor: paper.color.tileNeeds, alignItems: 'center', justifyContent: 'center' },
  approve: { height: 44, paddingHorizontal: 20, borderRadius: 22, backgroundColor: paper.color.accentCyan, alignItems: 'center', justifyContent: 'center' },
  approveText: { color: paper.color.bg, fontSize: 15, fontWeight: '800' },
});
