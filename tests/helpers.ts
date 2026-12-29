import request from 'supertest';
import { db } from '../src/db';
import { runMigrations } from '../src/migrate';
import { createApp } from '../src/server/createApp';

export const testApp = () => createApp();

export const migrate = async () => {
    await runMigrations();
};

export const resetDatabase = async () => {
    await db.deleteFrom('user_notification').execute();
    await db.deleteFrom('notification').execute();
    await db.deleteFrom('session').execute();
    await db.deleteFrom('fire_member_exclusion').execute();
    await db.deleteFrom('fire_member').execute();
    await db.deleteFrom('fire_name').execute();
    await db.deleteFrom('fire_event').execute();
    await db.deleteFrom('fire').execute();
    await db.deleteFrom('user').execute();
    await db.deleteFrom('job_run').execute();
    await db.deleteFrom('geometry').execute();
    await db.deleteFrom('feature').execute();
};

export const loginAgent = async (
    app: ReturnType<typeof testApp>,
    username: string,
    password: string,
) => {
    const agent = request.agent(app);
    await agent.post('/api/auth/login').send({ username, password }).expect(200);
    return agent;
};
