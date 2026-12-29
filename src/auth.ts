import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { db } from './db';
import { HttpError } from './errors';
import { User } from './db.types';

export const ROLES = ['editor', 'admin'] as const;
export type Role = (typeof ROLES)[number];

export type PublicUser = {
    id: string;
    username: string;
    role: Role;
    disabled_at: string | null;
    created_at: string;
    updated_at: string;
};

const scryptAsync = promisify(scrypt) as (
    password: string,
    salt: Buffer,
    keylen: number,
    options: { N: number; r: number; p: number; maxmem: number },
) => Promise<Buffer>;

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const KEY_LEN = 64;

export const normalizeUsername = (username: string): string => username.trim().toLowerCase();

export const validateUsername = (username: string): string => {
    const normalized = normalizeUsername(username);
    if (!/^[a-z0-9._-]{2,64}$/.test(normalized)) {
        throw new HttpError(
            400,
            'Username must be 2–64 characters using letters, numbers, dots, underscores or hyphens',
        );
    }
    return normalized;
};

export const validatePassword = (password: string): void => {
    if (password.length < 12) {
        throw new HttpError(400, 'Password must be at least 12 characters');
    }
    if (password.length > 512) {
        throw new HttpError(400, 'Password is too long');
    }
};

export const validateRole = (role: string): Role => {
    if (!ROLES.includes(role as Role)) {
        throw new HttpError(400, 'Role must be editor or admin');
    }
    return role as Role;
};

export const hashPassword = async (password: string): Promise<string> => {
    const salt = randomBytes(16);
    const hash = await scryptAsync(password, salt, KEY_LEN, {
        N: SCRYPT_N,
        r: SCRYPT_R,
        p: SCRYPT_P,
        maxmem: 64 * 1024 * 1024,
    });
    return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt.toString('base64')}$${hash.toString('base64')}`;
};

export const verifyPassword = async (password: string, encoded: string): Promise<boolean> => {
    const parts = encoded.split('$');
    if (parts.length !== 6 || parts[0] !== 'scrypt') {
        return false;
    }
    const N = Number(parts[1]);
    const r = Number(parts[2]);
    const p = Number(parts[3]);
    if (!Number.isInteger(N) || !Number.isInteger(r) || !Number.isInteger(p)) {
        return false;
    }
    try {
        const expected = Buffer.from(parts[5], 'base64');
        const actual = await scryptAsync(
            password,
            Buffer.from(parts[4], 'base64'),
            expected.length,
            {
                N,
                r,
                p,
                maxmem: 64 * 1024 * 1024,
            },
        );
        return actual.length === expected.length && timingSafeEqual(actual, expected);
    } catch {
        return false;
    }
};

export const toPublicUser = (user: User): PublicUser => ({
    id: user.id,
    username: user.username,
    role: user.role as Role,
    disabled_at: user.disabled_at,
    created_at: user.created_at,
    updated_at: user.updated_at,
});

const getUserById = async (id: string): Promise<User | undefined> =>
    await db.selectFrom('user').selectAll().where('id', '=', id).executeTakeFirst();

export const getUserByIdPublic = async (id: string): Promise<PublicUser | undefined> => {
    const user = await getUserById(id);
    return user == null ? undefined : toPublicUser(user);
};

export const createUser = async (
    usernameInput: string,
    password: string,
    roleInput: string,
): Promise<PublicUser> => {
    const username = validateUsername(usernameInput);
    validatePassword(password);
    const role = validateRole(roleInput);
    const existing = await db
        .selectFrom('user')
        .select('id')
        .where('username', '=', username)
        .executeTakeFirst();
    if (existing != null) {
        throw new HttpError(409, 'Username already exists');
    }
    const now = new Date().toISOString();
    const user: User = {
        id: `u_${randomUUID().replace(/-/g, '').slice(0, 16)}`,
        username,
        password_hash: await hashPassword(password),
        role,
        disabled_at: null,
        created_at: now,
        updated_at: now,
    };
    await db.insertInto('user').values(user).execute();
    return toPublicUser(user);
};

export const listUsers = async (): Promise<PublicUser[]> => {
    const users = await db.selectFrom('user').selectAll().orderBy('username', 'asc').execute();
    return users.map(toPublicUser);
};

export const authenticateUser = async (
    usernameInput: string,
    password: string,
): Promise<PublicUser | null> => {
    const username = normalizeUsername(usernameInput);
    const user = await db
        .selectFrom('user')
        .selectAll()
        .where('username', '=', username)
        .executeTakeFirst();
    if (user == null || user.disabled_at != null) {
        return null;
    }
    if (!(await verifyPassword(password, user.password_hash))) {
        return null;
    }
    return toPublicUser(user);
};

export const setUserPassword = async (userId: string, password: string): Promise<void> => {
    validatePassword(password);
    const user = await getUserById(userId);
    if (user == null) {
        throw new HttpError(404, 'User not found');
    }
    await db
        .updateTable('user')
        .set({
            password_hash: await hashPassword(password),
            updated_at: new Date().toISOString(),
        })
        .where('id', '=', userId)
        .execute();
    await deleteUserSessions(userId);
};

export const changeOwnPassword = async (
    userId: string,
    currentPassword: string,
    newPassword: string,
): Promise<void> => {
    validatePassword(newPassword);
    const user = await getUserById(userId);
    if (user == null) {
        throw new HttpError(401, 'Not signed in');
    }
    if (!(await verifyPassword(currentPassword, user.password_hash))) {
        throw new HttpError(400, 'Current password is incorrect');
    }
    await db
        .updateTable('user')
        .set({
            password_hash: await hashPassword(newPassword),
            updated_at: new Date().toISOString(),
        })
        .where('id', '=', userId)
        .execute();
    await deleteUserSessions(userId);
};

const activeAdminCount = async (): Promise<number> => {
    const result = await db
        .selectFrom('user')
        .select('id')
        .where('role', '=', 'admin')
        .where('disabled_at', 'is', null)
        .execute();
    return result.length;
};

export const setUserRole = async (userId: string, roleInput: string): Promise<PublicUser> => {
    const role = validateRole(roleInput);
    const user = await getUserById(userId);
    if (user == null) {
        throw new HttpError(404, 'User not found');
    }
    if (user.role === 'admin' && role !== 'admin' && user.disabled_at == null) {
        if ((await activeAdminCount()) <= 1) {
            throw new HttpError(400, 'Cannot remove the last active admin');
        }
    }
    await db
        .updateTable('user')
        .set({ role, updated_at: new Date().toISOString() })
        .where('id', '=', userId)
        .execute();
    return (await getUserByIdPublic(userId)) as PublicUser;
};

export const setUserDisabled = async (userId: string, disabled: boolean): Promise<PublicUser> => {
    const user = await getUserById(userId);
    if (user == null) {
        throw new HttpError(404, 'User not found');
    }
    if (disabled && user.role === 'admin' && user.disabled_at == null) {
        if ((await activeAdminCount()) <= 1) {
            throw new HttpError(400, 'Cannot disable the last active admin');
        }
    }
    await db
        .updateTable('user')
        .set({
            disabled_at: disabled ? new Date().toISOString() : null,
            updated_at: new Date().toISOString(),
        })
        .where('id', '=', userId)
        .execute();
    if (disabled) {
        await deleteUserSessions(userId);
    }
    return (await getUserByIdPublic(userId)) as PublicUser;
};

export const createSession = async (
    userId: string,
): Promise<{ token: string; tokenHash: string }> => {
    const token = randomBytes(32).toString('base64url');
    const tokenHash = hashSessionToken(token);
    const now = new Date().toISOString();
    await db
        .insertInto('session')
        .values({
            token_hash: tokenHash,
            user_id: userId,
            created_at: now,
            last_seen_at: now,
        })
        .execute();
    return { token, tokenHash };
};

export const hashSessionToken = (token: string): string =>
    createHash('sha256').update(token).digest('hex');

export const getSessionUser = async (
    token: string,
): Promise<{ user: PublicUser; tokenHash: string; lastSeenAt: string } | null> => {
    const tokenHash = hashSessionToken(token);
    const row = await db
        .selectFrom('session')
        .innerJoin('user', 'user.id', 'session.user_id')
        .select([
            'session.token_hash',
            'session.last_seen_at',
            'user.id',
            'user.username',
            'user.role',
            'user.disabled_at',
            'user.created_at',
            'user.updated_at',
        ])
        .where('session.token_hash', '=', tokenHash)
        .executeTakeFirst();
    if (row == null || row.disabled_at != null) {
        return null;
    }
    return {
        tokenHash,
        lastSeenAt: row.last_seen_at,
        user: {
            id: row.id,
            username: row.username,
            role: row.role as Role,
            disabled_at: row.disabled_at,
            created_at: row.created_at,
            updated_at: row.updated_at,
        },
    };
};

export const touchSession = async (tokenHash: string, at: Date = new Date()): Promise<void> => {
    await db
        .updateTable('session')
        .set({ last_seen_at: at.toISOString() })
        .where('token_hash', '=', tokenHash)
        .execute();
};

export const deleteSession = async (token: string): Promise<void> => {
    await db.deleteFrom('session').where('token_hash', '=', hashSessionToken(token)).execute();
};

export const deleteUserSessions = async (userId: string): Promise<void> => {
    await db.deleteFrom('session').where('user_id', '=', userId).execute();
};

export const deleteAllSessions = async (): Promise<void> => {
    await db.deleteFrom('session').execute();
};

const loginFailures = new Map<string, { count: number; firstAt: number }>();
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const MAX_LOGIN_FAILURES = 5;

export const checkLoginThrottle = (key: string, now = Date.now()): void => {
    const entry = loginFailures.get(key);
    if (entry == null) {
        return;
    }
    if (now - entry.firstAt > LOGIN_WINDOW_MS) {
        loginFailures.delete(key);
        return;
    }
    if (entry.count >= MAX_LOGIN_FAILURES) {
        throw new HttpError(429, 'Too many login attempts. Try again later.');
    }
};

export const recordLoginFailure = (key: string, now = Date.now()): void => {
    const entry = loginFailures.get(key);
    if (entry == null || now - entry.firstAt > LOGIN_WINDOW_MS) {
        loginFailures.set(key, { count: 1, firstAt: now });
    } else {
        entry.count++;
    }
};

export const clearLoginFailures = (key: string): void => {
    loginFailures.delete(key);
};

export const resetLoginThrottle = (): void => {
    loginFailures.clear();
};

export const bootstrapAdminFromEnv = async (): Promise<void> => {
    const existing = await db.selectFrom('user').select('id').limit(1).executeTakeFirst();
    if (existing != null) {
        return;
    }
    const username = process.env.VIC_BOOTSTRAP_ADMIN_USERNAME;
    const password = process.env.VIC_BOOTSTRAP_ADMIN_PASSWORD;
    if (username == null || username === '' || password == null || password === '') {
        return;
    }
    await createUser(username, password, 'admin');
};

export const hasAnyUser = async (): Promise<boolean> =>
    (await db.selectFrom('user').select('id').limit(1).executeTakeFirst()) != null;
