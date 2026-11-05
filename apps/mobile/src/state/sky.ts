import { LOW_CAPACITY_THRESHOLD } from '@parabolic/scheduler';
import { HOUR, MINUTE, addDays, atMinuteOfDay, startOfDay, sunTimes, type Instant, type SunTimes } from '@parabolic/shared';
import { home } from '../design/home-tokens';
import type { Place } from '@/weather/types';

/** One sky: the aura's stops, [bright, mid, deep, low]. */
export type Sky = readonly [string, string, string, string];

const toLinear = (c: number) => ((c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toByte = (c: number) => {
  const v = c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;
  return Math.round(Math.min(1, Math.max(0, v)) * 255);
};
const channel = (h: string, i: number) => parseInt(h.slice(i, i + 2), 16);

function toLab(h: string): [number, number, number] {
  const r = toLinear(channel(h, 1)), g = toLinear(channel(h, 3)), b = toLinear(channel(h, 5));
  const l = Math.cbrt(0.4122 * r + 0.5363 * g + 0.0514 * b);
  const m = Math.cbrt(0.2119 * r + 0.6807 * g + 0.1074 * b);
  const s = Math.cbrt(0.0883 * r + 0.2817 * g + 0.63 * b);
  return [0.2105 * l + 0.7936 * m - 0.0041 * s, 1.978 * l - 2.4286 * m + 0.4506 * s, 0.0259 * l + 0.7828 * m - 0.8087 * s];
}

function toHex([L, a, b]: [number, number, number]): string {
  const l = (L + 0.3963 * a + 0.2158 * b) ** 3, m = (L - 0.1056 * a - 0.0639 * b) ** 3, s = (L - 0.0895 * a - 1.2915 * b) ** 3;
  const rgb = [4.0767 * l - 3.3077 * m + 0.231 * s, -1.2684 * l + 2.6098 * m - 0.3413 * s, -0.0042 * l - 0.7034 * m + 1.7076 * s];
  return `#${rgb.map(v => toByte(v).toString(16).padStart(2, '0')).join('').toUpperCase()}`;
}

/** Mixes in OKLab, which keeps a blend between two skies vivid where plain RGB would go grey. */
function mix(x: string, y: string, t: number): string {
  if (t <= 0) return x;
  if (t >= 1) return y;
  const A = toLab(x), B = toLab(y);
  return toHex([A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t]);
}

/** Each sky's moment in the day, relative to the sun. Night holds from its last entry round to its first. */
function moments(sun: SunTimes): { at: Instant; sky: Sky }[] {
  const { sunrise, solarNoon, sunset } = sun;
  const { firstLight, morning, midday, afternoon, golden, sunset: dusk, blue, night } = home.sky;
  return [
    { at: sunrise - 2 * HOUR, sky: night },
    { at: sunrise - HOUR, sky: firstLight },
    { at: sunrise + HOUR, sky: morning },
    { at: solarNoon, sky: midday },
    { at: sunset - 3 * HOUR, sky: afternoon },
    { at: sunset - HOUR, sky: golden },
    { at: sunset, sky: dusk },
    { at: sunset + 40 * MINUTE, sky: blue },
    { at: sunset + 150 * MINUTE, sky: night },
  ];
}

/** Very short days and nights can put the moments out of order, or push them onto a neighbouring day. */
function fitsTheDay(list: { at: Instant }[], now: Instant, tz: string): boolean {
  const start = startOfDay(now, tz), end = addDays(start, 1, tz);
  const first = list[0], last = list[list.length - 1];
  if (!first || !last || first.at < start || last.at >= end) return false;
  return list.every((m, i) => { const prev = list[i - 1]; return !prev || prev.at < m.at; });
}

/** The fixed schedule: sunrise 07:00 and sunset 19:00 on the clock. */
const scheduled = (now: Instant, tz: string): SunTimes => ({
  sunrise: atMinuteOfDay(now, 7 * 60, tz),
  solarNoon: atMinuteOfDay(now, 13 * 60, tz),
  sunset: atMinuteOfDay(now, 19 * 60, tz),
});

/** The sky at `now`, from the real sun at the saved city, or the fixed schedule when there is none to use. */
export function skyAt(now: Instant, tz: string, place: Pick<Place, 'lat' | 'lon'> | null): Sky {
  const sun = place ? sunTimes(now, place.lat, place.lon, tz) : null;
  const real = sun ? moments(sun) : null;
  const list = real && fitsTheDay(real, now, tz) ? real : moments(scheduled(now, tz));
  const first = list[0], last = list[list.length - 1];
  if (!first || !last || now <= first.at || now >= last.at) return home.sky.night;
  for (let i = 1; i < list.length; i++) {
    const a = list[i - 1], b = list[i];
    if (!a || !b || now > b.at) continue;
    const t = (now - a.at) / (b.at - a.at);
    return [mix(a.sky[0], b.sky[0], t), mix(a.sky[1], b.sky[1], t), mix(a.sky[2], b.sky[2], t), mix(a.sky[3], b.sky[3], t)];
  }
  return home.sky.night;
}

/** The same hour's colour, dimmed: a hard day quietens the sky and leaves its hue alone. */
export const dimSky = ([bright, mid, deep, low]: Sky): Sky => [mix(bright, low, 0.62), mix(mid, low, 0.55), mix(deep, low, 0.4), low];

/** Matches the engine's own test. Low confidence never counts, because unknown is not poor (hard rule 6). */
export const isLowCapacityDay = (cap: { value: number; confidence: string }) => cap.value < LOW_CAPACITY_THRESHOLD && cap.confidence !== 'low';
