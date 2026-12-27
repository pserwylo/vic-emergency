import { FeatureCollection, Geometry } from 'geojson';

type GeoJsonRow = {
    id: string;
    location: string | null;
    geometry: string;
    created_at?: string;
    authored_at?: string | null;
};

const toFeature = (row: GeoJsonRow, change?: 'created' | 'removed') => {
    // Prefer the feed's authored date over our capture time, which was irregular during setup.
    const changedAt = row.authored_at ?? row.created_at;
    return {
        type: 'Feature' as const,
        id: row.id,
        properties: {
            location: row.location,
            ...(changedAt != null ? { changedAt } : {}),
            ...(change != null ? { change } : {}),
        },
        geometry: JSON.parse(row.geometry) as Geometry,
    };
};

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
