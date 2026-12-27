import { promises as fs } from 'node:fs';
import path from 'node:path';
import { FileMigrationProvider, Migrator } from 'kysely/migration';
import { db } from '../db';
import logger from '../logger';

// Runs the same migrations as `npm run db:migrate`, but against compiled
// JavaScript so the production image does not need ts-node or kysely-ctl.
const migrateToLatest = async (): Promise<void> => {
    const migrator = new Migrator({
        db,
        provider: new FileMigrationProvider({
            fs,
            path,
            migrationFolder: path.join(__dirname, '..', 'migrations'),
        }),
    });

    const { error, results } = await migrator.migrateToLatest();

    for (const result of results ?? []) {
        if (result.status === 'Success') {
            logger.info(`Applied migration "${result.migrationName}"`);
        } else if (result.status === 'Error') {
            logger.error(`Failed migration "${result.migrationName}"`);
        }
    }

    if (error) {
        logger.error(`Migration failed: ${error instanceof Error ? error.message : String(error)}`);
        process.exitCode = 1;
    }

    await db.destroy();
};

void migrateToLatest();
