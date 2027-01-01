import test from 'node:test';
import assert from 'node:assert/strict';
import Booking from '../models/Booking.js';
import Notification from '../models/Notification.js';
import BookingMatchTrace from '../models/BookingMatchTrace.js';
import SearchTimeoutConfig from '../models/SearchTimeoutConfig.js';
import {
    sanitizeSearchTimeoutConfig,
    buildInitialSearchFields,
    getBookingSearchMeta,
    invalidateSearchTimeoutConfigCache,
    processSearchTimeouts,
} from '../services/searchTimeoutService.js';
import { deriveBookingMatchState } from '../controllers/bookingController.js';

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

test('sanitizeSearchTimeoutConfig validates bounds and rejects non-integers', () => {
    const valid = sanitizeSearchTimeoutConfig({
        defaultSearchDurationSeconds: 240,
        extensionDurationSeconds: 90,
        maxExtensions: 3,
        customerDecisionTimeoutSeconds: 45,
    });
    assert.equal(valid.ok, true);
    assert.deepEqual(valid.value, {
        defaultSearchDurationSeconds: 240,
        extensionDurationSeconds: 90,
        maxExtensions: 3,
        customerDecisionTimeoutSeconds: 45,
    });

    const invalid = sanitizeSearchTimeoutConfig({
        defaultSearchDurationSeconds: 10,
        extensionDurationSeconds: 120.5,
        maxExtensions: 99,
        customerDecisionTimeoutSeconds: 5,
    });
    assert.equal(invalid.ok, false);
    assert.ok(invalid.errors.defaultSearchDurationSeconds);
    assert.ok(invalid.errors.extensionDurationSeconds);
    assert.ok(invalid.errors.maxExtensions);
    assert.ok(invalid.errors.customerDecisionTimeoutSeconds);
});

test('buildInitialSearchFields & getBookingSearchMeta compute accurate deadlines and extension limits', () => {
    const now = new Date('2026-12-29T19:00:00Z');
    const fields = buildInitialSearchFields(
        {
            defaultSearchDurationSeconds: 180,
            extensionDurationSeconds: 120,
            maxExtensions: 2,
            customerDecisionTimeoutSeconds: 60,
        },
        now
    );
    assert.equal(fields.searchPhase, 'SEARCHING');
    assert.equal(fields.searchExpiresAt.toISOString(), '2026-12-29T19:03:00.000Z');
    assert.equal(fields.searchExtensionsUsed, 0);
    assert.equal(fields.searchMaxExtensions, 2);
    assert.equal(fields.searchDecisionExpiresAt, null);

    const meta0 = getBookingSearchMeta({ ...fields, searchExtensionsUsed: 0 });
    assert.equal(meta0.extensionsRemaining, 2);
    assert.equal(meta0.canExtend, true);

    const meta2 = getBookingSearchMeta({ ...fields, searchExtensionsUsed: 2 });
    assert.equal(meta2.extensionsRemaining, 0);
    assert.equal(meta2.canExtend, false);
});

test('deriveBookingMatchState reflects SEARCHING, AWAITING_EXTENSION_DECISION, CANCELLED, and ACCEPTED accurately', () => {
    const nowMs = Date.parse('2026-12-29T19:05:00Z');

    assert.equal(
        deriveBookingMatchState(
            {
                status: 'pending',
                bookingMode: 'FIXED_PRICE',
                searchPhase: 'SEARCHING',
                notifiedProviders: ['p1'],
                searchExpiresAt: '2026-12-29T19:06:00Z',
                searchExtensionsUsed: 0,
                searchMaxExtensions: 2,
            },
            nowMs
        ),
        'SEARCHING'
    );

    assert.equal(
        deriveBookingMatchState(
            {
                status: 'pending',
                bookingMode: 'FIXED_PRICE',
                searchPhase: 'SEARCHING',
                notifiedProviders: ['p1'],
                searchExpiresAt: '2026-12-29T19:04:00Z',
                searchExtensionsUsed: 0,
                searchMaxExtensions: 2,
            },
            nowMs
        ),
        'AWAITING_EXTENSION_DECISION'
    );

    assert.equal(
        deriveBookingMatchState(
            {
                status: 'pending',
                bookingMode: 'FIXED_PRICE',
                searchPhase: 'SEARCHING',
                notifiedProviders: ['p1'],
                searchExpiresAt: '2026-12-29T19:04:00Z',
                searchExtensionsUsed: 2,
                searchMaxExtensions: 2,
            },
            nowMs
        ),
        'CANCELLED'
    );

    assert.equal(
        deriveBookingMatchState(
            {
                status: 'pending',
                bookingMode: 'FIXED_PRICE',
                searchPhase: 'AWAITING_EXTENSION_DECISION',
                searchDecisionExpiresAt: '2026-12-29T19:06:00Z',
            },
            nowMs
        ),
        'AWAITING_EXTENSION_DECISION'
    );

    assert.equal(
        deriveBookingMatchState(
            {
                status: 'pending',
                bookingMode: 'FIXED_PRICE',
                searchPhase: 'AWAITING_EXTENSION_DECISION',
                searchDecisionExpiresAt: '2026-12-29T19:04:00Z',
            },
            nowMs
        ),
        'CANCELLED'
    );

    assert.equal(
        deriveBookingMatchState({ status: 'confirmed', bookingMode: 'FIXED_PRICE' }, nowMs),
        'ACCEPTED'
    );
});

test('processSearchTimeouts pauses extendable searches, auto-cancels final deadline & decision timeouts, and respects concurrent acceptance races', async () => {
    const origConfigFindById = SearchTimeoutConfig.findById;
    const origBookingFind = Booking.find;
    const origBookingFindOneAndUpdate = Booking.findOneAndUpdate;
    const origNotifFind = Notification.find;
    const origNotifDeleteMany = Notification.deleteMany;
    const origNotifCount = Notification.countDocuments;
    const origNotifCreate = Notification.create;
    const origTraceFindOne = BookingMatchTrace.findOne;

    invalidateSearchTimeoutConfigCache();

    const now = new Date('2026-12-29T19:10:00Z');
    const idPause = '680000000000000000000001';
    const idFinal = '680000000000000000000002';
    const idDecisionExpired = '680000000000000000000003';
    const idWonRaceAccept = '680000000000000000000004';
    const recordedUpdates = [];

    try {
        SearchTimeoutConfig.findById = () => makeQuery({
            defaultSearchDurationSeconds: 180,
            extensionDurationSeconds: 120,
            maxExtensions: 2,
            customerDecisionTimeoutSeconds: 60,
        });

        let bookingFindCount = 0;
        Booking.find = () => {
            bookingFindCount += 1;
            if (bookingFindCount === 1) {
                return makeQuery([
                    {
                        _id: idPause,
                        serviceOrderId: '1000000000000001',
                        user: 'cust-1',
                        notifiedProviders: ['p1', 'p2'],
                        searchPhase: 'SEARCHING',
                        searchExpiresAt: new Date('2026-12-29T19:09:00Z'),
                        searchExtensionsUsed: 0,
                        searchMaxExtensions: 2,
                        searchExtensionDurationSeconds: 120,
                        searchDecisionTimeoutSeconds: 60,
                    },
                    {
                        _id: idFinal,
                        serviceOrderId: '1000000000000002',
                        user: 'cust-2',
                        notifiedProviders: ['p3'],
                        searchPhase: 'SEARCHING',
                        searchExpiresAt: new Date('2026-12-29T19:09:00Z'),
                        searchExtensionsUsed: 2,
                        searchMaxExtensions: 2,
                        searchExtensionDurationSeconds: 120,
                        searchDecisionTimeoutSeconds: 60,
                    },
                    {
                        _id: idWonRaceAccept,
                        serviceOrderId: '1000000000000004',
                        user: 'cust-4',
                        notifiedProviders: ['p4'],
                        searchPhase: 'SEARCHING',
                        searchExpiresAt: new Date('2026-12-29T19:09:00Z'),
                        searchExtensionsUsed: 2,
                        searchMaxExtensions: 2,
                    },
                ]);
            }
            return makeQuery([
                {
                    _id: idDecisionExpired,
                    serviceOrderId: '1000000000000003',
                    user: 'cust-3',
                    notifiedProviders: [],
                },
            ]);
        };

        Booking.findOneAndUpdate = async (filter, update) => {
            // Paid/invoiced/accepted guardrails must always be present
            assert.equal(filter.status, 'pending');
            assert.deepEqual(filter.paymentStatus, { $ne: 'paid' });
            assert.deepEqual(filter.invoiceIssued, { $ne: true });
            assert.equal(filter.ledgerRecordedAt, null);

            if (filter._id === idWonRaceAccept) {
                return null; // Simulate concurrent provider accept winning atomically
            }
            recordedUpdates.push({ id: filter._id, set: update.$set });
            return {
                _id: filter._id,
                user:
                    filter._id === idPause
                        ? 'cust-1'
                        : filter._id === idFinal
                        ? 'cust-2'
                        : 'cust-3',
                serviceOrderId: '1000000000000001',
                status: update.$set.status || 'pending',
                searchExpiresAt: new Date('2026-12-29T19:09:00Z'),
            };
        };

        Notification.find = () => makeQuery([]);
        Notification.deleteMany = async () => ({ deletedCount: 1 });
        Notification.countDocuments = async () => 0;
        Notification.create = async () => ({ _id: 'n-created' });
        BookingMatchTrace.findOne = async () => null;

        const io = makeIoRecorder();
        const result = await processSearchTimeouts({ io, now });

        assert.equal(result.pausedCount, 1);
        assert.equal(result.autoCancelledCount, 2);
        assert.equal(recordedUpdates.length, 3);

        const pauseUpdate = recordedUpdates.find((u) => u.id === idPause);
        assert.equal(pauseUpdate.set.searchPhase, 'AWAITING_EXTENSION_DECISION');
        assert.equal(pauseUpdate.set.searchDecisionExpiresAt.toISOString(), '2026-12-29T19:11:00.000Z');
        assert.deepEqual(pauseUpdate.set.notifiedProviders, []);

        const finalUpdate = recordedUpdates.find((u) => u.id === idFinal);
        assert.equal(finalUpdate.set.status, 'cancelled');
        assert.equal(finalUpdate.set.searchPhase, 'CLOSED');
        assert.equal(finalUpdate.set.cancellationReason, 'NO_PROVIDER_FOUND');

        const decisionUpdate = recordedUpdates.find((u) => u.id === idDecisionExpired);
        assert.equal(decisionUpdate.set.status, 'cancelled');
        assert.equal(decisionUpdate.set.cancellationReason, 'NO_PROVIDER_FOUND');

        assert.ok(io.events.some((e) => e.room === 'cust-1' && e.name === 'bookingSearchPaused'));
        assert.ok(io.events.some((e) => e.room === 'p1' && e.name === 'bookingExpired'));
        assert.ok(io.events.some((e) => e.room === 'cust-2' && e.name === 'bookingCancelled'));
        assert.ok(io.events.some((e) => e.room === 'cust-3' && e.name === 'bookingCancelled'));
        // Provider who won the race MUST NOT receive a cancellation event
        assert.equal(io.events.some((e) => e.room === 'cust-4' && e.name === 'bookingCancelled'), false);
    } finally {
        SearchTimeoutConfig.findById = origConfigFindById;
        Booking.find = origBookingFind;
        Booking.findOneAndUpdate = origBookingFindOneAndUpdate;
        Notification.find = origNotifFind;
        Notification.deleteMany = origNotifDeleteMany;
        Notification.countDocuments = origNotifCount;
        Notification.create = origNotifCreate;
        BookingMatchTrace.findOne = origTraceFindOne;
        invalidateSearchTimeoutConfigCache();
    }
});
