import { Kysely } from 'kysely';

export async function up(db: Kysely<unknown>): Promise<void> {
    await db.schema
        .createTable('user')
        .ifNotExists()
        .addColumn('id', 'text', (col) => col.notNull().primaryKey())
        .addColumn('username', 'text', (col) => col.notNull().unique())
        .addColumn('password_hash', 'text', (col) => col.notNull())
        .addColumn('role', 'text', (col) => col.notNull())
        .addColumn('disabled_at', 'datetime')
        .addColumn('created_at', 'datetime', (col) => col.notNull())
        .addColumn('updated_at', 'datetime', (col) => col.notNull())
        .execute();

    await db.schema
        .createTable('session')
        .ifNotExists()
        .addColumn('token_hash', 'text', (col) => col.notNull().primaryKey())
        .addColumn('user_id', 'text', (col) => col.notNull())
        .addColumn('created_at', 'datetime', (col) => col.notNull())
        .addColumn('last_seen_at', 'datetime', (col) => col.notNull())
        .addForeignKeyConstraint('session_user_fk', ['user_id'], 'user', ['id'])
        .execute();

    await db.schema
        .createIndex('session_user_id_idx')
        .ifNotExists()
        .on('session')
        .column('user_id')
        .execute();
}

export async function down(db: Kysely<unknown>): Promise<void> {
    await db.schema.dropIndex('session_user_id_idx').execute();
    await db.schema.dropTable('session').execute();
    await db.schema.dropTable('user').execute();
}
