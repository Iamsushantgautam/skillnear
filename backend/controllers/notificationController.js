import Notification from '../models/Notification.js';
import PushSubscription from '../models/PushSubscription.js';
import {
    isWebPushConfigured,
    getPublicVapidKey,
    getUnreadCountForApp,
    deliverPushToUserSubscriptions,
    detachUserSubscriptions,
} from '../services/pushNotificationService.js';

const buildAppTypeFilter = (rawAppType) => {
    const upper = String(rawAppType || '').toUpperCase();
    if (upper === 'CUSTOMER') return { appType: { $in: ['CUSTOMER', 'ALL', null] }, clearedForApps: { $ne: 'CUSTOMER' } };
    if (upper === 'PROVIDER') return { appType: { $in: ['PROVIDER', 'ALL'] }, clearedForApps: { $ne: 'PROVIDER' } };
    return {};
};

const isValidPushEndpoint = (url) => {
    try {
        const parsed = new URL(String(url || '').trim());
        return parsed.protocol === 'https:';
    } catch {
        return false;
    }
};

export const getNotifications = async (req, res) => {
    try {
        const appTypeFilter = buildAppTypeFilter(req.query?.appType);
        const query = {
            $or: [{ recipient: req.user._id }, { userId: req.user._id }],
            ...appTypeFilter,
        };
        const notifications = await Notification.find(query)
            .sort({ createdAt: -1 })
            .limit(50)
            .lean();
        const unreadCount = notifications.filter((n) => !n.isRead).length;
        res.set('X-Unread-Count', String(unreadCount));
        return res.json(notifications);
    } catch {
        return res.status(500).json({ message: 'Error fetching notifications' });
    }
};

export const getUnreadCount = async (req, res) => {
    try {
        const appType = String(req.query?.appType || 'CUSTOMER').toUpperCase();
        const unreadCount = await getUnreadCountForApp(req.user._id, appType);
        return res.json({ appType, unreadCount });
    } catch {
        return res.status(500).json({ message: 'Error fetching unread count' });
    }
};

export const markAsRead = async (req, res) => {
    try {
        const rawAppType = String(req.body?.appType || req.query?.appType || '').toUpperCase();
        const notificationId = String(req.body?.notificationId || '').trim();
        const appTypeFilter = buildAppTypeFilter(rawAppType);
        const filter = {
            $or: [{ recipient: req.user._id }, { userId: req.user._id }],
            isRead: false,
            ...appTypeFilter,
        };
        if (notificationId && /^[a-f0-9]{24}$/i.test(notificationId)) {
            filter._id = notificationId;
        }
        await Notification.updateMany(
            filter,
            { $set: { isRead: true, readAt: new Date() } }
        );

        const targetApp = rawAppType === 'PROVIDER' ? 'PROVIDER' : 'CUSTOMER';
        const unreadCount = await getUnreadCountForApp(req.user._id, targetApp);
        if (req.io) {
            req.io.to(String(req.user._id)).emit('notificationBadgeUpdate', {
                appType: targetApp,
                unreadCount,
            });
        }
        return res.json({ message: 'Notifications marked as read', unreadCount, appType: targetApp });
    } catch {
        return res.status(500).json({ message: 'Error updating notifications' });
    }
};

export const clearAllNotifications = async (req, res) => {
    try {
        const appType = String(req.query?.appType || '').toUpperCase();
        if (!['CUSTOMER', 'PROVIDER'].includes(appType)) {
            return res.status(400).json({ message: 'Valid appType required.' });
        }
        const filter = {
            $or: [{ recipient: req.user._id }, { userId: req.user._id }],
            ...buildAppTypeFilter(appType),
        };
        const result = await Notification.updateMany(filter, { $addToSet: { clearedForApps: appType } });
        const unreadCount = await getUnreadCountForApp(req.user._id, appType);
        if (req.io) {
            req.io.to(String(req.user._id)).emit('notificationBadgeUpdate', { appType, unreadCount, listCleared: true });
        }
        return res.json({ message: 'Notifications cleared', clearedCount: result.modifiedCount, unreadCount, appType });
    } catch {
        return res.status(500).json({ message: 'Unable to clear notifications.' });
    }
};

export const deleteNotification = async (req, res) => {
    try {
        await Notification.findOneAndDelete({
            _id: req.params.id,
            $or: [{ recipient: req.user._id }, { userId: req.user._id }],
        });
        return res.json({ message: 'Notification deleted' });
    } catch {
        return res.status(500).json({ message: 'Error deleting notification' });
    }
};

export const getVapidPublicKey = (req, res) => {
    const publicKey = getPublicVapidKey();
    return res.json({
        configured: isWebPushConfigured(),
        publicKey,
    });
};

export const getPushStatus = async (req, res) => {
    try {
        const appType = String(req.query?.appType || 'CUSTOMER').toUpperCase() === 'PROVIDER'
            ? 'PROVIDER'
            : 'CUSTOMER';
        const installationId = String(req.query?.installationId || '').trim();
        const query = { userId: req.user._id, appType, status: 'active' };
        const [totalActive, currentDevice] = await Promise.all([
            PushSubscription.countDocuments(query),
            installationId
                ? PushSubscription.findOne({ ...query, installationId }).select('_id updatedAt lastSuccessAt').lean()
                : Promise.resolve(null),
        ]);
        return res.json({
            configured: isWebPushConfigured(),
            appType,
            subscribed: Boolean(currentDevice),
            activeDeviceCount: totalActive,
        });
    } catch {
        return res.status(500).json({ message: 'Unable to check notification status.' });
    }
};

export const savePushSubscription = async (req, res) => {
    try {
        if (!isWebPushConfigured()) {
            return res.status(503).json({
                code: 'PUSH_NOT_CONFIGURED',
                message: 'Web Push is not configured on the server yet.',
            });
        }

        const appType = String(req.body?.appType || 'CUSTOMER').toUpperCase();
        if (!['CUSTOMER', 'PROVIDER'].includes(appType)) {
            return res.status(400).json({ message: 'appType must be CUSTOMER or PROVIDER.' });
        }

        if (
            appType === 'PROVIDER' &&
            (req.user.role !== 'provider' || !req.user.providerDetails?.isApproved)
        ) {
            return res.status(403).json({
                message: 'Only approved providers can subscribe to provider notifications.',
            });
        }

        const installationId = String(req.body?.installationId || '').trim().slice(0, 128);
        const sub = req.body?.subscription || {};
        const endpoint = String(sub.endpoint || '').trim();
        const p256dh = String(sub.keys?.p256dh || '').trim();
        const auth = String(sub.keys?.auth || '').trim();

        if (!installationId || installationId.length < 8) {
            return res.status(400).json({ message: 'Valid installationId is required.' });
        }
        if (!isValidPushEndpoint(endpoint)) {
            return res.status(400).json({ message: 'Invalid HTTPS push endpoint.' });
        }
        if (!p256dh || !auth || p256dh.length > 300 || auth.length > 150) {
            return res.status(400).json({ message: 'Valid push encryption keys are required.' });
        }

        // Security: reassign ownership atomically if a different user previously subscribed on this exact endpoint
        const sessionId = String(req.body?.sessionId || '').trim().slice(0, 64);
        const saved = await PushSubscription.findOneAndUpdate(
            { endpoint, appType },
            {
                $set: {
                    userId: req.user._id,
                    installationId,
                    appType,
                    sessionId,
                    endpoint,
                    keys: { p256dh, auth },
                    userAgent: String(req.headers['user-agent'] || '').slice(0, 400),
                    status: 'active',
                    lastError: '',
                },
            },
            { upsert: true, new: true }
        );

        return res.status(201).json({
            id: String(saved._id),
            appType: saved.appType,
            status: saved.status,
            subscribed: true,
        });
    } catch (err) {
        console.error('savePushSubscription error:', err.message);
        return res.status(500).json({ message: 'Could not register push subscription.' });
    }
};

export const deletePushSubscription = async (req, res) => {
    try {
        const appType = String(req.body?.appType || req.query?.appType || '').toUpperCase();
        const installationId = String(req.body?.installationId || req.query?.installationId || '').trim();
        const endpoint = String(req.body?.endpoint || req.query?.endpoint || '').trim();

        if (!installationId && !endpoint && !appType) {
            return res.status(400).json({ message: 'Provide installationId, endpoint, or appType.' });
        }

        await detachUserSubscriptions({
            userId: req.user._id,
            installationId,
            appType,
            endpoint,
        });
        return res.json({ message: 'Push subscription removed.', subscribed: false });
    } catch {
        return res.status(500).json({ message: 'Could not remove push subscription.' });
    }
};

export const sendTestPush = async (req, res) => {
    try {
        if (!isWebPushConfigured()) {
            return res.status(503).json({ message: 'Web Push is not configured on the server.' });
        }
        const appType = String(req.body?.appType || 'CUSTOMER').toUpperCase() === 'PROVIDER'
            ? 'PROVIDER'
            : 'CUSTOMER';
        if (
            appType === 'PROVIDER' &&
            (req.user.role !== 'provider' || !req.user.providerDetails?.isApproved)
        ) {
            return res.status(403).json({ message: 'Approved provider account required.' });
        }

        const unreadCount = await getUnreadCountForApp(req.user._id, appType);
        const result = await deliverPushToUserSubscriptions({
            userId: req.user._id,
            appType,
            payload: {
                eventId: `test-${appType}-${Date.now()}`,
                appType,
                type: 'system',
                title: appType === 'PROVIDER' ? 'SkillNear Provider Push Ready' : 'SkillNear Notifications Ready',
                body:
                    appType === 'PROVIDER'
                        ? 'You will receive alerts for nearby requests and active jobs.'
                        : 'You will receive live booking and message updates here.',
                link: appType === 'PROVIDER' ? '/provider-app/' : '/bookings',
                tag: `sn-test-${appType.toLowerCase()}`,
                unreadCount,
                forceSystemBanner: true,
                timestamp: Date.now(),
            },
        });

        if (result.sentCount === 0) {
            return res.status(404).json({
                message: 'No active push subscription found for this device yet. Enable notifications first.',
            });
        }
        return res.json({ message: 'Test notification sent.', sentCount: result.sentCount });
    } catch {
        return res.status(500).json({ message: 'Could not send test notification.' });
    }
};
