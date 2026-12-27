import { useEffect, useState } from 'react';
import { fetchWeather } from '../lib/api';
import type { WeatherSnapshot } from '../lib/api';

/**
 * The latest BOM observation at or before `at` from the station nearest `lat`/`lng`. Null while
 * loading, when nothing has been captured at or before `at`, or when no station reported.
 */
export function useWeather(at: number | null, lat: number, lng: number): WeatherSnapshot | null {
    const [weather, setWeather] = useState<WeatherSnapshot | null>(null);

    useEffect(() => {
        if (at == null) {
            return;
        }
        let cancelled = false;
        fetchWeather(at, lat, lng)
            .then((snapshot) => {
                if (!cancelled) {
                    setWeather(snapshot);
                }
            })
            .catch(() => {
                /* transient fetch errors are ignored */
            });
        return () => {
            cancelled = true;
        };
    }, [at, lat, lng]);

    return weather;
}
