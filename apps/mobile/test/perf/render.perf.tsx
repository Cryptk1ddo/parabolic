/**
 * Render counts and render time for the three main screens, over a fixed set of things a person does.
 * Run with `npm run perf:render`. It prints a table and writes `docs/perf/render-latest.json`.
 *
 * What is real: the app's own components, hooks, selectors, store and engine, on the demo world with a pinned clock.
 * What is not: native views, the UI thread, gestures and frames (see `stubs.ts`). "ms" is React's own render time
 * in Node on this machine, in a development build of React, so compare runs with each other, not with a phone.
 */
import { Profiler, act, type ReactNode } from 'react';
import { create, type ReactTestRenderer } from 'react-test-renderer';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { MINUTE, MONTH_NAMES, addDays, toWall } from '@parabolic/shared';
import { take, top, total } from './counter';
import { gestures } from './stubs';

// The native modules, swapped for the stand-ins in `stubs.ts`.
vi.mock('react-native', async () => (await import('./stubs')).reactNative());
vi.mock('react-native-reanimated', async () => (await import('./stubs')).reanimated());
vi.mock('react-native-gesture-handler', async () => (await import('./stubs')).gestureHandler());
vi.mock('react-native-worklets', async () => (await import('./stubs')).worklets());
vi.mock('react-native-safe-area-context', async () => (await import('./stubs')).safeArea());
vi.mock('expo-router', async () => (await import('./stubs')).expoRouter());
vi.mock('react-native-svg', async () => { const s = await import('./stubs'); return s.auto({ default: s.host('Svg') }, 'Svg.'); });
vi.mock('expo-blur', async () => (await import('./stubs')).auto());
vi.mock('expo-status-bar', async () => (await import('./stubs')).auto());
vi.mock('expo-haptics', async () => (await import('./stubs')).auto());
vi.mock('expo-symbols', async () => (await import('./stubs')).auto());
vi.mock('expo-image', async () => (await import('./stubs')).auto());
vi.mock('expo-glass-effect', async () => (await import('./stubs')).auto());
vi.mock('expo-secure-store', async () => (await import('./stubs')).auto());
vi.mock('expo-sqlite', async () => (await import('./stubs')).auto());
vi.mock('expo-crypto', async () => (await import('./stubs')).auto());
vi.mock('expo-calendar/legacy', async () => (await import('./stubs')).auto());
vi.mock('expo-speech-recognition', async () => (await import('./stubs')).auto());
vi.mock('expo-sharing', async () => (await import('./stubs')).auto());
vi.mock('expo-file-system', async () => (await import('./stubs')).auto());
vi.mock('expo-screen-orientation', async () => (await import('./stubs')).auto());
vi.mock('expo-splash-screen', async () => (await import('./stubs')).auto());
vi.mock('expo-linking', async () => (await import('./stubs')).auto());
vi.mock('expo-device', async () => (await import('./stubs')).auto());
vi.mock('expo-constants', async () => (await import('./stubs')).auto());
vi.mock('expo-web-browser', async () => (await import('./stubs')).auto());
vi.mock('expo-system-ui', async () => (await import('./stubs')).auto());
vi.mock('expo-font', async () => (await import('./stubs')).auto());
vi.mock('react-native-health-connect', async () => (await import('./stubs')).auto());
vi.mock('expo', async () => (await import('./stubs')).auto());
vi.mock('@expo/ui', async () => (await import('./stubs')).auto());
vi.mock('expo-router/native-stack', async () => (await import('./stubs')).auto());
vi.mock('expo-router/react-navigation', async () => (await import('./stubs')).auto());
// Dictation loads its native module with `require`, which a mock cannot reach; the microphone is not part of this.
vi.mock('@/voice/dictation', async () => (await import('./stubs')).auto());

const RUNS = 7;
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? 0;

interface Row { scenario: string; commits: number; renders: number; mounts: number; gestures: number; ms: number; who: string; /** Of the renders, how many were inside Home. */ home: number; /** What Home re-rendered, most first. */ homeWho: string; /** Every component that rendered, for the JSON file. */ all: string }

let spent = 0;
const timed = (node: ReactNode) => <Profiler id="app" onRender={(_id, _phase, actual) => { spent += actual; }}>{node}</Profiler>;

async function world() {
  const { useStore } = await import('@/state/store');
  const { MainPager } = await import('@/components/main-pager');
  const { ToastHost } = await import('@/components/toast');
  const start = () => { useStore.setState(useStore.getInitialState(), true); useStore.getState().setDemo(true); useStore.getState().setStorage('memory'); };
  return { useStore, start, App: () => <><MainPager /><ToastHost /></> };
}

/** Lets work that was put off until after the first frame run: two frame callbacks, then whatever they scheduled. */
const settled = () => new Promise<void>(resolve => { setTimeout(resolve, 30); });

/** Presses the first control whose accessibility label matches. */
function press(tree: ReactTestRenderer, label: RegExp) {
  const hit = tree.root.findAll(n => typeof n.props.accessibilityLabel === 'string' && label.test(n.props.accessibilityLabel as string) && typeof n.props.onPress === 'function')[0];
  if (!hit) throw new Error(`no control labelled ${label}`);
  (hit.props.onPress as (e: unknown) => void)({ nativeEvent: { pageX: 0, pageY: 0, locationX: 0, locationY: 0 } });
}

// react-test-renderer prints a deprecation notice on every render. It still does what this harness needs.
const printError = console.error;
console.error = (...a: unknown[]) => { if (!String(a[0]).includes('react-test-renderer is deprecated')) printError(...a); };

describe('render counts on the main screens', () => {
  it('measures each scenario', async () => {
    const { useStore, start, App } = await world();
    const rows: Row[] = [];

    /** Mounts the app fresh, runs `prepare`, then measures `step` alone. Repeated; counts must agree, time is the median. */
    const measure = async (scenario: string, step: (tree: ReactTestRenderer) => void | Promise<void>, prepare?: (tree: ReactTestRenderer) => void | Promise<void>) => {
      const times: number[] = [];
      let first: Row | null = null;
      for (let i = 0; i < RUNS; i++) {
        start();
        let tree!: ReactTestRenderer;
        await act(async () => { tree = create(timed(<App />)); });
        await act(settled);
        if (prepare) await act(async () => { await prepare(tree); });
        take(); spent = 0; gestures.reconfigured = 0;
        await act(async () => { await step(tree); });
        const t = take();
        const row: Row = { scenario, commits: t.commits, renders: total(t.renders), mounts: total(t.mounts), gestures: gestures.reconfigured, ms: spent, who: top(t.renders), all: top(t.renders, 200), home: total(t.screens.get('HomePage') ?? new Map()), homeWho: top(t.screens.get('HomePage') ?? new Map(), 200) };
        if (first) expect({ commits: row.commits, renders: row.renders, mounts: row.mounts, gestures: row.gestures }, `${scenario}: counts differ between runs`).toEqual({ commits: first.commits, renders: first.renders, mounts: first.mounts, gestures: first.gestures });
        first ??= row;
        times.push(spent);
        await act(async () => { tree.unmount(); });
      }
      rows.push({ ...first!, ms: Math.round(median(times) * 10) / 10 });
    };

    // Cold mount: everything the first frame of the app needs from React.
    {
      const times: number[] = [];
      const afterTimes: number[] = [];
      let row: Row | null = null;
      let after: Row | null = null;
      for (let i = 0; i < RUNS; i++) {
        start(); take(); spent = 0; gestures.reconfigured = 0;
        let tree!: ReactTestRenderer;
        await act(async () => { tree = create(timed(<App />)); });
        const t = take();
        row ??= { scenario: 'First frame: mount what the app opens on', commits: t.commits, renders: total(t.renders), mounts: total(t.mounts), gestures: gestures.reconfigured, ms: 0, who: top(t.mounts), all: top(t.mounts, 200), home: 0, homeWho: '' };
        times.push(spent);
        // What is built after the first frame: the pages beside Home.
        take(); spent = 0; gestures.reconfigured = 0;
        await act(settled);
        const later = take();
        after ??= { scenario: 'After the first frame: the pages beside Home', commits: later.commits, renders: total(later.renders), mounts: total(later.mounts), gestures: gestures.reconfigured, ms: 0, who: top(later.mounts), all: top(later.mounts, 200), home: 0, homeWho: '' };
        afterTimes.push(spent);
        await act(async () => { tree.unmount(); });
      }
      // The first run also pays for loading modules; the median leaves it out.
      rows.push({ ...row!, ms: Math.round(median(times) * 10) / 10 });
      rows.push({ ...after!, ms: Math.round(median(afterTimes) * 10) / 10 });
    }

    await measure('Timeline: next day (arrow; same work as a swipe landing)', tree => press(tree, /^Next$/));
    await measure('Timeline: a swipe is released (the day it heads for is announced)', tree => {
      const s = useStore.getState();
      const carousel = tree.root.findAll(n => typeof n.props.onPreview === 'function' && typeof n.props.renderPage === 'function')[0];
      if (!carousel) throw new Error('no carousel');
      (carousel.props.onPreview as (d: number) => void)(addDays(s.selectedDay, 1, s.settings.timeZone));
    });
    await measure('Timeline: the third day forward in a row', tree => press(tree, /^Next$/), async tree => { await act(async () => press(tree, /^Next$/)); await act(async () => press(tree, /^Next$/)); });
    await measure('Home: pick tomorrow on the week card', () => { const s = useStore.getState(); s.selectDay(addDays(s.selectedDay, 1, s.settings.timeZone)); });
    await measure('Go from Home to the Timeline', () => useStore.getState().requestPage(2));
    await measure('Timeline: switch to the week view', () => useStore.getState().setTimelineView('week'));
    await measure('A toast appears', () => useStore.getState().showToast('Saved'));
    await measure('Complete the top task', () => { const s = useStore.getState(); const t = s.tasks.find(x => x.status !== 'done'); if (t) s.complete(t.id); });
    await measure('Five minutes pass (clock tick)', () => useStore.setState(s => ({ now: s.now + 5 * MINUTE })));
    await measure('Energy curve off', tree => press(tree, /^Energy curve$/));
    await measure('Calendar read that found nothing new', () => {
      const s = useStore.getState();
      useStore.setState({ demo: false });
      s.setCalendarEvents(s.events.filter(e => e.source !== 'parabolic').map(e => ({ ...e })));
    });

    const head = `| Scenario | Commits | Components re-rendered | of them in Home | Mounted | Gestures set up again | Render ms (median of ${RUNS}) | Most re-rendered (mounted, for the first row) |\n| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |`;
    const table = [head, ...rows.map(r => `| ${r.scenario} | ${r.commits} | ${r.renders} | ${r.home} | ${r.mounts} | ${r.gestures} | ${r.ms} | ${r.who} |`)].join('\n');
    console.log(`\n${table}\n`);
    const out = fileURLToPath(new URL('../../../../docs/perf/', import.meta.url));
    mkdirSync(out, { recursive: true });
    writeFileSync(`${out}render-latest.json`, `${JSON.stringify(rows, null, 2)}\n`);
    expect(rows.length).toBeGreaterThan(0);
  });

  // The sections read their own slice of the store; this makes sure none of them was left showing the old day.
  it('keeps every part of Home that shows the day in step with the picked day', async () => {
    const { useStore, start, App } = await world();
    start();
    let tree!: ReactTestRenderer;
    await act(async () => { tree = create(<App />); });
    await act(settled);
    const text = () => JSON.stringify(tree.toJSON());
    const before = useStore.getState();
    expect(text()).toMatch(/Good (morning|afternoon|evening)\./);
    const tomorrow = addDays(before.selectedDay, 1, before.settings.timeZone);
    await act(async () => { useStore.getState().selectDay(tomorrow); });
    expect(text()).toContain('Tomorrow.');
    const w = toWall(tomorrow, before.settings.timeZone);
    expect(text()).toContain(`${w.day} ${MONTH_NAMES[w.month - 1]}. Go to today.`);
    expect(text()).toContain(`${w.day} ${MONTH_NAMES[w.month - 1]}. Scroll to top.`);
    expect(text()).not.toMatch(/Good (morning|afternoon|evening)\./);
    await act(async () => { useStore.getState().selectDay(before.selectedDay); });
    expect(text()).toMatch(/Good (morning|afternoon|evening)\./);
    await act(async () => { tree.unmount(); });
  });
});
