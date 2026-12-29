import { CronJob } from 'cron';
import { AxiosError } from 'axios';
import logger from '../logger';
import { createApp } from './createApp';
import { fetchGeojson } from '../fetch-geojson';
import { fetchIncidents } from '../fetch-incidents';
import { fetchWeather } from '../fetch-weather';
import { maybeImportGeoJson } from '../import-geojson';
import { importIncidents } from '../import-incidents';
import { importWeather } from '../import-weather';
import { seedFires } from '../fires/store';
import { finishJobRun, pruneJobRuns, runJob, startJobRun } from '../jobs';
import { bootstrapAdminFromEnv, hasAnyUser } from '../auth';

const port = 3000;
const messageOf = (error: unknown): string =>
    error instanceof Error ? error.message : String(error);

const cronMins = 10;
let firstTick = true;
const cron = CronJob.from({
    cronTime: `*/${cronMins} * * * *`,
    onTick: async function () {
        const startupPass = firstTick;
        firstTick = false;
        const runId = await startJobRun('cron');
        const summary: Record<string, unknown> = {};
        const errors: string[] = [];
        let geometryChanged = false;

        try {
            const geojson = await fetchGeojson();
            const result = await maybeImportGeoJson(geojson);
            summary.geojson = result;
            geometryChanged = result.changed;
        } catch (e) {
            const message =
                e instanceof AxiosError
                    ? `Error fetching geojson: ${e.message}`
                    : 'Error fetching geojson';
            logger.error(message);
            errors.push(message);
        }

        try {
            const incidents = await fetchIncidents();
            summary.incidents = await importIncidents(incidents);
        } catch (e) {
            const message =
                e instanceof AxiosError
                    ? `Error fetching incidents: ${e.message}`
                    : 'Error fetching incidents';
            logger.error(message);
            errors.push(message);
        }

        try {
            const weather = await fetchWeather();
            summary.weather = await importWeather(weather);
        } catch (e) {
            const message =
                e instanceof AxiosError
                    ? `Error fetching weather: ${e.message}`
                    : 'Error fetching weather';
            logger.error(message);
            errors.push(message);
        }

        if (geometryChanged || startupPass) {
            try {
                const fires = await runJob('fires', async () => {
                    const result = await seedFires();
                    return { summary: result, result };
                });
                summary.fires = fires;
            } catch (e) {
                const message = messageOf(e);
                summary.fires = { error: message };
                errors.push(`Error reconciling fires: ${message}`);
            }
        } else {
            summary.fires = { skipped: 'no geometry changes' };
        }

        await finishJobRun(
            runId,
            errors.length > 0 ? 'error' : 'ok',
            summary,
            errors.join('; ') || undefined,
        );
        await pruneJobRuns().catch((e: unknown) =>
            logger.warn(`Could not prune job runs: ${messageOf(e)}`),
        );
        logger.info(`Will check again in ${cronMins} minutes.`);
    },
    start: false,
    runOnInit: true,
    waitForCompletion: true,
    timeZone: 'Australia/Melbourne',
});

const start = async () => {
    try {
        await bootstrapAdminFromEnv();
    } catch (error) {
        logger.error(`Could not bootstrap admin user: ${messageOf(error)}`);
    }
    if (!(await hasAnyUser())) {
        logger.warn(
            'No users exist. Set VIC_BOOTSTRAP_ADMIN_USERNAME and VIC_BOOTSTRAP_ADMIN_PASSWORD or use the users CLI to create an editor.',
        );
    }

    const app = createApp();
    app.listen(port, () => {
        logger.info(`Listening on port ${port}`);
    });
    cron.start();
};

void start();
