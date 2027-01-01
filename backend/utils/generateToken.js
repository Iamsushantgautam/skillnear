import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';

export const DEFAULT_REFRESH_TOKEN_TTL_DAYS = 2; // 48-hour inactivity limit
export const ACCESS_TOKEN_EXPIRES_IN = process.env.JWT_ACCESS_EXPIRES_IN || '15m';

export const getRefreshTokenTtlMs = () => {
    const parsedDays = Number(process.env.REFRESH_TOKEN_TTL_DAYS ?? DEFAULT_REFRESH_TOKEN_TTL_DAYS);
    const safeDays = Number.isFinite(parsedDays) && parsedDays > 0
        ? parsedDays
        : DEFAULT_REFRESH_TOKEN_TTL_DAYS;
    return Math.max(60 * 60 * 1000, Math.round(safeDays * 24 * 60 * 60 * 1000));
};

export const REFRESH_TOKEN_TTL_MS = getRefreshTokenTtlMs();

/**
 * Returns the strict effective expiry timestamp (ms) for a session, taking the
 * earlier of its stored `refreshExpiresAt` and `lastActiveAt + inactivity TTL`.
 * Ensures previously issued 30-day sessions cannot bypass the 48-hour inactivity limit.
 */
export const getSessionEffectiveExpiryMs = (session, ttlMs = getRefreshTokenTtlMs()) => {
    if (!session) return 0;
    const storedExpiryMs = session.refreshExpiresAt
        ? new Date(session.refreshExpiresAt).getTime()
        : 0;
    const lastActiveMs = new Date(session.lastActiveAt || session.loggedInAt || 0).getTime();
    const inactivityExpiryMs =
        Number.isFinite(lastActiveMs) && lastActiveMs > 0 ? lastActiveMs + ttlMs : 0;

    if (storedExpiryMs > 0 && inactivityExpiryMs > 0) {
        return Math.min(storedExpiryMs, inactivityExpiryMs);
    }
    return inactivityExpiryMs || storedExpiryMs || 0;
};

export const isSessionExpiredByInactivity = (session, nowMs = Date.now(), ttlMs = getRefreshTokenTtlMs()) => {
    const effectiveMs = getSessionEffectiveExpiryMs(session, ttlMs);
    return effectiveMs > 0 && effectiveMs <= nowMs;
};

export const generateSessionId = () => crypto.randomBytes(18).toString('base64url');

export const generateRefreshToken = () => crypto.randomBytes(48).toString('base64url');

export const hashRefreshToken = (rawToken) =>
    crypto.createHash('sha256').update(String(rawToken || '')).digest('hex');

export const safeCompareTokenHash = (a, b) => {
    const sa = String(a || '');
    const sb = String(b || '');
    if (!sa || !sb || sa.length !== sb.length) return false;
    try {
        return crypto.timingSafeEqual(Buffer.from(sa, 'utf8'), Buffer.from(sb, 'utf8'));
    } catch {
        return false;
    }
};

export const generateAccessToken = (userId, sessionId) => {
    if (!userId || !sessionId) {
        throw new Error('userId and sessionId are required to mint an access token.');
    }
    return jwt.sign(
        {
            userId: String(userId),
            sid: String(sessionId),
            jti: crypto.randomUUID(),
            typ: 'access',
        },
        process.env.JWT_SECRET,
        { expiresIn: ACCESS_TOKEN_EXPIRES_IN }
    );
};

export const createSessionTokens = (userId, sessionId) => {
    const token = generateAccessToken(userId, sessionId);
    const refreshToken = generateRefreshToken();
    const refreshTokenHash = hashRefreshToken(refreshToken);
    const refreshExpiresAt = new Date(Date.now() + getRefreshTokenTtlMs());
    return { token, refreshToken, refreshTokenHash, refreshExpiresAt };
};

/**
 * Verifies an access token strictly requiring a revocable session ID (`sid`)
 * and `typ === 'access'`. Legacy stateless JWTs without `sid` are explicitly
 * rejected with code `AUTH_SESSION_REQUIRED` so users re-authenticate cleanly.
 */
export const verifyAccessToken = (rawToken) => {
    const clean = String(rawToken || '').replace(/^Bearer\s+/i, '').trim();
    if (!clean) {
        return { ok: false, code: 'AUTH_TOKEN_MISSING', message: 'Not authorized, no token.' };
    }
    try {
        const decoded = jwt.verify(clean, process.env.JWT_SECRET);
        if (!decoded?.userId) {
            return { ok: false, code: 'AUTH_TOKEN_INVALID', message: 'Not authorized, invalid token.' };
        }
        if (decoded.typ !== 'access' || !decoded.sid || typeof decoded.sid !== 'string') {
            return {
                ok: false,
                code: 'AUTH_SESSION_REQUIRED',
                message: 'Your session format has expired. Please sign in again.',
            };
        }
        return { ok: true, decoded };
    } catch (err) {
        if (err?.name === 'TokenExpiredError') {
            return {
                ok: false,
                code: 'AUTH_TOKEN_EXPIRED',
                message: 'Access token expired. Please refresh your session.',
            };
        }
        return { ok: false, code: 'AUTH_TOKEN_INVALID', message: 'Not authorized, token failed.' };
    }
};

export const setRefreshCookie = (res, refreshToken, expiresAt) => {
    if (!res?.cookie || !refreshToken) return;
    res.cookie('sn_refresh', refreshToken, {
        httpOnly: true,
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production',
        path: '/api/auth',
        expires: expiresAt || new Date(Date.now() + getRefreshTokenTtlMs()),
    });
};

export const clearRefreshCookie = (res) => {
    if (!res?.clearCookie) return;
    res.clearCookie('sn_refresh', {
        httpOnly: true,
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production',
        path: '/api/auth',
    });
};

export const readRefreshCookie = (req) => {
    const header = String(req?.headers?.cookie || '');
    if (!header) return '';
    for (const part of header.split(';')) {
        const idx = part.indexOf('=');
        if (idx === -1) continue;
        const name = part.slice(0, idx).trim();
        if (name === 'sn_refresh') {
            return decodeURIComponent(part.slice(idx + 1).trim());
        }
    }
    return '';
};

const generateToken = (res, userId, sessionId) => {
    if (!sessionId) {
        throw new Error('sessionId is required; legacy stateless tokens are disabled.');
    }
    return generateAccessToken(userId, sessionId);
};

export default generateToken;
