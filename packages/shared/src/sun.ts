/**
 * Sunrise, solar noon and sunset for a place and a local day, from the standard sunrise equation.
 * Pure: no clock and no network. Accurate to a few minutes, which is all an interface needs.
 */
import { fromWall, toWall } from './time';
import type { Instant } from './types';

export interface SunTimes {
  sunrise: Instant;
  solarNoon: Instant;
  sunset: Instant;
}

const DAY_MS = 86_400_000;
const J1970 = 2440587.5; // Julian date of the Unix epoch
const J2000 = 2451545; // Julian date of 2000-01-01 12:00 TT
const TILT = 23.4397; // the Earth's axial tilt
const HORIZON = -0.833; // the sun's centre at sunrise, allowing for refraction and its own radius

const rad = (d: number) => (d * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;
const toInstant = (julian: number): Instant => Math.round((julian - J1970) * DAY_MS);

/**
 * Sun times for the local calendar day containing `t`, or null when the sun does not rise or set
 * that day (polar day and polar night). `lat` is positive north, `lon` positive east.
 */
export function sunTimes(t: Instant, lat: number, lon: number, timeZone: string): SunTimes | null {
  const w = toWall(t, timeZone);
  const localNoon = fromWall(w.year, w.month, w.day, 12, 0, timeZone);
  // The solar day whose transit falls nearest local noon, so results stay on the asked day near the date line.
  const n = Math.round(localNoon / DAY_MS + J1970 - J2000 + lon / 360);
  const mean = n - lon / 360;
  const anomaly = (357.5291 + 0.98560028 * mean) % 360;
  const m = rad(anomaly);
  const centre = 1.9148 * Math.sin(m) + 0.02 * Math.sin(2 * m) + 0.0003 * Math.sin(3 * m);
  const ecliptic = rad((anomaly + centre + 180 + 102.9372) % 360);
  const transit = J2000 + mean + 0.0053 * Math.sin(m) - 0.0069 * Math.sin(2 * ecliptic);
  const declination = Math.asin(Math.sin(ecliptic) * Math.sin(rad(TILT)));
  const phi = rad(lat);
  const cosHour = (Math.sin(rad(HORIZON)) - Math.sin(phi) * Math.sin(declination)) / (Math.cos(phi) * Math.cos(declination));
  if (cosHour < -1 || cosHour > 1) return null;
  const halfDay = deg(Math.acos(cosHour)) / 360;
  return { sunrise: toInstant(transit - halfDay), solarNoon: toInstant(transit), sunset: toInstant(transit + halfDay) };
}
