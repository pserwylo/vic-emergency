import { db } from '../db';
import { seedFires } from '../fires/store';
import { runJob } from '../jobs';
import logger from '../logger';

const run = async () => {
    const result = await runJob('fires', async () => {
        const counts = await seedFires();
        return { summary: counts, result: counts };
    });
    logger.info(`Reconciled ${result.created} created, ${result.updated} updated suggestions`);
    await db.destroy();
};

run();
