/**
 * Authoritative India Standard Time (Asia/Kolkata, UTC+05:30) utility for backend.
 *
 * Standards:
 * - Store timestamps in UTC as valid MongoDB Date values.
 * - Return ISO 8601 UTC strings from APIs.
 * - Convert to Asia/Kolkata exactly once for display using Intl.DateTimeFormat.
 * - Never treat missing/invalid timestamps as midnight or fabricate 5:30 AM.
 */

export const IST_TIMEZONE = 'Asia/Kolkata';
export const IST_LOCALE = 'en-IN';
export const IST_OFFSET_MINUTES = 330; // +05:30 (India has no DST)
export const IST_OFFSET_MS = IST_OFFSET_MINUTES * 60 * 1000;

const DATE_ONLY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const ISO_DATETIME_WITH_TZ_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/i;

const getValidDate = (value) => {
    if (value === null || value === undefined || value === '') return null;
    const d = value instanceof Date ? new Date(value.getTime()) : new Date(value);
    return Number.isNaN(d.getTime()) ? null : d;
};

const partsFormatter = new Intl.DateTimeFormat('en-GB', {
    timeZone: IST_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
});

export const getIstParts = (value = new Date()) => {
    const d = getValidDate(value);
    if (!d) return null;
    const parts = partsFormatter.formatToParts(d);
    const map = {};
    for (const p of parts) {
        if (p.type !== 'literal') map[p.type] = Number(p.value);
    }
    return {
        year: map.year,
        month: map.month,
        day: map.day,
        hour: map.hour === 24 ? 0 : map.hour,
        minute: map.minute,
        second: map.second,
    };
};

export const getIstYear = (value = new Date()) => {
    const p = getIstParts(value);
    return p ? p.year : new Date().getUTCFullYear();
};

export const getIstDateKey = (value = new Date()) => {
    const p = getIstParts(value);
    if (!p) return '';
    return `${String(p.year).padStart(4, '0')}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
};

export const isSameIstDay = (a, b) => {
    const ka = getIstDateKey(a);
    const kb = getIstDateKey(b);
    return Boolean(ka && kb && ka === kb);
};

export const isUtcMidnight = (value) => {
    const d = getValidDate(value);
    if (!d) return false;
    return (
        d.getUTCHours() === 0 &&
        d.getUTCMinutes() === 0 &&
        d.getUTCSeconds() === 0 &&
        d.getUTCMilliseconds() === 0
    );
};

/**
 * Converts an Indian calendar date (YYYY-MM-DD) + wall-clock hour/minute (IST)
 * into the exact corresponding UTC Date instance.
 */
export const istLocalToUtcDate = (dateStr, hour = 0, minute = 0, second = 0, ms = 0) => {
    const match = String(dateStr || '').trim().match(DATE_ONLY_RE);
    if (!match) return null;
    const y = Number(match[1]);
    const m = Number(match[2]);
    const d = Number(match[3]);
    if (m < 1 || m > 12 || d < 1 || d > 31) return null;
    const utcMs = Date.UTC(y, m - 1, d, Number(hour), Number(minute), Number(second), Number(ms)) - IST_OFFSET_MS;
    const out = new Date(utcMs);
    return Number.isNaN(out.getTime()) ? null : out;
};

/**
 * Returns exact UTC Date boundaries for one full Indian calendar day:
 * 00:00:00.000 IST -> 23:59:59.999 IST.
 */
export const getIstDayBoundsUtc = (dateStr = getIstDateKey(new Date())) => {
    const key = DATE_ONLY_RE.test(String(dateStr || '').trim())
        ? String(dateStr).trim()
        : getIstDateKey(new Date());
    const start = istLocalToUtcDate(key, 0, 0, 0, 0);
    const end = istLocalToUtcDate(key, 23, 59, 59, 999);
    return { dateKey: key, start, end };
};

/**
 * Returns exact UTC Date boundaries for an Indian calendar month (month1Indexed: 1..12).
 */
export const getIstMonthBoundsUtc = (year, month1Indexed) => {
    const y = Number(year);
    const m = Number(month1Indexed);
    const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const startStr = `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-01`;
    const endStr = `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(daysInMonth).padStart(2, '0')}`;
    return {
        start: istLocalToUtcDate(startStr, 0, 0, 0, 0),
        end: istLocalToUtcDate(endStr, 23, 59, 59, 999),
    };
};

export const getIstDayOfWeek = (dateStr) => {
    const match = String(dateStr || '').trim().match(DATE_ONLY_RE);
    if (!match) return null;
    const y = Number(match[1]);
    const m = Number(match[2]);
    const d = Number(match[3]);
    // Noon IST maps cleanly to the exact Indian weekday regardless of host timezone
    return new Date(Date.UTC(y, m - 1, d, 6, 30, 0)).getUTCDay();
};

const parseClockFromTimeSlot = (timeSlot = '') => {
    const raw = String(timeSlot || '').trim();
    if (!raw || /as soon as available/i.test(raw)) return null;
    const ampm = raw.match(/(\d{1,2}):(\d{2})\s*(AM|PM)/i);
    if (ampm) {
        let h = Number(ampm[1]);
        const min = Number(ampm[2]);
        const mer = ampm[3].toUpperCase();
        if (mer === 'PM' && h < 12) h += 12;
        if (mer === 'AM' && h === 12) h = 0;
        if (h >= 0 && h <= 23 && min >= 0 && min <= 59) return { hour: h, minute: min };
    }
    const twentyFour = raw.match(/(\d{1,2}):(\d{2})/);
    if (twentyFour) {
        const h = Number(twentyFour[1]);
        const min = Number(twentyFour[2]);
        if (h >= 0 && h <= 23 && min >= 0 && min <= 59) return { hour: h, minute: min };
    }
    return null;
};

/**
 * Safely parses incoming booking date values into a real UTC Date.
 * Eliminates the classic date-only -> UTC midnight -> fake 5:30 AM IST bug.
 */
export const parseIncomingBookingDate = (rawDate, timeSlot = '', now = new Date()) => {
    if (!rawDate) return now;
    if (rawDate instanceof Date) return Number.isNaN(rawDate.getTime()) ? now : rawDate;

    const str = String(rawDate).trim();
    if (ISO_DATETIME_WITH_TZ_RE.test(str)) {
        const d = new Date(str);
        return Number.isNaN(d.getTime()) ? now : d;
    }

    if (DATE_ONLY_RE.test(str)) {
        const clock = parseClockFromTimeSlot(timeSlot);
        if (clock) {
            return istLocalToUtcDate(str, clock.hour, clock.minute) || now;
        }
        // "As soon as available" booking with date-only payload uses real current server UTC time
        return now;
    }

    const fallback = new Date(str);
    return Number.isNaN(fallback.getTime()) ? now : fallback;
};

const dateTimeFormatter = new Intl.DateTimeFormat(IST_LOCALE, {
    timeZone: IST_TIMEZONE,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
});

const dateOnlyFormatter = new Intl.DateTimeFormat(IST_LOCALE, {
    timeZone: IST_TIMEZONE,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
});

const timeOnlyFormatter = new Intl.DateTimeFormat(IST_LOCALE, {
    timeZone: IST_TIMEZONE,
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
});

const upperMeridiem = (str) => String(str || '').replace(/\b(am|pm)\b/gi, (m) => m.toUpperCase());

export const formatIstDateTime = (value, fallback = 'Unavailable') => {
    const d = getValidDate(value);
    if (!d) return fallback;
    return upperMeridiem(dateTimeFormatter.format(d));
};

export const formatIstDate = (value, fallback = 'Unavailable') => {
    const d = getValidDate(value);
    if (!d) return fallback;
    return dateOnlyFormatter.format(d);
};

export const formatIstTime = (value, fallback = '') => {
    const d = getValidDate(value);
    if (!d) return fallback;
    return upperMeridiem(timeOnlyFormatter.format(d));
};

/**
 * Formats booking scheduled date without fabricating 5:30 AM on legacy date-only UTC-midnight rows.
 */
export const formatIstBookingDate = (value, fallback = 'Unavailable') => {
    const d = getValidDate(value);
    if (!d) return fallback;
    if (isUtcMidnight(d)) return formatIstDate(d, fallback);
    return formatIstDateTime(d, fallback);
};

/**
 * Formats integer totalMinutes into readable hours and minutes,
 * hiding zero-value units and handling singular/plural labels.
 */
export const formatDurationMinutes = (totalMinutes) => {
    const m = Math.floor(Number(totalMinutes));
    if (!Number.isFinite(m) || m < 0) return '';
    if (m === 0) return '< 1 minute';
    const hrs = Math.floor(m / 60);
    const rem = m % 60;
    const hrWord = hrs === 1 ? 'hour' : 'hours';
    const minWord = rem === 1 ? 'minute' : 'minutes';
    if (hrs === 0) return `${rem} ${minWord}`;
    if (rem === 0) return `${hrs} ${hrWord}`;
    return `${hrs} ${hrWord} ${rem} ${minWord}`;
};

/**
 * Calculates displayed service duration from minute boundaries rather than
 * flooring raw elapsed seconds across hidden seconds (e.g. 8:36:45 PM -> 9:04:10 PM = 28 minutes).
 * Preserves exact elapsed metrics separately for audit and hourly billing.
 */
export const computeDisplayDuration = (startRaw, endRaw) => {
    const startDate = getValidDate(startRaw);
    const endDate = getValidDate(endRaw);
    if (!startDate || !endDate) return null;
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
        label: formatDurationMinutes(totalMinutes),
        sameDay: isSameIstDay(startDate, endDate),
    };
};
