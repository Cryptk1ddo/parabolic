import { act, createElement } from 'react';
import { describe, expect, it } from 'vitest';
import { HOUR, MINUTE, addDays, startOfDay, toWall } from '@parabolic/shared';
import type { Forecast, HourForecast } from '@/weather/types';
import { flushFrames, withMounted, world } from './setup';
import { WINDOW } from './stubs';
import { take } from './counter';

const place = { name: 'Rome', lat: 41.9, lon: 12.5 };

function wetHour(at: number): HourForecast {
  return { at, tempC: 12, precipMm: 1.4, probability: 85, code: 61 };
}

function makeForecast(hours: HourForecast[], fetchedAt: number): Forecast {
  return { place, fetchedAt, current: { tempC: 12, code: 61 }, hours };
}

const clock24 = (t: number, tz: string) => {
  const w = toWall(t, tz);
  return `${String(w.hour).padStart(2, '0')}:${String(w.minute).padStart(2, '0')}`;
};

function normalizedCounts(m: Map<string, number> | undefined): Record<string, number> {
  const out: Record<string, number> = {};
  if (!m) return out;
  for (const [k, v] of m) {
    const base = k.replace(/\d+$/, '');
    out[base] = (out[base] ?? 0) + v;
  }
  return out;
}

describe('multi-day column rain bands', () => {
  it('shows compact rain bands on today (clipped at now) and tomorrow in 3-day, week and landscape week views, with no chip or touch interception', async () => {
    const { useStore, start, App } = await world();
    const { useWeather } = await import('@/state/weather');
    start();
    useWeather.setState(useWeather.getInitialState(), true);

    await withMounted(createElement(App), async tree => {
      await flushFrames();
      const s0 = useStore.getState();
      const tz = s0.settings.timeZone;
      const today = startOfDay(s0.now, tz);
      const tomorrow = addDays(today, 1, tz);

      const findRain = () => tree.root.findAll(n => typeof n.type === 'string' && typeof n.props.accessibilityLabel === 'string' && /^Rain /.test(n.props.accessibilityLabel as string));

      // Switch to Week view with no forecast: no rain bands rendered.
      await act(() => { useStore.getState().setTimelineView('week'); });
      await flushFrames();
      expect(findRain()).toHaveLength(0);

      // Set a forecast with active rain right now today (2 hours covering s0.now), an evening shower today,
      // and a morning shower tomorrow.
      const nowHour = Math.floor((s0.now - today) / HOUR);
      const activeStart = today + nowHour * HOUR;
      const activeEnd = activeStart + 2 * HOUR;
      const eveningStart = today + 18 * HOUR;
      const eveningEnd = eveningStart + 2 * HOUR;
      const tomStart = tomorrow + 9 * HOUR;
      const tomEnd = tomStart + 2 * HOUR;
      const forecast = makeForecast([
        wetHour(activeStart),
        wetHour(activeStart + HOUR),
        wetHour(eveningStart),
        wetHour(eveningStart + HOUR),
        wetHour(tomStart),
        wetHour(tomStart + HOUR),
      ], s0.now);

      await act(() => { useWeather.setState({ place, forecast, status: 'ready' }); });
      await flushFrames();

      const expectedLabels = [
        `Rain ${clock24(s0.now, tz)} to ${clock24(activeEnd, tz)}. Take an umbrella.`,
        `Rain ${clock24(eveningStart, tz)} to ${clock24(eveningEnd, tz)}. Take an umbrella.`,
        `Rain ${clock24(tomStart, tz)} to ${clock24(tomEnd, tz)}. Take an umbrella.`,
      ];

      for (const view of ['week', 'three'] as const) {
        await act(() => { useStore.getState().setTimelineView(view); });
        await flushFrames();
        const bands = findRain();
        expect(bands.map(b => b.props.accessibilityLabel)).toEqual(expectedLabels);
        for (const band of bands) {
          expect(band.props.pointerEvents).toBe('none');
          // Compact bands render no chip or gutter line inside them.
          expect(band.children).toHaveLength(0);
        }
        expect(JSON.stringify(tree.toJSON())).not.toContain('· take an umbrella');
      }

      // Clearing the forecast removes all bands.
      await act(() => { useWeather.setState({ place: null, forecast: null, status: 'idle' }); });
      await flushFrames();
      expect(findRain()).toHaveLength(0);
    });

    // Landscape Week (even when timelineView is 'day') renders the same compact bands.
    const prevW = WINDOW.width;
    const prevH = WINDOW.height;
    WINDOW.width = 915;
    WINDOW.height = 412;
    try {
      start();
      const s1 = useStore.getState();
      const tz = s1.settings.timeZone;
      const today = startOfDay(s1.now, tz);
      const tomorrow = addDays(today, 1, tz);
      useWeather.setState({
        place,
        forecast: makeForecast([wetHour(today + 18 * HOUR), wetHour(tomorrow + 9 * HOUR)], s1.now),
        status: 'ready',
      });
      await withMounted(createElement(App), async tree => {
        await flushFrames();
        const bands = tree.root.findAll(n => typeof n.type === 'string' && typeof n.props.accessibilityLabel === 'string' && /^Rain /.test(n.props.accessibilityLabel as string));
        expect(bands.map(b => b.props.accessibilityLabel)).toEqual([
          `Rain ${clock24(today + 18 * HOUR, tz)} to ${clock24(today + 19 * HOUR, tz)}. Take an umbrella.`,
          `Rain ${clock24(tomorrow + 9 * HOUR, tz)} to ${clock24(tomorrow + 10 * HOUR, tz)}. Take an umbrella.`,
        ]);
        for (const band of bands) {
          expect(band.props.pointerEvents).toBe('none');
          expect(band.children).toHaveLength(0);
        }
      });
    } finally {
      WINDOW.width = prevW;
      WINDOW.height = prevH;
      useWeather.setState(useWeather.getInitialState(), true);
    }
  });

  it('isolates week-view forecast updates and clock ticks to the rain leaf components', async () => {
    const { useStore, start, App } = await world();
    const { useWeather } = await import('@/state/weather');
    start();
    useWeather.setState(useWeather.getInitialState(), true);

    await withMounted(createElement(App), async tree => {
      await flushFrames();
      const s0 = useStore.getState();
      const tz = s0.settings.timeZone;
      const today = startOfDay(s0.now, tz);
      const tomorrow = addDays(today, 1, tz);
      // Park the clock before workday start (01:10), so a 5-minute tick does not shift planned workday blocks.
      const earlyNow = today + 1 * HOUR + 10 * MINUTE;
      await act(() => {
        useStore.setState({ now: earlyNow });
        useStore.getState().setTimelineView('week');
      });
      await flushFrames();

      const lateStart = today + 18 * HOUR;
      const activeStart = today + 1 * HOUR;
      const tomStart = tomorrow + 9 * HOUR;

      // 1. Forecast arrives with rain on today (18:00–19:00) and tomorrow (09:00–10:00):
      // DayColumn and Block never re-render, and only the 2 wet columns' ColumnRainBands re-render.
      take();
      await act(() => {
        useWeather.setState({
          place,
          forecast: makeForecast([wetHour(lateStart), wetHour(tomStart)], earlyNow),
          status: 'ready',
        });
      });
      await flushFrames();
      const onForecast = normalizedCounts(take().screens.get('DayPage'));
      expect(onForecast).toEqual({ ColumnRainBands: 2 });

      // 2. Clock ticks 5 minutes outside active rain: neither DayColumn nor any rain leaf re-renders.
      take();
      await act(() => { useStore.setState(s => ({ now: s.now + 5 * MINUTE })); });
      await flushFrames();
      const onDryTick = normalizedCounts(take().screens.get('DayPage'));
      expect(onDryTick.DayColumn ?? 0).toBe(0);
      expect(onDryTick.Block ?? 0).toBe(0);
      expect(onDryTick.ColumnRainBands ?? 0).toBe(0);
      expect(onDryTick.ActiveColumnRainBands ?? 0).toBe(0);
      expect(onDryTick.RainBand ?? 0).toBe(0);

      // 3. Forecast updates to active rain right now today (01:00–03:00) + tomorrow (09:00–10:00),
      // then clock ticks 5 minutes during active rain: only today's ActiveColumnRainBands and RainBand re-render
      // (never DayColumn, Block, ColumnRainBands, or tomorrow's band).
      const now1 = useStore.getState().now;
      await act(() => {
        useWeather.setState({
          place,
          forecast: makeForecast([wetHour(activeStart), wetHour(activeStart + HOUR), wetHour(tomStart)], now1),
          status: 'ready',
        });
      });
      await flushFrames();

      take();
      await act(() => { useStore.setState(s => ({ now: s.now + 5 * MINUTE })); });
      await flushFrames();
      const onWetTick = normalizedCounts(take().screens.get('DayPage'));
      expect(onWetTick.DayColumn ?? 0).toBe(0);
      expect(onWetTick.Block ?? 0).toBe(0);
      expect(onWetTick.ColumnRainBands ?? 0).toBe(0);
      expect(onWetTick.ActiveColumnRainBands ?? 0).toBe(1);
      expect(onWetTick.RainBand ?? 0).toBe(1);

      // Today's band reflects the advanced clock time in its accessibility label.
      const now2 = useStore.getState().now;
      const labels = tree.root
        .findAll(n => typeof n.type === 'string' && typeof n.props.accessibilityLabel === 'string' && /^Rain /.test(n.props.accessibilityLabel as string))
        .map(n => n.props.accessibilityLabel);
      expect(labels).toContain(`Rain ${clock24(now2, tz)} to ${clock24(activeStart + 2 * HOUR, tz)}. Take an umbrella.`);
    });
  });
});
