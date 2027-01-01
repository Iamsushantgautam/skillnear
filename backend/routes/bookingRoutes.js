import express from 'express';
import {
    quoteBooking,
    createBooking,
    getActiveBooking,
    getBookingMatchStatus,
    cancelBookingRequest,
    extendBookingSearch,
    retryBookingSearch,
    getMyBookings,
    getProviderBookings,
    updateBookingStatus,
    acceptBooking,
    declineBookingRequest,
    acknowledgeBookingOffer,
    selectBookingPaymentMethod,
    createBookingPaymentOrder,
    verifyBookingOnlinePayment,
    confirmBookingCashPayment,
    generateServiceStartOtp,
    verifyServiceStartOtp,
    getAllBookings,
    getProviderStats,
    getBookingDependencies,
    getDataIntegrityReport,
    deleteBooking,
    bulkDeleteBookings,
    archiveBooking,
    updateBooking,
    getBookingById,
} from '../controllers/bookingController.js';
import { protect, optionalProtect, provider, admin } from '../middleware/authMiddleware.js';
import {
    getBookingInvoice,
    downloadBookingInvoicePdf,
} from '../controllers/invoiceController.js';
import { createRateLimiter } from '../utils/security.js';

import {
    getCompletionPaymentState,
    createCompletionPaymentOrder,
    generateCompletionPaymentQr,
    markCompletionQrPaid,
    markCompletionOnlinePaid,
} from '../controllers/completionPaymentController.js';
const router = express.Router();

const otpLimiter = createRateLimiter({
    prefix: 'otp',
    windowMs: 15 * 60 * 1000,
    max: 15,
    keyGenerator: (req) => `${req.ip || 'unknown'}:${req.user?._id || 'anon'}:${req.params?.id || ''}:${req.path}`,
    message: 'Too many OTP requests. Please wait before trying again.',
});

const quoteLimiter = createRateLimiter({
    prefix: 'quote',
    windowMs: 60 * 1000,
    max: 60,
    keyGenerator: (req) => `${req.ip || 'unknown'}:${req.user?._id || 'anon'}:quote`,
    message: 'Too many price quote requests. Please wait a moment.',
});

const bookingWriteLimiter = createRateLimiter({
    prefix: 'booking-write',
    windowMs: 10 * 60 * 1000,
    max: 25,
    keyGenerator: (req) => `${req.ip || 'unknown'}:${req.user?._id || 'anon'}:create-booking`,
    message: 'Too many booking requests. Please wait a moment and try again.',
});

const paymentLimiter = createRateLimiter({
    prefix: 'payment',
    windowMs: 10 * 60 * 1000,
    max: 30,
    keyGenerator: (req) => `${req.ip || 'unknown'}:${req.user?._id || 'anon'}:${req.params?.id || ''}:pay`,
    message: 'Too many payment requests. Please wait a moment and try again.',
});

router.post('/quote', quoteLimiter, optionalProtect, quoteBooking);

router.route('/').post(protect, bookingWriteLimiter, createBooking);

router.get('/mybookings', protect, getMyBookings);
router.get('/active', protect, getActiveBooking);
router.get('/provider', protect, provider, getProviderBookings);
router.get('/provider/stats', protect, provider, getProviderStats);
router.get('/all', protect, admin, getAllBookings);
router.get('/integrity', protect, admin, getDataIntegrityReport);
router.post('/bulk-delete', protect, admin, bulkDeleteBookings);

router.get('/:id/dependencies', protect, admin, getBookingDependencies);
router.post('/:id/archive', protect, admin, archiveBooking);
router.get('/:id/status', protect, getBookingMatchStatus);
router.get('/:id/invoice', protect, getBookingInvoice);
router.get('/:id/invoice/pdf', protect, downloadBookingInvoicePdf);
router.post('/:id/cancel', protect, cancelBookingRequest);
router.post('/:id/extend-search', protect, extendBookingSearch);
router.post('/:id/retry', protect, retryBookingSearch);
router.post('/:id/accept', protect, provider, acceptBooking);
router.post('/:id/decline', protect, provider, declineBookingRequest);
router.post('/:id/ack', protect, provider, acknowledgeBookingOffer);
router.post('/:id/payment-method', protect, paymentLimiter, selectBookingPaymentMethod);
router.get('/:id/collection', protect, getCompletionPaymentState);
router.post('/:id/collection/order', protect, paymentLimiter, createCompletionPaymentOrder);
router.post('/:id/collection/qr', protect, paymentLimiter, generateCompletionPaymentQr);
router.post('/:id/collection/qr/:orderId/mark-paid', protect, paymentLimiter, markCompletionQrPaid);
router.post('/:id/collection/mark-paid', protect, paymentLimiter, markCompletionOnlinePaid);
router.post('/:id/payment/order', protect, paymentLimiter, createBookingPaymentOrder);
router.post('/:id/payment/verify', protect, paymentLimiter, verifyBookingOnlinePayment);
router.post('/:id/confirm-cash-payment', protect, paymentLimiter, confirmBookingCashPayment);
router.post('/:id/otp/generate', protect, otpLimiter, generateServiceStartOtp);
router.post('/:id/otp/verify', protect, otpLimiter, verifyServiceStartOtp);

router.route('/:id')
    .get(protect, getBookingById)
    .put(protect, admin, updateBooking)
    .delete(protect, admin, deleteBooking);

router.route('/:id/status').put(protect, updateBookingStatus);

export default router;
