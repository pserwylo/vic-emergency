import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createUser, resetLoginThrottle } from '../src/auth';
import { db } from '../src/db';
import { loginAgent, migrate, resetDatabase, testApp } from './helpers';

const app = testApp();

beforeAll(async () => {
    await migrate();
});

beforeEach(async () => {
    resetLoginThrottle();
    await resetDatabase();
    await createUser('root', 'correct horse battery', 'admin');
    await createUser('editor', 'correct horse battery', 'editor');
});

afterEach(() => {
    delete process.env.VIC_COOKIE_SECURE;
});

const insertFire = async (id: string, slug: string, status: string) => {
    const now = new Date().toISOString();
    await db
        .insertInto('fire')
        .values({
            id,
            slug,
            kind: 'fire',
            parent_fire_id: null,
            status,
            significance: 'minor',
            significance_score: 0,
            public_name: null,
            official_name: null,
            peak_area_km2: 1,
            span_days: 1,
            snapshot_count: 1,
            first_seen_at: now,
            last_seen_at: now,
            created_at: now,
            updated_at: now,
            editor_owned: 0,
            retired_at: null,
        })
        .execute();
};

describe('authentication routes', () => {
    it('logs in with a persistent httpOnly cookie and signs out', async () => {
        const agent = request.agent(app);
        const response = await agent
            .post('/api/auth/login')
            .send({ username: 'editor', password: 'correct horse battery' })
            .expect(200);
        expect(response.body.user).toMatchObject({ username: 'editor', role: 'editor' });
        const cookie = response.headers['set-cookie']?.[0] ?? '';
        expect(cookie).toContain('vic_session=');
        expect(cookie).toContain('HttpOnly');
        expect(cookie).toContain('SameSite=Lax');
        expect(cookie).toContain('Max-Age=34560000');
        expect(cookie).not.toContain('Secure');

        const me = await agent.get('/api/auth/me').expect(200);
        expect(me.body.user).toMatchObject({ username: 'editor' });
        await agent.post('/api/auth/logout').expect(200);
        await agent.get('/api/auth/me').expect(200, { user: null });
    });

    it('sets Secure outside test/development when configured', async () => {
        process.env.VIC_COOKIE_SECURE = 'true';
        const response = await request(app)
            .post('/api/auth/login')
            .send({ username: 'editor', password: 'correct horse battery' })
            .expect(200);
        expect(response.headers['set-cookie']?.[0]).toContain('Secure');
    });

    it('rejects bad credentials and throttles repeated failures', async () => {
        for (let i = 0; i < 5; i++) {
            await request(app)
                .post('/api/auth/login')
                .send({ username: 'editor', password: 'wrong password' })
                .expect(401);
        }
        await request(app)
            .post('/api/auth/login')
            .send({ username: 'editor', password: 'correct horse battery' })
            .expect(429);
    });

    it('allows the Vite dev server origin on localhost', async () => {
        await request(app)
            .post('/api/auth/login')
            .set('Origin', 'http://localhost:5173')
            .send({ username: 'editor', password: 'correct horse battery' })
            .expect(200);
    });

    it('rejects cross-origin mutation requests', async () => {
        const agent = await loginAgent(app, 'root', 'correct horse battery');
        await agent
            .post('/api/users')
            .set('Origin', 'https://evil.example')
            .send({ username: 'mallory', password: 'correct horse battery', role: 'editor' })
            .expect(403);
    });
});

describe('role permissions', () => {
    it('requires auth for fire mutations, jobs and user administration', async () => {
        await request(app)
            .post('/api/fires/missing/name')
            .send({ name: 'Test', aliases: [] })
            .expect(401);
        await request(app).get('/api/jobs').expect(401);
        await request(app).get('/api/users').expect(401);
    });

    it('allows editors to edit fires but not administer users or view admin logs', async () => {
        const editor = await loginAgent(app, 'editor', 'correct horse battery');
        await editor
            .post('/api/fires/missing/name')
            .send({ name: 'Test', aliases: [] })
            .expect(404);
        await editor.get('/api/jobs').expect(403);
        await editor.get('/api/users').expect(403);
        await editor
            .post('/api/users')
            .send({ username: 'mallory', password: 'correct horse battery', role: 'admin' })
            .expect(403);
        await editor.get('/api/jobs/fires/latest').expect(200, null);
    });

    it('lets admins manage users and revokes sessions on password reset and disable', async () => {
        const admin = await loginAgent(app, 'root', 'correct horse battery');
        const created = await admin
            .post('/api/users')
            .send({ username: 'neweditor', password: 'correct horse battery', role: 'editor' })
            .expect(201);
        await admin.get('/api/jobs').expect(200);
        await admin.get('/api/users').expect(200);

        const editorAgent = await loginAgent(app, 'neweditor', 'correct horse battery');
        await admin.post(`/api/users/${created.body.id}/password`).send({
            password: 'another horse battery',
        });
        await editorAgent.get('/api/auth/me').expect(200, { user: null });
        await loginAgent(app, 'neweditor', 'another horse battery');

        await admin
            .post(`/api/users/${created.body.id}/disabled`)
            .send({ disabled: true })
            .expect(200);
        await request(app)
            .post('/api/auth/login')
            .send({ username: 'neweditor', password: 'another horse battery' })
            .expect(401);
    });
});

describe('public fire visibility', () => {
    beforeEach(async () => {
        await insertFire('f_confirmed', 'confirmed-fire', 'confirmed');
        await insertFire('f_suggested', 'suggested-fire', 'suggested');
    });

    it('only exposes confirmed fires to anonymous users', async () => {
        const list = await request(app).get('/api/fires').expect(200);
        expect(list.body.map((fire: { slug: string }) => fire.slug)).toEqual(['confirmed-fire']);
        await request(app).get('/api/fires/confirmed-fire').expect(200);
        await request(app).get('/api/fires/suggested-fire').expect(404);
        await request(app).get('/api/fires/suggested-fire/members').expect(404);
    });

    it('lets authenticated editors see suggested fires', async () => {
        const editor = await loginAgent(app, 'editor', 'correct horse battery');
        const list = await editor.get('/api/fires?status=suggested').expect(200);
        expect(list.body.map((fire: { slug: string }) => fire.slug)).toEqual(['suggested-fire']);
        await editor.get('/api/fires/suggested-fire').expect(200);
    });

    it('accepts multiple statuses for authenticated editors only', async () => {
        const editor = await loginAgent(app, 'editor', 'correct horse battery');
        const list = await editor.get('/api/fires?status=suggested,confirmed').expect(200);
        expect(list.body.map((fire: { slug: string }) => fire.slug).sort()).toEqual([
            'confirmed-fire',
            'suggested-fire',
        ]);
        const none = await editor.get('/api/fires?status=').expect(200);
        expect(none.body).toEqual([]);

        const anonymousMixed = await request(app)
            .get('/api/fires?status=confirmed,suggested')
            .expect(200);
        expect(anonymousMixed.body).toEqual([]);
        const anonymousConfirmed = await request(app)
            .get('/api/fires?status=confirmed')
            .expect(200);
        expect(anonymousConfirmed.body.map((fire: { slug: string }) => fire.slug)).toEqual([
            'confirmed-fire',
        ]);
    });
});

describe('notifications', () => {
    beforeEach(async () => {
        await insertFire('f_confirmed', 'confirmed-fire', 'confirmed');
    });

    const addNotification = async (
        fireId: string,
        kind: string,
        createdAt: string,
        featureIds?: string[],
    ) => {
        const row = await db
            .insertInto('notification')
            .values({
                fire_id: fireId,
                kind,
                detail: featureIds == null ? null : JSON.stringify({ featureIds }),
                created_at: createdAt,
            })
            .returning('id')
            .executeTakeFirstOrThrow();
        return row.id;
    };

    it('requires authentication', async () => {
        await request(app).get('/api/notifications').expect(401);
        await request(app).post('/api/notifications/1/read').expect(401);
        await request(app).post('/api/notifications/1/dismiss').expect(401);
    });

    it('tracks unread and recent items per user, with read and dismiss', async () => {
        const newFire = await addNotification(
            'f_confirmed',
            'new-fire',
            '2026-12-29T01:00:00.000Z',
        );
        await db
            .updateTable('fire')
            .set({ status: 'suggested' })
            .where('id', '=', 'f_confirmed')
            .execute();
        const newSnapshot = await addNotification(
            'f_confirmed',
            'new-snapshot',
            '2026-12-29T02:00:00.000Z',
            ['a', 'b'],
        );

        const editor = await loginAgent(app, 'editor', 'correct horse battery');
        const first = await editor.get('/api/notifications').expect(200);
        expect(first.body.unread.map((item: { id: number }) => item.id)).toEqual([
            newSnapshot,
            newFire,
        ]);
        expect(first.body.unread[0]).toMatchObject({
            kind: 'new-snapshot',
            slug: 'confirmed-fire',
            feature_count: 2,
            read_at: null,
        });
        expect(first.body.recent).toEqual([]);

        await editor.post(`/api/notifications/${newFire}/read`).expect(200);
        const afterRead = await editor.get('/api/notifications').expect(200);
        expect(afterRead.body.unread.map((item: { id: number }) => item.id)).toEqual([newSnapshot]);
        expect(afterRead.body.recent.map((item: { id: number }) => item.id)).toEqual([newFire]);
        expect(afterRead.body.recent[0].read_at).toEqual(expect.any(String));

        const admin = await loginAgent(app, 'root', 'correct horse battery');
        const adminList = await admin.get('/api/notifications').expect(200);
        expect(adminList.body.unread).toHaveLength(2);

        await editor.post(`/api/notifications/${newSnapshot}/dismiss`).expect(200);
        const afterDismiss = await editor.get('/api/notifications').expect(200);
        expect(afterDismiss.body.unread).toEqual([]);
        expect(afterDismiss.body.recent.map((item: { id: number }) => item.id)).toEqual([newFire]);

        await editor.post('/api/notifications/9999/read').expect(404);
        await editor.post('/api/notifications/nope/read').expect(400);
    });

    it('hides notifications for retired fires', async () => {
        const id = await addNotification('f_confirmed', 'new-fire', '2026-12-29T01:00:00.000Z');
        const editor = await loginAgent(app, 'editor', 'correct horse battery');
        expect((await editor.get('/api/notifications').expect(200)).body.unread).toHaveLength(1);
        await db
            .updateTable('fire')
            .set({ retired_at: '2026-12-29T03:00:00.000Z' })
            .where('id', '=', 'f_confirmed')
            .execute();
        const list = await editor.get('/api/notifications').expect(200);
        expect(list.body.unread).toEqual([]);
        void id;
    });
});
