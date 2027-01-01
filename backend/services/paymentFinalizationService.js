import crypto from 'node:crypto';
import QRCode from 'qrcode';
import Booking from '../models/Booking.js';
import BookingPaymentRecord from '../models/BookingPaymentRecord.js';
import { recordBookingCompletionLedger } from './settlementLedgerService.js';
import { isBookingEligibleForInvoice, issueInvoiceForBooking } from './invoiceService.js';

const COMPLETED_STATUSES = new Set(['completed', 'delivered']);
const QR_TTL_SECONDS = 15 * 60;

/**
 * Generates an unpredictable, cryptographically random payment reference.
 */
export const generatePaymentReference = (prefix = 'SIM') =>
    `${String(prefix || 'SIM').toUpperCase()}-${crypto.randomUUID()}`;

/**
 * Simulated online payment confirmation is strictly allowed only outside production.
 * An internally generated reference is NOT proof of real funds and never credits LIVE balances.
 */
export const isSimulatedCollectionEnabled = () => {
    if (String(process.env.NODE_ENV || '').trim().toLowerCase() === 'production') {
        return false;
    }
    const flag = String(process.env.ALLOW_SIMULATED_DEV_COLLECTION ?? 'true')
        .trim()
        .toLowerCase();
    return flag !== 'false' && flag !== '0';
};

export const getAuthoritativeBookingAmountPaise = (booking) => {
    if (Number.isFinite(Number(booking?.totalPricePaise)) && Number(booking.totalPricePaise) > 0) {
        return Math.round(Number(booking.totalPricePaise));
    }
    const rupees = Number(booking?.totalPrice || 0);
    return Number.isFinite(rupees) && rupees > 0 ? Math.round(rupees * 100) : 0;
};

/**
 * Generates a booking-specific UPI QR image (data URL) using the installed `qrcode` library.
 * Used for the simplified provider Online collection view without opening Razorpay Checkout.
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
    const vpa = String(process.env.UPI_MERCHANT_VPA || 'skillnear-dev@upi').trim();
    const payeeName = String(process.env.UPI_MERCHANT_NAME || 'SkillNear').trim();
    const amountStr = (safeAmount / 100).toFixed(2);
    const upiUri =
        `upi://pay?pa=${encodeURIComponent(vpa)}` +
        `&pn=${encodeURIComponent(payeeName)}` +
        `&am=${encodeURIComponent(amountStr)}` +
        `&cu=INR` +
        `&tr=${encodeURIComponent(ref)}` +
        `&tn=${encodeURIComponent(`SkillNear Booking ${ref}`)}`;

    const imageUrl = await QRCode.toDataURL(upiUri, {
        width: 240,
        margin: 1,
        errorCorrectionLevel: 'M',
    });
    const expiresAt = new Date(Date.now() + QR_TTL_SECONDS * 1000);
    return {
        orderId: `upi-${String(booking._id)}-${ref}`.slice(0, 64),
        ref,
        amountPaise: safeAmount,
        currency: 'INR',
        expiresAt,
        imageUrl,
        isTestMode: isSimulatedCollectionEnabled(),
        realMoney: false,
        label: 'Development UPI QR (Simulated)',
    };
};

export const extractBookingEarningsBreakdown = (booking, ledgerMode = 'TEST') => {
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

const emitCollectionSync = (io, booking, { ledgerMode, paymentReference, confirmationSource, isSimulated }) => {
    if (!io || !booking) return;
    const payload = {
        _id: String(booking._id),
        paymentMode: booking.paymentMode,
        paymentMethod: booking.paymentMethod,
        paymentStatus: booking.paymentStatus,
        paymentReference: isSimulated ? '' : paymentReference,
        isDemoPayment: isSimulated,
        demoPaymentStatus: isSimulated ? 'paid' : booking.demoPaymentStatus || '',
        demoPaymentReceiptId: isSimulated ? paymentReference : booking.demoPaymentReceiptId || '',
        paymentConfirmationSource: confirmationSource,
    };
    if (booking.user) io.to(String(booking.user)).emit('bookingUpdate', payload);
    if (booking.provider) {
        io.to(String(booking.provider)).emit('bookingUpdate', payload);
        io.to(String(booking.provider)).emit('settlementUpdated', {
            providerId: String(booking.provider),
            ledgerMode,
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
        confirmationSource: String(record.confirmationSource || ''),
        isSimulated: Boolean(record.isSimulated),
        ledgerMode: String(record.ledgerMode || 'TEST'),
        confirmedAt: record.confirmedAt ? new Date(record.confirmedAt).toISOString() : null,
        confirmedBy: record.confirmedBy ? String(record.confirmedBy) : null,
    };
};

/**
 * Single authoritative online payment finalization service.
 *
 * Swapping `confirmationSource` from `'SIMULATED_DEV_QR_COLLECTED'` (dev) to
 * `'RAZORPAY_VERIFIED'` or `'BANK_VERIFIED'` (future live bank/gateway webhook)
 * reuses the exact same database uniqueness, atomic booking update, ledger write,
 * and UI response contract without altering any frontend screen or accounting rule.
 */
export const finalizeBookingOnlinePayment = async ({
    bookingId,
    actorId,
    actorRole = 'provider',
    confirmationSource = 'SIMULATED_DEV_QR_COLLECTED',
    verifiedPaymentReference = '',
    verifiedAmountPaise = null,
    paymentMethod = 'upi',
    io = null,
}) => {
    const booking = await Booking.findById(bookingId);
    if (!booking) {
        const err = new Error('Booking not found.');
        err.statusCode = 404;
        err.code = 'BOOKING_NOT_FOUND';
        throw err;
    }

    const isAdmin = actorRole === 'admin';
    const isAssignedProvider =
        Boolean(booking.provider) &&
        String(booking.provider?._id || booking.provider) === String(actorId || '');
    if (!isAdmin && !isAssignedProvider) {
        const err = new Error('Only the assigned provider or an admin can mark online payment collected.');
        err.statusCode = 403;
        err.code = 'FORBIDDEN_ACTION';
        throw err;
    }
    if (booking.isDeleted || booking.isArchived || (booking.deletionStatus && booking.deletionStatus !== 'NONE')) {
        const err = new Error('This booking is deleted or pending deletion and cannot accept payments.');
        err.statusCode = 409;
        err.code = 'BOOKING_DELETED';
        throw err;
    }
    if (!COMPLETED_STATUSES.has(String(booking.status || '').toLowerCase())) {
        const err = new Error('Complete the service before marking payment collected.');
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

    const isSimulated = confirmationSource === 'SIMULATED_DEV_QR_COLLECTED';
    if (isSimulated && !isSimulatedCollectionEnabled()) {
        const err = new Error('Simulated payment confirmation is disabled in production.');
        err.statusCode = 403;
        err.code = 'SIMULATED_COLLECTION_DISABLED';
        throw err;
    }

    const amountPaise = getAuthoritativeBookingAmountPaise(booking);
    if (!Number.isSafeInteger(amountPaise) || amountPaise < 100 || amountPaise > 100000000) {
        const err = new Error('Final payable amount must be between ₹1.00 and ₹10,00,000.00.');
        err.statusCode = 400;
        err.code = 'INVALID_AMOUNT';
        throw err;
    }

    if (!isSimulated) {
        if (!String(verifiedPaymentReference || '').trim()) {
            const err = new Error('Verified gateway payment reference is required for live finalization.');
            err.statusCode = 400;
            err.code = 'VERIFIED_REFERENCE_REQUIRED';
            throw err;
        }
        if (Math.round(Number(verifiedAmountPaise)) !== amountPaise) {
            const err = new Error('Verified payment amount does not match booking total.');
            err.statusCode = 400;
            err.code = 'PAYMENT_AMOUNT_MISMATCH';
            throw err;
        }
    }

    const ledgerMode = isSimulated ? 'TEST' : 'LIVE';

    // Replay-safe check: existing BookingPaymentRecord wins deterministically.
    const existingRecord = await BookingPaymentRecord.findOne({ bookingId: booking._id }).lean();
    if (existingRecord) {
        const recMode = existingRecord.ledgerMode || ledgerMode;
        const latestBooking = (await Booking.findById(booking._id).lean()) || booking;
        // Repair ledger idempotently in case a prior request stopped right after record insert
        if (
            (recMode === 'TEST' && latestBooking.demoPaymentStatus === 'paid' && !latestBooking.testLedgerRecordedAt) ||
            (recMode === 'LIVE' && latestBooking.paymentStatus === 'paid' && !latestBooking.ledgerRecordedAt)
        ) {
            await recordBookingCompletionLedger(latestBooking, actorId, { ledgerMode: recMode }).catch(() => {});
        }
        const refreshed = (await Booking.findById(booking._id).lean()) || latestBooking;
        return {
            confirmed: true,
            alreadyPaid: true,
            paymentStatusLabel: 'Paid',
            isSimulated: Boolean(existingRecord.isSimulated),
            ledgerMode: recMode,
            record: serializePaymentRecord(existingRecord),
            earnings: extractBookingEarningsBreakdown(refreshed, recMode),
            booking: refreshed,
        };
    }

    // Legacy already-paid guard (e.g. paid before BookingPaymentRecord existed)
    const isAlreadyRealPaid = String(booking.paymentStatus || '').toLowerCase() === 'paid';
    const isAlreadyTestPaid =
        booking.isDemoPayment === true && String(booking.demoPaymentStatus || '').toLowerCase() === 'paid';
    if (isAlreadyRealPaid || (isSimulated && isAlreadyTestPaid)) {
        const existingMode = isAlreadyRealPaid ? 'LIVE' : 'TEST';
        const existingRef = isAlreadyRealPaid
            ? String(booking.paymentReference || '')
            : String(booking.demoPaymentReceiptId || '');
        return {
            confirmed: true,
            alreadyPaid: true,
            paymentStatusLabel: 'Paid',
            isSimulated: !isAlreadyRealPaid,
            ledgerMode: existingMode,
            record: {
                bookingId: String(booking._id),
                providerId: String(booking.provider),
                amountPaise,
                currency: 'INR',
                paymentMode: String(booking.paymentMode || 'Online'),
                paymentMethod: String(booking.paymentMethod || 'upi'),
                paymentReference: existingRef,
                confirmationSource: String(booking.paymentConfirmationSource || (isAlreadyRealPaid ? 'RAZORPAY_VERIFIED' : 'SIMULATED_DEV_QR_COLLECTED')),
                isSimulated: !isAlreadyRealPaid,
                ledgerMode: existingMode,
                confirmedAt: booking.paymentConfirmedAt ? new Date(booking.paymentConfirmedAt).toISOString() : null,
                confirmedBy: booking.paymentConfirmedBy ? String(booking.paymentConfirmedBy) : null,
            },
            earnings: extractBookingEarningsBreakdown(booking, existingMode),
            booking: typeof booking.toObject === 'function' ? booking.toObject() : booking,
        };
    }

    const now = new Date();
    const paymentReference = isSimulated
        ? generatePaymentReference('SIM')
        : String(verifiedPaymentReference).trim();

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
            paymentReference,
            confirmationSource,
            isSimulated,
            ledgerMode,
            confirmedAt: now,
            confirmedBy: actorId,
            metadata: {
                note: isSimulated
                    ? 'Development simulated confirmation — not proof of real funds'
                    : 'Verified external payment confirmation',
            },
        });
    } catch (err) {
        if (err?.code === 11000) {
            const winner = await BookingPaymentRecord.findOne({ bookingId: booking._id }).lean();
            const winnerBooking = (await Booking.findById(booking._id).lean()) || booking;
            const winMode = winner?.ledgerMode || ledgerMode;
            return {
                confirmed: true,
                alreadyPaid: true,
                paymentStatusLabel: 'Paid',
                isSimulated: Boolean(winner?.isSimulated ?? isSimulated),
                ledgerMode: winMode,
                record: serializePaymentRecord(winner),
                earnings: extractBookingEarningsBreakdown(winnerBooking, winMode),
                booking: winnerBooking,
            };
        }
        throw err;
    }

    const updateFilter = isSimulated
        ? {
              _id: booking._id,
              status: { $in: [...COMPLETED_STATUSES] },
              paymentStatus: { $ne: 'paid' },
              demoPaymentStatus: { $ne: 'paid' },
          }
        : {
              _id: booking._id,
              status: { $in: [...COMPLETED_STATUSES] },
              paymentStatus: { $ne: 'paid' },
          };

    const updateSet = isSimulated
        ? {
              paymentMode: 'Online',
              paymentMethod,
              // NEVER set live paymentStatus='paid' for simulated confirmations!
              paymentStatus: 'pending',
              isDemoPayment: true,
              recordType: 'TEST',
              demoPaymentStatus: 'paid',
              demoPaymentReceiptId: paymentReference,
              demoPaymentAmountPaise: amountPaise,
              demoPaymentMethod: paymentMethod,
              paymentQrStatus: 'verified',
              paymentConfirmationSource: confirmationSource,
              paymentConfirmedAt: now,
              paymentConfirmedBy: actorId,
          }
        : {
              paymentMode: 'Online',
              paymentMethod,
              paymentStatus: 'paid',
              amountPaidPaise: amountPaise,
              paymentReference,
              paymentQrStatus: 'verified',
              paymentConfirmationSource: confirmationSource,
              paymentConfirmedAt: now,
              paymentConfirmedBy: actorId,
          };

    const updated = await Booking.findOneAndUpdate(
        updateFilter,
        {
            $set: updateSet,
            $push: {
                statusHistory: {
                    status: booking.status,
                    at: now,
                    note: isSimulated
                        ? `Online payment marked collected in dev mode (${paymentReference})`
                        : `Online payment verified (${paymentReference})`,
                },
            },
        },
        { new: true }
    );

    const targetBooking = updated || (await Booking.findById(booking._id).lean()) || booking;

    if (!isSimulated && updated && isBookingEligibleForInvoice(updated)) {
        await issueInvoiceForBooking(updated).catch((e) =>
            console.error('Live payment invoice issue failed:', e?.message || e)
        );
    }

    await recordBookingCompletionLedger(targetBooking, actorId, { ledgerMode }).catch((e) =>
        console.error('Payment finalization ledger write failed:', e?.message || e)
    );

    const finalBooking = (await Booking.findById(booking._id).lean()) || targetBooking;

    emitCollectionSync(io, finalBooking, {
        ledgerMode,
        paymentReference,
        confirmationSource,
        isSimulated,
    });

    return {
        confirmed: true,
        alreadyPaid: !updated,
        paymentStatusLabel: 'Paid',
        isSimulated,
        ledgerMode,
        record: serializePaymentRecord(record),
        earnings: extractBookingEarningsBreakdown(finalBooking, ledgerMode),
        booking: finalBooking,
    };
};
