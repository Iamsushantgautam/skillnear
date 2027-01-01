import crypto from 'node:crypto';
import Razorpay from 'razorpay';

let cachedClient = null;
let cachedClientKey = '';
let clientOverrideForTests = null;

export const setRazorpayClientOverride = (overrideClient = null) => {
    clientOverrideForTests = overrideClient;
};

export const getRazorpayConfig = () => {
    const keyId = String(process.env.RAZORPAY_KEY_ID || '').trim();
    const keySecret = String(process.env.RAZORPAY_KEY_SECRET || '').trim();
    const webhookSecret = String(process.env.RAZORPAY_WEBHOOK_SECRET || '').trim();
    const configured = Boolean(keyId && keySecret);
    const isTestMode = configured && keyId.startsWith('rzp_test_');
    const isLiveMode = configured && keyId.startsWith('rzp_live_');
    const mode = !configured ? 'UNCONFIGURED' : isTestMode ? 'TEST' : isLiveMode ? 'LIVE' : 'TEST';
    const qrEnabled = configured && String(process.env.RAZORPAY_QR_ENABLED || '').toLowerCase() === 'true';

    return {
        keyId,
        keySecret,
        webhookSecret,
        configured,
        isTestMode: configured && mode === 'TEST',
        isLiveMode: configured && mode === 'LIVE',
        mode,
        qrEnabled,
    };
};

export const isRazorpayQrEnabled = () => getRazorpayConfig().qrEnabled;

export const getRazorpayClient = () => {
    if (clientOverrideForTests) return clientOverrideForTests;
    const cfg = getRazorpayConfig();
    if (!cfg.configured) {
        const err = new Error(
            'Razorpay credentials are not configured on this server. Set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in backend environment variables.'
        );
        err.statusCode = 503;
        err.code = 'GATEWAY_NOT_CONFIGURED';
        throw err;
    }
    const cacheKey = `${cfg.keyId}:${cfg.keySecret}`;
    if (!cachedClient || cachedClientKey !== cacheKey) {
        cachedClient = new Razorpay({
            key_id: cfg.keyId,
            key_secret: cfg.keySecret,
        });
        cachedClientKey = cacheKey;
    }
    return cachedClient;
};

export const getGatewayPublicStatus = () => {
    const cfg = getRazorpayConfig();
    if (!cfg.configured) {
        return {
            gateway: 'NONE',
            configured: false,
            mode: 'UNCONFIGURED',
            isTestMode: false,
            realMoney: false,
            keyId: '',
            webhookConfigured: false,
            qrSupported: false,
        };
    }
    return {
        gateway: 'RAZORPAY',
        configured: true,
        mode: cfg.mode,
        isTestMode: cfg.isTestMode,
        realMoney: cfg.isLiveMode,
        keyId: cfg.keyId, // Publishable key only — secret never leaves backend
        webhookConfigured: Boolean(cfg.webhookSecret),
        qrSupported: cfg.qrEnabled,
    };
};

export const computeHmacSha256Hex = (payload, secret) =>
    crypto.createHmac('sha256', String(secret)).update(String(payload)).digest('hex');

export const safeTimingCompareHex = (a, b) => {
    const sa = String(a || '').trim();
    const sb = String(b || '').trim();
    if (!sa || !sb || sa.length !== sb.length) return false;
    try {
        return crypto.timingSafeEqual(Buffer.from(sa, 'utf8'), Buffer.from(sb, 'utf8'));
    } catch {
        return false;
    }
};

export const verifyRazorpayPaymentSignature = ({ orderId, paymentId, signature, secretOverride }) => {
    const secret = secretOverride || getRazorpayConfig().keySecret;
    if (!secret || !orderId || !paymentId || !signature) return false;
    const expected = computeHmacSha256Hex(`${orderId}|${paymentId}`, secret);
    return safeTimingCompareHex(expected, signature);
};

export const verifyRazorpayWebhookSignature = ({ rawBody, signature, secretOverride }) => {
    const secret = secretOverride || getRazorpayConfig().webhookSecret;
    if (!secret || !rawBody || !signature) return false;
    const expected = computeHmacSha256Hex(rawBody, secret);
    return safeTimingCompareHex(expected, signature);
};

const normalizeSdkError = (err, fallbackCode, fallbackMessage) => {
    const desc =
        err?.error?.description ||
        err?.description ||
        err?.message ||
        fallbackMessage;
    const httpStatus = Number(err?.statusCode || err?.status || 502);
    const out = new Error(String(desc || fallbackMessage));
    out.statusCode = httpStatus >= 400 && httpStatus < 600 ? httpStatus : 502;
    out.code = err?.code || fallbackCode;
    return out;
};

/**
 * Creates an official Razorpay order via the Razorpay Node.js SDK.
 * Fails closed with 503 GATEWAY_NOT_CONFIGURED when credentials are absent or mode mismatches.
 */
export const createGatewayOrder = async ({
    amountPaise,
    currency = 'INR',
    receipt,
    notes = {},
    ledgerMode = '',
}) => {
    const safeAmount = Math.round(Number(amountPaise));
    if (!Number.isFinite(safeAmount) || safeAmount < 100) {
        const err = new Error('Payment amount must be at least ₹1.00.');
        err.statusCode = 400;
        err.code = 'INVALID_AMOUNT';
        throw err;
    }

    const cfg = getRazorpayConfig();
    if (!cfg.configured) {
        const err = new Error(
            'Razorpay credentials are not configured on this server. Set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in backend environment variables.'
        );
        err.statusCode = 503;
        err.code = 'GATEWAY_NOT_CONFIGURED';
        throw err;
    }

    const requestedMode = String(ledgerMode || '').trim().toUpperCase();
    if (requestedMode === 'LIVE' && !cfg.isLiveMode) {
        const err = new Error(
            'Live Razorpay credentials (rzp_live_*) are not configured. Switch to Test Mode to use your official Razorpay Test keys.'
        );
        err.statusCode = 503;
        err.code = 'LIVE_GATEWAY_NOT_CONFIGURED';
        throw err;
    }
    if (requestedMode === 'TEST' && !cfg.isTestMode) {
        const err = new Error(
            'Official Razorpay Test credentials (rzp_test_*) are required for Test Mode orders.'
        );
        err.statusCode = 503;
        err.code = 'TEST_GATEWAY_NOT_CONFIGURED';
        throw err;
    }

    const client = getRazorpayClient();
    const safeNotes = {};
    for (const [k, v] of Object.entries(notes || {})) {
        if (v !== undefined && v !== null && String(v).trim() !== '') {
            safeNotes[String(k).slice(0, 40)] = String(v).slice(0, 250);
        }
    }
    safeNotes.razorpayMode = cfg.mode;

    try {
        const order = await client.orders.create({
            amount: safeAmount,
            currency: String(currency || 'INR').toUpperCase(),
            receipt: String(receipt || '').slice(0, 40),
            notes: safeNotes,
        });
        return {
            gateway: 'RAZORPAY',
            gatewayOrderId: String(order.id),
            keyId: cfg.keyId,
            amountPaise: Number(order.amount || safeAmount),
            currency: String(order.currency || currency || 'INR').toUpperCase(),
            mode: cfg.mode,
            isTestMode: cfg.isTestMode,
        };
    } catch (err) {
        throw normalizeSdkError(err, 'GATEWAY_ORDER_FAILED', 'Razorpay order creation failed.');
    }
};

/**
 * Fetches an authoritative payment record directly from Razorpay API so verification
 * confirms order_id, captured status, amount, and currency server-side.
 */
export const fetchGatewayPayment = async (paymentId) => {
    const cleanId = String(paymentId || '').trim();
    if (!cleanId) {
        const err = new Error('Razorpay payment ID is required.');
        err.statusCode = 400;
        err.code = 'INVALID_PAYMENT_PAYLOAD';
        throw err;
    }
    const client = getRazorpayClient();
    try {
        return await client.payments.fetch(cleanId);
    } catch (err) {
        throw normalizeSdkError(err, 'GATEWAY_FETCH_FAILED', 'Could not verify payment with Razorpay.');
    }
};

/**
 * Creates a single-use, fixed-amount official Razorpay UPI QR code when enabled on the account.
 * Throws 503 QR_NOT_SUPPORTED if disabled or unsupported by the merchant account.
 */
export const createRazorpayQrCode = async ({
    amountPaise,
    name = 'SkillNear',
    description = 'Service payment',
    closeByUnix,
    notes = {},
}) => {
    const cfg = getRazorpayConfig();
    if (!cfg.configured) {
        const err = new Error(
            'Razorpay credentials are not configured on this server. Set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET.'
        );
        err.statusCode = 503;
        err.code = 'GATEWAY_NOT_CONFIGURED';
        throw err;
    }
    if (!cfg.qrEnabled) {
        const err = new Error(
            'Razorpay UPI QR API is not enabled on this server (RAZORPAY_QR_ENABLED=true required). Use Razorpay Checkout or Cash instead.'
        );
        err.statusCode = 503;
        err.code = 'QR_NOT_SUPPORTED';
        throw err;
    }
    const client = getRazorpayClient();
    try {
        const qr = await client.qrCode.create({
            type: 'upi_qr',
            name: String(name).slice(0, 50),
            usage: 'single_use',
            fixed_amount: true,
            payment_amount: Math.round(Number(amountPaise)),
            description: String(description).slice(0, 250),
            close_by: Math.round(Number(closeByUnix)),
            notes: { ...notes, razorpayMode: cfg.mode },
        });
        return {
            qrCodeId: String(qr.id),
            imageUrl: String(qr.image_url || ''),
            status: String(qr.status || 'active'),
            closeBy: qr.close_by ? new Date(Number(qr.close_by) * 1000) : null,
            mode: cfg.mode,
            isTestMode: cfg.isTestMode,
        };
    } catch (err) {
        const wrapped = normalizeSdkError(
            err,
            'QR_NOT_SUPPORTED',
            'Razorpay UPI QR is not supported on this account. Use Razorpay Checkout or Cash instead.'
        );
        const msgLower = wrapped.message.toLowerCase();
        if (
            wrapped.statusCode === 400 ||
            wrapped.statusCode === 403 ||
            wrapped.statusCode === 404 ||
            /feature|not enabled|not allowed|not supported|not found/i.test(msgLower)
        ) {
            wrapped.statusCode = 503;
            wrapped.code = 'QR_NOT_SUPPORTED';
        }
        throw wrapped;
    }
};

export const fetchRazorpayQrPayments = async (qrCodeId) => {
    const cleanId = String(qrCodeId || '').trim();
    if (!cleanId) return [];
    const client = getRazorpayClient();
    try {
        const result = await client.qrCode.fetchAllPayments(cleanId);
        return Array.isArray(result?.items) ? result.items : [];
    } catch (err) {
        throw normalizeSdkError(err, 'QR_PAYMENT_FETCH_FAILED', 'Could not check Razorpay QR payment status.');
    }
};

export const closeRazorpayQrCode = async (qrCodeId) => {
    const cleanId = String(qrCodeId || '').trim();
    if (!cleanId) return null;
    const client = getRazorpayClient();
    try {
        if (typeof client.qrCode?.close !== 'function') return null;
        return await client.qrCode.close(cleanId);
    } catch (err) {
        // Closing an already-closed/expired QR is safe to ignore
        const msg = String(err?.error?.description || err?.message || '');
        if (/already closed|expired|not found/i.test(msg)) return null;
        throw normalizeSdkError(err, 'QR_CLOSE_FAILED', 'Could not close pending Razorpay QR code.');
    }
};

/**
 * Fetches all refunds associated with a captured Razorpay payment so deletion retries
 * can reuse existing pending/processed refunds and NEVER issue a double refund.
 */
export const fetchGatewayPaymentRefunds = async (paymentId) => {
    const cleanId = String(paymentId || '').trim();
    if (!cleanId) return [];
    const client = getRazorpayClient();
    try {
        if (typeof client.payments?.fetchMultipleRefund !== 'function') return [];
        const res = await client.payments.fetchMultipleRefund(cleanId);
        return Array.isArray(res?.items) ? res.items : [];
    } catch (err) {
        const msg = String(err?.error?.description || err?.message || '');
        if (/no refund|not found/i.test(msg)) return [];
        throw normalizeSdkError(err, 'REFUND_FETCH_FAILED', 'Could not check existing Razorpay refunds.');
    }
};

export const fetchGatewayRefund = async (paymentId, refundId) => {
    const cleanPayId = String(paymentId || '').trim();
    const cleanRefundId = String(refundId || '').trim();
    if (!cleanPayId || !cleanRefundId) return null;
    const client = getRazorpayClient();
    try {
        return await client.payments.fetchRefund(cleanPayId, cleanRefundId);
    } catch (err) {
        throw normalizeSdkError(err, 'REFUND_FETCH_FAILED', 'Could not verify Razorpay refund status.');
    }
};

/**
 * Issues a verified Razorpay refund via the official SDK.
 * Used identically in Razorpay Test Mode (rzp_test_*) and Live Mode (rzp_live_*).
 */
export const refundGatewayPayment = async ({
    paymentId,
    amountPaise,
    receipt = '',
    notes = {},
    speed = 'normal',
}) => {
    const cleanPayId = String(paymentId || '').trim();
    const safeAmount = Math.round(Number(amountPaise));
    if (!cleanPayId) {
        const err = new Error('Captured Razorpay payment ID is required to issue a refund.');
        err.statusCode = 400;
        err.code = 'INVALID_PAYMENT_ID';
        throw err;
    }
    if (!Number.isFinite(safeAmount) || safeAmount < 100) {
        const err = new Error('Refund amount must be at least ₹1.00.');
        err.statusCode = 400;
        err.code = 'INVALID_REFUND_AMOUNT';
        throw err;
    }
    const cfg = getRazorpayConfig();
    const client = getRazorpayClient();
    const safeNotes = {};
    for (const [k, v] of Object.entries(notes || {})) {
        if (v !== undefined && v !== null && String(v).trim() !== '') {
            safeNotes[String(k).slice(0, 40)] = String(v).slice(0, 250);
        }
    }
    safeNotes.razorpayMode = cfg.mode;
    try {
        const refund = await client.payments.refund(cleanPayId, {
            amount: safeAmount,
            speed,
            ...(receipt ? { receipt: String(receipt).slice(0, 40) } : {}),
            notes: safeNotes,
        });
        return {
            refundId: String(refund.id),
            paymentId: String(refund.payment_id || cleanPayId),
            amountPaise: Number(refund.amount || safeAmount),
            currency: String(refund.currency || 'INR').toUpperCase(),
            status: String(refund.status || 'pending').toLowerCase(),
            mode: cfg.mode,
        };
    } catch (err) {
        throw normalizeSdkError(err, 'REFUND_FAILED', 'Razorpay refund request failed.');
    }
};

/**
 * Shared authoritative check against a fetched Razorpay payment object.
 */
export const assertRazorpayPaymentMatchesOrder = ({
    payment,
    expectedOrderId,
    expectedAmountPaise,
    expectedCurrency = 'INR',
}) => {
    if (!payment || typeof payment !== 'object') {
        const err = new Error('Unable to load payment details from Razorpay.');
        err.statusCode = 502;
        err.code = 'GATEWAY_FETCH_FAILED';
        throw err;
    }
    if (String(payment.order_id || '') !== String(expectedOrderId || '')) {
        const err = new Error('Razorpay payment does not belong to this order.');
        err.statusCode = 400;
        err.code = 'PAYMENT_ORDER_MISMATCH';
        throw err;
    }
    if (Math.round(Number(payment.amount)) !== Math.round(Number(expectedAmountPaise))) {
        const err = new Error('Razorpay payment amount does not match the authoritative order amount.');
        err.statusCode = 400;
        err.code = 'PAYMENT_AMOUNT_MISMATCH';
        throw err;
    }
    if (String(payment.currency || '').toUpperCase() !== String(expectedCurrency || 'INR').toUpperCase()) {
        const err = new Error('Razorpay payment currency does not match INR.');
        err.statusCode = 400;
        err.code = 'PAYMENT_CURRENCY_MISMATCH';
        throw err;
    }
    const status = String(payment.status || '').toLowerCase();
    if (status !== 'captured') {
        const err = new Error(
            status === 'authorized'
                ? 'Payment is authorized but not yet captured. Please complete capture or retry shortly.'
                : `Payment is not captured (status: ${status || 'unknown'}).`
        );
        err.statusCode = 409;
        err.code = 'PAYMENT_NOT_CAPTURED';
        throw err;
    }
};
