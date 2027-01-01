import Booking from '../models/Booking.js';
import BookingPaymentRecord from '../models/BookingPaymentRecord.js';
import {
    assertUtrIsGloballyUnique,
    buildUpiQrPayload,
    normalizeUtr,
} from './upiPaymentService.js';
import {
    recordBookingCompletionLedger,
    runInFinanceTransaction,
} from './settlementLedgerService.js';
import { isBookingEligibleForInvoice, issueInvoiceForBooking } from './invoiceService.js';
import { recordBillingAudit } from './billingEngineService.js';

const COMPLETED_STATUSES = new Set(['completed', 'delivered']);
const QR_TTL_SECONDS = 15 * 60;

export const getAuthoritativeBookingAmountPaise = (booking) => {
    if (Number.isFinite(Number(booking?.totalPricePaise)) && Number(booking.totalPricePaise) > 0) {
        return Math.round(Number(booking.totalPricePaise));
    }
    const rupees = Number(booking?.totalPrice || 0);
    return Number.isFinite(rupees) && rupees > 0 ? Math.round(rupees * 100) : 0;
};

/**
 * Generates a booking-specific Direct UPI QR image using the backend `UPI_MERCHANT_VPA`.
 * Fails closed with 503 UPI_NOT_CONFIGURED if `UPI_MERCHANT_VPA` is absent or invalid.
 */
export const buildBookingUpiQr = async ({ booking, amountPaise }) => {
    const safeAmount = Math.round(Number(amountPaise));
    if (!booking?._id || !Number.isSafeInteger(safeAmount) || safeAmount < 100) {
        const err = new Error('Booking payable amount must be at least ₹1.00.');
        err.statusCode = 400;
        err.code = 'INVALID_AMOUNT';
        throw err;
    }
    const ref = String(booking.serviceOrderId || booking._id);
    return buildUpiQrPayload({
        amountPaise: safeAmount,
        reference: ref,
        note: `SkillNear Booking ${ref}`,
        ttlSeconds: QR_TTL_SECONDS,
    });
};

export const extractBookingEarningsBreakdown = (booking, ledgerMode = 'LIVE') => {
    const alloc =
        ledgerMode === 'TEST'
            ? booking?.testLedgerAllocation
            : booking?.ledgerAllocation;
    if (!alloc || typeof alloc !== 'object') return null;
    return {
        ledgerMode,
        grossPaise: Math.max(0, Math.round(Number(alloc.grossPaise || 0))),
        companyChargesPaise: Math.max(0, Math.round(Number(alloc.companyChargesPaise || 0))),
        netEarningsPaise: Math.max(0, Math.round(Number(alloc.netEarningsPaise || 0))),
        priorDueOffsetPaise: Math.max(0, Math.round(Number(alloc.priorDueOffsetPaise || 0))),
        companyPaidPaise: Math.max(0, Math.round(Number(alloc.companyPaidPaise || 0))),
        onlinePayoutCreditedPaise: Math.max(0, Math.round(Number(alloc.onlinePayoutCreditedPaise || 0))),
    };
};

const emitCollectionSync = (io, booking, { paymentReference = '', confirmationSource = '' } = {}) => {
    if (!io || !booking) return;
    const payload = {
        _id: String(booking._id),
        paymentMode: booking.paymentMode,
        paymentMethod: booking.paymentMethod,
        paymentStatus: booking.paymentStatus,
        paymentReference: paymentReference || booking.paymentReference || '',
        upiVpa: booking.upiVpa || '',
        utrNumber: booking.utrNumber || '',
        utrStatus: booking.utrStatus || '',
        utrRejectionReason: booking.utrRejectionReason || '',
        paymentConfirmationSource: confirmationSource || booking.paymentConfirmationSource || '',
    };
    if (booking.user) io.to(String(booking.user)).emit('bookingUpdate', payload);
    if (booking.provider) {
        io.to(String(booking.provider)).emit('bookingUpdate', payload);
        io.to(String(booking.provider)).emit('settlementUpdated', {
            providerId: String(booking.provider),
            ledgerMode: 'LIVE',
        });
    }
};

const serializePaymentRecord = (record) => {
    if (!record) return null;
    return {
        bookingId: String(record.bookingId),
        providerId: String(record.providerId),
        amountPaise: Number(record.amountPaise || 0),
        currency: String(record.currency || 'INR'),
        paymentMode: String(record.paymentMode || 'Online'),
        paymentMethod: String(record.paymentMethod || 'upi'),
        paymentReference: String(record.paymentReference || ''),
        utrNumber: String(record.utrNumber || record.paymentReference || ''),
        confirmationSource: String(record.confirmationSource || ''),
        isSimulated: Boolean(record.isSimulated),
        ledgerMode: String(record.ledgerMode || 'LIVE'),
        confirmedAt: record.confirmedAt ? new Date(record.confirmedAt).toISOString() : null,
        confirmedBy: record.confirmedBy ? String(record.confirmedBy) : null,
    };
};

const assertBookingPayableOnline = (booking) => {
    if (!booking) {
        const err = new Error('Booking not found.');
        err.statusCode = 404;
        err.code = 'BOOKING_NOT_FOUND';
        throw err;
    }
    if (booking.isDeleted || booking.isArchived || (booking.deletionStatus && booking.deletionStatus !== 'NONE')) {
        const err = new Error('This booking is deleted or pending deletion and cannot accept payments.');
        err.statusCode = 409;
        err.code = 'BOOKING_DELETED';
        throw err;
    }
    if (!COMPLETED_STATUSES.has(String(booking.status || '').toLowerCase())) {
        const err = new Error('Complete the service before submitting or verifying online payment.');
        err.statusCode = 409;
        err.code = 'BOOKING_NOT_COMPLETED';
        throw err;
    }
    if (!booking.serviceOtpVerifiedAt) {
        const err = new Error('Service Start PIN must be verified before collecting payment.');
        err.statusCode = 409;
        err.code = 'OTP_REQUIRED';
        throw err;
    }
};

/**
 * Records a submitted UTR against a completed booking while keeping paymentStatus STRICTLY 'pending'.
 * Enforces cross-collection UTR uniqueness (bookings + payment records + settlements).
 * Only an authorized admin can verify the actual bank receipt and mark the booking Paid.
 */
export const submitBookingUtrPayment = async ({
    bookingId,
    utrNumber,
    actorId,
    actorRole = 'provider',
    io = null,
}) => {
    const cleanUtr = normalizeUtr(utrNumber);

    return runInFinanceTransaction(`utr:${cleanUtr}`, async (session) => {
        const query = Booking.findById(bookingId);
        const booking = session ? await query.session(session) : await query;
        assertBookingPayableOnline(booking);

        const isAdmin = actorRole === 'admin';
        const isAssignedProvider =
            Boolean(booking.provider) &&
            String(booking.provider?._id || booking.provider) === String(actorId || '');
        const isCustomerOwner =
            Boolean(booking.user) &&
            String(booking.user?._id || booking.user) === String(actorId || '');
        if (!isAdmin && !isAssignedProvider && !isCustomerOwner) {
            const err = new Error('Not authorized to submit a UTR for this booking.');
            err.statusCode = 403;
            err.code = 'FORBIDDEN_ACTION';
            throw err;
        }

        if (String(booking.paymentStatus || '').toLowerCase() === 'paid') {
            const err = new Error('Payment has already been verified and marked Paid for this booking.');
            err.statusCode = 409;
            err.code = 'ALREADY_PAID';
            throw err;
        }

        // Replaying the same UTR on this exact booking while pending review is idempotent
        if (booking.utrNumber === cleanUtr && booking.utrStatus === 'PENDING_VERIFICATION') {
            return {
                submitted: true,
                alreadySubmitted: true,
                paymentStatus: 'pending',
                utrNumber: cleanUtr,
                utrStatus: 'PENDING_VERIFICATION',
                booking: typeof booking.toObject === 'function' ? booking.toObject() : booking,
            };
        }

        await assertUtrIsGloballyUnique(cleanUtr, {
            excludeBookingId: booking._id,
            session,
        });

        const now = new Date();
        booking.paymentMode = 'Online';
        booking.paymentMethod = 'upi';
        booking.paymentStatus = 'pending';
        booking.paymentGateway = 'DIRECT_UPI';
        booking.utrNumber = cleanUtr;
        booking.utrStatus = 'PENDING_VERIFICATION';
        booking.utrSubmittedAt = now;
        booking.utrSubmittedBy = actorId || null;
        booking.utrRejectionReason = '';
        booking.paymentQrStatus = 'pending';
        booking.utrHistory = [
            ...(Array.isArray(booking.utrHistory) ? booking.utrHistory : []),
            {
                utrNumber: cleanUtr,
                status: 'PENDING_VERIFICATION',
                submittedAt: now,
                submittedBy: actorId || null,
            },
        ];
        booking.statusHistory = [
            ...(Array.isArray(booking.statusHistory) ? booking.statusHistory : []),
            {
                status: booking.status,
                at: now,
                note: `UPI UTR submitted for admin verification (${cleanUtr})`,
            },
        ];

        try {
            if (session) {
                await booking.save({ session });
            } else {
                await booking.save();
            }
        } catch (err) {
            if (err?.code === 11000) {
                const dupErr = new Error(
                    'This UTR / transaction reference has already been submitted or verified for another payment.'
                );
                dupErr.statusCode = 409;
                dupErr.code = 'DUPLICATE_UTR';
                throw dupErr;
            }
            throw err;
        }

        emitCollectionSync(io, booking, {
            confirmationSource: booking.paymentConfirmationSource,
        });

        return {
            submitted: true,
            alreadySubmitted: false,
            paymentStatus: 'pending',
            utrNumber: cleanUtr,
            utrStatus: 'PENDING_VERIFICATION',
            utrSubmittedAt: now.toISOString(),
            booking: typeof booking.toObject === 'function' ? booking.toObject() : booking,
        };
    });
};

/**
 * Admin rejects a submitted booking UTR (e.g. not found in bank statement or amount mismatch).
 * Moves the rejected UTR to history and clears the active unique slot so a corrected UTR can be submitted.
 */
export const adminRejectBookingUtrPayment = async ({
    bookingId,
    actorId,
    actorRole = 'admin',
    reason = '',
    io = null,
}) => {
    if (actorRole !== 'admin') {
        const err = new Error('Only administrators can reject submitted UTR references.');
        err.statusCode = 403;
        err.code = 'FORBIDDEN_ACTION';
        throw err;
    }
    const cleanReason = String(reason || '').trim().slice(0, 300);
    if (cleanReason.length < 5) {
        const err = new Error('Provide a rejection reason (minimum 5 characters).');
        err.statusCode = 400;
        err.code = 'REASON_REQUIRED';
        throw err;
    }

    const booking = await Booking.findById(bookingId);
    if (!booking) {
        const err = new Error('Booking not found.');
        err.statusCode = 404;
        err.code = 'BOOKING_NOT_FOUND';
        throw err;
    }
    if (String(booking.paymentStatus || '').toLowerCase() === 'paid') {
        const err = new Error('This booking payment is already verified and Paid.');
        err.statusCode = 409;
        err.code = 'ALREADY_PAID';
        throw err;
    }
    if (!booking.utrNumber || booking.utrStatus !== 'PENDING_VERIFICATION') {
        const err = new Error('No pending UTR reference was found on this booking.');
        err.statusCode = 409;
        err.code = 'NO_PENDING_UTR';
        throw err;
    }

    const now = new Date();
    const rejectedUtr = booking.utrNumber;
    const history = Array.isArray(booking.utrHistory) ? booking.utrHistory.map((h) => ({ ...(h.toObject ? h.toObject() : h) })) : [];
    const lastIdx = [...history].reverse().findIndex((h) => h.utrNumber === rejectedUtr && h.status === 'PENDING_VERIFICATION');
    if (lastIdx >= 0) {
        const targetIdx = history.length - 1 - lastIdx;
        history[targetIdx].status = 'REJECTED';
        history[targetIdx].reviewedAt = now;
        history[targetIdx].reviewedBy = actorId || null;
        history[targetIdx].reason = cleanReason;
    }

    booking.utrHistory = history;
    booking.utrNumber = '';
    booking.utrStatus = 'REJECTED';
    booking.utrRejectionReason = cleanReason;
    booking.paymentStatus = 'pending';
    booking.statusHistory = [
        ...(Array.isArray(booking.statusHistory) ? booking.statusHistory : []),
        {
            status: booking.status,
            at: now,
            note: `Submitted UPI UTR ${rejectedUtr} rejected by admin: ${cleanReason}`,
        },
    ];
    await booking.save();

    await recordBillingAudit({
        action: 'BOOKING_UTR_REJECTED',
        entityType: 'BOOKING',
        entityId: String(booking._id),
        actorId,
        actorRole: 'admin',
        reason: cleanReason,
        metadata: { rejectedUtr },
    });

    emitCollectionSync(io, booking);

    return {
        rejected: true,
        rejectedUtr,
        utrStatus: 'REJECTED',
        utrRejectionReason: cleanReason,
        booking: typeof booking.toObject === 'function' ? booking.toObject() : booking,
    };
};

/**
 * Single authoritative LIVE online payment finalization service.
 * Strictly requires admin bank-receipt verification (`UPI_ADMIN_VERIFIED`) with a unique UTR
 * and exact authoritative booking amount. Never marks simulated/test transactions as real Paid funds.
 */
export const finalizeBookingOnlinePayment = async ({
    bookingId,
    actorId,
    actorRole = 'admin',
    confirmationSource = 'UPI_ADMIN_VERIFIED',
    verifiedPaymentReference = '',
    verifiedAmountPaise = null,
    paymentMethod = 'upi',
    io = null,
}) => {
    if (confirmationSource !== 'UPI_ADMIN_VERIFIED') {
        const err = new Error('Simulated or gateway payment confirmations are disabled. Use admin-verified Direct UPI.');
        err.statusCode = 403;
        err.code = 'UNSUPPORTED_CONFIRMATION_SOURCE';
        throw err;
    }
    if (actorRole !== 'admin') {
        const err = new Error('Only an authorized administrator can verify a bank UPI receipt and mark a booking Paid.');
        err.statusCode = 403;
        err.code = 'FORBIDDEN_ACTION';
        throw err;
    }

    const booking = await Booking.findById(bookingId);
    assertBookingPayableOnline(booking);

    const amountPaise = getAuthoritativeBookingAmountPaise(booking);
    if (!Number.isSafeInteger(amountPaise) || amountPaise < 100 || amountPaise > 100000000) {
        const err = new Error('Final payable amount must be between ₹1.00 and ₹10,00,000.00.');
        err.statusCode = 400;
        err.code = 'INVALID_AMOUNT';
        throw err;
    }

    // Replay-safe check: existing BookingPaymentRecord wins deterministically.
    const existingRecord = await BookingPaymentRecord.findOne({ bookingId: booking._id }).lean();
    if (existingRecord) {
        const latestBooking = (await Booking.findById(booking._id).lean()) || booking;
        if (latestBooking.paymentStatus === 'paid' && !latestBooking.ledgerRecordedAt) {
            await recordBookingCompletionLedger(latestBooking, actorId, { ledgerMode: 'LIVE' }).catch(() => {});
        }
        const refreshed = (await Booking.findById(booking._id).lean()) || latestBooking;
        return {
            confirmed: true,
            alreadyPaid: true,
            paymentStatusLabel: 'Paid',
            isSimulated: Boolean(existingRecord.isSimulated),
            ledgerMode: existingRecord.ledgerMode || 'LIVE',
            record: serializePaymentRecord(existingRecord),
            earnings: extractBookingEarningsBreakdown(refreshed, existingRecord.ledgerMode || 'LIVE'),
            booking: refreshed,
        };
    }

    if (String(booking.paymentStatus || '').toLowerCase() === 'paid') {
        return {
            confirmed: true,
            alreadyPaid: true,
            paymentStatusLabel: 'Paid',
            isSimulated: false,
            ledgerMode: 'LIVE',
            record: {
                bookingId: String(booking._id),
                providerId: String(booking.provider),
                amountPaise,
                currency: 'INR',
                paymentMode: String(booking.paymentMode || 'Online'),
                paymentMethod: String(booking.paymentMethod || 'upi'),
                paymentReference: String(booking.paymentReference || booking.utrNumber || ''),
                utrNumber: String(booking.utrNumber || booking.paymentReference || ''),
                confirmationSource: String(booking.paymentConfirmationSource || 'UPI_ADMIN_VERIFIED'),
                isSimulated: false,
                ledgerMode: 'LIVE',
                confirmedAt: booking.paymentConfirmedAt ? new Date(booking.paymentConfirmedAt).toISOString() : null,
                confirmedBy: booking.paymentConfirmedBy ? String(booking.paymentConfirmedBy) : null,
            },
            earnings: extractBookingEarningsBreakdown(booking, 'LIVE'),
            booking: typeof booking.toObject === 'function' ? booking.toObject() : booking,
        };
    }

    const cleanUtr = normalizeUtr(verifiedPaymentReference || booking.utrNumber);
    if (
        verifiedAmountPaise !== null &&
        verifiedAmountPaise !== undefined &&
        Math.round(Number(verifiedAmountPaise)) !== amountPaise
    ) {
        const err = new Error(
            `Verified bank receipt amount does not match the booking total of ₹${(amountPaise / 100).toFixed(2)}.`
        );
        err.statusCode = 400;
        err.code = 'PAYMENT_AMOUNT_MISMATCH';
        throw err;
    }

    await assertUtrIsGloballyUnique(cleanUtr, { excludeBookingId: booking._id });

    const now = new Date();
    let record;
    try {
        record = await BookingPaymentRecord.create({
            bookingId: booking._id,
            serviceOrderId: String(booking.serviceOrderId || ''),
            providerId: booking.provider?._id || booking.provider,
            customerId: booking.user?._id || booking.user || null,
            amountPaise,
            currency: 'INR',
            paymentMode: 'Online',
            paymentMethod,
            paymentReference: cleanUtr,
            utrNumber: cleanUtr,
            confirmationSource: 'UPI_ADMIN_VERIFIED',
            isSimulated: false,
            ledgerMode: 'LIVE',
            confirmedAt: now,
            confirmedBy: actorId,
            metadata: {
                upiVpa: booking.upiVpa || '',
                note: 'Direct UPI bank receipt verified by admin',
            },
        });
    } catch (err) {
        if (err?.code === 11000) {
            const winner = await BookingPaymentRecord.findOne({ bookingId: booking._id }).lean();
            if (winner) {
                const winnerBooking = (await Booking.findById(booking._id).lean()) || booking;
                return {
                    confirmed: true,
                    alreadyPaid: true,
                    paymentStatusLabel: 'Paid',
                    isSimulated: Boolean(winner.isSimulated),
                    ledgerMode: winner.ledgerMode || 'LIVE',
                    record: serializePaymentRecord(winner),
                    earnings: extractBookingEarningsBreakdown(winnerBooking, winner.ledgerMode || 'LIVE'),
                    booking: winnerBooking,
                };
            }
            const dupErr = new Error(
                'This UTR / transaction reference has already been used for another verified payment.'
            );
            dupErr.statusCode = 409;
            dupErr.code = 'DUPLICATE_UTR';
            throw dupErr;
        }
        throw err;
    }

    const updatedHistory = Array.isArray(booking.utrHistory)
        ? booking.utrHistory.map((h) => ({ ...(h.toObject ? h.toObject() : h) }))
        : [];
    const lastIdx = [...updatedHistory].reverse().findIndex((h) => h.utrNumber === cleanUtr);
    if (lastIdx >= 0) {
        const idx = updatedHistory.length - 1 - lastIdx;
        updatedHistory[idx].status = 'VERIFIED';
        updatedHistory[idx].reviewedAt = now;
        updatedHistory[idx].reviewedBy = actorId;
    } else {
        updatedHistory.push({
            utrNumber: cleanUtr,
            status: 'VERIFIED',
            submittedAt: booking.utrSubmittedAt || now,
            submittedBy: booking.utrSubmittedBy || actorId,
            reviewedAt: now,
            reviewedBy: actorId,
        });
    }

    const updated = await Booking.findOneAndUpdate(
        {
            _id: booking._id,
            status: { $in: [...COMPLETED_STATUSES] },
            paymentStatus: { $ne: 'paid' },
        },
        {
            $set: {
                status: 'completed',
                paymentMode: 'Online',
                paymentMethod,
                paymentGateway: 'DIRECT_UPI',
                paymentStatus: 'paid',
                amountPaidPaise: amountPaise,
                paymentReference: cleanUtr,
                utrNumber: cleanUtr,
                utrStatus: 'VERIFIED',
                utrRejectionReason: '',
                utrHistory: updatedHistory,
                paymentQrStatus: 'verified',
                paymentConfirmationSource: 'UPI_ADMIN_VERIFIED',
                paymentConfirmedAt: now,
                paymentConfirmedBy: actorId,
            },
            $push: {
                statusHistory: {
                    status: 'completed',
                    at: now,
                    note: `Direct UPI payment verified by admin (UTR: ${cleanUtr}) — booking completed`,
                },
            },
        },
        { new: true }
    );

    const targetBooking = updated || (await Booking.findById(booking._id).lean()) || booking;

    if (updated && isBookingEligibleForInvoice(updated)) {
        await issueInvoiceForBooking(updated).catch((e) =>
            console.error('Live payment invoice issue failed:', e?.message || e)
        );
    }

    await recordBookingCompletionLedger(targetBooking, actorId, { ledgerMode: 'LIVE' }).catch((e) =>
        console.error('Payment finalization ledger write failed:', e?.message || e)
    );

    await recordBillingAudit({
        action: 'BOOKING_UTR_VERIFIED',
        entityType: 'BOOKING',
        entityId: String(booking._id),
        actorId,
        actorRole: 'admin',
        reason: `Verified bank receipt for Direct UPI UTR ${cleanUtr}`,
        after: {
            utrNumber: cleanUtr,
            amountPaise,
            ledgerMode: 'LIVE',
            paymentStatus: 'paid',
        },
    });

    const finalBooking = (await Booking.findById(booking._id).lean()) || targetBooking;

    emitCollectionSync(io, finalBooking, {
        paymentReference: cleanUtr,
        confirmationSource: 'UPI_ADMIN_VERIFIED',
    });

    return {
        confirmed: true,
        alreadyPaid: !updated,
        paymentStatusLabel: 'Paid',
        isSimulated: false,
        ledgerMode: 'LIVE',
        record: serializePaymentRecord(record),
        earnings: extractBookingEarningsBreakdown(finalBooking, 'LIVE'),
        booking: finalBooking,
    };
};
