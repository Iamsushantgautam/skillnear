import test from 'node:test';
import assert from 'node:assert/strict';
import {
    BOOKING_STATUS_FILTERS,
    FILTER_TO_DB_STATUSES,
    normalizeBookingFilterKey,
    mapStatusToFilterBucket,
    getDbStatusesForFilter,
    buildMongoStatusMatch,
    matchesBookingStatusFilter,
    buildStatusCounts,
    buildStatusCountsFromGroups,
    parseListPagination,
    shouldReturnWithMeta,
} from '../utils/bookingStatus.js';

test('BOOKING_STATUS_FILTERS uses the exact unified order and labels', () => {
    assert.deepEqual(
        BOOKING_STATUS_FILTERS.map((f) => [f.key, f.label]),
        [
            ['all', 'All'],
            ['pending', 'Pending'],
            ['confirmed', 'Confirmed'],
            ['in_progress', 'In Progress'],
            ['completed', 'Completed'],
            ['cancelled', 'Cancelled'],
        ]
    );
});

test('maps every real Booking.status enum value and legacy rejected accurately', () => {
    assert.equal(mapStatusToFilterBucket('pending'), 'pending');
    assert.equal(mapStatusToFilterBucket('confirmed'), 'confirmed');
    assert.equal(mapStatusToFilterBucket('in_progress'), 'in_progress');
    assert.equal(mapStatusToFilterBucket('revision_requested'), 'in_progress');
    assert.equal(mapStatusToFilterBucket('completed'), 'completed');
    assert.equal(mapStatusToFilterBucket('delivered'), 'completed');
    assert.equal(mapStatusToFilterBucket('cancelled'), 'cancelled');
    assert.equal(mapStatusToFilterBucket('rejected'), 'cancelled');
});

test('never silently maps unknown or missing statuses to pending', () => {
    for (const bad of [null, undefined, '', '   ', 'active', 'upcoming', 'on_hold', 'mystery_state', 42]) {
        assert.equal(mapStatusToFilterBucket(bad), 'unknown');
        assert.equal(matchesBookingStatusFilter({ status: bad }, 'pending'), false);
    }
    // All still exposes authorized records even if status is unexpected
    assert.equal(matchesBookingStatusFilter({ status: 'mystery_state' }, 'all'), true);
});

test('normalizeBookingFilterKey rejects bogus non-empty filter keys', () => {
    assert.equal(normalizeBookingFilterKey(undefined), 'all');
    assert.equal(normalizeBookingFilterKey(''), 'all');
    assert.equal(normalizeBookingFilterKey('  IN_PROGRESS  '), 'in_progress');
    assert.equal(normalizeBookingFilterKey('active'), null);
    assert.equal(normalizeBookingFilterKey('upcoming'), null);
    assert.equal(normalizeBookingFilterKey('requests'), null);
    assert.equal(normalizeBookingFilterKey('bogus'), null);
});

test('buildMongoStatusMatch builds accurate DB-level predicates before pagination', () => {
    assert.equal(buildMongoStatusMatch('all'), null);
    assert.deepEqual(buildMongoStatusMatch('pending'), { status: 'pending' });
    assert.deepEqual(buildMongoStatusMatch('confirmed'), { status: 'confirmed' });
    assert.deepEqual(buildMongoStatusMatch('in_progress'), {
        status: { $in: ['in_progress', 'revision_requested'] },
    });
    assert.deepEqual(buildMongoStatusMatch('completed'), {
        status: { $in: ['completed', 'delivered'] },
    });
    assert.deepEqual(buildMongoStatusMatch('cancelled'), {
        status: { $in: ['cancelled', 'rejected'] },
    });
    assert.deepEqual(getDbStatusesForFilter('completed'), FILTER_TO_DB_STATUSES.completed);
});

test('completed + unpaid booking stays in completed bucket (payment status kept separate)', () => {
    const completedUnpaid = { status: 'completed', paymentStatus: 'unpaid' };
    const deliveredPendingPay = { status: 'delivered', paymentStatus: 'pending' };
    assert.equal(matchesBookingStatusFilter(completedUnpaid, 'completed'), true);
    assert.equal(matchesBookingStatusFilter(completedUnpaid, 'pending'), false);
    assert.equal(matchesBookingStatusFilter(deliveredPendingPay, 'completed'), true);
    assert.equal(matchesBookingStatusFilter(deliveredPendingPay, 'in_progress'), false);
});

test('provider decline does not mark booking cancelled; counts stay exact', () => {
    const sampleBookings = [
        { status: 'pending', declinedProviders: ['prov-a'], paymentStatus: 'pending' },
        { status: 'confirmed', paymentStatus: 'unpaid' },
        { status: 'in_progress', paymentStatus: 'unpaid' },
        { status: 'revision_requested', paymentStatus: 'unpaid' },
        { status: 'delivered', paymentStatus: 'paid' },
        { status: 'completed', paymentStatus: 'unpaid' },
        { status: 'cancelled', paymentStatus: 'refunded' },
        { status: 'rejected', paymentStatus: 'failed' },
        { status: 'unexpected_legacy', paymentStatus: 'pending' },
    ];
    const counts = buildStatusCounts(sampleBookings);
    assert.deepEqual(counts, {
        all: 9,
        pending: 1,
        confirmed: 1,
        in_progress: 2,
        completed: 2,
        cancelled: 2,
        unknown: 1,
    });

    const fromGroups = buildStatusCountsFromGroups([
        { _id: 'pending', count: 1 },
        { _id: 'confirmed', count: 1 },
        { _id: 'in_progress', count: 1 },
        { _id: 'revision_requested', count: 1 },
        { _id: 'delivered', count: 1 },
        { _id: 'completed', count: 1 },
        { _id: 'cancelled', count: 1 },
        { _id: 'rejected', count: 1 },
        { _id: 'unexpected_legacy', count: 1 },
    ]);
    assert.deepEqual(fromGroups, counts);
});

test('parseListPagination stays disabled by default and clamps limit safely', () => {
    assert.deepEqual(parseListPagination({}), { enabled: false, page: 1, limit: null, skip: 0 });
    assert.deepEqual(parseListPagination({ page: '2', limit: '15' }), {
        enabled: true,
        page: 2,
        limit: 15,
        skip: 15,
    });
    assert.deepEqual(parseListPagination({ page: '0', limit: '999' }), {
        enabled: true,
        page: 1,
        limit: 100,
        skip: 0,
    });
    assert.equal(shouldReturnWithMeta({ withMeta: '1' }), true);
    assert.equal(shouldReturnWithMeta({ withMeta: 'true' }), true);
    assert.equal(shouldReturnWithMeta({}), false);
});
