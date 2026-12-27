import { Kysely } from 'kysely';

export async function up(db: Kysely<unknown>): Promise<void> {
    await db.schema.alterTable('feature').addColumn('authored_at', 'datetime').execute();
}

export async function down(db: Kysely<unknown>): Promise<void> {
    await db.schema.alterTable('feature').dropColumn('authored_at').execute();
}
