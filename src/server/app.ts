import path from 'node:path';
import express from 'express';
import logger from '../logger';
import {
    fetchChangedGeoJson,
    fetchGeoJson,
    fetchUniqueTimePoints,
    fetchWeatherSnapshot,
} from '../db';
import { createChangeCollection, createFeatureCollection } from '../create-feature-collection';
import { CronJob } from 'cron';
import { fetchGeojson } from '../fetch-geojson';
import { fetchIncidents } from '../fetch-incidents';
import { fetchWeather } from '../fetch-weather';
import { maybeImportGeoJson } from '../import-geojson';
import { importIncidents } from '../import-incidents';
import { importWeather } from '../import-weather';
import { AxiosError } from 'axios';
import {
    addMembers,
    getFireBySlug,
    getFireEvents,
    getFireGeoJsonRows,
    getFireMembers,
    getFireNames,
    getPressForFire,
    listFires,
    mergeFires,
    removeMembers,
    seedFires,
    setFireStatus,
    setPublicName,
    splitFire,
} from '../fires/store';
import { ingestPress } from '../press/ingest';
import { fetchCfaSignificantFires } from '../press/cfa';
import { HttpError } from '../errors';
import {
    finishJobRun,
    latestJobRun,
    listJobRuns,
    pruneJobRuns,
    runJob,
    startJobRun,
} from '../jobs';

const app = express();
app.use(express.json());

app.use(express.static(path.join(__dirname, '..', '..', 'dist', 'client')));

const port = 3000;

const actorOf = (req: express.Request): string | null => {
    const handle = req.header('x-actor-handle');
    return handle != null && handle.length > 0 ? handle : null;
};

const parseGeometry = (raw: string): unknown => {
    try {
        return JSON.parse(raw);
    } catch {
        return null;
    }
};

app.get('/api/features/dates', async (req, res) => {
    const timePoints = await fetchUniqueTimePoints();
    res.json(timePoints.map((d) => d.toISOString()));
});

app.get('/api/features/:date/geojson', async (req, res) => {
    const date = new Date(req.params.date);
    const geoJson = await fetchGeoJson(date);

    const featureCollection = createFeatureCollection(geoJson);
    res.json(featureCollection);
});

app.get('/api/features/:date/changes', async (req, res) => {
    const date = new Date(req.params.date);
    const changed = await fetchChangedGeoJson(date);

    res.json(createChangeCollection(changed));
});

app.get('/api/weather', async (req, res) => {
    const at = typeof req.query.at === 'string' ? new Date(req.query.at) : new Date();
    const lat = Number(req.query.lat);
    const lng = Number(req.query.lng);
    if (Number.isNaN(at.getTime()) || !Number.isFinite(lat) || !Number.isFinite(lng)) {
        res.status(400).json({ error: 'at, lat and lng are required' });
        return;
    }
    res.json(await fetchWeatherSnapshot(at, lat, lng));
});

app.get('/api/fires', async (req, res) => {
    const fires = await listFires({
        status: typeof req.query.status === 'string' ? req.query.status : undefined,
        significance:
            typeof req.query.significance === 'string' ? req.query.significance : undefined,
        kind: typeof req.query.kind === 'string' ? req.query.kind : undefined,
    });
    res.json(fires);
});

app.get('/api/fires/:slug', async (req, res) => {
    const fire = await getFireBySlug(req.params.slug);
    if (fire == null) {
        res.status(404).json({ error: 'Fire not found' });
        return;
    }
    const [names, events, press] = await Promise.all([
        getFireNames(fire.id),
        getFireEvents(fire.id),
        getPressForFire(fire.id),
    ]);
    res.json({ ...fire, names, events, press });
});

app.get('/api/fires/:slug/members', async (req, res) => {
    const fire = await getFireBySlug(req.params.slug);
    if (fire == null) {
        res.status(404).json({ error: 'Fire not found' });
        return;
    }
    res.json(await getFireMembers(fire.id));
});

app.get('/api/fires/:slug/geojson', async (req, res) => {
    const fire = await getFireBySlug(req.params.slug);
    if (fire == null) {
        res.status(404).json({ error: 'Fire not found' });
        return;
    }
    const rows = await getFireGeoJsonRows(fire.id);
    const features = rows.map((row) => {
        const geometry = parseGeometry(row.geometry);
        return {
            type: 'Feature' as const,
            id: row.featureId,
            properties: {
                featureId: row.featureId,
                location: row.location,
                changedAt: row.authoredAt ?? row.createdAt,
            },
            geometry,
        };
    });
    res.json({ type: 'FeatureCollection', features });
});

app.get('/api/fires/:slug/events', async (req, res) => {
    const fire = await getFireBySlug(req.params.slug);
    if (fire == null) {
        res.status(404).json({ error: 'Fire not found' });
        return;
    }
    res.json(await getFireEvents(fire.id));
});

app.get('/api/fires/:slug/press', async (req, res) => {
    const fire = await getFireBySlug(req.params.slug);
    if (fire == null) {
        res.status(404).json({ error: 'Fire not found' });
        return;
    }
    res.json(await getPressForFire(fire.id));
});

app.post('/api/fires/:slug/name', async (req, res) => {
    const fire = await getFireBySlug(req.params.slug);
    if (fire == null) {
        res.status(404).json({ error: 'Fire not found' });
        return;
    }
    const body = req.body as { name?: unknown; aliases?: unknown };
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const aliases = Array.isArray(body.aliases)
        ? body.aliases.filter((a): a is string => typeof a === 'string')
        : [];
    if (name.length === 0) {
        res.status(400).json({ error: 'name is required' });
        return;
    }
    await setPublicName(fire.id, name, aliases, actorOf(req));
    res.json({ ok: true });
});

app.post('/api/fires/:slug/status', async (req, res) => {
    const fire = await getFireBySlug(req.params.slug);
    if (fire == null) {
        res.status(404).json({ error: 'Fire not found' });
        return;
    }
    const body = req.body as { status?: unknown };
    const allowed = ['suggested', 'confirmed', 'insignificant'];
    if (typeof body.status !== 'string' || !allowed.includes(body.status)) {
        res.status(400).json({ error: `status must be one of ${allowed.join(', ')}` });
        return;
    }
    await setFireStatus(fire.id, body.status, actorOf(req));
    res.json({ ok: true });
});

app.post('/api/fires/:slug/members', async (req, res) => {
    const fire = await getFireBySlug(req.params.slug);
    if (fire == null) {
        res.status(404).json({ error: 'Fire not found' });
        return;
    }
    const body = req.body as { addFeatureIds?: unknown; removeFeatureIds?: unknown };
    const add = Array.isArray(body.addFeatureIds) ? (body.addFeatureIds as string[]) : [];
    const remove = Array.isArray(body.removeFeatureIds) ? (body.removeFeatureIds as string[]) : [];
    await addMembers(fire.id, add, actorOf(req));
    await removeMembers(fire.id, remove, actorOf(req));
    res.json({ ok: true });
});

app.post('/api/fires/:slug/split', async (req, res) => {
    const fire = await getFireBySlug(req.params.slug);
    if (fire == null) {
        res.status(404).json({ error: 'Fire not found' });
        return;
    }
    const body = req.body as { featureIds?: unknown };
    const featureIds = Array.isArray(body.featureIds) ? (body.featureIds as string[]) : [];
    const newId = await splitFire(fire.id, featureIds, actorOf(req));
    res.json({ ok: true, id: newId });
});

app.post('/api/fires/merge', async (req, res) => {
    const body = req.body as { fromIds?: unknown; intoId?: unknown };
    const fromIds = Array.isArray(body.fromIds) ? (body.fromIds as string[]) : [];
    const intoId = typeof body.intoId === 'string' ? body.intoId : null;
    if (intoId == null || fromIds.length === 0) {
        res.status(400).json({ error: 'fromIds and intoId are required' });
        return;
    }
    await mergeFires(fromIds, intoId, actorOf(req));
    res.json({ ok: true });
});

app.get('/api/jobs', async (req, res) => {
    const job = typeof req.query.job === 'string' ? req.query.job : undefined;
    res.json(await listJobRuns(job));
});

app.get('/api/jobs/:job/latest', async (req, res) => {
    const run = await latestJobRun(req.params.job);
    res.json(run ?? null);
});

app.post('/api/jobs/press', async (req, res) => {
    const stored = await ingestPress();
    const official = await fetchCfaSignificantFires();
    res.json({ stored, official });
});

// SPA fallback: every non-API GET serves the client so deep links survive a hard refresh.
app.use((req, res, next) => {
    if (req.method !== 'GET' || req.path.startsWith('/api')) {
        next();
        return;
    }
    if (req.path.startsWith('/editorial')) {
        res.setHeader('X-Robots-Tag', 'noindex');
    }
    res.sendFile(path.join(__dirname, '..', '..', 'dist', 'client', 'index.html'));
});

app.use((err: unknown, req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (res.headersSent) {
        next(err);
        return;
    }
    const status = err instanceof HttpError ? err.status : 500;
    const message = err instanceof Error ? err.message : 'Unknown error';
    if (status >= 500) {
        logger.error(`Request error: ${message}`);
    }
    res.status(status).json({ error: message });
});

const messageOf = (error: unknown): string =>
    error instanceof Error ? error.message : String(error);

const cronMins = 10;
let firstTick = true;
CronJob.from({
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
    start: true,
    runOnInit: true,
    waitForCompletion: true,
    timeZone: 'Australia/Melbourne',
});

app.listen(port, () => {
    logger.info(`Listening on port ${port}`);
});
