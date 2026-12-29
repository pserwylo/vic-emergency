import { DB } from './db.types'; // this is the Database interface we defined earlier
import SQLite from 'better-sqlite3';
import { Kysely, SqliteDialect } from 'kysely';
import path from 'node:path';
import { Feature, Geometry } from 'geojson';
import { EmergencyVicProperties } from './fetch-geojson';
import { Incident } from './fetch-incidents';
import { WeatherObservation, WeatherStation } from './fetch-weather';
import { hashGeometry, hashIncidentState } from './hash-geojson';
import { geometryMetrics } from './fires/geometry';
import logger from './logger';

const databasePath = process.env.VIC_DB_PATH ?? path.join(__dirname, '..', 'data.sqlite');

const dialect = new SqliteDialect({
    database: new SQLite(databasePath),
});

// Database interface is passed to Kysely's constructor, and from now on, Kysely
// knows your database structure.
// Dialect is passed to Kysely's constructor, and from now on, Kysely knows how
// to communicate with your database.
export const db = new Kysely<DB>({
    dialect,
});

export const insertJob = async (hash: string) => {
    await db
        .insertInto('import_job')
        .values({
            hash,
            created_at: new Date().toISOString(),
        })
        .execute();
};

export const hashExists = async (hash: string) => {
    const result = await db
        .selectFrom('import_job')
        .selectAll()
        .where('hash', '=', hash)
        .executeTakeFirst();
    return result !== undefined;
};

export const fetchUniqueTimePoints = async () => {
    const createdAtQuery = db
        .selectFrom('geometry')
        .select(['created_at as time_point'])
        .where('created_at', 'is not', null);

    const removedAtQuery = db
        .selectFrom('geometry')
        .select(['removed_at as time_point'])
        .where('removed_at', 'is not', null);

    // @ts-expect-error It thinks removed_at is string|null, but there is a "WHERE is not null"
    const dates = await createdAtQuery.union(removedAtQuery).distinct().execute();

    return dates.map((d) => new Date(d.time_point));
};

export const fetchGeoJson = async (date: Date) => {
    const query = db
        .selectFrom('feature')
        .innerJoin('geometry', 'feature.id', 'geometry.feature_id')
        .where((eb) =>
            eb.and([
                eb('feature.created_at', '<=', date.toISOString()),
                eb.or([
                    eb('feature.removed_at', 'is', null),
                    eb('feature.removed_at', '>', date.toISOString()),
                ]),
            ]),
        )
        .where((eb) =>
            eb.and([
                eb('geometry.created_at', '<=', date.toISOString()),
                eb.or([
                    eb('geometry.removed_at', 'is', null),
                    eb('geometry.removed_at', '>', date.toISOString()),
                ]),
            ]),
        )
        .select([
            'feature.id',
            'feature.location',
            'feature.authored_at',
            'geometry.geometry',
            'geometry.created_at',
        ]);

    return await query.execute();
};

export const fetchChangedGeoJson = async (date: Date) => {
    const iso = date.toISOString();

    const createdQuery = db
        .selectFrom('feature')
        .innerJoin('geometry', 'feature.id', 'geometry.feature_id')
        .where('geometry.created_at', '=', iso)
        .select(['feature.id', 'feature.location', 'geometry.geometry']);

    const removedQuery = db
        .selectFrom('feature')
        .innerJoin('geometry', 'feature.id', 'geometry.feature_id')
        .where('geometry.removed_at', '=', iso)
        .select(['feature.id', 'feature.location', 'geometry.geometry']);

    const [created, removed] = await Promise.all([createdQuery.execute(), removedQuery.execute()]);

    return { created, removed };
};

export const deactivateRemovedFeatures = async (
    activeFeatures: Feature<Geometry, EmergencyVicProperties>[],
    updateDate: Date,
) => {
    const deactivatedFeatures = await db
        .updateTable('feature')
        .set({
            removed_at: updateDate.toISOString(),
        })
        .where(
            'id',
            'not in',
            activeFeatures.map((f) => f.properties.id),
        )
        .where('removed_at', 'is', null)
        .returning('id')
        .execute();

    const deactivatedFeatureIds = deactivatedFeatures.map((f) => f.id);

    await db
        .updateTable('geometry')
        .set({
            removed_at: updateDate.toISOString(),
        })
        .where('feature_id', 'in', deactivatedFeatureIds)
        .where('removed_at', 'is', null)
        .execute();

    return deactivatedFeatureIds;
};

/**
 * The upstream feed stamps each feature with the time it authored the polygon. We store that
 * separately from our capture time so a polygon carried in by a later import keeps its real date.
 */
const authoredAtOf = (feature: Feature<Geometry, EmergencyVicProperties>): string | null => {
    const parsed = new Date(feature.properties.created);
    return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
};

/** Rows imported before provenance was captured have no `authored_at`; fill it in when we see them. */
const maybeBackfillAuthoredAt = async (
    existing: FeatureDTO,
    featureGeoJson: Feature<Geometry, EmergencyVicProperties>,
) => {
    if (existing.authored_at != null) {
        return;
    }
    const authoredAt = authoredAtOf(featureGeoJson);
    if (authoredAt == null) {
        return;
    }
    logger.info(`Backfilling authored_at for feature ${featureGeoJson.properties.id}.`);
    await db
        .updateTable('feature')
        .set({ authored_at: authoredAt })
        .where('id', '=', featureGeoJson.properties.id)
        .execute();
};

export type UpsertAction = 'added' | 'updated' | 'unchanged';

export const upsertFeature = async (
    featureGeoJson: Feature<Geometry, EmergencyVicProperties>,
    updateDate: Date,
): Promise<UpsertAction> => {
    const id = featureGeoJson.properties.id;

    const feature = await findFeature(id);

    if (feature === undefined) {
        await insertNewFeature(featureGeoJson, updateDate);
        return 'added';
    }
    if (feature.removed_at != null) {
        await reactivateFeature(feature, featureGeoJson, updateDate);
        return 'added';
    }
    return (await updateExistingFeature(feature, featureGeoJson, updateDate))
        ? 'updated'
        : 'unchanged';
};

const updateExistingFeature = async (
    existingFeature: FeatureDTO,
    featureGeoJson: Feature<Geometry, EmergencyVicProperties>,
    updateDate: Date,
): Promise<boolean> => {
    const id = featureGeoJson.properties.id;
    let changed = false;
    logger.debug(`Updating existing feature ${id}.`);

    if (existingFeature.location !== featureGeoJson.properties.location) {
        logger.info(
            `Updating location for feature ${id} to "${featureGeoJson.properties.location}"`,
        );
        await db
            .updateTable('feature')
            .set({
                location: featureGeoJson.properties.location,
            })
            .where('id', '=', id)
            .execute();
        changed = true;
    }

    await maybeBackfillAuthoredAt(existingFeature, featureGeoJson);

    const geometryHash = hashGeometry(featureGeoJson.geometry);
    const matchingGeometry = await findGeometryByFeatureAndHash(id, geometryHash);

    if (matchingGeometry != null) {
        logger.debug(`No need to update geometry, already exists with hash ${geometryHash}`);
    } else {
        logger.info(
            `Geometry for feature ${id} has been updated. This makes previous geometry no longer needed. Deactivating old geometry.`,
        );
        await deactivateGeometryForFeature(id, updateDate);

        logger.info(`Inserting new geometry for feature ${id} (after deactivating old geometry).`);
        await insertGeometry(id, updateDate, featureGeoJson.geometry);
        changed = true;
    }
    return changed;
};

/**
 * A feature that had been marked removed has reappeared in the feed (e.g. a transient feed
 * omission, or an incident resuming). Reactivate it, reviving the matching geometry or inserting
 * the new one. Mirrors `upsertIncident`'s reactivation behaviour.
 */
const reactivateFeature = async (
    existingFeature: FeatureDTO,
    featureGeoJson: Feature<Geometry, EmergencyVicProperties>,
    updateDate: Date,
) => {
    const id = featureGeoJson.properties.id;
    const iso = updateDate.toISOString();
    logger.info(`Feature ${id} reappeared after removal. Reactivating.`);

    await db
        .updateTable('feature')
        .set({
            removed_at: null,
            updated_at: iso,
            location: featureGeoJson.properties.location,
        })
        .where('id', '=', id)
        .execute();

    await maybeBackfillAuthoredAt(existingFeature, featureGeoJson);

    const geometryHash = hashGeometry(featureGeoJson.geometry);
    const matchingGeometry = await findGeometryByFeatureAndHash(id, geometryHash);

    if (matchingGeometry != null) {
        logger.debug(`Reactivating existing geometry for feature ${id} (hash ${geometryHash}).`);
        await db
            .updateTable('geometry')
            .set({ removed_at: null })
            .where('feature_id', '=', id)
            .where('hash', '=', geometryHash)
            .execute();
    } else {
        const activeGeometry = await findActiveGeometryByFeature(id);
        if (activeGeometry.length > 0) {
            await updateGeometryDeactivate(
                activeGeometry.map((geometry) => geometry.hash),
                updateDate,
            );
        }
        await insertGeometry(id, updateDate, featureGeoJson.geometry);
    }
};

const insertNewFeature = async (
    featureGeoJson: Feature<Geometry, EmergencyVicProperties>,
    updatedDate: Date,
) => {
    const id = featureGeoJson.properties.id;
    logger.info(`Inserting new feature ${id}`);
    await db
        .insertInto('feature')
        .values({
            id,
            location: featureGeoJson.properties.location,
            authored_at: authoredAtOf(featureGeoJson),
            created_at: updatedDate.toISOString(),
            updated_at: updatedDate.toISOString(),
        })
        .execute();

    logger.debug(`Inserting geometry for new feature ${id}`);
    await insertGeometry(id, updatedDate, featureGeoJson.geometry);
};

const deactivateGeometryForFeature = async (id: string, updateDate: Date) => {
    logger.debug('Finding previous (active) geometry to mark it as inactive.');

    // Only really expet there to be one record here, but we pull back an array just in case.
    const activeGeometryToDeactivate = await findActiveGeometryByFeature(id);

    if (activeGeometryToDeactivate.length === 0) {
        logger.warn(`Deactivating feature ${id} but no active geometry found.`);
    } else {
        const activeGeometryHashes = activeGeometryToDeactivate.map((g) => g.hash);

        logger.debug(
            `Deactivating geometry for feature ${id}: ["${activeGeometryHashes.join('", "')}"]`,
        );
        await updateGeometryDeactivate(activeGeometryHashes, updateDate);
    }
};

const insertGeometry = async (featureId: string, created: Date, geometry: Geometry) => {
    const hash = hashGeometry(geometry);
    const areaKm2 = geometryMetrics(geometry)?.areaKm2 ?? 0;
    await db
        .insertInto('geometry')
        .values({
            feature_id: featureId,
            hash,
            created_at: created.toISOString(),
            geometry: JSON.stringify(geometry),
            area_km2: areaKm2,
        })
        .execute();
};

type FeatureDTO = {
    id: string;
    location: string | null;
    authored_at: string | null;
    created_at: string;
    updated_at: string;
    removed_at: string | null;
};

const findFeature = async (id: string): Promise<FeatureDTO | undefined> => {
    return await db.selectFrom('feature').selectAll().where('id', '=', id).executeTakeFirst();
};

const findActiveGeometryByFeature = async (id: string) => {
    return await db
        .selectFrom('geometry')
        .selectAll()
        .where('feature_id', '=', id)
        .where('removed_at', 'is', null)
        .execute();
};

const findGeometryByFeatureAndHash = async (id: string, geometryHash: string) => {
    return await db
        .selectFrom('geometry')
        .selectAll()
        .where('feature_id', '=', id)
        .where('hash', '=', geometryHash)
        .executeTakeFirst();
};

const updateGeometryDeactivate = async (hashes: string[], updateDate: Date) => {
    await db
        .updateTable('geometry')
        .set({ removed_at: updateDate.toISOString() })
        .where('hash', 'in', hashes)
        .execute();
};

/**
 * The incident feed reports times as local (Australia/Melbourne) wall-clock strings, but anchors
 * the last update to an epoch. Differences between two wall-clock strings are unaffected by the
 * timezone offset, so an epoch for the origin can be reconstructed without a timezone library.
 */
const wallClockToUtcMillis = (localDateTime: string) => {
    const [datePart, timePart] = localDateTime.split(' ');
    const [day, month, year] = datePart.split('/').map(Number);
    const [hours, minutes, seconds] = timePart.split(':').map(Number);
    return Date.UTC(year, month - 1, day, hours, minutes, seconds ?? 0);
};

const incidentOriginDate = (incident: Incident): Date => {
    const elapsed =
        wallClockToUtcMillis(incident.lastUpdateDateTime) -
        wallClockToUtcMillis(incident.originDateTime);
    return new Date(incident.lastUpdatedDt - elapsed);
};

const incidentVersionState = (incident: Incident) => ({
    name: incident.name,
    location: incident.incidentLocation,
    incident_type: incident.incidentType,
    category1: incident.category1,
    category2: incident.category2,
    status: incident.incidentStatus,
    size: incident.incidentSize,
    resource_count: incident.resourceCount,
});

export const upsertIncident = async (
    incident: Incident,
    updateDate: Date,
): Promise<UpsertAction> => {
    const incidentNo = incident.incidentNo;
    const existing = await findIncident(incidentNo);
    const iso = updateDate.toISOString();

    if (existing === undefined) {
        await insertNewIncident(incident, updateDate);
        return 'added';
    } else if (existing.removed_at != null) {
        logger.warn(`Incident ${incidentNo} already in DB, but had been removed. Reactivating.`);
        await db
            .updateTable('incident')
            .set({ removed_at: null, updated_at: iso })
            .where('incident_no', '=', incidentNo)
            .execute();
        await maybeInsertIncidentVersion(incident, updateDate);
        return 'added';
    } else {
        await db
            .updateTable('incident')
            .set({ updated_at: iso })
            .where('incident_no', '=', incidentNo)
            .execute();
        return (await maybeInsertIncidentVersion(incident, updateDate)) ? 'updated' : 'unchanged';
    }
};

export const deactivateMissingIncidents = async (activeIncidents: Incident[], updateDate: Date) => {
    const activeNos = activeIncidents.map((i) => i.incidentNo);
    const iso = updateDate.toISOString();

    const deactivated = await db
        .updateTable('incident')
        .set({ removed_at: iso })
        .where('incident_no', 'not in', activeNos)
        .where('removed_at', 'is', null)
        .returning('incident_no')
        .execute();

    const deactivatedNos = deactivated.map((i) => i.incident_no);

    if (deactivatedNos.length > 0) {
        await db
            .updateTable('incident_version')
            .set({ removed_at: iso })
            .where('incident_no', 'in', deactivatedNos)
            .where('removed_at', 'is', null)
            .execute();
    }

    return deactivatedNos;
};

type IncidentDTO = {
    incident_no: number;
    origin_at: string;
    latitude: number;
    longitude: number;
    district: string | null;
    municipality: string | null;
    territory: string | null;
    agency: string | null;
    created_at: string;
    updated_at: string;
    removed_at: string | null;
};

const findIncident = async (incidentNo: number): Promise<IncidentDTO | undefined> => {
    return await db
        .selectFrom('incident')
        .selectAll()
        .where('incident_no', '=', incidentNo)
        .executeTakeFirst();
};

const insertNewIncident = async (incident: Incident, updateDate: Date) => {
    const iso = updateDate.toISOString();
    logger.info(`Inserting new incident ${incident.incidentNo}`);
    await db
        .insertInto('incident')
        .values({
            incident_no: incident.incidentNo,
            origin_at: incidentOriginDate(incident).toISOString(),
            latitude: incident.latitude,
            longitude: incident.longitude,
            district: incident.fireDistrict,
            municipality: incident.municipality,
            territory: incident.territory,
            agency: incident.agency,
            created_at: iso,
            updated_at: iso,
        })
        .execute();

    await insertIncidentVersion(incident.incidentNo, updateDate, incident);
};

const maybeInsertIncidentVersion = async (
    incident: Incident,
    updateDate: Date,
): Promise<boolean> => {
    const incidentNo = incident.incidentNo;
    const hash = hashIncidentState(incidentVersionState(incident));

    const matching = await db
        .selectFrom('incident_version')
        .selectAll()
        .where('incident_no', '=', incidentNo)
        .where('hash', '=', hash)
        .executeTakeFirst();

    if (matching != null) {
        logger.debug(`No need to update incident ${incidentNo}, already exists with hash ${hash}`);
        return false;
    }

    logger.info(
        `Incident ${incidentNo} state changed. Deactivating old version and inserting new one.`,
    );
    await db
        .updateTable('incident_version')
        .set({ removed_at: updateDate.toISOString() })
        .where('incident_no', '=', incidentNo)
        .where('removed_at', 'is', null)
        .execute();

    await insertIncidentVersion(incidentNo, updateDate, incident);
    return true;
};

const insertIncidentVersion = async (incidentNo: number, created: Date, incident: Incident) => {
    const state = incidentVersionState(incident);
    await db
        .insertInto('incident_version')
        .values({
            incident_no: incidentNo,
            hash: hashIncidentState(state),
            name: state.name,
            location: state.location,
            incident_type: state.incident_type,
            category1: state.category1,
            category2: state.category2,
            status: state.status,
            size: state.size,
            resource_count: state.resource_count,
            created_at: created.toISOString(),
        })
        .execute();
};

export const upsertWeatherStations = async (stations: WeatherStation[], updateDate: Date) => {
    const iso = updateDate.toISOString();
    for (const station of stations) {
        await db
            .insertInto('weather_station')
            .values({
                wmo: station.wmo,
                bom_id: station.bomId,
                name: station.name,
                state: station.state,
                lat: station.lat,
                lon: station.lon,
                station_type: station.stationType,
                first_seen_at: iso,
                last_seen_at: iso,
            })
            .onConflict((oc) =>
                oc.column('wmo').doUpdateSet({
                    bom_id: station.bomId,
                    name: station.name,
                    state: station.state,
                    lat: station.lat,
                    lon: station.lon,
                    station_type: station.stationType,
                    last_seen_at: iso,
                }),
            )
            .execute();
    }
};

export const insertWeatherObservations = async (
    observations: WeatherObservation[],
    capturedAt: number,
) => {
    let inserted = 0;
    for (const observation of observations) {
        const result = await db
            .insertInto('weather_observation')
            .values({
                wmo: observation.wmo,
                observed_at: observation.observedAt,
                captured_at: capturedAt,
                air_temp: observation.airTemp,
                apparent_temp: observation.apparentTemp,
                rel_humidity: observation.relHumidity,
                rain_trace: observation.rainTrace,
                wind_dir: observation.windDir,
                wind_dir_deg: observation.windDirDeg,
                wind_spd_kmh: observation.windSpdKmh,
                gust_kmh: observation.gustKmh,
            })
            .onConflict((oc) => oc.columns(['wmo', 'observed_at']).doNothing())
            .executeTakeFirst();
        inserted += Number(result.numInsertedOrUpdatedRows ?? 0);
    }
    return inserted;
};

export const recordWeatherFetch = async (
    fetchedAt: number,
    stationCount: number,
    observationCount: number,
    insertedCount: number,
) => {
    await db
        .insertInto('weather_fetch')
        .values({
            fetched_at: fetchedAt,
            station_count: stationCount,
            observation_count: observationCount,
            inserted_count: insertedCount,
        })
        .execute();
};

export type WeatherSnapshot = {
    station: { wmo: number; name: string; lat: number; lon: number };
    observedAt: string;
    airTemp: number | null;
    apparentTemp: number | null;
    relHumidity: number | null;
    rainTrace: number | null;
    windDir: string | null;
    windDirDeg: number | null;
    windSpdKmh: number | null;
    gustKmh: number | null;
    distanceKm: number;
};

const EARTH_RADIUS_KM = 6371;

const haversineKm = (aLat: number, aLon: number, bLat: number, bLon: number) => {
    const toRad = (degrees: number) => (degrees * Math.PI) / 180;
    const dLat = toRad(bLat - aLat);
    const dLon = toRad(bLon - aLon);
    const h =
        Math.sin(dLat / 2) ** 2 +
        Math.cos(toRad(aLat)) * Math.cos(toRad(bLat)) * Math.sin(dLon / 2) ** 2;
    return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(h));
};

const HOUR_SECONDS = 60 * 60;

/** A station's latest reading is only trusted while it is recent for that reporting cadence. */
const maxObservationAgeSeconds = (stationType: string | null) =>
    stationType === 'Non-AWS' ? 26 * HOUR_SECONDS : 2 * HOUR_SECONDS;

/**
 * The latest observation in [at - maxAge, at] from the nearest station reporting within that
 * window. Never returns an observation from after `at`. Returns null when no nearby station has
 * recent data, including times before weather capture began.
 */
export const fetchWeatherSnapshot = async (
    at: Date,
    lat: number,
    lng: number,
): Promise<WeatherSnapshot | null> => {
    const seconds = Math.floor(at.getTime() / 1000);
    const stations = await db.selectFrom('weather_station').selectAll().execute();

    const nearestFirst = stations
        .map((station) => ({
            station,
            distanceKm: haversineKm(lat, lng, station.lat, station.lon),
        }))
        .sort((a, b) => a.distanceKm - b.distanceKm);

    for (const { station, distanceKm } of nearestFirst) {
        const observation = await db
            .selectFrom('weather_observation')
            .selectAll()
            .where('wmo', '=', station.wmo)
            .where('observed_at', '<=', seconds)
            .where('observed_at', '>=', seconds - maxObservationAgeSeconds(station.station_type))
            .orderBy('observed_at', 'desc')
            .limit(1)
            .executeTakeFirst();
        if (observation == null) {
            continue;
        }
        return {
            station: { wmo: station.wmo, name: station.name, lat: station.lat, lon: station.lon },
            observedAt: new Date(observation.observed_at * 1000).toISOString(),
            airTemp: observation.air_temp,
            apparentTemp: observation.apparent_temp,
            relHumidity: observation.rel_humidity,
            rainTrace: observation.rain_trace,
            windDir: observation.wind_dir,
            windDirDeg: observation.wind_dir_deg,
            windSpdKmh: observation.wind_spd_kmh,
            gustKmh: observation.gust_kmh,
            distanceKm,
        };
    }
    return null;
};
