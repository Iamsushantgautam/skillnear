import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { deriveLocalMatchState, isStaleBookingSnapshot } from '../src/utils/bookingMatchState.js';

const read = (rel) => fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');

test('deriveLocalMatchState stays SEARCHING for extended booking with empty notifiedProviders', () => {
  assert.equal(
    deriveLocalMatchState({
      _id: 'b1',
      status: 'pending',
      searchPhase: 'SEARCHING',
      extensionsUsed: 1,
      notifiedProviders: [],
      searchExpiresAt: new Date(Date.now() + 120_000).toISOString(),
    }),
    'SEARCHING'
  );
});

test('isStaleBookingSnapshot blocks stale timeout/pause events without blocking real accept or cancel', () => {
  const nowMs = Date.parse('2026-12-31T15:50:00.000Z');
  const extendedSearching = {
    _id: 'b1',
    status: 'pending',
    searchPhase: 'SEARCHING',
    matchState: 'SEARCHING',
    extensionsUsed: 1,
    searchExpiresAt: '2026-12-31T15:52:00.000Z',
  };

  // Delayed pause event from round 0 must be ignored
  assert.equal(
    isStaleBookingSnapshot(
      extendedSearching,
      {
        _id: 'b1',
        status: 'pending',
        searchPhase: 'AWAITING_EXTENSION_DECISION',
        matchState: 'AWAITING_EXTENSION_DECISION',
        extensionsUsed: 0,
        searchExpiresAt: '2026-12-31T15:49:00.000Z',
      },
      nowMs
    ),
    true
  );

  // Premature NO_PROVIDER_AVAILABLE during active extension must be ignored
  assert.equal(
    isStaleBookingSnapshot(
      extendedSearching,
      {
        _id: 'b1',
        status: 'pending',
        matchState: 'NO_PROVIDER_AVAILABLE',
        extensionsUsed: 1,
        searchExpiresAt: '2026-12-31T15:52:00.000Z',
      },
      nowMs
    ),
    true
  );

  // Older deadline within same extension round must be ignored
  assert.equal(
    isStaleBookingSnapshot(
      extendedSearching,
      {
        _id: 'b1',
        status: 'pending',
        searchPhase: 'SEARCHING',
        matchState: 'SEARCHING',
        extensionsUsed: 1,
        searchExpiresAt: '2026-12-31T15:51:00.000Z',
      },
      nowMs
    ),
    true
  );

  // Genuine final pause after extended deadline elapsed is allowed
  assert.equal(
    isStaleBookingSnapshot(
      extendedSearching,
      {
        _id: 'b1',
        status: 'pending',
        searchPhase: 'AWAITING_EXTENSION_DECISION',
        matchState: 'AWAITING_EXTENSION_DECISION',
        extensionsUsed: 1,
        searchExpiresAt: '2026-12-31T15:52:00.000Z',
      },
      nowMs + 125_000
    ),
    false
  );

  // Genuine provider acceptance & customer/timeout cancellation are ALWAYS accepted
  assert.equal(
    isStaleBookingSnapshot(extendedSearching, { _id: 'b1', status: 'confirmed', matchState: 'ACCEPTED' }, nowMs),
    false
  );
  assert.equal(
    isStaleBookingSnapshot(extendedSearching, { _id: 'b1', status: 'cancelled', matchState: 'CANCELLED' }, nowMs),
    false
  );

  // Terminal states never revert to searching
  assert.equal(
    isStaleBookingSnapshot({ _id: 'b1', status: 'confirmed', matchState: 'ACCEPTED' }, extendedSearching, nowMs),
    true
  );
  assert.equal(
    isStaleBookingSnapshot({ _id: 'b1', status: 'cancelled', matchState: 'CANCELLED' }, extendedSearching, nowMs),
    true
  );
});

test('BookingStatusProvider & ProviderFindingPage protect extended search from races and keep Cancel available', () => {
  const providerSrc = read('src/context/BookingStatusProvider.jsx');
  const pageSrc = read('src/pages/booking/ProviderFindingPage.jsx');

  assert.match(providerSrc, /isStaleBookingSnapshot/);
  assert.match(providerSrc, /extendingRef/);
  assert.match(providerSrc, /activeBookingRef/);
  assert.match(providerSrc, /searchPhase:\s*'SEARCHING'/);

  assert.match(pageSrc, /setNowMs\(Date\.now\(\)\)/);
  assert.match(pageSrc, /viewState === 'SEARCHING'[\s\S]*?Cancel request/);
  assert.match(pageSrc, /open=\{viewState === 'AWAITING_EXTENSION_DECISION'\}/);
});
