import type { Instant } from '@parabolic/shared';

/**
 * A place the person chose. Coordinates are rounded to 0.1 degree (about 11 km) when the place is made,
 * so nothing more precise than that ever leaves the phone or is kept.
 */
export interface Place {
  name: string;
  /** Region and country, for telling two towns of the same name apart. */
  detail?: string;
  lat: number;
  lon: number;
}

export interface HourForecast {
  /** Start of the hour. */
  at: Instant;
  tempC: number;
  precipMm: number;
  /** 0..100, when the provider gives one. */
  probability: number | null;
  /** WMO weather code. */
  code: number;
}

export interface Forecast {
  place: Place;
  fetchedAt: Instant;
  current: { tempC: number; code: number };
  hours: HourForecast[];
}

/**
 * Where weather comes from. The app depends on this, not on a vendor, so the source can change
 * (Open-Meteo for development; MET Norway or WeatherKit later) without touching a screen.
 * Only a city name (search) or rounded coordinates (forecast) are ever sent. No task, calendar or health data.
 */
export interface WeatherProvider {
  readonly id: string;
  search(query: string, signal?: AbortSignal): Promise<Place[]>;
  forecast(place: Place, signal?: AbortSignal): Promise<Forecast>;
}

export class WeatherError extends Error {}

export const roundCoord = (v: number) => Math.round(v * 10) / 10;
