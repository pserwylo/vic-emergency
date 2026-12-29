import request from 'supertest';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { getActivitySeries } from '../src/activity';
import { db } from '../src/db';
import { migrate, resetDatabase, testApp } from './helpers';

const app = testApp();

const insertGeometry = async (values: {
    featureId: string;
    hash: string;
    areaKm2: number;
    createdAt: string;
    removedAt: string | null;
}) => {
    await db
        .insertInto('geometry')
        .values({
            feature_id: values.featureId,
            hash: values.hash,
            geometry: '{}',
            area_km2: values.areaKm2,
            created_at: values.createdAt,
            removed_at: values.removedAt,
        })
        .execute();
};

beforeAll(async () => {
    await migrate();
});

beforeEach(async () => {
    await resetDatabase();
    await db
        .insertInto('feature')
        .values({
            id: 'f1',
            location: 'Test Fire',
            authored_at: null,
            created_at: '2026-01-01T00:00:00.000Z',
            updated_at: '2026-01-01T00:00:00.000Z',
            removed_at: null,
        })
        .execute();
});

describe('activity series', () => {
    it('aggregates daily reported burn area and smooths the series', async () => {
        await insertGeometry({
            featureId: 'f1',
            hash: 'h1',
            areaKm2: 100,
            createdAt: '2026-01-01T00:00:00.000Z',
            removedAt: '2026-01-03T00:00:00.000Z',
        });
        await insertGeometry({
            featureId: 'f1',
            hash: 'h1-again',
            areaKm2: 80,
            createdAt: '2026-01-01T06:00:00.000Z',
            removedAt: '2026-01-03T00:00:00.000Z',
        });
        await insertGeometry({
            featureId: 'f1',
            hash: 'h2',
            areaKm2: 50,
            createdAt: '2026-01-02T00:00:00.000Z',
            removedAt: null,
        });

        const daily = await getActivitySeries(1);
        expect(daily).toEqual([
            { at: '2026-01-01T00:00:00.000Z', areaKm2: 100 },
            { at: '2026-01-02T00:00:00.000Z', areaKm2: 50 },
            { at: '2026-01-03T00:00:00.000Z', areaKm2: 0 },
        ]);

        const smoothed = await getActivitySeries();
        const response = await request(app).get('/api/features/activity').expect(200);
        expect(response.body).toEqual(smoothed);
    });
});
