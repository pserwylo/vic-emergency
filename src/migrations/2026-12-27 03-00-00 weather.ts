import { Kysely, sql } from 'kysely';

export async function up(db: Kysely<unknown>): Promise<void> {
    await db.schema
        .createTable('weather_station')
        .addColumn('wmo', 'integer', (col) => col.notNull().primaryKey())
        .addColumn('bom_id', 'text')
        .addColumn('name', 'text', (col) => col.notNull())
        .addColumn('state', 'text', (col) => col.notNull())
        .addColumn('lat', 'real', (col) => col.notNull())
        .addColumn('lon', 'real', (col) => col.notNull())
        .addColumn('station_type', 'text')
        .addColumn('first_seen_at', 'datetime', (col) => col.notNull())
        .addColumn('last_seen_at', 'datetime', (col) => col.notNull())
        .execute();

    // Observations are an immutable, dense time series keyed by (station, time). WITHOUT ROWID
    // makes that composite key the clustered index, which both dedupes and serves the
    // "latest at or before T" lookup, at roughly half the storage of a rowid table.
    await sql`
        CREATE TABLE weather_observation (
            wmo integer NOT NULL,
            observed_at integer NOT NULL,
            air_temp real,
            apparent_temp real,
            rel_humidity integer,
            rain_trace real,
            wind_dir text,
            wind_dir_deg integer,
            wind_spd_kmh integer,
            gust_kmh integer,
            PRIMARY KEY (wmo, observed_at)
        ) WITHOUT ROWID
    `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
    await db.schema.dropTable('weather_observation').execute();
    await db.schema.dropTable('weather_station').execute();
}
