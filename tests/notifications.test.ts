import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { db } from '../src/db';
import { seedFires, setFireStatus } from '../src/fires/store';
import { migrate, resetDatabase } from './helpers';

const polygon = JSON.stringify({
    type: 'Polygon',
    coordinates: [
        [
            [146.8, -36.1],
            [146.9, -36.1],
            [146.9, -36.2],
            [146.8, -36.2],
            [146.8, -36.1],
        ],
    ],
});

const insertSnapshot = async (id: string, createdAt: Date) => {
    const iso = createdAt.toISOString();
    await db
        .insertInto('feature')
        .values({
            id,
            location: 'Test Fire',
            authored_at: null,
            created_at: iso,
            updated_at: iso,
            removed_at: null,
        })
        .execute();
    await db
        .insertInto('geometry')
        .values({
            feature_id: id,
            hash: `hash-${id}`,
            geometry: polygon,
            area_km2: 100,
            created_at: iso,
            removed_at: null,
        })
        .execute();
};

const notifications = async () =>
    await db
        .selectFrom('notification')
        .select(['fire_id', 'kind', 'detail', 'created_at'])
        .orderBy('id', 'asc')
        .execute();

beforeAll(async () => {
    await migrate();
});

beforeEach(async () => {
    await resetDatabase();
});

describe('fire notification generation', () => {
    it('notifies on new suggested fires and snapshots added to them', async () => {
        const t1 = new Date('2026-01-01T00:00:00.000Z');
        await insertSnapshot('f1', t1);
        await seedFires(t1);
        expect(await notifications()).toEqual([
            {
                fire_id: expect.stringMatching(/^f_auto_/),
                kind: 'new-fire',
                detail: null,
                created_at: t1.toISOString(),
            },
        ]);

        const t2 = new Date('2026-01-02T00:00:00.000Z');
        await insertSnapshot('f2', t2);
        await seedFires(t2);
        const rows = await notifications();
        expect(rows).toHaveLength(2);
        expect(rows[1]).toMatchObject({
            fire_id: rows[0].fire_id,
            kind: 'new-snapshot',
            detail: JSON.stringify({ featureIds: ['f2'] }),
            created_at: t2.toISOString(),
        });
    });

    it('notifies on snapshots added to confirmed fires', async () => {
        const t1 = new Date('2026-01-01T00:00:00.000Z');
        await insertSnapshot('f1', t1);
        await seedFires(t1);
        const fire = await db.selectFrom('fire').selectAll().executeTakeFirstOrThrow();
        await setFireStatus(fire.id, 'confirmed', null, t1);

        const t2 = new Date('2026-01-02T00:00:00.000Z');
        await insertSnapshot('f2', t2);
        await seedFires(t2);
        const rows = await notifications();
        expect(rows).toHaveLength(2);
        expect(rows[1]).toMatchObject({
            fire_id: fire.id,
            kind: 'new-snapshot',
            detail: JSON.stringify({ featureIds: ['f2'] }),
        });
    });
});
