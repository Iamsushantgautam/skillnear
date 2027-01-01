import test from 'node:test';
import assert from 'node:assert/strict';
import Cart from '../models/Cart.js';
import Booking from '../models/Booking.js';
import {
    getCartLineKey,
    mergeCartItemList,
    applyAtomicCartMutation,
    formatCartPayload,
    addCartItem,
    getCart,
    clearBookedItemsFromUserCart,
} from '../controllers/cartController.js';
import { CART_LOCKED_MESSAGE } from '../utils/bookingStatus.js';

const createMockRes = () => {
    const headers = {};
    const res = {
        statusCode: 200,
        body: null,
        set(k, v) { headers[k] = v; return res; },
        getHeader(k) { return headers[k]; },
        status(code) { res.statusCode = code; return res; },
        json(payload) { res.body = payload; return res; },
    };
    return res;
};

const mockLeanQuery = (value) => ({
    select() { return this; },
    sort() { return this; },
    populate() { return this; },
    lean: async () => value,
});

test('Cart schema declares unique user index, version field, and 1..10 item bounds', () => {
    const userPath = Cart.schema.path('user');
    assert.equal(userPath.options.required, true);
    assert.equal(userPath.options.unique, true);

    const itemSchema = Cart.schema.path('items').schema;
    assert.equal(itemSchema.path('quantity').options.min, 1);
    assert.equal(itemSchema.path('quantity').options.max, 10);
    assert.equal(itemSchema.path('maxQuantity').options.max, 10);
    assert.equal(Cart.schema.path('version').options.default, 1);
});

test('mergeCartItemList enforces single category, single provider, merging, and max 10 cap', () => {
    const itemA = {
        serviceId: 's1',
        variantId: 'v1',
        subServiceId: 'sub1',
        category: 'Plumbers',
        providerId: 'p1',
        unitPrice: 150,
        maxQuantity: 10,
    };
    const r1 = mergeCartItemList([], itemA, 3);
    assert.equal(r1.items.length, 1);
    assert.equal(r1.items[0].quantity, 3);

    // Same item merges and caps at 10
    const r2 = mergeCartItemList(r1.items, itemA, 9);
    assert.equal(r2.items[0].quantity, 10);

    // Different item in same category and provider coexists
    const itemB = { ...itemA, serviceId: 's2', variantId: 'v2', subServiceId: '' };
    const r3 = mergeCartItemList(r1.items, itemB, 2);
    assert.equal(r3.items.length, 2);

    // Different category blocked unless autoReplaceCategory is true
    const salon = { ...itemA, serviceId: 's3', category: 'Salon', providerId: 'p2' };
    const blocked = mergeCartItemList(r1.items, salon, 1);
    assert.equal(blocked.code, 'DIFFERENT_CATEGORY');
    assert.equal(blocked.statusCode, 409);

    const replaced = mergeCartItemList(r1.items, salon, 1, { autoReplaceCategory: true });
    assert.equal(replaced.items.length, 1);
    assert.equal(replaced.replacedCategory, 'Plumbers');
    assert.equal(replaced.items[0].category, 'Salon');

    // Different provider within same category blocked
    const otherProv = { ...itemA, serviceId: 's4', providerId: 'p2' };
    const provBlocked = mergeCartItemList(r1.items, otherProv, 1);
    assert.equal(provBlocked.code, 'DIFFERENT_PROVIDER');
    assert.equal(provBlocked.statusCode, 409);
});

test('applyAtomicCartMutation retries on concurrent version conflict without losing updates', async (t) => {
    const dbState = {
        user: '690000000000000000000001',
        version: 1,
        items: [{ serviceId: 's1', variantId: 'v1', subServiceId: '', quantity: 1 }],
    };
    let readCount = 0;

    t.mock.method(Cart, 'findOne', () =>
        mockLeanQuery({
            ...dbState,
            items: dbState.items.map((i) => ({ ...i })),
        })
    );
    t.mock.method(Cart, 'findOneAndUpdate', (filter, update) => {
        readCount += 1;
        if (readCount === 1) {
            // Simulate Device B winning the race between read and write
            dbState.version = 2;
            dbState.items.push({ serviceId: 's2', variantId: 'v2', subServiceId: '', quantity: 1 });
            return mockLeanQuery(null);
        }
        assert.equal(filter.version, 2);
        dbState.items = update.$set.items;
        dbState.version += update.$inc.version;
        return mockLeanQuery({ ...dbState });
    });

    const outcome = await applyAtomicCartMutation(dbState.user, (items) => ({
        items: [...items, { serviceId: 's3', variantId: 'v3', subServiceId: '', quantity: 2 }],
    }));

    assert.equal(readCount, 2);
    assert.equal(outcome.changed, true);
    assert.equal(outcome.cart.version, 3);
    // Both Device B's item (s2) and Device A's item (s3) are preserved!
    assert.deepEqual(
        outcome.cart.items.map((i) => i.serviceId).sort(),
        ['s1', 's2', 's3']
    );
});

test('addCartItem blocks mutations when user has an active booking and getCart reports cartLocked', async (t) => {
    t.mock.method(Booking, 'findOne', () =>
        mockLeanQuery({
            _id: '6900000000000000000000dd',
            serviceOrderId: '1111222233334444',
            status: 'confirmed',
            bookingMode: 'FIXED_PRICE',
        })
    );
    t.mock.method(Cart, 'findOne', () =>
        mockLeanQuery({
            user: '690000000000000000000001',
            version: 4,
            items: [{ serviceId: 's1', variantId: 'v1', quantity: 1 }],
        })
    );

    const getRes = createMockRes();
    await getCart({ user: { _id: '690000000000000000000001' } }, getRes);
    assert.equal(getRes.statusCode, 200);
    assert.equal(getRes.body.cartLocked, true);
    assert.equal(getRes.body.version, 4);
    assert.equal(getRes.getHeader('Cache-Control'), 'no-store, no-cache, must-revalidate');

    const addRes = createMockRes();
    await addCartItem(
        {
            user: { _id: '690000000000000000000001' },
            headers: {},
            body: { serviceId: '6900000000000000000000aa', variantId: 'base', quantity: 1 },
        },
        addRes
    );
    assert.equal(addRes.statusCode, 409);
    assert.equal(addRes.body.code, 'ACTIVE_BOOKING_EXISTS');
    assert.equal(addRes.body.cartLocked, true);
    assert.equal(addRes.body.message, CART_LOCKED_MESSAGE);
});

test('clearBookedItemsFromUserCart removes only booked items and emits cartUpdated to user room only', async (t) => {
    let emitted = null;
    const mockIo = {
        to(room) {
            return {
                emit(event, payload) {
                    emitted = { room, event, payload };
                },
            };
        },
    };
    const dbState = {
        user: '690000000000000000000001',
        version: 2,
        items: [
            { serviceId: 's1', variantId: 'v1', subServiceId: 'sub1', quantity: 1 },
            { serviceId: 's2', variantId: 'v2', subServiceId: '', quantity: 2 },
        ],
    };

    t.mock.method(Cart, 'findOne', () => mockLeanQuery({ ...dbState }));
    t.mock.method(Cart, 'findOneAndUpdate', (_filter, update) => {
        dbState.items = update.$set.items;
        dbState.version += update.$inc.version;
        return mockLeanQuery({ ...dbState });
    });

    await clearBookedItemsFromUserCart({
        userId: dbState.user,
        bookedItems: [{ serviceId: 's1', variantId: 'v1', subServiceId: 'sub1' }],
        io: mockIo,
    });

    assert.equal(dbState.version, 3);
    assert.equal(dbState.items.length, 1);
    assert.equal(getCartLineKey(dbState.items[0].serviceId, dbState.items[0].variantId), 's2::v2');
    assert.equal(emitted?.room, dbState.user);
    assert.equal(emitted?.event, 'cartUpdated');
    assert.equal(emitted?.payload.version, 3);
    assert.equal(formatCartPayload(dbState).userId, dbState.user);
});
