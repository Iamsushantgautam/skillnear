import { resolveAssetEntry } from './assetResolver.js';

/**
 * Canonical booking status filter mapping & formatting helpers.
 * Mirrors backend/utils/bookingStatus.js so customer and provider interfaces
 * share identical filter order, labels, mapping rules, and amount formatting.
 */

export const BOOKING_STATUS_FILTERS = Object.freeze([
  Object.freeze({ key: 'all', label: 'All' }),
  Object.freeze({ key: 'pending', label: 'Pending' }),
  Object.freeze({ key: 'confirmed', label: 'Confirmed' }),
  Object.freeze({ key: 'in_progress', label: 'In Progress' }),
  Object.freeze({ key: 'completed', label: 'Completed' }),
  Object.freeze({ key: 'cancelled', label: 'Cancelled' }),
]);

export const ACTIVE_BOOKING_STATUSES = Object.freeze([
  'pending',
  'confirmed',
  'in_progress',
  'revision_requested',
]);

export const ACTIVE_BOOKING_EXISTS_MESSAGE =
  'You already have an active booking. Complete or cancel it before creating a new request.';

export const CART_LOCKED_MESSAGE =
  'Your provider search is in progress. Complete or cancel your current booking before adding new services.';

export function isBookingActiveStatus(status) {
  if (typeof status !== 'string') return false;
  return ACTIVE_BOOKING_STATUSES.includes(status.trim().toLowerCase());
}

export function isBookingActive(booking) {
  if (!booking || booking.isArchived === true) return false;
  return isBookingActiveStatus(booking.status);
}

export const VALID_FILTER_KEYS = Object.freeze(
  BOOKING_STATUS_FILTERS.map((f) => f.key)
);

export const FILTER_TO_DB_STATUSES = Object.freeze({
  all: null,
  pending: Object.freeze(['pending']),
  confirmed: Object.freeze(['confirmed']),
  in_progress: Object.freeze(['in_progress', 'revision_requested']),
  completed: Object.freeze(['completed', 'delivered']),
  cancelled: Object.freeze(['cancelled', 'rejected']),
});

const DB_STATUS_TO_BUCKET = Object.freeze({
  pending: 'pending',
  confirmed: 'confirmed',
  in_progress: 'in_progress',
  revision_requested: 'in_progress',
  completed: 'completed',
  delivered: 'completed',
  cancelled: 'cancelled',
  rejected: 'cancelled',
});

// Legacy URL aliases mapped strictly at URL-read boundaries for old links/notifications
const LEGACY_FILTER_ALIASES = Object.freeze({
  upcoming: 'confirmed',
  active: 'in_progress',
  requests: 'pending',
});

export const BOOKING_STATUS_MAP = Object.freeze({
  pending: { label: 'Pending', tone: 'muted' },
  searching: { label: 'Searching', tone: 'muted' },
  confirmed: { label: 'Confirmed', tone: 'info' },
  accepted: { label: 'Confirmed', tone: 'info' },
  in_progress: { label: 'In Progress', tone: 'info' },
  delivered: { label: 'Awaiting Payment', tone: 'warning' },
  completed: { label: 'Completed', tone: 'success' },
  revision_requested: { label: 'In Progress', tone: 'info' },
  cancelled: { label: 'Cancelled', tone: 'danger' },
  rejected: { label: 'Cancelled', tone: 'danger' },
});

export const PAYMENT_STATUS_MAP = Object.freeze({
  paid: { label: 'Paid', tone: 'success' },
  unpaid: { label: 'Unpaid', tone: 'warning' },
  pending: { label: 'Pending', tone: 'muted' },
  failed: { label: 'Failed', tone: 'danger' },
  refunded: { label: 'Refunded', tone: 'muted' },
});

/**
 * Strictly normalizes a canonical filter key.
 * Returns null for unrecognized non-empty values (never silently maps to 'pending').
 */
export const normalizeBookingFilterKey = (raw) => {
  if (raw === undefined || raw === null) return 'all';
  const cleaned = String(raw).trim().toLowerCase();
  if (!cleaned) return 'all';
  return VALID_FILTER_KEYS.includes(cleaned) ? cleaned : null;
};

/**
 * Resolves a filter key from URL query params, mapping legacy deep links
 * (?filter=upcoming, ?filter=active) to their canonical equivalent.
 */
export const resolveFilterKeyFromQuery = (raw, fallback = 'all') => {
  if (raw === undefined || raw === null || String(raw).trim() === '') return fallback;
  const cleaned = String(raw).trim().toLowerCase();
  if (VALID_FILTER_KEYS.includes(cleaned)) return cleaned;
  if (LEGACY_FILTER_ALIASES[cleaned]) return LEGACY_FILTER_ALIASES[cleaned];
  return fallback;
};

/**
 * Maps a raw DB booking status to its canonical filter bucket.
 * Unknown or missing statuses explicitly return 'unknown' — NEVER 'pending'.
 */
export const mapStatusToFilterBucket = (status) => {
  if (typeof status !== 'string') return 'unknown';
  const key = status.trim().toLowerCase();
  if (!key) return 'unknown';
  return DB_STATUS_TO_BUCKET[key] || 'unknown';
};

export const matchesBookingStatusFilter = (bookingOrStatus, filterKey) => {
  const normalized = normalizeBookingFilterKey(filterKey);
  if (!normalized) return false;
  if (normalized === 'all') return true;
  const rawStatus =
    typeof bookingOrStatus === 'object' && bookingOrStatus !== null
      ? bookingOrStatus.status
      : bookingOrStatus;
  return mapStatusToFilterBucket(rawStatus) === normalized;
};

export const getFilterLabel = (filterKey) => {
  const match = BOOKING_STATUS_FILTERS.find((f) => f.key === filterKey);
  return match ? match.label : 'All';
};

export const buildStatusCounts = (records = []) => {
  const counts = {
    all: 0,
    pending: 0,
    confirmed: 0,
    in_progress: 0,
    completed: 0,
    cancelled: 0,
    unknown: 0,
  };
  if (!Array.isArray(records)) return counts;
  for (const item of records) {
    const rawStatus =
      typeof item === 'object' && item !== null ? item.status : item;
    const bucket = mapStatusToFilterBucket(rawStatus);
    counts.all += 1;
    if (bucket in counts) counts[bucket] += 1;
    else counts.unknown += 1;
  }
  return counts;
};

export const getBookingStatusMeta = (status, booking = null) => {
  if (typeof status !== 'string' || !status.trim()) {
    return { label: 'Unknown', tone: 'muted' };
  }
  const key = status.trim().toLowerCase();
  if ((key === 'delivered' || key === 'completed') && booking) {
    const payStatus = String(
      booking.paymentSummary?.status || booking.paymentStatus || ''
    ).toLowerCase();
    const utrStatus = String(
      booking.utrStatus || booking.paymentSummary?.utrStatus || ''
    ).toUpperCase();
    if (payStatus !== 'paid' && payStatus !== 'refunded') {
      return utrStatus === 'PENDING_VERIFICATION'
        ? { label: 'Pending Verification', tone: 'warning' }
        : { label: 'Awaiting Payment', tone: 'warning' };
    }
    return { label: 'Completed', tone: 'success' };
  }
  if (BOOKING_STATUS_MAP[key]) return BOOKING_STATUS_MAP[key];
  return {
    label: status.trim().replace(/_/g, ' '),
    tone: 'muted',
  };
};

export const getPaymentStatusMeta = (status) => {
  if (typeof status !== 'string' || !status.trim()) {
    return { label: 'Unknown', tone: 'muted' };
  }
  const key = status.trim().toLowerCase();
  if (PAYMENT_STATUS_MAP[key]) return PAYMENT_STATUS_MAP[key];
  return {
    label: status.trim().replace(/_/g, ' '),
    tone: 'muted',
  };
};

export const formatBookingStatusLabel = (status) => getBookingStatusMeta(status).label;

export const formatPaymentStatusLabel = (status) => getPaymentStatusMeta(status).label;

export const formatPaymentModeLabel = (bookingOrValue) => {
  const candidates =
    bookingOrValue && typeof bookingOrValue === 'object'
      ? [
          bookingOrValue.paymentSummary?.method,
          bookingOrValue.paymentMode,
          bookingOrValue.paymentMethod,
          bookingOrValue.demoPaymentMethod,
        ]
      : [bookingOrValue];
  for (const raw of candidates) {
    const cleaned = String(raw || '').trim();
    if (!cleaned) continue;
    const lower = cleaned.toLowerCase();
    if (lower === 'pending' || lower === 'unselected' || lower === 'none') continue;
    if (lower === 'cash' || lower === 'cash_on_delivery' || lower === 'cod') return 'Cash';
    if (lower === 'online' || lower === 'upi' || lower === 'card' || lower === 'netbanking' || lower === 'wallet') {
      return 'Online';
    }
    return cleaned;
  }
  return '';
};

/**
 * Resolves the role-appropriate booking amount display.
 * - Customer side: authoritative totalPaise / totalPrice (labeled 'Est. Total' for active hourly bookings).
 * - Provider side: strictly provider net earnings (never exposes customer GST/fees/subtotal).
 * - Returns amount: null instead of misleading 0 when the value is unavailable.
 */
export const resolveBookingAmountDisplay = (booking, mode = 'customer') => {
  if (!booking) return { amount: null, currency: 'INR', label: '', isEstimated: false };
  const isProvider = mode === 'provider';
  const currency = booking.currency || booking.providerEarnings?.currency || 'INR';
  const isHourly = booking.bookingMode === 'HOURLY_PROVIDER';
  const bucket = mapStatusToFilterBucket(booking.status);
  const isFinalized = bucket === 'completed';

  if (isProvider) {
    const earningsObj = booking.providerEarnings || null;
    const rawAmount = Number.isFinite(Number(earningsObj?.amountPaise)) && earningsObj?.amountPaise !== null && earningsObj?.amountPaise !== undefined
      ? Number(earningsObj.amountPaise) / 100
      : earningsObj?.amount !== null && earningsObj?.amount !== undefined && Number.isFinite(Number(earningsObj.amount))
      ? Number(earningsObj.amount)
      : null;
    const validAmount = rawAmount !== null && rawAmount >= 0 && (rawAmount > 0 || bucket === 'cancelled')
      ? rawAmount
      : null;
    const isEstimated =
      typeof earningsObj?.isEstimated === 'boolean'
        ? earningsObj.isEstimated
        : isHourly && !isFinalized;
    const label = isEstimated ? 'Est. Earnings' : 'Your Earnings';
    return {
      amount: validAmount,
      currency: earningsObj?.currency || currency,
      label,
      isEstimated,
    };
  }

  const totalPaise = booking.paymentSummary?.totalPaise ?? booking.bookingValuePaise ?? booking.totalPricePaise;
  const fallbackTotal = booking.totalPrice ?? booking.price;
  const rawTotal =
    totalPaise !== null && totalPaise !== undefined && Number.isFinite(Number(totalPaise))
      ? Number(totalPaise) / 100
      : fallbackTotal !== null && fallbackTotal !== undefined && Number.isFinite(Number(fallbackTotal))
      ? Number(fallbackTotal)
      : null;
  const validTotal = rawTotal !== null && rawTotal >= 0 && (rawTotal > 0 || bucket === 'cancelled')
    ? rawTotal
    : null;
  const isEstimated = isHourly && !isFinalized;
  const label = isEstimated ? 'Est. Total' : '';
  return {
    amount: validTotal,
    currency,
    label,
    isEstimated,
  };
};

// Shared provider job-detail presentation. Show gross value throughout the job;
// only reveal earnings once both service completion and collection are recorded.
export const resolveProviderJobDetailAmounts = (booking) => {
  const order = resolveBookingAmountDisplay(booking, 'customer');
  const completed = ['completed', 'delivered'].includes(String(booking?.status || '').toLowerCase());
  const paid = String(booking?.paymentSummary?.status || booking?.paymentStatus || '').toLowerCase() === 'paid'
    || (booking?.isDemoPayment === true && String(booking?.demoPaymentStatus || '').toLowerCase() === 'paid');
  return { order, earnings: completed && paid ? resolveBookingAmountDisplay(booking, 'provider') : null };
};

const toSafeDisplayPaise = (paiseVal, rupeeFallback = null) => {
  if (paiseVal !== null && paiseVal !== undefined && Number.isFinite(Number(paiseVal))) {
    return Math.max(0, Math.round(Number(paiseVal)));
  }
  if (rupeeFallback !== null && rupeeFallback !== undefined && Number.isFinite(Number(rupeeFallback))) {
    return Math.max(0, Math.round((Number(rupeeFallback) + Number.EPSILON) * 100));
  }
  return 0;
};

/**
 * Shared customer/card/detail payment presentation resolver.
 * Never mutates booking or payment records; strictly interprets persisted fields:
 * - Cancelled + unpaid + no cancellation charge -> strikethrough original amount + "No payment due"
 * - Cancelled + payment collected -> "Refund pending", "Partially refunded", or "Refunded"
 * - Cancelled + cancellation charge due -> shows charge separately, never claims nothing is owed
 * - Active / completed bookings -> preserves existing payment status semantics verbatim
 */
export const resolveBookingPaymentDisplay = (booking) => {
  const bucket = mapStatusToFilterBucket(booking?.status);
  const isCancelled = bucket === 'cancelled';
  const ps = booking?.paymentSummary || {};
  const paymentStatus = String(ps.status || booking?.paymentStatus || 'pending').toLowerCase();
  const baseMeta = getPaymentStatusMeta(paymentStatus);

  const totalPaise = toSafeDisplayPaise(
    ps.totalPaise ?? booking?.totalPricePaise,
    booking?.totalPrice ?? booking?.price ?? 0
  );
  const rawPaid = ps.amountPaidPaise ?? booking?.amountPaidPaise;
  const amountPaidPaise =
    rawPaid !== null &&
    rawPaid !== undefined &&
    Number.isFinite(Number(rawPaid)) &&
    (Number(rawPaid) > 0 || paymentStatus !== 'paid')
      ? Math.max(0, Math.round(Number(rawPaid)))
      : paymentStatus === 'paid'
        ? totalPaise
        : 0;
  const refundedPaise = toSafeDisplayPaise(ps.refundedPaise ?? booking?.refundedPaise, 0);
  const cancellationFeePaise = toSafeDisplayPaise(
    ps.cancellationFeePaise ?? booking?.cancellationFeePaise,
    0
  );

  if (!isCancelled) {
    const isPaid = paymentStatus === 'paid';
    const isUtrPending =
      String(booking?.utrStatus || ps.utrStatus || '').toUpperCase() === 'PENDING_VERIFICATION' &&
      !isPaid;
    if (isUtrPending) {
      return {
        isCancelled: false,
        paymentStatus,
        isTestPayment: false,
        label: 'Pending Verification',
        tone: 'warning',
        totalLabel: 'Order Total',
        strikethroughTotal: false,
        noPaymentDue: false,
        refundPending: false,
        cancellationFeePaise: 0,
        amountPaidPaise: 0,
        refundedPaise: 0,
        outstandingPaise: totalPaise,
        allowPaymentAction: false,
      };
    }
    const isRefunded = paymentStatus === 'refunded';
    return {
      isCancelled: false,
      paymentStatus,
      label: baseMeta.label,
      tone: baseMeta.tone,
      totalLabel: isPaid ? 'Total paid' : 'Total payable',
      strikethroughTotal: false,
      noPaymentDue: false,
      refundPending: false,
      cancellationFeePaise: 0,
      amountPaidPaise,
      refundedPaise,
      outstandingPaise: isRefunded ? 0 : Math.max(0, totalPaise - amountPaidPaise),
      allowPaymentAction: !isPaid && !isRefunded,
    };
  }

  // Cancelled booking: never show "Pending" for unpaid cancelled orders, and never hide real refunds or valid fees
  const netHeldPaise = Math.max(0, amountPaidPaise - refundedPaise);
  const remainingCancellationDuePaise = Math.max(0, cancellationFeePaise - netHeldPaise);

  if (paymentStatus === 'refunded' || (amountPaidPaise > 0 && refundedPaise >= amountPaidPaise)) {
    return {
      isCancelled: true,
      paymentStatus,
      label: remainingCancellationDuePaise > 0 ? 'Refunded · Cancellation charge due' : 'Refunded',
      tone: remainingCancellationDuePaise > 0 ? 'warning' : 'info',
      totalLabel: 'Original amount',
      strikethroughTotal: false,
      noPaymentDue: false,
      refundPending: false,
      cancellationFeePaise,
      amountPaidPaise,
      refundedPaise,
      outstandingPaise: remainingCancellationDuePaise,
      allowPaymentAction: false,
    };
  }

  if (amountPaidPaise > 0 || paymentStatus === 'paid') {
    if (cancellationFeePaise > 0 && netHeldPaise <= cancellationFeePaise) {
      return {
        isCancelled: true,
        paymentStatus,
        label: remainingCancellationDuePaise > 0 ? 'Cancellation charge due' : 'Paid',
        tone: remainingCancellationDuePaise > 0 ? 'warning' : 'success',
        totalLabel: 'Original amount',
        strikethroughTotal: false,
        noPaymentDue: false,
        refundPending: false,
        cancellationFeePaise,
        amountPaidPaise,
        refundedPaise,
        outstandingPaise: remainingCancellationDuePaise,
        allowPaymentAction: false,
      };
    }
    const isExactPartialRefund =
      refundedPaise > 0 &&
      cancellationFeePaise > 0 &&
      Math.abs(netHeldPaise - cancellationFeePaise) <= 1;
    return {
      isCancelled: true,
      paymentStatus,
      label: isExactPartialRefund ? 'Partially refunded' : 'Refund pending',
      tone: isExactPartialRefund ? 'info' : 'warning',
      totalLabel: 'Original amount',
      strikethroughTotal: false,
      noPaymentDue: false,
      refundPending: !isExactPartialRefund,
      cancellationFeePaise,
      amountPaidPaise,
      refundedPaise,
      outstandingPaise: remainingCancellationDuePaise,
      allowPaymentAction: false,
    };
  }

  if (cancellationFeePaise > 0) {
    return {
      isCancelled: true,
      paymentStatus,
      label: 'Cancellation charge due',
      tone: 'warning',
      totalLabel: 'Original amount',
      strikethroughTotal: true,
      noPaymentDue: false,
      refundPending: false,
      cancellationFeePaise,
      amountPaidPaise: 0,
      refundedPaise,
      outstandingPaise: cancellationFeePaise,
      allowPaymentAction: false,
    };
  }

  return {
    isCancelled: true,
    paymentStatus,
    label: 'No payment due',
    tone: 'muted',
    totalLabel: 'Original amount',
    strikethroughTotal: true,
    noPaymentDue: true,
    refundPending: false,
    cancellationFeePaise: 0,
    amountPaidPaise: 0,
    refundedPaise,
    outstandingPaise: 0,
    allowPaymentAction: false,
  };
};

/**
 * Resolves the booking category's own configured image for booking summary/history cards.
 * Uses only verified populated category references; NEVER falls back to an item's
 * service, sub-service, or variant image.
 */
export function resolveBookingCategoryImage(booking) {
  if (!booking || typeof booking !== 'object') return '';

  const fromBookingCategory =
    booking.category && typeof booking.category === 'object'
      ? booking.category.image
      : '';
  const fromServiceCategory =
    booking.service?.categoryId && typeof booking.service.categoryId === 'object'
      ? booking.service.categoryId.image
      : '';
  const fromItemCategory = Array.isArray(booking.items)
    ? booking.items.find(
        (it) =>
          it?.service?.categoryId &&
          typeof it.service.categoryId === 'object' &&
          String(it.service.categoryId.image || '').trim()
      )?.service?.categoryId?.image || ''
    : '';

  const raw = String(fromBookingCategory || fromServiceCategory || fromItemCategory || '').trim();
  if (!raw) return '';
  const entry = resolveAssetEntry(raw);
  return entry?.status === 'active' ? entry.url : raw;
}
