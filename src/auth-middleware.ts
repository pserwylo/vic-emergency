import type { NextFunction, Request, Response } from 'express';
import { deleteSession, getSessionUser, PublicUser, touchSession } from './auth';
import { HttpError } from './errors';

export const SESSION_COOKIE = 'vic_session';
export const SESSION_MAX_AGE_SECONDS = 400 * 24 * 60 * 60;

type AuthContext = { user: PublicUser; token: string; tokenHash: string; lastSeenAt: string };
type AuthRequest = Request & { auth?: AuthContext };

const cookieSecure = (): boolean => {
    const configured = process.env.VIC_COOKIE_SECURE;
    if (configured != null) {
        return configured === 'true' || configured === '1';
    }
    return process.env.NODE_ENV === 'production';
};

const cookieHeader = (value: string, maxAge: number): string => {
    const parts = [
        `${SESSION_COOKIE}=${value}`,
        'Path=/',
        'HttpOnly',
        'SameSite=Lax',
        `Max-Age=${maxAge}`,
    ];
    if (cookieSecure()) {
        parts.push('Secure');
    }
    return parts.join('; ');
};

const parseCookies = (header: string | undefined): Record<string, string> => {
    const result: Record<string, string> = {};
    if (header == null) {
        return result;
    }
    for (const pair of header.split(';')) {
        const index = pair.indexOf('=');
        if (index <= 0) {
            continue;
        }
        const key = pair.slice(0, index).trim();
        const value = pair.slice(index + 1).trim();
        try {
            result[key] = decodeURIComponent(value);
        } catch {
            result[key] = value;
        }
    }
    return result;
};

export const getSessionToken = (req: Request): string | null => {
    const cookies = parseCookies(req.headers.cookie);
    return cookies[SESSION_COOKIE] ?? null;
};

export const setSessionCookie = (res: Response, token: string): void => {
    res.setHeader('Set-Cookie', cookieHeader(token, SESSION_MAX_AGE_SECONDS));
};

export const clearSessionCookie = (res: Response): void => {
    res.setHeader('Set-Cookie', cookieHeader('', 0));
};

export const currentUser = (req: Request): PublicUser | null => {
    return (req as AuthRequest).auth?.user ?? null;
};

export const actorOf = (req: Request): string | null => currentUser(req)?.username ?? null;

export const attachAuth = async (
    req: Request,
    _res: Response,
    next: NextFunction,
): Promise<void> => {
    const token = getSessionToken(req);
    if (token == null) {
        next();
        return;
    }
    try {
        const session = await getSessionUser(token);
        if (session == null) {
            next();
            return;
        }
        (req as AuthRequest).auth = { ...session, token };
        const lastSeen = Date.parse(session.lastSeenAt);
        if (Number.isNaN(lastSeen) || Date.now() - lastSeen > 24 * 60 * 60 * 1000) {
            await touchSession(session.tokenHash);
            setSessionCookie(_res, token);
        }
        next();
    } catch (error) {
        next(error);
    }
};

export const requireAuth = (req: Request, _res: Response, next: NextFunction): void => {
    if (currentUser(req) == null) {
        next(new HttpError(401, 'Authentication required'));
        return;
    }
    next();
};

export const requireAdmin = (req: Request, _res: Response, next: NextFunction): void => {
    const user = currentUser(req);
    if (user == null) {
        next(new HttpError(401, 'Authentication required'));
        return;
    }
    if (user.role !== 'admin') {
        next(new HttpError(403, 'Admin access required'));
        return;
    }
    next();
};

const isLocalDevOrigin = (origin: URL, req: Request): boolean => {
    if (process.env.NODE_ENV === 'production') {
        return false;
    }
    const localHosts = new Set(['localhost', '127.0.0.1', '[::1]']);
    const hostHeader = req.headers.host;
    if (typeof hostHeader !== 'string') {
        return false;
    }
    let requestHostname: string;
    try {
        requestHostname = new URL(`http://${hostHeader}`).hostname;
    } catch {
        return false;
    }
    return localHosts.has(origin.hostname) && localHosts.has(requestHostname);
};

export const csrfProtection = (req: Request, _res: Response, next: NextFunction): void => {
    if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
        next();
        return;
    }
    const origin = req.headers.origin;
    if (typeof origin === 'string') {
        try {
            const originUrl = new URL(origin);
            if (originUrl.host !== req.headers.host && !isLocalDevOrigin(originUrl, req)) {
                next(new HttpError(403, 'Cross-origin request rejected'));
                return;
            }
        } catch {
            next(new HttpError(403, 'Invalid origin'));
            return;
        }
    }
    const fetchSite = req.headers['sec-fetch-site'];
    if (typeof fetchSite === 'string' && !['same-origin', 'none'].includes(fetchSite)) {
        next(new HttpError(403, 'Cross-site request rejected'));
        return;
    }
    next();
};

export const logoutCurrentSession = async (req: Request, res: Response): Promise<void> => {
    const token = getSessionToken(req);
    if (token != null) {
        await deleteSession(token);
    }
    clearSessionCookie(res);
};
