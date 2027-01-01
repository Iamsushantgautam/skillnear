import {
    LUCKNOW_LOCALITIES,
    DEFAULT_LAUNCH_CITY,
    isSupportedCity,
    isSupportedPincode,
} from '../config/launchCities.js';
import { IDENTITY_DOC_TYPES, ALLOWED_DOC_TYPES, DOC_TYPE_LABELS } from './documentVault.js';
import { DEFAULT_WEEKLY_SCHEDULE, parseHourToMinutes } from './providerMarketplaceHelpers.js';
import {
    resolveCatalogOfferingSelection,
    filterServiceVisibleHierarchy,
    slugifyCategory,
} from './catalogHelpers.js';
import {
    isObjectIdStr,
    normalizeIdList,
    resolveEffectiveItemProfessions,
} from './professionHelpers.js';
import { toPaise } from './security.js';

// Verified approximate coordinates [lng, lat] for Lucknow launch localities
const LUCKNOW_COORDS_BY_PIN = Object.freeze({
    '226001': [80.9462, 26.8467],
    '226003': [80.9102, 26.8685],
    '226004': [80.9037, 26.8124],
    '226006': [80.8758, 26.8439],
    '226007': [80.9776, 26.8856],
    '226010': [81.0018, 26.8542],
    '226012': [80.9554, 26.8759],
    '226016': [80.9964, 26.8837],
    '226018': [80.9284, 26.8482],
    '226020': [80.9412, 26.8982],
    '226021': [80.9547, 26.9182],
    '226022': [80.9615, 26.8975],
    '226024': [80.9445, 26.9106],
    '226201': [80.9317, 26.9896],
});

export const toLocalityId = (city, pincode, name) =>
    `${String(city || 'lucknow').trim().toLowerCase()}-${String(pincode || '').trim()}-${String(name || '')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')}`;

export const getNormalizedLucknowLocalities = () =>
    LUCKNOW_LOCALITIES.map((loc) => ({
        localityId: toLocalityId(DEFAULT_LAUNCH_CITY.city, loc.pincode, loc.name),
        state: DEFAULT_LAUNCH_CITY.state,
        city: DEFAULT_LAUNCH_CITY.city,
        pincode: loc.pincode,
        localityName: loc.name,
        coordinates: LUCKNOW_COORDS_BY_PIN[loc.pincode] || [80.9462, 26.8467],
    }));

export const validateIndianPincode = (pincode = '') => /^\d{6}$/.test(String(pincode || '').trim());

export const normalizeAndValidateLocations = (rawLocations = []) => {
    if (!Array.isArray(rawLocations) || rawLocations.length === 0) {
        return { valid: false, error: 'Add at least one service locality in Lucknow.' };
    }

    const seen = new Set();
    const seenProfessions = new Set();
    const normalized = [];

    for (const loc of rawLocations) {
        const city = String(loc?.city || DEFAULT_LAUNCH_CITY.city).trim();
        const state = String(loc?.state || DEFAULT_LAUNCH_CITY.state).trim();
        const pincode = String(loc?.pincode || '').trim();
        const rawName = String(loc?.localityName || loc?.name || '').trim();
        const radiusKm = Math.min(30, Math.max(1, Number(loc?.radiusKm) || 5));

        if (!validateIndianPincode(pincode)) {
            return { valid: false, error: `Invalid Indian PIN code "${pincode || '(empty)'}". Enter a 6-digit PIN code.` };
        }
        if (!isSupportedCity(city) || !isSupportedPincode(pincode)) {
            return {
                valid: false,
                error: `PIN code ${pincode} (${city}) is outside our active Lucknow launch area (226xxx).`,
            };
        }

        const matched = LUCKNOW_LOCALITIES.find((l) => l.pincode === pincode);
        const localityName = rawName || matched?.name || '';
        if (!localityName) {
            return { valid: false, error: `Locality name is required for PIN code ${pincode}.` };
        }

        const localityId = toLocalityId(city, pincode, localityName);
        if (seen.has(localityId)) continue;
        seen.add(localityId);

        const coords = LUCKNOW_COORDS_BY_PIN[pincode] || [80.9462, 26.8467];
        normalized.push({
            localityId,
            state: DEFAULT_LAUNCH_CITY.state,
            city: DEFAULT_LAUNCH_CITY.city,
            pincode,
            localityName,
            radiusKm,
            coordinates: {
                type: 'Point',
                coordinates: coords,
            },
        });
    }

    if (normalized.length === 0) {
        return { valid: false, error: 'Add at least one valid Lucknow locality.' };
    }

    return { valid: true, locations: normalized };
};

export const validateAndPriceOfferings = (
    rawOfferings = [],
    { categories = [], services = [], allowedLocalityIds = null } = {}
) => {
    if (!Array.isArray(rawOfferings) || rawOfferings.length === 0) {
        return { valid: false, error: 'Select at least one service or variant to offer.' };
    }

    const allowedLocSet = allowedLocalityIds ? new Set(allowedLocalityIds) : null;
    const seen = new Set();
    const seenProfessions = new Set();
    const normalized = [];

    for (const item of rawOfferings) {
        const resolved = resolveCatalogOfferingSelection(item, {
            categories,
            services,
            allowParentGroupBase: false,
            allowLegacyPlans: false,
            matchCompositeVariantKey: false,
        });
        if (!resolved.valid) {
            return {
                valid: false,
                code: resolved.code || 'INVALID_OFFERING',
                error: resolved.error,
            };
        }

        const {
            category: cat,
            service: srv,
            subServiceId: subId,
            subServiceTitle: subTitle,
            variantId: varId,
            variantTitle: varTitle,
            fixedPriceInPaise,
        } = resolved;
        const srvId = String(srv._id);

        const dedupeKey = `${srvId}::${subId}::${varId}`;
        if (seen.has(dedupeKey)) continue;
        seen.add(dedupeKey);

        const bookingMode = ['FIXED_PRICE', 'HOURLY_PROVIDER', 'BOTH'].includes(item?.bookingMode)
            ? item.bookingMode
            : 'BOTH';

        let hourlyRateInPaise = 0;
        if (bookingMode === 'HOURLY_PROVIDER' || bookingMode === 'BOTH') {
            if (item?.hourlyRateInPaise !== undefined && item?.hourlyRateInPaise !== null && item?.hourlyRateInPaise !== '') {
                hourlyRateInPaise = Math.round(Number(item.hourlyRateInPaise));
            } else if (item?.hourlyRate !== undefined && item?.hourlyRate !== null && item?.hourlyRate !== '') {
                hourlyRateInPaise = toPaise(Number(item.hourlyRate));
            }
            if (!Number.isFinite(hourlyRateInPaise) || hourlyRateInPaise < 5000) {
                return {
                    valid: false,
                    error: `Enter an hourly rate of at least ₹50/hour for "${varTitle || subTitle || srv.title}".`,
                };
            }
            if (hourlyRateInPaise > 5000000) {
                return {
                    valid: false,
                    error: `Hourly rate cannot exceed ₹50,000/hour for "${varTitle || subTitle || srv.title}".`,
                };
            }
        }

        let proposedFixedPriceInPaise = Math.max(0, Math.round(fixedPriceInPaise || 0));
        if (
            item?.proposedFixedPriceInPaise !== undefined &&
            item?.proposedFixedPriceInPaise !== null &&
            item?.proposedFixedPriceInPaise !== ''
        ) {
            const rawProposed = Math.round(Number(item.proposedFixedPriceInPaise));
            if (!Number.isFinite(rawProposed) || rawProposed < 0 || rawProposed > 50000000) {
                return {
                    valid: false,
                    error: `Service price must be between ₹0 and ₹5,00,000 for "${varTitle || subTitle || srv.title}".`,
                };
            }
            if (rawProposed > 0 && rawProposed < 100) {
                return {
                    valid: false,
                    error: `Service price must be at least ₹1 for "${varTitle || subTitle || srv.title}".`,
                };
            }
            proposedFixedPriceInPaise = rawProposed;
        }

        const locIds = Array.isArray(item?.localityIds)
            ? item.localityIds
                  .map((id) => String(id || '').trim())
                  .filter((id) => id && (!allowedLocSet || allowedLocSet.has(id)))
            : [];

        normalized.push({
            categoryId: cat._id,
            categorySlug: cat.slug || '',
            categoryName: cat.title || cat.name || '',
            serviceGroupId: srv._id,
            serviceGroupTitle: srv.title || '',
            subServiceId: subId,
            subServiceTitle: subTitle,
            variantId: varId,
            variantTitle: varTitle,
            bookingMode,
            fixedPriceInPaise: Math.max(0, Math.round(fixedPriceInPaise || 0)),
            proposedFixedPriceInPaise,
            hourlyRateInPaise: bookingMode === 'FIXED_PRICE' ? 0 : hourlyRateInPaise,
            localityIds: locIds.length > 0 ? locIds : (allowedLocalityIds ? [...allowedLocalityIds] : []),
            qualificationStatus: 'pending',
        });
    }

    if (normalized.length === 0) {
        return { valid: false, error: 'Select at least one valid service offering.' };
    }

    return { valid: true, offerings: normalized };
};

export const validateDocumentChecklist = (documents = [], config = null) => {
    const requireIdentity = config ? config.requireIdentityDocument !== false : true;
    const acceptedTypes = Array.isArray(config?.acceptedIdentityDocTypes) && config.acceptedIdentityDocTypes.length
        ? config.acceptedIdentityDocTypes.filter((t) => IDENTITY_DOC_TYPES.includes(t))
        : [...IDENTITY_DOC_TYPES];
    const requireSkillCert = Boolean(config?.requireSkillCertificate);

    const safeDocs = Array.isArray(documents) ? documents : [];
    const hasIdentity = safeDocs.some((d) => acceptedTypes.includes(d.docType));
    if (requireIdentity && !hasIdentity) {
        const labelList = acceptedTypes.map((t) => DOC_TYPE_LABELS[t] || t).join(', ');
        return {
            valid: false,
            error: `Upload at least one accepted identity document (${labelList}).`,
        };
    }

    if (requireSkillCert && !safeDocs.some((d) => d.docType === 'skill_certificate')) {
        return {
            valid: false,
            error: 'Upload a professional or skill certificate as required by platform policy.',
        };
    }

    return { valid: true };
};

export const buildCategoryEligibleProfessionMap = (
    services = [],
    activeProfessionIds = null
) => {
    const consultMap = new Map();
    const fallbackMap = new Map();

    const addIds = (map, catId, ids = []) => {
        if (!catId) return;
        if (!map.has(catId)) map.set(catId, new Set());
        const target = map.get(catId);
        for (const id of normalizeIdList(ids)) {
            if (activeProfessionIds instanceof Set && !activeProfessionIds.has(id)) continue;
            target.add(id);
        }
    };

    for (const srv of Array.isArray(services) ? services : []) {
        if (!srv || srv.businessType === 'shop' || srv.isDeleted === true || srv.isActive === false) continue;
        const catId = String(srv.categoryId?._id || srv.categoryId || '').trim();
        if (!catId) continue;

        if (srv.isConsultation === true) {
            const eff = resolveEffectiveItemProfessions(srv, null, null);
            addIds(consultMap, catId, eff.eligibleProfessionIds);
            continue;
        }

        const visibleSrv = filterServiceVisibleHierarchy(srv);
        if (!visibleSrv) continue;
        const srvEff = resolveEffectiveItemProfessions(visibleSrv, null, null);
        addIds(fallbackMap, catId, srvEff.eligibleProfessionIds);
        for (const sub of Array.isArray(visibleSrv.subServices) ? visibleSrv.subServices : []) {
            const subEff = resolveEffectiveItemProfessions(visibleSrv, sub, null);
            addIds(fallbackMap, catId, subEff.eligibleProfessionIds);
            for (const v of Array.isArray(sub.variants) ? sub.variants : []) {
                const vEff = resolveEffectiveItemProfessions(visibleSrv, sub, v);
                addIds(fallbackMap, catId, vEff.eligibleProfessionIds);
            }
        }
        for (const v of Array.isArray(visibleSrv.variants) ? visibleSrv.variants : []) {
            const vEff = resolveEffectiveItemProfessions(visibleSrv, null, v);
            addIds(fallbackMap, catId, vEff.eligibleProfessionIds);
        }
    }

    const finalMap = new Map();
    const allCatIds = new Set([...consultMap.keys(), ...fallbackMap.keys()]);
    for (const catId of allCatIds) {
        const cSet = consultMap.get(catId);
        if (cSet && cSet.size > 0) {
            finalMap.set(catId, cSet);
        } else {
            finalMap.set(catId, fallbackMap.get(catId) || new Set());
        }
    }
    return finalMap;
};

export const validateCategoryConsultations = (
    rawConsultations = [],
    {
        categories = [],
        allowedCategoryId = null,
        activeProfessionIds = null,
        providerApprovedProfessionIds = null,
        categoryEligibleProfessionIdsByCatId = null,
        professionNameById = null,
        requireProfession = false,
        requireCategoryMapping = false,
    } = {}
) => {
    if (!Array.isArray(rawConsultations) || rawConsultations.length === 0) {
        return { valid: true, consultations: [] };
    }
    const catById = new Map(categories.map((c) => [String(c._id), c]));
    const catBySlug = new Map(
        categories.map((c) => [
            String(c.slug || slugifyCategory(c.name || c.title || '')).toLowerCase(),
            c,
        ])
    );
    const seen = new Set();
    const seenProfessions = new Set();
    const normalized = [];

    for (const item of rawConsultations) {
        if (!item || typeof item !== 'object') continue;
        const enabled = item.enabled !== false;
        if (!enabled) continue;

        const rawId = String(item.categoryId || '').trim();
        const rawSlug = slugifyCategory(item.categorySlug || '');
        let cat = null;
        if (rawId) {
            cat = catById.get(rawId) || null;
            if (!cat || cat.isActive === false) {
                return {
                    valid: false,
                    code: 'INVALID_CATEGORY',
                    error: 'Selected consultation category does not exist or is inactive.',
                };
            }
            if (rawSlug) {
                const slugCat = catBySlug.get(rawSlug) || null;
                if (!slugCat || String(slugCat._id) !== String(cat._id)) {
                    return {
                        valid: false,
                        code: 'CATEGORY_MISMATCH',
                        error: 'Consultation category ID and slug do not match.',
                    };
                }
            }
        } else if (rawSlug) {
            cat = catBySlug.get(rawSlug) || null;
        }
        if (!cat || cat.isActive === false) {
            return {
                valid: false,
                code: 'INVALID_CATEGORY',
                error: 'One or more consultation categories are unavailable.',
            };
        }
        const key = String(cat._id);

        if (allowedCategoryId && key !== String(allowedCategoryId)) {
            return {
                valid: false,
                error: 'Consultation category must match your selected service category.',
            };
        }

        let feeInPaise = 0;
        if (item.feeInPaise !== undefined && item.feeInPaise !== null && item.feeInPaise !== '') {
            feeInPaise = Math.round(Number(item.feeInPaise));
        } else if (item.fee !== undefined && item.fee !== null && item.fee !== '') {
            feeInPaise = toPaise(Number(item.fee));
        }
        if (!Number.isFinite(feeInPaise) || feeInPaise < 0 || feeInPaise > 5000000) {
            return {
                valid: false,
                error: `Consultation fee for "${cat.title || cat.name}" must be between ₹0 and ₹50,000.`,
            };
        }

        const rawProfId = String(item.professionId?._id || item.professionId || '').trim();
        let validatedProfId = null;
        let validatedProfName = '';

        if (categoryEligibleProfessionIdsByCatId instanceof Map && requireCategoryMapping) {
            const eligibleSet = categoryEligibleProfessionIdsByCatId.get(key);
            if (!eligibleSet || eligibleSet.size === 0) {
                return {
                    valid: false,
                    code: 'CONSULTATION_UNMAPPED',
                    error: `Consultation for "${cat.title || cat.name}" is not mapped to any active profession yet.`,
                };
            }
        }

        if (requireProfession && !rawProfId) {
            return {
                valid: false,
                code: 'PROFESSION_REQUIRED',
                error: 'Select an eligible verified profession for this consultation.',
            };
        }

        if (rawProfId) {
            if (!isObjectIdStr(rawProfId)) {
                return {
                    valid: false,
                    code: 'INVALID_PROFESSION',
                    error: 'Selected consultation profession is invalid.',
                };
            }
            if (activeProfessionIds instanceof Set && !activeProfessionIds.has(rawProfId)) {
                return {
                    valid: false,
                    code: 'INVALID_PROFESSION',
                    error: 'Selected profession does not exist or is inactive.',
                };
            }
            if (
                providerApprovedProfessionIds instanceof Set &&
                !providerApprovedProfessionIds.has(rawProfId)
            ) {
                return {
                    valid: false,
                    code: 'PROFESSION_NOT_APPROVED',
                    error: 'Selected profession is not verified for your provider account.',
                };
            }
            if (categoryEligibleProfessionIdsByCatId instanceof Map) {
                const eligibleSet = categoryEligibleProfessionIdsByCatId.get(key);
                if (eligibleSet instanceof Set && eligibleSet.size > 0 && !eligibleSet.has(rawProfId)) {
                    return {
                        valid: false,
                        code: 'PROFESSION_CATEGORY_MISMATCH',
                        error: `Selected profession is not eligible for "${cat.title || cat.name}" consultations.`,
                    };
                }
            }
            validatedProfId = rawProfId;
            if (seenProfessions.has(rawProfId)) {
                return {
                    valid: false,
                    code: 'DUPLICATE_CONSULTATION',
                    error: 'Only one consultation is allowed per verified profession.',
                };
            }
            seenProfessions.add(rawProfId);
            validatedProfName =
                (professionNameById instanceof Map && professionNameById.get(rawProfId)) ||
                String(item.professionName || '').trim();
        } else {
            if (seen.has(key)) continue;
            seen.add(key);
        }

        normalized.push({
            categoryId: cat._id,
            categorySlug: cat.slug || '',
            categoryName: cat.title || cat.name || '',
            ...(validatedProfId ? { professionId: validatedProfId, professionName: validatedProfName } : {}),
            enabled: true,
            feeInPaise,
            description: String(item.description || '').trim().slice(0, 240),
        });
    }

    if (
        providerApprovedProfessionIds instanceof Set &&
        normalized.length > providerApprovedProfessionIds.size
    ) {
        return {
            valid: false,
            code: 'CONSULTATION_LIMIT_REACHED',
            error: `You can add at most ${providerApprovedProfessionIds.size} consultation(s) (one per verified profession).`,
        };
    }

    if (
        !(providerApprovedProfessionIds instanceof Set) &&
        seenProfessions.size === 0 &&
        normalized.length > 1
    ) {
        return {
            valid: false,
            error: 'Assign a verified profession to offer multiple consultations.',
        };
    }

    return { valid: true, consultations: normalized };
};

export const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export const normalizeWeeklySchedule = (rawSchedule = []) => {
    const byDay = new Map();
    for (const def of DEFAULT_WEEKLY_SCHEDULE) {
        byDay.set(def.dayOfWeek, { ...def });
    }
    if (Array.isArray(rawSchedule)) {
        for (const entry of rawSchedule) {
            const d = Number(entry?.dayOfWeek);
            if (!Number.isInteger(d) || d < 0 || d > 6) continue;
            const startHour = String(entry?.startHour || '09:00').trim();
            const endHour = String(entry?.endHour || '19:00').trim();
            byDay.set(d, {
                dayOfWeek: d,
                isAvailable: Boolean(entry?.isAvailable),
                startHour: parseHourToMinutes(startHour) !== null ? startHour : '09:00',
                endHour: parseHourToMinutes(endHour) !== null ? endHour : '19:00',
            });
        }
    }
    return [1, 2, 3, 4, 5, 6, 0].map((d) => byDay.get(d));
};

export const validateWeeklySchedule = (rawSchedule = [], { requireAtLeastOneDay = true } = {}) => {
    const normalized = normalizeWeeklySchedule(rawSchedule);
    let openCount = 0;

    for (const day of normalized) {
        if (!day.isAvailable) continue;
        openCount += 1;
        const startMins = parseHourToMinutes(day.startHour);
        const endMins = parseHourToMinutes(day.endHour);
        if (startMins === null || endMins === null) {
            return {
                valid: false,
                error: `Enter valid start and end times for ${DAY_NAMES[day.dayOfWeek]}.`,
            };
        }
        if (endMins <= startMins) {
            return {
                valid: false,
                error: `End time must be after start time on ${DAY_NAMES[day.dayOfWeek]}.`,
            };
        }
    }

    if (requireAtLeastOneDay && openCount === 0) {
        return { valid: false, error: 'Enable at least one working day in your schedule.' };
    }

    return { valid: true, schedule: normalized };
};

export const sanitizeDocForClient = (doc) => ({
    _id: doc._id,
    docType: doc.docType,
    label: doc.label || DOC_TYPE_LABELS[doc.docType] || doc.docType,
    maskedId: doc.maskedId || '',
    mimeType: doc.mimeType,
    originalName: doc.originalName,
    sizeBytes: doc.sizeBytes,
    verificationStatus: doc.verificationStatus || 'pending',
    rejectionNote: doc.rejectionNote || '',
    uploadedAt: doc.uploadedAt,
    verifiedAt: doc.verifiedAt || null,
});

export const sanitizeOfferingForClient = (off) => ({
    _id: off._id,
    categoryId: off.categoryId,
    categorySlug: off.categorySlug,
    categoryName: off.categoryName,
    serviceGroupId: off.serviceGroupId,
    serviceGroupTitle: off.serviceGroupTitle,
    subServiceId: off.subServiceId || '',
    subServiceTitle: off.subServiceTitle || '',
    variantId: off.variantId || 'base',
    variantTitle: off.variantTitle || '',
    bookingMode: off.bookingMode || 'BOTH',
    fixedPriceInPaise: Number(off.fixedPriceInPaise || 0),
    proposedFixedPriceInPaise: Number(off.proposedFixedPriceInPaise ?? off.fixedPriceInPaise ?? 0),
    hourlyRateInPaise: Number(off.hourlyRateInPaise || 0),
    localityIds: Array.isArray(off.localityIds) ? off.localityIds : [],
    qualificationStatus: off.qualificationStatus || 'pending',
});

/**
 * Strictly shapes what the applicant sees based on lifecycle status:
 * - PENDING_REVIEW / UNDER_REVIEW: ONLY ID, date, status, admin notes (hides full preview & PDF).
 * - DRAFT / CHANGES_REQUESTED: editable fields + masked docs.
 * - APPROVED: approved summary + canDownloadPdf=true.
 * - REJECTED: status + rejectionReason + canReapply.
 */
export const sanitizeApplicationForApplicant = (app, { allowReapplyAfterReject = true } = {}) => {
    if (!app) return null;
    const plain = app.toObject ? app.toObject() : app;
    const base = {
        _id: plain._id,
        applicationNumber: plain.applicationNumber,
        revision: plain.revision || 1,
        status: plain.status,
        submittedAt: plain.submittedAt || null,
        approvalDate: plain.approvalDate || null,
        reviewedAt: plain.reviewedAt || null,
        reviewNotes: plain.reviewNotes || '',
        changeRequestReason: plain.changeRequestReason || '',
        rejectionReason: plain.rejectionReason || '',
        canDownloadPdf: plain.status === 'APPROVED',
        canEdit: plain.status === 'DRAFT' || plain.status === 'CHANGES_REQUESTED',
        canReapply: plain.status === 'REJECTED' && Boolean(allowReapplyAfterReject),
        updatedAt: plain.updatedAt,
        createdAt: plain.createdAt,
    };

    if (plain.status === 'PENDING_REVIEW' || plain.status === 'UNDER_REVIEW') {
        return {
            ...base,
            previewHidden: true,
        };
    }

    if (plain.status === 'REJECTED') {
        return base;
    }

    if (plain.status === 'APPROVED' && plain.approvedSnapshot) {
        const snap = plain.approvedSnapshot;
        return {
            ...base,
            personalDetails: snap.personalDetails || plain.personalDetails,
            professionalDetails: snap.professionalDetails || plain.professionalDetails,
            serviceLocations: snap.serviceLocations || plain.serviceLocations || [],
            documents: (snap.documents || plain.documents || []).map(sanitizeDocForClient),
            selectedOfferings: (snap.selectedOfferings || plain.selectedOfferings || []).map(sanitizeOfferingForClient),
            selectedProfessionIds: (snap.selectedProfessionIds || plain.selectedProfessionIds || []).map(String),
            selectedSkillKeys: Array.isArray(snap.selectedSkillKeys || plain.selectedSkillKeys) ? (snap.selectedSkillKeys || plain.selectedSkillKeys) : [],
            approvedProfessionIds: (snap.approvedProfessionIds || plain.approvedProfessionIds || []).map(String),
            categoryConsultations: snap.categoryConsultations || plain.categoryConsultations || [],
            weeklySchedule: normalizeWeeklySchedule(snap.weeklySchedule || plain.weeklySchedule),
        };
    }

    return {
        ...base,
        personalDetails: plain.personalDetails || {},
        professionalDetails: plain.professionalDetails || {},
        serviceLocations: plain.serviceLocations || [],
        documents: (plain.documents || []).map(sanitizeDocForClient),
        selectedOfferings: (plain.selectedOfferings || []).map(sanitizeOfferingForClient),
        selectedProfessionIds: (plain.selectedProfessionIds || []).map(String),
        selectedSkillKeys: Array.isArray(plain.selectedSkillKeys) ? plain.selectedSkillKeys : [],
        approvedProfessionIds: (plain.approvedProfessionIds || []).map(String),
        categoryConsultations: Array.isArray(plain.categoryConsultations) ? plain.categoryConsultations : [],
        weeklySchedule: normalizeWeeklySchedule(plain.weeklySchedule),
        termsAccepted: Boolean(plain.termsAccepted),
        accuracyConfirmed: Boolean(plain.accuracyConfirmed),
        documentConsentAccepted: Boolean(plain.documentConsentAccepted),
    };
};

export const sanitizeApplicationForAdmin = (app) => {
    if (!app) return null;
    const plain = app.toObject ? app.toObject() : app;
    return {
        _id: plain._id,
        userId: plain.userId,
        applicationNumber: plain.applicationNumber,
        revision: plain.revision || 1,
        isLatestRevision: Boolean(plain.isLatestRevision),
        status: plain.status,
        personalDetails: plain.personalDetails || {},
        professionalDetails: plain.professionalDetails || {},
        serviceLocations: plain.serviceLocations || [],
        documents: (plain.documents || []).map(sanitizeDocForClient),
        selectedOfferings: (plain.selectedOfferings || []).map(sanitizeOfferingForClient),
        selectedProfessionIds: (plain.selectedProfessionIds || []).map(String),
        selectedSkillKeys: Array.isArray(plain.selectedSkillKeys) ? plain.selectedSkillKeys : [],
        approvedProfessionIds: (plain.approvedProfessionIds || []).map(String),
        categoryConsultations: Array.isArray(plain.categoryConsultations) ? plain.categoryConsultations : [],
        weeklySchedule: normalizeWeeklySchedule(plain.weeklySchedule),
        termsAccepted: Boolean(plain.termsAccepted),
        accuracyConfirmed: Boolean(plain.accuracyConfirmed),
        documentConsentAccepted: Boolean(plain.documentConsentAccepted),
        submittedAt: plain.submittedAt || null,
        reviewedAt: plain.reviewedAt || null,
        reviewedBy: plain.reviewedBy || null,
        approvalDate: plain.approvalDate || null,
        reviewNotes: plain.reviewNotes || '',
        changeRequestReason: plain.changeRequestReason || '',
        rejectionReason: plain.rejectionReason || '',
        auditLog: Array.isArray(plain.auditLog) ? plain.auditLog : [],
        canDownloadPdf: plain.status === 'APPROVED',
        createdAt: plain.createdAt,
        updatedAt: plain.updatedAt,
    };
};

export const ALLOWED_DOC_TYPES_LIST = ALLOWED_DOC_TYPES;
