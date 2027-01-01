/**
 * Canonical booking status filter mapping shared across backend API queries,
 * status counts, pagination, and frontend list views.
 *
 * Real MongoDB Booking.status enum (backend/models/Booking.js):
 *   pending | confirmed | in_progress | delivered | completed | revision_requested | cancelled
 * (Legacy historical records may also contain 'rejected'.)
 *
 * Payment status (pending | unpaid | paid | failed | refunded) is strictly separate:
 * a completed + unpaid booking MUST remain in the 'completed' bucket.
 */

export const BOOKING_STATUS_FILTERS = Object.freeze([
    Object.freeze({ key: 'all', label: 'All' }),
    Object.freeze({ key: 'pending', label: 'Pending' }),
    Object.freeze({ key: 'confirmed', label: 'Confirmed' }),
    Object.freeze({ key: 'in_progress', label: 'In Progress' }),
    Object.freeze({ key: 'completed', label: 'Completed' }),
    Object.freeze({ key: 'cancelled', label: 'Cancelled' }),
]);

/**
 * Canonical active (non-terminal) booking statuses enforced by the
 * one-active-booking-per-customer policy across backend, DB index, and UI.
 * Terminal statuses (`completed`, `delivered`, `cancelled`, `rejected`) unlock new bookings.
 */
export const ACTIVE_BOOKING_STATUSES = Object.freeze([
    'pending',
    'confirmed',
    'in_progress',
    'revision_requested',
]);

export const TERMINAL_BOOKING_STATUSES = Object.freeze([
    'completed',
    'delivered',
    'cancelled',
    'rejected',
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

export function computeActiveSlotKey({ userId, status, isArchived = false } = {}) {
    if (!userId || isArchived === true || !isBookingActiveStatus(status)) {
        return null;
    }
    return String(userId).trim() || null;
}

export function isActiveSlotDuplicateError(err) {
    if (!err || err.code !== 11000) return false;
    const msg = String(err.message || '');
    const keyPattern = err.keyPattern || {};
    return (
        Object.prototype.hasOwnProperty.call(keyPattern, 'activeSlotKey') ||
        msg.includes('unique_active_booking_per_customer') ||
        msg.includes('activeSlotKey')
    );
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

/**
 * Strictly normalizes a filter query key.
 * - Empty/null/undefined -> 'all'
 * - Exact canonical key (case-insensitive) -> canonical key
 * - Any other non-empty value -> null (NEVER silently falls back to 'pending' or 'all')
 */
export function normalizeBookingFilterKey(raw) {
    if (raw === undefined || raw === null) return 'all';
    const cleaned = String(raw).trim().toLowerCase();
    if (!cleaned) return 'all';
    return VALID_FILTER_KEYS.includes(cleaned) ? cleaned : null;
}

/**
 * Maps a raw DB booking status to its canonical filter bucket.
 * Unknown or missing statuses explicitly return 'unknown' — NEVER 'pending'.
 */
export function mapStatusToFilterBucket(status) {
    if (typeof status !== 'string') return 'unknown';
    const key = status.trim().toLowerCase();
    if (!key) return 'unknown';
    return DB_STATUS_TO_BUCKET[key] || 'unknown';
}

export function getDbStatusesForFilter(filterKey) {
    const normalized = normalizeBookingFilterKey(filterKey);
    if (!normalized) return [];
    return FILTER_TO_DB_STATUSES[normalized] || null;
}

/**
 * Returns a MongoDB match clause for the given canonical filter key,
 * or null when filterKey is 'all'. Caller should validate with normalizeBookingFilterKey first.
 */
export function buildMongoStatusMatch(filterKey) {
    const statuses = getDbStatusesForFilter(filterKey);
    if (statuses === null) return null;
    if (statuses.length === 1) return { status: statuses[0] };
    return { status: { $in: [...statuses] } };
}

export function matchesBookingStatusFilter(bookingOrStatus, filterKey) {
    const normalized = normalizeBookingFilterKey(filterKey);
    if (!normalized) return false;
    if (normalized === 'all') return true;
    const rawStatus =
        typeof bookingOrStatus === 'object' && bookingOrStatus !== null
            ? bookingOrStatus.status
            : bookingOrStatus;
    return mapStatusToFilterBucket(rawStatus) === normalized;
}

export function createEmptyStatusCounts() {
    return {
        all: 0,
        pending: 0,
        confirmed: 0,
        in_progress: 0,
        completed: 0,
        cancelled: 0,
        unknown: 0,
    };
}

/**
 * Computes canonical filter counts from an array of booking docs/objects
 * or raw status strings.
 */
export function buildStatusCounts(records = []) {
    const counts = createEmptyStatusCounts();
    if (!Array.isArray(records)) return counts;
    for (const item of records) {
        const rawStatus =
            typeof item === 'object' && item !== null ? item.status : item;
        const bucket = mapStatusToFilterBucket(rawStatus);
        counts.all += 1;
        if (bucket in counts) {
            counts[bucket] += 1;
        } else {
            counts.unknown += 1;
        }
    }
    return counts;
}

/**
 * Converts a MongoDB $group ({ _id: status, count }) aggregate result into canonical counts.
 */
export function buildStatusCountsFromGroups(groups = []) {
    const counts = createEmptyStatusCounts();
    if (!Array.isArray(groups)) return counts;
    for (const g of groups) {
        const n = Math.max(0, Number(g?.count || 0));
        if (!n) continue;
        const bucket = mapStatusToFilterBucket(g?._id);
        counts.all += n;
        if (bucket in counts) {
            counts[bucket] += n;
        } else {
            counts.unknown += n;
        }
    }
    return counts;
}

/**
 * Parses optional list pagination params.
 * Returns { enabled: false } when neither page nor limit is supplied so existing
 * non-paginated callers stay 100% backwards compatible.
 */
export function parseListPagination(query = {}, { defaultLimit = 20, maxLimit = 100 } = {}) {
    const hasPage = query?.page !== undefined && String(query.page).trim() !== '';
    const hasLimit = query?.limit !== undefined && String(query.limit).trim() !== '';
    if (!hasPage && !hasLimit) {
        return { enabled: false, page: 1, limit: null, skip: 0 };
    }
    const rawPage = Number(query.page);
    const rawLimit = Number(query.limit);
    const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;
    const limit =
        Number.isFinite(rawLimit) && rawLimit >= 1
            ? Math.min(Math.floor(rawLimit), maxLimit)
            : defaultLimit;
    return {
        enabled: true,
        page,
        limit,
        skip: (page - 1) * limit,
    };
}

export function shouldReturnWithMeta(query = {}) {
    const raw = String(query?.withMeta ?? '').trim().toLowerCase();
    return raw === '1' || raw === 'true' || raw === 'yes';
}
