import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, View, useWindowDimensions, type ScrollViewInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import Svg, { Defs, LinearGradient, Line, Pattern, Rect, Stop } from 'react-native-svg';
import Animated, { FadeIn, FadeOut, useAnimatedReaction, useAnimatedStyle, useDerivedValue, useSharedValue, withSpring, type SharedValue } from 'react-native-reanimated';
import { GestureDetector, usePanGesture, usePinchGesture, useSimultaneousGestures } from 'react-native-gesture-handler';
import { scheduleOnRN } from 'react-native-worklets';
import { useShallow } from 'zustand/react/shallow';
import {
  MINUTE, WEEKDAY_SHORT, addDays, atMinuteOfDay, formatDuration, monthGrid, startOfDay, toWall, type Instant,
} from '@parabolic/shared';
import { slotAt, type EnergyMarker, type PlanBlock } from '@parabolic/scheduler';
import { SunGlyph } from '@/components/home/glyphs';
import { Press } from '@/components/press';
import { Icon } from '@/design/primitives';
import { day } from '@/design/day-tokens';
import { paper } from '@/design/paper-tokens';
import { haptic, spring } from '@/design/motion';
import { useDayBudget, useDayPlan, useEngineInput, useEnergyCurve, useRangePlans, useRanking } from '@/state/engine';
import { BUSY_RATIO, VIEW_OPTIONS, allDayOn, quarterMonths, buildDayItems, dayLoad, freeSpot, layoutLanes, openMinutes, shiftSelected, viewDays, viewTitle, type DayItem, type TimelineView } from '@/state/timeline';
import { useStore } from '@/state/store';
import { useWeather } from '@/state/weather';
import { rainOnDay, rainWindows } from '@/weather/rain';
import { PAGE } from '@/components/pages';
import { BoltGlyph, CheckSmallGlyph, DashedRingGlyph, MarkerGlyph, StackGlyph, WalkGlyph } from './day-glyphs';
import { EnergyGutter } from './energy-gutter';
import { HEADER_HEIGHT, TimelineHeader } from './timeline-header';
import { MonthView, QuarterView, ThreeDayView, WeekView, type DayData } from './timeline-views';
import { ViewMenu } from './view-menu';
import { WeekLandscape } from './week-landscape';

const L = day.layout;

/** Pinch zoom of the hour grid, as a multiple of the base density (1 = the mockup's 90 pt per hour). */
const ZOOM_MIN = 0.6;
const ZOOM_MAX = 3.2;
const clampZoom = (z: number) => Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, z));

/** 12-hour clock as in the mockup: "2:45" for chips, "2 PM" for the hour rail. */
const clock12 = (t: Instant, tz: string) => {
  const w = toWall(t, tz);
  return `${w.hour % 12 || 12}:${String(w.minute).padStart(2, '0')}`;
};

const clock24 = (t: Instant, tz: string) => { const w = toWall(t, tz); return `${String(w.hour).padStart(2, '0')}:${String(w.minute).padStart(2, '0')}`; };

type Item = DayItem;

/** Screen 2 of 2: the selected day as a timeline beside the energy curve. */
export function DayPage({ active }: { active: boolean }) {
  const insets = useSafeAreaInsets();
  const { now, tz, workdayStart, workdayEnd, tasks, events, dayLabels, sessions, selected, selectDay, view, setView, showEnergy, setShowEnergy } = useStore(useShallow(s => ({
    now: s.now, tz: s.settings.timeZone, workdayStart: s.settings.workdayStart, workdayEnd: s.settings.workdayEnd, tasks: s.tasks, events: s.events, dayLabels: s.dayLabels,
    sessions: s.sessions, selected: s.selectedDay, selectDay: s.selectDay, view: s.timelineView, setView: s.setTimelineView,
    showEnergy: s.showEnergy, setShowEnergy: s.setShowEnergy,
  })));
  const [menuOpen, setMenuOpen] = useState(false);
  const ranking = useRanking();
  const curve = useEnergyCurve(selected);
  const plan = useDayPlan(selected);

  const [zoom, setZoom] = useState(1);
  const ppm = L.perMinute * zoom; // points per minute
  const d0 = startOfDay(selected, tz);
  const d1 = addDays(selected, 1, tz);
  const headerSpace = insets.top + HEADER_HEIGHT;
  const contentH = ((d1 - d0) / MINUTE) * ppm;
  const yOf = useCallback((t: Instant) => ((t - d0) / MINUTE) * ppm, [d0, ppm]);
  const isToday = startOfDay(now, tz) === d0;

  const items: Item[] = useMemo(() => buildDayItems({ plan, tasks, events, sessions, now, d0, d1 }), [plan, tasks, events, sessions, now, d0, d1]);
  // Busy ones (out of office) block the day; labels (birthdays, holidays) only say what the day is.
  const allDay = useMemo(() => allDayOn(events, d0, d1), [events, d0, d1]);
  const labels = useMemo(() => allDayOn(dayLabels, d0, d1), [dayLabels, d0, d1]);

  const lanes = useMemo(() => layoutLanes(items, 26 / ppm), [items, ppm]);

  // Rain from the forecast, as a band over the hours it is expected, with a label where it does not cover a block.
  const forecast = useWeather(s => s.forecast);
  const rainBands = useMemo(() => (forecast ? rainOnDay(rainWindows(forecast.hours), d0, d1, isToday ? now : d0) : []).map(w => {
    const chipAt = freeSpot(items, w.start, w.end, 34 / ppm);
    return { ...w, chipAt, label: `Rain ${clock24(w.start, tz)} to ${clock24(w.end, tz)}` };
  }), [forecast, d0, d1, isToday, now, items, ppm, tz]);

  const buffers: PlanBlock[] = useMemo(() => (plan ?? []).filter(b => b.type === 'break'), [plan]);

  const scroller = useRef<ScrollViewInstance>(null);
  const scrollY = useRef(0);
  const scrollSV = useSharedValue(0);
  const autoSV = useSharedValue(0); // px per tick the grid scrolls while a block is dragged near an edge
  const [dragging, setDragging] = useState(false);
  const { width: winW, height: winH } = useWindowDimensions();
  const landscape = winW > winH;
  const dragCtl = useMemo<DragCtl>(() => ({ scrollSV, autoSV, edgeTop: headerSpace + 40, edgeBottom: winH - insets.bottom - 150, setDragging }), [scrollSV, autoSV, headerSpace, winH, insets.bottom]);
  useEffect(() => {
    if (!dragging) return;
    const id = setInterval(() => {
      const v = autoSV.get();
      if (!v) return;
      const y = Math.max(0, scrollY.current + v);
      scrollY.current = y;
      scroller.current?.scrollTo({ y, animated: false });
    }, 16);
    return () => { clearInterval(id); autoSV.set(0); };
  }, [dragging, autoSV]);
  const anchor = useRef<{ minutes: number; focalY: number } | null>(null);
  const zoomSV = useSharedValue(1); // the zoom as the gesture sees it
  const baseZoom = useSharedValue(1);
  // Pinch: the minute under the fingers stays under them while the grid scales.
  const applyZoom = useCallback((next: number, focalY: number) => {
    const z = Math.round(clampZoom(next) * 50) / 50;
    if (z === zoom) return;
    anchor.current = { minutes: (scrollY.current + focalY - headerSpace) / ppm, focalY };
    zoomSV.set(z);
    setZoom(z);
  }, [zoom, zoomSV, ppm, headerSpace]);
  useEffect(() => {
    const a = anchor.current;
    if (!a) return;
    anchor.current = null;
    scroller.current?.scrollTo({ y: Math.max(0, a.minutes * ppm + headerSpace - a.focalY), animated: false });
  }, [ppm, headerSpace]);
  const pinch = usePinchGesture({
    enabled: view === 'day',
    onActivate: () => {
      'worklet';
      baseZoom.set(zoomSV.get());
    },
    onUpdate: e => {
      'worklet';
      scheduleOnRN(applyZoom, baseZoom.get() * e.scale, e.focalY);
    },
  });
  useEffect(() => {
    if (!active) return;
    const focus = isToday ? now : curve.wakeAt ?? atMinuteOfDay(d0, 8 * 60, tz);
    scroller.current?.scrollTo({ y: Math.max(0, yOf(focus) - 160), animated: false });
  }, [active, d0]); // eslint-disable-line react-hooks/exhaustive-deps

  const hours = useMemo(() => Array.from({ length: 24 }, (_, h) => atMinuteOfDay(d0, h * 60, tz)), [d0, tz]);
  const wake = curve.wakeAt;

  // Multi-day views: every day's items and load, planned once for the whole range.
  const budgetMin = useDayBudget();
  // Turned on its side, every view becomes the week (and returns to the chosen view upright).
  const dataView: TimelineView = landscape ? 'week' : view;
  const grid = useMemo(() => (dataView === 'month' ? monthGrid(selected, tz) : null), [dataView, selected, tz]);
  const rangeDays = useMemo(() => {
    if (grid) return grid.weeks.flat().map(c => c.day);
    if (dataView === 'quarter') return quarterMonths(selected, tz).flatMap(m => monthGrid(m, tz).weeks.flat().filter(c => c.inMonth).map(c => c.day));
    return viewDays(dataView, selected, tz);
  }, [grid, dataView, selected, tz]);
  const plans = useRangePlans(rangeDays);
  const perDay: DayData[] = useMemo(() => (dataView === 'day' ? [] : rangeDays.map((d, i) => {
    const its = buildDayItems({ plan: plans[i] ?? null, tasks, events, sessions, now, d0: d, d1: addDays(d, 1, tz) });
    return { day: d, items: its, ...dayLoad(its, budgetMin) };
  })), [dataView, rangeDays, plans, tasks, events, sessions, now, tz, budgetMin]);
  const byDay = useMemo(() => new Map(perDay.map(d => [d.day, d])), [perDay]);
  const hoursFrom = Math.floor(workdayStart / 60);
  const hoursTo = Math.min(24, Math.ceil(workdayEnd / 60));

  const titleParts = viewTitle(dataView, selected, tz);
  const selWall = toWall(selected, tz);
  const viewLabel = dataView === 'day' ? (isToday ? 'Today' : WEEKDAY_SHORT[selWall.weekday]!) : VIEW_OPTIONS.find(o => o.value === dataView)!.label;
  const busyDays = grid ? perDay.filter((d, i) => grid.weeks.flat()[i]!.inMonth && d.ratio >= BUSY_RATIO).length : 0;
  const busyInQuarter = dataView === 'quarter' ? perDay.filter(d => d.ratio >= BUSY_RATIO).length : 0;
  const summary = dataView === 'month' || dataView === 'quarter'
    ? `${dataView === 'month' ? busyDays : busyInQuarter} busy day${(dataView === 'month' ? busyDays : busyInQuarter) === 1 ? '' : 's'}`
    : `${formatDuration(Math.round(dataView === 'day' ? openMinutes(plan) : plans.reduce((sum, p) => sum + openMinutes(p), 0)))} open`;
  const hints = useMemo(() => ({
    day: `${WEEKDAY_SHORT[selWall.weekday]} ${selWall.day}`,
    three: `${viewTitle('three', selected, tz).big} ${viewTitle('three', selected, tz).small}`,
    week: `${viewTitle('week', selected, tz).big} ${viewTitle('week', selected, tz).small}`,
    month: `${viewTitle('month', selected, tz).big} ${viewTitle('month', selected, tz).small}`,
    quarter: `${viewTitle('quarter', selected, tz).big} ${viewTitle('quarter', selected, tz).small}`,
  } satisfies Record<TimelineView, string>), [selected, tz, selWall.weekday, selWall.day]);
  const openDay = (d: Instant) => { selectDay(d); setView('day'); };

  // Tap an empty spot to add an event there. The editor opens with that time; a ghost block marks the spot meanwhile.
  const [ghost, setGhost] = useState<Instant | null>(null);
  useEffect(() => {
    if (ghost == null) return;
    const id = setTimeout(() => setGhost(null), 1800);
    return () => clearTimeout(id);
  }, [ghost]);
  const addAt = (y: number) => {
    const t = d0 + Math.round(y / ppm / 15) * 15 * MINUTE;
    if (t < now - 5 * MINUTE) { useStore.getState().showToast('That time has passed.'); haptic.warn(); return; }
    haptic.tap();
    setGhost(t);
    router.push({ pathname: '/event', params: { at: String(t) } });
  };

  // Long-press a flexible block and drag it to propose a new time. Releasing opens the move sheet with
  // that time previewed; nothing changes until the user approves there.
  const engineInput = useEngineInput();
  const dropTask = useCallback((item: Item, deltaMin: number) => {
    if (!item.taskId || deltaMin === 0) return;
    const start = item.start + deltaMin * MINUTE;
    if (!slotAt(item.taskId, start, engineInput)) {
      haptic.warn();
      useStore.getState().showToast('It does not fit there without touching a fixed event or leaving your workday.');
      return;
    }
    router.push({ pathname: '/task/[id]', params: { id: item.taskId, later: '1', at: String(start) } });
  }, [engineInput]);

  // Changing the day or the view slides the content in from the side it came from, so the change reads as movement.
  const enter = useSharedValue(1);
  const slideDir = useSharedValue(0);
  const seen = useRef({ selected, view: dataView });
  useLayoutEffect(() => {
    const prev = seen.current;
    if (prev.selected === selected && prev.view === dataView) return;
    slideDir.set(prev.view !== dataView ? 0 : selected > prev.selected ? 1 : -1);
    seen.current = { selected, view: dataView };
    enter.set(0);
    enter.set(withSpring(1, spring.settle));
  }, [selected, dataView, enter, slideDir]);
  // Swipe sideways to move by the view's own step: a day, three days, a week, a month or a quarter.
  // The content follows the finger at half speed; past the threshold it lets go and the next range slides in.
  const swipeX = useSharedValue(0);
  const step = useCallback((dir: -1 | 1) => { haptic.tick(); selectDay(shiftSelected(view, selected, dir, tz)); }, [view, selected, tz, selectDay]);
  const swipe = usePanGesture({
    enabled: !landscape && !dragging && !menuOpen,
    activeOffsetX: [-14, 14],
    failOffsetY: [-10, 10],
    onUpdate: e => {
      'worklet';
      swipeX.set(e.translationX * 0.5);
    },
    onDeactivate: e => {
      'worklet';
      const dir = e.translationX < -SWIPE_DISTANCE || e.velocityX < -SWIPE_VELOCITY ? 1 : e.translationX > SWIPE_DISTANCE || e.velocityX > SWIPE_VELOCITY ? -1 : 0;
      if (dir === 0) { swipeX.set(withSpring(0, spring.settle)); return; }
      swipeX.set(0);
      scheduleOnRN(step, dir);
    },
  });
  const gestures = useSimultaneousGestures(pinch, swipe);
  const swap = useAnimatedStyle(() => ({
    opacity: Math.min(1, 0.35 + 0.65 * enter.get()),
    transform: [{ translateX: swipeX.get() + slideDir.get() * 28 * (1 - enter.get()) }, { translateY: slideDir.get() === 0 ? 10 * (1 - enter.get()) : 0 }],
  }));

  const dayScroll = (
    <ScrollView ref={scroller} showsVerticalScrollIndicator={false} scrollEventThrottle={16} onScroll={e => { scrollY.current = e.nativeEvent.contentOffset.y; scrollSV.set(e.nativeEvent.contentOffset.y); }}
      contentContainerStyle={{ paddingTop: headerSpace, paddingBottom: insets.bottom + 120 }}>
      {allDay.length + labels.length > 0 && (
        <View style={styles.allDay} accessible
          accessibilityLabel={`All day: ${[...allDay, ...labels].map(e => e.title).join(', ')}.${allDay.length ? ' Nothing is planned on this day.' : ''}`}>
          <Text style={styles.allDayLane}>All day</Text>
          <Text style={styles.allDayTitle} numberOfLines={2}>
            {allDay.map(e => e.title).join(' · ')}
            {allDay.length > 0 && labels.length > 0 ? ' · ' : ''}
            <Text style={styles.allDayLabel}>{labels.map(e => e.title).join(' · ')}</Text>
          </Text>
        </View>
      )}
      <View style={{ height: contentH }}>
        <Press accessible={false} style={StyleSheet.absoluteFill} onPress={e => addAt(e.nativeEvent.locationY)} />
        {hours.map((t, i) => <HourRow key={t} t={t} y={yOf(t)} first={i === 0} />)}
        {zoom >= 1.7 && hours.map(t => <HalfHourRow key={`h${t}`} t={t + 30 * MINUTE} y={yOf(t + 30 * MINUTE)} />)}
        {showEnergy && <Animated.View pointerEvents="none" entering={FadeIn.duration(180)} exiting={FadeOut.duration(120)} style={StyleSheet.absoluteFill}><EnergyGutter curve={curve} yOf={yOf} height={contentH} /></Animated.View>}

          {showEnergy && wake != null && (
            <Press accessibilityRole="button" accessibilityLabel={`Woke at ${clock12(wake, tz)}`}
              onPress={() => useStore.getState().showToast(`Woke at ${clock12(wake, tz)}. Sleep inertia fades by ${clock12(wake + 110 * MINUTE, tz)}.`)}
              style={[styles.sun, { top: yOf(wake) - 70 * ppm, height: 85 * ppm }]}>
              <Svg width="100%" height="100%" style={StyleSheet.absoluteFill}>
                <Defs>
                  <LinearGradient id="sun" x1="0" y1="0" x2="0" y2="1">
                    <Stop offset="0" stopColor={paper.color.accentViolet} stopOpacity={0} />
                    <Stop offset="0.45" stopColor={paper.color.sunMid} stopOpacity={0.85} />
                    <Stop offset="1" stopColor={paper.color.accentYellow} stopOpacity={1} />
                  </LinearGradient>
                </Defs>
                <Rect x={0} y={0} width="100%" height="100%" rx={L.gutter / 2} fill="url(#sun)" />
              </Svg>
              <View style={styles.sunIcon}><SunGlyph size={14} color={paper.color.bg} /></View>
            </Press>
          )}

          {rainBands.map(r => <RainBand key={r.start} top={yOf(r.start)} height={((r.end - r.start) / MINUTE) * ppm} label={r.label} chipTop={r.chipAt != null ? yOf(r.chipAt) - yOf(r.start) : null} />)}
          {buffers.map(b => <Buffer key={b.id} top={yOf(b.start)} height={Math.max(26, ((b.end - b.start) / MINUTE) * ppm)} />)}
          <View pointerEvents="box-none" style={styles.lanes}>
            {items.map(it => <Block key={it.id} item={it} top={yOf(it.start)} height={((it.end - it.start) / MINUTE) * ppm} ppm={ppm} lane={lanes.get(it.id)} ctl={dragCtl} onDrop={dropTask} />)}
          </View>
          {showEnergy && <Animated.View pointerEvents="box-none" entering={FadeIn.duration(180).delay(80)} exiting={FadeOut.duration(100)} style={StyleSheet.absoluteFill}>{curve.markers.map(m => <MarkerDot key={`${m.kind}${m.t}`} marker={m} y={yOf(m.t)} tz={tz} />)}</Animated.View>}
          {ghost != null && (
          <View pointerEvents="none" style={[styles.ghost, { top: yOf(ghost), height: 60 * ppm }]}>
            <Text style={styles.ghostText}>New event · 1 h</Text>
          </View>
        )}
        {isToday && <NowLine y={yOf(now)} />}
      </View>
    </ScrollView>
  );
  const views = (
    <ScrollView showsVerticalScrollIndicator={false}>
      {view === 'three' && <ThreeDayView data={perDay} tz={tz} now={now} from={hoursFrom} to={hoursTo} top={headerSpace} bottom={insets.bottom + 120} onOpenDay={openDay} />}
      {view === 'week' && <WeekView data={perDay} tz={tz} now={now} from={hoursFrom} to={hoursTo} top={headerSpace} bottom={insets.bottom + 120} budgetMin={budgetMin} onOpenDay={openDay} />}
      {view === 'month' && <MonthView selected={selected} byDay={byDay} tz={tz} now={now} top={headerSpace} bottom={insets.bottom + 120} onSelect={selectDay} onOpenDay={openDay} />}
      {view === 'quarter' && <QuarterView selected={selected} byDay={byDay} tz={tz} now={now} top={headerSpace} bottom={insets.bottom + 120} onOpenDay={openDay} />}
    </ScrollView>
  );

  // On its side the Week view gets its own wide layout; every other view stays portrait.
  if (landscape && perDay.length) {
    const worst = perDay.reduce((a, b) => (b.ratio > a.ratio ? b : a), perDay[0]!);
    return (
      <View style={styles.screen}>
          <WeekLandscape data={perDay} tz={tz} now={now} from={hoursFrom} to={hoursTo} readiness={ranking.capacity.value} big={titleParts.big} small={titleParts.small}
          viewLabel={viewLabel} menuOpen={menuOpen} summary={summary} overLabel={worst.ratio > 1 ? `${WEEKDAY_SHORT[toWall(worst.day, tz).weekday]} is over capacity` : null}
          onMenu={() => setMenuOpen(o => !o)} onPrev={() => selectDay(shiftSelected('week', selected, -1, tz))} onNext={() => selectDay(shiftSelected('week', selected, 1, tz))}
          onReadiness={() => useStore.getState().requestPage(PAGE.insights)} onProfile={() => router.push('/you')} onOpenDay={openDay} />
        {menuOpen && <ViewMenu top={insets.top + 56} value={dataView} hints={hints} onClose={() => setMenuOpen(false)} onSelect={v => { setView(v); setMenuOpen(false); }} />}
      </View>
    );
  }

  return (
    <View style={styles.screen}>
      <GestureDetector gesture={gestures}>
        <Animated.View style={[styles.fill, swap]}>
          {view === 'day' ? dayScroll : views}
        </Animated.View>
      </GestureDetector>

      <TimelineHeader top={insets.top} big={titleParts.big} small={titleParts.small} readiness={ranking.capacity.value} viewLabel={viewLabel}
        menuOpen={menuOpen} summary={summary} energy={view === 'day' ? showEnergy : null} onEnergy={() => setShowEnergy(!showEnergy)}
        onMenu={() => setMenuOpen(o => !o)} onPrev={() => selectDay(shiftSelected(view, selected, -1, tz))} onNext={() => selectDay(shiftSelected(view, selected, 1, tz))}
        onReadiness={() => useStore.getState().requestPage(PAGE.insights)} onProfile={() => router.push('/you')} />
      {menuOpen && <ViewMenu top={insets.top + HEADER_HEIGHT - 12} value={view} hints={hints} onClose={() => setMenuOpen(false)} onSelect={v => { setView(v); setMenuOpen(false); }} />}
    </View>
  );
}

const HalfHourRow = memo(function HalfHourRow({ t, y }: { t: Instant; y: number }) {
  const tz = useStore(s => s.settings.timeZone);
  const w = toWall(t, tz);
  return (
    <View pointerEvents="none" style={[styles.hourRow, { top: y }]}>
      <Text style={[styles.hourText, styles.halfText]}>{w.hour % 12 || 12}:30</Text>
      <View style={[styles.hourLine, styles.halfLine]} />
    </View>
  );
});

const HourRow = memo(function HourRow({ t, y, first }: { t: Instant; y: number; first: boolean }) {
  const tz = useStore(s => s.settings.timeZone);
  const w = toWall(t, tz);
  const h = w.hour % 12 || 12;
  return (
    <View pointerEvents="none" style={[styles.hourRow, { top: y }]}>
      {!first && (
        <Text style={styles.hourText}>
          {h}<Text style={styles.hourSuffix}> {w.hour < 12 ? 'AM' : 'PM'}</Text>
        </Text>
      )}
      <View style={styles.hourLine} />
    </View>
  );
});

/** A sideways swipe changes the range once it travels this far (pt) or is flicked this fast (pt/s). */
const SWIPE_DISTANCE = 70;
const SWIPE_VELOCITY = 450;

const SNAP_MIN = 15;
const AUTO_SCROLL_MAX = 14; // px per 16 ms tick at the very edge

/** What a dragged block needs from the scrolling grid: its offset, the auto-scroll speed, and where the edges are. */
interface DragCtl { scrollSV: SharedValue<number>; autoSV: SharedValue<number>; edgeTop: number; edgeBottom: number; setDragging(on: boolean): void }

const Block = memo(function Block({ item, top, height, ppm, lane, ctl, onDrop }: { item: Item; top: number; height: number; ppm: number; lane?: { lane: number; lanes: number }; ctl: DragCtl; onDrop: (item: Item, deltaMin: number) => void }) {
  const movable = !!item.taskId && !item.fixed && !item.past;
  const trans = useSharedValue(0); // finger travel since the pick-up
  const startScroll = useSharedValue(0);
  const active = useSharedValue(0);
  const lift = useSharedValue(0);
  const snapPx = SNAP_MIN * ppm;
  const pan = usePanGesture({
    enabled: movable,
    activateAfterLongPress: 350,
    onActivate: () => {
      'worklet';
      startScroll.set(ctl.scrollSV.get());
      active.set(1);
      lift.set(withSpring(1, spring.snappy));
      scheduleOnRN(haptic.firm);
      scheduleOnRN(ctl.setDragging, true);
    },
    onUpdate: e => {
      'worklet';
      trans.set(e.translationY);
      const y = e.absoluteY;
      ctl.autoSV.set(y < ctl.edgeTop ? -AUTO_SCROLL_MAX * Math.min(1, (ctl.edgeTop - y) / 80)
        : y > ctl.edgeBottom ? AUTO_SCROLL_MAX * Math.min(1, (y - ctl.edgeBottom) / 80) : 0);
    },
    onDeactivate: () => {
      'worklet';
      const total = trans.get() + ctl.scrollSV.get() - startScroll.get();
      const minutes = Math.round(total / snapPx) * SNAP_MIN;
      ctl.autoSV.set(0);
      scheduleOnRN(ctl.setDragging, false);
      // Hand the snapped offset to the spring so the block eases back to its own slot.
      active.set(0);
      startScroll.set(ctl.scrollSV.get());
      trans.set(minutes * ppm);
      trans.set(withSpring(0, spring.settle));
      lift.set(withSpring(0, spring.settle));
      scheduleOnRN(onDrop, item, minutes);
    },
  });
  // Snaps to 15 min while held; the scroll offset is included so the block stays under the finger as the grid auto-scrolls.
  const offset = useDerivedValue(() => {
    const raw = trans.get() + (active.get() ? ctl.scrollSV.get() - startScroll.get() : 0);
    return active.get() ? Math.round(raw / snapPx) * snapPx : raw;
  });
  useAnimatedReaction(() => (active.get() ? offset.get() : null), (now, prev) => {
    if (now != null && prev != null && now !== prev) scheduleOnRN(haptic.tick);
  });
  const drag = useAnimatedStyle(() => ({
    transform: [{ translateY: offset.get() }, { scale: 1 + 0.03 * lift.get() }],
    opacity: 1 - 0.15 * lift.get(),
    zIndex: lift.get() > 0 ? 5 : 0,
  }));
  const { lane: col, lanes: cols } = lane ?? { lane: 0, lanes: 1 };
  const narrow = cols > 1;
  const short = height < L.shortBlock;
  const h = Math.max(22, height - 2);
  // As in the mockup: titles sit centred in ordinary blocks and near the top of long ones.
  const tall = h > 80;
  const [from, to] = day.block[item.tone];
  const icon = item.icon === 'bolt' ? <BoltGlyph /> : item.icon === 'walk' ? <WalkGlyph /> : item.icon === 'check' ? <CheckSmallGlyph /> : <DashedRingGlyph />;
  const tz = useStore(s => s.settings.timeZone);
  const label = `${item.title}, ${clock12(item.start, tz)} to ${clock12(item.end, tz)}, ${formatDuration(Math.round((item.end - item.start) / MINUTE))}${item.fixed ? ', fixed' : ', flexible'}`;
  const body = (
    <>
      <Svg width="100%" height="100%" style={StyleSheet.absoluteFill}>
        <Defs>
          <LinearGradient id={`g${item.id}`} x1="0" y1="0" x2="1" y2="0.4">
            <Stop offset="0" stopColor={from} />
            <Stop offset="1" stopColor={to} />
          </LinearGradient>
        </Defs>
        <Rect x={0} y={0} width="100%" height="100%" rx={short ? 8 : L.blockRadius} fill={`url(#g${item.id})`} />
      </Svg>
      {item.past && <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.pastVeil]} />}
      <Text numberOfLines={short || narrow ? (h > 44 ? 3 : 1) : 2} style={[styles.blockTitle, (short || narrow) && styles.blockTitleShort]}>{item.title}</Text>
      {!narrow && <View style={[styles.blockIcon, { top: tall ? 22 : (h - 18) / 2 }]}>{icon}</View>}
    </>
  );
  const style = [styles.block, { left: 0, right: narrow ? 4 : 0, top: 0, height: h, paddingTop: tall ? 22 : 0, justifyContent: tall ? 'flex-start' as const : 'center' as const }, narrow && styles.blockNarrow];
  const frame = [styles.frame, { top: top + 1, height: h, left: `${(col / cols) * 100}%` as const, width: `${100 / cols}%` as const }, drag];
  if (!item.taskId && item.eventId) {
    const eventId = item.eventId;
    return (
      <Animated.View style={frame}>
        <Press to={0.97} accessibilityRole="button" accessibilityLabel={`${label}. ${item.editable ? 'Edit event.' : 'From your calendar.'}`} style={style}
          onPress={() => {
            haptic.tap();
            if (item.editable) router.push({ pathname: '/event', params: { id: eventId } });
            else useStore.getState().showToast('From your calendar. Change it there.');
          }}>
          {body}
        </Press>
      </Animated.View>
    );
  }
  if (!item.taskId) return <Animated.View style={frame}><View style={style} accessibilityLabel={label}>{body}</View></Animated.View>;
  return (
    <GestureDetector gesture={pan}>
      <Animated.View style={frame}>
        <Press to={0.97} accessibilityRole="button" accessibilityLabel={`${label}. Open task.${movable ? ' Press and hold, then drag to propose a new time.' : ''}`}
          onPress={() => { haptic.tap(); router.push(`/task/${item.taskId}`); }}
          style={style}>
          {body}
        </Press>
      </Animated.View>
    </GestureDetector>
  );
});

function Buffer({ top, height }: { top: number; height: number }) {
  return (
    <View pointerEvents="none" style={[styles.buffer, { top, height }]}>
      <Svg width="100%" height="100%" style={StyleSheet.absoluteFill}>
        <Defs>
          <Pattern id="stripes" width={8} height={8} patternUnits="userSpaceOnUse" patternTransform="rotate(-45)">
            <Line x1={0} y1={0} x2={0} y2={8} stroke={paper.color.bufferStripe} strokeWidth={3} />
          </Pattern>
        </Defs>
        <Rect x={0} y={0} width="100%" height="100%" fill="url(#stripes)" />
      </Svg>
      <StackGlyph />
      <Text style={styles.bufferText}>Buffer & rest zone</Text>
    </View>
  );
}

/** Expected rain: a soft band over the hours, a line in the gutter, and a label where it fits between blocks. It never takes a touch. */
function RainBand({ top, height, label, chipTop }: { top: number; height: number; label: string; chipTop: number | null }) {
  return (
    <View pointerEvents="none" style={[styles.rain, { top, height }]} accessible accessibilityLabel={`${label}. Take an umbrella.`}>
      <View style={styles.rainLine} />
      {chipTop != null && (
        <View style={[styles.rainChip, { top: chipTop }]}>
          <Icon n="umbrella" s={15} c={paper.color.accentIndigo} w={1.8} />
          <Text style={styles.rainChipText} numberOfLines={1}>{label} · take an umbrella</Text>
        </View>
      )}
    </View>
  );
}

/** A solid dot in the gutter, on the energy line. Tap for what it is; it never covers a block. */
function MarkerDot({ marker, y, tz }: { marker: EnergyMarker; y: number; tz: string }) {
  const c = day.chip[marker.kind];
  const text = `${clock12(marker.t, tz)} ${marker.label}`;
  return (
    <Press accessibilityRole="button" accessibilityLabel={text} hitSlop={10} onPress={() => { haptic.tap(); useStore.getState().showToast(text); }}
      style={[styles.marker, { top: y - 11, borderColor: c.border, backgroundColor: c.bg }]}>
      <MarkerGlyph kind={marker.kind} color={c.text} />
    </Press>
  );
}

function NowLine({ y }: { y: number }) {
  return (
    <View pointerEvents="none" style={[styles.now, { top: y - 6 }]}>
      <View style={styles.nowCap} />
      <Svg width="100%" height={12} style={{ flex: 1 }}>
        <Defs>
          <LinearGradient id="nowfade" x1="0" y1="0" x2="1" y2="0">
            <Stop offset="0" stopColor={paper.color.danger} stopOpacity={1} />
            <Stop offset="1" stopColor={paper.color.danger} stopOpacity={0} />
          </LinearGradient>
        </Defs>
        <Rect x={0} y={5.25} width="100%" height={1.5} fill="url(#nowfade)" />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: paper.color.bg },
  allDay: { flexDirection: 'row', alignItems: 'baseline', gap: 12, marginHorizontal: 16, marginBottom: 8, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: paper.color.surfaceChip },
  allDayLane: { color: paper.color.textTertiary, fontSize: 13, fontWeight: '700', width: 52 },
  allDayTitle: { flex: 1, color: paper.color.textSecondary, fontSize: 15, fontWeight: '700' },
  allDayLabel: { fontWeight: '400' },
  fill: { flex: 1 },
  halfText: { fontSize: 11, opacity: 0.6 },
  halfLine: { opacity: 0.4 },
  hourRow: { position: 'absolute', left: 0, right: 0, height: 0 },
  hourText: { position: 'absolute', left: L.hourLabelLeft, width: L.blockLeft - L.hourLabelLeft - 6, textAlign: 'right', top: -8, color: paper.color.textSecondary, fontSize: 13, fontWeight: '700', fontVariant: ['tabular-nums'] },
  hourSuffix: { fontSize: 11, fontWeight: '700' },
  hourLine: { position: 'absolute', left: L.blockLeft, right: L.blockRight, top: 0, height: 1, backgroundColor: paper.color.surfaceBadge },
  sun: { position: 'absolute', left: 0, width: L.gutter, overflow: 'hidden', borderRadius: L.gutter / 2, alignItems: 'center', justifyContent: 'flex-end' },
  sunIcon: { marginBottom: 7 },
  lanes: { position: 'absolute', left: L.blockLeft, right: L.blockRight, top: 0, bottom: 0 },
  rain: { position: 'absolute', left: L.blockLeft - 8, right: L.blockRight - 4, borderRadius: 16, backgroundColor: paper.color.accentIndigo + '1F' },
  rainLine: { position: 'absolute', left: -(L.blockLeft - 8) + 2, top: 0, bottom: 0, width: 3, borderRadius: 2, backgroundColor: paper.color.accentIndigo },
  rainChip: { position: 'absolute', left: 8, right: 8, height: 30, borderRadius: 999, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, backgroundColor: paper.color.tileMoved },
  rainChipText: { color: paper.color.accentIndigo, fontSize: 13, fontWeight: '700', flexShrink: 1 },
  frame: { position: 'absolute' },
  blockNarrow: { paddingLeft: 10, paddingRight: 6 },
  pastVeil: { backgroundColor: paper.color.bg, opacity: 0.45, borderRadius: L.blockRadius },
  marker: { position: 'absolute', left: 0, width: 22, height: 22, borderRadius: 999, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center', zIndex: 2 },
  block: { position: 'absolute', left: L.blockLeft, right: L.blockRight, paddingLeft: 16, paddingRight: 44, overflow: 'hidden', borderRadius: L.blockRadius },
  blockTitle: { color: paper.color.textPrimary, fontSize: 15, fontWeight: '400', letterSpacing: -0.1 },
  blockTitleShort: { fontSize: 13 },
  ghost: { position: 'absolute', left: L.blockLeft, right: L.blockRight, borderRadius: L.blockRadius, borderWidth: 1.5, borderStyle: 'dashed', borderColor: paper.color.accentCyan, backgroundColor: paper.color.tileAdded, paddingHorizontal: 16, justifyContent: 'center' },
  ghostText: { color: paper.color.accentCyan, fontSize: 13, fontWeight: '700' },
  blockIcon: { position: 'absolute', right: 16 },
  buffer: { position: 'absolute', left: L.blockLeft, right: L.blockRight, flexDirection: 'row', alignItems: 'center', gap: 6, paddingLeft: 2, overflow: 'hidden' },
  bufferText: { color: paper.color.textTertiary, fontSize: 13, fontWeight: '400' },
  chip: {
    position: 'absolute', left: 6, height: L.chipHeight, borderRadius: L.chipHeight / 2, borderWidth: 1,
    flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 7, zIndex: 2,
  },
  chipTime: { color: paper.color.textPrimary, fontSize: 13, fontWeight: '700', fontVariant: ['tabular-nums'] },
  chipLabel: { fontSize: 13, fontWeight: '700' },
  now: { position: 'absolute', left: L.blockLeft, right: 0, height: 12, flexDirection: 'row', alignItems: 'center', zIndex: 3 },
  nowCap: { width: 2.5, height: 12, borderRadius: 1, backgroundColor: paper.color.danger },
});
