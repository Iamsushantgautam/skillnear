import {
    findCatalogLeafDocs,
    normalizeIdList,
    normalizeSkillList,
    resolveEffectiveItemProfessions,
} from './professionHelpers.js';

const isObjectIdLike = (value) => /^[a-f0-9]{24}$/i.test(String(value || '').trim());

export const isValidLatLng = (lat, lng) => {
    const aLat = Number(lat);
    const aLng = Number(lng);
    if (!Number.isFinite(aLat) || !Number.isFinite(aLng)) return false;
    if (Math.abs(aLat) < 0.0001 && Math.abs(aLng) < 0.0001) return false;
    return aLat >= -90 && aLat <= 90 && aLng >= -180 && aLng <= 180;
};

export const haversineDistanceKm = (lat1, lon1, lat2, lon2) => {
    if (!isValidLatLng(lat1, lon1) || !isValidLatLng(lat2, lon2)) {
        return null;
    }
    const aLat = Number(lat1);
    const aLon = Number(lon1);
    const bLat = Number(lat2);
    const bLon = Number(lon2);
    const R = 6371;
    const dLat = ((bLat - aLat) * Math.PI) / 180;
    const dLon = ((bLon - aLon) * Math.PI) / 180;
    const a =
        Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.cos((aLat * Math.PI) / 180) *
            Math.cos((bLat * Math.PI) / 180) *
            Math.sin(dLon / 2) *
            Math.sin(dLon / 2);
    return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) * 10) / 10;
};

export const normalizeServiceId = (item) =>
    String(
        item?.service?._id ||
            item?.service ||
            item?.serviceGroupId ||
            item?.serviceId ||
            ''
    ).trim();

const getServiceDoc = (item, servicesById) => {
    const srvId = normalizeServiceId(item);
    if (srvId) {
        const hydrated =
            servicesById instanceof Map
                ? servicesById.get(srvId)
                : servicesById?.[srvId];
        if (hydrated) return hydrated;
    }
    if (item?.service && typeof item.service === 'object' && item.service._id) {
        return item.service;
    }
    return null;
};

export const ELIGIBILITY_REASON_MESSAGES = Object.freeze({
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

export const formatEligibilityReasons = (
    reasons = [],
    fallback = 'You are not eligible to accept this booking request.'
) => {
    const list = Array.isArray(reasons) ? reasons : [reasons];
    const messages = [];
    const seen = new Set();
    for (const code of list) {
        const key = String(code || '').trim().toUpperCase();
        if (!key || seen.has(key)) continue;
        seen.add(key);
        const mapped = ELIGIBILITY_REASON_MESSAGES[key];
        if (mapped) messages.push(mapped);
    }
    return messages.length > 0 ? messages.join(' ') : fallback;
};

const resolveItemCategoryId = (item, srvDoc) => {
    const candidates = [
        item?.categoryId,
        srvDoc?.categoryId?._id,
        srvDoc?.categoryId,
    ];
    for (const c of candidates) {
        const s = String(c || '').trim();
        if (isObjectIdLike(s)) return s;
    }
    return '';
};

/**
 * Checks whether an approved, active, available provider offers EVERY requested
 * item using canonical MongoDB Category/Service/Sub-service/Variant IDs.
 *
 * - Never matches on display names or loose category slugs alone.
 * - Supports approved service-group entries (`subServiceId: ''`, `variantId: 'base'`)
 *   matching all descendants strictly within that exact canonical Service ObjectId.
 * - Accepts optional active `offerings` (`ProviderOffering` records) as an
 *   authoritative capability source alongside `providerDetails`.
 * - Multi-item bookings require the single provider to offer ALL items (`every`).
 */
export const evaluateProviderItems = (
    providerDoc,
    items = [],
    servicesById = new Map(),
    {
        offerings = [],
        activeProfessionIds = null,
        requireProfessionMapping = false,
    } = {}
) => {
    if (!providerDoc) return { ok: false, reason: 'MISSING_PROVIDER' };
    if (providerDoc.role && providerDoc.role !== 'provider') return { ok: false, reason: 'NOT_PROVIDER_ROLE' };
    if (providerDoc.isBanned === true) return { ok: false, reason: 'BANNED' };
    if (providerDoc.isActive === false) return { ok: false, reason: 'ACCOUNT_INACTIVE' };

    const pd = providerDoc.providerDetails || {};
    if (pd.isApproved !== true) return { ok: false, reason: 'NOT_APPROVED' };
    if (pd.availability === false) return { ok: false, reason: 'UNAVAILABLE' };

    const approvedProfSet = new Set(normalizeIdList(pd.approvedProfessionIds));
    const approvedSkillSet = new Set(normalizeSkillList(pd.approvedSkills));
    const enforceProfessions = activeProfessionIds instanceof Set;
    const matchedProfessionIds = new Set();

    const selectedCategoryIds = new Set(
        (Array.isArray(pd.selectedCategoryIds) ? pd.selectedCategoryIds : [])
            .map((id) => String(id?._id || id || '').trim())
            .filter(isObjectIdLike)
    );
    const selectedServices = new Set(
        (Array.isArray(pd.selectedServices) ? pd.selectedServices : [])
            .map((id) => String(id?._id || id || '').trim())
            .filter(isObjectIdLike)
    );

    const optionsByService = new Map();
    const groupWideServices = new Set();

    const recordCapability = (sId, subIdRaw, varIdRaw) => {
        if (!isObjectIdLike(sId)) return;
        selectedServices.add(sId);
        const subId = String(subIdRaw || '').trim();
        const varId = String(varIdRaw || '').trim();
        // Whole service-group approval (no sub-service constraint, base variant)
        if (!subId && (!varId || varId === 'base')) {
            groupWideServices.add(sId);
            return;
        }
        if (!optionsByService.has(sId)) {
            optionsByService.set(sId, new Set());
        }
        const optSet = optionsByService.get(sId);
        if (varId && varId !== 'base') optSet.add(varId);
        if (subId) optSet.add(subId);
        // Legacy records stored subServiceId inside variantId with empty subServiceId
        if (varId && varId !== 'base' && !subId) optSet.add(varId);
        // Sub-service without nested variant explicitly permits base booking of that sub-service
        if (subId && (!varId || varId === 'base')) optSet.add(subId);
    };

    for (const opt of Array.isArray(pd.selectedOptions) ? pd.selectedOptions : []) {
        const sId = String(opt?.service?._id || opt?.service || '').trim();
        recordCapability(sId, opt?.subServiceId, opt?.variantId);
    }

    for (const off of Array.isArray(offerings) ? offerings : []) {
        if (!off || off.isActive === false || off.isModeratedHidden === true) continue;
        const catId = String(off?.categoryId?._id || off?.categoryId || '').trim();
        if (isObjectIdLike(catId) && selectedCategoryIds.size > 0) {
            selectedCategoryIds.add(catId);
        }
        const sId = String(off?.serviceGroupId?._id || off?.serviceGroupId || off?.service || '').trim();
        recordCapability(sId, off?.subServiceId, off?.variantId);
    }

    if (selectedServices.size === 0 && optionsByService.size === 0 && !Array.isArray(pd.categoryConsultations)) {
        return { ok: false, reason: 'NO_APPROVED_SERVICES' };
    }

    const enabledConsultationCatIds = new Set(
        (Array.isArray(pd.categoryConsultations) ? pd.categoryConsultations : [])
            .filter((c) => c && c.enabled !== false)
            .map((c) => String(c.categoryId?._id || c.categoryId || '').trim())
            .filter(isObjectIdLike)
    );

    if (!Array.isArray(items) || items.length === 0) {
        return { ok: false, reason: 'EMPTY_ITEMS' };
    }

    for (const item of items) {
        const srvDoc = getServiceDoc(item, servicesById);
        const srvId = normalizeServiceId(item);
        if (!isObjectIdLike(srvId)) {
            return { ok: false, reason: 'INVALID_SERVICE_ID' };
        }

        // Dynamic Profession & Required Skill check (strictly uses approvedProfessionIds/approvedSkills; never pending!)
        let hasProfessionMatch = false;
        const { subDoc, varDoc } = findCatalogLeafDocs(srvDoc, item?.subServiceId, item?.variantId);
        const effectiveReq = resolveEffectiveItemProfessions(srvDoc, subDoc, varDoc);

        if (enforceProfessions) {
            const activeEligible = effectiveReq.eligibleProfessionIds.filter((pid) =>
                activeProfessionIds.has(pid)
            );
            if (effectiveReq.eligibleProfessionIds.length > 0 && activeEligible.length === 0) {
                return { ok: false, reason: 'NO_ACTIVE_PROFESSION_MAPPED' };
            }
            if (activeEligible.length === 0 && requireProfessionMapping) {
                return { ok: false, reason: 'ITEM_PROFESSION_UNMAPPED' };
            }
            if (activeEligible.length > 0) {
                const overlap = activeEligible.filter((pid) => approvedProfSet.has(pid));
                if (overlap.length === 0) {
                    return { ok: false, reason: 'PROFESSION_MISMATCH' };
                }
                hasProfessionMatch = true;
                for (const pid of overlap) matchedProfessionIds.add(pid);
            }
        } else if (effectiveReq.eligibleProfessionIds.length > 0) {
            const overlap = effectiveReq.eligibleProfessionIds.filter((pid) =>
                approvedProfSet.has(pid)
            );
            if (overlap.length === 0) {
                return { ok: false, reason: 'PROFESSION_MISMATCH' };
            }
            hasProfessionMatch = true;
            for (const pid of overlap) matchedProfessionIds.add(pid);
        }

        if (effectiveReq.requiredSkillKeys.length > 0) {
            const missingSkill = effectiveReq.requiredSkillKeys.find(
                (sk) => !approvedSkillSet.has(sk)
            );
            if (missingSkill) {
                return { ok: false, reason: 'SKILL_MISMATCH' };
            }
        }

        // When a provider holds an approved dynamic profession for the exact item,
        // customer navigation category changes must not block dispatch.
        const itemCategoryId = resolveItemCategoryId(item, srvDoc);
        if (
            !hasProfessionMatch &&
            selectedCategoryIds.size > 0 &&
            itemCategoryId &&
            !selectedCategoryIds.has(itemCategoryId)
        ) {
            return { ok: false, reason: 'CATEGORY_MISMATCH' };
        }

        const isCatalogConsultation = Boolean(
            item?.isConsultation === true || srvDoc?.isConsultation === true
        );
        if (
            isCatalogConsultation &&
            itemCategoryId &&
            enabledConsultationCatIds.has(itemCategoryId)
        ) {
            continue;
        }

        const hasService = selectedServices.has(srvId);
        const optionSet = optionsByService.get(srvId);
        if (!hasService && !optionSet) {
            return { ok: false, reason: 'SERVICE_MISMATCH' };
        }

        // Approved at entire service-group level: matches any descendant strictly under this serviceId
        if (groupWideServices.has(srvId)) {
            continue;
        }

        // Provider configured specific sub-services/variants for this service group
        if (optionSet && optionSet.size > 0) {
            const reqVarId = String(item?.variantId || 'base').trim();
            const reqSubId = String(item?.subServiceId || '').trim();

            if (reqVarId && reqVarId !== 'base' && optionSet.has(reqVarId)) continue;
            if (reqSubId && optionSet.has(reqSubId)) {
                // If item requests a specific nested variant, verify it wasn't excluded when variants exist
                if (!reqVarId || reqVarId === 'base' || optionSet.has(reqVarId)) continue;
            }
            return { ok: false, reason: 'VARIANT_OR_SUBSERVICE_MISMATCH' };
        }

        if (!hasService) {
            return { ok: false, reason: 'SERVICE_MISMATCH' };
        }
    }

    return { ok: true, reason: '', matchedProfessionIds: Array.from(matchedProfessionIds) };
};

export const isProviderEligibleForItems = (
    providerDoc,
    items = [],
    servicesById = new Map(),
    options = {}
) => evaluateProviderItems(providerDoc, items, servicesById, options).ok;

/**
 * Checks whether the provider supports the booking's mode (FIXED_PRICE | HOURLY_PROVIDER).
 */
export const isProviderEligibleForBookingMode = (providerDoc, bookingMode = 'FIXED_PRICE') => {
    const mode = String(bookingMode || 'FIXED_PRICE').trim().toUpperCase();
    const pd = providerDoc?.providerDetails || {};
    const modes = Array.isArray(pd.enabledBookingModes) ? pd.enabledBookingModes : [];
    if (modes.length === 0) {
        return mode === 'FIXED_PRICE';
    }
    return modes.includes(mode);
};

/**
 * Checks location eligibility using:
 * 1) GeoJSON `[lng, lat]` distance against primary `geoCoordinates` (default 15km, retry max 25km)
 * 2) Approved `serviceLocations[].coordinates` (`[lng, lat]`) + `radiusKm` (at least 5km, up to effectiveRadius)
 * 3) Exact supported PIN code list (`supportedPincodes`)
 * 4) Nearby PIN fallback only when `supportedPincodes` is empty
 */
export const evaluateProviderLocation = (
    providerDoc,
    address = {},
    { radiusKm = 15, extraServiceLocations = [] } = {}
) => {
    const effectiveRadius = Math.min(25, Math.max(1, Number(radiusKm) || 15));
    const addrPin = String(address?.pincode || address?.zipCode || '').trim();
    const addrPinNum = /^\d{6}$/.test(addrPin) ? Number(addrPin) : null;
    const addrPinPrefix = addrPin.length >= 3 ? addrPin.slice(0, 3) : '';
    const addrCity = String(address?.city || '').trim().toLowerCase();
    const hasAddrCoords = isValidLatLng(address?.lat, address?.lng);

    const pd = providerDoc?.providerDetails || {};
    const supportedPins = Array.isArray(pd.supportedPincodes)
        ? pd.supportedPincodes.map((p) => String(p || '').trim()).filter(Boolean)
        : [];
    const provPin = String(providerDoc?.address?.pincode || '').trim();
    const provPinNum = /^\d{6}$/.test(provPin) ? Number(provPin) : null;
    const provCity = String(providerDoc?.address?.city || '').trim().toLowerCase();

    // Primary provider GeoJSON coordinates: strictly [lng, lat] order
    const pLng = Number(providerDoc?.geoCoordinates?.coordinates?.[0]);
    const pLat = Number(providerDoc?.geoCoordinates?.coordinates?.[1]);
    let bestDistanceKm = hasAddrCoords ? haversineDistanceKm(address.lat, address.lng, pLat, pLng) : null;

    if (bestDistanceKm !== null && bestDistanceKm <= effectiveRadius) {
        return { ok: true, distanceKm: bestDistanceKm, reason: '' };
    }

    // Check configured approved service localities & their GeoJSON [lng, lat] + radiusKm
    const localities = [
        ...(Array.isArray(pd.serviceLocations) ? pd.serviceLocations : []),
        ...(Array.isArray(extraServiceLocations) ? extraServiceLocations : []),
    ];
    for (const loc of localities) {
        const locPin = String(loc?.pincode || '').trim();
        if (addrPin && locPin && addrPin === locPin) {
            return { ok: true, distanceKm: bestDistanceKm, reason: '' };
        }
        const lLng = Number(loc?.coordinates?.coordinates?.[0]);
        const lLat = Number(loc?.coordinates?.coordinates?.[1]);
        const locRadius = Math.max(effectiveRadius, Math.min(25, Number(loc?.radiusKm) || 5));
        const d = hasAddrCoords ? haversineDistanceKm(address.lat, address.lng, lLat, lLng) : null;
        if (d !== null && (bestDistanceKm === null || d < bestDistanceKm)) {
            bestDistanceKm = d;
        }
        if (d !== null && d <= locRadius) {
            return { ok: true, distanceKm: d, reason: '' };
        }
    }

    if (addrPin && supportedPins.includes(addrPin)) {
        return { ok: true, distanceKm: bestDistanceKm, reason: '' };
    }

    // When explicit supportedPincodes are configured, do not bypass with broad city fallback
    if (supportedPins.length > 0) {
        return { ok: false, distanceKm: bestDistanceKm, reason: 'OUT_OF_SERVICE_PIN_OR_RADIUS' };
    }

    if (addrPin && provPin && addrPin === provPin) {
        return { ok: true, distanceKm: bestDistanceKm, reason: '' };
    }
    if (
        addrPinNum !== null &&
        provPinNum !== null &&
        addrPinPrefix &&
        provPin.startsWith(addrPinPrefix) &&
        Math.abs(addrPinNum - provPinNum) <= 25
    ) {
        return { ok: true, distanceKm: bestDistanceKm, reason: '' };
    }

    if (addrCity && provCity && addrCity === provCity && !addrPin && !provPin) {
        return { ok: true, distanceKm: bestDistanceKm, reason: '' };
    }

    return { ok: false, distanceKm: bestDistanceKm, reason: 'OUT_OF_AREA' };
};

export const isProviderLocationEligible = (providerDoc, address = {}, options = {}) =>
    evaluateProviderLocation(providerDoc, address, options).ok;

/**
 * Detailed privacy-safe eligibility evaluation used by centralized matching,
 * request listings, notification targeting, acceptance revalidation, and diagnostics.
 * Never filters out financially restricted providers (due-limit blocking applies strictly at acceptBooking).
 */
export const evaluateProviderEligibility = (
    providerDoc,
    bookingOrSpec,
    servicesById = new Map(),
    options = {}
) => {
    if (!providerDoc || !bookingOrSpec) {
        return { eligible: false, reasons: ['MISSING_INPUT'], distanceKm: null };
    }

    const customerId = String(
        bookingOrSpec.user?._id || bookingOrSpec.user || bookingOrSpec.customerId || ''
    );
    const providerId = String(providerDoc._id || '');
    if (customerId && providerId && customerId === providerId) {
        return { eligible: false, reasons: ['SELF_BOOKING'], distanceKm: null };
    }

    const bookingMode = bookingOrSpec.bookingMode || 'FIXED_PRICE';
    if (!isProviderEligibleForBookingMode(providerDoc, bookingMode)) {
        return { eligible: false, reasons: ['BOOKING_MODE_MISMATCH'], distanceKm: null };
    }

    const items = Array.isArray(bookingOrSpec.items) ? bookingOrSpec.items : [];
    const itemCheck = evaluateProviderItems(providerDoc, items, servicesById, options);
    if (!itemCheck.ok) {
        return { eligible: false, reasons: [itemCheck.reason || 'SERVICE_MISMATCH'], distanceKm: null };
    }

    const address = bookingOrSpec.address || {};
    const locCheck = evaluateProviderLocation(providerDoc, address, options);
    if (!locCheck.ok) {
        return {
            eligible: false,
            reasons: [locCheck.reason || 'OUT_OF_AREA'],
            distanceKm: locCheck.distanceKm,
        };
    }

    return {
        eligible: true,
        reasons: [],
        distanceKm: locCheck.distanceKm,
        matchedProfessionIds: itemCheck.matchedProfessionIds || [],
    };
};

/**
 * Single shared boolean gate wrapping `evaluateProviderEligibility`.
 */
export const isProviderEligibleForBooking = (
    providerDoc,
    bookingOrSpec,
    servicesById = new Map(),
    options = {}
) => evaluateProviderEligibility(providerDoc, bookingOrSpec, servicesById, options).eligible;

/**
 * Redacts private customer address and personal contact details for unassigned
 * pending broadcast bookings so providers only see locality, distance, items & price.
 */
export const sanitizeBookingForProvider = (bookingDoc, providerCoords = null) => {
    const obj = typeof bookingDoc.toObject === 'function' ? bookingDoc.toObject() : { ...bookingDoc };
    const isUnassignedPending = obj.status === 'pending';

    const dist = providerCoords
        ? haversineDistanceKm(providerCoords.lat, providerCoords.lng, obj.address?.lat, obj.address?.lng)
        : null;
    if (dist !== null) {
        obj.distanceKm = dist;
    }

    // Never leak OTP/PIN hash/ciphertext or plaintext to providers
    delete obj.serviceOtpHash;
    delete obj.serviceOtpEncrypted;
    delete obj.serviceOtpAttempts;
    delete obj.serviceStartOtp;

    if (isUnassignedPending) {
        obj.customerName = 'Nearby Customer';
        obj.customerPhone = '';
        if (obj.user && typeof obj.user === 'object') {
            obj.user = { _id: obj.user._id, name: 'Customer' };
        }
        obj.address = {
            locality: obj.address?.locality || '',
            city: obj.address?.city || 'Lucknow',
            state: obj.address?.state || 'Uttar Pradesh',
            pincode: obj.address?.pincode || obj.address?.zipCode || '',
        };
        obj.isRedacted = true;
    }
    return obj;
};
