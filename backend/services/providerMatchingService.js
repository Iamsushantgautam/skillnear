import mongoose from 'mongoose';
import User from '../models/User.js';
import Service from '../models/Service.js';
import ProviderOffering from '../models/ProviderOffering.js';
import ProviderApplication from '../models/ProviderApplication.js';
import ProviderProfession from '../models/ProviderProfession.js';
import {
    evaluateProviderEligibility,
    haversineDistanceKm,
    isValidLatLng,
} from '../utils/bookingEligibility.js';
import {
    buildProfessionSnapshots,
    findCatalogLeafDocs,
    resolveEffectiveItemProfessions,
} from '../utils/professionHelpers.js';

export const PROVIDER_MATCH_SELECT =
    '_id name fullName username email role isBanned isActive address geoCoordinates providerDetails.isApproved providerDetails.availability providerDetails.isDemo providerDetails.enabledBookingModes providerDetails.supportedPincodes providerDetails.serviceLocations providerDetails.selectedCategories providerDetails.selectedCategoryIds providerDetails.selectedServices providerDetails.selectedOptions providerDetails.categoryConsultations providerDetails.approvedProfessionIds providerDetails.approvedSkills providerDetails.pendingProfessionIds providerDetails.pendingSkills';

const isDemoAccount = (prov) => {
    if (!prov) return false;
    if (prov?.providerDetails?.isDemo === true) return true;
    const uname = String(prov.username || '').toLowerCase();
    const email = String(prov.email || '').toLowerCase();
    return uname.startsWith('demo_') || email.endsWith('@demo.skillnear.test');
};

/**
 * Picks the provider's best available location metadata for admin-only monitoring.
 * Strictly distinguishes demo virtual coords, configured service area coords, and last-known coords.
 */
export const resolveProviderCoordinateMeta = (
    prov,
    customerAddress = {},
    extraServiceLocations = [],
    fallbackDistanceKm = null
) => {
    const isDemo = isDemoAccount(prov);
    const pd = prov?.providerDetails || {};
    const localities = [
        ...(Array.isArray(pd.serviceLocations) ? pd.serviceLocations : []),
        ...(Array.isArray(extraServiceLocations) ? extraServiceLocations : []),
    ];
    const hasCustomerCoords = isValidLatLng(customerAddress?.lat, customerAddress?.lng);

    let chosen = null;
    for (const loc of localities) {
        const lng = Number(loc?.coordinates?.coordinates?.[0]);
        const lat = Number(loc?.coordinates?.coordinates?.[1]);
        if (!isValidLatLng(lat, lng)) continue;
        const dist = hasCustomerCoords
            ? haversineDistanceKm(customerAddress.lat, customerAddress.lng, lat, lng)
            : null;
        if (!chosen || (dist !== null && (chosen.distanceKm === null || dist < chosen.distanceKm))) {
            chosen = {
                lat,
                lng,
                locality: String(loc?.locality || loc?.area || prov?.address?.locality || '').trim(),
                pincode: String(loc?.pincode || prov?.address?.pincode || '').trim(),
                distanceKm: dist,
                source: isDemo ? 'DEMO_VIRTUAL' : 'CONFIGURED_SERVICE_AREA',
            };
        }
    }

    const pLng = Number(prov?.geoCoordinates?.coordinates?.[0]);
    const pLat = Number(prov?.geoCoordinates?.coordinates?.[1]);
    if (isValidLatLng(pLat, pLng)) {
        const dist = hasCustomerCoords
            ? haversineDistanceKm(customerAddress.lat, customerAddress.lng, pLat, pLng)
            : null;
        if (!chosen || (dist !== null && (chosen.distanceKm === null || dist < chosen.distanceKm))) {
            chosen = {
                lat: pLat,
                lng: pLng,
                locality: String(prov?.address?.locality || prov?.address?.city || '').trim(),
                pincode: String(prov?.address?.pincode || '').trim(),
                distanceKm: dist,
                source: isDemo ? 'DEMO_VIRTUAL' : 'LAST_KNOWN_GPS',
            };
        }
    }

    if (chosen) {
        return {
            coordinates: { lat: chosen.lat, lng: chosen.lng },
            coordinateSource: chosen.source,
            locality: chosen.locality || String(prov?.address?.locality || prov?.address?.city || '').trim(),
            pincode: chosen.pincode || String(prov?.address?.pincode || '').trim(),
            distanceKm: chosen.distanceKm !== null ? chosen.distanceKm : fallbackDistanceKm,
        };
    }

    const firstLoc = localities[0] || {};
    return {
        coordinates: { lat: null, lng: null },
        coordinateSource: 'UNAVAILABLE',
        locality: String(firstLoc?.locality || firstLoc?.area || prov?.address?.locality || prov?.address?.city || '').trim(),
        pincode: String(firstLoc?.pincode || prov?.address?.pincode || '').trim(),
        distanceKm: fallbackDistanceKm,
    };
};

const getProviderCategoryLabel = (prov) => {
    const cats = prov?.providerDetails?.selectedCategories;
    if (Array.isArray(cats) && cats.length > 0) {
        return cats.map((c) => String(c || '').trim()).filter(Boolean).slice(0, 2).join(', ');
    }
    return '';
};

const toObjectId = (id) =>
    id instanceof mongoose.Types.ObjectId ? id : new mongoose.Types.ObjectId(String(id));

const isHexId = (v) => /^[a-f0-9]{24}$/i.test(String(v || '').trim());

/**
 * Loads approved ProviderOffering rows and approved ProviderApplication serviceLocations
 * keyed by providerId string so matching & request listings share identical data sources.
 */
export const hydrateProviderEligibilityExtras = async (providerIds = []) => {
    const validIds = [...new Set(providerIds.map((id) => String(id || '')).filter(isHexId))];
    if (validIds.length === 0) {
        return {
            offeringsByProvider: new Map(),
            serviceLocationsByProvider: new Map(),
        };
    }

    const objIds = validIds.map(toObjectId);
    const [offerings, applications] = await Promise.all([
        ProviderOffering.find({
            providerId: { $in: objIds },
            isActive: true,
            isModeratedHidden: { $ne: true },
        })
            .select('providerId categoryId serviceGroupId subServiceId variantId isActive isModeratedHidden supportedLocations')
            .lean(),
        ProviderApplication.find({
            userId: { $in: objIds },
            status: 'APPROVED',
            isLatestRevision: true,
        })
            .select('userId serviceLocations')
            .lean(),
    ]);

    const offeringsByProvider = new Map();
    for (const off of offerings) {
        const key = String(off.providerId);
        if (!offeringsByProvider.has(key)) offeringsByProvider.set(key, []);
        offeringsByProvider.get(key).push(off);
    }

    const serviceLocationsByProvider = new Map();
    for (const app of applications) {
        const key = String(app.userId);
        if (Array.isArray(app.serviceLocations) && app.serviceLocations.length > 0) {
            serviceLocationsByProvider.set(key, app.serviceLocations);
        }
    }

    return { offeringsByProvider, serviceLocationsByProvider };
};

/**
 * Single centralized nearby provider matching pipeline with privacy-safe diagnostics.
 * - Includes candidates from `selectedServices`, `selectedOptions.service`, AND active `ProviderOffering`.
 * - Never weakens category/service/variant or location matching.
 * - Financially restricted providers remain visible here (blocked strictly at acceptBooking).
 */
export const loadActiveProfessionContext = async () => {
    const activeDocs = await ProviderProfession.find({ isActive: true })
        .select('_id name slug')
        .sort({ sortOrder: 1, name: 1 })
        .lean();
    const activeProfessionIds = new Set(activeDocs.map((p) => String(p._id)));
    const professionMap = new Map(activeDocs.map((p) => [String(p._id), p]));
    return {
        activeDocs,
        activeProfessionIds,
        professionMap,
        hasProfessionSystem: activeDocs.length > 0,
    };
};

export const hydrateServicesForItems = async (items = [], existingMap = new Map()) => {
    const map = existingMap instanceof Map ? new Map(existingMap) : new Map();
    const missingIds = Array.from(
        new Set(
            (Array.isArray(items) ? items : [])
                .map((i) => String(i?.service?._id || i?.service || i?.serviceGroupId || i?.serviceId || '').trim())
                .filter((id) => isHexId(id) && !map.has(id))
        )
    );
    if (missingIds.length === 0) return map;
    const docs = await Service.find({ _id: { $in: missingIds.map(toObjectId) } })
        .select('title category categoryId isConsultation eligibleProfessionIds requiredSkillKeys subServices variants')
        .lean();
    for (const doc of docs) {
        map.set(String(doc._id), doc);
    }
    return map;
};

export const resolveBookingProfessionRequirements = (
    requestedItems = [],
    servicesById = new Map(),
    { activeProfessionIds = new Set(), professionMap = new Map(), requireMapping = false } = {}
) => {
    const requirements = [];
    const unmappedItems = [];
    const allActiveIds = new Set();
    let commonActiveIds = null;

    for (const item of Array.isArray(requestedItems) ? requestedItems : []) {
        const sid = String(item?.service?._id || item?.service || item?.serviceGroupId || item?.serviceId || '').trim();
        const srvDoc = servicesById instanceof Map ? servicesById.get(sid) : servicesById?.[sid];
        const { subDoc, varDoc } = findCatalogLeafDocs(srvDoc, item?.subServiceId, item?.variantId);
        const eff = resolveEffectiveItemProfessions(srvDoc, subDoc, varDoc);
        const activeEligible = eff.eligibleProfessionIds.filter((pid) => activeProfessionIds.has(pid));

        if (
            (eff.eligibleProfessionIds.length > 0 && activeEligible.length === 0) ||
            (requireMapping && activeEligible.length === 0)
        ) {
            unmappedItems.push({
                serviceId: sid,
                subServiceId: String(item?.subServiceId || ''),
                variantId: String(item?.variantId || 'base'),
                label: item?.leafName || item?.variantName || item?.serviceTitle || srvDoc?.title || 'Service item',
            });
        }

        if (activeEligible.length > 0) {
            for (const pid of activeEligible) allActiveIds.add(pid);
            if (commonActiveIds === null) {
                commonActiveIds = new Set(activeEligible);
            } else {
                const next = new Set();
                for (const pid of commonActiveIds) {
                    if (activeEligible.includes(pid)) next.add(pid);
                }
                commonActiveIds = next;
            }
        }

        requirements.push({
            serviceId: sid,
            subServiceId: String(item?.subServiceId || ''),
            variantId: String(item?.variantId || 'base'),
            eligibleProfessionIds: activeEligible,
            eligibleProfessions: buildProfessionSnapshots(activeEligible, professionMap),
            requiredSkillKeys: eff.requiredSkillKeys,
            source: eff.source,
        });
    }

    // Informational only: indicates items span distinct professions.
    // Never reject a cart on this basis before evaluating actual multi-profession providers.
    const mixedSkillCart =
        requirements.length > 1 && commonActiveIds !== null && commonActiveIds.size === 0;

    return {
        requirements,
        unmappedItems,
        mixedSkillCart,
        commonProfessionIds: commonActiveIds ? Array.from(commonActiveIds) : [],
        allEligibleProfessionIds: Array.from(allActiveIds),
    };
};

export const findEligibleProvidersWithDiagnostics = async ({
    address = {},
    customerId,
    requestedItems = [],
    servicesById = new Map(),
    bookingMode = 'FIXED_PRICE',
    radiusKm = 15,
}) => {
    const requiredServiceIds = Array.from(
        new Set(
            (Array.isArray(requestedItems) ? requestedItems : [])
                .map((i) => String(i?.service?._id || i?.service || i?.serviceGroupId || i?.serviceId || '').trim())
                .filter(isHexId)
        )
    );

    const diagnostics = {
        bookingMode,
        radiusKm,
        requiredServiceCount: requiredServiceIds.length,
        hasCustomerCoords: isValidLatLng(address?.lat, address?.lng),
        hasCustomerPincode: /^\d{6}$/.test(String(address?.pincode || address?.zipCode || '').trim()),
        totalProviderAccounts: 0,
        afterAccountAndApproval: 0,
        afterServiceCandidateQuery: 0,
        matchedCount: 0,
        mixedSkillCart: false,
        unmappedItems: [],
        excludedReasons: {},
    };

    if (requiredServiceIds.length === 0) {
        diagnostics.excludedReasons.INVALID_SERVICE_ID = 1;
        return {
            providerIds: [],
            matchedProviders: [],
            excludedCandidates: [],
            professionRequirements: [],
            diagnostics,
        };
    }

    const [hydratedServices, profCtx] = await Promise.all([
        hydrateServicesForItems(requestedItems, servicesById),
        loadActiveProfessionContext(),
    ]);

    const profReq = resolveBookingProfessionRequirements(requestedItems, hydratedServices, {
        activeProfessionIds: profCtx.activeProfessionIds,
        professionMap: profCtx.professionMap,
        requireMapping: profCtx.hasProfessionSystem,
    });

    if (profReq.unmappedItems.length > 0) {
        diagnostics.unmappedItems = profReq.unmappedItems;
        diagnostics.excludedReasons.ITEM_PROFESSION_UNMAPPED = profReq.unmappedItems.length;
        return {
            providerIds: [],
            matchedProviders: [],
            excludedCandidates: [],
            professionRequirements: profReq.requirements,
            diagnostics,
        };
    }

    diagnostics.mixedSkillCart = Boolean(profReq.mixedSkillCart);

    const requiredObjIds = requiredServiceIds.map(toObjectId);

    const [totalProviderAccounts, offeringMatches] = await Promise.all([
        User.countDocuments({ role: 'provider' }),
        ProviderOffering.find({
            serviceGroupId: { $in: requiredObjIds },
            isActive: true,
            isModeratedHidden: { $ne: true },
        })
            .select('providerId')
            .lean(),
    ]);

    const offeringProviderIds = [...new Set(offeringMatches.map((o) => String(o.providerId)).filter(isHexId))].map(
        toObjectId
    );
    diagnostics.totalProviderAccounts = totalProviderAccounts;

    const baseAccountFilter = {
        role: 'provider',
        isBanned: { $ne: true },
        isActive: { $ne: false },
        'providerDetails.isApproved': true,
        'providerDetails.availability': { $ne: false },
        ...(isHexId(customerId) ? { _id: { $ne: toObjectId(customerId) } } : {}),
    };

    const consultationCategoryIds = Array.from(
        new Set(
            (Array.isArray(requestedItems) ? requestedItems : [])
                .filter((i) => {
                    const sid = String(i?.service?._id || i?.service || i?.serviceGroupId || i?.serviceId || '').trim();
                    const srvDoc = hydratedServices.get(sid);
                    return Boolean(i?.isConsultation === true || srvDoc?.isConsultation === true);
                })
                .map((i) => {
                    const sid = String(i?.service?._id || i?.service || i?.serviceGroupId || i?.serviceId || '').trim();
                    const srvDoc = hydratedServices.get(sid);
                    return String(i?.categoryId || srvDoc?.categoryId?._id || srvDoc?.categoryId || '').trim();
                })
                .filter(isHexId)
        )
    );

    // Use the UNION of eligible profession IDs and ANY matching service/offering so
    // multi-profession providers satisfying different items via different approved professions
    // are always evaluated, and single-profession/partial candidates yield exact diagnostics.
    // Authoritative per-item all-or-nothing validation runs strictly inside evaluateProviderEligibility().
    const candidateFilter = {
        ...baseAccountFilter,
        ...(profReq.allEligibleProfessionIds.length > 0
            ? {
                  'providerDetails.approvedProfessionIds': {
                      $in: profReq.allEligibleProfessionIds.map(toObjectId),
                  },
              }
            : {}),
        $or: [
            { 'providerDetails.selectedServices': { $in: requiredObjIds } },
            { 'providerDetails.selectedOptions.service': { $in: requiredObjIds } },
            ...(offeringProviderIds.length > 0 ? [{ _id: { $in: offeringProviderIds } }] : []),
            ...(consultationCategoryIds.length > 0
                ? [
                      {
                          'providerDetails.categoryConsultations': {
                              $elemMatch: {
                                  categoryId: { $in: consultationCategoryIds },
                                  enabled: { $ne: false },
                              },
                          },
                      },
                  ]
                : []),
        ],
    };

    const [approvedCount, candidates] = await Promise.all([
        User.countDocuments(baseAccountFilter),
        User.find(candidateFilter).select(PROVIDER_MATCH_SELECT).lean(),
    ]);

    diagnostics.afterAccountAndApproval = approvedCount;
    diagnostics.afterServiceCandidateQuery = candidates.length;

    const { offeringsByProvider, serviceLocationsByProvider } =
        await hydrateProviderEligibilityExtras(candidates.map((c) => c._id));

    const bookingSpec = {
        user: customerId,
        bookingMode,
        items: requestedItems,
        address,
    };

    const matchedProviders = [];
    const excludedCandidates = [];

    for (const prov of candidates) {
        const pid = String(prov._id);
        const extraLocs = serviceLocationsByProvider.get(pid) || [];
        const evaluation = evaluateProviderEligibility(prov, bookingSpec, hydratedServices, {
            radiusKm,
            offerings: offeringsByProvider.get(pid) || [],
            extraServiceLocations: extraLocs,
            activeProfessionIds: profCtx.hasProfessionSystem ? profCtx.activeProfessionIds : null,
            requireProfessionMapping: profCtx.hasProfessionSystem,
        });
        const provDisplayName = String(prov.fullName || prov.name || prov.username || 'Provider').trim();
        const matchedProfSnaps = buildProfessionSnapshots(
            evaluation.matchedProfessionIds || [],
            profCtx.professionMap
        );
        const categoryName =
            matchedProfSnaps.map((p) => p.name).filter(Boolean).slice(0, 2).join(', ') ||
            getProviderCategoryLabel(prov);

        if (evaluation.eligible) {
            const coordMeta = resolveProviderCoordinateMeta(
                prov,
                address,
                extraLocs,
                evaluation.distanceKm
            );
            matchedProviders.push({
                providerObjId: prov._id,
                providerId: pid,
                providerName: provDisplayName,
                categoryName,
                matchedProfessions: matchedProfSnaps,
                locality: coordMeta.locality,
                pincode: coordMeta.pincode,
                distanceKm: coordMeta.distanceKm,
                coordinates: coordMeta.coordinates,
                coordinateSource: coordMeta.coordinateSource,
            });
        } else {
            for (const r of evaluation.reasons) {
                diagnostics.excludedReasons[r] = (diagnostics.excludedReasons[r] || 0) + 1;
            }
            excludedCandidates.push({
                providerId: pid,
                providerName: provDisplayName,
                categoryName,
                reasons: evaluation.reasons,
                distanceKm: evaluation.distanceKm,
            });
        }
    }

    // Rank strictly qualified nearby providers by actual distance ascending (nulls last)
    matchedProviders.sort((a, b) => {
        const da = typeof a.distanceKm === 'number' ? a.distanceKm : Number.POSITIVE_INFINITY;
        const db = typeof b.distanceKm === 'number' ? b.distanceKm : Number.POSITIVE_INFINITY;
        if (da !== db) return da - db;
        return a.providerName.localeCompare(b.providerName);
    });

    const matchedIds = matchedProviders.map((m) => m.providerObjId);
    const publicMatched = matchedProviders.map(({ providerObjId: _ignore, ...rest }) => rest);

    diagnostics.matchedCount = matchedIds.length;
    return {
        providerIds: matchedIds,
        matchedProviders: publicMatched,
        excludedCandidates,
        professionRequirements: profReq.requirements,
        diagnostics,
    };
};
