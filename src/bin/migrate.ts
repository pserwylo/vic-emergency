import { db } from '../db';
import logger from '../logger';
import { runMigrations } from '../migrate';

const migrateToLatest = async (): Promise<void> => {
    try {
        await runMigrations();
        logger.info('Migrations are up to date');
    } catch (error) {
        logger.error(`Migration failed: ${error instanceof Error ? error.message : String(error)}`);
        process.exitCode = 1;
    }
    await db.destroy();
};

void migrateToLatest();
