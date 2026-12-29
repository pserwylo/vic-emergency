import SQLite from 'better-sqlite3';
import { Kysely, sql, SqliteDialect } from 'kysely';
import { Migrator } from 'kysely/migration';
import { afterEach, describe, expect, it } from 'vitest';
import { DB } from '../src/db.types';
import { migrations } from '../src/migration-manifest';
import { runMigrations } from '../src/migrate';

const oldMigrations = Object.fromEntries(
    Object.entries(migrations).filter(([name]) => !name.startsWith('2026-12-29')),
);

const preAreaMigrations = Object.fromEntries(
    Object.entries(migrations).filter(([name]) => name !== '2026-12-29 03-00-00 geometry-area'),
);

const createDatabase = () =>
    new Kysely<DB>({
        dialect: new SqliteDialect({ database: new SQLite(':memory:') }),
    });

const databases: Kysely<DB>[] = [];

afterEach(async () => {
    await Promise.all(databases.splice(0).map((database) => database.destroy()));
});

describe('migrations', () => {
    it('recovers when a previous SQLite migration run stopped partway through', async () => {
        const database = createDatabase();
        databases.push(database);

        const migrator = new Migrator({
            db: database,
            provider: { getMigrations: async () => oldMigrations },
        });
        const { error } = await migrator.migrateToLatest();
        expect(error).toBeUndefined();

        // Simulate the non-transactional partial state left by an interrupted migration.
        await database.schema
            .alterTable('fire')
            .addColumn('editor_owned', 'integer', (col) => col.notNull().defaultTo(0))
            .execute();

        await runMigrations(database);

        const tables = await database.introspection.getTables();
        const tableNames = tables.map((table) => table.name);
        expect(tableNames).toEqual(
            expect.arrayContaining([
                'fire',
                'fire_member_exclusion',
                'job_run',
                'user',
                'session',
                'notification',
                'user_notification',
            ]),
        );
        const fireColumns = tables
            .find((table) => table.name === 'fire')
            ?.columns.map((column) => column.name);
        expect(fireColumns).toEqual(expect.arrayContaining(['editor_owned', 'retired_at']));
    });

    it('backfills geometry area for existing rows', async () => {
        const database = createDatabase();
        databases.push(database);

        const migrator = new Migrator({
            db: database,
            provider: { getMigrations: async () => preAreaMigrations },
        });
        const { error } = await migrator.migrateToLatest();
        expect(error).toBeUndefined();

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
        await sql`
            insert into feature (id, location, created_at, updated_at)
            values ('f1', 'Test Fire', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')
        `.execute(database);
        await sql`
            insert into geometry (feature_id, hash, geometry, created_at)
            values ('f1', 'h1', ${polygon}, '2026-01-01T00:00:00.000Z')
        `.execute(database);

        await runMigrations(database);

        const row = await sql<{ area_km2: number }>`
            select area_km2 from geometry where feature_id = 'f1' and hash = 'h1'
        `.execute(database);
        expect(row.rows[0]?.area_km2).toBeGreaterThan(0);
    });
});
