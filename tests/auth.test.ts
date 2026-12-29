import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
    authenticateUser,
    bootstrapAdminFromEnv,
    createSession,
    createUser,
    deleteSession,
    getSessionUser,
    hashPassword,
    listUsers,
    setUserDisabled,
    setUserRole,
    verifyPassword,
} from '../src/auth';
import { migrate, resetDatabase } from './helpers';

beforeAll(async () => {
    await migrate();
});

beforeEach(async () => {
    await resetDatabase();
});

afterEach(() => {
    delete process.env.VIC_BOOTSTRAP_ADMIN_USERNAME;
    delete process.env.VIC_BOOTSTRAP_ADMIN_PASSWORD;
});

describe('password hashing', () => {
    it('verifies the right password and rejects the wrong one', async () => {
        const encoded = await hashPassword('correct horse battery');
        expect(await verifyPassword('correct horse battery', encoded)).toBe(true);
        expect(await verifyPassword('wrong password', encoded)).toBe(false);
    });

    it('uses a different salt for the same password', async () => {
        const first = await hashPassword('correct horse battery');
        const second = await hashPassword('correct horse battery');
        expect(first).not.toBe(second);
        expect(await verifyPassword('correct horse battery', first)).toBe(true);
        expect(await verifyPassword('correct horse battery', second)).toBe(true);
    });
});

describe('users and sessions', () => {
    it('creates users, rejects duplicates, and authenticates them', async () => {
        const user = await createUser('Alice', 'correct horse battery', 'editor');
        expect(user.username).toBe('alice');
        expect(user.role).toBe('editor');
        await expect(createUser('alice', 'another long password', 'editor')).rejects.toThrow(
            'Username already exists',
        );
        expect(await authenticateUser('ALICE', 'correct horse battery')).toMatchObject({
            username: 'alice',
            role: 'editor',
        });
        expect(await authenticateUser('alice', 'wrong password')).toBeNull();
    });

    it('creates, resolves, revokes and disables sessions', async () => {
        const user = await createUser('alice', 'correct horse battery', 'editor');
        const { token } = await createSession(user.id);
        expect((await getSessionUser(token))?.user.username).toBe('alice');
        await deleteSession(token);
        expect(await getSessionUser(token)).toBeNull();

        const second = await createSession(user.id);
        await setUserDisabled(user.id, true);
        expect(await getSessionUser(second.token)).toBeNull();
    });

    it('protects the last active admin', async () => {
        const admin = await createUser('root', 'correct horse battery', 'admin');
        await expect(setUserRole(admin.id, 'editor')).rejects.toThrow('last active admin');
        await expect(setUserDisabled(admin.id, true)).rejects.toThrow('last active admin');
        const second = await createUser('other', 'correct horse battery', 'admin');
        await expect(setUserDisabled(admin.id, true)).resolves.toMatchObject({
            disabled_at: expect.any(String),
        });
        await expect(setUserRole(second.id, 'editor')).rejects.toThrow('last active admin');
        await createUser('third', 'correct horse battery', 'admin');
        await expect(setUserRole(second.id, 'editor')).resolves.toMatchObject({ role: 'editor' });
    });

    it('bootstraps only when empty and never overwrites an existing user', async () => {
        process.env.VIC_BOOTSTRAP_ADMIN_USERNAME = 'root';
        process.env.VIC_BOOTSTRAP_ADMIN_PASSWORD = 'correct horse battery';
        await bootstrapAdminFromEnv();
        expect(await listUsers()).toHaveLength(1);
        expect((await listUsers())[0]).toMatchObject({ username: 'root', role: 'admin' });

        process.env.VIC_BOOTSTRAP_ADMIN_USERNAME = 'replacement';
        process.env.VIC_BOOTSTRAP_ADMIN_PASSWORD = 'another horse battery';
        await bootstrapAdminFromEnv();
        expect(await listUsers()).toHaveLength(1);
        expect((await listUsers())[0].username).toBe('root');
    });
});
