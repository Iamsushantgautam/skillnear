import test from 'node:test';
import assert from 'node:assert/strict';
import Booking from '../models/Booking.js';
import Notification from '../models/Notification.js';
import BookingMatchTrace from '../models/BookingMatchTrace.js';
import {
    isOfferExpired,
    buildActiveOfferWindowClause,
    cleanupStaleBookingRequestNotifications,
    cleanupOrphanedOfferNotifications,
    expireAndCleanupOffers,
} from '../services/offerExpiryService.js';
import { buildSafePushPayload } from '../services/pushNotificationService.js';

const makeQuery = (value) => ({
    select() { return this; },
    sort() { return this; },
    limit() { return this; },
    lean: async () => value,
    then(resolve, reject) {
        return Promise.resolve(value).then(resolve, reject);
    },
});

const makeIoRecorder = () => {
    const events = [];
    return {
        events,
        to(room) {
            return {
                emit(name, payload) {
                    events.push({ room, name, payload });
                },
            };
        },
    };
};

test('isOfferExpired accurately checks searchExpiresAt and expiredAt', () => {
    const now = Date.parse('2026-12-29T18:00:00Z');
    assert.equal(isOfferExpired(null, now), false);
    assert.equal(isOfferExpired({ status: 'pending', searchExpiresAt: null }, now), false);
    assert.equal(
        isOfferExpired({ status: 'pending', searchExpiresAt: '2026-12-29T18:05:00Z' }, now),
        false
    );
    assert.equal(
        isOfferExpired({ status: 'pending', searchExpiresAt: '2026-12-29T17:59:59Z' }, now),
        true
    );
    assert.equal(
        isOfferExpired({ status: 'pending', searchExpiresAt: '2026-12-29T18:00:00Z' }, now),
        true
    );
    assert.equal(
        isOfferExpired({ status: 'pending', expiredAt: '2026-12-29T17:55:00Z' }, now),
        true
    );
    // Confirmed booking is never treated as an expired pending offer
    assert.equal(
        isOfferExpired({ status: 'confirmed', expiredAt: '2026-12-29T17:55:00Z' }, now),
        false
    );
});

test('buildActiveOfferWindowClause filters strictly to unexpired or non-expiring offers', () => {
    const now = new Date('2026-12-29T18:00:00Z');
    const clause = buildActiveOfferWindowClause(now);
    assert.deepEqual(clause, {
        $or: [
            { searchExpiresAt: null },
            { searchExpiresAt: { $exists: false } },
            { searchExpiresAt: { $gt: now } },
        ],
    });
});

test('buildSafePushPayload propagates expiresAt ms timestamp for SW staleness check', () => {
    const expiresAt = '2026-12-29T18:10:00Z';
    const payload = buildSafePushPayload({
        notification: { _id: 'n1', type: 'booking_request', title: 'New request', message: 'Tap' },
        appType: 'PROVIDER',
        link: '/provider-app/jobs/abc',
        expiresAt,
    });
    assert.equal(payload.expiresAt, Date.parse(expiresAt));
    assert.equal(payload.appType, 'PROVIDER');
});

test('expireAndCleanupOffers clears live offers, deletes booking_request notifications, preserves booking & match trace audit, and emits targeted events', async () => {
    const origFind = Booking.find;
    const origFindOneAndUpdate = Booking.findOneAndUpdate;
    const origNotifFind = Notification.find;
    const origNotifDeleteMany = Notification.deleteMany;
    const origNotifCount = Notification.countDocuments;
    const origTraceFindOne = BookingMatchTrace.findOne;
    const origTraceFind = BookingMatchTrace.find;

    const now = new Date('2026-12-29T18:15:00Z');
    const bFixedId = '670000000000000000000001';
    const bHourlyId = '670000000000000000000002';

    const recordedUpdates = [];
    const deletedNotifFilters = [];
    let traceSaved = false;
    const mockTrace = {
        _id: 'trace-1',
        bookingId: bFixedId,
        matchStatus: 'SEARCHING',
        totalUniqueOffers: 2,
        distinctOfferedProviderIds: ['prov-1', 'prov-2'],
        offers: [
            { providerId: 'prov-1', status: 'SENT', closedAt: null },
            { providerId: 'prov-2', status: 'RECEIVED', closedAt: null },
        ],
        events: [],
        async save() {
            traceSaved = true;
        },
    };

    try {
        let bookingFindCall = 0;
        Booking.find = () => {
            bookingFindCall += 1;
            if (bookingFindCall === 1) {
                return makeQuery([
                    {
                        _id: bFixedId,
                        serviceOrderId: '8492061735624810',
                        user: 'cust-1',
                        bookingMode: 'FIXED_PRICE',
                        provider: 'prov-1',
                        notifiedProviders: ['prov-1', 'prov-2'],
                        searchExpiresAt: new Date('2026-12-29T18:10:00Z'),
                        expiredAt: null,
                    },
                    {
                        _id: bHourlyId,
                        serviceOrderId: '8492061735624811',
                        user: 'cust-2',
                        bookingMode: 'HOURLY_PROVIDER',
                        provider: 'prov-3',
                        notifiedProviders: [],
                        searchExpiresAt: new Date('2026-12-29T18:05:00Z'),
                        expiredAt: null,
                    },
                ]);
            }
            return makeQuery([]);
        };

        Booking.findOneAndUpdate = async (filter, update) => {
            // Confirm guardrails never match paid/invoiced/accepted bookings
            assert.equal(filter.status, 'pending');
            assert.deepEqual(filter.paymentStatus, { $ne: 'paid' });
            assert.deepEqual(filter.invoiceIssued, { $ne: true });
            assert.equal(filter.ledgerRecordedAt, null);
            recordedUpdates.push({ filter, update });
            if (filter._id === bFixedId) {
                return {
                    _id: bFixedId,
                    serviceOrderId: '8492061735624810',
                    user: 'cust-1',
                    status: 'pending',
                    expiredAt: now,
                    notifiedProviders: [],
                };
            }
            return {
                _id: bHourlyId,
                serviceOrderId: '8492061735624811',
                user: 'cust-2',
                status: 'cancelled',
                expiredAt: now,
                notifiedProviders: [],
            };
        };

        Notification.find = (filter) => {
            if (filter.relatedEntityId === bFixedId || filter.relatedEntityId === bHourlyId) {
                return makeQuery([{ recipient: 'prov-1' }, { recipient: 'prov-2' }]);
            }
            return makeQuery([]);
        };
        Notification.deleteMany = async (filter) => {
            // Strictly deletes ONLY provider booking_request notifications
            assert.equal(filter.appType, 'PROVIDER');
            assert.equal(filter.type, 'booking_request');
            assert.equal(filter.relatedEntityType, 'booking');
            deletedNotifFilters.push(filter);
            return { deletedCount: filter.relatedEntityId === bFixedId ? 2 : 1 };
        };
        Notification.countDocuments = async () => 0;

        BookingMatchTrace.findOne = async ({ bookingId }) =>
            bookingId === bFixedId ? mockTrace : null;
        BookingMatchTrace.find = () => makeQuery([]);

        const io = makeIoRecorder();
        const result = await expireAndCleanupOffers({ io, now });

        assert.equal(result.expiredBookings, 2);
        assert.equal(result.deletedNotifications, 3);
        assert.equal(recordedUpdates.length, 2);
        // Fixed-price clears notifiedProviders without deleting customer booking
        assert.deepEqual(recordedUpdates[0].update.$set.notifiedProviders, []);
        assert.equal(recordedUpdates[0].update.$set.status, undefined);
        // Hourly with explicit elapsed searchExpiresAt transitions to cancelled
        assert.equal(recordedUpdates[1].update.$set.status, 'cancelled');
        // Admin match trace preserved summary counters while transitioning offers to EXPIRED
        assert.equal(traceSaved, true);
        assert.equal(mockTrace.matchStatus, 'EXPIRED');
        assert.equal(mockTrace.totalUniqueOffers, 2);
        assert.deepEqual(mockTrace.distinctOfferedProviderIds, ['prov-1', 'prov-2']);
        assert.deepEqual(
            mockTrace.offers.map((o) => o.status),
            ['EXPIRED', 'EXPIRED']
        );
        // Targeted socket events delivered strictly to affected rooms + badge sync
        assert.ok(io.events.some((e) => e.room === 'prov-1' && e.name === 'bookingExpired'));
        assert.ok(io.events.some((e) => e.room === 'prov-2' && e.name === 'bookingExpired'));
        assert.ok(io.events.some((e) => e.room === 'prov-3' && e.name === 'bookingExpired'));
        assert.ok(io.events.some((e) => e.room === 'cust-1' && e.name === 'bookingExpired'));
        assert.ok(
            io.events.some(
                (e) =>
                    e.room === 'prov-1' &&
                    e.name === 'notificationBadgeUpdate' &&
                    e.payload.unreadCount === 0
            )
        );
        assert.equal(deletedNotifFilters.length, 2);
    } finally {
        Booking.find = origFind;
        Booking.findOneAndUpdate = origFindOneAndUpdate;
        Notification.find = origNotifFind;
        Notification.deleteMany = origNotifDeleteMany;
        Notification.countDocuments = origNotifCount;
        BookingMatchTrace.findOne = origTraceFindOne;
        BookingMatchTrace.find = origTraceFind;
    }
});

test('cleanupOrphanedOfferNotifications removes only stale/orphaned notifications and keeps active pending offers', async () => {
    const origNotifFind = Notification.find;
    const origNotifDeleteMany = Notification.deleteMany;
    const origNotifCount = Notification.countDocuments;
    const origBookingFind = Booking.find;

    const activeId = '670000000000000000000010';
    const acceptedId = '670000000000000000000011';
    const expiredId = '670000000000000000000012';
    const missingId = '670000000000000000000013';
    const now = new Date('2026-12-29T18:15:00Z');
    let deletedIds = null;

    try {
        Notification.find = () =>
            makeQuery([
                { _id: 'n-active', recipient: 'p1', relatedEntityId: activeId },
                { _id: 'n-accepted', recipient: 'p2', relatedEntityId: acceptedId },
                { _id: 'n-expired', recipient: 'p3', relatedEntityId: expiredId },
                { _id: 'n-declined', recipient: 'p4', relatedEntityId: activeId },
                { _id: 'n-missing', recipient: 'p5', relatedEntityId: missingId },
            ]);
        Booking.find = () =>
            makeQuery([
                {
                    _id: activeId,
                    status: 'pending',
                    bookingMode: 'FIXED_PRICE',
                    notifiedProviders: ['p1'],
                    declinedProviders: ['p4'],
                    searchExpiresAt: new Date('2026-12-29T18:30:00Z'),
                    expiredAt: null,
                    isArchived: false,
                },
                {
                    _id: acceptedId,
                    status: 'confirmed',
                    bookingMode: 'FIXED_PRICE',
                    notifiedProviders: ['p2'],
                    searchExpiresAt: new Date('2026-12-29T18:30:00Z'),
                    expiredAt: null,
                    isArchived: false,
                },
                {
                    _id: expiredId,
                    status: 'pending',
                    bookingMode: 'FIXED_PRICE',
                    notifiedProviders: ['p3'],
                    searchExpiresAt: new Date('2026-12-29T18:10:00Z'),
                    expiredAt: null,
                    isArchived: false,
                },
            ]);
        Notification.deleteMany = async (filter) => {
            deletedIds = filter._id.$in;
            return { deletedCount: deletedIds.length };
        };
        Notification.countDocuments = async () => 1;

        const io = makeIoRecorder();
        const res = await cleanupOrphanedOfferNotifications({ io, now });
        assert.equal(res.deletedCount, 4);
        assert.deepEqual(deletedIds, ['n-accepted', 'n-expired', 'n-declined', 'n-missing']);
        assert.equal(deletedIds.includes('n-active'), false);
    } finally {
        Notification.find = origNotifFind;
        Notification.deleteMany = origNotifDeleteMany;
        Notification.countDocuments = origNotifCount;
        Booking.find = origBookingFind;
    }
});

test('cleanupStaleBookingRequestNotifications is safe when bookingId is empty or no matches exist', async () => {
    const emptyRes = await cleanupStaleBookingRequestNotifications({});
    assert.deepEqual(emptyRes, { deletedCount: 0 });
});
