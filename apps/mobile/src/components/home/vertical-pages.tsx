import { useCallback, useMemo, useRef } from 'react';
import { StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import Animated, { useAnimatedScrollHandler, type SharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { useShallow } from 'zustand/react/shallow';
import { MONTH_NAMES, WEEKDAY_SHORT, addDays, formatDuration, formatHM, startOfDay, toWall } from '@parabolic/shared';
import { dailySeries, proposeMove, slotsFor } from '@parabolic/scheduler';
import { GlowBackground } from './glow-background';
import { Press } from '@/components/press';
import { Icon } from '@/design/primitives';
import { haptic } from '@/design/motion';
import { paper } from '@/design/paper-tokens';
import { useDayPlan, useEngineInput, useRanking } from '@/state/engine';
import { buildDayItems } from '@/state/timeline';
import { todayAgenda, yesterdayReview, type AgendaRow } from '@/state/vertical-home';
import { useStore } from '@/state/store';
import { useWeather } from '@/state/weather';
import { rainToday, rainWindows } from '@/weather/rain';

/** Whether a page's own scroll is at its top or bottom edge, so the vertical pager knows when a drag is the pager's. 1 = at the edge. */
export interface Edge { top: SharedValue<number>; bottom: SharedValue<number> }

/** Keeps `edge` up to date for a scroll view: from its layout and content size, and from scrolling. */
export function useEdgeScroll(edge: Edge, y?: SharedValue<number>) {
  const size = useRef({ content: 0, layout: 0 });
  const sync = useCallback((offset: number) => {
    edge.top.set(offset <= 1 ? 1 : 0);
    edge.bottom.set(offset + size.current.layout >= size.current.content - 1 ? 1 : 0);
  }, [edge]);
  const onScroll = useAnimatedScrollHandler(e => {
    y?.set(e.contentOffset.y);
    edge.top.set(e.contentOffset.y <= 1 ? 1 : 0);
    edge.bottom.set(e.contentOffset.y + e.layoutMeasurement.height >= e.contentSize.height - 1 ? 1 : 0);
  });
  return {
    onScroll,
    onLayout: (e: LayoutChangeEvent) => { size.current.layout = e.nativeEvent.layout.height; sync(0); },
    onContentSizeChange: (_w: number, h: number) => { size.current.content = h; sync(0); },
  };
}

const C = paper.color;

/** Swipe up from Home: the rest of today as one list, with the free time between items and any rain. */
export function TodayPage({ edge }: { edge: Edge }) {
  const insets = useSafeAreaInsets();
  const { now, tz, tasks, events, sessions } = useStore(useShallow(s => ({ now: s.now, tz: s.settings.timeZone, tasks: s.tasks, events: s.events, sessions: s.sessions })));
  const forecast = useWeather(s => s.forecast);
  const d0 = startOfDay(now, tz);
  const plan = useDayPlan(d0);
  const ranking = useRanking();
  const items = useMemo(() => buildDayItems({ plan, tasks, events, sessions, now, d0, d1: addDays(d0, 1, tz) }), [plan, tasks, events, sessions, now, d0, tz]);
  const rain = useMemo(() => (forecast ? rainToday(rainWindows(forecast.hours), now, tz) : null), [forecast, now, tz]);
  const rows = useMemo(() => todayAgenda({ now, items, rain }), [now, items, rain]);
  const scroll = useEdgeScroll(edge);
  const plannedMin = rows.reduce((n, r) => (r.kind === 'item' && !r.item.fixed ? n + (r.item.end - r.item.start) / 60_000 : n), 0);
  const win = ranking.window;
  const open = win && !win.later && !win.tomorrow ? ` · ${formatDuration(win.minutes)} open${win.until ? ` before ${win.until}` : ''}` : '';
  const empty = rows.every(r => r.kind === 'now');

  return (
    <View style={styles.page}>
      <GlowBackground tone="morning" />
      <Animated.ScrollView {...scroll} scrollEventThrottle={16} showsVerticalScrollIndicator={false} contentContainerStyle={[styles.body, { paddingTop: insets.top + 14 }]}>
        <View style={styles.grabber} />
        <Text style={styles.title} accessibilityRole="header">The rest of today</Text>
        <Text style={styles.sub}>{plannedMin > 0 ? `${formatDuration(Math.round(plannedMin))} planned${open}` : `Nothing planned${open}`}</Text>
        <View style={{ marginTop: 18 }}>
          {rows.map((r, i) => <AgendaLine key={i} row={r} tz={tz} last={i === rows.length - 1} />)}
        </View>
        {empty && <Text style={[styles.sub, { marginTop: 12 }]}>Nothing else is planned today. Capture something, or take the rest of the day.</Text>}
      </Animated.ScrollView>
    </View>
  );
}

function AgendaLine({ row, tz, last }: { row: AgendaRow; tz: string; last: boolean }) {
  const rail = <View style={[styles.line, last && { bottom: '60%' }]} />;
  if (row.kind === 'now') {
    return (
      <View style={styles.row}>
        <Text style={[styles.time, { color: C.accentCyan, fontWeight: '800' }]}>{formatHM(row.at, tz)}</Text>
        <View style={styles.railCol}>{rail}<View style={styles.nowDot} /></View>
        <Text style={[styles.cardTitle, { color: C.accentCyan, paddingTop: 2 }]}>Now</Text>
      </View>
    );
  }
  if (row.kind === 'gap') {
    return (
      <View style={styles.row}>
        <View style={{ width: 46 }} />
        <View style={styles.railCol}>{rail}</View>
        <View style={styles.gap}><View style={styles.gapRule} /><Text style={styles.gapText}>{formatDuration(row.minutes)} free</Text></View>
      </View>
    );
  }
  if (row.kind === 'rain') {
    return (
      <View style={styles.row}>
        <Text style={[styles.time, { color: C.accentIndigo, fontWeight: '700' }]}>{formatHM(row.start, tz)}</Text>
        <View style={styles.railCol}>{rail}<View style={[styles.dot, { backgroundColor: C.accentIndigo }]} /></View>
        <View style={{ flex: 1, paddingVertical: 4, paddingBottom: 14 }} accessible accessibilityLabel={row.raining ? `It is raining until ${formatHM(row.end, tz)}. Take an umbrella.` : `Rain from ${formatHM(row.start, tz)} to ${formatHM(row.end, tz)}. Take an umbrella.`}>
          <Text style={[styles.cardTitle, { color: C.accentIndigo }]}>{row.raining ? `Raining until ${formatHM(row.end, tz)}` : `Rain from ${formatHM(row.start, tz)} to ${formatHM(row.end, tz)}`}</Text>
          <Text style={styles.cardNote}>Take an umbrella when you leave.</Text>
        </View>
      </View>
    );
  }
  const it = row.item;
  const fixed = it.fixed;
  const open = () => {
    haptic.tap();
    if (it.taskId) router.push(`/task/${it.taskId}`);
    else if (it.eventId && it.editable) router.push({ pathname: '/event', params: { id: it.eventId } });
    else if (it.eventId) useStore.getState().showToast('From your calendar. Change it there.');
  };
  const dotColor = it.tone === 'physical' ? C.accentYellow : C.path;
  return (
    <View style={styles.row}>
      <Text style={styles.time}>{formatHM(it.start, tz)}</Text>
      <View style={styles.railCol}>
        {rail}
        <View style={[styles.dot, fixed ? styles.dotFixed : { backgroundColor: dotColor }]} />
      </View>
      <Press to={0.97} accessibilityRole="button" accessibilityLabel={`${it.title}, ${formatHM(it.start, tz)}. ${row.note}.`} onPress={open}
        style={[styles.card, fixed ? styles.cardFixed : it.tone === 'physical' ? { backgroundColor: C.tileNeeds } : { backgroundColor: C.tileAdded }]}>
        <Text style={styles.cardTitle} numberOfLines={2}>{it.title}</Text>
        <Text style={styles.cardNote}>{row.note}</Text>
      </Press>
    </View>
  );
}

/** Swipe down from Home: what yesterday held, and what carries into today. No score, no streak. */
export function YesterdayPage({ edge }: { edge: Edge }) {
  const insets = useSafeAreaInsets();
  const input = useEngineInput();
  const { now, tz, tasks, sessions, recs, samples, adapt, decide, toast } = useStore(useShallow(s => ({
    now: s.now, tz: s.settings.timeZone, tasks: s.tasks, sessions: s.sessions, recs: s.recommendations, samples: s.samples, adapt: s.settings.adaptToHealth,
    decide: s.decideRecommendation, toast: s.showToast,
  })));
  const scroll = useEdgeScroll(edge);
  const sleep = adapt ? dailySeries(samples, 'sleep_duration', tz, now, 2)[0] : undefined;
  const r = useMemo(() => yesterdayReview({ now, tz, tasks, sessions, recs, sleepMin: sleep }), [now, tz, tasks, sessions, recs, sleep]);
  const day = toWall(addDays(startOfDay(now, tz), -1, tz), tz);
  const carried = r.notFinished.slice(0, 2).map(n => {
    const slot = slotsFor(n.id, input, 1)[0];
    return { ...n, slot, rec: slot ? proposeMove(n.id, slot, input) : null };
  });
  const quiet = !r.done.length && !r.moved.length && !r.notFinished.length && r.focusMin === 0;
  const sentence = r.sleepMin != null && r.focusMin > 0 ? [
    { t: 'You slept ' }, { t: formatDuration(Math.round(r.sleepMin)), s: true }, { t: ' and focused for ' }, { t: formatDuration(r.focusMin), s: true }, { t: '.' },
  ] : r.focusMin > 0 ? [{ t: 'You focused for ' }, { t: formatDuration(r.focusMin), s: true }, { t: '.' }]
    : r.sleepMin != null ? [{ t: 'You slept ' }, { t: formatDuration(Math.round(r.sleepMin)), s: true }, { t: '.' }] : null;

  return (
    <View style={styles.page}>
      <GlowBackground tone="evening" />
      <Animated.ScrollView {...scroll} scrollEventThrottle={16} showsVerticalScrollIndicator={false} contentContainerStyle={[styles.body, { paddingTop: insets.top + 14 }]}>
        <View style={styles.grabber} />
        <Text style={styles.title} accessibilityRole="header">Yesterday</Text>
        <Text style={styles.sub}>{WEEKDAY_SHORT[day.weekday]} {day.day} {MONTH_NAMES[day.month - 1]}{r.done.length ? ` · ${r.done.length} ${r.done.length === 1 ? 'task' : 'tasks'} done` : ''}</Text>

        {sentence && <Text style={styles.sentence}>{sentence.map((p, i) => <Text key={i} style={p.s && styles.strong}>{p.t}</Text>)}</Text>}
        {quiet && <Text style={styles.sentence}>Nothing was recorded yesterday.</Text>}

        <View style={{ gap: 14, marginTop: 6 }}>
          {r.done.length > 0 && <Summary icon="check" bg={C.tileAdded} fg={C.path} label="Done" text={r.done.map(d => d.title).join(', ')} />}
          {r.moved.length > 0 && <Summary icon="right" bg={C.tileMoved} fg={C.accentIndigo} label="Moved" text={r.moved.map(m => `${m.title} to ${m.to}, you approved it`).join('. ')} />}
          {r.notFinished.length > 0 && <Summary icon="clock" bg={C.tileNeeds} fg={C.accentYellow} label="Not finished" text={r.notFinished.map(n => `${n.title}, ${n.left}`).join('. ')} />}
        </View>

        {carried.length > 0 && (
          <View style={{ marginTop: 18 }}>
            <Text style={styles.h}>Carried into today</Text>
            {carried.map(c => (
              <View key={c.id} style={{ gap: 10, marginBottom: 16 }}>
                <View style={[styles.card, { backgroundColor: C.tileAdded }]}>
                  <Text style={styles.cardTitle}>{c.title}</Text>
                  <Text style={styles.cardNote}>{c.left === 'not started' ? 'Not started' : c.left}. {c.slot ? `Proposed for ${formatHM(c.slot.start, tz)}.` : 'No opening is left today.'}</Text>
                </View>
                <View style={styles.actions}>
                  {c.rec && c.slot && (
                    <Press to={0.94} accessibilityRole="button" accessibilityLabel={`Keep ${formatHM(c.slot.start, tz)} for ${c.title}`} style={styles.keep}
                      onPress={() => {
                        try {
                          decide(c.rec!, 'approved');
                          haptic.success();
                          toast(`${c.title} at ${formatHM(c.slot!.start, tz)}. Fixed events untouched.`, () => decide({ ...c.rec!, decision: 'approved' }, 'undone'));
                        } catch (e) {
                          haptic.warn();
                          toast(e instanceof Error ? e.message : 'That time no longer fits.');
                        }
                      }}>
                      <Text style={styles.keepText}>Keep {formatHM(c.slot.start, tz)}</Text>
                    </Press>
                  )}
                  <Press to={0.94} accessibilityRole="button" accessibilityLabel={`Pick another time for ${c.title}`} style={styles.chip}
                    onPress={() => { haptic.tap(); router.push(`/task/${c.id}?later=1`); }}>
                    <Text style={styles.chipText}>Pick another time</Text>
                  </Press>
                </View>
              </View>
            ))}
          </View>
        )}
      </Animated.ScrollView>
    </View>
  );
}

function Summary({ icon, bg, fg, label, text }: { icon: string; bg: string; fg: string; label: string; text: string }) {
  return (
    <View style={styles.sumRow} accessible accessibilityLabel={`${label}: ${text}`}>
      <View style={[styles.tile, { backgroundColor: bg }]}><Icon n={icon} s={20} c={fg} w={2} /></View>
      <Text style={styles.sumText}><Text style={styles.strong}>{label} </Text>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: paper.color.bg, overflow: 'hidden' },
  body: { paddingHorizontal: paper.space.lg, paddingBottom: 130 },
  grabber: { alignSelf: 'center', width: 36, height: 4, borderRadius: 2, backgroundColor: C.grabber, marginTop: -6, marginBottom: 14 },
  title: { color: C.textPrimary, ...paper.type.headline },
  sub: { color: C.textSecondary, fontSize: 15, lineHeight: 20, marginTop: 2 },
  sentence: { color: C.textSecondary, fontSize: 22, lineHeight: 30, marginTop: 18, marginBottom: 12, letterSpacing: -0.3 },
  strong: { color: C.textPrimary, fontWeight: '700' },
  h: { color: C.textPrimary, fontSize: 18, lineHeight: 24, fontWeight: '700', paddingBottom: 10 },
  row: { flexDirection: 'row', minHeight: 40 },
  time: { width: 46, paddingTop: 12, color: C.textSecondary, fontSize: 15, lineHeight: 18, fontVariant: ['tabular-nums'] },
  railCol: { width: 28 },
  line: { position: 'absolute', left: 13, top: 0, bottom: 0, width: 2, backgroundColor: C.dotInactive },
  dot: { position: 'absolute', left: 8, top: 16, width: 12, height: 12, borderRadius: 6 },
  dotFixed: { backgroundColor: C.bg, borderWidth: 2, borderColor: C.eventOutline },
  nowDot: { position: 'absolute', left: 4, top: 7, width: 20, height: 20, borderRadius: 10, backgroundColor: C.accentCyan, borderWidth: 5, borderColor: C.intelFill },
  card: { flex: 1, borderRadius: 16, paddingVertical: 12, paddingHorizontal: 14, marginTop: 4, marginBottom: 8, gap: 2, justifyContent: 'center', minHeight: 64 },
  cardFixed: { borderWidth: 1.5, borderColor: C.eventOutline },
  cardTitle: { color: C.textPrimary, fontSize: 17, lineHeight: 21, fontWeight: '700' },
  cardNote: { color: C.textSecondary, fontSize: 15, lineHeight: 20 },
  gap: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 36 },
  gapRule: { width: 18, height: 1, backgroundColor: C.eventOutline },
  gapText: { color: C.textTertiary, fontSize: 14 },
  sumRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  tile: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  sumText: { flex: 1, color: C.textSecondary, fontSize: 17, lineHeight: 22 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  keep: { height: 44, paddingHorizontal: 20, borderRadius: 22, backgroundColor: C.fabFill, alignItems: 'center', justifyContent: 'center' },
  keepText: { color: C.bg, fontSize: 15, fontWeight: '700' },
  chip: { minHeight: 44, paddingHorizontal: 18, borderRadius: 22, backgroundColor: C.surfaceChip, alignItems: 'center', justifyContent: 'center' },
  chipText: { color: C.textPrimary, fontSize: 15, fontWeight: '700' },
});
