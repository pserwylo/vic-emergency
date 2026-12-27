import { Kysely } from 'kysely';

export async function up(db: Kysely<unknown>): Promise<void> {
    await db.schema.alterTable('weather_observation').addColumn('captured_at', 'integer').execute();

    await db.schema
        .createTable('weather_fetch')
        .addColumn('id', 'integer', (col) => col.autoIncrement().primaryKey())
        .addColumn('fetched_at', 'integer', (col) => col.notNull())
        .addColumn('station_count', 'integer', (col) => col.notNull())
        .addColumn('observation_count', 'integer', (col) => col.notNull())
        .addColumn('inserted_count', 'integer', (col) => col.notNull())
        .execute();
}

export async function down(db: Kysely<unknown>): Promise<void> {
    await db.schema.dropTable('weather_fetch').execute();
    await db.schema.alterTable('weather_observation').dropColumn('captured_at').execute();
}
