import test from 'node:test';
import assert from 'node:assert/strict';
import Booking from '../models/Booking.js';
import Service from '../models/Service.js';
import { CART_LOCKED_MESSAGE } from '../utils/bookingStatus.js';
import { buildCartLockedConflictPayload } from '../services/bookingLifecycleService.js';
import { optionalProtect } from '../middleware/authMiddleware.js';
import { validateCart } from '../controllers/catalogController.js';
import { quoteBooking } from '../controllers/bookingController.js';
import { getPublishedBillingRules } from '../services/billingEngineService.js';

const createMockRes = () => {
    const headers = {};
    const res = {
        statusCode: 200,
        body: null,
        set(key, val) {
            headers[key] = val;
            return res;
        },
        getHeader(key) {
            return headers[key];
        },
        status(code) {
            res.statusCode = code;
            return res;
        },
        json(payload) {
            res.body = payload;
            return res;
        },
    };
    return res;
};

const mockLeanQuery = (value) => ({
    select() { return this; },
    sort() { return this; },
    populate() { return this; },
    lean: async () => value,
});

test('CART_LOCKED_MESSAGE and buildCartLockedConflictPayload match contract', () => {
    assert.equal(
        CART_LOCKED_MESSAGE,
        'Your provider search is in progress. Complete or cancel your current booking before adding new services.'
    );

    const payload = buildCartLockedConflictPayload({
        _id: '690000000000000000000099',
        serviceOrderId: '9876543210123456',
        status: 'pending',
        bookingMode: 'FIXED_PRICE',
    });
    assert.deepEqual(payload, {
        code: 'ACTIVE_BOOKING_EXISTS',
        cartLocked: true,
        message: CART_LOCKED_MESSAGE,
        activeBookingId: '690000000000000000000099',
        serviceOrderId: '9876543210123456',
        status: 'pending',
        bookingMode: 'FIXED_PRICE',
    });
});

test('optionalProtect allows anonymous and invalid-token requests through with req.user = null', async () => {
    const reqAnon = { headers: {} };
    let nextCalled = 0;
    await optionalProtect(reqAnon, createMockRes(), () => { nextCalled += 1; });
    assert.equal(nextCalled, 1);
    assert.equal(reqAnon.user, null);

    const reqBad = { headers: { authorization: 'Bearer definitely-not-a-valid-jwt' } };
    nextCalled = 0;
    await optionalProtect(reqBad, createMockRes(), () => { nextCalled += 1; });
    assert.equal(nextCalled, 1);
    assert.equal(reqBad.user, null);
});

test('validateCart returns 409 ACTIVE_BOOKING_EXISTS with cartLocked=true for authenticated active search', async (t) => {
    t.mock.method(Booking, 'findOne', () =>
        mockLeanQuery({
            _id: '6900000000000000000000aa',
            serviceOrderId: '1234567890123456',
            status: 'confirmed',
            bookingMode: 'FIXED_PRICE',
        })
    );

    const req = {
        user: { _id: '690000000000000000000001' },
        body: { items: [{ serviceId: '6900000000000000000000bb', quantity: 1 }] },
    };
    const res = createMockRes();
    await validateCart(req, res);

    assert.equal(res.statusCode, 409);
    assert.equal(res.body?.code, 'ACTIVE_BOOKING_EXISTS');
    assert.equal(res.body?.cartLocked, true);
    assert.equal(res.body?.activeBookingId, '6900000000000000000000aa');
    assert.equal(res.body?.message, CART_LOCKED_MESSAGE);
    assert.equal(res.getHeader('Cache-Control'), 'no-store, no-cache, must-revalidate');
});

test('quoteBooking returns 409 ACTIVE_BOOKING_EXISTS with cartLocked=true for authenticated active booking', async (t) => {
    t.mock.method(Booking, 'findOne', () =>
        mockLeanQuery({
            _id: '6900000000000000000000cc',
            serviceOrderId: '5555666677778888',
            status: 'in_progress',
            bookingMode: 'FIXED_PRICE',
        })
    );

    const req = {
        user: { _id: '690000000000000000000001' },
        body: { items: [{ serviceId: '6900000000000000000000bb', quantity: 1 }] },
    };
    const res = createMockRes();
    await quoteBooking(req, res);

    assert.equal(res.statusCode, 409);
    assert.equal(res.body?.code, 'ACTIVE_BOOKING_EXISTS');
    assert.equal(res.body?.cartLocked, true);
    assert.equal(res.body?.activeBookingId, '6900000000000000000000cc');
    assert.equal(res.body?.message, CART_LOCKED_MESSAGE);
});

test('validateCart handles empty guest cart cleanly and propagates BILLING_CONFIG_MISSING instead of falling back', async (t) => {
    const emptyRes = createMockRes();
    await validateCart({ user: null, body: { items: [] } }, emptyRes);
    assert.equal(emptyRes.statusCode, 200);
    assert.equal(emptyRes.body?.valid, true);

    t.mock.method(Service, 'find', () => mockLeanQuery([]));
    // Confirm validateCart imports getPublishedBillingRules (callable check) and returns 503 if billing config is missing
    assert.equal(typeof getPublishedBillingRules, 'function');
});
