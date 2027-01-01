import { FIELD_LIMITS } from '../utils/validationRules.js';

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/**
 * Recursively strips MongoDB operator keys ($ne, $gt, etc.), dotted key injection,
 * and prototype-pollution keys from req.body / req.query / req.params.
 */
export const sanitizeNoSqlObject = (value, depth = 0) => {
    if (depth > 8 || value === null || typeof value !== 'object') {
        return value;
    }
    if (Array.isArray(value)) {
        return value.map((item) => sanitizeNoSqlObject(item, depth + 1));
    }
    const clean = {};
    for (const [key, val] of Object.entries(value)) {
        if (FORBIDDEN_KEYS.has(key) || key.startsWith('$') || key.includes('.')) {
            continue;
        }
        clean[key] = sanitizeNoSqlObject(val, depth + 1);
    }
    return clean;
};

/**
 * Returns standardized validation error envelope matching API contract.
 */
export const sendValidationError = (res, errors = {}, message = 'Please correct the highlighted fields.', status = 400) =>
    res.status(status).json({
        success: false,
        code: 'VALIDATION_ERROR',
        message,
        errors,
    });

/**
 * Detects unexpected / mass-assignment keys against an explicit allowlist.
 */
export const findUnexpectedKeys = (obj = {}, allowedKeys = []) => {
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return [];
    const allow = new Set(allowedKeys);
    return Object.keys(obj).filter((k) => !allow.has(k));
};

export const pickAllowedFields = (obj = {}, allowedKeys = []) => {
    const out = {};
    if (!obj || typeof obj !== 'object') return out;
    for (const key of allowedKeys) {
        if (Object.prototype.hasOwnProperty.call(obj, key)) {
            out[key] = obj[key];
        }
    }
    return out;
};

/**
 * Global middleware blocking NoSQL injection operators & prototype pollution keys.
 */
export const preventNoSqlInjection = (req, _res, next) => {
    if (req.body && typeof req.body === 'object') {
        req.body = sanitizeNoSqlObject(req.body);
    }
    if (req.query && typeof req.query === 'object') {
        const sanitized = sanitizeNoSqlObject(req.query);
        // Express 5 req.query is a getter; attach sanitized copy safely when possible
        try {
            Object.defineProperty(req, 'query', { value: sanitized, configurable: true, writable: true });
        } catch {
            /* keep default if immutable */
        }
    }
    if (req.params && typeof req.params === 'object') {
        for (const [k, v] of Object.entries(req.params)) {
            if (typeof v === 'string' && (v.startsWith('$') || v.includes('\0'))) {
                req.params[k] = '';
            }
        }
    }
    return next();
};

/**
 * Express JSON body parse error handler (returns clean 400 JSON without stack leak).
 */
export const handleMalformedJson = (err, _req, res, next) => {
    if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
        return sendValidationError(
            res,
            { body: 'Request body contains malformed JSON.' },
            'Invalid JSON request body.'
        );
    }
    return next(err);
};

/**
 * Clamps pagination query parameters safely to integer [1..50].
 */
export const sanitizePagination = (query = {}, defaultLimit = FIELD_LIMITS.PAGE_LIMIT_DEFAULT) => {
    const rawPage = Number(query.page);
    const rawLimit = Number(query.limit);
    const page = Number.isInteger(rawPage) && rawPage >= 1 ? Math.min(rawPage, 10000) : 1;
    const limit =
        Number.isInteger(rawLimit) && rawLimit >= 1
            ? Math.min(rawLimit, FIELD_LIMITS.PAGE_LIMIT_MAX)
            : Math.min(defaultLimit, FIELD_LIMITS.PAGE_LIMIT_MAX);
    return { page, limit, skip: (page - 1) * limit };
};

/**
 * Truncates search queries and escapes regex metacharacters to prevent ReDoS.
 */
export const sanitizeSearchText = (value = '', maxLen = FIELD_LIMITS.SEARCH_QUERY_MAX) =>
    String(value ?? '').replace(/[\0-\x1f\x7f]/g, '').trim().slice(0, maxLen);

export const escapeRegexSafe = (value = '') =>
    sanitizeSearchText(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
