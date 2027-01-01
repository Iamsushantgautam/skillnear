import test from 'node:test';
import assert from 'node:assert/strict';
import Booking from '../models/Booking.js';
import BillingSettings from '../models/BillingSettings.js';
import BillingRule from '../models/BillingRule.js';
import ProviderLedgerEntry from '../models/ProviderLedgerEntry.js';
import { setRazorpayClientOverride } from '../services/paymentGatewayService.js';
import {
  getCompletionPaymentState,
  createCompletionPaymentOrder,
  generateCompletionPaymentQr,
  markCompletionQrPaid,
} from '../controllers/completionPaymentController.js';

const CUSTOMER_ID = '507f1f77bcf86cd799439011';
const PROVIDER_ID = '507f1f77bcf86cd799439012';
const OTHER_PROVIDER_ID = '507f1f77bcf86cd799439013';
const BOOKING_ID = '507f1f77bcf86cd799439021';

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

const makeChain = (val) => ({
  lean: async () => val,
  select() {
    return this;
  },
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

test('getCompletionPaymentState enforces collector auth, hides amount pre-completion, and reports Razorpay mode without mock fallback', async () => {
  const origFindById = Booking.findById;
  let stored = {
    _id: BOOKING_ID,
    serviceOrderId: 'SN-1001',
    user: CUSTOMER_ID,
    provider: PROVIDER_ID,
    status: 'in_progress',
    paymentStatus: 'pending',
    paymentMode: 'Pending',
    paymentMethod: 'pending',
    totalPrice: 649,
    totalPricePaise: 64900,
    serviceOtpVerifiedAt: new Date(),
  };

  try {
    Booking.findById = () => makeChain(stored);

    // Without credentials -> fails closed, no mock gateway fallback
    await withEnv({ RAZORPAY_KEY_ID: undefined, RAZORPAY_KEY_SECRET: undefined, RAZORPAY_QR_ENABLED: undefined }, async () => {
      stored = { ...stored, status: 'completed' };
      const uncfgRes = makeRes();
      await getCompletionPaymentState({ params: { id: BOOKING_ID }, user: { _id: PROVIDER_ID, role: 'provider' } }, uncfgRes);
      assert.equal(uncfgRes.statusCode, 200);
      assert.equal(uncfgRes.body.gatewayConfigured, false);
      assert.equal(uncfgRes.body.onlineEligible, false);
      assert.equal(uncfgRes.body.gateway, 'NONE');
    });

    await withEnv({ RAZORPAY_KEY_ID: 'rzp_test_mockkey', RAZORPAY_KEY_SECRET: 'mocksecret', RAZORPAY_QR_ENABLED: 'false', ALLOW_SIMULATED_DEV_COLLECTION: 'false' }, async () => {
      stored = { ...stored, status: 'in_progress' };
      const custRes = makeRes();
      await getCompletionPaymentState({ params: { id: BOOKING_ID }, user: { _id: CUSTOMER_ID, role: 'customer' } }, custRes);
      assert.equal(custRes.statusCode, 403);

      const otherRes = makeRes();
      await getCompletionPaymentState({ params: { id: BOOKING_ID }, user: { _id: OTHER_PROVIDER_ID, role: 'provider' } }, otherRes);
      assert.equal(otherRes.statusCode, 403);

      const preCompRes = makeRes();
      await getCompletionPaymentState({ params: { id: BOOKING_ID }, user: { _id: PROVIDER_ID, role: 'provider' } }, preCompRes);
      assert.equal(preCompRes.statusCode, 200);
      assert.equal(preCompRes.body.isCompleted, false);
      assert.equal(preCompRes.body.amountDuePaise, 0);
      assert.equal(preCompRes.body.totalPricePaise, null);
      assert.equal(preCompRes.body.cashEligible, false);
      assert.equal(preCompRes.body.onlineEligible, false);

      stored = { ...stored, status: 'completed' };
      const compRes = makeRes();
      await getCompletionPaymentState({ params: { id: BOOKING_ID }, user: { _id: PROVIDER_ID, role: 'provider' } }, compRes);
      assert.equal(compRes.statusCode, 200);
      assert.equal(compRes.body.isCompleted, true);
      assert.equal(compRes.body.amountDuePaise, 64900);
      assert.equal(compRes.body.cashEligible, true);
      assert.equal(compRes.body.onlineEligible, true);
      assert.equal(compRes.body.gateway, 'RAZORPAY');
      assert.equal(compRes.body.gatewayMode, 'TEST');
      assert.equal(compRes.body.isTestMode, true);
      assert.equal(compRes.body.realMoney, false);
      assert.equal(compRes.body.qrSupported, false);
    });
  } finally {
    Booking.findById = origFindById;
  }
});

test('completion Razorpay checkout order reuse, unsupported QR error, official QR capture check, and TEST isolation', async () => {
  const origFindById = Booking.findById;
  const origFindOneAndUpdate = Booking.findOneAndUpdate;
  const origBookingUpdateOne = Booking.updateOne;
  const origSettingsFindById = BillingSettings.findById;
  const origRuleFind = BillingRule.find;
  const origLedgerFind = ProviderLedgerEntry.find;
  const origLedgerCreate = ProviderLedgerEntry.create;

  const ledgerRows = [];
  let createdOrderCount = 0;
  let qrPayments = [];
  let atomicCalls = 0;
  let emitted = [];
  const io = {
    to(room) {
      return {
        emit(evt, payload) {
          emitted.push({ room, evt, payload });
        },
      };
    },
  };

  let booking = null;
  const resetBooking = (overrides = {}) => {
    booking = {
      _id: BOOKING_ID,
      serviceOrderId: 'SN-2002',
      user: CUSTOMER_ID,
      provider: PROVIDER_ID,
      status: 'completed',
      paymentStatus: 'pending',
      paymentMode: 'Pending',
      paymentMethod: 'pending',
      totalPrice: 799,
      totalPricePaise: 79900,
      currency: 'INR',
      serviceOtpVerifiedAt: new Date(Date.now() - 60_000),
      paymentGateway: '',
      paymentGatewayOrderId: '',
      paymentGatewayAmountPaise: null,
      paymentGatewayCurrency: 'INR',
      paymentQrOrderId: '',
      paymentQrImageUrl: '',
      paymentQrExpiresAt: null,
      paymentQrStatus: '',
      paymentQrIsDemo: false,
      isDemoPayment: false,
      demoPaymentStatus: '',
      statusHistory: [],
      async save() {
        return this;
      },
      ...overrides,
    };
  };

  setRazorpayClientOverride({
    orders: {
      create: async (params) => {
        createdOrderCount += 1;
        return {
          id: `order_rzp_${createdOrderCount}`,
          amount: params.amount,
          currency: params.currency,
        };
      },
    },
    qrCode: {
      create: async (params) => ({
        id: 'qr_rzp_official_1',
        image_url: 'https://rzp.io/i/mock-qr',
        status: 'active',
        close_by: params.close_by,
      }),
      fetchAllPayments: async () => ({ items: qrPayments }),
    },
  });

  try {
    Booking.findById = async () => booking;
    Booking.updateOne = async (_filter, { $set }) => {
      Object.assign(booking, $set || {});
      return { matchedCount: 1, modifiedCount: 1 };
    };
    Booking.findOneAndUpdate = async (filter, update) => {
      atomicCalls += 1;
      if (filter.demoPaymentStatus?.$ne === 'paid' && booking.demoPaymentStatus === 'paid') {
        return null;
      }
      Object.assign(booking, update.$set);
      if (update.$push?.statusHistory) {
        booking.statusHistory.push(update.$push.statusHistory);
      }
      return booking;
    };
    BillingSettings.findById = () => makeChain({
      _id: 'global',
      version: 1,
      defaultCustomerTaxBps: 500,
      defaultProviderCommissionBps: 1000,
    });
    BillingRule.find = () => ({ sort() { return this; }, lean: async () => [] });
    ProviderLedgerEntry.find = () => ({ select() { return this; }, session() { return this; }, lean: async () => ledgerRows });
    ProviderLedgerEntry.create = async (doc) => {
      const entry = Array.isArray(doc) ? doc[0] : doc;
      ledgerRows.push(entry);
      return entry;
    };

    // Unconfigured credentials fail closed (503) — never mock fallback
    resetBooking();
    await withEnv({ RAZORPAY_KEY_ID: undefined, RAZORPAY_KEY_SECRET: undefined, RAZORPAY_QR_ENABLED: undefined }, async () => {
      const noCfg = makeRes();
      await createCompletionPaymentOrder(
        { params: { id: BOOKING_ID }, user: { _id: PROVIDER_ID, role: 'provider' }, body: {} },
        noCfg
      );
      assert.equal(noCfg.statusCode, 503);
      assert.equal(noCfg.body.code, 'GATEWAY_NOT_CONFIGURED');
    });

    await withEnv({ RAZORPAY_KEY_ID: 'rzp_test_mockkey', RAZORPAY_KEY_SECRET: 'mocksecret', RAZORPAY_QR_ENABLED: 'false', ALLOW_SIMULATED_DEV_COLLECTION: 'false' }, async () => {
      resetBooking({ status: 'in_progress' });
      const earlyRes = makeRes();
      await createCompletionPaymentOrder(
        { params: { id: BOOKING_ID }, user: { _id: PROVIDER_ID, role: 'provider' }, body: {} },
        earlyRes
      );
      assert.equal(earlyRes.statusCode, 409);

      // Creates official Razorpay order once & reuses on retry
      resetBooking();
      const ord1 = makeRes();
      await createCompletionPaymentOrder(
        { params: { id: BOOKING_ID }, user: { _id: PROVIDER_ID, role: 'provider' }, body: {} },
        ord1
      );
      assert.equal(ord1.statusCode, 201);
      assert.equal(ord1.body.order.gateway, 'RAZORPAY');
      assert.equal(ord1.body.order.isTestMode, true);
      assert.equal(createdOrderCount, 1);

      const ord2 = makeRes();
      await createCompletionPaymentOrder(
        { params: { id: BOOKING_ID }, user: { _id: PROVIDER_ID, role: 'provider' }, body: {} },
        ord2
      );
      assert.equal(ord2.statusCode, 200);
      assert.equal(ord2.body.reused, true);
      assert.equal(ord2.body.order.gatewayOrderId, ord1.body.order.gatewayOrderId);
      assert.equal(createdOrderCount, 1);

      // QR disabled reports clear 503 QR_NOT_SUPPORTED (no fake QR!)
      const qrOff = makeRes();
      await generateCompletionPaymentQr(
        { params: { id: BOOKING_ID }, user: { _id: PROVIDER_ID, role: 'provider' }, body: {} },
        qrOff
      );
      assert.equal(qrOff.statusCode, 503);
      assert.equal(qrOff.body.code, 'QR_NOT_SUPPORTED');
    });

    // When official Razorpay QR is enabled, must NEVER mark paid until Razorpay reports captured INR payment
    await withEnv({ RAZORPAY_KEY_ID: 'rzp_test_mockkey', RAZORPAY_KEY_SECRET: 'mocksecret', RAZORPAY_QR_ENABLED: 'true', ALLOW_SIMULATED_DEV_COLLECTION: 'false' }, async () => {
      resetBooking();
      const qrRes = makeRes();
      await generateCompletionPaymentQr(
        { params: { id: BOOKING_ID }, user: { _id: PROVIDER_ID, role: 'provider' }, body: {} },
        qrRes
      );
      assert.equal(qrRes.statusCode, 201);
      assert.equal(qrRes.body.qr.imageUrl, 'https://rzp.io/i/mock-qr');
      const qrId = qrRes.body.qr.orderId;

      // No captured payment yet -> rejected with 409 PAYMENT_NOT_VERIFIED
      qrPayments = [];
      const unpaidRes = makeRes();
      await markCompletionQrPaid(
        { params: { id: BOOKING_ID, orderId: qrId }, user: { _id: PROVIDER_ID, role: 'provider' }, io },
        unpaidRes
      );
      assert.equal(unpaidRes.statusCode, 409);
      assert.equal(unpaidRes.body.code, 'PAYMENT_NOT_VERIFIED');

      // Captured payment on Razorpay API -> marks TEST-mode isolated paid & records strictly in TEST ledger
      qrPayments = [{ id: 'pay_rzp_qr_1', amount: 79900, currency: 'INR', status: 'captured' }];
      atomicCalls = 0;
      emitted = [];
      const paidRes = makeRes();
      await markCompletionQrPaid(
        { params: { id: BOOKING_ID, orderId: qrId }, user: { _id: PROVIDER_ID, role: 'provider' }, io },
        paidRes
      );
      assert.equal(paidRes.statusCode, 200);
      assert.equal(paidRes.body.confirmed, true);
      assert.equal(paidRes.body.isDemoPayment, true);
      assert.equal(booking.paymentStatus, 'pending', 'Razorpay Test Mode must NEVER set real paymentStatus=paid');
      assert.equal(booking.recordType, 'TEST');
      assert.equal(booking.demoPaymentStatus, 'paid');
      assert.equal(atomicCalls, 1);
      assert.ok(ledgerRows.length > 0 && ledgerRows.every((r) => r.ledgerMode === 'TEST'));
      assert.ok(emitted.some((e) => e.evt === 'bookingUpdate' && e.room === CUSTOMER_ID));
      assert.ok(emitted.some((e) => e.evt === 'settlementUpdated' && e.payload?.ledgerMode === 'TEST'));

      // Replay is idempotent
      const replayRes = makeRes();
      await markCompletionQrPaid(
        { params: { id: BOOKING_ID, orderId: qrId }, user: { _id: PROVIDER_ID, role: 'provider' }, io },
        replayRes
      );
      assert.equal(replayRes.statusCode, 200);
      assert.equal(replayRes.body.alreadyPaid, true);
      assert.equal(atomicCalls, 1);
    });
  } finally {
    setRazorpayClientOverride(null);
    Booking.findById = origFindById;
    Booking.findOneAndUpdate = origFindOneAndUpdate;
    Booking.updateOne = origBookingUpdateOne;
    BillingSettings.findById = origSettingsFindById;
    BillingRule.find = origRuleFind;
    ProviderLedgerEntry.find = origLedgerFind;
    ProviderLedgerEntry.create = origLedgerCreate;
  }
});
