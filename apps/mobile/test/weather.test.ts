import { describe, expect, it } from 'vitest';
import { HOUR, MINUTE, addDays, fromWall } from '@parabolic/shared';
import { parseForecast, parsePlaces } from '../src/weather/open-meteo';
import { columnRainSpan, conditionOf, hasRainOnDay, rainClipStart, rainOnDay, rainSpanOnDay, rainToday, rainWindows, umbrellaText } from '../src/weather/rain';
import { createWeatherStore } from '../src/state/weather';
import { wallMinute } from '../src/state/timeline';
import type { Forecast, HourForecast, Place, WeatherProvider } from '../src/weather/types';

const TZ = 'Europe/Rome';
const D0 = fromWall(2026, 10, 20, 0, 0, TZ);
const at = (h: number) => D0 + h * HOUR;
const hour = (h: number, mm: number, prob: number | null = 80): HourForecast => ({ at: at(h), tempC: 12, precipMm: mm, probability: prob, code: mm > 0 ? 61 : 3 });

describe('open-meteo parsing', () => {
  it('rounds coordinates to 0.1 degree and keeps only what is needed', () => {
    const places = parsePlaces({ results: [{ id: 1, name: 'Rome', latitude: 41.89193, longitude: 12.51133, country: 'Italy', admin1: 'Latium' }, { name: 'Broken' }] });
    expect(places).toEqual([{ name: 'Rome', detail: 'Latium, Italy', lat: 41.9, lon: 12.5 }]);
  });

  it('treats a search with no results as empty and a malformed reply as an error', () => {
    expect(parsePlaces({ generationtime_ms: 1 })).toEqual([]);
    expect(() => parsePlaces('nope')).toThrow();
  });

  it('turns a forecast reply into hours in epoch ms and drops incomplete hours', () => {
    const place: Place = { name: 'Rome', lat: 41.9, lon: 12.5 };
    const f = parseForecast({
      current: { temperature_2m: 9.4, weather_code: 61 },
      hourly: { time: [1000, 4600, 8200], temperature_2m: [9, 10, null], precipitation: [0, 1.2, 0], precipitation_probability: [10, 90, 0], weather_code: [3, 61, 3] },
    }, place, 5);
    expect(f.current).toEqual({ tempC: 9.4, code: 61 });
    expect(f.hours).toEqual([{ at: 1_000_000, tempC: 9, precipMm: 0, probability: 10, code: 3 }, { at: 4_600_000, tempC: 10, precipMm: 1.2, probability: 90, code: 61 }]);
    expect(() => parseForecast({ current: {} }, place, 5)).toThrow();
  });
});

describe('daily rain span', () => {
  it('returns no span when the day has no rain', () => {
    expect(rainSpanOnDay([], at(0), at(24))).toBeNull();
    expect(rainSpanOnDay([{ start: at(24), end: at(25) }], at(0), at(24))).toBeNull();
  });

  it('spans the earliest start and latest end across separate rain windows', () => {
    const windows = [{ start: at(17), end: at(20) }, { start: at(8), end: at(10) }];
    expect(rainSpanOnDay(windows, at(0), at(24))).toEqual({ start: at(8), end: at(20) });
  });

  it('clips rain to both boundaries of the day', () => {
    expect(rainSpanOnDay([{ start: at(-1), end: at(25) }], at(0), at(24))).toEqual({ start: at(0), end: at(24) });
  });

  it('clips ongoing rain and omits rain that has already ended', () => {
    const windows = [{ start: at(8), end: at(12) }];
    expect(rainSpanOnDay(windows, at(0), at(24), at(10))).toEqual({ start: at(10), end: at(12) });
    expect(rainSpanOnDay(windows, at(0), at(24), at(12))).toBeNull();
  });

  it('clips a rain window across midnight to each local day', () => {
    const windows = [{ start: at(23), end: at(26) }];
    expect(rainSpanOnDay(windows, at(0), at(24))).toEqual({ start: at(23), end: at(24) });
    expect(rainSpanOnDay(windows, at(24), at(48))).toEqual({ start: at(24), end: at(26) });
  });

  it('clips rain at local midnight after a 25-hour day in Europe/Rome', () => {
    const start = fromWall(2026, 10, 25, 0, 0, TZ);
    const end = addDays(start, 1, TZ);
    const rainStart = fromWall(2026, 10, 25, 23, 30, TZ);
    expect(end - start).toBe(25 * HOUR);
    expect(rainSpanOnDay([{ start: rainStart, end: end + HOUR }], start, end)).toEqual({ start: rainStart, end });
  });
});

describe('rain', () => {
  it('merges consecutive wet hours and ignores drizzle and unlikely showers', () => {
    const hours = [hour(15, 0), hour(16, 0.1), hour(17, 0.8), hour(18, 1.5), hour(19, 0.4), hour(20, 0), hour(21, 2, 20)];
    expect(rainWindows(hours)).toEqual([{ start: at(17), end: at(20) }]);
  });

  it('finds rain still to come today, clipped to now and to the end of the day', () => {
    const w = rainWindows([hour(17, 1), hour(18, 1)]);
    expect(rainToday(w, at(9), TZ)).toEqual({ start: at(17), end: at(19), raining: false });
    expect(rainToday(w, at(17.5), TZ)).toEqual({ start: at(17.5), end: at(19), raining: true });
    expect(rainToday(w, at(20), TZ)).toBeNull();
    expect(rainToday(rainWindows([hour(26, 2)]), at(9), TZ)).toBeNull();
  });

  it('words the umbrella line for coming and current rain', () => {
    expect(umbrellaText({ start: at(17), end: at(20), raining: false }, TZ)).toEqual({ title: 'Take an umbrella', detail: 'rain is forecast from 17:00 to 20:00' });
    expect(umbrellaText({ start: at(17), end: at(20), raining: true }, TZ).detail).toBe('it is raining until 20:00');
  });

  it('clips rain windows to a day and, for today, to what is still to come', () => {
    const w = [{ start: at(-2), end: at(1) }, { start: at(17), end: at(20) }, { start: at(23), end: at(27) }];
    expect(rainOnDay(w, at(0), at(24))).toEqual([{ start: at(0), end: at(1) }, { start: at(17), end: at(20) }, { start: at(23), end: at(24) }]);
    expect(rainOnDay(w, at(0), at(24), at(18))).toEqual([{ start: at(18), end: at(20) }, { start: at(23), end: at(24) }]);
  });

  it('keeps rainClipStart stable outside active rain and equivalent to rainOnDay at every boundary', () => {
    const d0 = at(0);
    const d1 = at(24);
    const w = [{ start: at(9), end: at(11) }, { start: at(17), end: at(20) }];
    // Off-today always stays at d0.
    expect(rainClipStart(w, d0, at(18), false)).toBe(d0);
    // Before and exactly at first window start stays at d0.
    expect(rainClipStart(w, d0, at(7), true)).toBe(d0);
    expect(rainClipStart(w, d0, at(9), true)).toBe(d0);
    // Inside a window tracks now.
    expect(rainClipStart(w, d0, at(10), true)).toBe(at(10));
    // Exactly at window end and between windows stays clamped to the finished window's end.
    expect(rainClipStart(w, d0, at(11), true)).toBe(at(11));
    expect(rainClipStart(w, d0, at(14), true)).toBe(at(11));
    expect(rainClipStart(w, d0, at(17), true)).toBe(at(11));
    // Inside second window tracks now; after both windows stays clamped to the last finished end.
    expect(rainClipStart(w, d0, at(18.5), true)).toBe(at(18.5));
    expect(rainClipStart(w, d0, at(20), true)).toBe(at(20));
    expect(rainClipStart(w, d0, at(22), true)).toBe(at(20));
    // Empty list always returns d0.
    expect(rainClipStart([], d0, at(12), true)).toBe(d0);
    // Equivalence check across every boundary hour.
    for (const h of [0, 7, 9, 10, 11, 14, 17, 18.5, 20, 22]) {
      const from = rainClipStart(w, d0, at(h), true);
      expect(rainOnDay(w, d0, d1, from)).toEqual(rainOnDay(w, d0, d1, at(h)));
    }
  });

  it('reports whether any rain window overlaps a local day', () => {
    const d0 = at(0);
    const d1 = at(24);
    expect(hasRainOnDay([], d0, d1)).toBe(false);
    expect(hasRainOnDay([{ start: at(-2), end: d0 }, { start: d1, end: at(26) }], d0, d1)).toBe(false);
    expect(hasRainOnDay([{ start: at(-1), end: at(1) }], d0, d1)).toBe(true);
    expect(hasRainOnDay([{ start: at(17), end: at(20) }], d0, d1)).toBe(true);
    expect(hasRainOnDay([{ start: at(23), end: at(26) }], d0, d1)).toBe(true);
  });

  it('positions multi-day column rain bands by wall-clock minutes, including DST transitions', () => {
    // Regular 24-hour day, including a band reaching local midnight.
    expect(columnRainSpan({ start: at(17), end: at(20) }, at(0), at(24), TZ)).toEqual({ startMin: 17 * 60, durMin: 180 });
    expect(columnRainSpan({ start: at(23), end: at(24) }, at(0), at(24), TZ)).toEqual({ startMin: 23 * 60, durMin: 60 });
    expect(columnRainSpan({ start: at(17) + 25 * MINUTE, end: at(19) }, at(0), at(24), TZ)).toEqual({ startMin: 17 * 60 + 25, durMin: 95 });

    // Spring-forward DST day in Europe/Rome (2026-03-29: 02:00 jumps to 03:00).
    const spring0 = fromWall(2026, 3, 29, 0, 0, TZ);
    const spring1 = addDays(spring0, 1, TZ);
    const springStart = fromWall(2026, 3, 29, 1, 0, TZ);
    const springEnd = fromWall(2026, 3, 29, 4, 0, TZ);
    expect(columnRainSpan({ start: springStart, end: springEnd }, spring0, spring1, TZ)).toEqual({ startMin: 60, durMin: 180 });

    // Fall-back DST day in Europe/Rome (2026-10-25: 02:00–03:00 repeats).
    const fall0 = fromWall(2026, 10, 25, 0, 0, TZ);
    const fall1 = addDays(fall0, 1, TZ);
    expect(columnRainSpan({ start: fromWall(2026, 10, 25, 1, 0, TZ), end: fromWall(2026, 10, 25, 4, 0, TZ) }, fall0, fall1, TZ)).toEqual({ startMin: 60, durMin: 180 });
    // First repeated hour (02:00 CEST → 02:00 CET) has no wall-clock length, exactly as a block over it would.
    const foldStart = fromWall(2026, 10, 25, 1, 0, TZ) + HOUR;
    const foldEnd = foldStart + HOUR;
    expect(columnRainSpan({ start: foldStart, end: foldEnd }, fall0, fall1, TZ)).toEqual({ startMin: 120, durMin: 0 });
  });

  it('places column rain bands where the column places blocks over the same instants, DST days included', () => {
    const days = [fromWall(2026, 11, 20, 0, 0, TZ), fromWall(2026, 3, 29, 0, 0, TZ), fromWall(2026, 10, 25, 0, 0, TZ)];
    for (const d0 of days) {
      const d1 = addDays(d0, 1, TZ);
      for (let a = d0 - HOUR; a < d1 + HOUR; a += 30 * MINUTE) {
        for (const len of [30 * MINUTE, HOUR, 3 * HOUR]) {
          const m = wallMinute(a, d0, TZ);
          const blockDur = Math.max(0, wallMinute(a + len, d0, TZ) - m);
          expect(columnRainSpan({ start: a, end: a + len }, d0, d1, TZ)).toEqual({ startMin: m, durMin: blockDur });
        }
      }
    }
  });

  it('maps weather codes to the three pictures', () => {
    expect([0, 1, 2, 3, 45, 61, 73, 81, 95].map(conditionOf)).toEqual(['clear', 'clear', 'cloud', 'cloud', 'cloud', 'rain', 'cloud', 'rain', 'rain']);
  });
});

describe('weather store', () => {
  const place: Place = { name: 'Rome', lat: 41.9, lon: 12.5 };
  const forecastAt = (fetchedAt: number, p: Place = place): Forecast => ({ place: p, fetchedAt, current: { tempC: 9, code: 3 }, hours: [] });
  const provider = (impl: (p: Place) => Promise<Forecast>): WeatherProvider & { calls: number } => {
    const p = { id: 'fake', calls: 0, search: async () => [], forecast: async (pl: Place) => { p.calls++; return impl(pl); } };
    return p;
  };

  it('fetches when a place is chosen and does not refetch while fresh', async () => {
    let now = 1_000;
    const p = provider(async () => forecastAt(now));
    const store = createWeatherStore(p, () => now);
    await store.getState().setPlace(place);
    expect(store.getState()).toMatchObject({ status: 'ready', forecast: { fetchedAt: 1_000 } });
    now += 60_000;
    await store.getState().refresh();
    expect(p.calls).toBe(1);
    now += 31 * 60_000;
    await store.getState().refresh();
    expect(p.calls).toBe(2);
  });

  it('keeps the last forecast and reports an error when a refresh fails', async () => {
    let fail = false;
    const store = createWeatherStore(provider(async () => { if (fail) throw new Error('offline'); return forecastAt(1); }), () => 10 ** 9);
    await store.getState().setPlace(place);
    fail = true;
    await store.getState().refresh(true);
    expect(store.getState()).toMatchObject({ status: 'error', forecast: { fetchedAt: 1 } });
  });

  it('ignores a reply for a place that was replaced, and forgets the forecast when the place is cleared', async () => {
    const releases: ((f: Forecast) => void)[] = [];
    const slow = provider(() => new Promise<Forecast>(r => { releases.push(r); }));
    const milan: Place = { name: 'Milan', lat: 45.5, lon: 9.2 };
    const store = createWeatherStore(slow, () => 0);
    const first = store.getState().setPlace(place);
    const second = store.getState().setPlace(milan);
    releases[0]!(forecastAt(1));
    releases[1]!(forecastAt(2, milan));
    await Promise.all([first, second]);
    expect(store.getState().place?.name).toBe('Milan');
    expect(store.getState().forecast).toMatchObject({ place: { name: 'Milan' }, fetchedAt: 2 });
    await store.getState().setPlace(null);
    expect(store.getState()).toMatchObject({ place: null, forecast: null, status: 'idle' });
  });
});
