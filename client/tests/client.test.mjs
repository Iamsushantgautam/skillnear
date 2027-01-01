import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isSafeHttpUrl,
  normalizeExternalUrl,
  isSafeInternalRedirect,
} from '../src/utils/url.js';
import {
  isPublicAuthRequest,
  shouldClearSessionOn401,
} from '../src/utils/api.js';
import {
  INDIAN_STATES,
  getCitiesByStateCode,
  findIndianStateByName,
} from '../src/utils/locations.js';

test('isSafeHttpUrl permits only http and https URLs', () => {
  assert.equal(isSafeHttpUrl('https://skillnear.vercel.app'), true);
  assert.equal(isSafeHttpUrl('http://localhost:5000/api/health'), true);
  assert.equal(isSafeHttpUrl('javascript:alert(1)'), false);
  assert.equal(isSafeHttpUrl('data:text/html,<script>alert(1)</script>'), false);
  assert.equal(isSafeHttpUrl(''), false);
  assert.equal(isSafeHttpUrl(null), false);
});

test('normalizeExternalUrl blocks dangerous schemes and normalizes bare domains', () => {
  assert.equal(normalizeExternalUrl('maps.google.com/?q=1,2'), 'https://maps.google.com/?q=1,2');
  assert.equal(normalizeExternalUrl('https://example.com/a'), 'https://example.com/a');
  assert.equal(normalizeExternalUrl('javascript:alert(1)'), '');
  assert.equal(normalizeExternalUrl('vbscript:msgbox(1)'), '');
  assert.equal(normalizeExternalUrl('   '), '');
});

test('isSafeInternalRedirect prevents open redirects', () => {
  assert.equal(isSafeInternalRedirect('/dashboard'), true);
  assert.equal(isSafeInternalRedirect('/services?category=Salon'), true);
  assert.equal(isSafeInternalRedirect('//evil.com'), false);
  assert.equal(isSafeInternalRedirect('https://evil.com'), false);
  assert.equal(isSafeInternalRedirect('/\\evil.com'), false);
  assert.equal(isSafeInternalRedirect(''), false);
});

test('shouldClearSessionOn401 does not clear session for auth endpoints', () => {
  assert.equal(isPublicAuthRequest('/api/auth/login'), true);
  assert.equal(isPublicAuthRequest('/api/auth/register'), true);
  assert.equal(isPublicAuthRequest('/api/auth/forgot-password'), true);
  assert.equal(isPublicAuthRequest('/api/auth/reset-password'), true);
  assert.equal(isPublicAuthRequest('/api/bookings/mybookings'), false);

  assert.equal(shouldClearSessionOn401(401, '/api/auth/login'), false);
  assert.equal(shouldClearSessionOn401(401, '/api/auth/register'), false);
  assert.equal(shouldClearSessionOn401(401, '/api/bookings/mybookings'), true);
  assert.equal(shouldClearSessionOn401(500, '/api/bookings/mybookings'), false);
});

test('indianLocations provides all 36 Indian states/UTs and city lookups', () => {
  assert.equal(INDIAN_STATES.length, 36);
  const up = findIndianStateByName('uttar pradesh');
  assert.ok(up);
  assert.equal(up.isoCode, 'UP');
  const upCities = getCitiesByStateCode('UP');
  assert.ok(upCities.includes('Lucknow'));
  assert.deepEqual(getCitiesByStateCode(''), []);
  assert.deepEqual(getCitiesByStateCode('INVALID'), []);
});
