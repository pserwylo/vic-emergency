import { Kysely } from 'kysely';

export async function up(db: Kysely<unknown>): Promise<void> {
    await db.schema
        .createTable('fire')
        .addColumn('id', 'text', (col) => col.notNull().primaryKey())
        .addColumn('slug', 'text', (col) => col.notNull().unique())
        .addColumn('kind', 'text', (col) => col.notNull())
        .addColumn('parent_fire_id', 'text')
        .addColumn('status', 'text', (col) => col.notNull())
        .addColumn('significance', 'text', (col) => col.notNull())
        .addColumn('significance_score', 'real', (col) => col.notNull())
        .addColumn('public_name', 'text')
        .addColumn('official_name', 'text')
        .addColumn('peak_area_km2', 'real', (col) => col.notNull())
        .addColumn('span_days', 'real', (col) => col.notNull())
        .addColumn('snapshot_count', 'integer', (col) => col.notNull())
        .addColumn('first_seen_at', 'datetime', (col) => col.notNull())
        .addColumn('last_seen_at', 'datetime', (col) => col.notNull())
        .addColumn('created_at', 'datetime', (col) => col.notNull())
        .addColumn('updated_at', 'datetime', (col) => col.notNull())
        .execute();

    await db.schema
        .createTable('fire_name')
        .addColumn('fire_id', 'text', (col) => col.notNull())
        .addColumn('text', 'text', (col) => col.notNull())
        .addColumn('source', 'text', (col) => col.notNull())
        .addColumn('created_at', 'datetime', (col) => col.notNull())
        .addForeignKeyConstraint('fire_fk', ['fire_id'], 'fire', ['id'])
        .execute();

    await db.schema
        .createTable('fire_member')
        .addColumn('fire_id', 'text', (col) => col.notNull())
        .addColumn('feature_id', 'text', (col) => col.notNull())
        .addColumn('method', 'text', (col) => col.notNull())
        .addColumn('confidence', 'real')
        .addColumn('created_at', 'datetime', (col) => col.notNull())
        .addForeignKeyConstraint('fire_member_fire_fk', ['fire_id'], 'fire', ['id'])
        .addForeignKeyConstraint('fire_member_feature_fk', ['feature_id'], 'feature', ['id'])
        .execute();

    await db.schema
        .createTable('fire_event')
        .addColumn('id', 'integer', (col) => col.autoIncrement().primaryKey())
        .addColumn('fire_id', 'text', (col) => col.notNull())
        .addColumn('kind', 'text', (col) => col.notNull())
        .addColumn('detail', 'text')
        .addColumn('actor_id', 'text')
        .addColumn('at', 'datetime', (col) => col.notNull())
        .addForeignKeyConstraint('fire_event_fire_fk', ['fire_id'], 'fire', ['id'])
        .execute();

    await db.schema
        .createTable('press_reference')
        .addColumn('id', 'integer', (col) => col.autoIncrement().primaryKey())
        .addColumn('fire_id', 'text')
        .addColumn('url', 'text', (col) => col.notNull().unique())
        .addColumn('title', 'text', (col) => col.notNull())
        .addColumn('publisher', 'text')
        .addColumn('published_at', 'datetime')
        .addColumn('matched_term', 'text')
        .addColumn('relevance', 'real')
        .addColumn('created_at', 'datetime', (col) => col.notNull())
        .addForeignKeyConstraint('press_reference_fire_fk', ['fire_id'], 'fire', ['id'])
        .execute();
}

export async function down(db: Kysely<unknown>): Promise<void> {
    await db.schema.dropTable('press_reference').execute();
    await db.schema.dropTable('fire_event').execute();
    await db.schema.dropTable('fire_member').execute();
    await db.schema.dropTable('fire_name').execute();
    await db.schema.dropTable('fire').execute();
}
