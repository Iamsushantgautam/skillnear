import test from 'node:test';
import assert from 'node:assert/strict';
import Booking from '../models/Booking.js';
import {
    ACTIVE_BOOKING_STATUSES,
    TERMINAL_BOOKING_STATUSES,
    ACTIVE_BOOKING_EXISTS_MESSAGE,
    isBookingActiveStatus,
    isBookingActive,
    computeActiveSlotKey,
    isActiveSlotDuplicateError,
} from '../utils/bookingStatus.js';
import { isDuplicateOrderIdError } from '../utils/bookingIds.js';
import {
    buildActiveBookingConflictPayload,
} from '../services/bookingLifecycleService.js';

test('active vs terminal booking statuses strictly block active states and unlock terminal states', () => {
    for (const status of ACTIVE_BOOKING_STATUSES) {
        assert.equal(isBookingActiveStatus(status), true, `Expected ${status} to be active`);
        assert.equal(isBookingActive({ status, isArchived: false }), true);
        assert.equal(isBookingActive({ status, isArchived: true }), false);
        assert.equal(
            computeActiveSlotKey({ userId: 'cust-1', status, isArchived: false }),
            'cust-1'
        );
        assert.equal(
            computeActiveSlotKey({ userId: 'cust-1', status, isArchived: true }),
            null
        );
    }

    for (const status of TERMINAL_BOOKING_STATUSES) {
        assert.equal(isBookingActiveStatus(status), false, `Expected ${status} to be terminal`);
        assert.equal(isBookingActive({ status, isArchived: false }), false);
        assert.equal(
            computeActiveSlotKey({ userId: 'cust-1', status, isArchived: false }),
            null
        );
    }
});

test('isActiveSlotDuplicateError detects unique_active_booking_per_customer without colliding with Service ID retries', () => {
    const slotErr = {
        code: 11000,
        keyPattern: { activeSlotKey: 1 },
        message: 'E11000 duplicate key error collection: bookings index: unique_active_booking_per_customer',
    };
    assert.equal(isActiveSlotDuplicateError(slotErr), true);
    assert.equal(isDuplicateOrderIdError(slotErr), false);

    const orderIdErr = {
        code: 11000,
        keyPattern: { serviceOrderId: 1 },
        message: 'E11000 duplicate key error index: serviceOrderId_1',
    };
    assert.equal(isActiveSlotDuplicateError(orderIdErr), false);
    assert.equal(isDuplicateOrderIdError(orderIdErr), true);
});

test('buildActiveBookingConflictPayload returns HTTP 409 contract with exact message and existing booking ID', () => {
    const payload = buildActiveBookingConflictPayload({
        _id: '690000000000000000000001',
        serviceOrderId: '8492061735624810',
        status: 'in_progress',
        bookingMode: 'FIXED_PRICE',
    });
    assert.deepEqual(payload, {
        code: 'ACTIVE_BOOKING_EXISTS',
        message: ACTIVE_BOOKING_EXISTS_MESSAGE,
        activeBookingId: '690000000000000000000001',
        serviceOrderId: '8492061735624810',
        status: 'in_progress',
        bookingMode: 'FIXED_PRICE',
    });
});

test('Booking schema declares unique partial index on activeSlotKey for atomic DB-level enforcement', () => {
    const indexes = Booking.schema.indexes();
    const slotIdx = indexes.find(([fields]) => fields.activeSlotKey === 1);
    assert.ok(slotIdx, 'Expected activeSlotKey index to exist on Booking schema');
    const [, options] = slotIdx;
    assert.equal(options.name, 'unique_active_booking_per_customer');
    assert.equal(options.unique, true);
    assert.deepEqual(options.partialFilterExpression, { activeSlotKey: { $type: 'string' } });
});
