import QRCode from 'qrcode';
import Booking from '../models/Booking.js';
import BookingPaymentRecord from '../models/BookingPaymentRecord.js';
import ProviderSettlement from '../models/ProviderSettlement.js';

export const UPI_QR_TTL_SECONDS = 15 * 60;
const UPI_VPA_RE = /^[a-zA-Z0-9._-]{2,256}@[a-zA-Z]{2,64}$/;
const UTR_RE = /^[A-Z0-9]{6,35}$/;

/**
 * Authoritative Direct UPI configuration loaded strictly from backend env vars.
 * Never falls back to a hardcoded or random UPI ID.
 */
export const getUpiConfig = () => {
    const merchantVpa = String(process.env.UPI_MERCHANT_VPA || '').trim();
    const merchantName = String(process.env.UPI_MERCHANT_NAME || 'SkillNear').trim() || 'SkillNear';
    const configured = Boolean(merchantVpa) && UPI_VPA_RE.test(merchantVpa);
    return {
        merchantVpa: configured ? merchantVpa : '',
        rawConfigured: Boolean(merchantVpa),
        merchantName,
        configured,
        invalidFormat: Boolean(merchantVpa) && !UPI_VPA_RE.test(merchantVpa),
    };
};

export const requireUpiConfig = () => {
    const cfg = getUpiConfig();
    if (!cfg.configured) {
        const err = new Error(
            cfg.invalidFormat
                ? 'Company UPI ID (UPI_MERCHANT_VPA) is invalid. Configure a valid UPI ID (e.g. name@bank) in backend environment variables.'
                : 'Company UPI ID (UPI_MERCHANT_VPA) is not configured on this server. Set UPI_MERCHANT_VPA in backend environment variables before accepting online UPI transfers.'
        );
        err.statusCode = 503;
        err.code = 'UPI_NOT_CONFIGURED';
        throw err;
    }
    return cfg;
};

/**
 * Public non-secret Direct UPI status exposed to client/admin apps.
 * The company merchant VPA is intentionally public so payers can verify the recipient.
 */
export const getUpiPublicStatus = () => {
    const cfg = getUpiConfig();
    return {
        gateway: 'DIRECT_UPI',
        configured: cfg.configured,
        merchantVpa: cfg.configured ? cfg.merchantVpa : '',
        merchantName: cfg.merchantName,
        invalidFormat: cfg.invalidFormat,
        mode: 'LIVE',
        isTestMode: false,
        realMoney: true,
        qrSupported: cfg.configured,
    };
};

/**
 * Validates and normalizes an Indian UPI/IMPS/NEFT/RTGS UTR / RRN reference number.
 */
export const normalizeUtr = (raw) => {
    const cleaned = String(raw || '').trim().toUpperCase();
    if (!cleaned) {
        const err = new Error('Enter the UPI transaction reference (UTR / RRN) number.');
        err.statusCode = 400;
        err.code = 'INVALID_UTR';
        throw err;
    }
    if (!UTR_RE.test(cleaned)) {
        const err = new Error('Enter a valid UTR / RRN (6 to 35 letters or digits, no spaces or symbols).');
        err.statusCode = 400;
        err.code = 'INVALID_UTR';
        throw err;
    }
    return cleaned;
};

/**
 * Generates a fixed-amount UPI QR code (data URL PNG) pointing strictly to `UPI_MERCHANT_VPA`.
 * Fails closed with 503 UPI_NOT_CONFIGURED if `UPI_MERCHANT_VPA` is missing or invalid.
 */
export const buildUpiQrPayload = async ({
    amountPaise,
    reference,
    note = '',
    ttlSeconds = UPI_QR_TTL_SECONDS,
}) => {
    const cfg = requireUpiConfig();
    const safeAmount = Math.round(Number(amountPaise));
    if (!Number.isSafeInteger(safeAmount) || safeAmount < 100 || safeAmount > 100000000) {
        const err = new Error('UPI payable amount must be between ₹1.00 and ₹10,00,000.00.');
        err.statusCode = 400;
        err.code = 'INVALID_AMOUNT';
        throw err;
    }
    const cleanRef = String(reference || '').trim().slice(0, 35);
    if (!cleanRef) {
        const err = new Error('Payment reference is required to generate a UPI QR code.');
        err.statusCode = 400;
        err.code = 'INVALID_REFERENCE';
        throw err;
    }
    const cleanNote = String(note || `SkillNear ${cleanRef}`).trim().slice(0, 80);
    const amountStr = (safeAmount / 100).toFixed(2);
    const upiUri =
        `upi://pay?pa=${encodeURIComponent(cfg.merchantVpa)}` +
        `&pn=${encodeURIComponent(cfg.merchantName)}` +
        `&am=${encodeURIComponent(amountStr)}` +
        `&cu=INR` +
        `&tr=${encodeURIComponent(cleanRef)}` +
        `&tn=${encodeURIComponent(cleanNote)}`;

    const imageUrl = await QRCode.toDataURL(upiUri, {
        width: 240,
        margin: 1,
        errorCorrectionLevel: 'M',
    });
    const expiresAt = new Date(Date.now() + Math.max(60, Number(ttlSeconds || UPI_QR_TTL_SECONDS)) * 1000);
    return {
        orderId: `upi-${cleanRef}`.slice(0, 64),
        ref: cleanRef,
        upiVpa: cfg.merchantVpa,
        payeeName: cfg.merchantName,
        upiUri,
        amountPaise: safeAmount,
        currency: 'INR',
        expiresAt,
        imageUrl,
        isTestMode: false,
        realMoney: true,
        label: 'Direct UPI QR Payment',
    };
};

const applySessionOpt = (query, session) =>
    session && query && typeof query.session === 'function' ? query.session(session) : query;

/**
 * Prevents the same UTR from ever being claimed by two bookings, two settlements,
 * or across a booking and a settlement (both pending review and already verified).
 */
export const assertUtrIsGloballyUnique = async (
    utrNumber,
    { excludeBookingId = null, excludeSettlementId = null, session = null } = {}
) => {
    const cleanUtr = normalizeUtr(utrNumber);

    const bookingFilter = {
        utrNumber: cleanUtr,
        utrStatus: { $in: ['PENDING_VERIFICATION', 'VERIFIED'] },
        ...(excludeBookingId ? { _id: { $ne: excludeBookingId } } : {}),
    };
    const recordFilter = {
        $or: [{ utrNumber: cleanUtr }, { paymentReference: cleanUtr }],
        ...(excludeBookingId ? { bookingId: { $ne: excludeBookingId } } : {}),
    };
    const settlementFilter = {
        $or: [
            { utrNumber: cleanUtr, utrStatus: { $in: ['PENDING_VERIFICATION', 'VERIFIED'] } },
            { gatewayPaymentId: cleanUtr, status: 'PAID' },
        ],
        ...(excludeSettlementId ? { _id: { $ne: excludeSettlementId } } : {}),
    };

    const [dupBooking, dupRecord, dupSettlement] = await Promise.all([
        applySessionOpt(Booking.findOne(bookingFilter).select('_id serviceOrderId'), session).lean(),
        applySessionOpt(BookingPaymentRecord.findOne(recordFilter).select('_id bookingId'), session).lean(),
        applySessionOpt(ProviderSettlement.findOne(settlementFilter).select('_id settlementNumber'), session).lean(),
    ]);

    if (dupBooking || dupRecord || dupSettlement) {
        const err = new Error(
            'This UTR / transaction reference has already been submitted or verified for another payment.'
        );
        err.statusCode = 409;
        err.code = 'DUPLICATE_UTR';
        throw err;
    }
    return cleanUtr;
};
