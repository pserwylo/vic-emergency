import axios from 'axios';
import logger from './logger';
import { victoriaObservationsUrl } from './config';

/** A browser-like UA; BOM blocks the default axios agent. */
const USER_AGENT =
    'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36';

/** One station's latest observation. `observedAt` is Unix seconds (UTC). */
export type WeatherObservation = {
    wmo: number;
    observedAt: number;
    airTemp: number | null;
    apparentTemp: number | null;
    relHumidity: number | null;
    rainTrace: number | null;
    windDir: string | null;
    windDirDeg: number | null;
    windSpdKmh: number | null;
    gustKmh: number | null;
};

export type WeatherStation = {
    wmo: number;
    bomId: string | null;
    name: string;
    state: string;
    lat: number;
    lon: number;
    stationType: string | null;
};

export type WeatherFeed = {
    stations: WeatherStation[];
    observations: WeatherObservation[];
};

const attributes = (tag: string): Record<string, string> => {
    const result: Record<string, string> = {};
    for (const match of tag.matchAll(/([\w-]+)="([^"]*)"/g)) {
        result[match[1]] = match[2];
    }
    return result;
};

const numberOrNull = (value: string | undefined): number | null => {
    const trimmed = value?.trim();
    if (trimmed == null || trimmed === '' || trimmed === '-') {
        return null;
    }
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
};

const textOrNull = (value: string | undefined): string | null => {
    const trimmed = value?.trim();
    return trimmed == null || trimmed === '' || trimmed === '-' ? null : trimmed;
};

/** The value of the first `<element type="...">` inside a period block. */
const elementValue = (block: string, type: string): string | undefined => {
    const match = block.match(
        new RegExp(`<element\\b[^>]*\\btype="${type}"[^>]*>([^<]*)</element>`),
    );
    return match?.[1];
};

const parseStation = (
    block: string,
): { station: WeatherStation; observation: WeatherObservation } | null => {
    const attrs = attributes(block.slice(0, block.indexOf('>')));
    const wmo = numberOrNull(attrs['wmo-id']);
    const lat = numberOrNull(attrs['lat']);
    const lon = numberOrNull(attrs['lon']);
    const periodTag = block.match(/<period\b[^>]*>/)?.[0];
    const observedAt =
        periodTag == null ? NaN : Date.parse(attributes(periodTag)['time-utc'] ?? '') / 1000;
    if (wmo == null || lat == null || lon == null || !Number.isFinite(observedAt)) {
        return null;
    }

    return {
        station: {
            wmo,
            bomId: textOrNull(attrs['bom-id']),
            name:
                textOrNull(attrs['description']) ??
                textOrNull(attrs['stn-name']) ??
                `Station ${wmo}`,
            state: (attrs['forecast-district-id'] ?? '').split('_')[0] || 'VIC',
            lat,
            lon,
            stationType: textOrNull(attrs['type']),
        },
        observation: {
            wmo,
            observedAt,
            airTemp: numberOrNull(elementValue(block, 'air_temperature')),
            apparentTemp: numberOrNull(elementValue(block, 'apparent_temp')),
            relHumidity: numberOrNull(elementValue(block, 'rel-humidity')),
            rainTrace: numberOrNull(elementValue(block, 'rainfall')),
            windDir: textOrNull(elementValue(block, 'wind_dir')),
            windDirDeg: numberOrNull(elementValue(block, 'wind_dir_deg')),
            windSpdKmh: numberOrNull(elementValue(block, 'wind_spd_kmh')),
            gustKmh: numberOrNull(elementValue(block, 'gust_kmh')),
        },
    };
};

/** Parses the state observations XML into stations and their latest observation. */
export const parseWeatherXml = (xml: string): WeatherFeed => {
    const stations: WeatherStation[] = [];
    const observations: WeatherObservation[] = [];
    for (const match of xml.matchAll(/<station\b[\s\S]*?<\/station>/g)) {
        const parsed = parseStation(match[0]);
        if (parsed != null) {
            stations.push(parsed.station);
            observations.push(parsed.observation);
        }
    }
    return { stations, observations };
};

export const fetchWeather = async (): Promise<WeatherFeed> => {
    logger.debug(`Downloading observations from ${victoriaObservationsUrl}`);
    const response = await axios.get<string>(victoriaObservationsUrl, {
        timeout: 20_000,
        responseType: 'text',
        headers: { 'User-Agent': USER_AGENT, Accept: 'application/xml, text/xml' },
    });
    return parseWeatherXml(response.data);
};
