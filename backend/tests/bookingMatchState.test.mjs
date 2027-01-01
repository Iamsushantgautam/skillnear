import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { deriveBookingMatchState } from '../controllers/bookingController.js';

describe('deriveBookingMatchState', () => {
    const now = Date.parse('2026-12-29T12:00:00.000Z');

    test('returns SEARCHING for active pending booking with notified providers and unexpired window', () => {
        const state = deriveBookingMatchState(
            {
                status: 'pending',
                bookingMode: 'FIXED_PRICE',
                notifiedProviders: ['p1'],
                searchExpiresAt: new Date(now + 60000),
            },
            now
        );
        assert.equal(state, 'SEARCHING');
    });

    test('returns AWAITING_EXTENSION_DECISION or CANCELLED when search window expires, and NO_PROVIDER_AVAILABLE when no providers notified', () => {
        assert.equal(
            deriveBookingMatchState(
                {
                    status: 'pending',
                    bookingMode: 'FIXED_PRICE',
                    notifiedProviders: ['p1'],
                    searchExpiresAt: new Date(now - 1000),
                    searchExtensionsUsed: 0,
                    searchMaxExtensions: 2,
                },
                now
            ),
            'AWAITING_EXTENSION_DECISION'
        );
        assert.equal(
            deriveBookingMatchState(
                {
                    status: 'pending',
                    bookingMode: 'FIXED_PRICE',
                    notifiedProviders: ['p1'],
                    searchExpiresAt: new Date(now - 1000),
                    searchExtensionsUsed: 2,
                    searchMaxExtensions: 2,
                },
                now
            ),
            'CANCELLED'
        );
        assert.equal(
            deriveBookingMatchState(
                {
                    status: 'pending',
                    bookingMode: 'FIXED_PRICE',
                    notifiedProviders: [],
                    searchExpiresAt: new Date(now + 60000),
                },
                now
            ),
            'NO_PROVIDER_AVAILABLE'
        );
    });

    test('returns ACCEPTED for confirmed/in_progress/completed and CANCELLED for cancelled', () => {
        assert.equal(deriveBookingMatchState({ status: 'confirmed' }, now), 'ACCEPTED');
        assert.equal(deriveBookingMatchState({ status: 'in_progress' }, now), 'ACCEPTED');
        assert.equal(deriveBookingMatchState({ status: 'completed' }, now), 'ACCEPTED');
        assert.equal(deriveBookingMatchState({ status: 'cancelled' }, now), 'CANCELLED');
    });

    test('keeps SEARCHING during active extended window even when notifiedProviders is empty', () => {
        assert.equal(
            deriveBookingMatchState(
                {
                    status: 'pending',
                    bookingMode: 'FIXED_PRICE',
                    searchPhase: 'SEARCHING',
                    searchExtensionsUsed: 1,
                    searchMaxExtensions: 2,
                    notifiedProviders: [],
                    searchExpiresAt: new Date(now + 120_000),
                },
                now
            ),
            'SEARCHING'
        );

        // Once the extended deadline actually elapses, transition to decision prompt or final cancel
        assert.equal(
            deriveBookingMatchState(
                {
                    status: 'pending',
                    bookingMode: 'FIXED_PRICE',
                    searchPhase: 'SEARCHING',
                    searchExtensionsUsed: 1,
                    searchMaxExtensions: 2,
                    notifiedProviders: [],
                    searchExpiresAt: new Date(now - 1000),
                },
                now
            ),
            'AWAITING_EXTENSION_DECISION'
        );
        assert.equal(
            deriveBookingMatchState(
                {
                    status: 'pending',
                    bookingMode: 'FIXED_PRICE',
                    searchPhase: 'SEARCHING',
                    searchExtensionsUsed: 2,
                    searchMaxExtensions: 2,
                    notifiedProviders: [],
                    searchExpiresAt: new Date(now - 1000),
                },
                now
            ),
            'CANCELLED'
        );
    });
});
