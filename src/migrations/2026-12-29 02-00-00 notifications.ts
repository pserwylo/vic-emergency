import { Kysely } from 'kysely';

export async function up(db: Kysely<unknown>): Promise<void> {
    await db.schema
        .createTable('notification')
        .ifNotExists()
        .addColumn('id', 'integer', (col) => col.autoIncrement().primaryKey())
        .addColumn('fire_id', 'text', (col) => col.notNull())
        .addColumn('kind', 'text', (col) => col.notNull())
        .addColumn('detail', 'text')
        .addColumn('created_at', 'datetime', (col) => col.notNull())
        .addForeignKeyConstraint('notification_fire_fk', ['fire_id'], 'fire', ['id'])
        .execute();

    await db.schema
        .createTable('user_notification')
        .ifNotExists()
        .addColumn('user_id', 'text', (col) => col.notNull())
        .addColumn('notification_id', 'integer', (col) => col.notNull())
        .addColumn('read_at', 'datetime')
        .addColumn('dismissed_at', 'datetime')
        .addPrimaryKeyConstraint('user_notification_pk', ['user_id', 'notification_id'])
        .addForeignKeyConstraint('user_notification_user_fk', ['user_id'], 'user', ['id'])
        .addForeignKeyConstraint(
            'user_notification_notification_fk',
            ['notification_id'],
            'notification',
            ['id'],
        )
        .execute();

    await db.schema
        .createIndex('notification_created_at_idx')
        .ifNotExists()
        .on('notification')
        .column('created_at')
        .execute();
    await db.schema
        .createIndex('user_notification_user_id_idx')
        .ifNotExists()
        .on('user_notification')
        .column('user_id')
        .execute();
}

export async function down(db: Kysely<unknown>): Promise<void> {
    await db.schema.dropIndex('user_notification_user_id_idx').execute();
    await db.schema.dropIndex('notification_created_at_idx').execute();
    await db.schema.dropTable('user_notification').execute();
    await db.schema.dropTable('notification').execute();
}
