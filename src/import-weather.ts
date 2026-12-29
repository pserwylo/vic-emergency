import { WeatherFeed } from './fetch-weather';
import { insertWeatherObservations, recordWeatherFetch, upsertWeatherStations } from './db';
import logger from './logger';

/**
 * Records the latest observation for each Victorian station. Observations are an immutable time
 * series, so re-polling the same reading is a no-op and the table only ever grows.
 */
export type ImportWeatherResult = {
    stationCount: number;
    observationCount: number;
    insertedCount: number;
};

export const importWeather = async (
    feed: WeatherFeed,
    updateDate: Date = new Date(),
): Promise<ImportWeatherResult> => {
    const capturedAt = Math.floor(updateDate.getTime() / 1000);
    await upsertWeatherStations(feed.stations, updateDate);
    const inserted = await insertWeatherObservations(feed.observations, capturedAt);
    await recordWeatherFetch(capturedAt, feed.stations.length, feed.observations.length, inserted);
    logger.info(
        `Weather: ${feed.stations.length} stations, ${inserted} new observations (${feed.observations.length} reported).`,
    );
    return {
        stationCount: feed.stations.length,
        observationCount: feed.observations.length,
        insertedCount: inserted,
    };
};
