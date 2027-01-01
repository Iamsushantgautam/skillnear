export const deriveLocalMatchState = (booking) => {
  if (!booking) return 'IDLE';
  if (booking.matchState) return booking.matchState;
  if (booking.status === 'cancelled') return 'CANCELLED';
  if (
    ['confirmed', 'in_progress', 'delivered', 'completed', 'revision_requested'].includes(
      booking.status
    )
  ) {
    return 'ACCEPTED';
  }
  if (booking.status === 'pending') {
    if (booking.searchPhase === 'AWAITING_EXTENSION_DECISION') {
      return 'AWAITING_EXTENSION_DECISION';
    }
    if (booking.searchPhase === 'SEARCHING') {
      return 'SEARCHING';
    }
    return 'SEARCHING';
  }
  return 'IDLE';
};

const getExtensionsCount = (booking) => {
  const val = Number(booking?.extensionsUsed ?? booking?.searchExtensionsUsed ?? 0);
  return Number.isFinite(val) && val >= 0 ? val : 0;
};

const getExpiresMs = (booking) => {
  if (!booking?.searchExpiresAt) return 0;
  const ms = new Date(booking.searchExpiresAt).getTime();
  return Number.isFinite(ms) ? ms : 0;
};

/**
 * Guards against delayed/stale socket or polling snapshots reverting an active
 * extended SEARCHING state back to AWAITING_EXTENSION_DECISION / NO_PROVIDER_AVAILABLE
 * or reverting terminal ACCEPTED / CANCELLED states.
 */
export const isStaleBookingSnapshot = (prev, incoming, serverNowMs = Date.now()) => {
  if (!prev || !incoming) return false;
  if (!prev._id || !incoming._id || String(prev._id) !== String(incoming._id)) return false;

  const prevState = deriveLocalMatchState(prev);
  const nextState = deriveLocalMatchState(incoming);
  const prevTerminal = prevState === 'ACCEPTED' || prevState === 'CANCELLED';
  const nextTerminal = nextState === 'ACCEPTED' || nextState === 'CANCELLED';

  // Never allow reverting a terminal state back to searching/paused
  if (prevTerminal && !nextTerminal) return true;
  // Always honor genuine terminal transitions immediately (accept or cancel)
  if (nextTerminal) return false;

  const prevUsed = getExtensionsCount(prev);
  const nextUsed = getExtensionsCount(incoming);
  if (nextUsed < prevUsed) return true;

  const prevExpMs = getExpiresMs(prev);
  const nextExpMs = getExpiresMs(incoming);
  if (
    prevState === 'SEARCHING' &&
    prevExpMs > serverNowMs &&
    (nextState === 'AWAITING_EXTENSION_DECISION' || nextState === 'NO_PROVIDER_AVAILABLE') &&
    nextUsed <= prevUsed &&
    (!nextExpMs || nextExpMs <= prevExpMs)
  ) {
    return true;
  }

  if (
    prevState === 'SEARCHING' &&
    nextState === 'SEARCHING' &&
    nextUsed === prevUsed &&
    prevExpMs > 0 &&
    nextExpMs > 0 &&
    nextExpMs < prevExpMs
  ) {
    return true;
  }

  return false;
};

export const resolveSelectedPaymentMode = (booking) => {
  if (!booking) return null;
  const rawMode = String(booking.paymentMode || '').trim().toLowerCase();
  if (rawMode === 'cash') return 'Cash';
  if (rawMode === 'online') return 'Online';

  const rawMethod = String(booking.paymentMethod || '').trim().toLowerCase();
  if (['cash_on_delivery', 'cash', 'cod'].includes(rawMethod)) return 'Cash';
  if (['online', 'upi', 'card', 'bank_transfer'].includes(rawMethod)) return 'Online';
  return null;
};

const ELIGIBILITY_REASON_LABELS = Object.freeze({
  MISSING_PROVIDER: 'Your provider profile could not be verified.',
  MISSING_INPUT: 'Booking details are incomplete.',
  NOT_PROVIDER_ROLE: 'Only provider accounts can accept booking requests.',
  BANNED: 'Your provider account is currently restricted.',
  ACCOUNT_INACTIVE: 'Your provider account is inactive.',
  NOT_APPROVED: 'Your provider account is not approved yet.',
  UNAVAILABLE: 'Turn on availability to accept booking requests.',
  SELF_BOOKING: 'You cannot accept your own booking request.',
  BOOKING_MODE_MISMATCH: 'This booking type is not enabled on your provider profile.',
  NO_APPROVED_SERVICES: 'No approved services are configured on your provider profile.',
  EMPTY_ITEMS: 'This booking has no valid service items.',
  INVALID_SERVICE_ID: 'This booking references an invalid service.',
  ITEM_PROFESSION_UNMAPPED: 'This service is missing an active profession mapping.',
  NO_ACTIVE_PROFESSION_MAPPED: 'The profession mapped to this service is currently inactive.',
  PROFESSION_MISMATCH: 'Your approved profession does not match this service.',
  SKILL_MISMATCH: 'A required skill for this service is not approved on your account.',
  CATEGORY_MISMATCH: 'This service category is not approved on your provider profile.',
  SERVICE_MISMATCH: 'This service is not approved on your provider profile.',
  VARIANT_OR_SUBSERVICE_MISMATCH: 'The requested service option or variant is not approved on your profile.',
  OUT_OF_SERVICE_PIN_OR_RADIUS: 'This booking is outside your configured PIN codes or service radius.',
  OUT_OF_AREA: 'This booking is outside your service coverage area.',
});

export const formatBookingEligibilityError = (
  err,
  fallback = 'Could not accept this request.'
) => {
  const data = err?.response?.data || {};
  const reasons = Array.isArray(data.reasons) ? data.reasons : [];
  if (reasons.length > 0) {
    const mapped = reasons
      .map((code) => ELIGIBILITY_REASON_LABELS[String(code || '').trim().toUpperCase()])
      .filter(Boolean);
    if (mapped.length > 0) return [...new Set(mapped)].join(' ');
  }
  const msg = String(data.message || '').trim();
  return msg || fallback;
};
