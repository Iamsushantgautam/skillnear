import express from 'express';
import {
    getMySupportThreads,
    createSupportTicket,
    getCustomerSupportThreadById,
    sendCustomerSupportThreadMessage,
    getCustomerBookingSupport,
    sendCustomerSupportMessage,
} from '../controllers/supportController.js';
import { protect } from '../middleware/authMiddleware.js';

const router = express.Router();

router.get('/my-threads', protect, getMySupportThreads);
router.post('/tickets', protect, createSupportTicket);
router.get('/threads/:threadId', protect, getCustomerSupportThreadById);
router.post('/threads/:threadId/messages', protect, sendCustomerSupportThreadMessage);
router.get('/bookings/:bookingId', protect, getCustomerBookingSupport);
router.post('/bookings/:bookingId/messages', protect, sendCustomerSupportMessage);

export default router;
