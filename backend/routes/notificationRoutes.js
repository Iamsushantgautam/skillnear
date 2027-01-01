import express from 'express';
import {
    getNotifications,
    getUnreadCount,
    markAsRead,
    deleteNotification,
    clearAllNotifications,
    getVapidPublicKey,
    getPushStatus,
    savePushSubscription,
    deletePushSubscription,
    sendTestPush,
} from '../controllers/notificationController.js';
import { protect } from '../middleware/authMiddleware.js';
import { createRateLimiter } from '../utils/security.js';

const router = express.Router();

const subscriptionLimiter = createRateLimiter({
    windowMs: 10 * 60 * 1000,
    max: 40,
    message: 'Too many subscription requests. Please wait a moment.',
});

const testPushLimiter = createRateLimiter({
    windowMs: 10 * 60 * 1000,
    max: 8,
    message: 'Too many test notifications requested. Please wait before trying again.',
});

router.get('/vapid-public-key', getVapidPublicKey);
router.get('/unread-count', protect, getUnreadCount);
router.get('/push-status', protect, getPushStatus);
router.post('/subscriptions', protect, subscriptionLimiter, savePushSubscription);
router.delete('/subscriptions', protect, subscriptionLimiter, deletePushSubscription);
router.post('/test-push', protect, testPushLimiter, sendTestPush);

router.get('/', protect, getNotifications);
router.put('/mark-read', protect, markAsRead);
router.delete('/clear-all', protect, clearAllNotifications);
router.delete('/:id', protect, deleteNotification);

export default router;
