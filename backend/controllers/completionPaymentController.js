import Booking from '../models/Booking.js';
import BookingPaymentRecord from '../models/BookingPaymentRecord.js';
import {
    createGatewayOrder,
    createRazorpayQrCode,
    fetchRazorpayQrPayments,
    getGatewayPublicStatus,
} from '../services/paymentGatewayService.js';
import { recordBookingCompletionLedger } from '../services/settlementLedgerService.js';
import { isBookingEligibleForInvoice, issueInvoiceForBooking } from '../services/invoiceService.js';
import {
    buildBookingUpiQr,
    extractBookingEarningsBreakdown,
    finalizeBookingOnlinePayment,
    isSimulatedCollectionEnabled,
} from '../services/paymentFinalizationService.js';
import { isValidObjectId } from '../utils/security.js';

const QR_TTL_SECONDS = 10 * 60;
const COMPLETED_STATUSES = new Set(['completed', 'delivered']);

const isTestOrDemoPaid = (booking) =>
    Boolean(
        booking &&
        booking.isDemoPayment === true &&
        String(booking.demoPaymentStatus || '').toLowerCase() === 'paid'
    );

const getAuthoritativeAmountPaise = (booking) => {
    if (Number.isFinite(Number(booking?.totalPricePaise)) && Number(booking.totalPricePaise) > 0) {
        return Math.round(Number(booking.totalPricePaise));
    }
    const rupees = Number(booking?.totalPrice || 0);
    return Number.isFinite(rupees) && rupees > 0 ? Math.round(rupees * 100) : 0;
};

const assertCollectorAccess = (booking, user) => {
    const isAdmin = user?.role === 'admin';
    const isAssignedProvider =
        Boolean(booking?.provider) &&
        String(booking.provider?._id || booking.provider) === String(user?._id || '');
    return isAdmin || isAssignedProvider;
};

const serializeQrState = (booking, { capturedPayment = null } = {}) => {
    if (!booking?.paymentQrOrderId) return null;
    const expiresAt = booking.paymentQrExpiresAt ? new Date(booking.paymentQrExpiresAt) : null;
    const isExpired = Boolean(
        expiresAt &&
        expiresAt.getTime() <= Date.now() &&
        booking.paymentQrStatus !== 'verified'
    );
    const amountPaise = getAuthoritativeAmountPaise(booking);
    const ref = String(booking.serviceOrderId || booking._id);
    const isTest = Boolean(booking.paymentQrIsDemo);
    const verified = Boolean(capturedPayment) || booking.paymentQrStatus === 'verified';
    const status = verified ? 'verified' : isExpired ? 'expired' : booking.paymentQrStatus || 'pending';

    return {
        orderId: booking.paymentQrOrderId,
        ref,
        amountPaise,
        currency: 'INR',
        expiresAt: expiresAt ? expiresAt.toISOString() : null,
        expired: status === 'expired',
        status,
        verified,
        receiptId: capturedPayment?.id || booking.demoPaymentReceiptId || booking.paymentGatewayPaymentId || '',
        isTestMode: isTest,
        realMoney: !isTest,
        label: isTest ? 'Razorpay Test Mode UPI QR' : 'Razorpay UPI QR Payment',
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

        const gw = getGatewayPublicStatus();
        const status = String(booking.status || '').toLowerCase();
        const isCompleted = COMPLETED_STATUSES.has(status);
        const isPaidReal = String(booking.paymentStatus || '').toLowerCase() === 'paid';
        const isTestPaid = isTestOrDemoPaid(booking);
        const isSettled = isPaidReal || isTestPaid;
        const amountDuePaise = isCompleted && !isSettled ? getAuthoritativeAmountPaise(booking) : 0;
        const otpVerified = Boolean(booking.serviceOtpVerifiedAt);

        const qr =
            isCompleted && !isSettled && booking.paymentQrOrderId
                ? serializeQrState(booking)
                : null;
        const simEnabled = isSimulatedCollectionEnabled();
        const paymentRecord = isSettled
            ? await BookingPaymentRecord.findOne({ bookingId: booking._id }).lean().catch(() => null)
            : null;
        const activeLedgerMode = isPaidReal ? 'LIVE' : 'TEST';
        const earnings = isSettled
            ? extractBookingEarningsBreakdown(booking, activeLedgerMode)
            : null;

        res.set('Cache-Control', 'no-store');
        return res.json({
            bookingId: String(booking._id),
            serviceOrderId: String(booking.serviceOrderId || booking._id),
            status,
            isCompleted,
            otpVerified,
            paymentStatus: isPaidReal ? 'paid' : 'pending',
            paymentMode: String(booking.paymentMode || 'Pending'),
            paymentMethod: String(booking.paymentMethod || 'pending'),
            paymentReference: String(booking.paymentReference || ''),
            paymentConfirmationSource: String(
                paymentRecord?.confirmationSource || booking.paymentConfirmationSource || ''
            ),
            paymentConfirmedAt: paymentRecord?.confirmedAt || booking.paymentConfirmedAt || null,
            isDemoPayment: Boolean(booking.isDemoPayment),
            demoPaymentStatus: String(booking.demoPaymentStatus || ''),
            demoPaymentReceiptId: String(
                paymentRecord?.paymentReference ||
                    booking.demoPaymentReceiptId ||
                    booking.paymentGatewayPaymentId ||
                    ''
            ),
            isSettled,
            amountDuePaise,
            totalPricePaise: isCompleted ? getAuthoritativeAmountPaise(booking) : null,
            currency: String(booking.currency || 'INR'),
            cashEligible: isCompleted && otpVerified && !isSettled,
            onlineEligible: isCompleted && otpVerified && !isSettled && gw.configured,
            simulatedOnlineCollectionEnabled: isCompleted && otpVerified && !isSettled && simEnabled,
            gateway: gw.gateway,
            gatewayConfigured: gw.configured,
            gatewayMode: gw.mode,
            isTestMode: gw.isTestMode,
            realMoney: gw.realMoney,
            qrSupported: gw.qrSupported,
            earnings,
            qr,
            serverTime: new Date().toISOString(),
        });
    } catch (err) {
        console.error('getCompletionPaymentState error:', err?.message || err);
        return res.status(500).json({ message: 'Could not load payment collection details.' });
    }
};

// @desc    Create or reuse an official Razorpay Checkout order for post-completion online collection
// @route   POST /api/bookings/:id/collection/order
// @access  Private (assigned provider or admin)
export const createCompletionPaymentOrder = async (req, res) => {
    try {
        if (!isValidObjectId(req.params.id)) {
            return res.status(400).json({ message: 'Invalid booking ID.' });
        }
        const booking = await Booking.findById(req.params.id);
        if (!booking) return res.status(404).json({ message: 'Booking not found.' });
        if (!assertCollectorAccess(booking, req.user)) {
            return res.status(403).json({
                code: 'FORBIDDEN_ACTION',
                message: 'Only the assigned provider or an admin can collect online payment.',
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
        if (String(booking.paymentStatus || '').toLowerCase() === 'paid' || isTestOrDemoPaid(booking)) {
            return res.status(409).json({
                code: 'ALREADY_PAID',
                message: 'Payment has already been settled for this booking.',
            });
        }

        const amountPaise = getAuthoritativeAmountPaise(booking);
        if (!Number.isSafeInteger(amountPaise) || amountPaise < 100 || amountPaise > 100000000) {
            return res.status(400).json({
                code: 'INVALID_AMOUNT',
                message: 'Final payable amount must be between ₹1.00 and ₹10,00,000.00.',
            });
        }

        const gw = getGatewayPublicStatus();
        if (!gw.configured) {
            return res.status(503).json({
                code: 'GATEWAY_NOT_CONFIGURED',
                message: 'Razorpay credentials are not configured on this server. Collect Cash instead or ask an admin to configure Razorpay.',
            });
        }

        // Reuse existing official Razorpay order for the same amount and mode
        if (
            booking.paymentGateway === 'RAZORPAY' &&
            booking.paymentGatewayOrderId &&
            Number(booking.paymentGatewayAmountPaise) === amountPaise &&
            Boolean(booking.isDemoPayment) === gw.isTestMode
        ) {
            res.set('Cache-Control', 'no-store');
            return res.json({
                reused: true,
                order: {
                    gateway: 'RAZORPAY',
                    gatewayOrderId: booking.paymentGatewayOrderId,
                    keyId: gw.keyId,
                    amountPaise,
                    currency: booking.paymentGatewayCurrency || 'INR',
                    mode: gw.mode,
                    isTestMode: gw.isTestMode,
                },
            });
        }

        const order = await createGatewayOrder({
            amountPaise,
            currency: 'INR',
            receipt: `bk-${String(booking.serviceOrderId || booking._id).slice(-16)}`,
            notes: {
                purpose: 'booking_completion_payment',
                bookingId: String(booking._id),
                serviceOrderId: String(booking.serviceOrderId || ''),
            },
            ledgerMode: gw.isTestMode ? 'TEST' : 'LIVE',
        });

        booking.paymentGateway = 'RAZORPAY';
        booking.paymentGatewayOrderId = order.gatewayOrderId;
        booking.paymentGatewayAmountPaise = order.amountPaise;
        booking.paymentGatewayCurrency = order.currency || 'INR';
        booking.isDemoPayment = order.isTestMode;
        booking.recordType = order.isTestMode ? 'TEST' : 'LIVE';
        if (order.isTestMode) {
            booking.demoPaymentStatus = 'pending';
        }
        await booking.save();

        res.set('Cache-Control', 'no-store');
        return res.status(201).json({ reused: false, order });
    } catch (err) {
        return res.status(err.statusCode || 500).json({
            code: err.code || 'PAYMENT_ORDER_FAILED',
            message: err.message || 'Unable to create Razorpay payment order.',
        });
    }
};

// @desc    Generate an official Razorpay single-use UPI QR code (never fabricates a mock QR)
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
        if (String(booking.paymentStatus || '').toLowerCase() === 'paid' || isTestOrDemoPaid(booking)) {
            return res.status(409).json({
                code: 'ALREADY_PAID',
                message: 'Payment has already been settled for this booking.',
            });
        }

        const amountPaise = getAuthoritativeAmountPaise(booking);
        if (!Number.isSafeInteger(amountPaise) || amountPaise < 100 || amountPaise > 100000000) {
            return res.status(400).json({
                code: 'INVALID_AMOUNT',
                message: 'Final payable amount must be between ₹1.00 and ₹10,00,000.00.',
            });
        }

        const forceNew = Boolean(req.body?.forceNew);
        const nowMs = Date.now();
        if (
            !forceNew &&
            booking.paymentQrOrderId &&
            booking.paymentQrExpiresAt &&
            new Date(booking.paymentQrExpiresAt).getTime() > nowMs &&
            booking.paymentQrStatus === 'pending' &&
            booking.paymentQrImageUrl
        ) {
            res.set('Cache-Control', 'no-store');
            return res.json({ reused: true, qr: serializeQrState(booking) });
        }

        if (isSimulatedCollectionEnabled()) {
            const devQr = await buildBookingUpiQr({ booking, amountPaise });
            booking.paymentQrOrderId = devQr.orderId;
            booking.paymentQrImageUrl = devQr.imageUrl;
            booking.paymentQrExpiresAt = devQr.expiresAt;
            booking.paymentQrStatus = 'pending';
            booking.paymentQrIsDemo = true;
            await booking.save();
            res.set('Cache-Control', 'no-store');
            return res.status(201).json({ reused: false, qr: devQr });
        }

        const closeByUnix = Math.floor(nowMs / 1000) + QR_TTL_SECONDS;
        const created = await createRazorpayQrCode({
            amountPaise,
            name: 'SkillNear',
            description: `Booking ${booking.serviceOrderId || booking._id}`,
            closeByUnix,
            notes: {
                bookingId: String(booking._id),
                serviceOrderId: String(booking.serviceOrderId || ''),
            },
        });

        booking.paymentQrOrderId = created.qrCodeId;
        booking.paymentQrImageUrl = created.imageUrl;
        booking.paymentQrExpiresAt = created.closeBy || new Date(closeByUnix * 1000);
        booking.paymentQrStatus = 'pending';
        booking.paymentQrIsDemo = created.isTestMode;
        booking.paymentGateway = 'RAZORPAY';
        booking.paymentGatewayAmountPaise = amountPaise;
        booking.paymentGatewayCurrency = 'INR';
        booking.isDemoPayment = created.isTestMode;
        booking.recordType = created.isTestMode ? 'TEST' : 'LIVE';
        if (created.isTestMode) booking.demoPaymentStatus = 'pending';
        await booking.save();

        res.set('Cache-Control', 'no-store');
        return res.status(201).json({ reused: false, qr: serializeQrState(booking) });
    } catch (err) {
        return res.status(err.statusCode || 500).json({
            code: err.code || 'QR_GENERATION_FAILED',
            message: err.message || 'Could not generate official Razorpay UPI QR code.',
        });
    }
};

// @desc    Verify real captured payment for an official Razorpay UPI QR code & finalize once
// @route   POST /api/bookings/:id/collection/qr/:orderId/mark-paid
// @access  Private (assigned provider or admin)
export const markCompletionQrPaid = async (req, res) => {
    try {
        if (!isValidObjectId(req.params.id)) {
            return res.status(400).json({ message: 'Invalid booking ID.' });
        }
        const qrCodeId = String(req.params.orderId || '').trim();
        const booking = await Booking.findById(req.params.id);
        if (!booking) return res.status(404).json({ message: 'Booking not found.' });
        if (!assertCollectorAccess(booking, req.user)) {
            return res.status(403).json({
                code: 'FORBIDDEN_ACTION',
                message: 'Only the assigned provider or an admin can verify QR payment.',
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
                message: 'Complete the service before marking payment collected.',
            });
        }
        if (!booking.serviceOtpVerifiedAt) {
            return res.status(409).json({
                code: 'OTP_REQUIRED',
                message: 'Service Start PIN must be verified before collecting payment.',
            });
        }
        if (String(booking.paymentStatus || '').toLowerCase() === 'paid' || isTestOrDemoPaid(booking)) {
            return res.json({
                confirmed: true,
                alreadyPaid: true,
                isDemoPayment: Boolean(booking.isDemoPayment),
                booking,
            });
        }
        if (!booking.paymentQrOrderId || booking.paymentQrOrderId !== qrCodeId) {
            return res.status(400).json({
                code: 'QR_ORDER_MISMATCH',
                message: 'QR code does not match this booking.',
            });
        }

        const authoritativePaise = getAuthoritativeAmountPaise(booking);
        const payments = await fetchRazorpayQrPayments(qrCodeId);
        const captured = payments.find(
            (p) =>
                String(p?.status || '').toLowerCase() === 'captured' &&
                Math.round(Number(p?.amount)) === authoritativePaise &&
                String(p?.currency || '').toUpperCase() === 'INR'
        );

        if (!captured) {
            return res.status(409).json({
                code: 'PAYMENT_NOT_VERIFIED',
                message: 'No captured Razorpay payment was found for this QR code yet.',
            });
        }

        const isTest = Boolean(booking.paymentQrIsDemo || booking.isDemoPayment);
        const now = new Date();
        const paymentId = String(captured.id);

        if (isTest) {
            const updated = await Booking.findOneAndUpdate(
                {
                    _id: booking._id,
                    status: { $in: [...COMPLETED_STATUSES] },
                    paymentStatus: { $ne: 'paid' },
                    demoPaymentStatus: { $ne: 'paid' },
                },
                {
                    $set: {
                        paymentMode: 'Online',
                        paymentMethod: 'upi',
                        paymentStatus: 'pending',
                        isDemoPayment: true,
                        recordType: 'TEST',
                        demoPaymentStatus: 'paid',
                        demoPaymentReceiptId: paymentId,
                        demoPaymentAmountPaise: authoritativePaise,
                        demoPaymentMethod: 'upi',
                        paymentQrStatus: 'verified',
                        paymentGateway: 'RAZORPAY',
                        paymentGatewayPaymentId: paymentId,
                        paymentConfirmedAt: now,
                        paymentConfirmedBy: req.user._id,
                    },
                    $push: {
                        statusHistory: {
                            status: booking.status,
                            at: now,
                            note: `Razorpay Test Mode UPI QR payment verified (${paymentId})`,
                        },
                    },
                },
                { new: true }
            );
            if (!updated) {
                const winner = await Booking.findById(booking._id);
                return res.json({ confirmed: true, alreadyPaid: true, isDemoPayment: true, booking: winner });
            }
            try {
                await recordBookingCompletionLedger(updated, req.user._id, { ledgerMode: 'TEST' });
            } catch (ledgerErr) {
                console.error('Razorpay Test QR ledger write failed:', ledgerErr?.message || ledgerErr);
            }
            if (req.io) {
                const syncPayload = {
                    _id: String(updated._id),
                    paymentMode: updated.paymentMode,
                    paymentMethod: updated.paymentMethod,
                    paymentStatus: updated.paymentStatus,
                    isDemoPayment: true,
                    demoPaymentStatus: 'paid',
                    demoPaymentReceiptId: updated.demoPaymentReceiptId,
                };
                if (updated.user) req.io.to(String(updated.user)).emit('bookingUpdate', syncPayload);
                if (updated.provider) {
                    req.io.to(String(updated.provider)).emit('bookingUpdate', syncPayload);
                    req.io.to(String(updated.provider)).emit('settlementUpdated', {
                        providerId: String(updated.provider),
                        ledgerMode: 'TEST',
                    });
                }
            }
            return res.json({
                confirmed: true,
                alreadyPaid: false,
                isDemoPayment: true,
                demoPaymentStatus: 'paid',
                demoPaymentReceiptId: paymentId,
                qr: serializeQrState(updated, { capturedPayment: captured }),
                booking: updated,
            });
        }

        const updatedLive = await Booking.findOneAndUpdate(
            {
                _id: booking._id,
                status: { $in: [...COMPLETED_STATUSES] },
                paymentStatus: { $ne: 'paid' },
            },
            {
                $set: {
                    paymentMode: 'Online',
                    paymentMethod: 'upi',
                    paymentStatus: 'paid',
                    amountPaidPaise: authoritativePaise,
                    paymentReference: paymentId,
                    paymentGateway: 'RAZORPAY',
                    paymentGatewayPaymentId: paymentId,
                    paymentQrStatus: 'verified',
                    paymentConfirmedAt: now,
                    paymentConfirmedBy: req.user._id,
                },
                $push: {
                    statusHistory: {
                        status: booking.status,
                        at: now,
                        note: `Razorpay UPI QR payment captured (${paymentId})`,
                    },
                },
            },
            { new: true }
        );
        if (!updatedLive) {
            const winner = await Booking.findById(booking._id);
            return res.json({ confirmed: true, alreadyPaid: true, isDemoPayment: false, booking: winner });
        }

        if (isBookingEligibleForInvoice(updatedLive)) {
            await issueInvoiceForBooking(updatedLive).catch((e) =>
                console.error('QR live invoice failed:', e?.message)
            );
        }
        await recordBookingCompletionLedger(updatedLive, req.user._id, { ledgerMode: 'LIVE' }).catch((e) =>
            console.error('QR live ledger write failed:', e?.message)
        );
        if (req.io) {
            const syncPayload = {
                _id: String(updatedLive._id),
                paymentMode: updatedLive.paymentMode,
                paymentMethod: updatedLive.paymentMethod,
                paymentStatus: 'paid',
                paymentReference: paymentId,
            };
            if (updatedLive.user) req.io.to(String(updatedLive.user)).emit('bookingUpdate', syncPayload);
            if (updatedLive.provider) {
                req.io.to(String(updatedLive.provider)).emit('bookingUpdate', syncPayload);
                req.io.to(String(updatedLive.provider)).emit('settlementUpdated', {
                    providerId: String(updatedLive.provider),
                    ledgerMode: 'LIVE',
                });
            }
        }
        return res.json({
            confirmed: true,
            alreadyPaid: false,
            isDemoPayment: false,
            paymentStatus: 'paid',
            paymentReference: paymentId,
            qr: serializeQrState(updatedLive, { capturedPayment: captured }),
            booking: updatedLive,
        });
    } catch (err) {
        return res.status(err.statusCode || 500).json({
            code: err.code || 'QR_VERIFICATION_FAILED',
            message: err.message || 'Could not verify Razorpay QR payment.',
        });
    }
};

// @desc    Mark completed booking's online UPI payment collected in dev mode (single finalization service)
// @route   POST /api/bookings/:id/collection/mark-paid
// @access  Private (assigned provider or admin)
export const markCompletionOnlinePaid = async (req, res) => {
    try {
        if (!isValidObjectId(req.params.id)) {
            return res.status(400).json({ message: 'Invalid booking ID.' });
        }
        if (req.body?.paymentCollectedConfirmed !== true) {
            return res.status(400).json({
                code: 'PAYMENT_CONFIRMATION_REQUIRED',
                message: 'Tick Payment Collected before sliding to mark this booking as paid.',
            });
        }
        const result = await finalizeBookingOnlinePayment({
            bookingId: req.params.id,
            actorId: req.user._id,
            actorRole: req.user.role,
            confirmationSource: 'SIMULATED_DEV_QR_COLLECTED',
            paymentMethod: 'upi',
            io: req.io,
        });
        res.set('Cache-Control', 'no-store');
        return res.json(result);
    } catch (err) {
        return res.status(err.statusCode || 500).json({
            code: err.code || 'PAYMENT_FINALIZATION_FAILED',
            message: err.message || 'Could not mark online payment as collected.',
        });
    }
};
