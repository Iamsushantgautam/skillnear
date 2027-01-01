import crypto from 'node:crypto';
import * as webpush from 'web-push';
import Notification from '../models/Notification.js';
import PushSubscription from '../models/PushSubscription.js';

let configuredSignature = '';

const ensureVapidConfigured = () => {
    const publicKey = String(process.env.VAPID_PUBLIC_KEY || '').trim();
    const privateKey = String(process.env.VAPID_PRIVATE_KEY || '').trim();
    const subject = String(process.env.VAPID_SUBJECT || 'mailto:support@skillnear.in').trim();
    if (!publicKey || !privateKey) return false;

    const sig = `${publicKey}:${subject}`;
    if (configuredSignature !== sig) {
        try {
            webpush.setVapidDetails(subject, publicKey, privateKey);
            configuredSignature = sig;
        } catch (err) {
            console.error('[WebPush] Invalid VAPID configuration:', err.message);
            return false;
        }
    }
    return true;
};

export const isWebPushConfigured = () => ensureVapidConfigured();

export const getPublicVapidKey = () =>
    ensureVapidConfigured() ? String(process.env.VAPID_PUBLIC_KEY || '').trim() : '';

/**
 * Strips any accidental sensitive values (OTPs, phone numbers, street addresses)
 * before sending a push payload to a device lock screen.
 */
export const sanitizePushText = (text = '', maxLen = 160) => {
    let clean = String(text || '').replace(/\s+/g, ' ').trim();
    // Redact 6-digit OTPs or Indian phone numbers on lock screen
    clean = clean.replace(/(?<!\d)(?:\+91[\s-]?)?[6-9]\d{9}(?!\d)/g, '[contact]');
    clean = clean.replace(/\bOTP(?:\s*(?:is|:))?\s*\d{4,6}\b/gi, 'OTP [protected]');
    return clean.slice(0, maxLen);
};

export const normalizeSafeAppLink = (link, appType = 'CUSTOMER') => {
    const fallback = appType === 'PROVIDER' ? '/provider-app/' : '/';
    if (!link || typeof link !== 'string') return fallback;
    const trimmed = link.trim();
    if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.includes('\\')) {
        return fallback;
    }
    if (appType === 'PROVIDER') {
        return trimmed.startsWith('/provider-app') ? trimmed : '/provider-app/';
    }
    return trimmed.startsWith('/provider-app') ? '/' : trimmed;
};

export const buildSafePushPayload = ({
    notification,
    appType = 'CUSTOMER',
    pushTitle,
    pushBody,
    link,
    tag,
    unreadCount = 0,
    expiresAt = null,
}) => {
    const safeAppType = appType === 'PROVIDER' ? 'PROVIDER' : 'CUSTOMER';
    const expiresMs = expiresAt ? new Date(expiresAt).getTime() : null;
    return {
        eventId: notification?.eventId || String(notification?._id || crypto.randomUUID()),
        notificationId: String(notification?._id || ''),
        appType: safeAppType,
        type: notification?.type || 'system',
        title: sanitizePushText(pushTitle || notification?.title || 'SkillNear', 80),
        body: sanitizePushText(
            pushBody || notification?.message || 'Open SkillNear to view your latest update.',
            180
        ),
        link: normalizeSafeAppLink(link || notification?.link, safeAppType),
        tag: String(tag || notification?.relatedEntityId || notification?.type || `sn-${safeAppType.toLowerCase()}`).slice(0, 64),
        unreadCount: Math.max(0, Number(unreadCount || 0)),
        ...(Number.isFinite(expiresMs) && expiresMs > 0 ? { expiresAt: expiresMs } : {}),
        timestamp: Date.now(),
    };
};

export const getUnreadCountForApp = async (userId, appType = 'CUSTOMER') => {
    if (!userId) return 0;
    const normalized = String(appType || 'CUSTOMER').toUpperCase();
    const filter = {
        $or: [{ recipient: userId }, { userId }],
        isRead: false,
    };
    if (normalized === 'CUSTOMER') {
        filter.appType = { $in: ['CUSTOMER', 'ALL', null] };
        filter.clearedForApps = { $ne: 'CUSTOMER' };
    } else if (normalized === 'PROVIDER') {
        filter.appType = { $in: ['PROVIDER', 'ALL'] };
        filter.clearedForApps = { $ne: 'PROVIDER' };
    }
    return Notification.countDocuments(filter);
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const sendWithBoundedRetry = async (subscriptionDoc, payloadJson, { maxRetries = 2 } = {}) => {
    let attempt = 0;
    let lastErr = null;
    while (attempt <= maxRetries) {
        try {
            await webpush.sendNotification(
                {
                    endpoint: subscriptionDoc.endpoint,
                    keys: {
                        p256dh: subscriptionDoc.keys.p256dh,
                        auth: subscriptionDoc.keys.auth,
                    },
                },
                payloadJson,
                { TTL: 60 * 60 * 6 }
            );
            return { ok: true };
        } catch (err) {
            lastErr = err;
            const code = Number(err?.statusCode || 0);
            // 404 or 410 = permanently expired/revoked endpoint
            if (code === 404 || code === 410) {
                return { ok: false, expired: true, statusCode: code, error: err.message };
            }
            // Retry only on transient rate-limit or 5xx errors
            if ((code === 429 || (code >= 500 && code < 600)) && attempt < maxRetries) {
                await sleep(attempt === 0 ? 400 : 1200);
                attempt += 1;
                continue;
            }
            return { ok: false, expired: false, statusCode: code, error: err.message };
        }
    }
    return { ok: false, expired: false, error: lastErr?.message || 'Push failed' };
};

export const deliverPushToUserSubscriptions = async ({ userId, appType, payload }) => {
    if (!ensureVapidConfigured() || !userId || !['CUSTOMER', 'PROVIDER'].includes(appType)) {
        return { status: 'skipped', sentCount: 0 };
    }
    const subs = await PushSubscription.find({
        userId,
        appType,
        status: 'active',
    }).lean();

    if (subs.length === 0) {
        return { status: 'skipped', sentCount: 0 };
    }

    const serialized = JSON.stringify(payload);
    let sentCount = 0;

    await Promise.all(
        subs.map(async (sub) => {
            const result = await sendWithBoundedRetry(sub, serialized);
            if (result.ok) {
                sentCount += 1;
                await PushSubscription.updateOne(
                    { _id: sub._id },
                    { $set: { lastSuccessAt: new Date(), lastError: '' } }
                ).catch(() => {});
            } else if (result.expired) {
                await PushSubscription.updateOne(
                    { _id: sub._id },
                    {
                        $set: {
                            status: 'expired',
                            lastError: String(result.error || 'Expired').slice(0, 280),
                        },
                    }
                ).catch(() => {});
            } else {
                await PushSubscription.updateOne(
                    { _id: sub._id },
                    { $set: { lastError: String(result.error || 'Send failed').slice(0, 280) } }
                ).catch(() => {});
            }
        })
    );

    return {
        status: sentCount > 0 ? 'sent' : 'failed',
        sentCount,
    };
};

/**
 * Unified, idempotent notification dispatch pipeline:
 * 1. Deduplicate by eventId
 * 2. Persist Notification in SkillNear-DB
 * 3. Emit Socket.IO event scoped by appType + unreadCount
 * 4. Queue Web Push asynchronously (NEVER rolls back calling booking/chat transaction)
 */
export const dispatchNotification = async ({
    io = null,
    recipientId,
    senderId = null,
    appType = 'CUSTOMER',
    type = 'system',
    title,
    message,
    pushTitle,
    pushBody,
    link = '',
    tag = '',
    eventId = '',
    relatedEntityId = '',
    relatedEntityType = '',
    meta = undefined,
}) => {
    if (!recipientId || !title || !message) return null;
    const normalizedApp = ['CUSTOMER', 'PROVIDER', 'ADMIN', 'ALL'].includes(appType)
        ? appType
        : 'CUSTOMER';
    const safeLink =
        normalizedApp === 'CUSTOMER' || normalizedApp === 'PROVIDER'
            ? normalizeSafeAppLink(link, normalizedApp)
            : String(link || '/');

    const cleanEventId = eventId
        ? String(eventId).trim().slice(0, 175)
        : '';

    if (cleanEventId) {
        const existing = await Notification.findOne({ eventId: cleanEventId }).lean();
        if (existing) return existing;
    }

    let notification;
    try {
        notification = await Notification.create({
            recipient: recipientId,
            userId: recipientId,
            ...(senderId ? { sender: senderId } : {}),
            appType: normalizedApp,
            ...(cleanEventId ? { eventId: cleanEventId } : {}),
            type,
            title: String(title).slice(0, 140),
            message: String(message).slice(0, 600),
            relatedEntityId: String(relatedEntityId || ''),
            relatedEntityType: String(relatedEntityType || ''),
            link: safeLink,
            meta,
            pushStatus: normalizedApp === 'CUSTOMER' || normalizedApp === 'PROVIDER' ? 'pending' : 'skipped',
        });
    } catch (err) {
        if (err?.code === 11000 && cleanEventId) {
            return Notification.findOne({ eventId: cleanEventId }).lean();
        }
        console.error('[dispatchNotification] Failed to persist notification:', err.message);
        return null;
    }

    const unreadCount =
        normalizedApp === 'CUSTOMER' || normalizedApp === 'PROVIDER'
            ? await getUnreadCountForApp(recipientId, normalizedApp)
            : 0;

    if (io) {
        const room = String(recipientId);
        const socketPayload = {
            ...notification.toObject(),
            appType: normalizedApp,
            unreadCount,
        };
        io.to(room).emit('newNotification', socketPayload);
        if (normalizedApp === 'CUSTOMER' || normalizedApp === 'PROVIDER') {
            io.to(room).emit('notificationBadgeUpdate', {
                appType: normalizedApp,
                unreadCount,
            });
        }
    }

    if (normalizedApp === 'CUSTOMER' || normalizedApp === 'PROVIDER') {
        const pushPayload = buildSafePushPayload({
            notification,
            appType: normalizedApp,
            pushTitle,
            pushBody,
            link: safeLink,
            tag,
            unreadCount,
            expiresAt: meta?.expiresAt || null,
        });

        // Fire-and-forget so push failure can never roll back a booking or message
        setImmediate(() => {
            deliverPushToUserSubscriptions({
                userId: recipientId,
                appType: normalizedApp,
                payload: pushPayload,
            })
                .then((res) =>
                    Notification.updateOne(
                        { _id: notification._id },
                        { $set: { pushStatus: res.status } }
                    )
                )
                .catch((err) => {
                    console.warn('[WebPush] Async delivery warning:', err.message);
                });
        });
    }

    return notification;
};

/**
 * Detaches push subscriptions on logout, session revocation, or provider suspension
 * so another account or revoked device never receives private notifications.
 */
export const detachUserSubscriptions = async ({
    userId = null,
    installationId = '',
    appType = '',
    sessionId = '',
    endpoint = '',
} = {}) => {
    const filter = {};
    if (userId) filter.userId = userId;
    if (installationId) filter.installationId = String(installationId).trim();
    if (appType && ['CUSTOMER', 'PROVIDER'].includes(appType)) filter.appType = appType;
    if (sessionId) filter.sessionId = String(sessionId).trim();
    if (endpoint) filter.endpoint = String(endpoint).trim();
    if (Object.keys(filter).length === 0) return { deletedCount: 0 };

    return PushSubscription.updateMany(filter, {
        $set: { status: 'revoked', lastError: 'Detached on logout or access change' },
    });
};
