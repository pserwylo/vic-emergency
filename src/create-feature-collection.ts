import { FeatureCollection, Geometry } from 'geojson';

type GeoJsonRow = { id: string; location: string | null; geometry: string; created_at?: string };

const toFeature = (row: GeoJsonRow, change?: 'created' | 'removed') => ({
    type: 'Feature' as const,
    id: row.id,
    properties: {
        location: row.location,
        ...(row.created_at != null ? { changedAt: row.created_at } : {}),
        ...(change != null ? { change } : {}),
    },
    geometry: JSON.parse(row.geometry) as Geometry,
});

export const createFeatureCollection = (geoJson: GeoJsonRow[]): FeatureCollection => ({
    type: 'FeatureCollection',
    features: geoJson.map((row) => toFeature(row)),
});

export const createChangeCollection = (changed: {
    created: GeoJsonRow[];
    removed: GeoJsonRow[];
}): FeatureCollection => ({
    type: 'FeatureCollection',
    features: [
        ...changed.created.map((row) => toFeature(row, 'created')),
        ...changed.removed.map((row) => toFeature(row, 'removed')),
    ],
});
