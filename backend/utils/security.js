import crypto from 'node:crypto';
import mongoose from 'mongoose';
import RateLimitBucket from '../models/RateLimitBucket.js';

let externalRedisStore = null;

/**
 * Optional hook for multi-instance Redis store adapter:
 *   adapter.increment(key, windowMs) => Promise<{ count: number, resetAt: number }>
 */
export const setRateLimitStoreAdapter = (adapter) => {
    externalRedisStore = adapter && typeof adapter.increment === 'function' ? adapter : null;
};

export const generateSixDigitOtp = () =>
    String(crypto.randomInt(100000, 1000000));

const getOtpHmacSecret = () => {
    const secret = process.env.OTP_SECRET || process.env.JWT_SECRET || '';
    return secret ? `skillnear-otp-hmac:${secret}` : '';
};

export const hashOtp = (otp) =>
    crypto
        .createHash('sha256')
        .update(String(otp || '').trim())
        .digest('hex');

export const verifyOtpHash = (inputOtp, storedHash) => {
    const candidate = hashOtp(inputOtp);
    if (!storedHash || typeof storedHash !== 'string') return false;
    const a = Buffer.from(candidate, 'hex');
    const b = Buffer.from(storedHash, 'hex');
    if (a.length !== b.length || a.length === 0) return false;
    return crypto.timingSafeEqual(a, b);
};

/**
 * Keyed HMAC-SHA256 OTP hash bound to a specific scope (e.g., bookingId:userId or reset:userId).
 * Prevents cross-booking/cross-account replay and offline dictionary guessing.
 */
export const hashBoundOtp = (otp, scope = '') => {
    const secret = getOtpHmacSecret();
    const cleanOtp = String(otp || '').trim();
    const payload = `${String(scope || '').trim()}:${cleanOtp}`;
    if (secret) {
        return crypto.createHmac('sha256', secret).update(payload).digest('hex');
    }
    return crypto.createHash('sha256').update(payload).digest('hex');
};

export const verifyBoundOtpHash = (inputOtp, storedHash, scope = '') => {
    if (!storedHash || typeof storedHash !== 'string' || !/^[a-f0-9]{64}$/i.test(storedHash)) {
        return false;
    }
    const candidate = hashBoundOtp(inputOtp, scope);
    const a = Buffer.from(candidate, 'hex');
    const b = Buffer.from(storedHash, 'hex');
    if (a.length !== b.length || a.length === 0) return false;
    return crypto.timingSafeEqual(a, b);
};

export const toPaise = (inrAmount) => {
    const num = Number(inrAmount || 0);
    if (!Number.isFinite(num) || num < 0) return 0;
    return Math.round((num + Number.EPSILON) * 100);
};

export const fromPaise = (paise) => {
    const num = Number(paise || 0);
    if (!Number.isFinite(num)) return 0;
    return Math.round(num) / 100;
};

/**
 * Safely parses Express `trust proxy` configuration from env.
 * Defaults to `false` so spoofed X-Forwarded-For headers are never trusted unless explicitly configured.
 */
export const resolveTrustProxy = (rawValue) => {
    if (rawValue === undefined || rawValue === null) return false;
    const s = String(rawValue).trim();
    if (!s || s.toLowerCase() === 'false' || s === '0') return false;
    if (s.toLowerCase() === 'true') return 1;
    if (/^\d+$/.test(s)) return Math.max(0, Number(s));
    return s;
};

const getSafeClientIp = (req) => {
    // Rely solely on Express `req.ip` (respects configured `trust proxy`; never raw X-Forwarded-For)
    const ip = String(req?.ip || req?.socket?.remoteAddress || 'unknown').trim();
    return ip.slice(0, 80);
};

const hashRateLimitKey = (rawKey) =>
    crypto.createHash('sha256').update(String(rawKey)).digest('hex');

/**
 * Durable multi-instance sliding/fixed-window rate limiter.
 * Priority:
 *   1. Custom `store` option or globally configured Redis adapter (`setRateLimitStoreAdapter`)
 *   2. Shared MongoDB TTL `RateLimitBucket` collection (atomic across instances) when connected
 *   3. Bounded in-memory Map fallback (evicts expired + oldest keys past `maxEntries`) for disconnected tests
 */
export const createRateLimiter = ({
    windowMs = 15 * 60 * 1000,
    max = 20,
    message = 'Too many requests. Please wait a moment and try again.',
    prefix = 'rl',
    maxEntries = 10000,
    store = null,
    keyGenerator = null,
    useDurableStore = true,
} = {}) => {
    const hits = new Map();

    const timer = setInterval(() => {
        const now = Date.now();
        for (const [key, entry] of hits.entries()) {
            if (entry.resetAt <= now) hits.delete(key);
        }
    }, Math.min(windowMs, 5 * 60 * 1000));
    timer.unref?.();

    const incrementMemory = (bucketKey, now) => {
        let entry = hits.get(bucketKey);
        if (!entry || entry.resetAt <= now) {
            if (hits.size >= maxEntries) {
                for (const [k, v] of hits.entries()) {
                    if (v.resetAt <= now) hits.delete(k);
                }
                if (hits.size >= maxEntries) {
                    const oldestKey = hits.keys().next().value;
                    if (oldestKey !== undefined) hits.delete(oldestKey);
                }
            }
            entry = { count: 0, resetAt: now + windowMs };
            hits.set(bucketKey, entry);
        }
        entry.count += 1;
        return { count: entry.count, resetAt: entry.resetAt };
    };

    const incrementMongo = async (bucketKey, now) => {
        const nextReset = new Date(now + windowMs);
        const nowDate = new Date(now);
        const doc = await RateLimitBucket.findOneAndUpdate(
            { key: bucketKey },
            [
                {
                    $set: {
                        key: bucketKey,
                        resetAt: {
                            $cond: [
                                { $or: [{ $eq: ['$resetAt', null] }, { $lte: ['$resetAt', nowDate] }] },
                                nextReset,
                                '$resetAt',
                            ],
                        },
                        count: {
                            $cond: [
                                { $or: [{ $eq: ['$resetAt', null] }, { $lte: ['$resetAt', nowDate] }] },
                                1,
                                { $add: [{ $ifNull: ['$count', 0] }, 1] },
                            ],
                        },
                    },
                },
            ],
            { upsert: true, new: true }
        ).lean();
        return {
            count: Number(doc?.count || 1),
            resetAt: doc?.resetAt ? new Date(doc.resetAt).getTime() : now + windowMs,
        };
    };

    return async (req, res, next) => {
        try {
            const rawSubject =
                typeof keyGenerator === 'function'
                    ? String(keyGenerator(req) || getSafeClientIp(req))
                    : `${getSafeClientIp(req)}:${req.baseUrl || ''}${req.path || ''}`;
            const bucketKey = `${prefix}:${hashRateLimitKey(rawSubject)}`;
            const now = Date.now();

            let result = null;
            const activeAdapter = store || externalRedisStore;
            if (activeAdapter) {
                result = await activeAdapter.increment(bucketKey, windowMs);
            } else if (useDurableStore && mongoose.connection?.readyState === 1) {
                try {
                    result = await incrementMongo(bucketKey, now);
                } catch {
                    // Graceful fallback to bounded local bucket if transient DB error occurs
                    result = incrementMemory(bucketKey, now);
                }
            } else {
                result = incrementMemory(bucketKey, now);
            }

            const count = Number(result?.count || 1);
            const resetAt = Number(result?.resetAt || now + windowMs);
            const remaining = Math.max(0, max - count);

            res.set('X-RateLimit-Limit', String(max));
            res.set('X-RateLimit-Remaining', String(remaining));

            if (count > max) {
                const retryAfterSec = Math.max(1, Math.ceil((resetAt - now) / 1000));
                res.set('Retry-After', String(retryAfterSec));
                return res.status(429).json({ code: 'RATE_LIMITED', message });
            }
            return next();
        } catch {
            return next();
        }
    };
};

export const isValidObjectId = (value) => /^[a-f0-9]{24}$/i.test(String(value || '').trim());

const getOtpCipherKey = () => {
    const secret = process.env.OTP_SECRET || process.env.JWT_SECRET || '';
    if (!secret) return null;
    return crypto.createHash('sha256').update(`skillnear-otp:${secret}`).digest();
};

export const encryptOtp = (otp) => {
    const key = getOtpCipherKey();
    if (!key || !otp) return '';
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const encrypted = Buffer.concat([cipher.update(String(otp).trim(), 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
};

export const decryptOtp = (payload) => {
    try {
        const key = getOtpCipherKey();
        if (!key || !payload || typeof payload !== 'string') return null;
        const parts = payload.split(':');
        if (parts.length !== 3) return null;
        const [ivHex, tagHex, dataHex] = parts;
        const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'));
        decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
        const decrypted = Buffer.concat([decipher.update(Buffer.from(dataHex, 'hex')), decipher.final()]);
        return decrypted.toString('utf8');
    } catch {
        return null;
    }
};
