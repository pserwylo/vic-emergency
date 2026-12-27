import { Geometry } from 'geojson';

export type Ring = number[][];

export const ringsOf = (geometry: Geometry): Ring[] => {
    const rings: Ring[] = [];
    const walk = (geom: Geometry | null | undefined): void => {
        if (geom == null || geom.type == null) {
            return;
        }
        if (geom.type === 'Polygon') {
            geom.coordinates.forEach((ring) => rings.push(ring));
        } else if (geom.type === 'MultiPolygon') {
            geom.coordinates.forEach((polygon) => polygon.forEach((ring) => rings.push(ring)));
        } else if (geom.type === 'GeometryCollection') {
            geom.geometries.forEach(walk);
        }
    };
    walk(geometry);
    return rings;
};

export type GeometryMetrics = {
    minLng: number;
    maxLng: number;
    minLat: number;
    maxLat: number;
    centroidLng: number;
    centroidLat: number;
    areaKm2: number;
};

/** Bounding box, centroid and approximate area (shoelace, scaled by latitude). */
export const geometryMetrics = (geometry: Geometry): GeometryMetrics | null => {
    const rings = ringsOf(geometry);
    if (rings.length === 0) {
        return null;
    }

    let minLng = Infinity;
    let maxLng = -Infinity;
    let minLat = Infinity;
    let maxLat = -Infinity;
    let sumLng = 0;
    let sumLat = 0;
    let points = 0;
    let areaDegrees = 0;

    for (const ring of rings) {
        let ringArea = 0;
        for (let i = 0; i < ring.length - 1; i++) {
            const [lng1, lat1] = ring[i];
            const [lng2, lat2] = ring[i + 1];
            ringArea += lng1 * lat2 - lng2 * lat1;
            minLng = Math.min(minLng, lng1);
            maxLng = Math.max(maxLng, lng1);
            minLat = Math.min(minLat, lat1);
            maxLat = Math.max(maxLat, lat1);
            sumLng += lng1;
            sumLat += lat1;
            points++;
        }
        areaDegrees += Math.abs(ringArea / 2);
    }

    if (points === 0) {
        return null;
    }

    const centroidLng = sumLng / points;
    const centroidLat = sumLat / points;
    const scale = 111.32 * 111.32 * Math.cos((centroidLat * Math.PI) / 180);

    return {
        minLng,
        maxLng,
        minLat,
        maxLat,
        centroidLng,
        centroidLat,
        areaKm2: areaDegrees * scale,
    };
};

/** Fraction of the smaller bounding box that overlaps the larger. */
export const bboxOverlapRatio = (a: GeometryMetrics, b: GeometryMetrics): number => {
    const overlapLng = Math.min(a.maxLng, b.maxLng) - Math.max(a.minLng, b.minLng);
    const overlapLat = Math.min(a.maxLat, b.maxLat) - Math.max(a.minLat, b.minLat);
    if (overlapLng <= 0 || overlapLat <= 0) {
        return 0;
    }
    const overlap = overlapLng * overlapLat;
    const areaA = (a.maxLng - a.minLng) * (a.maxLat - a.minLat);
    const areaB = (b.maxLng - b.minLng) * (b.maxLat - b.minLat);
    const smaller = Math.min(areaA, areaB);
    return smaller <= 0 ? 0 : overlap / smaller;
};

export const bboxNear = (a: GeometryMetrics, b: GeometryMetrics, buffer: number): boolean => {
    return !(
        a.maxLng < b.minLng - buffer ||
        a.minLng > b.maxLng + buffer ||
        a.maxLat < b.minLat - buffer ||
        a.minLat > b.maxLat + buffer
    );
};

export const bboxContains = (a: GeometryMetrics, lng: number, lat: number): boolean => {
    return lng >= a.minLng && lng <= a.maxLng && lat >= a.minLat && lat <= a.maxLat;
};

export const centroidDistanceKm = (a: GeometryMetrics, b: GeometryMetrics): number => {
    const dx = (a.centroidLng - b.centroidLng) * 85;
    const dy = (a.centroidLat - b.centroidLat) * 111;
    return Math.hypot(dx, dy);
};

/** Union bounding box of a list of metrics; the centroid is averaged from the inputs. */
export const bboxOfList = (metrics: GeometryMetrics[]): GeometryMetrics => {
    const box = metrics.reduce<GeometryMetrics>(
        (acc, m) => ({
            minLng: Math.min(acc.minLng, m.minLng),
            maxLng: Math.max(acc.maxLng, m.maxLng),
            minLat: Math.min(acc.minLat, m.minLat),
            maxLat: Math.max(acc.maxLat, m.maxLat),
            centroidLng: 0,
            centroidLat: 0,
            areaKm2: 0,
        }),
        {
            minLng: Infinity,
            maxLng: -Infinity,
            minLat: Infinity,
            maxLat: -Infinity,
            centroidLng: 0,
            centroidLat: 0,
            areaKm2: 0,
        },
    );
    if (metrics.length > 0) {
        box.centroidLng = metrics.reduce((sum, m) => sum + m.centroidLng, 0) / metrics.length;
        box.centroidLat = metrics.reduce((sum, m) => sum + m.centroidLat, 0) / metrics.length;
    }
    return box;
};
