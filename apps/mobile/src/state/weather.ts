import { useEffect } from 'react';
import { create } from 'zustand';
import { openMeteo } from '../weather/open-meteo';
import type { Forecast, Place, WeatherProvider } from '../weather/types';

export const FORECAST_STALE_MS = 30 * 60 * 1000;

export interface WeatherState {
  place: Place | null;
  forecast: Forecast | null;
  status: 'idle' | 'loading' | 'ready' | 'error';
  setPlace(p: Place | null): Promise<void>;
  /** Fetches when there is a place and the forecast is missing or older than 30 minutes (or `force`). */
  refresh(force?: boolean): Promise<void>;
}

/**
 * The chosen place and its forecast, in memory only. The provider and clock are injected so the store is
 * testable without a network. A failed fetch keeps the last forecast and says `error`; nothing is invented.
 */
export function createWeatherStore(provider: WeatherProvider, clock: () => number = Date.now) {
  let request = 0;
  return create<WeatherState>((set, get) => ({
    place: null, forecast: null, status: 'idle',
    async setPlace(p) {
      request++;
      set({ place: p, forecast: null, status: p ? 'loading' : 'idle' });
      if (p) await get().refresh(true);
    },
    async refresh(force = false) {
      const { place, forecast } = get();
      if (!place) return;
      if (!force && forecast && clock() - forecast.fetchedAt < FORECAST_STALE_MS) return;
      const id = ++request;
      set({ status: 'loading' });
      try {
        const f = await provider.forecast(place);
        if (id === request && get().place === place) set({ forecast: f, status: 'ready' });
      } catch {
        if (id === request) set({ status: 'error' });
      }
    },
  }));
}

export const useWeather = createWeatherStore(openMeteo);

/** Keeps the forecast fresh while a screen that shows it is mounted. */
export function useWeatherRefresh() {
  const place = useWeather(s => s.place);
  useEffect(() => {
    if (!place) return;
    void useWeather.getState().refresh();
    const id = setInterval(() => void useWeather.getState().refresh(), FORECAST_STALE_MS);
    return () => clearInterval(id);
  }, [place]);
}
