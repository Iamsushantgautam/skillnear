import test from 'node:test';
import assert from 'node:assert/strict';
import Booking from '../models/Booking.js';
import BookingPaymentRecord from '../models/BookingPaymentRecord.js';
import BillingSettings from '../models/BillingSettings.js';
import BillingRule from '../models/BillingRule.js';
import ProviderLedgerEntry from '../models/ProviderLedgerEntry.js';
import {
    buildBookingUpiQr,
    finalizeBookingOnlinePayment,
    generatePaymentReference,
} from '../services/paymentFinalizationService.js';
import {
    getCompletionPaymentState,
    generateCompletionPaymentQr,
    markCompletionOnlinePaid,
} from '../controllers/completionPaymentController.js';

const CUSTOMER_ID = '507f1f77bcf86cd799439011';
const PROVIDER_ID = '507f1f77bcf86cd799439012';
const OTHER_PROVIDER_ID = '507f1f77bcf86cd799439013';
const BOOKING_ID = '507f1f77bcf86cd799439055';

const makeRes = () => ({
    statusCode: 200,
    headers: {},
    body: null,
    set(k, v) {
        this.headers[k] = v;
        return this;
    },
    status(c) {
        this.statusCode = c;
        return this;
    },
    json(p) {
        this.body = p;
        return this;
    },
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
    try {
        return await fn();
    } finally {
        for (const [k, v] of Object.entries(prev)) {
            if (v === undefined) delete process.env[k];
            else process.env[k] = v;
        }
    }
};

test('generatePaymentReference produces unique unpredictable UUID references', () => {
    const a = generatePaymentReference('SIM');
    const b = generatePaymentReference('SIM');
    assert.match(a, /^SIM-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
    assert.notEqual(a, b);
});

test('buildBookingUpiQr returns inline PNG QR data URL for authoritative amount', async () => {
    const qr = await buildBookingUpiQr({
        booking: { _id: BOOKING_ID, serviceOrderId: 'SN-DEV-QR-1' },
        amountPaise: 100000,
    });
    assert.ok(qr.imageUrl.startsWith('data:image/png;base64,'));
    assert.equal(qr.amountPaise, 100000);
    assert.equal(qr.ref, 'SN-DEV-QR-1');
    assert.equal(qr.realMoney, false);
});

test('simplified online collection marks dev payment Paid once, isolates TEST ledger, computes earnings, and blocks duplicates/prod', async () => {
    const orig = {
        bFindById: Booking.findById,
        bFindOneAndUpdate: Booking.findOneAndUpdate,
        bUpdateOne: Booking.updateOne,
        rFindOne: BookingPaymentRecord.findOne,
        rCreate: BookingPaymentRecord.create,
        sFindById: BillingSettings.findById,
        rlFind: BillingRule.find,
        lFind: ProviderLedgerEntry.find,
        lCreate: ProviderLedgerEntry.create,
    };

    const records = [];
    const ledger = [];
    let booking = {
        _id: BOOKING_ID,
        serviceOrderId: 'SN-SIM-100',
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
        isDemoPayment: false,
        demoPaymentStatus: '',
        statusHistory: [],
        async save() { return this; },
    };

    try {
        Booking.findById = () => wrapChain(booking);
        Booking.updateOne = async (_f, { $set }) => {
            Object.assign(booking, $set || {});
            return { matchedCount: 1, modifiedCount: 1 };
        };
        Booking.findOneAndUpdate = async (filter, update) => {
            if (filter.demoPaymentStatus?.$ne === 'paid' && booking.demoPaymentStatus === 'paid') {
                return null;
            }
            Object.assign(booking, update.$set || {});
            if (update.$push?.statusHistory) booking.statusHistory.push(update.$push.statusHistory);
            return { ...booking };
        };
        BookingPaymentRecord.findOne = (filter) =>
            wrapChain(records.find((r) => String(r.bookingId) === String(filter.bookingId)) || null);
        BookingPaymentRecord.create = async (doc) => {
            if (records.some((r) => String(r.bookingId) === String(doc.bookingId))) {
                const err = new Error('duplicate bookingId');
                err.code = 11000;
                throw err;
            }
            if (records.some((r) => r.paymentReference === doc.paymentReference)) {
                const err = new Error('duplicate paymentReference');
                err.code = 11000;
                throw err;
            }
            const created = { ...doc };
            records.push(created);
            return created;
        };
        BillingSettings.findById = () =>
            wrapChain({
                _id: 'global',
                version: 1,
                defaultCustomerTaxBps: 0,
                defaultProviderCommissionBps: 2000, // 20% commission -> ₹200 charge, ₹800 net
            });
        BillingRule.find = () => ({ sort() { return this; }, lean: async () => [] });
        ProviderLedgerEntry.find = () => wrapChain(ledger);
        ProviderLedgerEntry.create = async (doc) => {
            const entry = Array.isArray(doc) ? doc[0] : doc;
            if (ledger.some((e) => e.eventId === entry.eventId)) {
                const err = new Error('duplicate eventId');
                err.code = 11000;
                throw err;
            }
            ledger.push(entry);
            return entry;
        };

        // 1. Guard: production disables simulated confirmation
        await withEnv({ NODE_ENV: 'production' }, async () => {
            await assert.rejects(
                () =>
                    finalizeBookingOnlinePayment({
                        bookingId: BOOKING_ID,
                        actorId: PROVIDER_ID,
                        actorRole: 'provider',
                        confirmationSource: 'SIMULATED_DEV_QR_COLLECTED',
                    }),
                (err) => err.statusCode === 403 && err.code === 'SIMULATED_COLLECTION_DISABLED'
            );
        });

        await withEnv({ NODE_ENV: 'development', ALLOW_SIMULATED_DEV_COLLECTION: 'true' }, async () => {
            // 2. Requires explicit Payment Collected tick
            const unticked = makeRes();
            await markCompletionOnlinePaid(
                { params: { id: BOOKING_ID }, user: { _id: PROVIDER_ID, role: 'provider' }, body: {} },
                unticked
            );
            assert.equal(unticked.statusCode, 400);
            assert.equal(unticked.body.code, 'PAYMENT_CONFIRMATION_REQUIRED');

            // 3. Rejects unauthorized provider
            const wrongProv = makeRes();
            await markCompletionOnlinePaid(
                {
                    params: { id: BOOKING_ID },
                    user: { _id: OTHER_PROVIDER_ID, role: 'provider' },
                    body: { paymentCollectedConfirmed: true },
                },
                wrongProv
            );
            assert.equal(wrongProv.statusCode, 403);

            // 4. Generates booking-specific QR PNG without Razorpay Checkout
            const qrRes = makeRes();
            await generateCompletionPaymentQr(
                { params: { id: BOOKING_ID }, user: { _id: PROVIDER_ID, role: 'provider' }, body: {} },
                qrRes
            );
            assert.equal(qrRes.statusCode, 201);
            assert.ok(qrRes.body.qr.imageUrl.startsWith('data:image/png;base64,'));
            assert.equal(qrRes.body.qr.amountPaise, 100000);

            // 5. Concurrent duplicate submissions record EXACTLY ONE payment & ONE ledger set
            const [resA, resB] = [makeRes(), makeRes()];
            await Promise.all([
                markCompletionOnlinePaid(
                    {
                        params: { id: BOOKING_ID },
                        user: { _id: PROVIDER_ID, role: 'provider' },
                        body: { paymentCollectedConfirmed: true },
                    },
                    resA
                ),
                markCompletionOnlinePaid(
                    {
                        params: { id: BOOKING_ID },
                        user: { _id: PROVIDER_ID, role: 'provider' },
                        body: { paymentCollectedConfirmed: true },
                    },
                    resB
                ),
            ]);
            assert.equal(resA.statusCode, 200);
            assert.equal(resB.statusCode, 200);
            assert.equal(records.length, 1);
            assert.equal(resA.body.record.paymentReference, resB.body.record.paymentReference);
            assert.match(resA.body.record.paymentReference, /^SIM-/);
            assert.equal(resA.body.record.confirmationSource, 'SIMULATED_DEV_QR_COLLECTED');
            assert.equal(resA.body.record.isSimulated, true);
            assert.equal(resA.body.ledgerMode, 'TEST');
            assert.equal(booking.paymentStatus, 'pending', 'Simulated confirmation must NEVER set live paymentStatus=paid');
            assert.equal(booking.demoPaymentStatus, 'paid');
            assert.equal(booking.paymentMode, 'Online');
            assert.ok(ledger.length > 0 && ledger.every((e) => e.ledgerMode === 'TEST'));

            // Earnings: ₹1,000 gross, ₹200 commission, ₹800 net earnings & payout
            const earnings = resA.body.earnings;
            assert.equal(earnings.grossPaise, 100000);
            assert.equal(earnings.companyChargesPaise, 20000);
            assert.equal(earnings.netEarningsPaise, 80000);
            assert.equal(earnings.onlinePayoutCreditedPaise, 80000);

            // Refresh state returns Paid + recorded ref + earnings breakdown
            const stateRes = makeRes();
            await getCompletionPaymentState(
                { params: { id: BOOKING_ID }, user: { _id: PROVIDER_ID, role: 'provider' } },
                stateRes
            );
            assert.equal(stateRes.statusCode, 200);
            assert.equal(stateRes.body.isSettled, true);
            assert.equal(stateRes.body.demoPaymentReceiptId, records[0].paymentReference);
            assert.equal(stateRes.body.earnings.netEarningsPaise, 80000);

            // Repeat retry after refresh stays strictly idempotent
            const retryRes = makeRes();
            await markCompletionOnlinePaid(
                {
                    params: { id: BOOKING_ID },
                    user: { _id: PROVIDER_ID, role: 'provider' },
                    body: { paymentCollectedConfirmed: true },
                },
                retryRes
            );
            assert.equal(retryRes.body.alreadyPaid, true);
            assert.equal(records.length, 1);
        });

        // 6. Future verified live confirmation path checks reference & exact amount
        await assert.rejects(
            () =>
                finalizeBookingOnlinePayment({
                    bookingId: BOOKING_ID,
                    actorId: PROVIDER_ID,
                    actorRole: 'provider',
                    confirmationSource: 'RAZORPAY_VERIFIED',
                    verifiedPaymentReference: '',
                    verifiedAmountPaise: 100000,
                }),
            (err) => err.statusCode === 400 && err.code === 'VERIFIED_REFERENCE_REQUIRED'
        );
        await assert.rejects(
            () =>
                finalizeBookingOnlinePayment({
                    bookingId: BOOKING_ID,
                    actorId: PROVIDER_ID,
                    actorRole: 'provider',
                    confirmationSource: 'BANK_VERIFIED',
                    verifiedPaymentReference: 'utr_12345',
                    verifiedAmountPaise: 50000,
                }),
            (err) => err.statusCode === 400 && err.code === 'PAYMENT_AMOUNT_MISMATCH'
        );
    } finally {
        Booking.findById = orig.bFindById;
        Booking.findOneAndUpdate = orig.bFindOneAndUpdate;
        Booking.updateOne = orig.bUpdateOne;
        BookingPaymentRecord.findOne = orig.rFindOne;
        BookingPaymentRecord.create = orig.rCreate;
        BillingSettings.findById = orig.sFindById;
        BillingRule.find = orig.rlFind;
        ProviderLedgerEntry.find = orig.lFind;
        ProviderLedgerEntry.create = orig.lCreate;
    }
});
