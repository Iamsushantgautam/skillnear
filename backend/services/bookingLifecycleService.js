import mongoose from 'mongoose';
import Booking from '../models/Booking.js';
import {
    ACTIVE_BOOKING_STATUSES,
    ACTIVE_BOOKING_EXISTS_MESSAGE,
    CART_LOCKED_MESSAGE,
} from '../utils/bookingStatus.js';
import ProviderLedgerEntry from '../models/ProviderLedgerEntry.js';
import ProviderSettlement from '../models/ProviderSettlement.js';
import Invoice from '../models/Invoice.js';
import BookingMessage from '../models/BookingMessage.js';
import Review from '../models/Review.js';
import Notification from '../models/Notification.js';
import BookingMatchTrace from '../models/BookingMatchTrace.js';
import BillingAuditLog from '../models/BillingAuditLog.js';
import User from '../models/User.js';
import {
    aggregateLedgerEntries,
    getProviderFinancialSummary,
    invalidateAllBillingCaches,
    normalizeLedgerMode,
    runInFinanceTransaction,
} from './settlementLedgerService.js';
import {
    closeRazorpayQrCode,
    fetchGatewayPayment,
    fetchGatewayPaymentRefunds,
    refundGatewayPayment,
} from './paymentGatewayService.js';
import { revokeBookingChatAccess } from './streamChatService.js';

const HEX_ID_RE = /^[a-f0-9]{24}$/i;

export const ACTIVE_BOOKING_FILTER = {
    isArchived: { $ne: true },
    isDeleted: { $ne: true },
};

const bookingDeleteLocks = new Map();
const withBookingDeleteLock = async (bookingId, fn) => {
    const key = String(bookingId);
    const prev = bookingDeleteLocks.get(key) || Promise.resolve();
    let release;
    const current = new Promise((resolve) => {
        release = resolve;
    });
    const tail = prev.catch(() => {}).then(() => current);
    bookingDeleteLocks.set(key, tail);
    await prev.catch(() => {});
    try {
        return await fn();
    } finally {
        release();
        if (bookingDeleteLocks.get(key) === tail) {
            bookingDeleteLocks.delete(key);
        }
    }
};

const applySessionOpt = (query, session) =>
    session && query && typeof query.session === 'function' ? query.session(session) : query;

const createWithOptionalSession = async (Model, payload, session) => {
    if (session) {
        const docs = await Model.create([payload], { session });
        return docs[0];
    }
    return Model.create(payload);
};

/**
 * Looks up the authenticated customer's single active (non-terminal, non-archived) booking.
 */
export const findCustomerActiveBooking = async (userId) => {
    if (!userId) return null;
    return Booking.findOne({
        ...ACTIVE_BOOKING_FILTER,
        user: userId,
        status: { $in: ACTIVE_BOOKING_STATUSES },
    })
        .select('_id serviceOrderId status bookingMode searchPhase searchExpiresAt searchDecisionExpiresAt createdAt')
        .sort({ createdAt: -1 })
        .lean();
};

export const buildActiveBookingConflictPayload = (existing) => ({
    code: 'ACTIVE_BOOKING_EXISTS',
    message: ACTIVE_BOOKING_EXISTS_MESSAGE,
    activeBookingId: existing?._id ? String(existing._id) : '',
    serviceOrderId: String(existing?.serviceOrderId || ''),
    status: String(existing?.status || ''),
    bookingMode: String(existing?.bookingMode || 'FIXED_PRICE'),
});

export const buildCartLockedConflictPayload = (existing) => ({
    ...buildActiveBookingConflictPayload(existing),
    cartLocked: true,
    message: CART_LOCKED_MESSAGE,
});

/**
 * Explicit allowed booking status transitions for admin updates.
 * Prevents silently reverting completed/cancelled financial bookings to pending.
 */
export const ALLOWED_STATUS_TRANSITIONS = {
    pending: new Set(['pending', 'confirmed', 'cancelled']),
    confirmed: new Set(['confirmed', 'in_progress', 'cancelled']),
    in_progress: new Set(['in_progress', 'delivered', 'completed', 'revision_requested', 'cancelled']),
    revision_requested: new Set(['revision_requested', 'in_progress', 'delivered', 'completed', 'cancelled']),
    delivered: new Set(['delivered', 'completed']),
    completed: new Set(['completed']),
    cancelled: new Set(['cancelled']),
};

export const isStatusTransitionAllowed = (fromStatus, toStatus) => {
    const from = String(fromStatus || 'pending').toLowerCase();
    const to = String(toStatus || from).toLowerCase();
    const allowed = ALLOWED_STATUS_TRANSITIONS[from];
    if (!allowed) return false;
    return allowed.has(to);
};

/**
 * Centralized server-side state transition validator for ALL booking mutation routes
 * (customer, provider, admin, fixed-price, hourly, acceptance, OTP start, completion, cancel).
 */
export const validateBookingTransition = ({
    fromStatus,
    toStatus,
    actorRole = 'customer',
    hasAssignedProvider = false,
    otpVerified = false,
    isOwner = false,
    isAssignedProvider = false,
    viaOtpVerification = false,
} = {}) => {
    const from = String(fromStatus || 'pending').toLowerCase();
    const rawTo = String(toStatus || '').trim().toLowerCase();
    const resolvedStatus = rawTo === 'delivered' ? 'completed' : rawTo;

    if (!['pending', 'confirmed', 'in_progress', 'revision_requested', 'delivered', 'completed', 'cancelled'].includes(rawTo)) {
        return { ok: false, statusCode: 400, code: 'INVALID_STATUS', message: 'Invalid booking status.' };
    }

    const isAdmin = actorRole === 'admin';
    let authorized = isAdmin;
    if (!authorized && isAssignedProvider) {
        authorized = ['confirmed', 'in_progress', 'completed', 'cancelled'].includes(resolvedStatus);
    } else if (!authorized && isOwner) {
        authorized = ['completed', 'cancelled'].includes(resolvedStatus);
    }
    if (!authorized) {
        return { ok: false, statusCode: 403, code: 'FORBIDDEN_ACTION', message: 'Not authorized to change to this status.' };
    }

    if (['completed', 'cancelled'].includes(from) && resolvedStatus !== from) {
        return {
            ok: false,
            statusCode: 409,
            code: 'TERMINAL_BOOKING',
            message: `Cannot change status of a ${from} booking.`,
        };
    }

    if (!isStatusTransitionAllowed(from, resolvedStatus)) {
        return {
            ok: false,
            statusCode: 409,
            code: 'INVALID_STATUS_TRANSITION',
            message: `Cannot transition booking from "${from}" to "${resolvedStatus}".`,
        };
    }

    if (['in_progress', 'completed'].includes(resolvedStatus) && !hasAssignedProvider) {
        return {
            ok: false,
            statusCode: 409,
            code: 'PROVIDER_REQUIRED',
            message: 'An assigned provider is required before starting or completing this booking.',
        };
    }

    if (resolvedStatus === 'in_progress' && !isAdmin && !viaOtpVerification && !otpVerified) {
        return {
            ok: false,
            statusCode: 403,
            code: 'OTP_REQUIRED',
            message: "Enter the customer's 6-digit start OTP to begin this service.",
        };
    }

    if (resolvedStatus === 'completed' && !otpVerified) {
        return {
            ok: false,
            statusCode: 409,
            code: 'OTP_REQUIRED',
            message: 'Service start OTP must be verified before completing this booking.',
        };
    }

    return { ok: true, resolvedStatus };
};

const toId = (v) => (v ? String(v._id || v) : '');

const buildNotificationBookingFilter = (bookingIdStr) => ({
    $or: [
        { relatedEntityType: 'booking', relatedEntityId: bookingIdStr },
        { link: new RegExp(`/(bookings|finding|chat|provider-app/jobs)/${bookingIdStr}(?:$|[/?#])`, 'i') },
    ],
});

/**
 * Pure classification deciding whether a booking may be hard-deleted (exclusively owned
 * unpaid/test booking with zero real financial history) or must be archived with audit trail.
 */
export const classifyBookingFinancialStatus = ({
    booking,
    invoices = [],
    ledgerEntries = [],
    hasLinkedSettlement = false,
    allowTestCascade = false,
}) => {
    if (!booking) {
        return {
            classification: 'MISSING',
            canHardDelete: false,
            recommendedAction: 'NONE',
            reasons: ['Booking not found.'],
        };
    }

    const payStatus = String(booking.paymentStatus || 'pending').toLowerCase();
    const status = String(booking.status || 'pending').toLowerCase();
    const isTestRecord = String(booking.recordType || 'LIVE').toUpperCase() === 'TEST';
    const hasGatewayPaymentRef = Boolean(String(booking.paymentReference || '').trim());
    const hasAmountPaidOrRefunded =
        Number(booking.amountPaidPaise || 0) > 0 || Number(booking.refundedPaise || 0) > 0;
    const hasPaidInvoice = invoices.some(
        (inv) => String(inv.paymentStatus || '').toLowerCase() === 'paid' || Number(inv.amountPaidPaise || 0) > 0
    );
    const hasIssuedInvoice = Boolean(booking.invoiceIssued || booking.invoiceId) || invoices.length > 0;
    const hasLedgerEntries = ledgerEntries.length > 0;
    const isCompletedFinancial =
        ['completed', 'delivered'].includes(status) && payStatus !== 'unpaid';

    const reasons = [];
    if (payStatus === 'paid' || payStatus === 'refunded') {
        reasons.push(`Payment status is "${payStatus}".`);
    }
    if (hasAmountPaidOrRefunded) {
        reasons.push('Booking records confirmed amount paid or refunded.');
    }
    if (hasGatewayPaymentRef) {
        reasons.push('Booking carries an external payment reference.');
    }
    if (hasIssuedInvoice) {
        reasons.push(`Booking has ${invoices.length || 1} linked invoice record(s).`);
    }
    if (hasLedgerEntries) {
        reasons.push(`Booking has ${ledgerEntries.length} immutable provider ledger entry/entries.`);
    }
    if (hasLinkedSettlement) {
        reasons.push('Booking ledger references a verified provider settlement.');
    }
    if (isCompletedFinancial) {
        reasons.push(`Booking status is "${status}".`);
    }

    const hasIrreversibleRealPayment =
        hasGatewayPaymentRef || hasLinkedSettlement || hasPaidInvoice;

    // Strictly allow test cascade ONLY when explicitly tagged recordType='TEST' AND zero real gateway/settlement payment
    if (allowTestCascade && isTestRecord && !hasGatewayPaymentRef && !hasLinkedSettlement) {
        return {
            classification: 'TEST_CASCADE_ALLOWED',
            canHardDelete: true,
            recommendedAction: 'DELETE_TEST_CASCADE',
            reasons: reasons.length > 0 ? reasons : ['Tagged TEST record without gateway/settlement references.'],
            hasIrreversibleRealPayment: false,
        };
    }

    if (reasons.length > 0) {
        return {
            classification: 'HAS_FINANCIAL_RECORDS',
            canHardDelete: false,
            recommendedAction: 'ARCHIVE_WITH_AUDIT',
            reasons,
            hasIrreversibleRealPayment,
        };
    }

    return {
        classification: 'SAFE_TO_DELETE',
        canHardDelete: true,
        recommendedAction: 'DELETE',
        reasons: ['Unpaid booking with no invoice, ledger, gateway, or settlement records.'],
        hasIrreversibleRealPayment: false,
    };
};

export const getBookingDependencySummary = async (bookingId, { allowTestCascade = false } = {}) => {
    const idStr = String(bookingId || '').trim();
    if (!HEX_ID_RE.test(idStr)) {
        const err = new Error('Invalid booking ID.');
        err.statusCode = 400;
        err.code = 'INVALID_BOOKING_ID';
        throw err;
    }

    const booking = await Booking.findById(idStr).lean();
    if (!booking) {
        const err = new Error('Booking not found.');
        err.statusCode = 404;
        err.code = 'BOOKING_NOT_FOUND';
        throw err;
    }

    const [invoices, ledgerEntries, messagesCount, reviewsCount, notificationsCount] = await Promise.all([
        Invoice.find({ bookingId: booking._id }).select('_id invoiceNumber status paymentStatus amountPaidPaise totalDuePaise').lean(),
        ProviderLedgerEntry.find({ bookingId: booking._id }).select('_id entryType bucket direction amountPaise settlementId withdrawalId transactionRef').lean(),
        BookingMessage.countDocuments({ bookingId: booking._id }),
        Review.countDocuments({ bookingId: booking._id }),
        Notification.countDocuments(buildNotificationBookingFilter(idStr)),
    ]);

    const hasLinkedSettlement = ledgerEntries.some((e) => Boolean(e.settlementId));
    const decision = classifyBookingFinancialStatus({
        booking,
        invoices,
        ledgerEntries,
        hasLinkedSettlement,
        allowTestCascade,
    });
    const ledgerImpact = aggregateLedgerEntries(ledgerEntries);

    return {
        booking: {
            _id: booking._id,
            serviceOrderId: booking.serviceOrderId || '',
            status: booking.status,
            paymentStatus: booking.paymentStatus,
            paymentMethod: booking.paymentMethod,
            paymentMode: booking.paymentMode || '',
            totalPricePaise: Number(booking.totalPricePaise || Math.round(Number(booking.totalPrice || 0) * 100)),
            recordType: booking.recordType || 'LIVE',
            isArchived: Boolean(booking.isArchived),
            streamChannelId: booking.streamChannelId || '',
        },
        counts: {
            invoices: invoices.length,
            ledgerEntries: ledgerEntries.length,
            messages: messagesCount,
            reviews: reviewsCount,
            notifications: notificationsCount,
            hasStreamChannel: Boolean(booking.streamChannelId),
        },
        invoices: invoices.map((inv) => ({
            _id: inv._id,
            invoiceNumber: inv.invoiceNumber,
            status: inv.status,
            paymentStatus: inv.paymentStatus,
            totalDuePaise: inv.totalDuePaise,
            amountPaidPaise: inv.amountPaidPaise,
        })),
        ledgerImpact: {
            cashCollectedPaise: ledgerImpact.cashCollectedPaise,
            netEarningsPaise: ledgerImpact.netEarningsPaise,
            companyDuesAccruedPaise: ledgerImpact.companyDuesAccruedPaise,
            onlinePayoutEarnedPaise: ledgerImpact.onlinePayoutEarnedPaise,
        },
        ...decision,
    };
};

/**
 * Targeted post-commit Socket.IO refresh notifications to customer, provider,
 * notifiedProviders, and admins (never broadcasts private data globally).
 */
export const emitBookingSyncEvents = async ({
    io,
    booking,
    eventName = 'bookingUpdate',
    providerSummary = null,
    extraPayload = {},
}) => {
    if (!io || !booking) return;
    try {
        const recipients = new Set();
        const customerId = toId(booking.user || booking.customerId);
        const providerId = toId(booking.provider);
        if (customerId) recipients.add(customerId);
        if (providerId) recipients.add(providerId);
        for (const np of Array.isArray(booking.notifiedProviders) ? booking.notifiedProviders : []) {
            const npId = toId(np);
            if (npId) recipients.add(npId);
        }

        const payload = {
            _id: toId(booking._id),
            bookingId: toId(booking._id),
            serviceOrderId: String(booking.serviceOrderId || ''),
            status: booking.status,
            paymentStatus: booking.paymentStatus,
            isArchived: Boolean(booking.isArchived),
            isDeleted: Boolean(booking.isDeleted),
            deletionStatus: booking.deletionStatus || 'NONE',
            ...extraPayload,
        };

        for (const uid of recipients) {
            io.to(uid).emit(eventName, payload);
            if (eventName !== 'bookingUpdate') {
                io.to(uid).emit('bookingUpdate', payload);
            }
        }

        if (providerId) {
            const summary = providerSummary || (await getProviderFinancialSummary(providerId));
            io.to(providerId).emit('settlementUpdated', {
                providerId,
                outstandingDuePaise: summary.outstandingDuePaise,
                cashCollectedPaise: summary.cashCollectedPaise,
                netEarningsPaise: summary.netEarningsPaise,
                availableOnlineWithdrawalPaise: summary.availableOnlineWithdrawalPaise,
                isBlocked: summary.restriction.isBlocked,
            });
        }

        const admins = await User.find({ role: 'admin' }).select('_id').lean();
        for (const admin of admins) {
            io.to(toId(admin._id)).emit('adminDataRefresh', {
                scope: 'bookings_finance',
                event: eventName,
                bookingId: toId(booking._id),
            });
        }
    } catch (err) {
        console.error('emitBookingSyncEvents error:', err.message);
    }
};

const runInTransaction = async (fn) => {
    const session = await mongoose.startSession();
    try {
        let result;
        await session.withTransaction(async () => {
            result = await fn(session);
        });
        return result;
    } finally {
        await session.endSession();
    }
};

/**
 * Single shared booking deletion & financial reversal workflow for BOTH Razorpay Test Mode
 * (`ledgerMode: 'TEST'`) and Live Mode (`ledgerMode: 'LIVE'`).
 *
 * Guarantees:
 * - Blocks new payments & closes unpaid pending Razorpay QR orders where supported.
 * - For captured Razorpay online payments, checks existing refunds first (never refunds twice)
 *   and waits for a verified `processed` gateway refund before finalizing financial reversal.
 *   Pending refunds persist `deletionStatus: 'REFUND_PENDING'` and return HTTP `202`.
 * - Atomically soft-deletes the booking (`isDeleted: true`, `isArchived: true`, `deletionStatus: 'COMPLETED'`),
 *   deletes exclusive chat/review/notification/match-trace records, voids & hides linked invoices
 *   (`hiddenFromActive: true`), marks original + deterministic reversal `ProviderLedgerEntry` rows
 *   `hiddenFromActive: true`, and preserves `BillingAuditLog`.
 * - Never deletes or reverses multi-booking `ProviderSettlement` or completed `Withdrawal` records.
 */
export const deleteBookingWithFinancialCleanup = async ({
    bookingId,
    actorId = null,
    actorRole = 'admin',
    reason = 'Admin booking deletion',
    initiateRefund = true,
    verifiedRefundOverride = null,
    io = null,
}) => {
    if (actorRole !== 'admin') {
        const err = new Error('Only authorized admins may delete bookings.');
        err.statusCode = 403;
        err.code = 'ADMIN_REQUIRED';
        throw err;
    }
    const idStr = String(bookingId || '').trim();
    if (!HEX_ID_RE.test(idStr)) {
        const err = new Error('Invalid booking ID.');
        err.statusCode = 400;
        err.code = 'INVALID_BOOKING_ID';
        throw err;
    }

    const cleanReason = String(reason || 'Admin booking deletion').trim().slice(0, 500) || 'Admin booking deletion';

    return withBookingDeleteLock(idStr, async () => {
        const booking = await Booking.findById(idStr);
        if (!booking) {
            const err = new Error('Booking not found.');
            err.statusCode = 404;
            err.code = 'BOOKING_NOT_FOUND';
            throw err;
        }

        if (booking.isDeleted && booking.deletionStatus === 'COMPLETED') {
            return {
                completed: true,
                deleted: true,
                alreadyDeleted: true,
                statusCode: 200,
                deletionStatus: 'COMPLETED',
                bookingId: idStr,
                refundId: booking.deletionRefundId || '',
                refundStatus: booking.deletionRefundStatus || '',
                refundAmountPaise: Number(booking.deletionRefundAmountPaise || 0),
                reversalsCreated: 0,
                voidedInvoices: 0,
                message: 'Booking was already deleted and reversed.',
            };
        }

        const isTest =
            booking.isDemoPayment === true ||
            String(booking.recordType || '').toUpperCase() === 'TEST';
        const ledgerMode = isTest ? 'TEST' : 'LIVE';
        const isCash =
            booking.paymentMode === 'Cash' ||
            (booking.paymentMode !== 'Online' && booking.paymentMethod === 'cash_on_delivery');
        const providerId = toId(booking.provider);

        if (!booking.deletionRequestedAt) {
            await Booking.updateOne(
                { _id: booking._id, deletionRequestedAt: null },
                {
                    $set: {
                        deletionRequestedAt: new Date(),
                        deletionReason: cleanReason,
                        deletedBy: actorId,
                    },
                }
            );
        }

        // Best-effort close any open unpaid Razorpay UPI QR order
        const isPaidReal = String(booking.paymentStatus || '').toLowerCase() === 'paid';
        const isPaidTest = isTest && String(booking.demoPaymentStatus || '').toLowerCase() === 'paid';
        if (booking.paymentQrOrderId && booking.paymentQrStatus === 'pending' && !isPaidReal && !isPaidTest) {
            await closeRazorpayQrCode(booking.paymentQrOrderId).catch(() => {});
        }

        // Refund check strictly for captured Razorpay online payments (Test or Live)
        let refundId = String(booking.deletionRefundId || '').trim();
        let refundStatus = String(booking.deletionRefundStatus || '').trim();
        let refundAmountPaise = Math.max(0, Math.round(Number(booking.deletionRefundAmountPaise || 0)));

        const paymentId = String(booking.paymentGatewayPaymentId || '').trim();
        const isCapturedRazorpayOnline =
            !isCash &&
            booking.paymentGateway === 'RAZORPAY' &&
            Boolean(paymentId) &&
            (isTest ? isPaidTest : isPaidReal);

        const capturedPaise = Math.max(
            0,
            Math.round(
                Number(
                    booking.paymentGatewayAmountPaise ||
                        booking.amountPaidPaise ||
                        booking.demoPaymentAmountPaise ||
                        booking.totalPricePaise ||
                        Math.round(Number(booking.totalPrice || 0) * 100)
                )
            )
        );
        const existingRefundedPaise = Math.max(0, Math.round(Number(booking.refundedPaise || 0)));

        if (verifiedRefundOverride && verifiedRefundOverride.refundId) {
            refundId = String(verifiedRefundOverride.refundId).trim();
            refundStatus = String(verifiedRefundOverride.status || 'processed').toLowerCase();
            refundAmountPaise = Math.max(
                0,
                Math.round(Number(verifiedRefundOverride.amountPaise || capturedPaise))
            );
            if (refundStatus === 'failed') {
                await Booking.updateOne(
                    { _id: booking._id },
                    {
                        $set: {
                            deletionStatus: 'REFUND_FAILED',
                            deletionRefundId: refundId,
                            deletionRefundStatus: 'failed',
                            deletionRefundAmountPaise: refundAmountPaise,
                        },
                    }
                );
                const err = new Error('Razorpay refund failed. Booking financial reversal was not finalized.');
                err.statusCode = 502;
                err.code = 'REFUND_FAILED';
                throw err;
            }
            if (refundStatus !== 'processed') {
                await Booking.updateOne(
                    { _id: booking._id },
                    {
                        $set: {
                            deletionStatus: 'REFUND_PENDING',
                            deletionRefundId: refundId,
                            deletionRefundStatus: refundStatus || 'pending',
                            deletionRefundAmountPaise: refundAmountPaise,
                        },
                    }
                );
                return {
                    completed: false,
                    deleted: false,
                    statusCode: 202,
                    deletionStatus: 'REFUND_PENDING',
                    bookingId: idStr,
                    ledgerMode,
                    refundId,
                    refundStatus: refundStatus || 'pending',
                    refundAmountPaise,
                    message: 'Refund is pending verification from Razorpay. Deletion will finalize automatically once processed.',
                };
            }
        } else if (isCapturedRazorpayOnline) {
            if (
                (existingRefundedPaise >= capturedPaise && capturedPaise > 0) ||
                (!isTest && String(booking.paymentStatus || '').toLowerCase() === 'refunded') ||
                (isTest && String(booking.demoPaymentStatus || '').toLowerCase() === 'refunded')
            ) {
                // Already refunded: NEVER refund twice!
                refundStatus = 'processed';
                refundAmountPaise = existingRefundedPaise || capturedPaise;
            } else if (initiateRefund) {
                let existingRefunds = [];
                try {
                    existingRefunds = await fetchGatewayPaymentRefunds(paymentId);
                } catch (gwErr) {
                    await Booking.updateOne(
                        { _id: booking._id },
                        {
                            $set: {
                                deletionStatus: 'REFUND_FAILED',
                                deletionRefundStatus: 'verification_failed',
                            },
                        }
                    );
                    const err = new Error(
                        gwErr?.message || 'Unable to verify existing refunds with Razorpay. Deletion paused safely.'
                    );
                    err.statusCode = 502;
                    err.code = 'REFUND_VERIFICATION_FAILED';
                    throw err;
                }

                const processedRefunds = existingRefunds.filter(
                    (r) => String(r?.status || '').toLowerCase() === 'processed'
                );
                const pendingRefund =
                    existingRefunds.find(
                        (r) =>
                            booking.deletionRefundId &&
                            String(r?.id) === String(booking.deletionRefundId) &&
                            String(r?.status || '').toLowerCase() === 'pending'
                    ) ||
                    existingRefunds.find(
                        (r) => String(r?.status || '').toLowerCase() === 'pending'
                    );
                const processedSumPaise = processedRefunds.reduce(
                    (acc, r) => acc + Math.max(0, Math.round(Number(r?.amount || 0))),
                    0
                );

                if (pendingRefund) {
                    const pId = String(pendingRefund.id || '');
                    const pAmt = Math.max(0, Math.round(Number(pendingRefund.amount || capturedPaise)));
                    await Booking.updateOne(
                        { _id: booking._id },
                        {
                            $set: {
                                deletionStatus: 'REFUND_PENDING',
                                deletionRefundId: pId,
                                deletionRefundStatus: 'pending',
                                deletionRefundAmountPaise: pAmt,
                                deletionReason: cleanReason,
                                deletedBy: actorId,
                            },
                        }
                    );
                    await emitBookingSyncEvents({
                        io,
                        booking,
                        eventName: 'bookingUpdate',
                        extraPayload: { deletionStatus: 'REFUND_PENDING', deletionRefundId: pId },
                    });
                    return {
                        completed: false,
                        deleted: false,
                        statusCode: 202,
                        deletionStatus: 'REFUND_PENDING',
                        bookingId: idStr,
                        ledgerMode,
                        refundId: pId,
                        refundStatus: 'pending',
                        refundAmountPaise: pAmt,
                        message: 'Refund is pending verification from Razorpay. Deletion will finalize automatically once processed.',
                    };
                }

                if (processedSumPaise >= capturedPaise && capturedPaise > 0) {
                    const primary = processedRefunds[processedRefunds.length - 1];
                    refundId = String(primary?.id || refundId || '');
                    refundStatus = 'processed';
                    refundAmountPaise = processedSumPaise;
                } else {
                    const remainingPaise = Math.max(0, capturedPaise - processedSumPaise);
                    let fetchedPayment;
                    try {
                        fetchedPayment = await fetchGatewayPayment(paymentId);
                    } catch (gwErr) {
                        await Booking.updateOne(
                            { _id: booking._id },
                            {
                                $set: {
                                    deletionStatus: 'REFUND_FAILED',
                                    deletionRefundStatus: 'fetch_failed',
                                },
                            }
                        );
                        const err = new Error(
                            gwErr?.message || 'Could not verify payment status with Razorpay before refunding.'
                        );
                        err.statusCode = 502;
                        err.code = 'REFUND_VERIFICATION_FAILED';
                        throw err;
                    }

                    const livePayStatus = String(fetchedPayment?.status || '').toLowerCase();
                    if (livePayStatus === 'refunded') {
                        refundStatus = 'processed';
                        refundAmountPaise =
                            Math.max(0, Math.round(Number(fetchedPayment?.amount_refunded || 0))) ||
                            processedSumPaise ||
                            capturedPaise;
                    } else if (livePayStatus === 'captured' && remainingPaise > 0) {
                        let createdRefund;
                        try {
                            createdRefund = await refundGatewayPayment({
                                paymentId,
                                amountPaise: remainingPaise,
                                receipt: `del-${idStr.slice(-16)}`,
                                notes: {
                                    bookingId: idStr,
                                    serviceOrderId: String(booking.serviceOrderId || ''),
                                    reason: 'admin_booking_deletion',
                                    ledgerMode,
                                },
                            });
                        } catch (rfErr) {
                            await Booking.updateOne(
                                { _id: booking._id },
                                {
                                    $set: {
                                        deletionStatus: 'REFUND_FAILED',
                                        deletionRefundStatus: 'failed',
                                        deletionReason: cleanReason,
                                        deletedBy: actorId,
                                    },
                                }
                            );
                            const err = new Error(
                                rfErr?.message || 'Razorpay refund failed. Booking was NOT deleted.'
                            );
                            err.statusCode = rfErr?.statusCode || 502;
                            err.code = rfErr?.code || 'REFUND_FAILED';
                            throw err;
                        }

                        const createdStatus = String(createdRefund?.status || 'pending').toLowerCase();
                        const createdId = String(createdRefund?.refundId || createdRefund?.id || '');
                        const createdAmt = Math.max(
                            0,
                            Math.round(Number(createdRefund?.amountPaise ?? createdRefund?.amount ?? remainingPaise))
                        );

                        if (createdStatus === 'failed') {
                            await Booking.updateOne(
                                { _id: booking._id },
                                {
                                    $set: {
                                        deletionStatus: 'REFUND_FAILED',
                                        deletionRefundId: createdId,
                                        deletionRefundStatus: 'failed',
                                        deletionRefundAmountPaise: createdAmt,
                                        deletionReason: cleanReason,
                                        deletedBy: actorId,
                                    },
                                }
                            );
                            const err = new Error('Razorpay reported refund failure. Booking was NOT deleted.');
                            err.statusCode = 502;
                            err.code = 'REFUND_FAILED';
                            throw err;
                        }

                        if (createdStatus !== 'processed') {
                            await Booking.updateOne(
                                { _id: booking._id },
                                {
                                    $set: {
                                        deletionStatus: 'REFUND_PENDING',
                                        deletionRefundId: createdId,
                                        deletionRefundStatus: createdStatus,
                                        deletionRefundAmountPaise: createdAmt,
                                        deletionReason: cleanReason,
                                        deletedBy: actorId,
                                    },
                                }
                            );
                            await emitBookingSyncEvents({
                                io,
                                booking,
                                eventName: 'bookingUpdate',
                                extraPayload: { deletionStatus: 'REFUND_PENDING', deletionRefundId: createdId },
                            });
                            return {
                                completed: false,
                                deleted: false,
                                statusCode: 202,
                                deletionStatus: 'REFUND_PENDING',
                                bookingId: idStr,
                                ledgerMode,
                                refundId: createdId,
                                refundStatus: createdStatus,
                                refundAmountPaise: createdAmt,
                                message: 'Refund initiated and pending verification from Razorpay. Deletion will finalize automatically once processed.',
                            };
                        }

                        refundId = createdId;
                        refundStatus = 'processed';
                        refundAmountPaise = processedSumPaise + createdAmt;
                    }
                }
            }
        }

        // Atomic financial cleanup & reversal (serialized per provider + ledgerMode)
        const txKey = `finance:${providerId || 'none'}:${ledgerMode}`;
        const txResult = await runInFinanceTransaction(txKey, async (session) => {
            const fresh = await applySessionOpt(Booking.findById(idStr), session);
            if (!fresh) {
                const err = new Error('Booking not found.');
                err.statusCode = 404;
                err.code = 'BOOKING_NOT_FOUND';
                throw err;
            }
            if (fresh.isDeleted && fresh.deletionStatus === 'COMPLETED') {
                return {
                    alreadyDeleted: true,
                    booking: fresh.toObject ? fresh.toObject() : fresh,
                    reversalsCreated: 0,
                    voidedInvoices: 0,
                    deletedCounts: { messages: 0, reviews: 0, notifications: 0, matchTraces: 0 },
                };
            }

            const now = new Date();
            const allEntries = await applySessionOpt(
                ProviderLedgerEntry.find({ bookingId: fresh._id }),
                session
            ).lean();

            const alreadyReversedIds = new Set();
            for (const e of allEntries) {
                if (e.metadata?.bookingDeleteReversalOf) {
                    alreadyReversedIds.add(String(e.metadata.bookingDeleteReversalOf));
                }
                if (e.metadata?.archiveReversalOf) {
                    alreadyReversedIds.add(String(e.metadata.archiveReversalOf));
                }
            }

            // Hide all existing entries linked to this booking from active UI/lists
            if (allEntries.length > 0) {
                await applySessionOpt(
                    ProviderLedgerEntry.updateMany(
                        { bookingId: fresh._id },
                        { $set: { hiddenFromActive: true } }
                    ),
                    session
                );
            }

            // Reverse ONLY reversible booking buckets (never touch completed WITHDRAWALS_PAID or multi-booking ProviderSettlement)
            const reversalBuckets = new Set([
                'CASH_COLLECTED',
                'ONLINE_COLLECTED',
                'NET_EARNINGS',
                'COMPANY_DUES',
                'ONLINE_PAYOUT',
                'SETTLEMENT_PAID',
            ]);
            let reversalsCreated = 0;

            for (const e of allEntries) {
                if (
                    e.entryType === 'ADMIN_ADJUSTMENT' &&
                    (e.metadata?.bookingDeleteReversalOf || e.metadata?.archiveReversalOf)
                ) {
                    continue;
                }
                if (!reversalBuckets.has(e.bucket)) continue;
                if (alreadyReversedIds.has(String(e._id))) continue;

                const entryMode = normalizeLedgerMode(e.ledgerMode || ledgerMode);
                const prefix = entryMode === 'TEST' ? 'test:' : '';
                const revEventId = `${prefix}booking-delete-reversal:${fresh._id}:${e._id}`;
                const existingRev = await applySessionOpt(
                    ProviderLedgerEntry.findOne({ eventId: revEventId }),
                    session
                ).lean();
                if (existingRev) {
                    if (!existingRev.hiddenFromActive) {
                        await applySessionOpt(
                            ProviderLedgerEntry.updateOne(
                                { _id: existingRev._id },
                                { $set: { hiddenFromActive: true } }
                            ),
                            session
                        );
                    }
                    continue;
                }

                await createWithOptionalSession(
                    ProviderLedgerEntry,
                    {
                        eventId: revEventId,
                        ledgerMode: entryMode,
                        providerId: e.providerId,
                        bookingId: e.bookingId,
                        serviceId: e.serviceId || String(fresh.serviceOrderId || ''),
                        transactionRef: refundId || e.transactionRef || '',
                        gatewayOrderId: e.gatewayOrderId || String(fresh.paymentGatewayOrderId || ''),
                        gatewayPaymentId: e.gatewayPaymentId || String(fresh.paymentGatewayPaymentId || ''),
                        gatewayRefundId: refundId || '',
                        entryType: 'ADMIN_ADJUSTMENT',
                        bucket: e.bucket,
                        direction: e.direction === 'CREDIT' ? 'DEBIT' : 'CREDIT',
                        amountPaise: e.amountPaise,
                        breakdown: Array.isArray(e.breakdown) ? e.breakdown : [],
                        hiddenFromActive: true,
                        notes: `Booking deleted reversal: ${cleanReason.slice(0, 180)}`,
                        createdBy: actorId,
                        metadata: {
                            bookingDeleteReversalOf: String(e._id),
                            reversedEntryType: e.entryType,
                            reversedKind: e.metadata?.kind || '',
                            reversedEventId: e.eventId,
                            refundId: refundId || '',
                            ledgerMode: entryMode,
                        },
                    },
                    session
                );
                reversalsCreated += 1;
            }

            // Void & hide linked Invoice records (preserve immutable financial invoice documents)
            const invoices = await applySessionOpt(
                Invoice.find({ bookingId: fresh._id }),
                session
            );
            let voidedInvoices = 0;
            for (const inv of invoices) {
                inv.hiddenFromActive = true;
                inv.gatewayOrderId = inv.gatewayOrderId || String(fresh.paymentGatewayOrderId || '');
                inv.gatewayPaymentId = inv.gatewayPaymentId || String(fresh.paymentGatewayPaymentId || '');
                if (refundId) inv.gatewayRefundId = refundId;
                if (inv.status !== 'VOID') {
                    inv.status = 'VOID';
                    inv.adjustments = [
                        ...(Array.isArray(inv.adjustments) ? inv.adjustments : []),
                        {
                            type: 'adjustment',
                            amountPaise: refundAmountPaise || Number(inv.totalDuePaise || 0),
                            reason: `Voided on booking deletion: ${cleanReason}`,
                            reference: refundId || fresh.serviceOrderId || idStr,
                            createdAt: now,
                            createdBy: actorId,
                        },
                    ];
                    voidedInvoices += 1;
                }
                if (session && typeof inv.save === 'function') {
                    await inv.save({ session });
                } else if (typeof inv.save === 'function') {
                    await inv.save();
                }
            }

            // Soft-delete & seal booking record
            const beforeStatus = fresh.status;
            const beforePaymentStatus = fresh.paymentStatus;
            fresh.isDeleted = true;
            fresh.isArchived = true;
            fresh.archivedAt = fresh.archivedAt || now;
            fresh.archivedBy = fresh.archivedBy || actorId;
            fresh.archiveReason = fresh.archiveReason || cleanReason;
            fresh.deletionStatus = 'COMPLETED';
            fresh.deletionCompletedAt = now;
            fresh.deletionReason = cleanReason;
            fresh.deletedBy = actorId;
            fresh.activeSlotKey = null;
            fresh.searchPhase = 'CLOSED';
            if (fresh.paymentQrStatus === 'pending') {
                fresh.paymentQrStatus = 'expired';
            }
            if (!['completed', 'delivered', 'cancelled'].includes(fresh.status)) {
                fresh.status = 'cancelled';
                fresh.cancelledAt = fresh.cancelledAt || now;
            }
            if (refundId) {
                fresh.deletionRefundId = refundId;
                fresh.deletionRefundStatus = refundStatus || 'processed';
                fresh.deletionRefundAmountPaise = refundAmountPaise;
            }
            if (refundAmountPaise > 0) {
                fresh.refundedPaise = Math.max(Number(fresh.refundedPaise || 0), refundAmountPaise);
                if (!isTest && fresh.paymentStatus === 'paid') {
                    fresh.paymentStatus = 'refunded';
                }
                if (isTest && fresh.demoPaymentStatus === 'paid') {
                    fresh.demoPaymentStatus = 'refunded';
                }
            }
            fresh.statusHistory = [
                ...(Array.isArray(fresh.statusHistory) ? fresh.statusHistory : []),
                {
                    status: fresh.status,
                    at: now,
                    note: `Deleted by admin with financial cleanup: ${cleanReason.slice(0, 140)}`,
                },
            ];
            if (session) {
                await fresh.save({ session });
            } else {
                await fresh.save();
            }

            // Delete strictly exclusive non-financial docs
            const notifFilter = buildNotificationBookingFilter(idStr);
            const [msgRes, revRes, notifRes, traceRes] = await Promise.all([
                applySessionOpt(BookingMessage.deleteMany({ bookingId: fresh._id }), session),
                applySessionOpt(Review.deleteMany({ bookingId: fresh._id }), session),
                applySessionOpt(Notification.deleteMany(notifFilter), session),
                applySessionOpt(BookingMatchTrace.deleteMany({ bookingId: fresh._id }), session),
            ]);

            await createWithOptionalSession(
                BillingAuditLog,
                {
                    action: 'BOOKING_DELETED_WITH_CLEANUP',
                    entityType: 'BOOKING',
                    entityId: idStr,
                    actorId,
                    actorRole,
                    reason: cleanReason,
                    before: {
                        serviceOrderId: fresh.serviceOrderId || '',
                        status: beforeStatus,
                        paymentStatus: beforePaymentStatus,
                        ledgerMode,
                        gatewayOrderId: fresh.paymentGatewayOrderId || '',
                        gatewayPaymentId: fresh.paymentGatewayPaymentId || '',
                    },
                    after: {
                        isDeleted: true,
                        isArchived: true,
                        deletionStatus: 'COMPLETED',
                        ledgerMode,
                        refundId: refundId || '',
                        refundStatus: refundStatus || '',
                        refundAmountPaise,
                        reversalsCreated,
                        voidedInvoices,
                        deletedMessages: msgRes?.deletedCount || 0,
                        deletedReviews: revRes?.deletedCount || 0,
                        deletedNotifications: notifRes?.deletedCount || 0,
                        deletedMatchTraces: traceRes?.deletedCount || 0,
                    },
                },
                session
            );

            return {
                alreadyDeleted: false,
                booking: fresh.toObject ? fresh.toObject() : fresh,
                reversalsCreated,
                voidedInvoices,
                deletedCounts: {
                    messages: msgRes?.deletedCount || 0,
                    reviews: revRes?.deletedCount || 0,
                    notifications: notifRes?.deletedCount || 0,
                    matchTraces: traceRes?.deletedCount || 0,
                },
            };
        });

        invalidateAllBillingCaches();
        if (txResult.booking?.streamChannelId) {
            await revokeBookingChatAccess(idStr, { cancelled: true }).catch(() => {});
        }
        const providerSummary = providerId
            ? await getProviderFinancialSummary(providerId, { ledgerMode })
            : null;

        await emitBookingSyncEvents({
            io,
            booking: txResult.booking,
            eventName: 'bookingDeleted',
            providerSummary,
            extraPayload: { deleted: true, deletionStatus: 'COMPLETED', ledgerMode },
        });

        return {
            completed: true,
            deleted: true,
            alreadyDeleted: txResult.alreadyDeleted,
            statusCode: 200,
            deletionStatus: 'COMPLETED',
            bookingId: idStr,
            ledgerMode,
            refundId,
            refundStatus,
            refundAmountPaise,
            reversalsCreated: txResult.reversalsCreated,
            voidedInvoices: txResult.voidedInvoices,
            deletedCounts: txResult.deletedCounts,
            providerSummary,
            message: refundId
                ? `Booking deleted, refund ${refundId} verified, and linked financials reversed.`
                : 'Booking deleted and linked records removed from active views.',
        };
    });
};

/**
 * Safely deletes an unpaid/test booking and ALL exclusively owned dependent records
 * inside a single MongoDB transaction. Refuses to delete paid/settled/invoiced bookings.
 * Shared User, Category, Service, ProviderOffering, and catalog records are NEVER deleted.
 */
export const safeDeleteBooking = async ({
    bookingId,
    actorId,
    actorRole,
    reason = 'Admin cleanup of unpaid/test booking',
    allowTestCascade = false,
    io = null,
}) => {
    if (actorRole !== 'admin') {
        const err = new Error('Only authorized admins may delete bookings.');
        err.statusCode = 403;
        err.code = 'ADMIN_REQUIRED';
        throw err;
    }
    const idStr = String(bookingId || '').trim();
    if (!HEX_ID_RE.test(idStr)) {
        const err = new Error('Invalid booking ID.');
        err.statusCode = 400;
        err.code = 'INVALID_BOOKING_ID';
        throw err;
    }

    const txResult = await runInTransaction(async (session) => {
        const booking = await Booking.findById(idStr).session(session);
        if (!booking) {
            const err = new Error('Booking not found.');
            err.statusCode = 404;
            err.code = 'BOOKING_NOT_FOUND';
            throw err;
        }

        const [invoices, ledgerEntries] = await Promise.all([
            Invoice.find({ bookingId: booking._id }).session(session).lean(),
            ProviderLedgerEntry.find({ bookingId: booking._id }).session(session).lean(),
        ]);

        const hasLinkedSettlement = ledgerEntries.some((e) => Boolean(e.settlementId));
        const decision = classifyBookingFinancialStatus({
            booking: booking.toObject(),
            invoices,
            ledgerEntries,
            hasLinkedSettlement,
            allowTestCascade,
        });

        if (!decision.canHardDelete) {
            const err = new Error(
                'This booking has financial, invoice, or ledger records and cannot be hard-deleted. Use Archive with Audit instead.'
            );
            err.statusCode = 409;
            err.code = 'BOOKING_HAS_FINANCIAL_RECORDS';
            err.details = {
                ...decision,
                counts: {
                    invoices: invoices.length,
                    ledgerEntries: ledgerEntries.length,
                },
            };
            throw err;
        }

        const notifFilter = buildNotificationBookingFilter(idStr);
        const [msgRes, revRes, notifRes] = await Promise.all([
            BookingMessage.deleteMany({ bookingId: booking._id }).session(session),
            Review.deleteMany({ bookingId: booking._id }).session(session),
            Notification.deleteMany(notifFilter).session(session),
            BookingMatchTrace.deleteMany({ bookingId: booking._id }).session(session),
        ]);

        let deletedLedger = 0;
        let deletedInvoices = 0;
        if (decision.classification === 'TEST_CASCADE_ALLOWED') {
            const [ledRes, invRes] = await Promise.all([
                ProviderLedgerEntry.deleteMany({ bookingId: booking._id }).session(session),
                Invoice.deleteMany({ bookingId: booking._id }).session(session),
            ]);
            deletedLedger = ledRes.deletedCount || 0;
            deletedInvoices = invRes.deletedCount || 0;
        }

        const bookingSnapshot = {
            _id: booking._id,
            serviceOrderId: booking.serviceOrderId || '',
            user: booking.user,
            customerId: booking.customerId,
            provider: booking.provider,
            notifiedProviders: booking.notifiedProviders || [],
            status: booking.status,
            paymentStatus: booking.paymentStatus,
            recordType: booking.recordType || 'LIVE',
            totalPricePaise: Number(booking.totalPricePaise || Math.round(Number(booking.totalPrice || 0) * 100)),
            streamChannelId: booking.streamChannelId || '',
        };

        await Booking.deleteOne({ _id: booking._id }).session(session);

        await BillingAuditLog.create(
            [
                {
                    action: 'BOOKING_DELETED',
                    entityType: 'BOOKING',
                    entityId: idStr,
                    actorId,
                    actorRole,
                    reason: String(reason || 'Admin booking cleanup').trim().slice(0, 500),
                    before: {
                        serviceOrderId: bookingSnapshot.serviceOrderId,
                        status: bookingSnapshot.status,
                        paymentStatus: bookingSnapshot.paymentStatus,
                        recordType: bookingSnapshot.recordType,
                        totalPricePaise: bookingSnapshot.totalPricePaise,
                    },
                    after: {
                        deletedBooking: true,
                        deletedMessages: msgRes.deletedCount || 0,
                        deletedReviews: revRes.deletedCount || 0,
                        deletedNotifications: notifRes.deletedCount || 0,
                        deletedLedgerEntries: deletedLedger,
                        deletedInvoices,
                    },
                },
            ],
            { session }
        );

        return {
            bookingSnapshot,
            deleted: {
                booking: 1,
                messages: msgRes.deletedCount || 0,
                reviews: revRes.deletedCount || 0,
                notifications: notifRes.deletedCount || 0,
                ledgerEntries: deletedLedger,
                invoices: deletedInvoices,
            },
        };
    });

    // Post-commit side effects ONLY (never run on rolled-back transactions)
    invalidateAllBillingCaches();
    if (txResult.bookingSnapshot.streamChannelId) {
        await revokeBookingChatAccess(idStr, { cancelled: true }).catch(() => {});
    }
    const providerId = toId(txResult.bookingSnapshot.provider);
    const providerSummary = providerId ? await getProviderFinancialSummary(providerId) : null;

    await emitBookingSyncEvents({
        io,
        booking: txResult.bookingSnapshot,
        eventName: 'bookingDeleted',
        providerSummary,
        extraPayload: { deleted: true },
    });

    return {
        message: 'Booking and exclusively owned records deleted safely.',
        deleted: txResult.deleted,
        providerSummary,
    };
};

/**
 * Audited archival workflow for paid, settled, or invoiced bookings.
 * Preserves mandatory accounting records (Invoice, ProviderLedgerEntry, ProviderSettlement),
 * optionally voids the invoice and posts immutable reversing ledger entries.
 */
export const archiveBookingWithAudit = async ({
    bookingId,
    actorId,
    actorRole,
    reason,
    voidInvoice = false,
    reverseLedger = false,
    io = null,
}) => {
    if (actorRole !== 'admin') {
        const err = new Error('Only authorized admins may archive bookings.');
        err.statusCode = 403;
        err.code = 'ADMIN_REQUIRED';
        throw err;
    }
    const cleanReason = String(reason || '').trim();
    if (cleanReason.length < 5) {
        const err = new Error('Provide an audit reason (minimum 5 characters) to archive a booking.');
        err.statusCode = 400;
        err.code = 'REASON_REQUIRED';
        throw err;
    }
    const idStr = String(bookingId || '').trim();
    if (!HEX_ID_RE.test(idStr)) {
        const err = new Error('Invalid booking ID.');
        err.statusCode = 400;
        err.code = 'INVALID_BOOKING_ID';
        throw err;
    }

    const txResult = await runInTransaction(async (session) => {
        const booking = await Booking.findById(idStr).session(session);
        if (!booking) {
            const err = new Error('Booking not found.');
            err.statusCode = 404;
            err.code = 'BOOKING_NOT_FOUND';
            throw err;
        }
        if (booking.isArchived) {
            return { booking: booking.toObject(), alreadyArchived: true, voidedInvoice: false, reversalsCreated: 0 };
        }

        const beforeStatus = booking.status;
        const now = new Date();
        booking.isArchived = true;
        booking.archivedAt = now;
        booking.archivedBy = actorId;
        booking.archiveReason = cleanReason.slice(0, 500);

        if (!['completed', 'delivered', 'cancelled'].includes(booking.status)) {
            booking.status = 'cancelled';
            booking.cancelledAt = booking.cancelledAt || now;
        }
        booking.statusHistory = [
            ...(Array.isArray(booking.statusHistory) ? booking.statusHistory : []),
            { status: booking.status, at: now, note: `Archived by admin: ${cleanReason.slice(0, 120)}` },
        ];
        await booking.save({ session });

        let voidedInvoice = false;
        if (voidInvoice) {
            const inv = await Invoice.findOne({ bookingId: booking._id }).session(session);
            if (inv && inv.status !== 'VOID') {
                inv.status = 'VOID';
                inv.adjustments = [
                    ...(Array.isArray(inv.adjustments) ? inv.adjustments : []),
                    {
                        type: 'adjustment',
                        amountPaise: Number(inv.totalDuePaise || 0),
                        reason: `Voided during booking archival: ${cleanReason}`,
                        reference: booking.serviceOrderId || idStr,
                        createdAt: now,
                        createdBy: actorId,
                    },
                ];
                await inv.save({ session });
                voidedInvoice = true;
            }
        }

        let reversalsCreated = 0;
        if (reverseLedger) {
            const existingEntries = await ProviderLedgerEntry.find({ bookingId: booking._id }).session(session).lean();
            const reversalBuckets = new Set(['CASH_COLLECTED', 'ONLINE_COLLECTED', 'NET_EARNINGS', 'COMPANY_DUES', 'ONLINE_PAYOUT', 'SETTLEMENT_PAID']);
            for (const e of existingEntries) {
                if (e.entryType === 'ADMIN_ADJUSTMENT' && e.metadata?.archiveReversalOf) continue;
                if (!reversalBuckets.has(e.bucket)) continue;
                const revEventId = `archive-reversal:${booking._id}:${e._id}`;
                const alreadyExists = await ProviderLedgerEntry.findOne({ eventId: revEventId }).session(session).lean();
                if (alreadyExists) continue;
                await ProviderLedgerEntry.create(
                    [
                        {
                            eventId: revEventId,
                            ledgerMode: normalizeLedgerMode(e.ledgerMode || 'LIVE'),
                            providerId: e.providerId,
                            bookingId: e.bookingId,
                            serviceId: e.serviceId || '',
                            transactionRef: e.transactionRef || '',
                            gatewayOrderId: e.gatewayOrderId || '',
                            gatewayPaymentId: e.gatewayPaymentId || '',
                            entryType: 'ADMIN_ADJUSTMENT',
                            bucket: e.bucket,
                            direction: e.direction === 'CREDIT' ? 'DEBIT' : 'CREDIT',
                            amountPaise: e.amountPaise,
                            breakdown: Array.isArray(e.breakdown) ? e.breakdown : [],
                            notes: `Archive reversal: ${cleanReason.slice(0, 200)}`,
                            createdBy: actorId,
                            metadata: {
                                archiveReversalOf: String(e._id),
                                reversedEntryType: e.entryType,
                                reversedKind: e.metadata?.kind || '',
                                reversedEventId: e.eventId,
                            },
                        },
                    ],
                    { session }
                );
                reversalsCreated += 1;
            }
        }

        await BillingAuditLog.create(
            [
                {
                    action: 'BOOKING_ARCHIVED',
                    entityType: 'BOOKING',
                    entityId: idStr,
                    actorId,
                    actorRole,
                    reason: cleanReason.slice(0, 500),
                    before: { status: beforeStatus, paymentStatus: booking.paymentStatus, isArchived: false },
                    after: {
                        status: booking.status,
                        isArchived: true,
                        voidedInvoice,
                        reversalsCreated,
                    },
                },
            ],
            { session }
        );

        return {
            booking: booking.toObject(),
            alreadyArchived: false,
            voidedInvoice,
            reversalsCreated,
        };
    });

    invalidateAllBillingCaches();
    await revokeBookingChatAccess(idStr, { cancelled: true }).catch(() => {});
    const providerId = toId(txResult.booking.provider);
    const providerSummary = providerId ? await getProviderFinancialSummary(providerId) : null;

    await emitBookingSyncEvents({
        io,
        booking: txResult.booking,
        eventName: 'bookingArchived',
        providerSummary,
        extraPayload: { isArchived: true },
    });

    return {
        booking: txResult.booking,
        alreadyArchived: txResult.alreadyArchived,
        voidedInvoice: txResult.voidedInvoice,
        reversalsCreated: txResult.reversalsCreated,
        providerSummary,
    };
};

/**
 * Live read-only data integrity report (used by Admin Dashboard & Diagnostics API).
 */
export const getAdminDataIntegrityReport = async () => {
    const [bookings, ledgerEntries, invoices, messages, reviews, notifications, settlements] =
        await Promise.all([
            Booking.find({}).select('_id serviceOrderId provider status paymentStatus ledgerRecordedAt isArchived isDeleted deletionStatus').lean(),
            ProviderLedgerEntry.find({ bookingId: { $ne: null } }).select('_id bookingId serviceId providerId bucket direction amountPaise settlementId').lean(),
            Invoice.find({}).select('_id bookingId serviceId invoiceNumber status paymentStatus totalDuePaise amountPaidPaise').lean(),
            BookingMessage.find({}).select('_id bookingId').lean(),
            Review.find({ bookingId: { $ne: null } }).select('_id bookingId').lean(),
            Notification.find({
                $or: [
                    { relatedEntityType: 'booking' },
                    { link: /\/(bookings|finding|chat|provider-app\/jobs)\/[a-f0-9]{24}/i },
                ],
            }).select('_id relatedEntityType relatedEntityId link').lean(),
            ProviderSettlement.countDocuments({}),
        ]);

    const bookingIds = new Set(bookings.map((b) => toId(b._id)));
    const orphanLedger = ledgerEntries.filter((e) => !bookingIds.has(toId(e.bookingId)));
    const orphanInvoices = invoices.filter((i) => !bookingIds.has(toId(i.bookingId)));
    const orphanMessages = messages.filter((m) => !bookingIds.has(toId(m.bookingId)));
    const orphanReviews = reviews.filter((r) => !bookingIds.has(toId(r.bookingId)));
    const orphanNotifications = notifications.filter((n) => {
        if (n.relatedEntityType === 'booking' && n.relatedEntityId && HEX_ID_RE.test(n.relatedEntityId)) {
            return !bookingIds.has(String(n.relatedEntityId));
        }
        const m = String(n.link || '').match(/\/(?:bookings|finding|chat|provider-app\/jobs)\/([a-f0-9]{24})/i);
        return Boolean(m && !bookingIds.has(m[1]));
    });
    const missingLedgerBookings = bookings.filter(
        (b) => !b.isArchived && !b.isDeleted && ['completed', 'delivered'].includes(b.status) && b.paymentStatus === 'paid' && !b.ledgerRecordedAt
    );
    const deletedWithPendingRefund = bookings.filter(
        (b) => !b.isDeleted && b.deletionStatus === 'REFUND_PENDING'
    );
    const orphanLedgerByMissingRef = await ProviderLedgerEntry.countDocuments({
        bookingId: null,
        settlementId: null,
        withdrawalId: null,
        $or: [
            { gatewayPaymentId: { $nin: ['', null] } },
            { gatewayOrderId: { $nin: ['', null] } },
        ],
    });

    const orphanImpact = aggregateLedgerEntries(orphanLedger);

    return {
        checkedAt: new Date().toISOString(),
        totals: {
            activeBookings: bookings.filter((b) => !b.isArchived && !b.isDeleted).length,
            archivedBookings: bookings.filter((b) => b.isArchived && !b.isDeleted).length,
            deletedBookings: bookings.filter((b) => b.isDeleted).length,
            deletedWithPendingRefund: deletedWithPendingRefund.length,
            settlements,
        },
        orphans: {
            ledgerEntries: orphanLedger.length,
            orphanLedgerByMissingRef,
            invoices: orphanInvoices.length,
            messages: orphanMessages.length,
            reviews: orphanReviews.length,
            notifications: orphanNotifications.length,
            missingLedgerBookings: missingLedgerBookings.length,
        },
        orphanFinancialImpact: {
            cashCollectedPaise: orphanImpact.cashCollectedPaise,
            netEarningsPaise: orphanImpact.netEarningsPaise,
            companyDuesAccruedPaise: orphanImpact.companyDuesAccruedPaise,
            onlinePayoutEarnedPaise: orphanImpact.onlinePayoutEarnedPaise,
        },
        hasOrphans:
            orphanLedger.length > 0 ||
            orphanLedgerByMissingRef > 0 ||
            orphanInvoices.length > 0 ||
            orphanMessages.length > 0 ||
            orphanReviews.length > 0 ||
            orphanNotifications.length > 0,
    };
};
