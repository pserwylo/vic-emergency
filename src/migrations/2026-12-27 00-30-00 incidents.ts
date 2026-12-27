import { Kysely } from 'kysely';

export async function up(db: Kysely<unknown>): Promise<void> {
    await db.schema
        .createTable('incident')
        .addColumn('incident_no', 'integer', (col) => col.notNull().primaryKey())
        .addColumn('origin_at', 'datetime', (col) => col.notNull())
        .addColumn('latitude', 'real', (col) => col.notNull())
        .addColumn('longitude', 'real', (col) => col.notNull())
        .addColumn('district', 'text')
        .addColumn('municipality', 'text')
        .addColumn('territory', 'text')
        .addColumn('agency', 'text')
        .addColumn('created_at', 'datetime', (col) => col.notNull())
        .addColumn('updated_at', 'datetime', (col) => col.notNull())
        .addColumn('removed_at', 'datetime')
        .execute();

    await db.schema
        .createTable('incident_version')
        .addColumn('incident_no', 'integer', (col) => col.notNull())
        .addColumn('hash', 'text', (col) => col.notNull())
        .addColumn('name', 'text')
        .addColumn('location', 'text')
        .addColumn('incident_type', 'text')
        .addColumn('category1', 'text')
        .addColumn('category2', 'text')
        .addColumn('status', 'text')
        .addColumn('size', 'text')
        .addColumn('resource_count', 'integer')
        .addColumn('created_at', 'datetime', (col) => col.notNull())
        .addColumn('removed_at', 'datetime')
        .addForeignKeyConstraint('incident_fk', ['incident_no'], 'incident', ['incident_no'])
        .execute();
}

export async function down(db: Kysely<unknown>): Promise<void> {
    await db.schema.dropTable('incident_version').execute();
    await db.schema.dropTable('incident').execute();
}
