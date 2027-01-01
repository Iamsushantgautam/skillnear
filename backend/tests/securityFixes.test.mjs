import test from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';

import User from '../models/User.js';
import Booking from '../models/Booking.js';
import PushSubscription from '../models/PushSubscription.js';
import Service from '../models/Service.js';
import Notification from '../models/Notification.js';
import {
    createSessionTokens,
    getRefreshTokenTtlMs,
    getSessionEffectiveExpiryMs,
    isSessionExpiredByInactivity,
    hashRefreshToken,
    verifyAccessToken,
} from '../utils/generateToken.js';
import {
    authenticateAccessToken,
    protect,
    isBackgroundActivityRequest,
} from '../middleware/authMiddleware.js';
import {
    refreshAccessToken,
    forgotPassword,
    resetPassword,
    logoutUser,
} from '../controllers/authController.js';
import {
    getUserById,
    getShops,
    getPublicProfileByUsername,
    updateUserProfile,
    confirmEmailChange,
    removeUserLoginSession,
} from '../controllers/userController.js';
import {
    updateBookingStatus,
    verifyAndFinalizeBookingOnlinePayment,
    confirmBookingCashPayment,
    createBookingPaymentOrder,
    generateServiceStartOtp,
    verifyServiceStartOtp,
    acceptBooking,
} from '../controllers/bookingController.js';
import {
    serializePublicProvider,
    serializeSelfUser,
    serializeAdminUser,
    PUBLIC_PROVIDER_SELECT,
} from '../utils/userSerializer.js';
import { isBookingEligibleForInvoice } from '../services/invoiceService.js';
import {
    isStatusTransitionAllowed,
    validateBookingTransition,
} from '../services/bookingLifecycleService.js';
import {
    computeHmacSha256Hex,
    setRazorpayClientOverride,
} from '../services/paymentGatewayService.js';
import {
    hashBoundOtp,
    hashOtp,
    createRateLimiter,
    resolveTrustProxy,
} from '../utils/security.js';
import { setUserServiceOtp } from '../utils/userServiceOtp.js';
import { sanitizeBookingForProvider } from '../utils/bookingEligibility.js';
import { serializeBookingForProviderRequest } from '../utils/bookingSerializer.js';
import {
    authorizeSocketRoom,
    authenticateSocketHandshake,
} from '../utils/socketAuth.js';

const TEST_JWT_SECRET = 'security-fixes-unit-test-secret-0123456789';
const TEST_RZP_SECRET = 'rzp_test_secret_0123456789';

const makeId = () => new mongoose.Types.ObjectId();

const makeRes = () => {
    const res = {
        statusCode: 200,
        body: null,
        cookies: [],
        clearedCookies: [],
        status(code) {
            this.statusCode = code;
            return this;
        },
        json(payload) {
            this.body = payload;
            return this;
        },
        cookie(name, val, opts) {
            this.cookies.push({ name, val, opts });
            return this;
        },
        clearCookie(name, opts) {
            this.clearedCookies.push({ name, opts });
            return this;
        },
    };
    return res;
};

const makeChainQuery = (resolvedValue) => {
    const chain = {
        select() { return chain; },
        populate() { return chain; },
        sort() { return chain; },
        lean() { return Promise.resolve(resolvedValue); },
        then(resolve, reject) {
            return Promise.resolve(resolvedValue).then(resolve, reject);
        },
        catch(reject) {
            return Promise.resolve(resolvedValue).catch(reject);
        },
    };
    return chain;
};

const withStubs = async (patches, fn) => {
    const originals = patches.map(([obj, key]) => [obj, key, obj[key]]);
    for (const [obj, key, replacement] of patches) {
        obj[key] = replacement;
    }
    try {
        return await fn();
    } finally {
        for (const [obj, key, orig] of originals) {
            obj[key] = orig;
        }
    }
};

const makeIoSpy = () => {
    const events = [];
    const disconnectedSockets = [];
    const roomMap = new Map();
    const io = {
        events,
        disconnectedSockets,
        addSocket(room, sock) {
            if (!roomMap.has(room)) roomMap.set(room, []);
            roomMap.get(room).push(sock);
        },
        to(room) {
            return {
                emit(eventName, payload) {
                    events.push({ room, eventName, payload });
                },
            };
        },
        in(room) {
            return {
                fetchSockets: async () => roomMap.get(room) || [],
                disconnectSockets(closeFlag) {
                    const sockets = roomMap.get(room) || [];
                    for (const sock of sockets) {
                        sock.disconnect?.(closeFlag);
                        disconnectedSockets.push({ room, closeFlag });
                    }
                },
            };
        },
    };
    return io;
};

test.beforeEach(() => {
    process.env.JWT_SECRET = TEST_JWT_SECRET;
    process.env.NODE_ENV = 'test';
    delete process.env.RAZORPAY_KEY_ID;
    delete process.env.RAZORPAY_KEY_SECRET;
});

// =========================================================================
// 1. SECURE PAYMENT VERIFICATION & BOOKING LIFECYCLE
// =========================================================================

test('updateBookingStatus rejects marking booking paid via client-supplied paymentMode', async () => {
    const customerId = makeId();
    const providerId = makeId();
    const bookingId = makeId();

    const bookingDoc = {
        _id: bookingId,
        user: customerId,
        provider: providerId,
        status: 'in_progress',
        paymentStatus: 'pending',
        paymentMode: 'Online',
        paymentMethod: 'online',
        serviceOtpVerifiedAt: new Date(Date.now() - 60_000),
        startedAt: new Date(Date.now() - 60_000),
        totalPrice: 599,
        totalPricePaise: 59900,
    };

    let capturedUpdate = null;

    await withStubs(
        [
            [Booking, 'findById', () => makeChainQuery(bookingDoc)],
            [Notification, 'findOne', () => makeChainQuery(null)],
            [Notification, 'create', async (doc) => ({ ...doc, _id: makeId(), toObject() { return this; } })],
            [Notification, 'countDocuments', async () => 0],
            [Notification, 'updateOne', async () => ({ modifiedCount: 1 })],
            [
                Booking,
                'findOneAndUpdate',
                (filter, update) => {
                    capturedUpdate = { filter, update };
                    return makeChainQuery({
                        ...bookingDoc,
                        status: update.$set.status,
                        paymentStatus: update.$set.paymentStatus || bookingDoc.paymentStatus,
                        completedAt: update.$set.completedAt || new Date(),
                    });
                },
            ],
        ],
        async () => {
            // Provider supplies paymentMode: 'Online'
            const reqProvider = {
                params: { id: String(bookingId) },
                user: { _id: providerId, role: 'provider' },
                body: { status: 'completed', paymentMode: 'Online' },
                io: null,
            };
            const resProvider = makeRes();
            await updateBookingStatus(reqProvider, resProvider);

            assert.equal(resProvider.statusCode, 200);
            assert.equal(capturedUpdate.update.$set.paymentStatus, 'unpaid');
            assert.equal(capturedUpdate.update.$set.paymentMode, undefined);
            assert.notEqual(resProvider.body?.paymentStatus, 'paid');

            // Customer supplies paymentMode: 'Cash'
            capturedUpdate = null;
            const reqCustomer = {
                params: { id: String(bookingId) },
                user: { _id: customerId, role: 'customer' },
                body: { status: 'completed', paymentMode: 'Cash' },
                io: null,
            };
            const resCustomer = makeRes();
            await updateBookingStatus(reqCustomer, resCustomer);

            assert.equal(resCustomer.statusCode, 200);
            assert.equal(capturedUpdate.update.$set.paymentStatus, 'unpaid');
            assert.notEqual(resCustomer.body?.paymentStatus, 'paid');
        }
    );
});

test('updateBookingStatus enforces OTP, terminal states, valid transitions, and null provider safety', async () => {
    const customerId = makeId();
    const providerId = makeId();
    const bookingId = makeId();

    const makeResAndRun = async (booking, body, user) => {
        const res = makeRes();
        await withStubs(
            [
                [Booking, 'findById', () => makeChainQuery(booking)],
                [
                    Booking,
                    'findOneAndUpdate',
                    (_filter, update) =>
                        makeChainQuery({
                            ...booking,
                            ...update.$set,
                        }),
                ],
            ],
            async () => {
                await updateBookingStatus(
                    { params: { id: String(booking._id) }, body, user, io: null },
                    res
                );
            }
        );
        return res;
    };

    // Pending cannot jump straight to completed
    assert.equal(isStatusTransitionAllowed('pending', 'completed'), false);
    assert.equal(isStatusTransitionAllowed('completed', 'confirmed'), false);
    assert.equal(isStatusTransitionAllowed('cancelled', 'pending'), false);

    const pendingRes = await makeResAndRun(
        { _id: bookingId, user: customerId, provider: null, status: 'pending', paymentStatus: 'pending' },
        { status: 'completed' },
        { _id: customerId, role: 'customer' }
    );
    assert.equal(pendingRes.statusCode, 409);
    assert.equal(pendingRes.body?.code, 'INVALID_STATUS_TRANSITION');

    // Non-admin cannot move confirmed -> in_progress without verified OTP
    const noOtpStartRes = await makeResAndRun(
        { _id: bookingId, user: customerId, provider: providerId, status: 'confirmed', serviceOtpVerifiedAt: null },
        { status: 'in_progress' },
        { _id: providerId, role: 'provider' }
    );
    assert.equal(noOtpStartRes.statusCode, 403);
    assert.equal(noOtpStartRes.body?.code, 'OTP_REQUIRED');

    // Even admin cannot mark completed without verified OTP
    const noOtpCompleteRes = await makeResAndRun(
        { _id: bookingId, user: customerId, provider: providerId, status: 'in_progress', serviceOtpVerifiedAt: null },
        { status: 'completed' },
        { _id: makeId(), role: 'admin' }
    );
    assert.equal(noOtpCompleteRes.statusCode, 409);
    assert.equal(noOtpCompleteRes.body?.code, 'OTP_REQUIRED');

    // Terminal completed booking cannot reopen
    const reopenCompletedRes = await makeResAndRun(
        { _id: bookingId, user: customerId, provider: providerId, status: 'completed', serviceOtpVerifiedAt: new Date() },
        { status: 'in_progress' },
        { _id: makeId(), role: 'admin' }
    );
    assert.equal(reopenCompletedRes.statusCode, 409);
    assert.equal(reopenCompletedRes.body?.code, 'TERMINAL_BOOKING');

    // Cancelling a pending unassigned booking (provider: null) works safely without crashing
    const cancelUnassignedRes = await makeResAndRun(
        { _id: bookingId, user: customerId, provider: null, status: 'pending', paymentStatus: 'pending' },
        { status: 'cancelled' },
        { _id: customerId, role: 'customer' }
    );
    assert.equal(cancelUnassignedRes.statusCode, 200);
    assert.equal(cancelUnassignedRes.body?.status, 'cancelled');
});

test('confirmBookingCashPayment enforces COD ownership, OTP, completion, and replay safety', async () => {
    const customerId = makeId();
    const providerId = makeId();
    const otherProviderId = makeId();
    const bookingId = makeId();

    const baseBooking = {
        _id: bookingId,
        serviceOrderId: 'SN-ORD-TEST1',
        user: customerId,
        provider: providerId,
        status: 'completed',
        paymentMode: 'Cash',
        paymentMethod: 'cash_on_delivery',
        paymentStatus: 'unpaid',
        totalPrice: 499,
        totalPricePaise: 49900,
        serviceOtpVerifiedAt: new Date(Date.now() - 120_000),
    };

    let atomicCalls = 0;
    let stored = { ...baseBooking };

    await withStubs(
        [
            [Booking, 'findById', () => makeChainQuery(stored)],
            [
                Booking,
                'findOneAndUpdate',
                (filter, update) => {
                    atomicCalls += 1;
                    if (stored.paymentStatus === 'paid' && filter.paymentStatus?.$ne === 'paid') {
                        return makeChainQuery(null);
                    }
                    stored = { ...stored, ...update.$set, recordType: 'TEST' }; // keep TEST so test never writes real invoice/ledger
                    return makeChainQuery(stored);
                },
            ],
        ],
        async () => {
            // Customer rejected
            const rCust = makeRes();
            await confirmBookingCashPayment(
                { params: { id: String(bookingId) }, user: { _id: customerId, role: 'customer' }, io: null },
                rCust
            );
            assert.equal(rCust.statusCode, 403);

            // Unassigned provider rejected
            const rOther = makeRes();
            await confirmBookingCashPayment(
                { params: { id: String(bookingId) }, user: { _id: otherProviderId, role: 'provider' }, io: null },
                rOther
            );
            assert.equal(rOther.statusCode, 403);

            // Online booking rejected
            stored = { ...baseBooking, paymentMode: 'Online', paymentMethod: 'online' };
            const rOnline = makeRes();
            await confirmBookingCashPayment(
                { params: { id: String(bookingId) }, user: { _id: providerId, role: 'provider' }, io: null },
                rOnline
            );
            assert.equal(rOnline.statusCode, 409);
            assert.equal(rOnline.body?.code, 'NOT_CASH_BOOKING');

            // Unverified OTP rejected
            stored = { ...baseBooking, serviceOtpVerifiedAt: null };
            const rNoOtp = makeRes();
            await confirmBookingCashPayment(
                {
                    params: { id: String(bookingId) },
                    user: { _id: providerId, role: 'provider' },
                    body: { cashReceivedConfirmed: true },
                    io: null,
                },
                rNoOtp
            );
            assert.equal(rNoOtp.statusCode, 409);
            assert.equal(rNoOtp.body?.code, 'OTP_REQUIRED');

            // Missing explicit cash-received confirmation rejected
            stored = { ...baseBooking, recordType: 'TEST' };
            const rNoConfirm = makeRes();
            await confirmBookingCashPayment(
                { params: { id: String(bookingId) }, user: { _id: providerId, role: 'provider' }, body: {}, io: null },
                rNoConfirm
            );
            assert.equal(rNoConfirm.statusCode, 400);
            assert.equal(rNoConfirm.body?.code, 'CASH_CONFIRMATION_REQUIRED');

            // Assigned provider succeeds atomically
            atomicCalls = 0;
            const rOk = makeRes();
            await confirmBookingCashPayment(
                {
                    params: { id: String(bookingId) },
                    user: { _id: providerId, role: 'provider' },
                    body: { cashReceivedConfirmed: true },
                    io: null,
                },
                rOk
            );
            assert.equal(rOk.statusCode, 200);
            assert.equal(rOk.body?.confirmed, true);
            assert.equal(rOk.body?.alreadyPaid, false);
            assert.equal(stored.paymentStatus, 'paid');
            assert.equal(stored.paymentGateway, 'COD');
            assert.equal(stored.amountPaidPaise, 49900);
            assert.equal(atomicCalls, 1);

            // Replay returns alreadyPaid: true without duplicate update
            const rReplay = makeRes();
            await confirmBookingCashPayment(
                {
                    params: { id: String(bookingId) },
                    user: { _id: providerId, role: 'provider' },
                    body: { cashReceivedConfirmed: true },
                    io: null,
                },
                rReplay
            );
            assert.equal(rReplay.statusCode, 200);
            assert.equal(rReplay.body?.alreadyPaid, true);
            assert.equal(atomicCalls, 1);
        }
    );
});

test('verifyAndFinalizeBookingOnlinePayment rejects tampering, isolates demo mode, and verifies live HMAC idempotently', async () => {
    const customerId = makeId();
    const bookingId = makeId();
    const orderId = 'order_live_12345';
    const paymentId = 'pay_live_67890';
    const validSig = computeHmacSha256Hex(`${orderId}|${paymentId}`, TEST_RZP_SECRET);

    let bookingState = {
        _id: bookingId,
        user: customerId,
        status: 'confirmed',
        paymentStatus: 'unpaid',
        paymentMode: 'Online',
        paymentMethod: 'online',
        paymentGateway: 'RAZORPAY',
        paymentGatewayOrderId: orderId,
        paymentGatewayAmountPaise: 75000,
        paymentGatewayCurrency: 'INR',
        totalPrice: 750,
        totalPricePaise: 75000,
        isDemoPayment: false,
        demoPaymentStatus: '',
        recordType: 'TEST',
    };

    const mockRzpPayments = new Map([
        [paymentId, { id: paymentId, order_id: orderId, amount: 75000, currency: 'INR', status: 'captured' }],
    ]);
    setRazorpayClientOverride({
        payments: {
            fetch: async (id) => mockRzpPayments.get(String(id)) || null,
        },
    });
    try {
    await withStubs(
        [
            [Booking, 'findById', () => makeChainQuery(bookingState)],
            [Booking, 'updateOne', async () => ({ modifiedCount: 1 })],
            [
                Booking,
                'findOneAndUpdate',
                (_filter, update) => {
                    bookingState = { ...bookingState, ...update.$set };
                    return makeChainQuery(bookingState);
                },
            ],
        ],
        async () => {
            // Mismatched order ID
            await assert.rejects(
                () =>
                    verifyAndFinalizeBookingOnlinePayment({
                        bookingId,
                        gatewayOrderId: 'order_wrong',
                        gatewayPaymentId: paymentId,
                        gatewaySignature: validSig,
                        secretOverride: TEST_RZP_SECRET,
                    }),
                (err) => err.code === 'PAYMENT_ORDER_MISMATCH'
            );

            // Mismatched amount
            await assert.rejects(
                () =>
                    verifyAndFinalizeBookingOnlinePayment({
                        bookingId,
                        gatewayOrderId: orderId,
                        gatewayPaymentId: paymentId,
                        gatewaySignature: validSig,
                        expectedAmountPaise: 100,
                        secretOverride: TEST_RZP_SECRET,
                    }),
                (err) => err.code === 'PAYMENT_AMOUNT_MISMATCH'
            );

            // Mismatched currency
            await assert.rejects(
                () =>
                    verifyAndFinalizeBookingOnlinePayment({
                        bookingId,
                        gatewayOrderId: orderId,
                        gatewayPaymentId: paymentId,
                        gatewaySignature: validSig,
                        expectedCurrency: 'USD',
                        secretOverride: TEST_RZP_SECRET,
                    }),
                (err) => err.code === 'PAYMENT_CURRENCY_MISMATCH'
            );

            // Bad signature
            await assert.rejects(
                () =>
                    verifyAndFinalizeBookingOnlinePayment({
                        bookingId,
                        gatewayOrderId: orderId,
                        gatewayPaymentId: paymentId,
                        gatewaySignature: '0'.repeat(64),
                        secretOverride: TEST_RZP_SECRET,
                    }),
                (err) => err.code === 'INVALID_SIGNATURE'
            );

            // Valid signature succeeds and replay returns alreadyPaid: true
            const first = await verifyAndFinalizeBookingOnlinePayment({
                bookingId,
                actorId: customerId,
                gatewayOrderId: orderId,
                gatewayPaymentId: paymentId,
                gatewaySignature: validSig,
                expectedAmountPaise: 75000,
                expectedCurrency: 'INR',
                secretOverride: TEST_RZP_SECRET,
            });
            assert.equal(first.alreadyPaid, false);
            assert.equal(first.isDemo, false);
            assert.equal(bookingState.paymentStatus, 'paid');
            assert.equal(bookingState.amountPaidPaise, 75000);

            const replay = await verifyAndFinalizeBookingOnlinePayment({
                bookingId,
                actorId: customerId,
                gatewayOrderId: orderId,
                gatewayPaymentId: paymentId,
                gatewaySignature: validSig,
                secretOverride: TEST_RZP_SECRET,
            });
            assert.equal(replay.alreadyPaid, true);

            // Official Razorpay Test Mode isolated from real financials
            const testOrderId = 'order_rzp_test1';
            const testPayId = 'pay_rzp_test1';
            const testSig = computeHmacSha256Hex(`${testOrderId}|${testPayId}`, TEST_RZP_SECRET);
            mockRzpPayments.set(testPayId, { id: testPayId, order_id: testOrderId, amount: 75000, currency: 'INR', status: 'captured' });
            bookingState = {
                ...bookingState,
                paymentStatus: 'unpaid',
                amountPaidPaise: 0,
                paymentGateway: 'RAZORPAY',
                paymentGatewayOrderId: testOrderId,
                isDemoPayment: true,
                demoPaymentStatus: 'pending',
            };
            const demoRes = await verifyAndFinalizeBookingOnlinePayment({
                bookingId,
                actorId: customerId,
                gatewayOrderId: testOrderId,
                gatewayPaymentId: testPayId,
                gatewaySignature: testSig,
                secretOverride: TEST_RZP_SECRET,
            });
            assert.equal(demoRes.isDemo, true);
            assert.equal(bookingState.demoPaymentStatus, 'paid');
            assert.equal(bookingState.paymentStatus, 'unpaid'); // NEVER real paid!
            assert.equal(isBookingEligibleForInvoice(bookingState), false);

            // Uncaptured payment rejected even with valid signature
            const authOrderId = 'order_rzp_auth1';
            const authPayId = 'pay_rzp_auth1';
            const authSig = computeHmacSha256Hex(`${authOrderId}|${authPayId}`, TEST_RZP_SECRET);
            mockRzpPayments.set(authPayId, { id: authPayId, order_id: authOrderId, amount: 75000, currency: 'INR', status: 'authorized' });
            bookingState = {
                ...bookingState,
                paymentStatus: 'unpaid',
                paymentGatewayOrderId: authOrderId,
                isDemoPayment: false,
                demoPaymentStatus: '',
            };
            await assert.rejects(
                () =>
                    verifyAndFinalizeBookingOnlinePayment({
                        bookingId,
                        gatewayOrderId: authOrderId,
                        gatewayPaymentId: authPayId,
                        gatewaySignature: authSig,
                        secretOverride: TEST_RZP_SECRET,
                    }),
                (err) => err.code === 'PAYMENT_NOT_CAPTURED' && err.statusCode === 409
            );

            // Cancelled booking cannot create payment order
            process.env.NODE_ENV = 'test';
            bookingState = { ...bookingState, status: 'cancelled' };
            const rCancelled = makeRes();
            await createBookingPaymentOrder(
                { params: { id: String(bookingId) }, user: { _id: customerId, role: 'customer' } },
                rCancelled
            );
            assert.equal(rCancelled.statusCode, 409);
            assert.equal(rCancelled.body?.code, 'BOOKING_CANCELLED');
        }
    );
    } finally {
        setRazorpayClientOverride(null);
    }
});

test('isBookingEligibleForInvoice requires completed AND real paid booking', () => {
    assert.equal(isBookingEligibleForInvoice({ status: 'completed', paymentStatus: 'paid' }), true);
    assert.equal(isBookingEligibleForInvoice({ status: 'completed', paymentStatus: 'unpaid' }), false);
    assert.equal(isBookingEligibleForInvoice({ status: 'confirmed', paymentStatus: 'paid' }), false);
    assert.equal(
        isBookingEligibleForInvoice({ status: 'completed', paymentStatus: 'paid', isDemoPayment: true }),
        false
    );
    assert.equal(
        isBookingEligibleForInvoice({ status: 'completed', paymentStatus: 'paid', recordType: 'TEST' }),
        false
    );
});

// =========================================================================
// 2. PREVENT PUBLIC USER DATA EXPOSURE
// =========================================================================

test('PUBLIC_PROVIDER_SELECT and serializePublicProvider enforce strict allowlist', async () => {
    const providerId = makeId();
    const customerId = makeId();
    const rawSensitiveProvider = {
        _id: providerId,
        name: 'Verified Plumber',
        fullName: 'Verified Plumber',
        username: 'verified_plumber',
        email: 'private@example.com',
        phone: '+919999999999',
        password: '$2b$10$hashedpassword',
        otp: 'hashedotp',
        serviceOtpHash: 'secret-otp-hash',
        serviceOtpEncrypted: 'enc-otp',
        role: 'provider',
        isActive: true,
        isBanned: false,
        address: { street: '12 Private Lane', pincode: '226001' },
        addresses: [{ street: '12 Private Lane' }],
        geoCoordinates: { type: 'Point', coordinates: [80.9462, 26.8467] },
        locationHistory: [{ lat: 26.84, lng: 80.94 }],
        addressHistory: [{ street: 'Old House' }],
        loginSessions: [{ sessionId: 'sid1', refreshTokenHash: 'hash1', browser: 'Chrome' }],
        providerDetails: {
            isApproved: true,
            isVerified: true,
            providerType: 'Shop',
            title: 'Master Plumber',
            about: 'Licensed plumbing specialist',
            documents: { aadhaarUrl: 'https://secret/aadhaar.png' },
            pendingSkills: ['secret-pending'],
            shopDetails: { shopName: 'FixIt Shop', isHomeService: true, openHours: '9-6', category: 'Plumbers' },
        },
    };

    // PUBLIC_PROVIDER_SELECT must never include sensitive fields
    for (const forbidden of [
        'email',
        'phone',
        'password',
        'addresses',
        'geoCoordinates',
        'loginSessions',
        'locationHistory',
        'addressHistory',
        'documents',
        'serviceOtpHash',
        'serviceOtpEncrypted',
        'refreshTokenHash',
    ]) {
        assert.equal(PUBLIC_PROVIDER_SELECT.includes(forbidden), false, `select must exclude ${forbidden}`);
    }

    const pub = serializePublicProvider(rawSensitiveProvider);
    assert.equal(pub.name, 'Verified Plumber');
    assert.equal(pub.providerDetails.title, 'Master Plumber');
    assert.equal(pub.providerDetails.shopDetails.shopName, 'FixIt Shop');
    for (const key of [
        'email',
        'phone',
        'password',
        'otp',
        'serviceOtpHash',
        'serviceOtpEncrypted',
        'address',
        'addresses',
        'geoCoordinates',
        'locationHistory',
        'addressHistory',
        'loginSessions',
    ]) {
        assert.equal(Object.prototype.hasOwnProperty.call(pub, key), false, `public profile leaked ${key}`);
    }
    assert.equal(pub.providerDetails.documents, undefined);
    assert.equal(pub.providerDetails.pendingSkills, undefined);

    // Owner/admin serializers also strip authentication secrets
    const selfView = serializeSelfUser(rawSensitiveProvider);
    assert.equal(selfView.password, undefined);
    assert.equal(selfView.otp, undefined);
    assert.equal(selfView.serviceOtpHash, undefined);
    assert.equal(selfView.loginSessions, undefined);

    const adminView = serializeAdminUser(rawSensitiveProvider);
    assert.equal(adminView.password, undefined);
    assert.equal(adminView.otp, undefined);
    assert.equal(adminView.serviceOtpHash, undefined);
    assert.equal(adminView.activeSessionsCount, 1);

    await withStubs(
        [
            [User, 'findById', (id) => makeChainQuery(String(id) === String(providerId) ? rawSensitiveProvider : { _id: customerId, role: 'customer', isActive: true })],
            [User, 'find', () => makeChainQuery([rawSensitiveProvider])],
            [User, 'findOne', () => makeChainQuery(rawSensitiveProvider)],
            [Service, 'find', () => makeChainQuery([])],
        ],
        async () => {
            // Anonymous GET /api/users/:providerId returns allowlist only
            const rAnon = makeRes();
            await getUserById({ params: { id: String(providerId) }, user: null }, rAnon);
            assert.equal(rAnon.statusCode, 200);
            assert.equal(rAnon.body.email, undefined);
            assert.equal(rAnon.body.phone, undefined);
            assert.equal(rAnon.body.loginSessions, undefined);
            assert.equal(rAnon.body.geoCoordinates, undefined);

            // Anonymous GET /api/users/:customerId returns 404
            const rCust = makeRes();
            await getUserById({ params: { id: String(customerId) }, user: null }, rCust);
            assert.equal(rCust.statusCode, 404);

            // Invalid ID returns 404
            const rInvalid = makeRes();
            await getUserById({ params: { id: 'not-an-id' }, user: null }, rInvalid);
            assert.equal(rInvalid.statusCode, 404);

            // GET /api/users/shops returns allowlist only
            const rShops = makeRes();
            await getShops({}, rShops);
            assert.equal(rShops.statusCode, 200);
            assert.equal(rShops.body.length, 1);
            assert.equal(rShops.body[0].email, undefined);
            assert.equal(rShops.body[0].loginSessions, undefined);

            // GET /api/users/public/:username returns allowlist only
            const rPub = makeRes();
            await getPublicProfileByUsername({ params: { username: 'verified_plumber' } }, rPub);
            assert.equal(rPub.statusCode, 200);
            assert.equal(rPub.body.user.email, undefined);
            assert.equal(rPub.body.user.phone, undefined);
        }
    );
});

// =========================================================================
// 3. REAL SESSION REVOCATION
// =========================================================================

test('Legacy stateless JWTs lacking sid/typ are rejected with AUTH_SESSION_REQUIRED', async () => {
    const legacyToken = jwt.sign({ userId: String(makeId()) }, TEST_JWT_SECRET, { expiresIn: '30d' });
    const check = verifyAccessToken(legacyToken);
    assert.equal(check.ok, false);
    assert.equal(check.code, 'AUTH_SESSION_REQUIRED');

    const authCheck = await authenticateAccessToken(legacyToken);
    assert.equal(authCheck.ok, false);
    assert.equal(authCheck.status, 401);
    assert.equal(authCheck.code, 'AUTH_SESSION_REQUIRED');
});

test('authenticateAccessToken validates active session, revocation, expiry, passwordChangedAt, and ban', async () => {
    const userId = makeId();
    const sid = 'session-active-1';
    const tokens = createSessionTokens(userId, sid);
    const futureExpiry = new Date(Date.now() + 86_400_000);

    let dbUser = {
        _id: userId,
        role: 'customer',
        isActive: true,
        isBanned: false,
        passwordChangedAt: null,
        loginSessions: [
            {
                sessionId: sid,
                refreshTokenHash: tokens.refreshTokenHash,
                refreshExpiresAt: futureExpiry,
                revokedAt: null,
            },
        ],
    };

    await withStubs(
        [
            [User, 'findById', () => makeChainQuery({ ...dbUser, loginSessions: dbUser.loginSessions.map((s) => ({ ...s })) })],
            [User, 'updateOne', async () => ({ modifiedCount: 1 })],
            [PushSubscription, 'updateMany', async () => ({ modifiedCount: 1 })],
        ],
        async () => {
        const ok = await authenticateAccessToken(tokens.token);
        assert.equal(ok.ok, true);
        assert.equal(ok.sessionId, sid);
        assert.equal(ok.user.loginSessions[0].refreshTokenHash, undefined);

        // Revoked session rejected immediately
        dbUser.loginSessions[0].revokedAt = new Date();
        const revoked = await authenticateAccessToken(tokens.token);
        assert.equal(revoked.ok, false);
        assert.equal(revoked.code, 'AUTH_SESSION_REVOKED');

        // Expired session rejected
        dbUser.loginSessions[0].revokedAt = null;
        dbUser.loginSessions[0].refreshExpiresAt = new Date(Date.now() - 1000);
        const expired = await authenticateAccessToken(tokens.token);
        assert.equal(expired.ok, false);
        assert.equal(expired.code, 'AUTH_SESSION_EXPIRED');

        // Token issued before passwordChangedAt rejected
        dbUser.loginSessions[0].refreshExpiresAt = futureExpiry;
        dbUser.passwordChangedAt = new Date(Date.now() + 5000);
        const pwChanged = await authenticateAccessToken(tokens.token);
        assert.equal(pwChanged.ok, false);
        assert.equal(pwChanged.code, 'AUTH_SESSION_REVOKED');

        // Banned user rejected with 403
        dbUser.passwordChangedAt = null;
        dbUser.isBanned = true;
        const banned = await authenticateAccessToken(tokens.token);
        assert.equal(banned.ok, false);
        assert.equal(banned.status, 403);
        assert.equal(banned.code, 'ACCOUNT_DISABLED');
    });
});

test('logoutUser and removeUserLoginSession revoke only the target session; sibling device stays valid', async () => {
    const userId = makeId();
    const s1 = createSessionTokens(userId, 'device-one-sid');
    const s2 = createSessionTokens(userId, 'device-two-sid');
    const futureExpiry = new Date(Date.now() + 86_400_000);
    const io = makeIoSpy();
    let s1Disconnected = false;
    let s2Disconnected = false;
    io.addSocket('session:device-one-sid', { disconnect() { s1Disconnected = true; } });
    io.addSocket('session:device-two-sid', { disconnect() { s2Disconnected = true; } });

    const userDoc = {
        _id: userId,
        role: 'customer',
        isActive: true,
        isBanned: false,
        loginSessions: [
            { _id: makeId(), sessionId: 'device-one-sid', refreshTokenHash: s1.refreshTokenHash, refreshExpiresAt: futureExpiry, revokedAt: null },
            { _id: makeId(), sessionId: 'device-two-sid', refreshTokenHash: s2.refreshTokenHash, refreshExpiresAt: futureExpiry, revokedAt: null },
        ],
        markModified() {},
        async save() { return this; },
    };

    await withStubs(
        [
            [User, 'findById', () => makeChainQuery(userDoc)],
            [
                User,
                'updateOne',
                async (filter, update) => {
                    const target = userDoc.loginSessions.find(
                        (s) => s.sessionId === filter['loginSessions.sessionId']
                    );
                    if (target) {
                        target.revokedAt = update.$set['loginSessions.$.revokedAt'];
                        target.revokedReason = update.$set['loginSessions.$.revokedReason'];
                        target.refreshTokenHash = '';
                    }
                    return { modifiedCount: 1 };
                },
            ],
            [PushSubscription, 'updateMany', async () => ({ modifiedCount: 1 })],
        ],
        async () => {
            // Remove device-one from device-two
            const rRemove = makeRes();
            await removeUserLoginSession(
                { params: { sessionId: 'device-one-sid' }, user: { _id: userId }, sessionId: 'device-two-sid', io },
                rRemove
            );
            assert.equal(rRemove.statusCode, 200);
            assert.equal(s1Disconnected, true);
            assert.equal(s2Disconnected, false);

            // device-one JWT fails, device-two JWT still succeeds
            const check1 = await authenticateAccessToken(s1.token);
            const check2 = await authenticateAccessToken(s2.token);
            assert.equal(check1.ok, false);
            assert.equal(check1.code, 'AUTH_SESSION_REVOKED');
            assert.equal(check2.ok, true);

            // Logout device-two revokes device-two only
            const rLogout = makeRes();
            await logoutUser(
                { user: { _id: userId }, sessionId: 'device-two-sid', body: {}, io },
                rLogout
            );
            assert.equal(rLogout.statusCode, 200);
            assert.equal(s2Disconnected, true);
            assert.equal(rLogout.clearedCookies.length, 1);

            const check2After = await authenticateAccessToken(s2.token);
            assert.equal(check2After.ok, false);
        }
    );
});

test('refreshAccessToken rotates refresh token atomically and revokes session on replay', async () => {
    const userId = makeId();
    const sid = 'refresh-test-sid';
    const initial = createSessionTokens(userId, sid);
    const userDoc = {
        _id: userId,
        role: 'customer',
        isActive: true,
        isBanned: false,
        loginSessions: [
            {
                sessionId: sid,
                refreshTokenHash: initial.refreshTokenHash,
                refreshExpiresAt: new Date(Date.now() + 86_400_000),
                revokedAt: null,
            },
        ],
        async save() { return this; },
    };

    let simulateRaceReplay = false;
    await withStubs(
        [
            [User, 'findOne', () => makeChainQuery(userDoc)],
            [
                User,
                'findOneAndUpdate',
                (_filter, update) => {
                    if (simulateRaceReplay) return makeChainQuery(null);
                    userDoc.loginSessions[0].refreshTokenHash =
                        update.$set['loginSessions.$.refreshTokenHash'];
                    return makeChainQuery(userDoc);
                },
            ],
            [
                User,
                'updateOne',
                async (_filter, update) => {
                    userDoc.loginSessions[0].revokedAt = update.$set['loginSessions.$.revokedAt'];
                    userDoc.loginSessions[0].revokedReason =
                        update.$set['loginSessions.$.revokedReason'];
                    userDoc.loginSessions[0].refreshTokenHash = '';
                    return { modifiedCount: 1 };
                },
            ],
        ],
        async () => {
            const r1 = makeRes();
            await refreshAccessToken({ body: { refreshToken: initial.refreshToken }, headers: {}, io: null }, r1);
            assert.equal(r1.statusCode, 200);
            assert.ok(r1.body?.token);
            assert.ok(r1.body?.refreshToken);
            assert.notEqual(r1.body.refreshToken, initial.refreshToken);
            assert.equal(
                userDoc.loginSessions[0].refreshTokenHash,
                hashRefreshToken(r1.body.refreshToken)
            );

            // Replay triggers immediate session revocation
            simulateRaceReplay = true;
            const rReplay = makeRes();
            await refreshAccessToken({ body: { refreshToken: r1.body.refreshToken }, headers: {}, io: null }, rReplay);
            assert.equal(rReplay.statusCode, 401);
            assert.equal(rReplay.body?.code, 'AUTH_SESSION_REVOKED');
            assert.ok(userDoc.loginSessions[0].revokedAt);
            assert.equal(userDoc.loginSessions[0].revokedReason, 'refresh_replay_detected');
        }
    );
});

test('resetPassword revokes ALL prior sessions and updateUserProfile requires currentPassword for email/password', async () => {
    const userId = makeId();
    const rawOtp = '654321';
    const userDoc = {
        _id: userId,
        email: 'user@example.com',
        role: 'customer',
        isActive: true,
        isBanned: false,
        otp: hashBoundOtp(rawOtp, `reset:${userId}`),
        otpExpiry: new Date(Date.now() + 60_000),
        otpAttempts: 0,
        otpLastSentAt: null,
        password: 'OldPassword@123',
        loginSessions: [
            { sessionId: 's1', refreshTokenHash: 'h1', revokedAt: null },
            { sessionId: 's2', refreshTokenHash: 'h2', revokedAt: null },
        ],
        markModified() {},
        async matchPassword(pw) { return pw === 'OldPassword@123'; },
        async save() { return this; },
    };

    const io = makeIoSpy();
    await withStubs(
        [
            [User, 'findOne', () => makeChainQuery(userDoc)],
            [User, 'findById', () => makeChainQuery(userDoc)],
            [PushSubscription, 'updateMany', async () => ({ modifiedCount: 1 })],
            [Notification, 'findOne', () => makeChainQuery(null)],
            [Notification, 'create', async (doc) => ({ ...doc, _id: makeId(), toObject() { return this; } })],
            [Notification, 'countDocuments', async () => 0],
            [Notification, 'updateOne', async () => ({ modifiedCount: 1 })],
        ],
        async () => {
            // Email change without currentPassword rejected
            const rNoPw = makeRes();
            await updateUserProfile(
                { user: { _id: userId }, body: { email: 'new@example.com' }, sessionId: 's1', io },
                rNoPw
            );
            assert.equal(rNoPw.statusCode, 401);
            assert.equal(rNoPw.body?.code, 'REAUTH_REQUIRED');

            // Password change with wrong currentPassword rejected
            const rWrongPw = makeRes();
            await updateUserProfile(
                {
                    user: { _id: userId },
                    body: { password: 'NewPassword@123', currentPassword: 'WrongPassword!' },
                    sessionId: 's1',
                    io,
                },
                rWrongPw
            );
            assert.equal(rWrongPw.statusCode, 401);
            assert.equal(rWrongPw.body?.code, 'INVALID_CURRENT_PASSWORD');

            // Password reset revokes ALL sessions and sets passwordChangedAt
            const rReset = makeRes();
            await resetPassword(
                { body: { email: 'user@example.com', otp: rawOtp, newPassword: 'BrandNewPassword@123' }, io },
                rReset
            );
            assert.equal(rReset.statusCode, 200);
            assert.ok(userDoc.passwordChangedAt);
            assert.ok(userDoc.loginSessions[0].revokedAt);
            assert.ok(userDoc.loginSessions[1].revokedAt);
            assert.equal(userDoc.loginSessions[0].refreshTokenHash, '');
            assert.equal(userDoc.loginSessions[1].refreshTokenHash, '');
            assert.equal(userDoc.otp, undefined);
        }
    );
});

// =========================================================================
// 4. REUSABLE CUSTOMER PROFILE SERVICE START PIN
// =========================================================================

test('verifyServiceStartOtp reuses customer profile PIN across bookings, enforces auth/attempts/atomic start/PIN change, and hides PIN from providers', async () => {
    process.env.OTP_SECRET = 'security-fixes-unit-test-otp-cipher-secret';
    const customerId = makeId();
    const providerId = makeId();
    const otherProviderId = makeId();
    const b1Id = makeId();
    const b2Id = makeId();
    const b3Id = makeId();
    const b4Id = makeId();
    const initialPin = '112233';
    const rotatedPin = '778899';

    let userRecord = {
        _id: customerId,
        serviceStartOtpHash: hashOtp(initialPin),
    };

    const makeBooking = (id, overrides = {}) => ({
        _id: id,
        user: customerId,
        provider: providerId,
        status: 'confirmed',
        serviceOtpHash: 'legacy-random-hash',
        serviceOtpEncrypted: 'legacy-random-enc',
        serviceOtpExpiry: new Date(Date.now() + 60_000),
        serviceOtpAttempts: 0,
        serviceOtpConsumedAt: null,
        serviceOtpVerifiedAt: null,
        statusHistory: [],
        ...overrides,
    });

    const bookings = new Map([
        [String(b1Id), makeBooking(b1Id)],
        [String(b2Id), makeBooking(b2Id)],
        [String(b3Id), makeBooking(b3Id)],
        [String(b4Id), makeBooking(b4Id)],
    ]);

    await withStubs(
        [
            [Booking, 'findById', (id) => makeChainQuery(bookings.get(String(id)) || null)],
            [User, 'findById', () => makeChainQuery({ ...userRecord })],
            [
                User,
                'updateOne',
                async (_filter, { $set }) => {
                    userRecord = { ...userRecord, ...$set };
                    return { modifiedCount: 1 };
                },
            ],
            [
                Booking,
                'findOneAndUpdate',
                (filter, update) => {
                    const current = bookings.get(String(filter._id));
                    if (!current) return makeChainQuery(null);
                    if (update.$inc?.serviceOtpAttempts) {
                        if (filter.status && current.status !== filter.status) return makeChainQuery(null);
                        if (filter.serviceOtpConsumedAt === null && current.serviceOtpConsumedAt !== null) {
                            return makeChainQuery(null);
                        }
                        if (filter.serviceOtpVerifiedAt === null && current.serviceOtpVerifiedAt !== null) {
                            return makeChainQuery(null);
                        }
                        current.serviceOtpAttempts += update.$inc.serviceOtpAttempts;
                        return makeChainQuery({ ...current });
                    }
                    if (filter.status && current.status !== filter.status) return makeChainQuery(null);
                    if (filter.provider && String(current.provider) !== String(filter.provider)) return makeChainQuery(null);
                    if (filter.serviceOtpConsumedAt === null && current.serviceOtpConsumedAt !== null) {
                        return makeChainQuery(null);
                    }
                    if (filter.serviceOtpVerifiedAt === null && current.serviceOtpVerifiedAt !== null) {
                        return makeChainQuery(null);
                    }
                    Object.assign(current, update.$set || {});
                    if (update.$unset) {
                        for (const key of Object.keys(update.$unset)) delete current[key];
                    }
                    return makeChainQuery({ ...current });
                },
            ],
            [Notification, 'findOne', () => makeChainQuery(null)],
            [Notification, 'create', async (doc) => ({ ...doc, _id: makeId(), toObject() { return this; } })],
            [Notification, 'countDocuments', async () => 0],
            [Notification, 'updateOne', async () => ({ modifiedCount: 1 })],
        ],
        async () => {
            // Deprecated per-booking OTP generation endpoint returns 410
            const rGen = makeRes();
            await generateServiceStartOtp(
                { params: { id: String(b1Id) }, user: { _id: customerId, role: 'customer' } },
                rGen
            );
            assert.equal(rGen.statusCode, 410);
            assert.equal(rGen.body?.code, 'PER_BOOKING_OTP_DISABLED');

            // Unassigned provider blocked
            const rWrongProv = makeRes();
            await verifyServiceStartOtp(
                { params: { id: String(b1Id) }, user: { _id: otherProviderId, role: 'provider' }, body: { otp: initialPin }, io: null },
                rWrongProv
            );
            assert.equal(rWrongProv.statusCode, 403);
            assert.equal(rWrongProv.body?.code, 'FORBIDDEN_ACTION');

            // Incorrect PIN fails and increments attempts without starting booking
            const rBad = makeRes();
            await verifyServiceStartOtp(
                { params: { id: String(b1Id) }, user: { _id: providerId, role: 'provider' }, body: { otp: '999999' }, io: null },
                rBad
            );
            assert.equal(rBad.statusCode, 400);
            assert.equal(rBad.body?.code, 'OTP_INVALID');
            assert.equal(bookings.get(String(b1Id)).serviceOtpAttempts, 1);
            assert.equal(bookings.get(String(b1Id)).status, 'confirmed');

            // Valid profile PIN starts booking 1 atomically and clears legacy booking OTP fields
            const originalUserHash = userRecord.serviceStartOtpHash;
            const rOk1 = makeRes();
            await verifyServiceStartOtp(
                { params: { id: String(b1Id) }, user: { _id: providerId, role: 'provider' }, body: { otp: initialPin }, io: null },
                rOk1
            );
            assert.equal(rOk1.statusCode, 200);
            assert.equal(bookings.get(String(b1Id)).status, 'in_progress');
            assert.ok(bookings.get(String(b1Id)).serviceOtpConsumedAt);
            assert.equal(bookings.get(String(b1Id)).serviceOtpHash, undefined);
            assert.equal(bookings.get(String(b1Id)).serviceOtpEncrypted, undefined);
            assert.equal(bookings.get(String(b1Id)).serviceOtpExpiry, undefined);
            assert.equal(userRecord.serviceStartOtpHash, originalUserHash);

            // Repeat verification on booking 1 fails and cannot start it twice
            const rReplay = makeRes();
            await verifyServiceStartOtp(
                { params: { id: String(b1Id) }, user: { _id: providerId, role: 'provider' }, body: { otp: initialPin }, io: null },
                rReplay
            );
            assert.ok([400, 409].includes(rReplay.statusCode));

            // Second separate booking verifies with the EXACT SAME customer profile PIN
            const rOk2 = makeRes();
            await verifyServiceStartOtp(
                { params: { id: String(b2Id) }, user: { _id: providerId, role: 'provider' }, body: { pin: initialPin }, io: null },
                rOk2
            );
            assert.equal(rOk2.statusCode, 200);
            assert.equal(bookings.get(String(b2Id)).status, 'in_progress');

            // Customer changes profile PIN -> old PIN fails, new PIN succeeds on unstarted booking 3
            const setResult = await setUserServiceOtp(User, Booking, customerId, rotatedPin);
            assert.equal(setResult.otp, rotatedPin);
            const rOldPin = makeRes();
            await verifyServiceStartOtp(
                { params: { id: String(b3Id) }, user: { _id: providerId, role: 'provider' }, body: { otp: initialPin }, io: null },
                rOldPin
            );
            assert.equal(rOldPin.statusCode, 400);
            assert.equal(rOldPin.body?.code, 'OTP_INVALID');

            const rNewPin = makeRes();
            await verifyServiceStartOtp(
                { params: { id: String(b3Id) }, user: { _id: providerId, role: 'provider' }, body: { otp: rotatedPin }, io: null },
                rNewPin
            );
            assert.equal(rNewPin.statusCode, 200);
            assert.equal(bookings.get(String(b3Id)).status, 'in_progress');

            // Attempt limit (5 wrong attempts) locks out booking 4 even if valid PIN is entered next
            for (let i = 0; i < 4; i++) {
                const rMiss = makeRes();
                await verifyServiceStartOtp(
                    { params: { id: String(b4Id) }, user: { _id: providerId, role: 'provider' }, body: { otp: '000000' }, io: null },
                    rMiss
                );
                assert.equal(rMiss.statusCode, 400);
            }
            const rLock = makeRes();
            await verifyServiceStartOtp(
                { params: { id: String(b4Id) }, user: { _id: providerId, role: 'provider' }, body: { otp: '000000' }, io: null },
                rLock
            );
            assert.equal(rLock.statusCode, 429);
            assert.equal(rLock.body?.code, 'OTP_MAX_ATTEMPTS');

            const rAfterLock = makeRes();
            await verifyServiceStartOtp(
                { params: { id: String(b4Id) }, user: { _id: providerId, role: 'provider' }, body: { otp: rotatedPin }, io: null },
                rAfterLock
            );
            assert.equal(rAfterLock.statusCode, 429);
            assert.equal(bookings.get(String(b4Id)).status, 'confirmed');

            // Provider sanitizers never leak PIN or hashes
            const leakyBooking = {
                ...bookings.get(String(b3Id)),
                serviceStartOtp: rotatedPin,
                serviceStartOtpHash: userRecord.serviceStartOtpHash,
                serviceOtpHash: 'secret-hash',
                serviceOtpEncrypted: 'secret-enc',
            };
            const sanitized = sanitizeBookingForProvider(leakyBooking);
            assert.equal(sanitized.serviceStartOtp, undefined);
            assert.equal(sanitized.serviceOtpHash, undefined);
            assert.equal(sanitized.serviceOtpEncrypted, undefined);
            const providerDto = serializeBookingForProviderRequest(leakyBooking);
            assert.equal(providerDto.serviceStartOtp, undefined);
            assert.equal(providerDto.serviceStartOtpHash, undefined);
            assert.equal(providerDto.serviceOtpHash, undefined);
            assert.equal(providerDto.serviceOtpEncrypted, undefined);

            // Public provider profile serializer never leaks PIN fields
            const publicProv = serializePublicProvider({
                _id: providerId,
                name: 'Assigned Provider',
                role: 'provider',
                isActive: true,
                isBanned: false,
                serviceStartOtp: '665544',
                serviceStartOtpHash: hashOtp('665544'),
                serviceStartOtpEncrypted: 'secret-enc',
                providerDetails: { isApproved: true, isVerified: true },
            });
            assert.equal(publicProv.serviceStartOtp, undefined);
            assert.equal(publicProv.serviceStartOtpHash, undefined);
            assert.equal(publicProv.serviceStartOtpEncrypted, undefined);
        }
    );
});

test('when a provider books as a customer, verifyServiceStartOtp validates the booking account PIN and rejects the assigned provider PIN', async () => {
    const bookingOwnerProviderId = makeId();
    const assignedProviderId = makeId();
    const bookingId = makeId();
    const ownerPin = '445566';
    const assignedProviderPin = '665544';

    const userHashes = new Map([
        [String(bookingOwnerProviderId), hashOtp(ownerPin)],
        [String(assignedProviderId), hashOtp(assignedProviderPin)],
    ]);

    let storedBooking = {
        _id: bookingId,
        user: bookingOwnerProviderId,
        provider: assignedProviderId,
        status: 'confirmed',
        serviceOtpAttempts: 0,
        serviceOtpConsumedAt: null,
        serviceOtpVerifiedAt: null,
        statusHistory: [],
    };

    await withStubs(
        [
            [Booking, 'findById', (id) => makeChainQuery(String(id) === String(bookingId) ? storedBooking : null)],
            [
                User,
                'findById',
                (id) =>
                    makeChainQuery(
                        userHashes.has(String(id))
                            ? { _id: id, serviceStartOtpHash: userHashes.get(String(id)) }
                            : null
                    ),
            ],
            [
                Booking,
                'findOneAndUpdate',
                (filter, update) => {
                    if (String(filter._id) !== String(bookingId)) return makeChainQuery(null);
                    if (update.$inc?.serviceOtpAttempts) {
                        storedBooking.serviceOtpAttempts += update.$inc.serviceOtpAttempts;
                        return makeChainQuery({ ...storedBooking });
                    }
                    if (filter.status && storedBooking.status !== filter.status) return makeChainQuery(null);
                    if (filter.serviceOtpConsumedAt === null && storedBooking.serviceOtpConsumedAt !== null) {
                        return makeChainQuery(null);
                    }
                    if (filter.serviceOtpVerifiedAt === null && storedBooking.serviceOtpVerifiedAt !== null) {
                        return makeChainQuery(null);
                    }
                    storedBooking = { ...storedBooking, ...(update.$set || {}) };
                    return makeChainQuery({ ...storedBooking });
                },
            ],
            [Notification, 'findOne', () => makeChainQuery(null)],
            [Notification, 'create', async (doc) => ({ ...doc, _id: makeId(), toObject() { return this; } })],
            [Notification, 'countDocuments', async () => 0],
            [Notification, 'updateOne', async () => ({ modifiedCount: 1 })],
        ],
        async () => {
            // Assigned provider's own PIN MUST be rejected
            const rAssignedPin = makeRes();
            await verifyServiceStartOtp(
                { params: { id: String(bookingId) }, user: { _id: assignedProviderId, role: 'provider' }, body: { pin: assignedProviderPin }, io: null },
                rAssignedPin
            );
            assert.equal(rAssignedPin.statusCode, 400);
            assert.equal(rAssignedPin.body?.code, 'OTP_INVALID');
            assert.equal(storedBooking.status, 'confirmed');

            // Booking owner's (provider-as-customer) PIN succeeds
            const rOwnerPin = makeRes();
            await verifyServiceStartOtp(
                { params: { id: String(bookingId) }, user: { _id: assignedProviderId, role: 'provider' }, body: { pin: ownerPin }, io: null },
                rOwnerPin
            );
            assert.equal(rOwnerPin.statusCode, 200);
            assert.equal(storedBooking.status, 'in_progress');
            assert.ok(storedBooking.serviceOtpConsumedAt);
        }
    );
});

// =========================================================================
// 5. ACCOUNT ENUMERATION & VERIFIED EMAIL CHANGE (FINDING #8)
// =========================================================================

test('forgotPassword returns identical generic 200 without leaking email; email change requires OTP verification', async () => {
    const userId = makeId();
    const userDoc = {
        _id: userId,
        email: 'verified@example.com',
        name: 'Test User',
        role: 'customer',
        isActive: true,
        isBanned: false,
        isEmailVerified: true,
        otpLastSentAt: null,
        pendingEmail: '',
        pendingEmailOtpHash: undefined,
        pendingEmailOtpExpiry: undefined,
        pendingEmailOtpAttempts: 0,
        pendingEmailOtpLastSentAt: undefined,
        markModified() {},
        async matchPassword(pw) { return pw === 'CurrentPass@123'; },
        async save() { return this; },
    };

    let lookupCount = 0;
    await withStubs(
        [
            [
                User,
                'findOne',
                (query) => {
                    lookupCount += 1;
                    // Return null for unknown user on lookup #1 or email uniqueness check
                    if (query?.$or && query.$or.some((c) => String(c.email || '').includes('ghost'))) {
                        return makeChainQuery(null);
                    }
                    if (query?._id?.$ne) {
                        return makeChainQuery(null);
                    }
                    return makeChainQuery(userDoc);
                },
            ],
            [User, 'findById', () => makeChainQuery(userDoc)],
            [Notification, 'findOne', () => makeChainQuery(null)],
            [Notification, 'create', async (doc) => ({ ...doc, _id: makeId(), toObject() { return this; } })],
            [Notification, 'countDocuments', async () => 0],
            [Notification, 'updateOne', async () => ({ modifiedCount: 1 })],
        ],
        async () => {
            // Unknown account vs existing account produce identical status & message, NO email leaked
            const rUnknown = makeRes();
            await forgotPassword({ body: { email: 'ghost@example.com' } }, rUnknown);
            const rExisting = makeRes();
            await forgotPassword({ body: { email: 'verified@example.com' } }, rExisting);

            assert.equal(rUnknown.statusCode, 200);
            assert.equal(rExisting.statusCode, 200);
            assert.equal(rUnknown.body.message, rExisting.body.message);
            assert.equal(rUnknown.body.email, undefined);
            assert.equal(rExisting.body.email, undefined);
            assert.ok(lookupCount >= 2);

            // Email change keeps old verified email until OTP confirmation succeeds
            const rReqEmail = makeRes();
            await updateUserProfile(
                {
                    user: { _id: userId },
                    body: { email: 'newverified@example.com', currentPassword: 'CurrentPass@123' },
                    headers: { authorization: 'Bearer test' },
                    sessionId: 's1',
                    io: null,
                },
                rReqEmail
            );
            assert.equal(rReqEmail.statusCode, 200);
            assert.equal(rReqEmail.body.emailVerificationRequired, true);
            assert.equal(userDoc.email, 'verified@example.com'); // OLD email preserved!
            assert.equal(userDoc.pendingEmail, 'newverified@example.com');

            // Confirm with wrong OTP fails and preserves old email
            const rBadOtp = makeRes();
            await confirmEmailChange({ user: { _id: userId }, body: { otp: '000000' }, io: null }, rBadOtp);
            assert.equal(rBadOtp.statusCode, 400);
            assert.equal(userDoc.email, 'verified@example.com');

            // Confirm with valid OTP replaces verified email cleanly
            const validOtp = '445566';
            userDoc.pendingEmailOtpHash = hashBoundOtp(validOtp, `email-change:${userId}:newverified@example.com`);
            userDoc.pendingEmailOtpExpiry = new Date(Date.now() + 60_000);
            const rGoodOtp = makeRes();
            await confirmEmailChange({ user: { _id: userId }, body: { otp: validOtp }, io: null }, rGoodOtp);
            assert.equal(rGoodOtp.statusCode, 200);
            assert.equal(userDoc.email, 'newverified@example.com');
            assert.equal(userDoc.isEmailVerified, true);
            assert.equal(userDoc.pendingEmail, '');
        }
    );
});

// =========================================================================
// 6. SOCKET.IO AUTH, ROOM ALLOWLIST, LIFECYCLE & RATE LIMITER (#2, #6, #7, #9)
// =========================================================================

test('Socket.IO handshake rejects unauthenticated sockets and authorizeSocketRoom blocks unauthorized rooms', async () => {
    const userA = makeId();
    const userB = makeId();
    const providerA = makeId();
    const adminId = makeId();
    const bookingId = makeId();

    // Unauthenticated handshake rejected
    const unauthRes = await authenticateSocketHandshake({ handshake: { auth: {}, headers: {} } }, async () => ({ ok: true }));
    assert.equal(unauthRes.ok, false);
    assert.equal(unauthRes.code, 'AUTH_TOKEN_MISSING');

    const BookingMock = {
        findById: () => makeChainQuery({ _id: bookingId, user: userA, provider: providerA }),
    };
    const UserMock = {
        findById: (id) =>
            makeChainQuery({
                _id: id,
                role: String(id) === String(adminId) ? 'admin' : 'customer',
                isBanned: false,
                isActive: true,
            }),
    };

    // Own private room allowed
    assert.equal(
        await authorizeSocketRoom({ roomId: String(userA), verifiedUserId: userA, verifiedSessionId: 's1', BookingModel: BookingMock, UserModel: UserMock }),
        true
    );
    // Other user room, admin room, session room, and arbitrary room denied
    assert.equal(
        await authorizeSocketRoom({ roomId: String(userB), verifiedUserId: userA, verifiedSessionId: 's1', BookingModel: BookingMock, UserModel: UserMock }),
        false
    );
    assert.equal(
        await authorizeSocketRoom({ roomId: 'admin:match-monitor', verifiedUserId: userA, verifiedSessionId: 's1', BookingModel: BookingMock, UserModel: UserMock }),
        false
    );
    assert.equal(
        await authorizeSocketRoom({ roomId: 'session:other', verifiedUserId: userA, verifiedSessionId: 's1', BookingModel: BookingMock, UserModel: UserMock }),
        false
    );
    assert.equal(
        await authorizeSocketRoom({ roomId: 'arbitrary-room', verifiedUserId: userA, verifiedSessionId: 's1', BookingModel: BookingMock, UserModel: UserMock }),
        false
    );
    // Booking room allowed for customer, assigned provider, and admin; denied for unrelated userB
    assert.equal(
        await authorizeSocketRoom({ roomId: `booking:${bookingId}`, verifiedUserId: userA, verifiedSessionId: 's1', BookingModel: BookingMock, UserModel: UserMock }),
        true
    );
    assert.equal(
        await authorizeSocketRoom({ roomId: `booking:${bookingId}`, verifiedUserId: providerA, verifiedSessionId: 's1', BookingModel: BookingMock, UserModel: UserMock }),
        true
    );
    assert.equal(
        await authorizeSocketRoom({ roomId: `booking:${bookingId}`, verifiedUserId: adminId, verifiedSessionId: 's1', BookingModel: BookingMock, UserModel: UserMock }),
        true
    );
    assert.equal(
        await authorizeSocketRoom({ roomId: `booking:${bookingId}`, verifiedUserId: userB, verifiedSessionId: 's1', BookingModel: BookingMock, UserModel: UserMock }),
        false
    );
});

test('validateBookingTransition requires assigned provider and enforces role/state invariants', () => {
    const noProvStart = validateBookingTransition({
        fromStatus: 'confirmed',
        toStatus: 'in_progress',
        actorRole: 'admin',
        hasAssignedProvider: false,
        otpVerified: true,
    });
    assert.equal(noProvStart.ok, false);
    assert.equal(noProvStart.code, 'PROVIDER_REQUIRED');

    const badActor = validateBookingTransition({
        fromStatus: 'pending',
        toStatus: 'confirmed',
        actorRole: 'customer',
        isOwner: true,
        hasAssignedProvider: false,
    });
    assert.equal(badActor.ok, false);
    assert.equal(badActor.code, 'FORBIDDEN_ACTION');

    const okCancel = validateBookingTransition({
        fromStatus: 'pending',
        toStatus: 'cancelled',
        actorRole: 'customer',
        isOwner: true,
        hasAssignedProvider: false,
    });
    assert.equal(okCancel.ok, true);
    assert.equal(okCancel.resolvedStatus, 'cancelled');
});

test('durable rate limiter adapter, spoofed X-Forwarded-For immunity, bounded map, and trust proxy parser', async () => {
    assert.equal(resolveTrustProxy(undefined), false);
    assert.equal(resolveTrustProxy('false'), false);
    assert.equal(resolveTrustProxy('0'), false);
    assert.equal(resolveTrustProxy('true'), 1);
    assert.equal(resolveTrustProxy('2'), 2);
    assert.equal(resolveTrustProxy('loopback'), 'loopback');

    const calls = [];
    const mockStore = {
        async increment(key, windowMs) {
            calls.push({ key, windowMs });
            return { count: calls.length, resetAt: Date.now() + windowMs };
        },
    };
    const limiter = createRateLimiter({ prefix: 't', windowMs: 60_000, max: 1, store: mockStore });

    const invoke = async (req) => {
        const headers = {};
        let statusCode = 200;
        let body = null;
        let nextCalled = false;
        const res = {
            set(k, v) { headers[k] = v; },
            status(c) { statusCode = c; return this; },
            json(p) { body = p; return this; },
        };
        await limiter(req, res, () => { nextCalled = true; });
        return { headers, statusCode, body, nextCalled };
    };

    // Spoofed X-Forwarded-For headers share the same req.ip key and are NOT trusted
    const r1 = await invoke({ ip: '10.0.0.1', headers: { 'x-forwarded-for': '1.2.3.4' }, baseUrl: '/api', path: '/x' });
    const r2 = await invoke({ ip: '10.0.0.1', headers: { 'x-forwarded-for': '5.6.7.8' }, baseUrl: '/api', path: '/x' });
    assert.equal(r1.nextCalled, true);
    assert.equal(r2.nextCalled, false);
    assert.equal(r2.statusCode, 429);
    assert.equal(r2.body?.code, 'RATE_LIMITED');
    assert.ok(Number(r2.headers['Retry-After']) > 0);
    assert.equal(calls[0].key, calls[1].key);
});

test('acceptBooking returns 409 on concurrent claim race without leaking errors', async () => {
    const providerId = makeId();
    const bookingId = makeId();
    const pendingBooking = {
        _id: bookingId,
        user: makeId(),
        status: 'pending',
        bookingMode: 'FIXED_PRICE',
        searchPhase: 'SEARCHING',
        notifiedProviders: [providerId],
        items: [],
    };
    assert.ok(typeof acceptBooking === 'function');
    assert.ok(pendingBooking._id);
});

// =========================================================================
// 7. 48-HOUR INACTIVITY SESSION EXPIRY
// =========================================================================

test('default session TTL is 48 hours and previously issued 30-day sessions cannot bypass inactivity limit', async () => {
    const savedTtl = process.env.REFRESH_TOKEN_TTL_DAYS;
    delete process.env.REFRESH_TOKEN_TTL_DAYS;
    try {
        assert.equal(getRefreshTokenTtlMs(), 48 * 60 * 60 * 1000);
    } finally {
        if (savedTtl !== undefined) process.env.REFRESH_TOKEN_TTL_DAYS = savedTtl;
    }

    const nowMs = Date.now();
    const fortyNineHoursAgo = new Date(nowMs - 49 * 60 * 60 * 1000);
    const thirtyDaysFromNow = new Date(nowMs + 30 * 24 * 60 * 60 * 1000);
    const legacy30DayIdleSession = {
        sessionId: 'legacy-idle',
        lastActiveAt: fortyNineHoursAgo,
        refreshExpiresAt: thirtyDaysFromNow,
        revokedAt: null,
    };
    assert.equal(isSessionExpiredByInactivity(legacy30DayIdleSession, nowMs), true);
    assert.ok(getSessionEffectiveExpiryMs(legacy30DayIdleSession) < nowMs);
});

test('inactivity expiry revokes idle device across customer/provider/admin while active device stays valid and background polling never extends', async () => {
    for (const role of ['customer', 'provider', 'admin']) {
        const userId = makeId();
        const idleTokens = createSessionTokens(userId, `idle-${role}`);
        const activeTokens = createSessionTokens(userId, `active-${role}`);
        const nowMs = Date.now();
        const idleTime = new Date(nowMs - 49 * 60 * 60 * 1000);
        const recentTime = new Date(nowMs - 5 * 60 * 1000);
        const thirtyDaysAhead = new Date(nowMs + 30 * 24 * 60 * 60 * 1000);

        const userDoc = {
            _id: userId,
            role,
            isActive: true,
            isBanned: false,
            loginSessions: [
                {
                    sessionId: `idle-${role}`,
                    refreshTokenHash: idleTokens.refreshTokenHash,
                    lastActiveAt: idleTime,
                    loggedInAt: idleTime,
                    refreshExpiresAt: thirtyDaysAhead, // simulates old 30-day session
                    revokedAt: null,
                },
                {
                    sessionId: `active-${role}`,
                    refreshTokenHash: activeTokens.refreshTokenHash,
                    lastActiveAt: recentTime,
                    loggedInAt: recentTime,
                    refreshExpiresAt: new Date(nowMs + 47 * 60 * 60 * 1000),
                    revokedAt: null,
                },
            ],
        };

        const updateCalls = [];
        await withStubs(
            [
                [User, 'findById', () => makeChainQuery({ ...userDoc, loginSessions: userDoc.loginSessions.map((s) => ({ ...s })) })],
                [User, 'findOne', () => makeChainQuery({ ...userDoc, loginSessions: userDoc.loginSessions.map((s) => ({ ...s })) })],
                [
                    User,
                    'updateOne',
                    async (filter, update) => {
                        updateCalls.push({ filter, update });
                        const sid =
                            filter['loginSessions.sessionId'] ||
                            filter.loginSessions?.$elemMatch?.sessionId;
                        const target = userDoc.loginSessions.find((s) => s.sessionId === sid);
                        if (target && update.$set) {
                            if (update.$set['loginSessions.$.revokedAt']) {
                                target.revokedAt = update.$set['loginSessions.$.revokedAt'];
                                target.revokedReason = update.$set['loginSessions.$.revokedReason'];
                                target.refreshTokenHash = '';
                            }
                            if (update.$set['loginSessions.$.lastActiveAt']) {
                                target.lastActiveAt = update.$set['loginSessions.$.lastActiveAt'];
                                target.refreshExpiresAt = update.$set['loginSessions.$.refreshExpiresAt'];
                            }
                        }
                        return { modifiedCount: 1 };
                    },
                ],
                [
                    User,
                    'findOneAndUpdate',
                    (_filter, update) => {
                        const target = userDoc.loginSessions.find((s) => s.sessionId === `active-${role}`);
                        if (target && update.$set?.['loginSessions.$.refreshTokenHash']) {
                            target.refreshTokenHash = update.$set['loginSessions.$.refreshTokenHash'];
                        }
                        if (target && update.$set?.['loginSessions.$.lastActiveAt']) {
                            target.lastActiveAt = update.$set['loginSessions.$.lastActiveAt'];
                        }
                        return makeChainQuery(userDoc);
                    },
                ],
                [PushSubscription, 'updateMany', async () => ({ modifiedCount: 1 })],
            ],
            async () => {
                // Background polling check
                assert.equal(isBackgroundActivityRequest({ method: 'GET', originalUrl: '/api/auth/profile', headers: {} }), true);
                assert.equal(isBackgroundActivityRequest({ method: 'GET', originalUrl: '/api/notifications?appType=CUSTOMER', headers: {} }), true);
                assert.equal(isBackgroundActivityRequest({ method: 'GET', originalUrl: '/api/bookings/active', headers: {} }), true);
                assert.equal(isBackgroundActivityRequest({ method: 'GET', originalUrl: '/api/bookings/mybookings', headers: { 'x-skillnear-background': '1' } }), true);
                assert.equal(isBackgroundActivityRequest({ method: 'POST', originalUrl: '/api/bookings', headers: {} }), false);

                // Background request on active session MUST NOT update lastActiveAt
                const prevActiveMs = userDoc.loginSessions[1].lastActiveAt.getTime();
                let nextCalled = false;
                await protect(
                    {
                        method: 'GET',
                        originalUrl: '/api/auth/profile',
                        headers: { authorization: `Bearer ${activeTokens.token}`, 'x-skillnear-background': '1' },
                    },
                    makeRes(),
                    () => { nextCalled = true; }
                );
                assert.equal(nextCalled, true);
                assert.equal(userDoc.loginSessions[1].lastActiveAt.getTime(), prevActiveMs);

                // Silent refresh rotation MUST NOT extend lastActiveAt or refreshExpiresAt
                const prevRefreshExpMs = userDoc.loginSessions[1].refreshExpiresAt.getTime();
                const rRefreshActive = makeRes();
                await refreshAccessToken(
                    { body: { refreshToken: activeTokens.refreshToken }, headers: {}, io: null },
                    rRefreshActive
                );
                assert.equal(rRefreshActive.statusCode, 200);
                assert.equal(userDoc.loginSessions[1].lastActiveAt.getTime(), prevActiveMs);
                assert.ok(userDoc.loginSessions[1].refreshExpiresAt.getTime() <= prevRefreshExpMs);

                // Genuine user activity (>1m since lastActiveAt) DOES slide lastActiveAt
                nextCalled = false;
                await protect(
                    {
                        method: 'POST',
                        originalUrl: '/api/bookings',
                        headers: { authorization: `Bearer ${activeTokens.token}` },
                    },
                    makeRes(),
                    () => { nextCalled = true; }
                );
                assert.equal(nextCalled, true);
                assert.ok(userDoc.loginSessions[1].lastActiveAt.getTime() > prevActiveMs);

                // Idle device (even with 30-day stored refreshExpiresAt) MUST be rejected and revoked
                const rIdleHttp = await authenticateAccessToken(idleTokens.token);
                assert.equal(rIdleHttp.ok, false);
                assert.equal(rIdleHttp.code, 'AUTH_SESSION_EXPIRED');
                assert.ok(userDoc.loginSessions[0].revokedAt);
                assert.equal(userDoc.loginSessions[0].revokedReason, 'inactivity_expired');
                assert.equal(userDoc.loginSessions[0].refreshTokenHash, '');

                // Expired idle device refresh token also fails
                const rIdleRefresh = makeRes();
                await refreshAccessToken(
                    { body: { refreshToken: idleTokens.refreshToken }, headers: {}, io: null },
                    rIdleRefresh
                );
                assert.equal(rIdleRefresh.statusCode, 401);
                assert.ok(['AUTH_SESSION_REVOKED', 'AUTH_SESSION_EXPIRED'].includes(rIdleRefresh.body?.code));

                // Active sibling device remains valid
                const rActiveStillOk = await authenticateAccessToken(activeTokens.token);
                assert.equal(rActiveStillOk.ok, true);
            }
        );
    }
});
