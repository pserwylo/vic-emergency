import { randomUUID } from 'node:crypto';
import { Kysely, Transaction } from 'kysely';
import { db } from '../db';
import { DB } from '../db.types';
import { HttpError } from '../errors';
import logger from '../logger';
import { notifyNewFire, notifyNewMembers } from '../notifications';
import { FireCluster, Snapshot, clusterSnapshots, summarizeMembers } from './grouping';
import { GeometryMetrics, geometryMetrics } from './geometry';
import { slugify } from './slug';
import { significanceScore, tierForArea } from './significance';

type Exec = Kysely<DB> | Transaction<DB>;

export type FireRow = {
    id: string;
    slug: string;
    kind: string;
    parent_fire_id: string | null;
    status: string;
    significance: string;
    significance_score: number;
    public_name: string | null;
    official_name: string | null;
    peak_area_km2: number;
    span_days: number;
    snapshot_count: number;
    first_seen_at: string;
    last_seen_at: string;
    created_at: string;
    updated_at: string;
    editor_owned: number;
    retired_at: string | null;
};

export type FireNameRow = { text: string; source: string };

export type FireMemberRow = {
    feature_id: string;
    location: string | null;
    authored_at: string | null;
    created_at: string;
    removed_at: string | null;
};

export type FireEventRow = {
    id: number | null;
    kind: string;
    detail: string | null;
    actor_id: string | null;
    at: string;
};

export type PressRow = {
    id: number | null;
    url: string;
    title: string;
    publisher: string | null;
    published_at: string | null;
    matched_term: string | null;
    relevance: number | null;
};

const parseGeometry = (raw: string): GeometryMetrics | null => {
    try {
        return geometryMetrics(JSON.parse(raw));
    } catch {
        return null;
    }
};

/** Every burn-area snapshot in the database, as the grouping engine sees it. */
export const loadSnapshots = async (): Promise<Snapshot[]> => {
    const rows = await db
        .selectFrom('feature')
        .innerJoin('geometry', 'feature.id', 'geometry.feature_id')
        .select([
            'feature.id',
            'feature.location',
            'feature.authored_at',
            'feature.created_at',
            'geometry.geometry',
        ])
        .execute();

    const snapshots: Snapshot[] = [];
    for (const row of rows) {
        const metrics = parseGeometry(row.geometry);
        if (metrics == null) {
            continue;
        }
        snapshots.push({
            featureId: row.id,
            location: row.location ?? 'Unnamed Fire',
            createdAt: Date.parse(row.authored_at ?? row.created_at),
            metrics,
        });
    }
    return snapshots;
};

const insertEvent = async (
    exec: Exec,
    fireId: string,
    kind: string,
    detail: unknown,
    actorId: string | null,
    at: Date,
) => {
    await exec
        .insertInto('fire_event')
        .values({
            fire_id: fireId,
            kind,
            detail: detail == null ? null : JSON.stringify(detail),
            actor_id: actorId,
            at: at.toISOString(),
        })
        .execute();
};

const metricsOfCluster = (cluster: FireCluster) => ({
    peak_area_km2: cluster.peakAreaKm2,
    span_days: cluster.spanDays,
    snapshot_count: cluster.snapshotCount,
    first_seen_at: new Date(cluster.firstSeenAt).toISOString(),
    last_seen_at: new Date(cluster.lastSeenAt).toISOString(),
    significance: tierForArea(cluster.peakAreaKm2),
    significance_score: significanceScore(cluster),
});

const metricsChanged = (fire: FireRow, cluster: FireCluster): boolean => {
    const next = metricsOfCluster(cluster);
    return (
        fire.peak_area_km2 !== next.peak_area_km2 ||
        fire.span_days !== next.span_days ||
        fire.snapshot_count !== next.snapshot_count ||
        fire.first_seen_at !== next.first_seen_at ||
        fire.last_seen_at !== next.last_seen_at ||
        fire.significance !== next.significance ||
        fire.significance_score !== next.significance_score
    );
};

const updateMetricsIfChanged = async (
    exec: Exec,
    fireId: string,
    cluster: FireCluster,
    at: Date,
): Promise<boolean> => {
    const fire = await exec
        .selectFrom('fire')
        .selectAll()
        .where('id', '=', fireId)
        .executeTakeFirst();
    if (fire == null || !metricsChanged(fire, cluster)) {
        return false;
    }
    await exec
        .updateTable('fire')
        .set({ ...metricsOfCluster(cluster), updated_at: at.toISOString() })
        .where('id', '=', fireId)
        .execute();
    return true;
};

const refreshFireMetrics = async (exec: Exec, fireId: string, at: Date): Promise<boolean> => {
    const snapshots = await loadSnapshotsForFire(fireId, exec);
    if (snapshots.length === 0) {
        return false;
    }
    return await updateMetricsIfChanged(exec, fireId, summarizeMembers(snapshots), at);
};

const uniqueSlug = async (exec: Exec, base: string): Promise<string> => {
    const root = slugify(base) || 'fire';
    for (let suffix = 0; ; suffix++) {
        const candidate = suffix === 0 ? root : `${root}-${suffix + 1}`;
        const exists = await exec
            .selectFrom('fire')
            .select('id')
            .where('slug', '=', candidate)
            .executeTakeFirst();
        if (exists == null) {
            return candidate;
        }
    }
};

const insertSuggestedFire = async (
    exec: Exec,
    cluster: FireCluster,
    featureIds: string[],
    at: Date,
): Promise<string> => {
    const iso = at.toISOString();
    const id = `f_auto_${randomUUID().replace(/-/g, '').slice(0, 16)}`;
    const first = cluster.members.reduce((a, b) => (a.createdAt <= b.createdAt ? a : b));
    const slug = await uniqueSlug(
        exec,
        `${cluster.dominantName ?? 'fire'}-${first.featureId.slice(0, 6)}`,
    );

    await exec
        .insertInto('fire')
        .values({
            id,
            slug,
            kind: 'fire',
            parent_fire_id: null,
            status: 'suggested',
            editor_owned: 0,
            retired_at: null,
            ...metricsOfCluster(cluster),
            public_name: null,
            official_name: null,
            created_at: iso,
            updated_at: iso,
        })
        .execute();

    if (cluster.names.length > 0) {
        await exec
            .insertInto('fire_name')
            .values(
                cluster.names.map((n) => ({
                    fire_id: id,
                    text: n.text,
                    source: 'feed',
                    created_at: iso,
                })),
            )
            .execute();
    }

    await exec
        .insertInto('fire_member')
        .values(
            featureIds.map((feature_id) => ({
                fire_id: id,
                feature_id,
                method: 'auto',
                confidence: null,
                created_at: iso,
            })),
        )
        .execute();

    await insertEvent(exec, id, 'created', { snapshotCount: cluster.snapshotCount }, null, at);
    await notifyNewFire(exec, id, at);
    return id;
};

const retireFire = async (
    exec: Exec,
    fireId: string,
    reason: string,
    intoId: string | null,
    at: Date,
): Promise<void> => {
    await exec
        .updateTable('fire')
        .set({ retired_at: at.toISOString(), updated_at: at.toISOString() })
        .where('id', '=', fireId)
        .execute();
    await exec.deleteFrom('fire_member').where('fire_id', '=', fireId).execute();
    await insertEvent(exec, fireId, 'retired', { reason, into: intoId }, null, at);
};

const memberIdsOf = async (exec: Exec, fireId: string): Promise<string[]> => {
    const rows = await exec
        .selectFrom('fire_member')
        .select('feature_id')
        .where('fire_id', '=', fireId)
        .execute();
    return rows.map((row) => row.feature_id);
};

const syncAutoMembers = async (
    exec: Exec,
    fireId: string,
    nextIds: string[],
    at: Date,
): Promise<{ added: string[]; removed: string[] }> => {
    const current = new Set(await memberIdsOf(exec, fireId));
    const next = new Set(nextIds);
    const added = nextIds.filter((id) => !current.has(id));
    const removed = [...current].filter((id) => !next.has(id));

    if (removed.length > 0) {
        await exec
            .deleteFrom('fire_member')
            .where('fire_id', '=', fireId)
            .where('feature_id', 'in', removed)
            .execute();
    }
    if (added.length > 0) {
        await exec
            .insertInto('fire_member')
            .values(
                added.map((feature_id) => ({
                    fire_id: fireId,
                    feature_id,
                    method: 'auto',
                    confidence: null,
                    created_at: at.toISOString(),
                })),
            )
            .execute();
    }
    return { added, removed };
};

const intersects = (a: Set<string>, b: Set<string>): boolean => {
    for (const value of a) {
        if (b.has(value)) {
            return true;
        }
    }
    return false;
};

const overlapCount = (a: Set<string>, b: Set<string>): number => {
    let count = 0;
    for (const value of a) {
        if (b.has(value)) {
            count++;
        }
    }
    return count;
};

export type ReconcileResult = {
    created: number;
    updated: number;
    retired: number;
    attached: number;
    unchanged: number;
    ambiguous: number;
};

/**
 * Reconcile machine-suggested fires with the latest clusters. Existing IDs and slugs are kept.
 * Editor-owned fires are never retired or rewritten; they only receive new auto members.
 */
export const seedFires = async (at: Date = new Date()): Promise<ReconcileResult> => {
    const snapshots = await loadSnapshots();
    const clusters = clusterSnapshots(snapshots);
    const iso = at.toISOString();
    const result: ReconcileResult = {
        created: 0,
        updated: 0,
        retired: 0,
        attached: 0,
        unchanged: 0,
        ambiguous: 0,
    };

    await db.transaction().execute(async (trx) => {
        const fires = await trx
            .selectFrom('fire')
            .selectAll()
            .where('retired_at', 'is', null)
            .execute();
        const allMembers = await trx.selectFrom('fire_member').selectAll().execute();
        const exclusions = await trx
            .selectFrom('fire_member_exclusion')
            .select(['fire_id', 'feature_id'])
            .execute();

        const fireById = new Map(fires.map((fire) => [fire.id, fire]));
        const membersByFire = new Map<string, Set<string>>();
        for (const fire of fires) {
            membersByFire.set(fire.id, new Set());
        }
        for (const member of allMembers) {
            membersByFire.get(member.fire_id)?.add(member.feature_id);
        }
        const exclusionsByFire = new Map<string, Set<string>>();
        for (const exclusion of exclusions) {
            const set = exclusionsByFire.get(exclusion.fire_id) ?? new Set<string>();
            set.add(exclusion.feature_id);
            exclusionsByFire.set(exclusion.fire_id, set);
        }

        const isProtected = (fire: FireRow): boolean =>
            fire.status !== 'suggested' || fire.editor_owned === 1;
        const acceptsAutoMembers = (fire: FireRow): boolean =>
            fire.status === 'suggested' || fire.status === 'confirmed';

        const protectedFires = fires.filter(isProtected);
        const autoFires = fires.filter((fire) => !isProtected(fire));

        const claimedByProtected = new Map<string, string>();
        for (const fire of protectedFires) {
            for (const featureId of membersByFire.get(fire.id) ?? []) {
                if (!claimedByProtected.has(featureId)) {
                    claimedByProtected.set(featureId, fire.id);
                }
            }
        }

        const retiredAutoIds = new Set<string>();
        const autoOverlap = (ids: Set<string>, fireId: string): number =>
            overlapCount(ids, membersByFire.get(fireId) ?? new Set());

        const retireAuto = async (
            fireId: string,
            reason: string,
            intoId: string | null,
        ): Promise<void> => {
            if (retiredAutoIds.has(fireId)) {
                return;
            }
            retiredAutoIds.add(fireId);
            await retireFire(trx, fireId, reason, intoId, at);
            membersByFire.set(fireId, new Set());
            result.retired++;
        };

        type OpenCluster = { cluster: FireCluster; ids: string[]; idSet: Set<string> };
        const openClusters: OpenCluster[] = [];

        for (const cluster of clusters) {
            const ids = [...new Set(cluster.members.map((member) => member.featureId))];
            const idSet = new Set(ids);
            const protectedOverlaps = protectedFires.filter((fire) =>
                intersects(idSet, membersByFire.get(fire.id) ?? new Set()),
            );

            if (protectedOverlaps.length > 1) {
                result.ambiguous++;
                logger.warn(
                    `Cluster overlaps ${protectedOverlaps.length} editor-owned fires (${protectedOverlaps.map((f) => f.slug).join(', ')}); leaving it for review.`,
                );
                continue;
            }

            if (protectedOverlaps.length === 1) {
                const target = protectedOverlaps[0];
                if (!acceptsAutoMembers(target)) {
                    continue;
                }
                const targetMembers = membersByFire.get(target.id) ?? new Set<string>();
                const targetExclusions = exclusionsByFire.get(target.id) ?? new Set<string>();

                const absorbed = autoFires.filter(
                    (fire) => !retiredAutoIds.has(fire.id) && autoOverlap(idSet, fire.id) > 0,
                );
                for (const fire of absorbed) {
                    await retireAuto(fire.id, 'absorbed', target.id);
                }

                const added: string[] = [];
                for (const featureId of ids) {
                    const claimedBy = claimedByProtected.get(featureId);
                    if (claimedBy != null && claimedBy !== target.id) {
                        continue;
                    }
                    if (targetExclusions.has(featureId) || targetMembers.has(featureId)) {
                        continue;
                    }
                    added.push(featureId);
                }
                if (added.length > 0) {
                    await trx
                        .insertInto('fire_member')
                        .values(
                            added.map((feature_id) => ({
                                fire_id: target.id,
                                feature_id,
                                method: 'auto',
                                confidence: null,
                                created_at: iso,
                            })),
                        )
                        .execute();
                    for (const featureId of added) {
                        targetMembers.add(featureId);
                        claimedByProtected.set(featureId, target.id);
                    }
                    await refreshFireMetrics(trx, target.id, at);
                    await insertEvent(
                        trx,
                        target.id,
                        'auto-members-added',
                        { featureIds: added },
                        null,
                        at,
                    );
                    await notifyNewMembers(trx, target.id, added, at);
                    result.attached += added.length;
                } else {
                    result.unchanged++;
                }
                continue;
            }

            openClusters.push({ cluster, ids, idSet });
        }

        type Candidate = { clusterIndex: number; fireId: string; overlap: number; ratio: number };
        const candidates: Candidate[] = [];
        for (let index = 0; index < openClusters.length; index++) {
            const { idSet, ids } = openClusters[index];
            for (const fire of autoFires) {
                if (retiredAutoIds.has(fire.id)) {
                    continue;
                }
                const overlap = autoOverlap(idSet, fire.id);
                if (overlap === 0) {
                    continue;
                }
                const ratio = overlap / Math.min(ids.length, membersByFire.get(fire.id)?.size ?? 0);
                if (ratio >= 0.5) {
                    candidates.push({ clusterIndex: index, fireId: fire.id, overlap, ratio });
                }
            }
        }
        candidates.sort((a, b) => {
            if (b.overlap !== a.overlap) return b.overlap - a.overlap;
            if (b.ratio !== a.ratio) return b.ratio - a.ratio;
            const fa = fireById.get(a.fireId);
            const fb = fireById.get(b.fireId);
            const createdCompare = (fa?.created_at ?? '').localeCompare(fb?.created_at ?? '');
            return createdCompare !== 0 ? createdCompare : a.fireId.localeCompare(b.fireId);
        });

        const clusterToFire = new Map<number, string>();
        const fireToCluster = new Map<string, number>();
        for (const candidate of candidates) {
            if (clusterToFire.has(candidate.clusterIndex) || fireToCluster.has(candidate.fireId)) {
                continue;
            }
            clusterToFire.set(candidate.clusterIndex, candidate.fireId);
            fireToCluster.set(candidate.fireId, candidate.clusterIndex);
        }

        for (let index = 0; index < openClusters.length; index++) {
            const { cluster, ids, idSet } = openClusters[index];
            const matchedId = clusterToFire.get(index);
            let survivorId: string | null = matchedId ?? null;

            if (matchedId == null) {
                survivorId = await insertSuggestedFire(trx, cluster, ids, at);
                result.created++;
            } else {
                const { added, removed } = await syncAutoMembers(trx, matchedId, ids, at);
                const metricsDidChange = await updateMetricsIfChanged(trx, matchedId, cluster, at);
                if (added.length > 0) {
                    await notifyNewMembers(trx, matchedId, added, at);
                }
                if (added.length > 0 || removed.length > 0) {
                    membersByFire.set(matchedId, new Set(ids));
                }
                if (added.length > 0 || removed.length > 0 || metricsDidChange) {
                    result.updated++;
                    await insertEvent(
                        trx,
                        matchedId,
                        'auto-updated',
                        { addedFeatureIds: added, removedFeatureIds: removed },
                        null,
                        at,
                    );
                } else {
                    result.unchanged++;
                }
            }

            for (const fire of autoFires) {
                if (fire.id === matchedId || retiredAutoIds.has(fire.id)) {
                    continue;
                }
                if (fireToCluster.has(fire.id) && fireToCluster.get(fire.id) !== index) {
                    continue;
                }
                if (autoOverlap(idSet, fire.id) > 0) {
                    await retireAuto(fire.id, 'absorbed', survivorId);
                }
            }
        }

        for (const fire of autoFires) {
            if (retiredAutoIds.has(fire.id) || fireToCluster.has(fire.id)) {
                continue;
            }
            await retireAuto(fire.id, 'disappeared', null);
        }
    });

    logger.info(
        `Reconciled suggestions: ${result.created} created, ${result.updated} updated, ${result.retired} retired, ${result.attached} attached to owned fires, ${result.unchanged} unchanged.`,
    );
    return result;
};

export const listFires = async (filters: {
    status?: string | string[];
    significance?: string;
    kind?: string;
}): Promise<FireRow[]> => {
    let query = db.selectFrom('fire').selectAll().where('retired_at', 'is', null);
    if (filters.status != null) {
        const statuses = Array.isArray(filters.status) ? filters.status : [filters.status];
        if (statuses.length === 0) {
            return [];
        }
        query = query.where('status', 'in', statuses);
    }
    if (filters.significance != null) {
        query = query.where('significance', '=', filters.significance);
    }
    if (filters.kind != null) {
        query = query.where('kind', '=', filters.kind);
    }
    return await query.orderBy('significance_score', 'desc').execute();
};

export const getFireBySlug = async (slug: string): Promise<FireRow | undefined> => {
    return await db
        .selectFrom('fire')
        .selectAll()
        .where('slug', '=', slug)
        .where('retired_at', 'is', null)
        .executeTakeFirst();
};

export const getFireById = async (id: string): Promise<FireRow | undefined> => {
    return await db
        .selectFrom('fire')
        .selectAll()
        .where('id', '=', id)
        .where('retired_at', 'is', null)
        .executeTakeFirst();
};

export const getFireNames = async (fireId: string): Promise<FireNameRow[]> => {
    return await db
        .selectFrom('fire_name')
        .select(['text', 'source'])
        .where('fire_id', '=', fireId)
        .execute();
};

export const getFireMembers = async (fireId: string): Promise<FireMemberRow[]> => {
    return await db
        .selectFrom('fire_member')
        .innerJoin('feature', 'feature.id', 'fire_member.feature_id')
        .select([
            'feature.id as feature_id',
            'feature.location',
            'feature.authored_at',
            'feature.created_at',
            'feature.removed_at',
        ])
        .where('fire_member.fire_id', '=', fireId)
        .orderBy('feature.created_at', 'asc')
        .execute();
};

export type FireGeoJsonRow = {
    featureId: string;
    location: string | null;
    authoredAt: string | null;
    createdAt: string;
    geometry: string;
    areaKm2: number;
};

export const getFireGeoJsonRows = async (fireId: string): Promise<FireGeoJsonRow[]> => {
    return await db
        .selectFrom('fire_member')
        .innerJoin('feature', 'feature.id', 'fire_member.feature_id')
        .innerJoin('geometry', 'geometry.feature_id', 'feature.id')
        .select([
            'feature.id as featureId',
            'feature.location',
            'feature.authored_at as authoredAt',
            'feature.created_at as createdAt',
            'geometry.geometry',
            'geometry.area_km2 as areaKm2',
        ])
        .where('fire_member.fire_id', '=', fireId)
        .execute();
};

export const getFireEvents = async (fireId: string): Promise<FireEventRow[]> => {
    return await db
        .selectFrom('fire_event')
        .select(['id', 'kind', 'detail', 'actor_id', 'at'])
        .where('fire_id', '=', fireId)
        .orderBy('at', 'desc')
        .orderBy('id', 'desc')
        .execute();
};

export const getPressForFire = async (fireId: string): Promise<PressRow[]> => {
    return await db
        .selectFrom('press_reference')
        .select(['id', 'url', 'title', 'publisher', 'published_at', 'matched_term', 'relevance'])
        .where('fire_id', '=', fireId)
        .orderBy('relevance', 'desc')
        .execute();
};

const loadSnapshotsForFire = async (fireId: string, exec: Exec = db): Promise<Snapshot[]> => {
    const rows = await exec
        .selectFrom('fire_member')
        .innerJoin('feature', 'feature.id', 'fire_member.feature_id')
        .innerJoin('geometry', 'geometry.feature_id', 'feature.id')
        .select([
            'feature.id',
            'feature.location',
            'feature.authored_at',
            'feature.created_at',
            'geometry.geometry',
        ])
        .where('fire_member.fire_id', '=', fireId)
        .execute();

    const snapshots: Snapshot[] = [];
    for (const row of rows) {
        const metrics = parseGeometry(row.geometry);
        if (metrics == null) {
            continue;
        }
        snapshots.push({
            featureId: row.id,
            location: row.location ?? 'Unnamed Fire',
            createdAt: Date.parse(row.authored_at ?? row.created_at),
            metrics,
        });
    }
    return snapshots;
};

const recomputeFire = async (fireId: string, at: Date, exec: Exec = db): Promise<void> => {
    const snapshots = await loadSnapshotsForFire(fireId, exec);
    if (snapshots.length === 0) {
        return;
    }
    const cluster = summarizeMembers(snapshots);
    await exec
        .updateTable('fire')
        .set({
            peak_area_km2: cluster.peakAreaKm2,
            span_days: cluster.spanDays,
            snapshot_count: cluster.snapshotCount,
            first_seen_at: new Date(cluster.firstSeenAt).toISOString(),
            last_seen_at: new Date(cluster.lastSeenAt).toISOString(),
            significance: tierForArea(cluster.peakAreaKm2),
            significance_score: significanceScore(cluster),
            updated_at: at.toISOString(),
        })
        .where('id', '=', fireId)
        .execute();
};

const ensureFeatureIdsExist = async (featureIds: string[]): Promise<void> => {
    if (featureIds.length === 0) {
        return;
    }
    const rows = await db
        .selectFrom('feature')
        .select('id')
        .where('id', 'in', featureIds)
        .execute();
    const found = new Set(rows.map((r) => r.id));
    const missing = featureIds.filter((id) => !found.has(id));
    if (missing.length > 0) {
        throw new HttpError(400, `Unknown feature ids: ${missing.slice(0, 3).join(', ')}`);
    }
};

export const setPublicName = async (
    fireId: string,
    name: string,
    aliases: string[],
    actorId: string | null,
    at: Date = new Date(),
): Promise<void> => {
    await db
        .updateTable('fire')
        .set({ public_name: name, editor_owned: 1, updated_at: at.toISOString() })
        .where('id', '=', fireId)
        .execute();

    const cleaned = aliases.map((a) => a.trim()).filter((a) => a.length > 0);
    if (cleaned.length > 0) {
        await db
            .insertInto('fire_name')
            .values(
                cleaned.map((text) => ({
                    fire_id: fireId,
                    text,
                    source: 'editor',
                    created_at: at.toISOString(),
                })),
            )
            .execute();
    }
    await insertEvent(db, fireId, 'renamed', { name, aliases: cleaned }, actorId, at);
};

export const setFireStatus = async (
    fireId: string,
    status: string,
    actorId: string | null,
    at: Date = new Date(),
): Promise<void> => {
    await db
        .updateTable('fire')
        .set({ status, editor_owned: 1, updated_at: at.toISOString() })
        .where('id', '=', fireId)
        .execute();
    await insertEvent(
        db,
        fireId,
        status === 'insignificant' ? 'insignificant' : 'confirmed',
        { status },
        actorId,
        at,
    );
};

export const addMembers = async (
    fireId: string,
    featureIds: string[],
    actorId: string | null,
    at: Date = new Date(),
): Promise<void> => {
    if (featureIds.length === 0) {
        return;
    }
    await ensureFeatureIdsExist(featureIds);
    await db.transaction().execute(async (trx) => {
        await trx
            .updateTable('fire')
            .set({ editor_owned: 1, updated_at: at.toISOString() })
            .where('id', '=', fireId)
            .execute();
        await trx.deleteFrom('fire_member').where('feature_id', 'in', featureIds).execute();
        await trx
            .deleteFrom('fire_member_exclusion')
            .where('fire_id', '=', fireId)
            .where('feature_id', 'in', featureIds)
            .execute();
        await trx
            .insertInto('fire_member')
            .values(
                featureIds.map((feature_id) => ({
                    fire_id: fireId,
                    feature_id,
                    method: 'editor',
                    confidence: null,
                    created_at: at.toISOString(),
                })),
            )
            .execute();
    });
    await recomputeFire(fireId, at);
    await insertEvent(db, fireId, 'members-added', { featureIds }, actorId, at);
};

export const removeMembers = async (
    fireId: string,
    featureIds: string[],
    actorId: string | null,
    at: Date = new Date(),
): Promise<void> => {
    if (featureIds.length === 0) {
        return;
    }
    await db.transaction().execute(async (trx) => {
        await trx
            .updateTable('fire')
            .set({ editor_owned: 1, updated_at: at.toISOString() })
            .where('id', '=', fireId)
            .execute();
        await trx
            .deleteFrom('fire_member')
            .where('fire_id', '=', fireId)
            .where('feature_id', 'in', featureIds)
            .execute();
        await trx
            .insertInto('fire_member_exclusion')
            .values(
                featureIds.map((feature_id) => ({
                    fire_id: fireId,
                    feature_id,
                    actor_id: actorId,
                    created_at: at.toISOString(),
                })),
            )
            .onConflict((oc) => oc.columns(['fire_id', 'feature_id']).doNothing())
            .execute();
    });
    await recomputeFire(fireId, at);
    await insertEvent(db, fireId, 'members-removed', { featureIds }, actorId, at);
};

export const mergeFires = async (
    fromIds: string[],
    intoId: string,
    actorId: string | null,
    at: Date = new Date(),
): Promise<void> => {
    const target = await getFireById(intoId);
    if (target == null) {
        throw new HttpError(400, `Unknown target fire: ${intoId}`);
    }
    await db
        .updateTable('fire')
        .set({ editor_owned: 1, updated_at: at.toISOString() })
        .where('id', '=', intoId)
        .execute();

    const featureIds: string[] = [];
    for (const fromId of fromIds) {
        const members = await db
            .selectFrom('fire_member')
            .select('feature_id')
            .where('fire_id', '=', fromId)
            .execute();
        featureIds.push(...members.map((m) => m.feature_id));
    }
    if (featureIds.length > 0) {
        await db.deleteFrom('fire_member').where('feature_id', 'in', featureIds).execute();
        await db
            .deleteFrom('fire_member_exclusion')
            .where('fire_id', '=', intoId)
            .where('feature_id', 'in', featureIds)
            .execute();
        await db
            .insertInto('fire_member')
            .values(
                featureIds.map((feature_id) => ({
                    fire_id: intoId,
                    feature_id,
                    method: 'editor',
                    confidence: null,
                    created_at: at.toISOString(),
                })),
            )
            .execute();
    }

    for (const fromId of fromIds) {
        await db
            .updateTable('fire')
            .set({ status: 'merged', updated_at: at.toISOString() })
            .where('id', '=', fromId)
            .execute();
        await insertEvent(db, fromId, 'merged', { into: intoId }, actorId, at);
    }

    await recomputeFire(intoId, at);
    await insertEvent(db, intoId, 'merge-absorbed', { from: fromIds, featureIds }, actorId, at);
};

/** Create a new suggested fire from a subset of an existing fire's members. */
export const splitFire = async (
    fireId: string,
    featureIds: string[],
    actorId: string | null,
    at: Date = new Date(),
): Promise<string> => {
    if (featureIds.length === 0) {
        throw new HttpError(400, 'featureIds is required');
    }
    const source = await getFireById(fireId);
    if (source == null) {
        throw new HttpError(404, 'Fire not found');
    }
    await ensureFeatureIdsExist(featureIds);

    const newId = `f_split_${at.getTime().toString(36)}`;
    const slug = `${slugify(source.public_name ?? source.slug)}-${at.getTime().toString(36)}`;

    await db.transaction().execute(async (trx) => {
        await trx
            .updateTable('fire')
            .set({ editor_owned: 1, updated_at: at.toISOString() })
            .where('id', '=', fireId)
            .execute();
        await trx
            .insertInto('fire')
            .values({
                id: newId,
                slug,
                kind: 'fire',
                parent_fire_id: source.parent_fire_id,
                status: 'suggested',
                editor_owned: 1,
                retired_at: null,
                significance: 'minor',
                significance_score: 0,
                public_name: null,
                official_name: null,
                peak_area_km2: 0,
                span_days: 0,
                snapshot_count: featureIds.length,
                first_seen_at: at.toISOString(),
                last_seen_at: at.toISOString(),
                created_at: at.toISOString(),
                updated_at: at.toISOString(),
            })
            .execute();

        await trx.deleteFrom('fire_member').where('feature_id', 'in', featureIds).execute();
        await trx
            .insertInto('fire_member_exclusion')
            .values(
                featureIds.map((feature_id) => ({
                    fire_id: fireId,
                    feature_id,
                    actor_id: actorId,
                    created_at: at.toISOString(),
                })),
            )
            .onConflict((oc) => oc.columns(['fire_id', 'feature_id']).doNothing())
            .execute();
        await trx
            .insertInto('fire_member')
            .values(
                featureIds.map((feature_id) => ({
                    fire_id: newId,
                    feature_id,
                    method: 'editor',
                    confidence: null,
                    created_at: at.toISOString(),
                })),
            )
            .execute();
    });

    await recomputeFire(newId, at);
    await recomputeFire(fireId, at);
    await insertEvent(db, fireId, 'split', { into: newId, featureIds }, actorId, at);
    await insertEvent(db, newId, 'created', { splitFrom: fireId }, actorId, at);
    return newId;
};

export const attachPress = async (
    fireId: string | null,
    reference: {
        url: string;
        title: string;
        publisher: string | null;
        publishedAt: string | null;
        matchedTerm: string | null;
        relevance: number | null;
    },
    at: Date = new Date(),
): Promise<void> => {
    await db
        .insertInto('press_reference')
        .values({
            fire_id: fireId,
            url: reference.url,
            title: reference.title,
            publisher: reference.publisher,
            published_at: reference.publishedAt,
            matched_term: reference.matchedTerm,
            relevance: reference.relevance,
            created_at: at.toISOString(),
        })
        .onConflict((oc) => oc.column('url').doNothing())
        .execute();
};
