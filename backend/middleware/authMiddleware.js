import User from '../models/User.js';
import {
    verifyAccessToken,
    getRefreshTokenTtlMs,
    isSessionExpiredByInactivity,
} from '../utils/generateToken.js';
import { disconnectSessionSockets } from '../utils/deviceInfo.js';
import { detachUserSubscriptions } from '../services/pushNotificationService.js';

const ACTIVITY_TOUCH_THROTTLE_MS = 60 * 1000; // avoid DB write amplification on burst clicks

/**
 * Returns true for passive background polling / automatic sync traffic so idle tabs
 * NEVER silently extend the 48-hour inactivity session window.
 */
export const isBackgroundActivityRequest = (req) => {
    if (!req) return true;
    const bgHeader = String(req.headers?.['x-skillnear-background'] || '').trim().toLowerCase();
    if (bgHeader === '1' || bgHeader === 'true') return true;

    const method = String(req.method || 'GET').toUpperCase();
    const fullPath = String(req.originalUrl || `${req.baseUrl || ''}${req.path || ''}`)
        .split('?')[0]
        .toLowerCase();

    if (method === 'GET') {
        if (
            fullPath === '/api/auth/profile' ||
            fullPath === '/api/users/sessions' ||
            fullPath === '/api/bookings/active' ||
            fullPath === '/api/provider/professions' ||
            /^\/api\/bookings\/[a-f0-9]{24}\/status$/.test(fullPath) ||
            fullPath.startsWith('/api/notifications')
        ) {
            return true;
        }
    }
    if (fullPath === '/api/provider/location') {
        return true;
    }
    return false;
};

/**
 * Shared server-side access token + revocable session validator.
 * Used identically by HTTP `protect`/`optionalProtect` AND Socket.IO auth.
 */
export const authenticateAccessToken = async (rawToken) => {
    const tokenCheck = verifyAccessToken(rawToken);
    if (!tokenCheck.ok) {
        return {
            ok: false,
            status: 401,
            code: tokenCheck.code,
            message: tokenCheck.message,
        };
    }

    const { decoded } = tokenCheck;
    let user;
    try {
        user = await User.findById(decoded.userId).select(
            '-password -otp -otpExpiry -otpAttempts +loginSessions.refreshTokenHash'
        );
    } catch {
        return {
            ok: false,
            status: 401,
            code: 'AUTH_TOKEN_INVALID',
            message: 'Not authorized, token failed.',
        };
    }

    if (!user) {
        return {
            ok: false,
            status: 401,
            code: 'AUTH_TOKEN_INVALID',
            message: 'Not authorized, user account not found.',
        };
    }

    if (user.isBanned || user.isActive === false) {
        return {
            ok: false,
            status: 403,
            code: 'ACCOUNT_DISABLED',
            message: user.isBanned
                ? 'Your account has been banned by the admin.'
                : 'Your account is currently disabled.',
        };
    }

    if (user.passwordChangedAt && decoded.iat) {
        const changedMs = new Date(user.passwordChangedAt).getTime();
        const issuedMs = Number(decoded.iat) * 1000;
        if (Number.isFinite(changedMs) && issuedMs + 1000 < changedMs) {
            return {
                ok: false,
                status: 401,
                code: 'AUTH_SESSION_REVOKED',
                message: 'Password was changed. Please sign in again.',
            };
        }
    }

    const sessions = Array.isArray(user.loginSessions) ? user.loginSessions : [];
    const matchedSession = sessions.find((s) => s && s.sessionId === decoded.sid);
    if (!matchedSession) {
        return {
            ok: false,
            status: 401,
            code: 'AUTH_SESSION_REVOKED',
            message: 'This session is no longer active. Please sign in again.',
        };
    }
    if (matchedSession.revokedAt) {
        return {
            ok: false,
            status: 401,
            code: 'AUTH_SESSION_REVOKED',
            message: 'This session has been signed out. Please sign in again.',
        };
    }
    const nowMs = Date.now();
    if (isSessionExpiredByInactivity(matchedSession, nowMs)) {
        // Persist revocation immediately so the expired session/refresh token cannot be reused
        const now = new Date(nowMs);
        await User.updateOne(
            { _id: user._id, 'loginSessions.sessionId': decoded.sid },
            {
                $set: {
                    'loginSessions.$.revokedAt': now,
                    'loginSessions.$.revokedReason': 'inactivity_expired',
                    'loginSessions.$.refreshTokenHash': '',
                },
            }
        ).catch(() => {});
        await detachUserSubscriptions({
            userId: user._id,
            sessionId: String(decoded.sid),
        }).catch(() => {});
        return {
            ok: false,
            status: 401,
            code: 'AUTH_SESSION_EXPIRED',
            message: 'Your session expired due to inactivity. Please sign in again.',
        };
    }

    const sessionLastActiveMs = new Date(
        matchedSession.lastActiveAt || matchedSession.loggedInAt || 0
    ).getTime();

    // Never leave refreshTokenHash attached to req.user
    if (typeof user.loginSessions?.forEach === 'function') {
        user.loginSessions = user.loginSessions.map((s) => {
            if (!s) return s;
            const plain = typeof s.toObject === 'function' ? s.toObject() : { ...s };
            delete plain.refreshTokenHash;
            return plain;
        });
    }

    return {
        ok: true,
        user,
        sessionId: String(decoded.sid),
        role: String(user.role || 'customer'),
        sessionLastActiveMs,
    };
};

export const protect = async (req, res, next) => {
    const header = req.headers.authorization;
    if (!header || !header.startsWith('Bearer ')) {
        return res.status(401).json({
            code: 'AUTH_TOKEN_MISSING',
            message: 'Not authorized, no token.',
        });
    }

    const token = header.slice(7).trim();
    const result = await authenticateAccessToken(token);
    if (!result.ok) {
        if (result.code === 'AUTH_SESSION_EXPIRED' && req.io) {
            try {
                const decodedCheck = verifyAccessToken(token);
                if (decodedCheck?.decoded?.sid) {
                    disconnectSessionSockets(req.io, decodedCheck.decoded.sid);
                }
            } catch {
                // ignore
            }
        }
        return res.status(result.status || 401).json({
            code: result.code,
            message: result.message,
        });
    }

    // Slide the 48-hour inactivity window ONLY on genuine authenticated user activity
    if (!isBackgroundActivityRequest(req)) {
        const nowMs = Date.now();
        const prevMs = Number(result.sessionLastActiveMs || 0);
        if (!prevMs || nowMs - prevMs >= ACTIVITY_TOUCH_THROTTLE_MS) {
            const now = new Date(nowMs);
            const nextExpiry = new Date(nowMs + getRefreshTokenTtlMs());
            await User.updateOne(
                {
                    _id: result.user._id,
                    loginSessions: {
                        $elemMatch: {
                            sessionId: result.sessionId,
                            revokedAt: null,
                        },
                    },
                },
                {
                    $set: {
                        'loginSessions.$.lastActiveAt': now,
                        'loginSessions.$.refreshExpiresAt': nextExpiry,
                    },
                }
            ).catch(() => {});
        }
    }

    req.user = result.user;
    req.sessionId = result.sessionId;
    return next();
};

export const optionalProtect = async (req, _res, next) => {
    const header = req.headers.authorization;
    if (!header || !header.startsWith('Bearer ')) {
        req.user = null;
        req.sessionId = null;
        return next();
    }

    const token = header.slice(7).trim();
    const result = await authenticateAccessToken(token);
    if (result.ok) {
        req.user = result.user;
        req.sessionId = result.sessionId;
    } else {
        req.user = null;
        req.sessionId = null;
    }
    return next();
};

export const admin = (req, res, next) => {
    if (req.user && req.user.role === 'admin') {
        return next();
    }
    return res.status(403).json({
        code: 'FORBIDDEN_ROLE',
        message: 'Not authorized as an admin',
    });
};

export const provider = (req, res, next) => {
    if (req.user && req.user.role === 'provider' && req.user.providerDetails?.isApproved) {
        return next();
    }
    return res.status(403).json({
        code: 'FORBIDDEN_ROLE',
        message: 'Not authorized as an approved provider',
    });
};
