import { db } from '../db';
import { seedFires } from '../fires/store';
import logger from '../logger';

const run = async () => {
    const result = await seedFires();
    logger.info(`Seeded ${result.fires} suggested fires`);
    await db.destroy();
};

run();
