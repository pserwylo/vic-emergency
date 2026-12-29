import { Kysely } from 'kysely';

export async function up(db: Kysely<unknown>): Promise<void> {
    // SQLite migrations are not transactional here, so recover safely if a prior run was interrupted.
    const tables = await db.introspection.getTables();
    const fireColumns = new Set(
        (tables.find((table) => table.name === 'fire')?.columns ?? []).map((col) => col.name),
    );
    if (!fireColumns.has('editor_owned')) {
        await db.schema
            .alterTable('fire')
            .addColumn('editor_owned', 'integer', (col) => col.notNull().defaultTo(0))
            .execute();
    }
    if (!fireColumns.has('retired_at')) {
        await db.schema.alterTable('fire').addColumn('retired_at', 'datetime').execute();
    }

    await db.schema
        .createTable('fire_member_exclusion')
        .ifNotExists()
        .addColumn('fire_id', 'text', (col) => col.notNull())
        .addColumn('feature_id', 'text', (col) => col.notNull())
        .addColumn('actor_id', 'text')
        .addColumn('created_at', 'datetime', (col) => col.notNull())
        .addForeignKeyConstraint('fire_member_exclusion_fire_fk', ['fire_id'], 'fire', ['id'])
        .addForeignKeyConstraint('fire_member_exclusion_feature_fk', ['feature_id'], 'feature', [
            'id',
        ])
        .addUniqueConstraint('fire_member_exclusion_unique', ['fire_id', 'feature_id'])
        .execute();

    await db.schema
        .createTable('job_run')
        .ifNotExists()
        .addColumn('id', 'integer', (col) => col.autoIncrement().primaryKey())
        .addColumn('job', 'text', (col) => col.notNull())
        .addColumn('status', 'text', (col) => col.notNull())
        .addColumn('started_at', 'datetime', (col) => col.notNull())
        .addColumn('finished_at', 'datetime')
        .addColumn('summary', 'text')
        .addColumn('error', 'text')
        .execute();

    await db.schema
        .createIndex('job_run_job_started_at_idx')
        .ifNotExists()
        .on('job_run')
        .columns(['job', 'started_at'])
        .execute();

    const fireTable = db as unknown as Kysely<{
        fire: { editor_owned: number; status: string };
    }>;
    await fireTable
        .updateTable('fire')
        .set({ editor_owned: 1 })
        .where('status', '!=', 'suggested')
        .execute();
}

export async function down(db: Kysely<unknown>): Promise<void> {
    await db.schema.dropIndex('job_run_job_started_at_idx').execute();
    await db.schema.dropTable('job_run').execute();
    await db.schema.dropTable('fire_member_exclusion').execute();
    await db.schema.alterTable('fire').dropColumn('retired_at').execute();
    await db.schema.alterTable('fire').dropColumn('editor_owned').execute();
}
