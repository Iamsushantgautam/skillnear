import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BOOKING_STATUS_FILTERS,
  ACTIVE_BOOKING_STATUSES,
  ACTIVE_BOOKING_EXISTS_MESSAGE,
  isBookingActive,
  normalizeBookingFilterKey,
  resolveFilterKeyFromQuery,
  mapStatusToFilterBucket,
  matchesBookingStatusFilter,
  buildStatusCounts,
  formatBookingStatusLabel,
  getBookingStatusMeta,
  formatPaymentModeLabel,
  getPaymentStatusMeta,
  resolveBookingAmountDisplay,
  resolveProviderJobDetailAmounts,
  resolveBookingPaymentDisplay,
} from '../src/utils/bookingStatus.js';

test('client filters match backend order and labels exactly', () => {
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

test('maps every enum status and legacy aliases consistently without hiding unknown statuses', () => {
  assert.equal(mapStatusToFilterBucket('pending'), 'pending');
  assert.equal(mapStatusToFilterBucket('confirmed'), 'confirmed');
  assert.equal(mapStatusToFilterBucket('in_progress'), 'in_progress');
  assert.equal(mapStatusToFilterBucket('revision_requested'), 'in_progress');
  assert.equal(mapStatusToFilterBucket('delivered'), 'completed');
  assert.equal(mapStatusToFilterBucket('completed'), 'completed');
  assert.equal(mapStatusToFilterBucket('cancelled'), 'cancelled');
  assert.equal(mapStatusToFilterBucket('rejected'), 'cancelled');

  assert.equal(mapStatusToFilterBucket('unknown_state'), 'unknown');
  assert.equal(mapStatusToFilterBucket(null), 'unknown');
  assert.equal(matchesBookingStatusFilter({ status: 'unknown_state' }, 'pending'), false);
  assert.equal(formatBookingStatusLabel(''), 'Unknown');
  assert.equal(formatBookingStatusLabel(undefined), 'Unknown');
  assert.equal(formatBookingStatusLabel('on_hold'), 'on hold');
  assert.equal(getBookingStatusMeta('confirmed').label, 'Confirmed');
  assert.equal(getBookingStatusMeta('in_progress').label, 'In Progress');
  assert.equal(getBookingStatusMeta('delivered').label, 'Awaiting Payment');
  assert.equal(getBookingStatusMeta('delivered').tone, 'warning');
  assert.equal(
    getBookingStatusMeta('completed', { paymentStatus: 'pending' }).label,
    'Awaiting Payment'
  );
  assert.equal(
    getBookingStatusMeta('completed', { paymentStatus: 'pending' }).tone,
    'warning'
  );
  assert.equal(
    getBookingStatusMeta('completed', {
      paymentStatus: 'pending',
      utrStatus: 'PENDING_VERIFICATION',
    }).label,
    'Pending Verification'
  );
  assert.equal(
    getBookingStatusMeta('completed', { paymentStatus: 'paid' }).label,
    'Completed'
  );
  assert.equal(
    getBookingStatusMeta('completed', { paymentStatus: 'paid' }).tone,
    'success'
  );
  assert.equal(getPaymentStatusMeta('').label, 'Unknown');
});

test('resolveFilterKeyFromQuery maps legacy deep links while strict normalizer rejects them', () => {
  assert.equal(normalizeBookingFilterKey('upcoming'), null);
  assert.equal(normalizeBookingFilterKey('active'), null);
  assert.equal(resolveFilterKeyFromQuery('upcoming'), 'confirmed');
  assert.equal(resolveFilterKeyFromQuery('active'), 'in_progress');
  assert.equal(resolveFilterKeyFromQuery('requests'), 'pending');
  assert.equal(resolveFilterKeyFromQuery('bogus', 'all'), 'all');
});

test('buildStatusCounts keeps payment status separate from booking status', () => {
  const counts = buildStatusCounts([
    { status: 'completed', paymentStatus: 'unpaid' },
    { status: 'delivered', paymentStatus: 'pending' },
    { status: 'confirmed', paymentStatus: 'unpaid' },
    { status: 'revision_requested', paymentStatus: 'unpaid' },
    { status: 'cancelled', paymentStatus: 'refunded' },
    { status: 'weird_status', paymentStatus: 'paid' },
  ]);
  assert.deepEqual(counts, {
    all: 6,
    pending: 0,
    confirmed: 1,
    in_progress: 1,
    completed: 2,
    cancelled: 1,
    unknown: 1,
  });
});

test('resolveBookingAmountDisplay separates customer totals from provider earnings and avoids misleading zeros', () => {
  // Customer fixed price confirmed booking
  const custFixed = resolveBookingAmountDisplay(
    { status: 'confirmed', bookingMode: 'FIXED_PRICE', paymentSummary: { totalPaise: 35000 } },
    'customer'
  );
  assert.equal(custFixed.amount, 350);
  assert.equal(custFixed.isEstimated, false);

  // Customer hourly in_progress booking -> labeled Est. Total
  const custHourly = resolveBookingAmountDisplay(
    { status: 'in_progress', bookingMode: 'HOURLY_PROVIDER', paymentSummary: { totalPaise: 50000 } },
    'customer'
  );
  assert.equal(custHourly.amount, 500);
  assert.equal(custHourly.isEstimated, true);
  assert.equal(custHourly.label, 'Est. Total');

  // Provider active hourly booking -> strictly providerEarnings, labeled Est. Earnings
  const provHourly = resolveBookingAmountDisplay(
    {
      status: 'in_progress',
      bookingMode: 'HOURLY_PROVIDER',
      totalPrice: 9999, // must NEVER be used on provider side
      providerEarnings: { amountPaise: 45000, currency: 'INR', isEstimated: true },
    },
    'provider'
  );
  assert.equal(provHourly.amount, 450);
  assert.equal(provHourly.isEstimated, true);
  assert.equal(provHourly.label, 'Est. Earnings');

  // Missing or zero amount on active booking returns null (no misleading ₹0)
  const provMissing = resolveBookingAmountDisplay(
    { status: 'confirmed', bookingMode: 'FIXED_PRICE', providerEarnings: { amount: 0 } },
    'provider'
  );
  assert.equal(provMissing.amount, null);
});

test('isBookingActive blocks every active status and unlocks completed/delivered/cancelled/archived bookings', () => {
  for (const status of ACTIVE_BOOKING_STATUSES) {
    assert.equal(isBookingActive({ status, isArchived: false }), true);
    assert.equal(isBookingActive({ status, isArchived: true }), false);
  }
  assert.equal(isBookingActive({ status: 'completed' }), false);
  assert.equal(isBookingActive({ status: 'delivered' }), false);
  assert.equal(isBookingActive({ status: 'cancelled' }), false);
  assert.equal(isBookingActive({ status: 'rejected' }), false);
  assert.equal(
    ACTIVE_BOOKING_EXISTS_MESSAGE,
    'You already have an active booking. Complete or cancel it before creating a new request.'
  );
});

test('resolveBookingPaymentDisplay handles cancelled unpaid, refunds, cancellation charges, and active/completed bookings', () => {
  const cancelledCash = resolveBookingPaymentDisplay({
    status: 'cancelled',
    paymentMethod: 'cash_on_delivery',
    paymentStatus: 'pending',
    totalPricePaise: 63720,
    amountPaidPaise: 0,
  });
  assert.equal(cancelledCash.strikethroughTotal, true);
  assert.equal(cancelledCash.label, 'No payment due');
  assert.equal(cancelledCash.noPaymentDue, true);
  assert.equal(cancelledCash.outstandingPaise, 0);
  assert.equal(cancelledCash.allowPaymentAction, false);

  const cancelledOnlineUnpaid = resolveBookingPaymentDisplay({
    status: 'cancelled',
    paymentMethod: 'online',
    paymentStatus: 'unpaid',
    totalPricePaise: 63720,
    amountPaidPaise: 0,
  });
  assert.equal(cancelledOnlineUnpaid.strikethroughTotal, true);
  assert.equal(cancelledOnlineUnpaid.label, 'No payment due');
  assert.equal(cancelledOnlineUnpaid.noPaymentDue, true);
  assert.equal(cancelledOnlineUnpaid.outstandingPaise, 0);

  const cancelledPaidNoRefund = resolveBookingPaymentDisplay({
    status: 'cancelled',
    paymentMethod: 'online',
    paymentStatus: 'paid',
    totalPricePaise: 63720,
    amountPaidPaise: 63720,
    refundedPaise: 0,
  });
  assert.equal(cancelledPaidNoRefund.strikethroughTotal, false);
  assert.equal(cancelledPaidNoRefund.label, 'Refund pending');
  assert.equal(cancelledPaidNoRefund.refundPending, true);
  assert.equal(cancelledPaidNoRefund.noPaymentDue, false);

  const cancelledRefunded = resolveBookingPaymentDisplay({
    status: 'cancelled',
    paymentMethod: 'online',
    paymentStatus: 'refunded',
    totalPricePaise: 63720,
    amountPaidPaise: 63720,
    refundedPaise: 63720,
  });
  assert.equal(cancelledRefunded.strikethroughTotal, false);
  assert.equal(cancelledRefunded.label, 'Refunded');
  assert.equal(cancelledRefunded.refundPending, false);
  assert.equal(cancelledRefunded.noPaymentDue, false);

  const cancelledWithFee = resolveBookingPaymentDisplay({
    status: 'cancelled',
    paymentMethod: 'cash_on_delivery',
    paymentStatus: 'pending',
    totalPricePaise: 63720,
    amountPaidPaise: 0,
    cancellationFeePaise: 10000,
  });
  assert.equal(cancelledWithFee.label, 'Cancellation charge due');
  assert.equal(cancelledWithFee.noPaymentDue, false);
  assert.equal(cancelledWithFee.cancellationFeePaise, 10000);
  assert.equal(cancelledWithFee.outstandingPaise, 10000);

  const activePending = resolveBookingPaymentDisplay({
    status: 'confirmed',
    paymentMethod: 'cash_on_delivery',
    paymentStatus: 'pending',
    totalPricePaise: 50000,
    amountPaidPaise: 0,
  });
  assert.equal(activePending.strikethroughTotal, false);
  assert.equal(activePending.label, 'Pending');
  assert.equal(activePending.noPaymentDue, false);
  assert.equal(activePending.outstandingPaise, 50000);

  const completedPaid = resolveBookingPaymentDisplay({
    status: 'completed',
    paymentMethod: 'online',
    paymentStatus: 'paid',
    totalPricePaise: 50000,
    amountPaidPaise: 50000,
  });
  assert.equal(completedPaid.strikethroughTotal, false);
  assert.equal(completedPaid.label, 'Paid');
  assert.equal(completedPaid.allowPaymentAction, false);

  const utrPending = resolveBookingPaymentDisplay({
    status: 'completed',
    paymentMode: 'Online',
    paymentMethod: 'upi',
    paymentStatus: 'pending',
    utrStatus: 'PENDING_VERIFICATION',
    utrNumber: '412345678901',
    totalPricePaise: 8720,
  });
  assert.equal(utrPending.label, 'Pending Verification');
  assert.equal(utrPending.totalLabel, 'Order Total');
  assert.equal(utrPending.isTestPayment, false);
  assert.equal(utrPending.paymentStatus, 'pending');
  assert.equal(utrPending.tone, 'warning');
  assert.equal(utrPending.allowPaymentAction, false);
});

test('formatPaymentModeLabel normalizes Cash/Online and hides pending', () => {
  assert.equal(formatPaymentModeLabel({ paymentMode: 'Cash' }), 'Cash');
  assert.equal(formatPaymentModeLabel({ paymentMethod: 'cash_on_delivery' }), 'Cash');
  assert.equal(formatPaymentModeLabel({ paymentMode: 'Online' }), 'Online');
  assert.equal(formatPaymentModeLabel({ paymentMethod: 'upi' }), 'Online');
  assert.equal(formatPaymentModeLabel({ paymentMode: '', demoPaymentMethod: 'upi' }), 'Online');
  assert.equal(formatPaymentModeLabel({ paymentMode: 'Pending', paymentMethod: 'pending' }), '');
  assert.equal(formatPaymentModeLabel({}), '');
});

 test('requested job gross amount uses safe server booking value, not earnings', () => {
  const booking = { status: 'pending', bookingMode: 'FIXED_PRICE', bookingValuePaise: 355080, providerEarnings: {amountPaise: 250000} };
  assert.equal(resolveBookingAmountDisplay(booking, 'customer').amount, 3550.8);
  assert.equal(resolveBookingAmountDisplay(booking, 'provider').amount, 2500);
});

test('provider detail keeps booking total and reveals earnings only after completed and paid', () => {
  const booking = { status: 'in_progress', bookingValuePaise: 355080, providerEarnings: {amountPaise: 266310}, paymentStatus: 'pending' };
  assert.equal(resolveProviderJobDetailAmounts(booking).order.amount, 3550.8);
  assert.equal(resolveProviderJobDetailAmounts(booking).earnings, null);
  assert.equal(resolveProviderJobDetailAmounts({...booking, status: 'completed'}).earnings, null);
  const done = resolveProviderJobDetailAmounts({...booking, status: 'completed', paymentStatus: 'paid'});
  assert.equal(done.order.amount, 3550.8);
  assert.equal(done.earnings.amount, 2663.1);
});
