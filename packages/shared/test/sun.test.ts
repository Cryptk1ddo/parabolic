import { describe, expect, it } from 'vitest';
import { HOUR, MINUTE, fromWall, sunTimes, toWall, type SunTimes } from '../src';

const LONDON = { lat: 51.51, lon: -0.13, tz: 'Europe/London' };
const NEW_YORK = { lat: 40.71, lon: -74.01, tz: 'America/New_York' };
const SYDNEY = { lat: -33.87, lon: 151.21, tz: 'Australia/Sydney' };
const TROMSO = { lat: 69.65, lon: 18.96, tz: 'Europe/Oslo' };

type Where = typeof LONDON;
const on = (w: Where, y: number, m: number, d: number) => sunTimes(fromWall(y, m, d, 12, 0, w.tz), w.lat, w.lon, w.tz);
const must = (s: SunTimes | null): SunTimes => { if (!s) throw new Error('expected sun times'); return s; };
const hm = (t: number, tz: string) => { const x = toWall(t, tz); return x.hour * 60 + x.minute; };
const at = (h: number, m: number) => h * 60 + m;

describe('sun times', () => {
  it.each([
    ['London at midsummer', LONDON, 2026, 6, 21, at(4, 43), at(21, 21)],
    ['London at midwinter', LONDON, 2026, 12, 21, at(8, 4), at(15, 53)],
    ['New York in summer', NEW_YORK, 2026, 7, 1, at(5, 30), at(20, 31)],
    ['Sydney in its summer', SYDNEY, 2026, 12, 21, at(5, 41), at(20, 5)],
  ])('matches published times for %s, within five minutes', (_n, w, y, m, d, rise, set) => {
    const s = must(on(w, y, m, d));
    expect(Math.abs(hm(s.sunrise, w.tz) - rise)).toBeLessThanOrEqual(5);
    expect(Math.abs(hm(s.sunset, w.tz) - set)).toBeLessThanOrEqual(5);
  });

  it('puts solar noon between sunrise and sunset', () => {
    const s = must(on(LONDON, 2026, 6, 21));
    expect(s.sunrise).toBeLessThan(s.solarNoon);
    expect(s.solarNoon).toBeLessThan(s.sunset);
    expect(Math.abs(hm(s.solarNoon, LONDON.tz) - at(13, 2))).toBeLessThanOrEqual(5);
  });

  it('gives the same answer for any moment of the same local day', () => {
    const early = sunTimes(fromWall(2026, 3, 10, 0, 5, LONDON.tz), LONDON.lat, LONDON.lon, LONDON.tz);
    const late = sunTimes(fromWall(2026, 3, 10, 23, 55, LONDON.tz), LONDON.lat, LONDON.lon, LONDON.tz);
    expect(early).toEqual(late);
  });

  it('moves the clock time by an hour across a spring change, not the sun', () => {
    const before = must(on(LONDON, 2026, 3, 28));
    const after = must(on(LONDON, 2026, 3, 29));
    expect(hm(after.sunrise, LONDON.tz) - hm(before.sunrise, LONDON.tz)).toBeGreaterThan(55);
    expect(Math.abs(after.sunrise - before.sunrise - 24 * HOUR)).toBeLessThan(5 * MINUTE);
  });

  it('moves the clock time back an hour across an autumn change', () => {
    const before = must(on(NEW_YORK, 2026, 10, 31));
    const after = must(on(NEW_YORK, 2026, 11, 1));
    expect(hm(before.sunrise, NEW_YORK.tz) - hm(after.sunrise, NEW_YORK.tz)).toBeGreaterThan(55);
    expect(Math.abs(after.sunrise - before.sunrise - 24 * HOUR)).toBeLessThan(5 * MINUTE);
  });

  it.each([
    ['Auckland', -36.85, 174.76, 'Pacific/Auckland'],
    ['Apia', -13.83, -171.76, 'Pacific/Apia'],
    ['Honolulu', 21.31, -157.86, 'Pacific/Honolulu'],
  ])('keeps all three times on the asked local day near the date line: %s', (_n, lat, lon, tz) => {
    const s = must(sunTimes(fromWall(2026, 11, 5, 12, 0, tz), lat, lon, tz));
    for (const t of [s.sunrise, s.solarNoon, s.sunset]) expect(toWall(t, tz)).toMatchObject({ year: 2026, month: 11, day: 5 });
  });

  it('returns no sun times during polar day and polar night', () => {
    expect(on(TROMSO, 2026, 6, 21)).toBeNull();
    expect(on(TROMSO, 2026, 12, 21)).toBeNull();
  });

  it('returns sun times at the same place outside those seasons', () => {
    expect(on(TROMSO, 2026, 3, 21)).not.toBeNull();
  });

  it('gives a nearly twelve-hour day at the equator', () => {
    const s = must(on({ lat: -0.18, lon: -78.47, tz: 'America/Guayaquil' }, 2026, 3, 20));
    expect(Math.abs(s.sunset - s.sunrise - 12 * HOUR)).toBeLessThan(15 * MINUTE);
  });
});
