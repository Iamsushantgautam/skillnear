import test from 'node:test';
import assert from 'node:assert/strict';
import Booking from '../models/Booking.js';
import BookingPaymentRecord from '../models/BookingPaymentRecord.js';
import ProviderSettlement from '../models/ProviderSettlement.js';
import BillingSettings from '../models/BillingSettings.js';
import BillingRule from '../models/BillingRule.js';
import BillingAuditLog from '../models/BillingAuditLog.js';
import Invoice from '../models/Invoice.js';
import ProviderLedgerEntry from '../models/ProviderLedgerEntry.js';
import {
    buildBookingUpiQr,
    finalizeBookingOnlinePayment,
} from '../services/paymentFinalizationService.js';
import {
    getCompletionPaymentState,
    generateCompletionPaymentQr,
    submitCompletionPaymentUtr,
} from '../controllers/completionPaymentController.js';

const CUSTOMER_ID = '507f1f77bcf86cd799439011';
const PROVIDER_ID = '507f1f77bcf86cd799439012';
const OTHER_PROVIDER_ID = '507f1f77bcf86cd799439013';
const ADMIN_ID = '507f1f77bcf86cd799439014';
const BOOKING_ID = '507f1f77bcf86cd799439055';

const makeRes = () => ({
    statusCode: 200,
    headers: {},
    body: null,
    set(k, v) { this.headers[k] = v; return this; },
    status(c) { this.statusCode = c; return this; },
    json(p) { this.body = p; return this; },
});

const wrapChain = (val) => ({
    select() { return this; },
    session() { return this; },
    lean: async () =>
        Array.isArray(val)
            ? val.map((x) => (x && typeof x === 'object' ? { ...x } : x))
            : val && typeof val === 'object'
            ? { ...val }
            : val,
    then(resolve, reject) { return Promise.resolve(val).then(resolve, reject); },
});

const withEnv = async (patch, fn) => {
    const prev = {};
    for (const [k, v] of Object.entries(patch)) {
        prev[k] = process.env[k];
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
    }
    try { return await fn(); }
    finally {
        for (const [k, v] of Object.entries(prev)) {
            if (v === undefined) delete process.env[k];
            else process.env[k] = v;
        }
    }
};

test('completionPaymentController enforces UPI_MERCHANT_VPA, UTR submission stays pending, and admin verifies once', async () => {
    const orig = {
        bFindById: Booking.findById,
        bFindOne: Booking.findOne,
        bFindOneAndUpdate: Booking.findOneAndUpdate,
        bUpdateOne: Booking.updateOne,
        rFindOne: BookingPaymentRecord.findOne,
        rCreate: BookingPaymentRecord.create,
        sFindOne: ProviderSettlement.findOne,
        bsFindById: BillingSettings.findById,
        rlFind: BillingRule.find,
        baCreate: BillingAuditLog.create,
        invFindOne: Invoice.findOne,
        lFind: ProviderLedgerEntry.find,
        lFindOne: ProviderLedgerEntry.findOne,
        lCreate: ProviderLedgerEntry.create,
    };

    const records = [];
    const ledger = [];
    const booking = {
        _id: BOOKING_ID,
        serviceOrderId: 'SN-UPI-100',
        user: CUSTOMER_ID,
        provider: PROVIDER_ID,
        status: 'completed',
        paymentStatus: 'pending',
        paymentMode: 'Pending',
        paymentMethod: 'pending',
        subtotal: 1000,
        subtotalPaise: 100000,
        totalPrice: 1000,
        totalPricePaise: 100000,
        discountPaise: 0,
        currency: 'INR',
        serviceOtpVerifiedAt: new Date(Date.now() - 30_000),
        paymentGateway: '',
        upiVpa: '',
        utrNumber: '',
        utrStatus: '',
        utrHistory: [],
        statusHistory: [],
        async save() { return this; },
    };

    try {
        Booking.findById = () => wrapChain(booking);
        Booking.findOne = (filter) =>
            wrapChain(
                filter.utrNumber && booking.utrNumber === filter.utrNumber && String(booking._id) !== String(filter._id?.$ne)
                    ? booking
                    : null
            );
        Booking.updateOne = async (_f, { $set }) => {
            Object.assign(booking, $set || {});
            return { matchedCount: 1, modifiedCount: 1 };
        };
        Booking.findOneAndUpdate = async (filter, update) => {
            if (filter.paymentStatus?.$ne === 'paid' && booking.paymentStatus === 'paid') return null;
            Object.assign(booking, update.$set || {});
            if (update.$push?.statusHistory) booking.statusHistory.push(update.$push.statusHistory);
            return { ...booking };
        };
        BookingPaymentRecord.findOne = (filter) =>
            wrapChain(records.find((r) => (filter.bookingId && String(r.bookingId) === String(filter.bookingId))) || null);
        BookingPaymentRecord.create = async (doc) => {
            if (records.some((r) => String(r.bookingId) === String(doc.bookingId))) {
                const err = new Error('duplicate bookingId'); err.code = 11000; throw err;
            }
            const created = { ...doc };
            records.push(created);
            return created;
        };
        ProviderSettlement.findOne = () => wrapChain(null);
        BillingSettings.findById = () => wrapChain({ _id: 'global', version: 1, defaultCustomerTaxBps: 0, defaultProviderCommissionBps: 2000 });
        BillingRule.find = () => ({ sort() { return this; }, lean: async () => [] });
        BillingAuditLog.create = async (d) => d;
        Invoice.findOne = () => wrapChain(null);
        ProviderLedgerEntry.find = () => wrapChain(ledger);
        ProviderLedgerEntry.findOne = (query) => wrapChain(ledger.find((r) => r.eventId === query.eventId) || null);
        ProviderLedgerEntry.create = async (doc) => {
            const entry = Array.isArray(doc) ? doc[0] : doc;
            if (ledger.some((e) => e.eventId === entry.eventId)) {
                const err = new Error('duplicate eventId'); err.code = 11000; throw err;
            }
            ledger.push(entry);
            return entry;
        };

        // 1. Missing UPI_MERCHANT_VPA fails closed
        await withEnv({ UPI_MERCHANT_VPA: undefined }, async () => {
            const st = makeRes();
            await getCompletionPaymentState({ params: { id: BOOKING_ID }, user: { _id: PROVIDER_ID, role: 'provider' } }, st);
            assert.equal(st.body.upiConfigured, false);
            assert.equal(st.body.onlineEligible, false);

            const qrFail = makeRes();
            await generateCompletionPaymentQr({ params: { id: BOOKING_ID }, user: { _id: PROVIDER_ID, role: 'provider' }, body: {} }, qrFail);
            assert.equal(qrFail.statusCode, 503);
            assert.equal(qrFail.body.code, 'UPI_NOT_CONFIGURED');
        });

        await withEnv({ UPI_MERCHANT_VPA: 'skillnear@icici', UPI_MERCHANT_NAME: 'SkillNear' }, async () => {
            // 2. Rejects unauthorized provider
            const wrongProv = makeRes();
            await submitCompletionPaymentUtr(
                { params: { id: BOOKING_ID }, user: { _id: OTHER_PROVIDER_ID, role: 'provider' }, body: { utrNumber: '412345678901' } },
                wrongProv
            );
            assert.equal(wrongProv.statusCode, 403);

            // 3. Generates QR with exact merchant VPA & amount
            const qrRes = makeRes();
            await generateCompletionPaymentQr({ params: { id: BOOKING_ID }, user: { _id: PROVIDER_ID, role: 'provider' }, body: {} }, qrRes);
            assert.equal(qrRes.statusCode, 201);
            assert.equal(qrRes.body.qr.upiVpa, 'skillnear@icici');
            assert.equal(qrRes.body.qr.amountPaise, 100000);
            assert.ok(qrRes.body.qr.imageUrl.startsWith('data:image/png;base64,'));

            // 4. Rejects deprecated simulated source
            await assert.rejects(
                () => finalizeBookingOnlinePayment({
                    bookingId: BOOKING_ID,
                    actorId: ADMIN_ID,
                    actorRole: 'admin',
                    confirmationSource: 'SIMULATED_DEV_QR_COLLECTED',
                }),
                (err) => err.statusCode === 403 && err.code === 'UNSUPPORTED_CONFIRMATION_SOURCE'
            );

            // 5. Submit UTR keeps payment pending
            const utrRes = makeRes();
            await submitCompletionPaymentUtr(
                { params: { id: BOOKING_ID }, user: { _id: PROVIDER_ID, role: 'provider' }, body: { utrNumber: '412345678901' } },
                utrRes
            );
            assert.equal(utrRes.statusCode, 201);
            assert.equal(utrRes.body.paymentStatus, 'pending');
            assert.equal(utrRes.body.utrStatus, 'PENDING_VERIFICATION');
            assert.equal(booking.paymentStatus, 'pending');
            assert.equal(records.length, 0);

            // 6. Admin verifies UTR -> marks LIVE Paid once & computes exact ₹200 / ₹800 breakdown
            const [resA, resB] = await Promise.all([
                finalizeBookingOnlinePayment({
                    bookingId: BOOKING_ID,
                    actorId: ADMIN_ID,
                    actorRole: 'admin',
                    confirmationSource: 'UPI_ADMIN_VERIFIED',
                    verifiedPaymentReference: '412345678901',
                    verifiedAmountPaise: 100000,
                }),
                finalizeBookingOnlinePayment({
                    bookingId: BOOKING_ID,
                    actorId: ADMIN_ID,
                    actorRole: 'admin',
                    confirmationSource: 'UPI_ADMIN_VERIFIED',
                    verifiedPaymentReference: '412345678901',
                    verifiedAmountPaise: 100000,
                }),
            ]);
            assert.equal(records.length, 1);
            assert.equal(booking.paymentStatus, 'paid');
            assert.equal(resA.ledgerMode, 'LIVE');
            assert.equal(resB.ledgerMode, 'LIVE');
            assert.equal(resA.earnings.companyChargesPaise, 20000);
            assert.equal(resA.earnings.netEarningsPaise, 80000);
            assert.equal(resA.earnings.onlinePayoutCreditedPaise, 80000);
            assert.ok(ledger.every((e) => e.ledgerMode === 'LIVE'));

            const qrHelper = await buildBookingUpiQr({
                booking: { _id: BOOKING_ID, serviceOrderId: 'SN-UPI-100' },
                amountPaise: 50000,
            });
            assert.equal(qrHelper.upiVpa, 'skillnear@icici');
        });
    } finally {
        Booking.findById = orig.bFindById;
        Booking.findOne = orig.bFindOne;
        Booking.findOneAndUpdate = orig.bFindOneAndUpdate;
        Booking.updateOne = orig.bUpdateOne;
        BookingPaymentRecord.findOne = orig.rFindOne;
        BookingPaymentRecord.create = orig.rCreate;
        ProviderSettlement.findOne = orig.sFindOne;
        BillingSettings.findById = orig.bsFindById;
        BillingRule.find = orig.rlFind;
        BillingAuditLog.create = orig.baCreate;
        Invoice.findOne = orig.invFindOne;
        ProviderLedgerEntry.find = orig.lFind;
        ProviderLedgerEntry.findOne = orig.lFindOne;
        ProviderLedgerEntry.create = orig.lCreate;
    }
});
