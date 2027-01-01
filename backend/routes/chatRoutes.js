import express from 'express';
import {
    getChatStatus,
    createChatToken,
    getMyChatChannels,
    getBookingMessages,
    sendBookingMessage,
    getAdminBookingMessages,
    getBookingChatChannel,
    handleStreamWebhook,
} from '../controllers/chatController.js';
import { protect, admin } from '../middleware/authMiddleware.js';

const router = express.Router();

router.get('/status', getChatStatus);
router.post('/webhooks/stream', handleStreamWebhook);
router.post('/token', protect, createChatToken);
router.get('/channels', protect, getMyChatChannels);
router.get('/admin/bookings/:bookingId/messages', protect, admin, getAdminBookingMessages);
router.get('/bookings/:bookingId/messages', protect, getBookingMessages);
router.post('/bookings/:bookingId/messages', protect, sendBookingMessage);
router.get('/bookings/:bookingId', protect, getBookingChatChannel);

export default router;
