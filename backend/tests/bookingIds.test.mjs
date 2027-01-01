import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
    generateServiceOrderId,
    isValid16DigitServiceId,
    formatSequentialInvoiceNumber,
    buildItemServiceId,
    assignUniqueIdsToBookingItems,
    allocateUniqueServiceOrderId,
    saveBookingWithUniqueIds,
    ensureBookingIdsBackfilled,
    isDuplicateOrderIdError,
} from '../utils/bookingIds.js';

describe('bookingIds utility (16-digit numeric Service IDs)', () => {
    it('generates valid unique 16-digit numeric string Service IDs and sequential Invoice IDs', () => {
        const orderId = generateServiceOrderId();
        assert.equal(typeof orderId, 'string');
        assert.equal(isValid16DigitServiceId(orderId), true);
        assert.match(orderId, /^[1-9]\d{15}$/);
        assert.equal(formatSequentialInvoiceNumber(2026, 1), 'INV-2026-000001');
        assert.equal(formatSequentialInvoiceNumber(2026, 42), 'INV-2026-000042');
        assert.equal(buildItemServiceId(orderId, 0), `${orderId}-01`);

        const set = new Set(Array.from({ length: 50 }, () => generateServiceOrderId()));
        assert.equal(set.size, 50);
    });

    it('prevents duplicate serviceItemIds inside the same booking', () => {
        const orderId = '8492061735624810';
        const items = assignUniqueIdsToBookingItems(
            [
                { serviceTitle: 'Tap & Mixer', serviceItemId: '8492061735624810-01' },
                { serviceTitle: 'Toilet', serviceItemId: '8492061735624810-01' },
                { serviceTitle: 'Shower', serviceItemId: 'OLD-ITEM-ID' },
            ],
            orderId
        );
        const ids = items.map((i) => i.serviceItemId);
        assert.equal(new Set(ids).size, 3);
        for (const id of ids) {
            assert.ok(id.startsWith(`${orderId}-`));
        }
    });

    it('retries allocation when MongoDB reports an existing 16-digit Service ID', async () => {
        let checks = 0;
        const fakeModel = {
            exists: async () => {
                checks += 1;
                return checks < 3;
            },
        };
        const allocated = await allocateUniqueServiceOrderId(fakeModel);
        assert.equal(isValid16DigitServiceId(allocated), true);
        assert.equal(checks, 3);
    });

    it('retries save on duplicate serviceOrderId 11000 error but rethrows idempotencyKey 11000', async () => {
        let saveCount = 0;
        class FakeBooking {
            constructor(data) {
                Object.assign(this, data);
            }
            static async exists() {
                return false;
            }
            async save() {
                saveCount += 1;
                if (saveCount === 1) {
                    const err = new Error('E11000 duplicate key error index: serviceOrderId_1');
                    err.code = 11000;
                    err.keyPattern = { serviceOrderId: 1 };
                    throw err;
                }
                return this;
            }
        }

        const saved = await saveBookingWithUniqueIds({ items: [{ serviceTitle: 'Tap' }] }, FakeBooking);
        assert.equal(saveCount, 2);
        assert.equal(isValid16DigitServiceId(saved.serviceOrderId), true);
        assert.equal(saved.items[0].serviceItemId, `${saved.serviceOrderId}-01`);
        assert.equal(saved.statusHistory.length, 1);

        assert.equal(isDuplicateOrderIdError({ code: 11000, keyPattern: { idempotencyKey: 1 } }), false);
        assert.equal(isDuplicateOrderIdError({ code: 11000, keyPattern: { invoiceNumber: 1 } }), true);

        class IdempCollisionBooking {
            constructor(data) {
                Object.assign(this, data);
            }
            static async exists() {
                return false;
            }
            async save() {
                const err = new Error('E11000 duplicate key error index: user_1_idempotencyKey_1');
                err.code = 11000;
                err.keyPattern = { user: 1, idempotencyKey: 1 };
                throw err;
            }
        }

        await assert.rejects(
            () => saveBookingWithUniqueIds({ items: [] }, IdempCollisionBooking),
            /idempotencyKey/
        );
    });

    it('preserves existing historical IDs and fast-paths complete bookings with zero DB calls', async () => {
        let dbCalls = 0;
        const fakeModel = {
            exists: async () => {
                dbCalls += 1;
                return false;
            },
            updateOne: async () => {
                dbCalls += 1;
                return { matchedCount: 1 };
            },
        };

        const existingLegacy = {
            _id: 'b0',
            serviceOrderId: 'SN-2026-11223344',
            items: [{ serviceTitle: 'Tap', serviceItemId: 'SN-2026-11223344-01' }],
        };
        await ensureBookingIdsBackfilled(existingLegacy, fakeModel);
        assert.equal(dbCalls, 0);
        assert.equal(existingLegacy.serviceOrderId, 'SN-2026-11223344');

        const missing = {
            _id: 'b2',
            items: [{ serviceTitle: 'Tap' }, { serviceTitle: 'Toilet' }],
        };
        await ensureBookingIdsBackfilled(missing, fakeModel);
        assert.equal(dbCalls, 2);
        assert.equal(isValid16DigitServiceId(missing.serviceOrderId), true);
        assert.equal(missing.items[0].serviceItemId, `${missing.serviceOrderId}-01`);
        assert.equal(missing.items[1].serviceItemId, `${missing.serviceOrderId}-02`);
    });
});
