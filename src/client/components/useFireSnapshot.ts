import { useMemo } from 'react';
import type { Feature, FeatureCollection, Geometry } from 'geojson';
import type { FireMember } from '../lib/api';

type FireProperties = { featureId?: string; changedAt?: string };

/** Time points of the member snapshots. Assumes `members` are in ascending time order. */
export function useFireSnapshot(
    source: FeatureCollection | null,
    members: FireMember[],
    cursor: number | null,
) {
    const times = useMemo(() => members.map((member) => Date.parse(member.created_at)), [members]);

    // The snapshot in effect is the latest one at or before the time cursor.
    const currentMember = useMemo(() => {
        if (cursor == null || members.length === 0) {
            return null;
        }
        let best: FireMember | null = null;
        for (const member of members) {
            if (Date.parse(member.created_at) <= cursor) {
                best = member;
            } else {
                break;
            }
        }
        return best ?? members[0];
    }, [members, cursor]);

    const currentFeature = useMemo<Feature<Geometry, FireProperties> | null>(() => {
        if (source == null || currentMember == null) {
            return null;
        }
        const feature = source.features.find(
            (candidate) =>
                (candidate.properties as FireProperties | null)?.featureId ===
                currentMember.feature_id,
        );
        return (feature as Feature<Geometry, FireProperties> | undefined) ?? null;
    }, [source, currentMember]);

    const snapshot = useMemo<FeatureCollection>(
        () => ({
            type: 'FeatureCollection',
            features: currentFeature == null ? [] : [currentFeature],
        }),
        [currentFeature],
    );

    return { times, currentMember, currentFeature, snapshot };
}
