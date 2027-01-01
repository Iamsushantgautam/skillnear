import { isSafeAssetUrl } from './catalogHelpers.js';
import { toPaise, isValidObjectId } from './security.js';
import { haversineDistanceKm } from './bookingEligibility.js';
import { getIstDayOfWeek, istLocalToUtcDate } from './istTime.js';

export { isValidObjectId };

export const DEFAULT_WEEKLY_SCHEDULE = [
    { dayOfWeek: 0, isAvailable: false, startHour: '09:00', endHour: '18:00' },
    { dayOfWeek: 1, isAvailable: true, startHour: '09:00', endHour: '19:00' },
    { dayOfWeek: 2, isAvailable: true, startHour: '09:00', endHour: '19:00' },
    { dayOfWeek: 3, isAvailable: true, startHour: '09:00', endHour: '19:00' },
    { dayOfWeek: 4, isAvailable: true, startHour: '09:00', endHour: '19:00' },
    { dayOfWeek: 5, isAvailable: true, startHour: '09:00', endHour: '19:00' },
    { dayOfWeek: 6, isAvailable: true, startHour: '10:00', endHour: '18:00' },
];

export const parseHourToMinutes = (str = '09:00') => {
    const match = String(str || '').trim().match(/^(\d{1,2}):(\d{2})$/);
    if (!match) return null;
    const h = Number(match[1]);
    const m = Number(match[2]);
    if (h < 0 || h > 23 || m < 0 || m > 59) return null;
    return h * 60 + m;
};

export const formatMinutesToTime = (totalMinutes) => {
    const h = Math.floor(totalMinutes / 60);
    const m = totalMinutes % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
};

export const validateHourlyOfferingInput = (body = {}, { partial = false } = {}) => {
    const errors = {};
    const data = {};

    if (!partial || body.categoryId !== undefined) {
        if (!isValidObjectId(body.categoryId)) {
            errors.categoryId = 'A valid category is required.';
        } else {
            data.categoryId = String(body.categoryId).trim();
        }
    }

    if (body.serviceGroupId !== undefined) {
        const raw = String(body.serviceGroupId || '').trim();
        if (raw && !isValidObjectId(raw)) {
            errors.serviceGroupId = 'Invalid service group reference.';
        } else {
            data.serviceGroupId = raw || null;
        }
    }

    if (body.subServiceId !== undefined) data.subServiceId = String(body.subServiceId || '').trim();
    if (body.variantId !== undefined) data.variantId = String(body.variantId || '').trim();

    if (!partial || body.title !== undefined) {
        const title = String(body.title || '').trim();
        if (title.length < 2) errors.title = 'Offering title must be at least 2 characters.';
        else data.title = title.slice(0, 100);
    }

    if (body.description !== undefined) {
        data.description = String(body.description || '').trim().slice(0, 600);
    }

    if (!partial || body.hourlyRateInPaise !== undefined || body.hourlyRate !== undefined) {
        let paise = null;
        if (body.hourlyRateInPaise !== undefined && body.hourlyRateInPaise !== null && body.hourlyRateInPaise !== '') {
            paise = Math.round(Number(body.hourlyRateInPaise));
        } else if (body.hourlyRate !== undefined && body.hourlyRate !== null && body.hourlyRate !== '') {
            paise = toPaise(Number(body.hourlyRate));
        }
        if (!Number.isFinite(paise) || paise < 5000 || paise > 5000000) {
            errors.hourlyRate = 'Hourly rate must be between ₹50 and ₹50,000.';
        } else {
            data.hourlyRateInPaise = paise;
        }
    }

    const minMin =
        body.minimumBookingMinutes !== undefined ? Math.trunc(Number(body.minimumBookingMinutes)) : undefined;
    const maxMin =
        body.maximumBookingMinutes !== undefined ? Math.trunc(Number(body.maximumBookingMinutes)) : undefined;
    const incMin =
        body.bookingIncrementMinutes !== undefined ? Math.trunc(Number(body.bookingIncrementMinutes)) : undefined;

    if (minMin !== undefined) {
        if (!Number.isFinite(minMin) || minMin < 30 || minMin > 480) {
            errors.minimumBookingMinutes = 'Minimum booking duration must be between 30 and 480 minutes.';
        } else data.minimumBookingMinutes = minMin;
    }

    if (maxMin !== undefined) {
        if (!Number.isFinite(maxMin) || maxMin < 30 || maxMin > 720) {
            errors.maximumBookingMinutes = 'Maximum booking duration must be between 30 and 720 minutes.';
        } else data.maximumBookingMinutes = maxMin;
    }

    if (data.minimumBookingMinutes && data.maximumBookingMinutes && data.maximumBookingMinutes < data.minimumBookingMinutes) {
        errors.maximumBookingMinutes = 'Maximum duration cannot be less than minimum duration.';
    }

    if (incMin !== undefined) {
        if (!Number.isFinite(incMin) || incMin < 15 || incMin > 120) {
            errors.bookingIncrementMinutes = 'Booking increment must be between 15 and 120 minutes.';
        } else data.bookingIncrementMinutes = incMin;
    }

    if (body.supportedLocations !== undefined) {
        const list = Array.isArray(body.supportedLocations)
            ? body.supportedLocations.map((l) => String(l || '').trim()).filter(Boolean)
            : ['Lucknow'];
        data.supportedLocations = [...new Set(list.length ? list : ['Lucknow'])];
    }

    if (body.portfolioImages !== undefined) {
        if (!Array.isArray(body.portfolioImages)) {
            errors.portfolioImages = 'Portfolio images must be an array.';
        } else {
            const safe = [];
            for (const url of body.portfolioImages) {
                const trimmed = String(url || '').trim();
                if (!trimmed) continue;
                if (!isSafeAssetUrl(trimmed)) {
                    errors.portfolioImages = 'All portfolio images must be valid https:// URLs or relative paths.';
                    break;
                }
                safe.push(trimmed);
            }
            if (!errors.portfolioImages) data.portfolioImages = safe.slice(0, 12);
        }
    }

    if (body.isActive !== undefined) data.isActive = Boolean(body.isActive);

    return { data, errors, isValid: Object.keys(errors).length === 0 };
};

export const computeHourlyBookingQuote = ({
    hourlyRateInPaise,
    durationMinutes,
    minimumBookingMinutes = 60,
    maximumBookingMinutes = 480,
    bookingIncrementMinutes = 60,
    platformFeePaise = 0,
    taxRate = 0,
}) => {
    const rate = Math.round(Number(hourlyRateInPaise));
    const duration = Math.trunc(Number(durationMinutes));
    const minM = Math.max(30, Number(minimumBookingMinutes) || 60);
    const maxM = Math.max(minM, Number(maximumBookingMinutes) || 480);
    const incM = Math.max(15, Number(bookingIncrementMinutes) || 60);
    const fee = Math.max(0, Math.round(Number(platformFeePaise) || 0));

    if (!Number.isFinite(rate) || rate <= 0) {
        return { error: 'This offering does not have a valid hourly rate.', statusCode: 400, code: 'INVALID_RATE' };
    }
    if (!Number.isFinite(duration) || duration < minM || duration > maxM) {
        return {
            error: `Duration must be between ${minM} and ${maxM} minutes.`,
            statusCode: 400,
            code: 'INVALID_DURATION',
        };
    }
    if ((duration - minM) % incM !== 0 && duration % incM !== 0) {
        return {
            error: `Duration must be in increments of ${incM} minutes.`,
            statusCode: 400,
            code: 'INVALID_INCREMENT',
        };
    }

    const subtotalPaise = Math.round((rate * duration) / 60);
    const taxPaise = Math.round((subtotalPaise + fee) * taxRate);
    const totalPricePaise = subtotalPaise + fee + taxPaise;

    return {
        hourlyRateInPaise: rate,
        hourlyRate: rate / 100,
        durationMinutes: duration,
        hours: Math.round((duration / 60) * 100) / 100,
        subtotalPaise,
        platformFeePaise: fee,
        taxPaise,
        totalPricePaise,
        subtotal: subtotalPaise / 100,
        platformFee: fee / 100,
        tax: taxPaise / 100,
        totalPrice: totalPricePaise / 100,
        taxRate,
        currency: 'INR',
    };
};

export const hasScheduleOverlap = (existingBookings = [], candidateStart, candidateEnd) => {
    const startMs = new Date(candidateStart).getTime();
    const endMs = new Date(candidateEnd).getTime();
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) return false;

    return existingBookings.some((b) => {
        if (!b || !['pending', 'confirmed', 'in_progress', 'revision_requested'].includes(b.status)) {
            return false;
        }
        const bStart = new Date(b.scheduledStart || b.date).getTime();
        const bEnd = b.scheduledEnd
            ? new Date(b.scheduledEnd).getTime()
            : bStart + Math.max(60, Number(b.durationMinutes) || 60) * 60000;
        if (!Number.isFinite(bStart) || !Number.isFinite(bEnd)) return false;
        return bStart < endMs && bEnd > startMs;
    });
};

export const buildAvailableSlots = ({
    weeklySchedule = [],
    dateStr,
    durationMinutes = 60,
    bookedRanges = [],
    nowMs = Date.now(),
}) => {
    const match = String(dateStr || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!match) return [];
    const dayOfWeek = getIstDayOfWeek(dateStr);

    const scheduleSource =
        Array.isArray(weeklySchedule) && weeklySchedule.length > 0
            ? weeklySchedule
            : DEFAULT_WEEKLY_SCHEDULE;
    const dayRule = scheduleSource.find((d) => Number(d.dayOfWeek) === dayOfWeek);
    if (!dayRule || dayRule.isAvailable === false) return [];

    const startMin = parseHourToMinutes(dayRule.startHour || '09:00');
    const endMin = parseHourToMinutes(dayRule.endHour || '19:00');
    const duration = Math.max(30, Number(durationMinutes) || 60);
    if (startMin === null || endMin === null || endMin - startMin < duration) return [];

    const slots = [];
    for (let cursor = startMin; cursor + duration <= endMin; cursor += 60) {
        const slotStart = istLocalToUtcDate(dateStr, Math.floor(cursor / 60), cursor % 60, 0, 0);
        if (!slotStart) continue;
        const slotEnd = new Date(slotStart.getTime() + duration * 60000);
        if (slotStart.getTime() <= nowMs + 15 * 60000) continue;

        const overlaps = hasScheduleOverlap(bookedRanges, slotStart, slotEnd);
        if (!overlaps) {
            slots.push({
                label: formatMinutesToTime(cursor),
                endLabel: formatMinutesToTime(cursor + duration),
                scheduledStart: slotStart.toISOString(),
                scheduledEnd: slotEnd.toISOString(),
                available: true,
            });
        }
    }
    return slots;
};

export const getDistanceKm = haversineDistanceKm;

export const sanitizePublicProvider = (userDoc, extras = {}) => {
    if (!userDoc) return null;
    const pd = userDoc.providerDetails || {};
    const isVerified = Boolean(pd.isApproved && pd.verificationStatus !== 'rejected');
    const locality = String(userDoc.address?.locality || '').trim();
    const city = String(userDoc.address?.city || 'Lucknow').trim();

    return {
        _id: String(userDoc._id),
        name: userDoc.fullName || userDoc.name || 'Professional',
        username: userDoc.username || '',
        avatar: userDoc.profileImage || userDoc.avatar || '',
        title: pd.title || '',
        about: pd.about || '',
        experienceYears: Number(pd.experienceYears || 0),
        skills: Array.isArray(pd.skills) ? pd.skills : [],
        qualifications: Array.isArray(pd.qualifications) ? pd.qualifications : [],
        isVerified,
        availability: pd.availability !== false,
        enabledBookingModes:
            Array.isArray(pd.enabledBookingModes) && pd.enabledBookingModes.length > 0
                ? pd.enabledBookingModes
                : ['FIXED_PRICE', 'HOURLY_PROVIDER'],
        selectedCategories: Array.isArray(pd.selectedCategories) ? pd.selectedCategories : [],
        serviceAreas: Array.isArray(pd.serviceAreas) ? pd.serviceAreas : [],
        city,
        locality,
        // Never expose private residential street, email, phone, or password
        rating: extras.rating ?? null,
        reviewCount: extras.reviewCount ?? 0,
        startingHourlyRateInPaise: extras.startingHourlyRateInPaise ?? null,
        startingHourlyRate:
            extras.startingHourlyRateInPaise != null
                ? extras.startingHourlyRateInPaise / 100
                : null,
        distanceKm: extras.distanceKm ?? null,
        availableToday: Boolean(extras.availableToday),
        offeringsCount: extras.offeringsCount ?? 0,
        isSaved: Boolean(extras.isSaved),
    };
};
