import test from 'node:test';
import assert from 'node:assert/strict';
import Booking from '../models/Booking.js';
import {
  getCompletionPaymentState,
  generateCompletionPaymentQr,
} from '../controllers/completionPaymentController.js';

const CUSTOMER_ID = '507f1f77bcf86cd799439011';
const PROVIDER_ID = '507f1f77bcf86cd799439012';
const OTHER_PROVIDER_ID = '507f1f77bcf86cd799439013';
const BOOKING_ID = '507f1f77bcf86cd799439021';

const makeRes = () => ({
  statusCode: 200,
  headers: {},
  body: null,
  set(k, v) { this.headers[k] = v; return this; },
  status(c) { this.statusCode = c; return this; },
  json(p) { this.body = p; return this; },
});

const makeChain = (val) => ({
  lean: async () => val,
  select() { return this; },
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

test('getCompletionPaymentState enforces collector auth, hides amount pre-completion, and fails closed without UPI_MERCHANT_VPA', async () => {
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

    // Without UPI_MERCHANT_VPA -> fails closed with no fallback UPI ID
    await withEnv({ UPI_MERCHANT_VPA: undefined }, async () => {
      stored = { ...stored, status: 'completed' };
      const uncfgRes = makeRes();
      await getCompletionPaymentState({ params: { id: BOOKING_ID }, user: { _id: PROVIDER_ID, role: 'provider' } }, uncfgRes);
      assert.equal(uncfgRes.statusCode, 200);
      assert.equal(uncfgRes.body.gateway, 'DIRECT_UPI');
      assert.equal(uncfgRes.body.upiConfigured, false);
      assert.equal(uncfgRes.body.upiVpa, '');
      assert.equal(uncfgRes.body.onlineEligible, false);

      const qrRes = makeRes();
      await generateCompletionPaymentQr({ params: { id: BOOKING_ID }, user: { _id: PROVIDER_ID, role: 'provider' }, body: {} }, qrRes);
      assert.equal(qrRes.statusCode, 503);
      assert.equal(qrRes.body.code, 'UPI_NOT_CONFIGURED');
    });

    await withEnv({ UPI_MERCHANT_VPA: 'skillnear@hdfcbank', UPI_MERCHANT_NAME: 'SkillNear' }, async () => {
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
      assert.equal(compRes.body.gateway, 'DIRECT_UPI');
      assert.equal(compRes.body.upiConfigured, true);
      assert.equal(compRes.body.upiVpa, 'skillnear@hdfcbank');
    });
  } finally {
    Booking.findById = origFindById;
  }
});
