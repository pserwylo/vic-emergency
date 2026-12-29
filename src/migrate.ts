import { Kysely } from 'kysely';
import { Migrator } from 'kysely/migration';
import { db as defaultDb } from './db';
import { DB } from './db.types';
import { migrations } from './migration-manifest';

export const runMigrations = async (database: Kysely<DB> = defaultDb): Promise<void> => {
    const migrator = new Migrator({
        db: database,
        provider: {
            getMigrations: async () => migrations,
        },
    });
    const { error } = await migrator.migrateToLatest();
    if (error != null) {
        throw error instanceof Error ? error : new Error(String(error));
    }
};
