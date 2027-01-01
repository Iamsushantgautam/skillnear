import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { formatBookingEligibilityError } from '../src/utils/bookingMatchState.js';

const read = (rel) => fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');

test('formatBookingEligibilityError renders readable explanations from backend reasons array', () => {
  assert.match(
    formatBookingEligibilityError({
      response: { data: { reasons: ['ITEM_PROFESSION_UNMAPPED'], message: 'You are not eligible to accept this booking request.' } },
    }),
    /missing an active profession mapping/i
  );
  assert.match(
    formatBookingEligibilityError({
      response: { data: { reasons: ['SKILL_MISMATCH'] } },
    }),
    /required skill/i
  );
  assert.match(
    formatBookingEligibilityError({
      response: { data: { reasons: ['OUT_OF_SERVICE_PIN_OR_RADIUS'] } },
    }),
    /outside your configured PIN codes or service radius/i
  );
  assert.equal(
    formatBookingEligibilityError({ response: { data: { message: 'This request has expired.' } } }),
    'This request has expired.'
  );
  assert.equal(
    formatBookingEligibilityError({}, 'Fallback text'),
    'Fallback text'
  );
});

test('all provider accept handlers use formatBookingEligibilityError and refresh invalid/expired offers', () => {
  const accountSrc = read('src/pages/account/AccountPage.jsx');
  const detailsSrc = read('src/pages/booking/BookingDetailsPage.jsx');
  const appSrc = read('src/provider-app/ProviderApp.jsx');

  assert.match(accountSrc, /formatBookingEligibilityError/);
  assert.match(accountSrc, /setJobsRefreshVersion/);

  assert.match(detailsSrc, /formatBookingEligibilityError/);
  assert.match(detailsSrc, /PROVIDER_NOT_ELIGIBLE/);
  assert.match(detailsSrc, /OFFER_EXPIRED/);
  assert.match(detailsSrc, /BOOKING_ALREADY_CLAIMED/);

  assert.match(appSrc, /formatBookingEligibilityError/);
  assert.match(appSrc, /loadPartnerData\(\)/);
});
