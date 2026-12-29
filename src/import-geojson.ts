import { Feature, GeoJSON, Geometry } from 'geojson';
import logger from './logger';
import { EmergencyVicProperties } from './fetch-geojson';
import { deactivateRemovedFeatures, hashExists, insertJob, upsertFeature } from './db';
import { hashGeojson } from './hash-geojson';

export type ImportGeoJsonResult = {
    changed: boolean;
    featureCount: number;
    addedCount: number;
    updatedCount: number;
    removedCount: number;
};

type ImportGeoJsonCounts = {
    featureCount: number;
    addedCount: number;
    updatedCount: number;
    removedCount: number;
};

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
    return {
        changed: false,
        featureCount,
        addedCount: 0,
        updatedCount: 0,
        removedCount: 0,
    };
};

export const importGeoJson = async (geoJson: GeoJSON): Promise<ImportGeoJsonCounts> => {
    if (geoJson.type !== 'FeatureCollection') {
        logger.warn(`Expected FeatureCollection but found ${geoJson.type}. Skipping import.`);
        return { featureCount: 0, addedCount: 0, updatedCount: 0, removedCount: 0 };
    } else {
        // @ts-expect-error properties only exists on the FeatureCollection type at runtime.
        const updateDate = new Date(geoJson['properties'].lastUpdated);

        // Parallel version, harder to follow the logs. Enable again when stable.
        /*const jobs = geoJson.features.map((f) => {
          const feature = f as Feature<Geometry, EmergencyVicProperties>
          return upsertFeature(feature, updateDate);
        });

        await Promise.all(jobs);*/

        let addedCount = 0;
        let updatedCount = 0;
        for (let j = 0; j < geoJson.features.length; j++) {
            const feature = geoJson.features[j] as Feature<Geometry, EmergencyVicProperties>;
            const action = await upsertFeature(feature, updateDate);
            if (action === 'added') addedCount++;
            if (action === 'updated') updatedCount++;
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
        return {
            featureCount: geoJson.features.length,
            addedCount,
            updatedCount,
            removedCount: removedFeatures.length,
        };
    }
};
