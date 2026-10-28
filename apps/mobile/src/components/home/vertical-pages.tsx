import { useCallback, useMemo, useRef } from 'react';
import { StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import Animated, { useAnimatedScrollHandler, type SharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { useShallow } from 'zustand/react/shallow';
import { addDays, formatDuration, formatHM, startOfDay } from '@parabolic/shared';
import { dailySeries, proposeMove, slotsFor } from '@parabolic/scheduler';
import { GlowBackground } from './glow-background';
import { Press } from '@/components/press';
import { home } from '@/design/home-tokens';
import { Icon } from '@/design/primitives';
import { haptic } from '@/design/motion';
import { paper } from '@/design/paper-tokens';
import { useDayPlan, useEngineInput, useRanking } from '@/state/engine';
import { buildDayItems } from '@/state/timeline';
import { todayAgenda, yesterdayReview, type AgendaRow } from '@/state/vertical-home';
import { useStore } from '@/state/store';
import { useWeather } from '@/state/weather';
import { rainToday, rainWindows, umbrellaText } from '@/weather/rain';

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

type Part = { t: string; s?: boolean };

/** The big sentence at the top, in the Home greeting's voice: light words, heavy figures. */
function Sentence({ parts }: { parts: Part[] }) {
  return <Text style={styles.sentence}>{parts.map((p, i) => <Text key={i} style={p.s && styles.strong}>{p.t}</Text>)}</Text>;
}

/** An icon tile and a line of text, as in Home's activity stack. */
function TileRow({ icon, bg, fg, label, children, onPress, note }: { icon: string; bg: string; fg: string; label: string; children: React.ReactNode; onPress?: () => void; note?: React.ReactNode }) {
  const body = (
    <>
      <View style={[styles.tile, { backgroundColor: bg }]}><Icon n={icon} s={22} c={fg} w={1.8} /></View>
      <Text style={styles.rowText}>{children}</Text>
    </>
  );
  return (
    <View style={{ gap: 14 }}>
      {onPress
        ? <Press to={0.98} accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={styles.row}>{body}</Press>
        : <View style={styles.row} accessible accessibilityLabel={label}>{body}</View>}
      {note}
    </View>
  );
}

const B = ({ children }: { children: React.ReactNode }) => <Text style={styles.strong}>{children}</Text>;

/** Swipe up from Home: the rest of today, written the way Home writes its greeting. */
export function TodayPage({ edge }: { edge: Edge }) {
  const insets = useSafeAreaInsets();
  const { now, tz, tasks, events, sessions } = useStore(useShallow(s => ({ now: s.now, tz: s.settings.timeZone, tasks: s.tasks, events: s.events, sessions: s.sessions })));
  const forecast = useWeather(s => s.forecast);
  const d0 = startOfDay(now, tz);
  const plan = useDayPlan(d0);
  const ranking = useRanking();
  const items = useMemo(() => buildDayItems({ plan, tasks, events, sessions, now, d0, d1: addDays(d0, 1, tz) }), [plan, tasks, events, sessions, now, d0, tz]);
  const rain = useMemo(() => (forecast ? rainToday(rainWindows(forecast.hours), now, tz) : null), [forecast, now, tz]);
  const rows = useMemo(() => todayAgenda({ now, items, rain }).filter(r => r.kind !== 'now'), [now, items, rain]);
  const scroll = useEdgeScroll(edge);
  const count = rows.filter(r => r.kind === 'item').length;
  const workMin = rows.reduce((n, r) => (r.kind === 'item' && !r.item.fixed ? n + (r.item.end - r.item.start) / 60_000 : n), 0);
  const win = ranking.window;
  const openText = win && !win.later && !win.tomorrow ? `${formatDuration(win.minutes)}` : null;
  const parts: Part[] = count === 0
    ? [{ t: 'The rest of today. Nothing else is planned.' }]
    : [
      { t: 'The rest of today. You have ' }, { t: `${count} ${count === 1 ? 'item' : 'items'}`, s: true }, { t: ' planned' },
      ...(workMin > 0 ? [{ t: ', ' }, { t: formatDuration(Math.round(workMin)), s: true }, { t: ' of work' }] : []),
      ...(openText ? [{ t: workMin > 0 ? ' and ' : ' and ' }, { t: openText, s: true }, { t: win?.until ? ` open before ${win.until}.` : ' open.' }] : [{ t: '.' }]),
    ];

  return (
    <View style={styles.page}>
      <GlowBackground tone="morning" />
      <Animated.ScrollView {...scroll} scrollEventThrottle={16} showsVerticalScrollIndicator={false} contentContainerStyle={[styles.body, { paddingTop: insets.top + 44 }]}>
        <Sentence parts={parts} />
        <View style={styles.list}>
          {rows.map((r, i) => <AgendaRowView key={i} row={r} tz={tz} />)}
        </View>
        {count === 0 && (
          <Press to={0.94} accessibilityRole="button" accessibilityLabel="Capture a task" onPress={() => { haptic.tap(); router.push('/capture'); }} style={styles.pill}>
            <Text style={styles.pillText}>Capture something</Text>
          </Press>
        )}
        <Press to={0.94} accessibilityRole="button" accessibilityLabel="Open Activity: your next actions" onPress={() => { haptic.tap(); router.push('/feed'); }} style={[styles.pill, { alignSelf: 'center', marginTop: 28 }]}>
          <Text style={styles.pillText}>Open Activity</Text>
        </Press>
      </Animated.ScrollView>
    </View>
  );
}

function AgendaRowView({ row, tz }: { row: AgendaRow; tz: string }) {
  if (row.kind === 'gap') return <Text style={styles.gapText}>Then {formatDuration(row.minutes)} free</Text>;
  if (row.kind === 'rain') {
    const u = umbrellaText(row, tz);
    return (
      <TileRow icon="umbrella" bg={C.tileMoved} fg={C.accentIndigo} label={`${u.title}. ${u.detail}.`}>
        <B>{u.title} </B>{u.detail}
      </TileRow>
    );
  }
  if (row.kind === 'now') return null;
  const it = row.item;
  const tile = it.fixed ? { icon: 'calendar', bg: C.tileMoved, fg: C.accentIndigo } : it.tone === 'physical' ? { icon: 'target', bg: C.tileNeeds, fg: C.accentYellow } : { icon: 'check', bg: C.tileAdded, fg: C.path };
  const open = () => {
    haptic.tap();
    if (it.taskId) router.push(`/task/${it.taskId}`);
    else if (it.eventId && it.editable) router.push({ pathname: '/event', params: { id: it.eventId } });
    else if (it.eventId) useStore.getState().showToast('From your calendar. Change it there.');
  };
  return (
    <TileRow {...tile} label={`${it.title} at ${formatHM(it.start, tz)}, ${row.note}`} onPress={open}>
      <B>{it.title} </B>at {formatHM(it.start, tz)}, {row.note}
    </TileRow>
  );
}

/** Swipe down from Home: what yesterday held and what carries into today, in the same voice. No score, no streak. */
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
  const carried = r.notFinished.slice(0, 2).map(n => {
    const slot = slotsFor(n.id, input, 1)[0];
    return { ...n, slot, rec: slot ? proposeMove(n.id, slot, input) : null };
  });
  const clauses: Part[][] = [];
  if (r.sleepMin != null) clauses.push([{ t: 'slept ' }, { t: formatDuration(Math.round(r.sleepMin)), s: true }]);
  if (r.focusMin > 0) clauses.push([{ t: 'focused for ' }, { t: formatDuration(r.focusMin), s: true }]);
  if (r.done.length > 0) clauses.push([{ t: 'finished ' }, { t: `${r.done.length} ${r.done.length === 1 ? 'task' : 'tasks'}`, s: true }]);
  const parts: Part[] = clauses.length === 0 ? [{ t: 'Yesterday. Nothing was recorded.' }] : [{ t: 'Yesterday. You ' }, ...clauses.flatMap((c, i) => [...(i === 0 ? [] : [{ t: i === clauses.length - 1 ? ' and ' : ', ' }]), ...c]), { t: '.' }];

  return (
    <View style={styles.page}>
      <GlowBackground tone="evening" />
      <Animated.ScrollView {...scroll} scrollEventThrottle={16} showsVerticalScrollIndicator={false} contentContainerStyle={[styles.body, { paddingTop: insets.top + 44 }]}>
        <Sentence parts={parts} />
        <View style={styles.list}>
          {r.done.length > 0 && <TileRow icon="check" bg={C.tileAdded} fg={C.path} label={`Done: ${r.done.map(d => d.title).join(', ')}`}><B>Done </B>{r.done.map(d => d.title).join(', ')}</TileRow>}
          {r.moved.length > 0 && <TileRow icon="right" bg={C.tileMoved} fg={C.accentIndigo} label="Moved"><B>Moved </B>{r.moved.map(m => `${m.title} to ${m.to}, you approved it`).join('. ')}</TileRow>}
          {r.notFinished.length > 0 && <TileRow icon="clock" bg={C.tileNeeds} fg={C.accentYellow} label="Not finished"><B>Not finished </B>{r.notFinished.map(n => `${n.title}, ${n.left}`).join('. ')}</TileRow>}
        </View>

        {carried.length > 0 && (
          <View style={[styles.list, { marginTop: 8 }]}>
            {carried.map(c => (
              <TileRow key={c.id} icon="target" bg={C.tileAdded} fg={C.accentCyan} label={`${c.title} carries into today`}
                note={(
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
                )}>
                <B>{c.title} </B>carries into today. {c.slot ? `${formatHM(c.slot.start, tz)} is the first opening that fits.` : 'No opening is left today.'}
              </TileRow>
            ))}
          </View>
        )}
      </Animated.ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: paper.color.bg, overflow: 'hidden' },
  body: { paddingHorizontal: home.layout.sideInset, paddingBottom: 150 },
  sentence: { color: home.color.textMuted, ...home.type.greeting },
  strong: { color: C.textPrimary, fontWeight: '800' },
  list: { gap: 20, marginTop: 30 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 44 },
  tile: { width: 40, height: 40, marginLeft: 2, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  rowText: { flex: 1, color: C.textSecondary, fontSize: 17, lineHeight: 22 },
  gapText: { color: C.textTertiary, fontSize: 15, lineHeight: 20, paddingLeft: 56, marginVertical: -6 },
  pill: { alignSelf: 'flex-start', minHeight: 44, paddingHorizontal: 18, borderRadius: 999, backgroundColor: C.surfaceChip, alignItems: 'center', justifyContent: 'center', marginTop: 20 },
  pillText: { color: C.textPrimary, fontSize: 15, fontWeight: '700' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, paddingLeft: 56 },
  keep: { height: 44, paddingHorizontal: 20, borderRadius: 999, backgroundColor: C.fabFill, alignItems: 'center', justifyContent: 'center' },
  keepText: { color: C.bg, fontSize: 15, fontWeight: '700' },
  chip: { minHeight: 44, paddingHorizontal: 18, borderRadius: 999, backgroundColor: C.surfaceChip, alignItems: 'center', justifyContent: 'center' },
  chipText: { color: C.textPrimary, fontSize: 15, fontWeight: '700' },
});
