import Booking from '../models/Booking.js';
import BookingPaymentRecord from '../models/BookingPaymentRecord.js';
import { getUpiPublicStatus } from '../services/upiPaymentService.js';
import {
    buildBookingUpiQr,
    extractBookingEarningsBreakdown,
    getAuthoritativeBookingAmountPaise,
    submitBookingUtrPayment,
} from '../services/paymentFinalizationService.js';
import { isValidObjectId } from '../utils/security.js';

const COMPLETED_STATUSES = new Set(['completed', 'delivered']);

const assertCollectorAccess = (booking, user) => {
    const isAdmin = user?.role === 'admin';
    const isAssignedProvider =
        Boolean(booking?.provider) &&
        String(booking.provider?._id || booking.provider) === String(user?._id || '');
    return isAdmin || isAssignedProvider;
};

const assertCollectorOrCustomerAccess = (booking, user) => {
    if (assertCollectorAccess(booking, user)) return true;
    return (
        Boolean(booking?.user) &&
        String(booking.user?._id || booking.user) === String(user?._id || '')
    );
};

const serializeQrState = (booking) => {
    if (!booking?.paymentQrOrderId || !booking?.paymentQrImageUrl) return null;
    if (booking.paymentGateway !== 'DIRECT_UPI') return null;
    const expiresAt = booking.paymentQrExpiresAt ? new Date(booking.paymentQrExpiresAt) : null;
    const isExpired = Boolean(
        expiresAt &&
        expiresAt.getTime() <= Date.now() &&
        booking.paymentQrStatus !== 'verified'
    );
    const amountPaise = getAuthoritativeBookingAmountPaise(booking);
    const ref = String(booking.serviceOrderId || booking._id);
    const verified = booking.paymentQrStatus === 'verified' || booking.paymentStatus === 'paid';
    const status = verified ? 'verified' : isExpired ? 'expired' : booking.paymentQrStatus || 'pending';

    return {
        orderId: booking.paymentQrOrderId,
        ref,
        upiVpa: String(booking.upiVpa || ''),
        amountPaise,
        currency: 'INR',
        expiresAt: expiresAt ? expiresAt.toISOString() : null,
        expired: status === 'expired',
        status,
        verified,
        isTestMode: false,
        realMoney: true,
        label: 'Direct UPI QR Payment',
        imageUrl: booking.paymentQrImageUrl || '',
    };
};

// @desc    Get authoritative post-completion payment collection state for assigned provider / admin
// @route   GET /api/bookings/:id/collection
// @access  Private (assigned provider or admin)
export const getCompletionPaymentState = async (req, res) => {
    try {
        if (!isValidObjectId(req.params.id)) {
            return res.status(400).json({ message: 'Invalid booking ID.' });
        }
        const booking = await Booking.findById(req.params.id).lean();
        if (!booking) return res.status(404).json({ message: 'Booking not found.' });
        if (booking.isDeleted && req.user?.role !== 'admin') {
            return res.status(404).json({ message: 'Booking not found.' });
        }
        if (!assertCollectorAccess(booking, req.user)) {
            return res.status(403).json({
                code: 'FORBIDDEN_ACTION',
                message: 'Only the assigned provider or an admin can access payment collection.',
            });
        }

        const upi = getUpiPublicStatus();
        const status = String(booking.status || '').toLowerCase();
        const isCompleted = COMPLETED_STATUSES.has(status);
        const isPaid = String(booking.paymentStatus || '').toLowerCase() === 'paid';
        const amountDuePaise = isCompleted && !isPaid ? getAuthoritativeBookingAmountPaise(booking) : 0;
        const otpVerified = Boolean(booking.serviceOtpVerifiedAt);

        const qr = isCompleted && !isPaid ? serializeQrState(booking) : null;
        const paymentRecord = isPaid
            ? await BookingPaymentRecord.findOne({ bookingId: booking._id }).lean().catch(() => null)
            : null;
        const earnings = isPaid ? extractBookingEarningsBreakdown(booking, 'LIVE') : null;

        res.set('Cache-Control', 'no-store');
        return res.json({
            bookingId: String(booking._id),
            serviceOrderId: String(booking.serviceOrderId || booking._id),
            status,
            isCompleted,
            otpVerified,
            paymentStatus: isPaid ? 'paid' : 'pending',
            paymentMode: String(booking.paymentMode || 'Pending'),
            paymentMethod: String(booking.paymentMethod || 'pending'),
            paymentReference: String(paymentRecord?.paymentReference || booking.paymentReference || ''),
            paymentConfirmationSource: String(
                paymentRecord?.confirmationSource || booking.paymentConfirmationSource || ''
            ),
            paymentConfirmedAt: paymentRecord?.confirmedAt || booking.paymentConfirmedAt || null,
            upiVpa: String(booking.upiVpa || upi.merchantVpa || ''),
            upiMerchantName: upi.merchantName,
            upiConfigured: upi.configured,
            upiInvalidFormat: upi.invalidFormat,
            utrNumber: String(booking.utrNumber || ''),
            utrStatus: String(booking.utrStatus || ''),
            utrSubmittedAt: booking.utrSubmittedAt ? new Date(booking.utrSubmittedAt).toISOString() : null,
            utrRejectionReason: String(booking.utrRejectionReason || ''),
            isSettled: isPaid,
            amountDuePaise,
            totalPricePaise: isCompleted ? getAuthoritativeBookingAmountPaise(booking) : null,
            currency: String(booking.currency || 'INR'),
            cashEligible: isCompleted && otpVerified && !isPaid,
            onlineEligible: isCompleted && otpVerified && !isPaid && upi.configured,
            gateway: 'DIRECT_UPI',
            earnings,
            qr,
            serverTime: new Date().toISOString(),
        });
    } catch (err) {
        console.error('getCompletionPaymentState error:', err?.message || err);
        return res.status(500).json({ message: 'Could not load payment collection details.' });
    }
};

// @desc    Generate a booking-specific Direct UPI QR code strictly from UPI_MERCHANT_VPA
// @route   POST /api/bookings/:id/collection/qr
// @access  Private (assigned provider or admin)
export const generateCompletionPaymentQr = async (req, res) => {
    try {
        if (!isValidObjectId(req.params.id)) {
            return res.status(400).json({ message: 'Invalid booking ID.' });
        }
        const booking = await Booking.findById(req.params.id);
        if (!booking) return res.status(404).json({ message: 'Booking not found.' });
        if (!assertCollectorAccess(booking, req.user)) {
            return res.status(403).json({
                code: 'FORBIDDEN_ACTION',
                message: 'Only the assigned provider or an admin can generate a payment QR.',
            });
        }
        if (booking.isDeleted || booking.isArchived || (booking.deletionStatus && booking.deletionStatus !== 'NONE')) {
            return res.status(409).json({
                code: 'BOOKING_DELETED',
                message: 'This booking is deleted or pending deletion and cannot accept new payments.',
            });
        }
        if (!COMPLETED_STATUSES.has(String(booking.status || '').toLowerCase())) {
            return res.status(409).json({
                code: 'BOOKING_NOT_COMPLETED',
                message: 'Complete the service before collecting payment.',
            });
        }
        if (!booking.serviceOtpVerifiedAt) {
            return res.status(409).json({
                code: 'OTP_REQUIRED',
                message: 'Service Start PIN must be verified before collecting payment.',
            });
        }
        if (String(booking.paymentStatus || '').toLowerCase() === 'paid') {
            return res.status(409).json({
                code: 'ALREADY_PAID',
                message: 'Payment has already been verified and marked Paid for this booking.',
            });
        }

        const amountPaise = getAuthoritativeBookingAmountPaise(booking);
        if (!Number.isSafeInteger(amountPaise) || amountPaise < 100 || amountPaise > 100000000) {
            return res.status(400).json({
                code: 'INVALID_AMOUNT',
                message: 'Final payable amount must be between ₹1.00 and ₹10,00,000.00.',
            });
        }

        const upi = getUpiPublicStatus();
        const forceNew = Boolean(req.body?.forceNew);
        const nowMs = Date.now();
        if (
            !forceNew &&
            upi.configured &&
            booking.paymentGateway === 'DIRECT_UPI' &&
            booking.upiVpa === upi.merchantVpa &&
            booking.paymentQrOrderId &&
            booking.paymentQrExpiresAt &&
            new Date(booking.paymentQrExpiresAt).getTime() > nowMs &&
            booking.paymentQrStatus === 'pending' &&
            booking.paymentQrImageUrl
        ) {
            res.set('Cache-Control', 'no-store');
            return res.json({ reused: true, qr: serializeQrState(booking) });
        }

        const qr = await buildBookingUpiQr({ booking, amountPaise });
        booking.paymentGateway = 'DIRECT_UPI';
        booking.upiVpa = qr.upiVpa;
        booking.paymentQrOrderId = qr.orderId;
        booking.paymentQrImageUrl = qr.imageUrl;
        booking.paymentQrExpiresAt = qr.expiresAt;
        booking.paymentQrStatus = 'pending';
        booking.paymentQrIsDemo = false;
        booking.paymentGatewayAmountPaise = amountPaise;
        booking.paymentGatewayCurrency = 'INR';
        await booking.save();

        res.set('Cache-Control', 'no-store');
        return res.status(201).json({ reused: false, qr });
    } catch (err) {
        return res.status(err.statusCode || 500).json({
            code: err.code || 'QR_GENERATION_FAILED',
            message: err.message || 'Could not generate Direct UPI QR code.',
        });
    }
};

// @desc    Submit customer's Direct UPI UTR for admin bank-receipt verification (keeps booking pending)
// @route   POST /api/bookings/:id/collection/utr
// @access  Private (assigned provider, customer owner, or admin)
export const submitCompletionPaymentUtr = async (req, res) => {
    try {
        if (!isValidObjectId(req.params.id)) {
            return res.status(400).json({ message: 'Invalid booking ID.' });
        }
        const existing = await Booking.findById(req.params.id).select('_id user provider').lean();
        if (!existing) return res.status(404).json({ message: 'Booking not found.' });
        if (!assertCollectorOrCustomerAccess(existing, req.user)) {
            return res.status(403).json({
                code: 'FORBIDDEN_ACTION',
                message: 'Not authorized to submit payment UTR for this booking.',
            });
        }
        const result = await submitBookingUtrPayment({
            bookingId: req.params.id,
            utrNumber: req.body?.utrNumber,
            actorId: req.user._id,
            actorRole: req.user.role,
            io: req.io,
        });
        res.set('Cache-Control', 'no-store');
        return res.status(result.alreadySubmitted ? 200 : 201).json(result);
    } catch (err) {
        return res.status(err.statusCode || 500).json({
            code: err.code || 'UTR_SUBMISSION_FAILED',
            message: err.message || 'Could not submit UTR reference.',
        });
    }
};
