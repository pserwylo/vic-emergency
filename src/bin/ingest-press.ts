import { db } from '../db';
import { ingestPress } from '../press/ingest';
import logger from '../logger';

const run = async () => {
    const stored = await ingestPress();
    logger.info(`Stored ${stored} press references`);
    await db.destroy();
};

run();
