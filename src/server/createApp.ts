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
    setFireStatus,
    setPublicName,
    splitFire,
} from '../fires/store';
import { ingestPress } from '../press/ingest';
import { fetchCfaSignificantFires } from '../press/cfa';
import { getActivitySeries } from '../activity';
import { HttpError } from '../errors';
import { latestJobRun, listJobRuns } from '../jobs';
import { dismissNotification, listNotifications, markNotificationRead } from '../notifications';
import {
    authenticateUser,
    changeOwnPassword,
    checkLoginThrottle,
    clearLoginFailures,
    createSession,
    createUser,
    listUsers,
    PublicUser,
    recordLoginFailure,
    setUserDisabled,
    setUserPassword,
    setUserRole,
} from '../auth';
import {
    actorOf,
    attachAuth,
    csrfProtection,
    currentUser,
    logoutCurrentSession,
    requireAdmin,
    requireAuth,
    setSessionCookie,
} from '../auth-middleware';

const parseGeometry = (raw: string): unknown => {
    try {
        return JSON.parse(raw);
    } catch {
        return null;
    }
};

export const createApp = (): express.Express => {
    const app = express();
    app.use(express.json());
    app.use(csrfProtection);
    app.use(attachAuth);
    app.use(express.static(path.join(__dirname, '..', '..', 'dist', 'client')));

    app.post('/api/auth/login', async (req, res) => {
        const body = req.body as { username?: unknown; password?: unknown };
        const username = typeof body.username === 'string' ? body.username : '';
        const password = typeof body.password === 'string' ? body.password : '';
        if (username.trim() === '' || password === '') {
            res.status(400).json({ error: 'username and password are required' });
            return;
        }
        const throttleKey = `${req.ip}:${username.trim().toLowerCase()}`;
        checkLoginThrottle(throttleKey);
        const user = await authenticateUser(username, password);
        if (user == null) {
            recordLoginFailure(throttleKey);
            res.status(401).json({ error: 'Invalid username or password' });
            return;
        }
        clearLoginFailures(throttleKey);
        const { token } = await createSession(user.id);
        setSessionCookie(res, token);
        res.json({ user });
    });

    app.post('/api/auth/logout', async (req, res) => {
        await logoutCurrentSession(req, res);
        res.json({ ok: true });
    });

    app.get('/api/auth/me', (req, res) => {
        res.json({ user: currentUser(req) });
    });

    app.post('/api/auth/password', requireAuth, async (req, res) => {
        const user = currentUser(req) as PublicUser;
        const body = req.body as { currentPassword?: unknown; newPassword?: unknown };
        const currentPassword =
            typeof body.currentPassword === 'string' ? body.currentPassword : '';
        const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';
        await changeOwnPassword(user.id, currentPassword, newPassword);
        const { token } = await createSession(user.id);
        setSessionCookie(res, token);
        res.json({ ok: true });
    });

    app.get('/api/users', requireAdmin, async (_req, res) => {
        res.json(await listUsers());
    });

    app.post('/api/users', requireAdmin, async (req, res) => {
        const body = req.body as { username?: unknown; password?: unknown; role?: unknown };
        const username = typeof body.username === 'string' ? body.username : '';
        const password = typeof body.password === 'string' ? body.password : '';
        const role = typeof body.role === 'string' ? body.role : '';
        res.status(201).json(await createUser(username, password, role));
    });

    app.post('/api/users/:id/password', requireAdmin, async (req, res) => {
        const body = req.body as { password?: unknown };
        if (typeof body.password !== 'string') {
            res.status(400).json({ error: 'password is required' });
            return;
        }
        await setUserPassword(String(req.params.id), body.password);
        res.json({ ok: true });
    });

    app.post('/api/users/:id/role', requireAdmin, async (req, res) => {
        const body = req.body as { role?: unknown };
        if (typeof body.role !== 'string') {
            res.status(400).json({ error: 'role is required' });
            return;
        }
        res.json(await setUserRole(String(req.params.id), body.role));
    });

    app.post('/api/users/:id/disabled', requireAdmin, async (req, res) => {
        const body = req.body as { disabled?: unknown };
        if (typeof body.disabled !== 'boolean') {
            res.status(400).json({ error: 'disabled must be a boolean' });
            return;
        }
        res.json(await setUserDisabled(String(req.params.id), body.disabled));
    });

    app.get('/api/features/dates', async (req, res) => {
        const timePoints = await fetchUniqueTimePoints();
        res.json(timePoints.map((d) => d.toISOString()));
    });

    app.get('/api/features/activity', async (_req, res) => {
        res.json(await getActivitySeries());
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

    const parseStatusFilter = (raw: unknown): string[] | undefined => {
        if (typeof raw === 'string') {
            return raw
                .split(',')
                .map((value) => value.trim())
                .filter((value) => value !== '');
        }
        if (Array.isArray(raw)) {
            return raw.flatMap((value) => parseStatusFilter(value) ?? []);
        }
        return undefined;
    };

    app.get('/api/fires', async (req, res) => {
        const requestedStatus = parseStatusFilter(req.query.status);
        if (
            currentUser(req) == null &&
            requestedStatus != null &&
            requestedStatus.some((status) => status !== 'confirmed')
        ) {
            res.json([]);
            return;
        }
        const fires = await listFires({
            status: currentUser(req) == null ? 'confirmed' : requestedStatus,
            significance:
                typeof req.query.significance === 'string' ? req.query.significance : undefined,
            kind: typeof req.query.kind === 'string' ? req.query.kind : undefined,
        });
        res.json(fires);
    });

    const notVisible = (req: express.Request, status: string): boolean =>
        currentUser(req) == null && status !== 'confirmed';

    app.get('/api/fires/:slug', async (req, res) => {
        const fire = await getFireBySlug(String(req.params.slug));
        if (fire == null || notVisible(req, fire.status)) {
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

    const findVisibleFire = async (req: express.Request, slug: string) => {
        const fire = await getFireBySlug(slug);
        return fire == null || notVisible(req, fire.status) ? null : fire;
    };

    app.get('/api/fires/:slug/members', async (req, res) => {
        const fire = await findVisibleFire(req, String(req.params.slug));
        if (fire == null) {
            res.status(404).json({ error: 'Fire not found' });
            return;
        }
        res.json(await getFireMembers(fire.id));
    });

    app.get('/api/fires/:slug/geojson', async (req, res) => {
        const fire = await findVisibleFire(req, String(req.params.slug));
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
                    areaKm2: row.areaKm2,
                },
                geometry,
            };
        });
        res.json({ type: 'FeatureCollection', features });
    });

    app.get('/api/fires/:slug/events', async (req, res) => {
        const fire = await findVisibleFire(req, String(req.params.slug));
        if (fire == null) {
            res.status(404).json({ error: 'Fire not found' });
            return;
        }
        res.json(await getFireEvents(fire.id));
    });

    app.get('/api/fires/:slug/press', async (req, res) => {
        const fire = await findVisibleFire(req, String(req.params.slug));
        if (fire == null) {
            res.status(404).json({ error: 'Fire not found' });
            return;
        }
        res.json(await getPressForFire(fire.id));
    });

    app.post('/api/fires/:slug/name', requireAuth, async (req, res) => {
        const fire = await getFireBySlug(String(req.params.slug));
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

    app.post('/api/fires/:slug/status', requireAuth, async (req, res) => {
        const fire = await getFireBySlug(String(req.params.slug));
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

    app.post('/api/fires/:slug/members', requireAuth, async (req, res) => {
        const fire = await getFireBySlug(String(req.params.slug));
        if (fire == null) {
            res.status(404).json({ error: 'Fire not found' });
            return;
        }
        const body = req.body as { addFeatureIds?: unknown; removeFeatureIds?: unknown };
        const add = Array.isArray(body.addFeatureIds) ? (body.addFeatureIds as string[]) : [];
        const remove = Array.isArray(body.removeFeatureIds)
            ? (body.removeFeatureIds as string[])
            : [];
        await addMembers(fire.id, add, actorOf(req));
        await removeMembers(fire.id, remove, actorOf(req));
        res.json({ ok: true });
    });

    app.post('/api/fires/:slug/split', requireAuth, async (req, res) => {
        const fire = await getFireBySlug(String(req.params.slug));
        if (fire == null) {
            res.status(404).json({ error: 'Fire not found' });
            return;
        }
        const body = req.body as { featureIds?: unknown };
        const featureIds = Array.isArray(body.featureIds) ? (body.featureIds as string[]) : [];
        const newId = await splitFire(fire.id, featureIds, actorOf(req));
        res.json({ ok: true, id: newId });
    });

    app.post('/api/fires/merge', requireAuth, async (req, res) => {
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

    app.get('/api/notifications', requireAuth, async (req, res) => {
        const user = currentUser(req) as PublicUser;
        res.json(await listNotifications(user.id));
    });

    app.post('/api/notifications/:id/read', requireAuth, async (req, res) => {
        const user = currentUser(req) as PublicUser;
        const id = Number(req.params.id);
        if (!Number.isInteger(id)) {
            res.status(400).json({ error: 'Invalid notification id' });
            return;
        }
        if (!(await markNotificationRead(user.id, id))) {
            res.status(404).json({ error: 'Notification not found' });
            return;
        }
        res.json({ ok: true });
    });

    app.post('/api/notifications/:id/dismiss', requireAuth, async (req, res) => {
        const user = currentUser(req) as PublicUser;
        const id = Number(req.params.id);
        if (!Number.isInteger(id)) {
            res.status(400).json({ error: 'Invalid notification id' });
            return;
        }
        if (!(await dismissNotification(user.id, id))) {
            res.status(404).json({ error: 'Notification not found' });
            return;
        }
        res.json({ ok: true });
    });

    app.get('/api/jobs', requireAdmin, async (req, res) => {
        const job = typeof req.query.job === 'string' ? req.query.job : undefined;
        res.json(await listJobRuns(job));
    });

    app.get('/api/jobs/:job/latest', requireAuth, async (req, res) => {
        const run = await latestJobRun(String(req.params.job));
        res.json(run ?? null);
    });

    app.post('/api/jobs/press', requireAuth, async (req, res) => {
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
        if (req.path.startsWith('/manage')) {
            res.setHeader('X-Robots-Tag', 'noindex');
        }
        res.sendFile(path.join(__dirname, '..', '..', 'dist', 'client', 'index.html'));
    });

    app.use(
        (err: unknown, req: express.Request, res: express.Response, next: express.NextFunction) => {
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
        },
    );

    return app;
};
