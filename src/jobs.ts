import { db } from './db';
import logger from './logger';

export type JobStatus = 'running' | 'ok' | 'skipped' | 'error';

export const startJobRun = async (job: string, at: Date = new Date()): Promise<number> => {
    const result = await db
        .insertInto('job_run')
        .values({
            job,
            status: 'running',
            started_at: at.toISOString(),
            finished_at: null,
            summary: null,
            error: null,
        })
        .returning('id')
        .executeTakeFirstOrThrow();
    return result.id;
};

const truncate = (value: string, max = 1000): string =>
    value.length > max ? `${value.slice(0, max)}…` : value;

export const finishJobRun = async (
    id: number,
    status: Exclude<JobStatus, 'running'>,
    summary?: unknown,
    error?: unknown,
    at: Date = new Date(),
): Promise<void> => {
    const message = error instanceof Error ? error.message : error == null ? null : String(error);
    await db
        .updateTable('job_run')
        .set({
            status,
            finished_at: at.toISOString(),
            summary: summary == null ? null : truncate(JSON.stringify(summary), 2000),
            error: message == null ? null : truncate(message),
        })
        .where('id', '=', id)
        .execute();
};

/** Keep the log bounded; the server is small and this runs every ten minutes. */
const MAX_JOB_RUNS = 1000;

export const pruneJobRuns = async (max = MAX_JOB_RUNS): Promise<void> => {
    const overflow = await db
        .selectFrom('job_run')
        .select('id')
        .orderBy('id', 'desc')
        .offset(max)
        .limit(1)
        .executeTakeFirst();
    if (overflow == null) {
        return;
    }
    const cutoff = await db
        .selectFrom('job_run')
        .select('id')
        .orderBy('id', 'desc')
        .offset(max - 1)
        .limit(1)
        .executeTakeFirstOrThrow();
    await db.deleteFrom('job_run').where('id', '<', cutoff.id).execute();
};

export const listJobRuns = async (job?: string, limit = 100) => {
    let query = db
        .selectFrom('job_run')
        .selectAll()
        .orderBy('started_at', 'desc')
        .orderBy('id', 'desc')
        .limit(limit);
    if (job != null) {
        query = query.where('job', '=', job);
    }
    return await query.execute();
};

export const latestJobRun = async (job: string) => {
    return await db
        .selectFrom('job_run')
        .selectAll()
        .where('job', '=', job)
        .where('status', '=', 'ok')
        .orderBy('started_at', 'desc')
        .orderBy('id', 'desc')
        .executeTakeFirst();
};

export const runJob = async <T>(
    job: string,
    fn: () => Promise<{ status?: Exclude<JobStatus, 'running'>; summary?: unknown; result: T }>,
): Promise<T> => {
    const id = await startJobRun(job);
    try {
        const { status = 'ok', summary, result } = await fn();
        await finishJobRun(id, status, summary);
        return result;
    } catch (error) {
        await finishJobRun(id, 'error', undefined, error);
        logger.error(
            `Job ${job} failed: ${error instanceof Error ? error.message : String(error)}`,
        );
        throw error;
    } finally {
        await pruneJobRuns().catch((error: unknown) => {
            logger.warn(
                `Could not prune job runs: ${error instanceof Error ? error.message : String(error)}`,
            );
        });
    }
};
