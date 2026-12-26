import {
    GeometryMetrics,
    bboxContains,
    bboxNear,
    bboxOfList,
    bboxOverlapRatio,
    centroidDistanceKm,
} from './geometry';

export type Snapshot = {
    featureId: string;
    location: string;
    createdAt: number;
    metrics: GeometryMetrics;
};

export type FireCluster = {
    members: Snapshot[];
    peakAreaKm2: number;
    spanDays: number;
    snapshotCount: number;
    firstSeenAt: number;
    lastSeenAt: number;
    dominantName: string | null;
    names: { text: string; count: number }[];
    centroidLng: number;
    centroidLat: number;
};

const DAY = 86_400_000;

/** Consecutive snapshots chain while their gaps stay under this. */
const CHAIN_GAP_DAYS = 20;
/** bbox buffer (~2 km in degrees) for chaining a snapshot to a cluster. */
const CHAIN_BUFFER = 0.02;
/** Two clusters merge only if their active windows overlap by more than this. */
const MERGE_OVERLAP_DAYS = 2;
const MERGE_BBOX_RATIO = 0.25;
/** A shared name merges clusters within this gap/distance (feed re-emission cleanup). */
const NAME_MERGE_GAP_DAYS = 45;
const NAME_MERGE_DISTANCE_KM = 100;

type Chain = {
    members: Snapshot[];
    lastT: number;
    lastMetrics: GeometryMetrics;
};

const greedyChain = (snapshots: Snapshot[]): Chain[] => {
    const clusters: Chain[] = [];
    for (const snapshot of snapshots) {
        const t = snapshot.createdAt;
        let best: Chain | null = null;
        let bestScore = -1;
        for (const cluster of clusters) {
            if (t - cluster.lastT > CHAIN_GAP_DAYS * DAY) {
                continue;
            }
            let score = -1;
            if (bboxNear(snapshot.metrics, cluster.lastMetrics, CHAIN_BUFFER)) {
                score = 1;
            }
            if (
                bboxContains(
                    cluster.lastMetrics,
                    snapshot.metrics.centroidLng,
                    snapshot.metrics.centroidLat,
                ) ||
                bboxContains(
                    snapshot.metrics,
                    cluster.lastMetrics.centroidLng,
                    cluster.lastMetrics.centroidLat,
                )
            ) {
                score = 2;
            }
            if (score > bestScore) {
                bestScore = score;
                best = cluster;
            }
        }
        if (best != null) {
            best.members.push(snapshot);
            best.lastT = t;
            best.lastMetrics = snapshot.metrics;
        } else {
            clusters.push({ members: [snapshot], lastT: t, lastMetrics: snapshot.metrics });
        }
    }
    return clusters;
};

export const summarizeMembers = (members: Snapshot[]): FireCluster => {
    const peakAreaKm2 = members.reduce((max, m) => Math.max(max, m.metrics.areaKm2), 0);
    const firstSeenAt = Math.min(...members.map((m) => m.createdAt));
    const lastSeenAt = Math.max(...members.map((m) => m.createdAt));

    const nameCounts = new Map<string, number>();
    for (const m of members) {
        nameCounts.set(m.location, (nameCounts.get(m.location) ?? 0) + 1);
    }
    const names = [...nameCounts.entries()]
        .map(([text, count]) => ({ text, count }))
        .sort((a, b) => b.count - a.count || a.text.localeCompare(b.text));

    const centroidLng = members.reduce((s, m) => s + m.metrics.centroidLng, 0) / members.length;
    const centroidLat = members.reduce((s, m) => s + m.metrics.centroidLat, 0) / members.length;

    return {
        members,
        peakAreaKm2,
        spanDays: (lastSeenAt - firstSeenAt) / DAY,
        snapshotCount: members.length,
        firstSeenAt,
        lastSeenAt,
        dominantName: names[0]?.text ?? null,
        names,
        centroidLng,
        centroidLat,
    };
};

/**
 * Group snapshots into candidate fires using only database signals: spatial-temporal chaining
 * followed by name-based tidying. See docs/editorial-plan.md for the rationale and calibration.
 */
export const clusterSnapshots = (snapshots: Snapshot[]): FireCluster[] => {
    const ordered = [...snapshots].sort((a, b) => a.createdAt - b.createdAt);
    const chains = greedyChain(ordered);

    const parent = chains.map((_, index) => index);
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
    const union = (a: number, b: number) => {
        const rootA = find(a);
        const rootB = find(b);
        if (rootA !== rootB) {
            parent[rootA] = rootB;
        }
    };

    const boxes = chains.map((c) => bboxOfList(c.members.map((m) => m.metrics)));
    const starts = chains.map((c) => Math.min(...c.members.map((m) => m.createdAt)));
    const ends = chains.map((c) => Math.max(...c.members.map((m) => m.createdAt)));
    const nameSets = chains.map((c) => new Set(c.members.map((m) => m.location)));

    // (1) spatial + temporal merge
    for (let i = 0; i < chains.length; i++) {
        for (let j = i + 1; j < chains.length; j++) {
            const overlap = Math.min(ends[i], ends[j]) - Math.max(starts[i], starts[j]);
            if (overlap <= MERGE_OVERLAP_DAYS * DAY) {
                continue;
            }
            const ratio = bboxOverlapRatio(boxes[i], boxes[j]);
            const cornerContained = bboxContains(boxes[i], boxes[j].minLng, boxes[j].minLat);
            if (ratio > MERGE_BBOX_RATIO || cornerContained) {
                union(i, j);
            }
        }
    }

    // (2) exact-name + proximity + time merge (collapses feed re-emission duplicates)
    for (let i = 0; i < chains.length; i++) {
        for (let j = i + 1; j < chains.length; j++) {
            let shared = false;
            for (const name of nameSets[i]) {
                if (nameSets[j].has(name)) {
                    shared = true;
                    break;
                }
            }
            if (!shared) {
                continue;
            }
            const gap = Math.max(0, Math.max(starts[i], starts[j]) - Math.min(ends[i], ends[j]));
            if (gap > NAME_MERGE_GAP_DAYS * DAY) {
                continue;
            }
            if (centroidDistanceKm(boxes[i], boxes[j]) > NAME_MERGE_DISTANCE_KM) {
                continue;
            }
            union(i, j);
        }
    }

    const grouped = new Map<number, Snapshot[]>();
    for (let i = 0; i < chains.length; i++) {
        const root = find(i);
        const existing = grouped.get(root);
        if (existing == null) {
            grouped.set(root, [...chains[i].members]);
        } else {
            existing.push(...chains[i].members);
        }
    }

    return [...grouped.values()]
        .map(summarizeMembers)
        .sort((a, b) => b.peakAreaKm2 - a.peakAreaKm2);
};
