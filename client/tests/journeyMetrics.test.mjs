import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isValidGeoCoord,
  haversineDistanceKm,
  formatDistanceKm,
  formatEtaMinutes,
  formatLocationFreshness,
  isNewerLocationUpdate,
} from '../src/utils/journeyMetrics.js';

test('isValidGeoCoord rejects null, blank, zero-zero, NaN, and out-of-range coordinates', () => {
  assert.equal(isValidGeoCoord(26.8467, 80.9462), true);
  assert.equal(isValidGeoCoord('26.8467', '80.9462'), true);
  assert.equal(isValidGeoCoord(0, 0), false);
  assert.equal(isValidGeoCoord(null, 80.9), false);
  assert.equal(isValidGeoCoord('', 80.9), false);
  assert.equal(isValidGeoCoord(95, 80.9), false);
  assert.equal(isValidGeoCoord(26.8, 190), false);
});

test('haversineDistanceKm, formatDistanceKm, and formatEtaMinutes return realistic values', () => {
  const km = haversineDistanceKm(
    { lat: 26.8467, lng: 80.9462 },
    { lat: 26.8567, lng: 80.9462 }
  );
  assert.ok(km > 1.0 && km < 1.2, `Expected ~1.11 km, got ${km}`);
  assert.equal(haversineDistanceKm({ lat: 0, lng: 0 }, { lat: 26.8, lng: 80.9 }), null);

  assert.equal(formatDistanceKm(0.42), '420 m');
  assert.equal(formatDistanceKm(2.44), '2.4 km');
  assert.equal(formatDistanceKm(null), '');

  assert.equal(formatEtaMinutes(0.2), '~1 min');
  assert.equal(formatEtaMinutes(11.6), '~12 min');
  assert.equal(formatEtaMinutes(65), '~1 hr 5 min');
  assert.equal(formatEtaMinutes(null), '');
});

test('formatLocationFreshness flags stale coordinates after 2 minutes', () => {
  const now = Date.parse('2026-12-30T15:00:00Z');
  assert.deepEqual(
    formatLocationFreshness('2026-12-30T14:59:40Z', now),
    { label: 'Live location updated just now', isStale: false }
  );
  assert.deepEqual(
    formatLocationFreshness('2026-12-30T14:55:00Z', now),
    { label: 'Last updated 5 min ago', isStale: true }
  );
  assert.deepEqual(formatLocationFreshness(null, now), { label: '', isStale: false });
});

test('isNewerLocationUpdate accepts fresh fixes and drops out-of-order stale coordinates', () => {
  const prev = { lat: 26.85, lng: 80.95, updatedAt: '2026-12-30T15:01:00Z' };
  assert.equal(isNewerLocationUpdate(prev, { lat: 26.851, lng: 80.951, updatedAt: '2026-12-30T15:00:30Z' }), false);
  assert.equal(isNewerLocationUpdate(prev, { lat: 26.852, lng: 80.952, updatedAt: '2026-12-30T15:01:20Z' }), true);
  assert.equal(isNewerLocationUpdate(null, { lat: 26.852, lng: 80.952, updatedAt: '2026-12-30T15:01:20Z' }), true);
  assert.equal(isNewerLocationUpdate(prev, { lat: 0, lng: 0, updatedAt: '2026-12-30T15:02:00Z' }), false);
});
