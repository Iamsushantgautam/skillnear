/**
 * Shared India Standard Time (Asia/Kolkata, UTC+05:30) formatter for Admin Console.
 * Consistent format: "29 Dec 2026, 8:37 PM" (date-only: "29 Dec 2026").
 * Never fabricates 5:30 AM for missing/invalid timestamps or legacy UTC-midnight date-only values.
 */

export const MARKETPLACE_TIMEZONE = 'Asia/Kolkata';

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

const upperMeridiem = (s) => String(s || '').replace(/\b(am|pm)\b/gi, (m) => m.toUpperCase());

export const isUtcMidnight = (value) => {
  if (!value) return false;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return false;
  return (
    d.getUTCHours() === 0 &&
    d.getUTCMinutes() === 0 &&
    d.getUTCSeconds() === 0 &&
    d.getUTCMilliseconds() === 0
  );
};

export const formatDateTime = (value, fallback = 'Unavailable') => {
  if (!value) return fallback;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return fallback;
  return upperMeridiem(dateTimeFormatter.format(d));
};

export const formatDateOnly = (value, fallback = 'Unavailable') => {
  if (!value) return fallback;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return fallback;
  return dateOnlyFormatter.format(d);
};

export const formatBookingDate = (value, fallback = 'Unavailable') => {
  if (!value) return fallback;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return fallback;
  if (isUtcMidnight(d)) return formatDateOnly(d, fallback);
  return formatDateTime(d, fallback);
};

export const formatHoursMinutes = (totalMinutes) => {
  const m = Math.floor(Number(totalMinutes));
  if (!Number.isFinite(m) || m < 0) return '';
  if (m === 0) return '< 1 minute';
  const hours = Math.floor(m / 60);
  const minutes = m % 60;
  const hrWord = hours === 1 ? 'hour' : 'hours';
  const minWord = minutes === 1 ? 'minute' : 'minutes';
  if (hours === 0) return `${minutes} ${minWord}`;
  if (minutes === 0) return `${hours} ${hrWord}`;
  return `${hours} ${hrWord} ${minutes} ${minWord}`;
};

/**
 * Calculates displayed service duration between minute boundaries:
 * totalMinutes = Math.floor(endMs / 60000) - Math.floor(startMs / 60000).
 */
export const computeDisplayDuration = (startRaw, endRaw) => {
  if (!startRaw || !endRaw) return null;
  const startMs = new Date(startRaw).getTime();
  const endMs = new Date(endRaw).getTime();
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs < startMs) return null;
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
  };
};
