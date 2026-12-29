import { useMemo } from 'react';
import type { FeatureCollection, Geometry } from 'geojson';
import type { FireMember } from '../lib/api';
import { memberAuthoredAt } from '../lib/api';
import { unionOverlappingFeatures } from '../lib/union';

type FireProperties = { featureId?: string; changedAt?: string; areaKm2?: number };

/** Bounding-box area of a geometry, used only to tell the fire's main body from tiny fragments. */
function bboxArea(geometry: Geometry | null): number | null {
    if (geometry == null) {
        return null;
    }
    let minLng = Infinity;
    let maxLng = -Infinity;
    let minLat = Infinity;
    let maxLat = -Infinity;
    const walk = (value: unknown): void => {
        if (!Array.isArray(value)) {
            return;
        }
        if (typeof value[0] === 'number' && typeof value[1] === 'number') {
            minLng = Math.min(minLng, value[0]);
            maxLng = Math.max(maxLng, value[0]);
            minLat = Math.min(minLat, value[1]);
            maxLat = Math.max(maxLat, value[1]);
            return;
        }
        value.forEach(walk);
    };
    const walkGeometry = (geom: Geometry | null | undefined): void => {
        if (geom == null) {
            return;
        }
        if (geom.type === 'GeometryCollection') {
            geom.geometries.forEach(walkGeometry);
            return;
        }
        walk((geom as { coordinates?: unknown }).coordinates);
    };
    walkGeometry(geometry);
    if (!Number.isFinite(minLng)) {
        return null;
    }
    return (maxLng - minLng) * (maxLat - minLat);
}

/**
 * Time points that hold data (distinct — a fire can emit several members at once), plus the
 * member geometries visible at the cursor. A member is visible while its
 * `[authored_at, removed_at)` window contains the cursor; on top of that we carry the fire's
 * last substantial footprint forward, so a transient feed gap does not collapse the fire to a
 * stray fragment. Overlapping members are unioned so translucent fills do not stack; disjoint
 * members keep their own `changedAt` so the map can still shade them by recency.
 */
const visibleIdsAt = (
    members: FireMember[],
    sizes: Map<string, number>,
    cursor: number,
): string[] => {
    const peak = members.reduce(
        (max, member) => Math.max(max, sizes.get(member.feature_id) ?? 0),
        0,
    );
    const substantial = peak * 0.1;
    const visible = new Set<string>();
    let footprint: string | null = null;
    let footprintAt = -Infinity;
    for (const member of members) {
        const created = Date.parse(memberAuthoredAt(member));
        if (created > cursor) {
            continue;
        }
        const removed = member.removed_at == null ? Infinity : Date.parse(member.removed_at);
        if (cursor < removed) {
            visible.add(member.feature_id);
        }
        if ((sizes.get(member.feature_id) ?? 0) >= substantial && created >= footprintAt) {
            footprint = member.feature_id;
            footprintAt = created;
        }
    }
    if (footprint != null) {
        visible.add(footprint);
    }
    return [...visible].sort();
};

export function useFireSnapshot(
    source: FeatureCollection | null,
    members: FireMember[],
    cursor: number | null,
) {
    const times = useMemo(() => {
        const unique = new Set(members.map((member) => Date.parse(memberAuthoredAt(member))));
        return [...unique].sort((a, b) => a - b);
    }, [members]);

    const sizes = useMemo(() => {
        const map = new Map<string, number>();
        for (const feature of source?.features ?? []) {
            const properties = feature.properties as FireProperties | null;
            const id = properties?.featureId;
            const area =
                typeof properties?.areaKm2 === 'number'
                    ? properties.areaKm2
                    : bboxArea(feature.geometry);
            if (id != null && area != null) {
                map.set(id, area);
            }
        }
        return map;
    }, [source]);

    const visibleKey = useMemo(() => {
        if (cursor == null) {
            return '';
        }
        return visibleIdsAt(members, sizes, cursor).join('|');
    }, [members, cursor, sizes]);

    const activity = useMemo(
        () =>
            times.map((time) => ({
                time,
                areaKm2: visibleIdsAt(members, sizes, time).reduce(
                    (sum, id) => sum + (sizes.get(id) ?? 0),
                    0,
                ),
            })),
        [times, members, sizes],
    );

    const snapshot = useMemo<FeatureCollection>(() => {
        if (source == null || visibleKey === '') {
            return { type: 'FeatureCollection', features: [] };
        }
        const visible = new Set(visibleKey.split('|'));
        const features = source.features.filter((candidate) =>
            visible.has((candidate.properties as FireProperties | null)?.featureId ?? ''),
        );
        return unionOverlappingFeatures({ type: 'FeatureCollection', features });
    }, [source, visibleKey]);

    return { times, snapshot, activity };
}
