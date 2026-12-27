import type { Feature, FeatureCollection, Geometry, Position } from 'geojson';
import { intersection, union } from 'polygon-clipping';

type Ring = [number, number][];
type Poly = Ring[];
type MultiPoly = Poly[];

type Extent = { minLng: number; minLat: number; maxLng: number; maxLat: number };

const toMultiPoly = (geometry: Geometry | null): MultiPoly => {
    if (geometry == null) {
        return [];
    }
    switch (geometry.type) {
        case 'Polygon':
            return [geometry.coordinates as unknown as Poly];
        case 'MultiPolygon':
            return geometry.coordinates as unknown as MultiPoly;
        case 'GeometryCollection':
            return geometry.geometries.flatMap(toMultiPoly);
        default:
            return [];
    }
};

const extentOf = (multiPoly: MultiPoly): Extent | null => {
    let minLng = Infinity;
    let minLat = Infinity;
    let maxLng = -Infinity;
    let maxLat = -Infinity;
    for (const poly of multiPoly) {
        for (const ring of poly) {
            for (const [lng, lat] of ring) {
                minLng = Math.min(minLng, lng);
                maxLng = Math.max(maxLng, lng);
                minLat = Math.min(minLat, lat);
                maxLat = Math.max(maxLat, lat);
            }
        }
    }
    return Number.isFinite(minLng) ? { minLng, minLat, maxLng, maxLat } : null;
};

const extentsOverlap = (a: Extent, b: Extent): boolean =>
    a.minLng <= b.maxLng && b.minLng <= a.maxLng && a.minLat <= b.maxLat && b.minLat <= a.maxLat;

const areaOf = (extent: Extent | null): number =>
    extent == null ? 0 : (extent.maxLng - extent.minLng) * (extent.maxLat - extent.minLat);

const isEmpty = (multiPoly: MultiPoly): boolean =>
    multiPoly.length === 0 || multiPoly.every((poly) => poly.length === 0 || poly[0].length === 0);

const intersects = (a: MultiPoly, b: MultiPoly): boolean => {
    try {
        return !isEmpty(intersection(a, b));
    } catch {
        return false;
    }
};

const unionGroup = (polys: MultiPoly[], indices: number[]): MultiPoly => {
    try {
        return union(polys[indices[0]], ...indices.slice(1).map((index) => polys[index]));
    } catch {
        return [];
    }
};

/**
 * Merge a group of features into one. A single feature is returned as-is; a group keeps the
 * largest member's properties and the newest `changedAt`, and falls back to the originals if the
 * union fails or produces nothing usable.
 */
const appendMerged = (
    out: Feature[],
    features: Feature[],
    polys: MultiPoly[],
    extents: (Extent | null)[],
    indices: number[],
): void => {
    if (indices.length === 1) {
        out.push(features[indices[0]]);
        return;
    }
    const representative = indices.reduce((best, index) =>
        areaOf(extents[index]) > areaOf(extents[best]) ? index : best,
    );
    const geometry = unionGroup(polys, indices);
    if (isEmpty(geometry)) {
        indices.forEach((index) => out.push(features[index]));
        return;
    }
    const changedAts = indices
        .map((index) => features[index].properties?.['changedAt'])
        .filter((value): value is string => typeof value === 'string')
        .sort();
    const changedAt = changedAts[changedAts.length - 1];
    out.push({
        type: 'Feature',
        id: features[representative].id,
        properties: {
            ...features[representative].properties,
            ...(changedAt != null ? { changedAt } : {}),
        },
        geometry: { type: 'MultiPolygon', coordinates: geometry as unknown as Position[][][] },
    });
};

/**
 * Merge features whose geometries intersect, so translucent fills do not stack where they overlap.
 * Disjoint features are left untouched, so each keeps its own properties (e.g. `changedAt` for a
 * recency gradient). Use when features are styled individually.
 */
export const unionOverlappingFeatures = (collection: FeatureCollection): FeatureCollection => {
    const features = collection.features;
    if (features.length < 2) {
        return collection;
    }
    const polys = features.map((feature) => toMultiPoly(feature.geometry));
    const extents = polys.map(extentOf);

    const parent = features.map((_, index) => index);
    const find = (index: number): number => {
        let root = index;
        while (parent[root] !== root) {
            root = parent[root];
        }
        while (parent[index] !== root) {
            const next = parent[index];
            parent[index] = root;
            index = next;
        }
        return root;
    };
    const join = (a: number, b: number): void => {
        const rootA = find(a);
        const rootB = find(b);
        if (rootA !== rootB) {
            parent[rootA] = rootB;
        }
    };

    for (let i = 0; i < features.length; i++) {
        const extentI = extents[i];
        if (extentI == null) {
            continue;
        }
        for (let j = i + 1; j < features.length; j++) {
            const extentJ = extents[j];
            if (extentJ == null || !extentsOverlap(extentI, extentJ)) {
                continue;
            }
            if (intersects(polys[i], polys[j])) {
                join(i, j);
            }
        }
    }

    const groups = new Map<number, number[]>();
    for (let i = 0; i < features.length; i++) {
        const root = find(i);
        const group = groups.get(root);
        if (group == null) {
            groups.set(root, [i]);
        } else {
            group.push(i);
        }
    }

    const merged: Feature[] = [];
    for (const indices of groups.values()) {
        appendMerged(merged, features, polys, extents, indices);
    }
    return { type: 'FeatureCollection', features: merged };
};

/**
 * Merge every feature into a single MultiPolygon. Use when the whole collection shares one style
 * (a fire's burnt area), so disjoint pieces simply render as separate parts of the one shape.
 */
export const unionAllFeatures = (collection: FeatureCollection): FeatureCollection => {
    const features = collection.features;
    if (features.length < 2) {
        return collection;
    }
    const polys = features.map((feature) => toMultiPoly(feature.geometry));
    const extents = polys.map(extentOf);
    const indices = features.map((_, index) => index).filter((index) => !isEmpty(polys[index]));
    if (indices.length < 2) {
        return collection;
    }
    const merged: Feature[] = [];
    appendMerged(merged, features, polys, extents, indices);
    return { type: 'FeatureCollection', features: merged };
};
