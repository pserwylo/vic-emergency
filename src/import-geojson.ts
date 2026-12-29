import { Feature, GeoJSON, Geometry } from 'geojson';
import logger from './logger';
import { EmergencyVicProperties } from './fetch-geojson';
import { deactivateRemovedFeatures, hashExists, insertJob, upsertFeature } from './db';
import { hashGeojson } from './hash-geojson';

export type ImportGeoJsonResult = {
    changed: boolean;
    featureCount: number;
    removedCount: number;
};

type ImportGeoJsonCounts = { featureCount: number; removedCount: number };

export const maybeImportGeoJson = async (geoJson: GeoJSON): Promise<ImportGeoJsonResult> => {
    const hash = hashGeojson(geoJson);
    if (!(await hashExists(hash))) {
        logger.info(`GeoJSON with hash ${hash} doesn't yet exist.`);
        await insertJob(hash);
        const result = await importGeoJson(geoJson);
        return { changed: true, ...result };
    }
    logger.info(`GeoJSON with hash ${hash} already exists.`);
    const featureCount = geoJson.type === 'FeatureCollection' ? geoJson.features.length : 0;
    return { changed: false, featureCount, removedCount: 0 };
};

export const importGeoJson = async (geoJson: GeoJSON): Promise<ImportGeoJsonCounts> => {
    if (geoJson.type !== 'FeatureCollection') {
        logger.warn(`Expected FeatureCollection but found ${geoJson.type}. Skipping import.`);
        return { featureCount: 0, removedCount: 0 };
    } else {
        // @ts-expect-error properties only exists on the FeatureCollection type at runtime.
        const updateDate = new Date(geoJson['properties'].lastUpdated);

        // Parallel version, harder to follow the logs. Enable again when stable.
        /*const jobs = geoJson.features.map((f) => {
          const feature = f as Feature<Geometry, EmergencyVicProperties>
          return upsertFeature(feature, updateDate);
        });

        await Promise.all(jobs);*/

        for (let j = 0; j < geoJson.features.length; j++) {
            const feature = geoJson.features[j] as Feature<Geometry, EmergencyVicProperties>;
            await upsertFeature(feature, updateDate);
        }

        /*const jobs = geoJson.features.map((f) => {
          const feature = f as Feature<Geometry, EmergencyVicProperties>
          return upsertFeature(feature, updateDate);
        });

        await Promise.all(jobs);*/

        const removedFeatures = await deactivateRemovedFeatures(
            geoJson.features as Feature<Geometry, EmergencyVicProperties>[],
            updateDate,
        );
        if (removedFeatures.length > 0) {
            logger.info(`Removed features no longer present: ["${removedFeatures.join('", "')}"]`);
        }
        return { featureCount: geoJson.features.length, removedCount: removedFeatures.length };
    }
};
