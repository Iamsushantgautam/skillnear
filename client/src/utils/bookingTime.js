/**
 * Shared Asia/Kolkata (IST, UTC+05:30) date-time & actual service duration utility
 * used across customer/provider interfaces, BookedServiceCard,
 * BookingDetailsPage, ServiceDurationSummary, InvoicePreview, Chat,
 * Payments, Notifications, and Login Devices.
 *
 * Standards:
 * - APIs store & return UTC ISO 8601 timestamps.
 * - Convert to Asia/Kolkata exactly once for display using Intl.DateTimeFormat.
 * - Format: "29 Dec 2026, 8:37 PM" (date-only: "29 Dec 2026").
 * - Display duration uses minute boundaries:
 *   totalMinutes = Math.floor(endMs / 60000) - Math.floor(startMs / 60000)
 *   so 8:36:45 PM -> 9:04:10 PM displays as 28 minutes while exact elapsed seconds
 *   remain preserved separately for audit and hourly billing.
 * - Never fabricate 5:30 AM for missing/invalid timestamps or legacy UTC-midnight date-only rows.
 */

export const MARKETPLACE_TIMEZONE = 'Asia/Kolkata';
export const IST_OFFSET_MS = 330 * 60 * 1000;

const dateTimeFormatter = new Intl.DateTimeFormat('en-IN', {
  timeZone: MARKETPLACE_TIMEZONE,
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
});

const dateOnlyFormatter = new Intl.DateTimeFormat('en-IN', {
  timeZone: MARKETPLACE_TIMEZONE,
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});

const timeOnlyFormatter = new Intl.DateTimeFormat('en-IN', {
  timeZone: MARKETPLACE_TIMEZONE,
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
});

const keyFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: MARKETPLACE_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const upperMeridiem = (str) => String(str || '').replace(/\b(am|pm)\b/gi, (m) => m.toUpperCase());

export const getIstDateKey = (value = new Date()) => {
  if (!value) return '';
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  const parts = keyFormatter.formatToParts(d);
  const map = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }
  return `${map.year}-${map.month}-${map.day}`;
};

export const isUtcMidnight = (value) => {
  if (!value) return false;
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return false;
  return (
    d.getUTCHours() === 0 &&
    d.getUTCMinutes() === 0 &&
    d.getUTCSeconds() === 0 &&
    d.getUTCMilliseconds() === 0
  );
};

export const getServiceStartTime = (booking) =>
  booking?.duration?.actualStartedAt ||
  booking?.serviceOtpVerifiedAt ||
  booking?.startedAt ||
  null;

export const getServiceEndTime = (booking) =>
  booking?.duration?.actualCompletedAt ||
  booking?.completedAt ||
  null;

/**
 * Formats a UTC/ISO timestamp in Asia/Kolkata as "29 Dec 2026, 8:37 PM".
 */
export const formatDateTime = (value, fallback = 'Unavailable') => {
  if (!value) return fallback;
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return fallback;
  return upperMeridiem(dateTimeFormatter.format(d));
};

/**
 * Formats a UTC/ISO timestamp as date only in Asia/Kolkata ("29 Dec 2026").
 */
export const formatDateOnly = (value, fallback = 'Unavailable') => {
  if (!value) return fallback;
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return fallback;
  return dateOnlyFormatter.format(d);
};

/**
 * Formats a booking scheduled date safely without displaying fake "5:30 AM"
 * for legacy date-only rows stored at exact UTC midnight (00:00:00.000Z).
 */
export const formatBookingDate = (value, fallback = 'Unavailable') => {
  if (!value) return fallback;
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return fallback;
  if (isUtcMidnight(d)) return formatDateOnly(d, fallback);
  return formatDateTime(d, fallback);
};

export const formatTimeOnly = (value, fallback = '') => {
  if (!value) return fallback;
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return fallback;
  return upperMeridiem(timeOnlyFormatter.format(d));
};

/**
 * Converts integer totalMinutes to full-word hours & minutes,
 * hiding zero-value units and handling singular/plural grammar.
 */
export const formatHoursMinutes = (totalMinutes) => {
  const m = Number(totalMinutes);
  if (!Number.isFinite(m) || m < 0) return '';
  const safe = Math.floor(m);
  if (safe === 0) return '< 1 minute';
  const hours = Math.floor(safe / 60);
  const minutes = safe % 60;
  const hrWord = hours === 1 ? 'hour' : 'hours';
  const minWord = minutes === 1 ? 'minute' : 'minutes';
  if (hours === 0) return `${minutes} ${minWord}`;
  if (minutes === 0) return `${hours} ${hrWord}`;
  return `${hours} ${hrWord} ${minutes} ${minWord}`;
};

/**
 * Formats a raw duration span (no start/end wall-clock timestamps).
 * For actual service start/end durations, always use computeElapsedDuration().
 */
export const formatDurationMs = (diffMs) => {
  const safeMs = Number(diffMs);
  if (!Number.isFinite(safeMs) || safeMs < 0) return null;
  const totalMinutes = Math.floor(safeMs / 60000);
  return formatHoursMinutes(totalMinutes);
};

/**
 * Calculates displayed service duration between minute boundaries:
 * totalMinutes = Math.floor(endMs / 60000) - Math.floor(startMs / 60000)
 * Preserves exactElapsedMs / exactElapsedSeconds / rawElapsedMinutes separately
 * for audit and hourly billing without altering rounding rules.
 * Evaluates same-day strictly in Asia/Kolkata (not browser-local timezone).
 */
export const computeElapsedDuration = (startRaw, endRaw) => {
  if (!startRaw || !endRaw) return null;
  const startDate = new Date(startRaw);
  const endDate = new Date(endRaw);
  const startMs = startDate.getTime();
  const endMs = endDate.getTime();
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs < startMs) {
    return null;
  }
  const exactElapsedMs = endMs - startMs;
  const exactElapsedSeconds = Math.floor(exactElapsedMs / 1000);
  const rawElapsedMinutes = Math.floor(exactElapsedMs / 60000);
  const totalMinutes = Math.floor(endMs / 60000) - Math.floor(startMs / 60000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return {
    totalMinutes,
    hours,
    minutes,
    exactElapsedMs,
    exactElapsedSeconds,
    rawElapsedMinutes,
    label: formatHoursMinutes(totalMinutes),
    sameDay: getIstDateKey(startDate) === getIstDateKey(endDate),
  };
};

export const getServiceDurationLabel = (booking) => {
  const elapsed = computeElapsedDuration(
    getServiceStartTime(booking),
    getServiceEndTime(booking)
  );
  return elapsed ? elapsed.label : null;
};

/**
 * Returns canonical timing state for unstarted, ongoing (live elapsed),
 * and completed bookings. Never fabricates a completion date.
 */
export const getServiceTimingState = (booking, nowMs = Date.now()) => {
  const startedAt = getServiceStartTime(booking);
  const completedAt = getServiceEndTime(booking);
  const rawStatus = String(booking?.status || 'pending').toLowerCase();
  const isCompletedStatus = rawStatus === 'completed' || rawStatus === 'delivered';

  if (!startedAt) {
    if (isCompletedStatus && completedAt) {
      return {
        state: 'completed_missing_start',
        startedAt: null,
        completedAt,
        totalMinutes: null,
        durationLabel: '',
      };
    }
    return {
      state: 'not_started',
      startedAt: null,
      completedAt: null,
      totalMinutes: null,
      durationLabel: 'Not started',
    };
  }

  if (!completedAt) {
    const startMs = new Date(startedAt).getTime();
    const elapsed = Number.isFinite(startMs) && nowMs >= startMs
      ? computeElapsedDuration(startedAt, new Date(nowMs).toISOString())
      : null;
    return {
      state: 'in_progress',
      startedAt,
      completedAt: null,
      totalMinutes: elapsed ? elapsed.totalMinutes : null,
      durationLabel: elapsed ? elapsed.label : '',
    };
  }

  const elapsed = computeElapsedDuration(startedAt, completedAt);
  if (!elapsed) {
    return {
      state: 'invalid',
      startedAt,
      completedAt,
      totalMinutes: null,
      durationLabel: '',
    };
  }

  return {
    state: 'completed',
    startedAt,
    completedAt,
    totalMinutes: elapsed.totalMinutes,
    durationLabel: elapsed.label,
  };
};

export const formatElapsedSummary = (startRaw, endRaw) => {
  const elapsed = computeElapsedDuration(startRaw, endRaw);
  if (!elapsed) {
    return startRaw ? `Service started: ${formatDateTime(startRaw)}` : 'Not started';
  }
  return `Service started: ${formatDateTime(startRaw)} | Service completed: ${formatDateTime(endRaw)} | Total duration: ${elapsed.label}`;
};
