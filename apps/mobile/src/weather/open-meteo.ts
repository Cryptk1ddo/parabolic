import { WeatherError, roundCoord, type Forecast, type HourForecast, type Place, type WeatherProvider } from './types';

const GEOCODE = 'https://geocoding-api.open-meteo.com/v1/search';
const FORECAST = 'https://api.open-meteo.com/v1/forecast';

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

/** Turns a geocoding reply into places, rounding coordinates. A reply with no `results` is an empty list, not an error. */
export function parsePlaces(json: unknown): Place[] {
  if (!isObj(json)) throw new WeatherError('Unexpected search reply');
  const results = json.results;
  if (results == null) return [];
  if (!Array.isArray(results)) throw new WeatherError('Unexpected search reply');
  const out: Place[] = [];
  for (const r of results) {
    if (!isObj(r) || typeof r.name !== 'string' || !isNum(r.latitude) || !isNum(r.longitude)) continue;
    const detail = [r.admin1, r.country].filter((x): x is string => typeof x === 'string' && x !== r.name).join(', ');
    out.push({ name: r.name, detail: detail || undefined, lat: roundCoord(r.latitude), lon: roundCoord(r.longitude) });
  }
  return out;
}

/** Turns a forecast reply (requested with `timeformat=unixtime`) into a `Forecast`. Hours with missing values are dropped, never guessed. */
export function parseForecast(json: unknown, place: Place, fetchedAt: number): Forecast {
  if (!isObj(json) || !isObj(json.current) || !isObj(json.hourly)) throw new WeatherError('Unexpected forecast reply');
  const { current, hourly } = json;
  if (!isNum(current.temperature_2m) || !isNum(current.weather_code)) throw new WeatherError('Unexpected forecast reply');
  const { time, temperature_2m: temp, precipitation: precip, precipitation_probability: prob, weather_code: code } = hourly;
  if (!Array.isArray(time) || !Array.isArray(temp) || !Array.isArray(precip) || !Array.isArray(code)) throw new WeatherError('Unexpected forecast reply');
  const hours: HourForecast[] = [];
  time.forEach((t, i) => {
    const tempC = temp[i];
    const precipMm = precip[i];
    const c = code[i];
    const p = Array.isArray(prob) ? prob[i] : undefined;
    if (isNum(t) && isNum(tempC) && isNum(precipMm) && isNum(c)) hours.push({ at: t * 1000, tempC, precipMm, probability: isNum(p) ? p : null, code: c });
  });
  return { place, fetchedAt, current: { tempC: current.temperature_2m, code: current.weather_code }, hours };
}

async function getJson(url: string, signal?: AbortSignal): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(url, { signal });
  } catch (e) {
    if (signal?.aborted) throw e;
    throw new WeatherError('No connection');
  }
  if (!res.ok) throw new WeatherError(`Weather service replied ${res.status}`);
  return res.json();
}

/**
 * Open-Meteo: no key, hourly precipitation. Its free tier is for non-commercial use only, so this is the
 * development source; a licence or another provider is needed before release.
 */
export const openMeteo: WeatherProvider = {
  id: 'open-meteo',
  async search(query, signal) {
    const q = query.trim();
    if (q.length < 2) return [];
    return parsePlaces(await getJson(`${GEOCODE}?name=${encodeURIComponent(q)}&count=6&language=en&format=json`, signal));
  },
  async forecast(place, signal) {
    const url = `${FORECAST}?latitude=${place.lat}&longitude=${place.lon}&current=temperature_2m,weather_code`
      + '&hourly=temperature_2m,precipitation,precipitation_probability,weather_code&forecast_days=2&timeformat=unixtime&timezone=auto';
    return parseForecast(await getJson(url, signal), place, Date.now());
  },
};
