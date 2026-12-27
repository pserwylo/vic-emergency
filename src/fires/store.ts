import { Kysely, Transaction } from 'kysely';
import { db } from '../db';
import { DB } from '../db.types';
import { HttpError } from '../errors';
import logger from '../logger';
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

const fireIdForCluster = (cluster: FireCluster): string => {
    const first = cluster.members.reduce((a, b) => (a.createdAt <= b.createdAt ? a : b));
    return `f_${first.featureId.slice(0, 16)}`;
};

/** Insert a seeded cluster unless a human-owned fire already owns the derived id. */
const insertCluster = async (
    exec: Exec,
    cluster: FireCluster,
    iso: string,
    at: Date,
    preservedIds: Set<string>,
): Promise<boolean> => {
    const id = fireIdForCluster(cluster);
    if (preservedIds.has(id)) {
        return false;
    }
    const first = cluster.members.reduce((a, b) => (a.createdAt <= b.createdAt ? a : b));
    const slug = `${slugify(cluster.dominantName ?? 'fire') || 'fire'}-${first.featureId.slice(0, 6)}`;
    const significance = tierForArea(cluster.peakAreaKm2);

    await exec
        .insertInto('fire')
        .values({
            id,
            slug,
            kind: 'fire',
            parent_fire_id: null,
            status: 'suggested',
            significance,
            significance_score: significanceScore(cluster),
            public_name: null,
            official_name: null,
            peak_area_km2: cluster.peakAreaKm2,
            span_days: cluster.spanDays,
            snapshot_count: cluster.snapshotCount,
            first_seen_at: new Date(cluster.firstSeenAt).toISOString(),
            last_seen_at: new Date(cluster.lastSeenAt).toISOString(),
            created_at: iso,
            updated_at: iso,
        })
        .execute();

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

    await exec
        .insertInto('fire_member')
        .values(
            cluster.members.map((m) => ({
                fire_id: id,
                feature_id: m.featureId,
                method: 'seed',
                confidence: null,
                created_at: iso,
            })),
        )
        .execute();

    await insertEvent(exec, id, 'created', { snapshotCount: cluster.snapshotCount }, null, at);
    return true;
};

/**
 * Recompute data-driven suggestions in one transaction. Only touches `suggested` fires, so
 * confirmed fires, complexes and human edits survive a re-run.
 */
export const seedFires = async (at: Date = new Date()): Promise<{ fires: number }> => {
    const snapshots = await loadSnapshots();
    const clusters = clusterSnapshots(snapshots);
    const iso = at.toISOString();

    const preserved = await db
        .selectFrom('fire')
        .select('id')
        .where('status', '!=', 'suggested')
        .execute();
    const preservedIds = new Set(preserved.map((r) => r.id));

    let inserted = 0;
    await db.transaction().execute(async (trx) => {
        const removable = await trx
            .selectFrom('fire')
            .select('id')
            .where('status', '=', 'suggested')
            .where('kind', '=', 'fire')
            .execute();
        const ids = removable.map((r) => r.id);
        if (ids.length > 0) {
            await trx.deleteFrom('fire_member').where('fire_id', 'in', ids).execute();
            await trx.deleteFrom('fire_name').where('fire_id', 'in', ids).execute();
            await trx.deleteFrom('fire_event').where('fire_id', 'in', ids).execute();
            await trx.deleteFrom('fire').where('id', 'in', ids).execute();
        }

        for (const cluster of clusters) {
            const didInsert = await insertCluster(trx, cluster, iso, at, preservedIds);
            if (didInsert) {
                inserted++;
            }
        }
    });

    logger.info(`Seeded ${inserted} suggested fires from ${snapshots.length} snapshots`);
    return { fires: inserted };
};

export const listFires = async (filters: {
    status?: string;
    significance?: string;
    kind?: string;
}): Promise<FireRow[]> => {
    let query = db.selectFrom('fire').selectAll();
    if (filters.status != null) {
        query = query.where('status', '=', filters.status);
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
    return await db.selectFrom('fire').selectAll().where('slug', '=', slug).executeTakeFirst();
};

export const getFireById = async (id: string): Promise<FireRow | undefined> => {
    return await db.selectFrom('fire').selectAll().where('id', '=', id).executeTakeFirst();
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

const loadSnapshotsForFire = async (fireId: string): Promise<Snapshot[]> => {
    const rows = await db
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

const recomputeFire = async (fireId: string, at: Date): Promise<void> => {
    const snapshots = await loadSnapshotsForFire(fireId);
    if (snapshots.length === 0) {
        return;
    }
    const cluster = summarizeMembers(snapshots);
    await db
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
        .set({ public_name: name, updated_at: at.toISOString() })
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
        .set({ status, updated_at: at.toISOString() })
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
    await db.deleteFrom('fire_member').where('feature_id', 'in', featureIds).execute();
    await db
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
    await db
        .deleteFrom('fire_member')
        .where('fire_id', '=', fireId)
        .where('feature_id', 'in', featureIds)
        .execute();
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
            .insertInto('fire')
            .values({
                id: newId,
                slug,
                kind: 'fire',
                parent_fire_id: source.parent_fire_id,
                status: 'suggested',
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
