import mongoose from 'mongoose';
import User from '../models/User.js';
import Category from '../models/Category.js';
import Service from '../models/Service.js';
import Booking from '../models/Booking.js';
import Review from '../models/Review.js';
import Notification from '../models/Notification.js';
import ProviderOffering from '../models/ProviderOffering.js';
import ProviderConsultation from '../models/ProviderConsultation.js';
import ProviderProfession from '../models/ProviderProfession.js';
import {
    DEFAULT_WEEKLY_SCHEDULE,
    validateHourlyOfferingInput,
    computeHourlyBookingQuote,
    hasScheduleOverlap,
    buildAvailableSlots,
    getDistanceKm,
    sanitizePublicProvider,
    isValidObjectId,
} from '../utils/providerMarketplaceHelpers.js';
import {
    DEFAULT_LAUNCH_CITY,
    isSupportedCity,
    isSupportedPincode,
    UNSUPPORTED_CITY_MESSAGE,
} from '../config/launchCities.js';
import { getNormalizedLucknowLocalities } from '../utils/providerApplicationHelpers.js';
import { resolveCatalogOfferingSelection, filterServiceVisibleHierarchy } from '../utils/catalogHelpers.js';
import {
    buildProviderUnifiedCatalog,
    resolveProviderActiveConsultations,
} from '../utils/providerCatalog.js';
import { ensureUserServiceOtp } from '../utils/userServiceOtp.js';
import { saveBookingWithUniqueIds } from '../utils/bookingIds.js';
import { isActiveSlotDuplicateError } from '../utils/bookingStatus.js';
import { persistAndResolveAcceptLocation } from '../utils/providerLocation.js';
import {
    findCustomerActiveBooking,
    buildActiveBookingConflictPayload,
} from '../services/bookingLifecycleService.js';
import { processSearchTimeouts } from '../services/searchTimeoutService.js';
import { ensureBookingChannel, revokeBookingChatAccess } from '../services/streamChatService.js';
import {
    dispatchNotification,
    detachUserSubscriptions,
} from '../services/pushNotificationService.js';
import {
    isOfferExpired,
    buildActiveOfferWindowClause,
    cleanupStaleBookingRequestNotifications,
    expireAndCleanupOffers,
} from '../services/offerExpiryService.js';
import {
    sanitizeBookingForProvider,
    evaluateProviderEligibility,
    formatEligibilityReasons,
    isProviderEligibleForBooking,
} from '../utils/bookingEligibility.js';
import {
    PROVIDER_MATCH_SELECT,
    hydrateProviderEligibilityExtras,
    hydrateServicesForItems,
    loadActiveProfessionContext,
} from '../services/providerMatchingService.js';
import { buildProfessionSnapshots, hasApprovedRoleForOffering, normalizeIdList } from '../utils/professionHelpers.js';
import {
    computeProviderEarnings,
    serializeBooking,
    serializeBookingForProviderRequest,
} from '../utils/bookingSerializer.js';
import {
    getPublishedBillingRules,
    calculateBillingQuote,
} from '../services/billingEngineService.js';
import { assertProviderCanAcceptNewBooking } from '../services/settlementLedgerService.js';
import {
    getIstDateKey,
    getIstDayBoundsUtc,
    getIstParts,
} from '../utils/istTime.js';
import Withdrawal from '../models/Withdrawal.js';
import {
    sanitizePagination,
    sanitizeSearchText,
    sendValidationError,
} from '../middleware/validationMiddleware.js';
import {
    FIELD_LIMITS,
    formatIndianPhoneE164,
    validateFullName,
    validateIndianPhone,
    validatePincode,
    validateTextLength,
    collectErrors,
} from '../utils/validationRules.js';

const getTodayDateStr = () => getIstDateKey(new Date());

const loadReviewStatsMap = async (providerIds = []) => {
    if (!providerIds.length) return new Map();
    const objectIds = providerIds.map((id) => new mongoose.Types.ObjectId(String(id)));
    const stats = await Review.aggregate([
        { $match: { provider: { $in: objectIds } } },
        {
            $group: {
                _id: '$provider',
                avgRating: { $avg: '$rating' },
                reviewCount: { $sum: 1 },
            },
        },
    ]);
    return new Map(
        stats.map((s) => [
            String(s._id),
            {
                rating: s.reviewCount > 0 ? Math.round(s.avgRating * 10) / 10 : null,
                reviewCount: s.reviewCount,
            },
        ])
    );
};

const buildProviderCards = async (
    providers = [],
    { offeringsByProvider = new Map(), savedSet = new Set(), lat = null, lng = null, checkToday = false } = {}
) => {
    const ids = providers.map((p) => p._id);
    const reviewMap = await loadReviewStatsMap(ids);

    let bookingsByProvider = new Map();
    if (checkToday && ids.length) {
        const { start: todayStart, end: todayEnd } = getIstDayBoundsUtc(getTodayDateStr());
        const todaysBookings = await Booking.find({
            provider: { $in: ids },
            status: { $in: ['pending', 'confirmed', 'in_progress', 'revision_requested'] },
            $or: [
                { scheduledStart: { $gte: todayStart, $lte: todayEnd } },
                { date: { $gte: todayStart, $lte: todayEnd } },
            ],
        })
            .select('provider date scheduledStart scheduledEnd durationMinutes status')
            .lean();
        for (const b of todaysBookings) {
            const key = String(b.provider);
            if (!bookingsByProvider.has(key)) bookingsByProvider.set(key, []);
            bookingsByProvider.get(key).push(b);
        }
    }

    const todayStr = getTodayDateStr();

    return providers.map((p) => {
        const pid = String(p._id);
        const offList = offeringsByProvider.get(pid) || [];
        const minRate = offList.length
            ? Math.min(...offList.map((o) => Number(o.hourlyRateInPaise || 0)))
            : null;
        const rStat = reviewMap.get(pid) || { rating: null, reviewCount: 0 };

        let distanceKm = null;
        let pLng = Number(p.geoCoordinates?.coordinates?.[0]);
        let pLat = Number(p.geoCoordinates?.coordinates?.[1]);
        if (!Number.isFinite(pLat) || !Number.isFinite(pLng) || (pLat === 0 && pLng === 0)) {
            const firstLocCoords = (p.providerDetails?.serviceLocations || []).find((loc) => {
                const lLng = Number(loc?.coordinates?.coordinates?.[0]);
                const lLat = Number(loc?.coordinates?.coordinates?.[1]);
                return Number.isFinite(lLat) && Number.isFinite(lLng) && (lLat !== 0 || lLng !== 0);
            })?.coordinates?.coordinates;
            if (firstLocCoords) {
                pLng = Number(firstLocCoords[0]);
                pLat = Number(firstLocCoords[1]);
            }
        }
        if (
            lat !== null &&
            lng !== null &&
            Number.isFinite(pLat) &&
            Number.isFinite(pLng) &&
            (pLat !== 0 || pLng !== 0)
        ) {
            distanceKm = getDistanceKm(lat, lng, pLat, pLng);
        }

        const todaySlots = checkToday
            ? buildAvailableSlots({
                  weeklySchedule: p.providerDetails?.weeklySchedule,
                  dateStr: todayStr,
                  durationMinutes: 60,
                  bookedRanges: bookingsByProvider.get(pid) || [],
              })
            : [];

        return sanitizePublicProvider(p, {
            rating: rStat.rating,
            reviewCount: rStat.reviewCount,
            startingHourlyRateInPaise: minRate,
            distanceKm,
            availableToday: checkToday ? todaySlots.length > 0 : p.providerDetails?.availability !== false,
            offeringsCount: offList.length,
            isSaved: savedSet.has(pid),
        });
    });
};

const getActiveOfferingsMap = async (filter = {}) => {
    const offerings = await ProviderOffering.find({
        isActive: true,
        isModeratedHidden: { $ne: true },
        ...filter,
    })
        .populate('categoryId', 'name slug image isActive')
        .lean();
    const map = new Map();
    for (const off of offerings) {
        if (off.categoryId && off.categoryId.isActive === false) continue;
        const key = String(off.providerId);
        if (!map.has(key)) map.set(key, []);
        map.get(key).push(off);
    }
    return map;
};

const buildProviderCatalogSummary = (provider, categoryBySlug = new Map(), serviceById = new Map()) => {
    const pd = provider.providerDetails || {};
    const selectedCategories = Array.isArray(pd.selectedCategories) ? pd.selectedCategories : [];
    const selectedServices = Array.isArray(pd.selectedServices) ? pd.selectedServices.map(String) : [];
    const selectedOptions = Array.isArray(pd.selectedOptions) ? pd.selectedOptions : [];

    const catDetails = selectedCategories
        .map((slug) => {
            const cat = categoryBySlug.get(String(slug || '').toLowerCase());
            return cat ? { _id: String(cat._id), slug: cat.slug, name: cat.name, image: cat.image || '' } : null;
        })
        .filter(Boolean);

    const groupedMap = new Map();
    for (const opt of selectedOptions) {
        const srvId = String(opt.service || '');
        const srv = serviceById.get(srvId);
        if (!srv) continue;
        if (!groupedMap.has(srvId)) {
            groupedMap.set(srvId, {
                serviceId: srvId,
                title: srv.title,
                categorySlug: srv.categoryId?.slug || '',
                categoryName: srv.categoryId?.name || srv.category || '',
                image: srv.images?.[0] || '',
                options: [],
            });
        }
        groupedMap.get(srvId).options.push({
            variantId: opt.variantId || 'base',
            variantName: opt.variantName || srv.title,
        });
    }

    for (const srvId of selectedServices) {
        if (groupedMap.has(srvId)) continue;
        const srv = serviceById.get(srvId);
        if (!srv) continue;
        groupedMap.set(srvId, {
            serviceId: srvId,
            title: srv.title,
            categorySlug: srv.categoryId?.slug || '',
            categoryName: srv.categoryId?.name || srv.category || '',
            image: srv.images?.[0] || '',
            options: [],
        });
    }

    return {
        categoryDetails: catDetails,
        catalogServices: [...groupedMap.values()],
    };
};

// @desc    Public Find a Provider marketplace homepage data
// @route   GET /api/providers/home
// @access  Public (optional auth for saved providers)
export const getProvidersHome = async (req, res) => {
    try {
        const [categories, services, offeringsMap] = await Promise.all([
            Category.find({ isActive: true })
                .sort({ displayOrder: 1, name: 1 })
                .select('_id name slug description image secondaryImage displayOrder')
                .lean(),
            Service.find({ isActive: true, isApproved: true })
                .populate('categoryId', 'name slug')
                .select('_id title category categoryId images')
                .lean(),
            getActiveOfferingsMap(),
        ]);

        const categoryBySlug = new Map(categories.map((c) => [String(c.slug || '').toLowerCase(), c]));
        const serviceById = new Map(services.map((s) => [String(s._id), s]));

        const providerFilter = {
            role: 'provider',
            isBanned: { $ne: true },
            isActive: { $ne: false },
            'providerDetails.profileVisible': { $ne: false },
            'providerDetails.isApproved': true,
        };

        const rawProviders = await User.find(providerFilter)
            .select('-password -otp -otpExpiry -otpAttempts -locationHistory -addressHistory -addresses -email -phone')
            .lean();

        const eligibleProviders = rawProviders.filter((p) => {
            const pd = p.providerDetails || {};
            const hasHourly = (offeringsMap.get(String(p._id)) || []).length > 0;
            const hasCatalog =
                (Array.isArray(pd.selectedCategories) && pd.selectedCategories.length > 0) ||
                (Array.isArray(pd.selectedServices) && pd.selectedServices.length > 0);
            return hasHourly || hasCatalog;
        });

        const savedSet = new Set(
            req.user && Array.isArray(req.user.savedProviders)
                ? req.user.savedProviders.map(String)
                : []
        );

        const baseCards = await buildProviderCards(eligibleProviders, {
            offeringsByProvider: offeringsMap,
            savedSet,
            checkToday: true,
        });
        const providerById = new Map(eligibleProviders.map((p) => [String(p._id), p]));
        const cards = baseCards.map((c) => {
            const doc = providerById.get(String(c._id));
            const extra = doc ? buildProviderCatalogSummary(doc, categoryBySlug, serviceById) : {};
            return { ...c, ...extra };
        });

        const recommended = [...cards]
            .sort(
                (a, b) =>
                    (b.isVerified - a.isVerified) ||
                    ((b.rating || 0) - (a.rating || 0)) ||
                    ((b.offeringsCount > 0 ? 1 : 0) - (a.offeringsCount > 0 ? 1 : 0))
            )
            .slice(0, 8);
        const topRated = [...cards]
            .filter((p) => p.reviewCount > 0 && p.rating !== null)
            .sort((a, b) => (b.rating - a.rating) || (b.reviewCount - a.reviewCount))
            .slice(0, 8);
        const availableToday = cards.filter((p) => p.availableToday).slice(0, 8);
        const saved = savedSet.size > 0 ? cards.filter((p) => p.isSaved) : [];

        res.set('Cache-Control', 'no-store');
        res.json({
            city: DEFAULT_LAUNCH_CITY.city,
            categories,
            recommended,
            availableToday,
            topRated,
            saved,
            totalProviders: cards.length,
        });
    } catch (error) {
        console.error('getProvidersHome error:', error.message);
        res.status(500).json({ message: 'Unable to load provider marketplace.' });
    }
};

// @desc    Search & filter providers by category, location, offerings, or selected catalog items
// @route   GET /api/providers
// @access  Public
export const listProviders = async (req, res) => {
    try {
        const {
            q: rawQ = '',
            category = '',
            service = '',
            subService = '',
            city = '',
            locality = '',
            pincode = '',
            minRate = '',
            maxRate = '',
            verified = '',
            minRating = '',
            availableToday = '',
            sort = 'distance',
            lat = '',
            lng = '',
        } = req.query;
        const q = sanitizeSearchText(rawQ);
        const { page, limit } = sanitizePagination(req.query, 12);

        const cleanCity = String(city || '').trim();
        const cleanPin = String(pincode || '').trim();
        if ((cleanCity && !isSupportedCity(cleanCity)) || (cleanPin && /^\d{6}$/.test(cleanPin) && !isSupportedPincode(cleanPin))) {
            return res.json({
                providers: [],
                total: 0,
                page: 1,
                pages: 0,
                city: DEFAULT_LAUNCH_CITY.city,
                coverageAvailable: false,
                message: UNSUPPORTED_CITY_MESSAGE,
            });
        }

        const [allCategories, allServices] = await Promise.all([
            Category.find({ isActive: true }).select('_id name slug image').lean(),
            Service.find({ isActive: true, isApproved: true, isDeleted: { $ne: true }, businessType: { $ne: 'shop' } })
                .populate('categoryId', 'name slug')
                .lean(),
        ]);
        const categoryBySlug = new Map(allCategories.map((c) => [String(c.slug || '').toLowerCase(), c]));
        const serviceById = new Map(allServices.map((s) => [String(s._id), s]));

        let targetCat = null;
        let targetCatSlug = '';
        if (category && String(category).trim() && String(category).trim() !== 'all') {
            const rawCat = String(category).trim();
            targetCat = isValidObjectId(rawCat)
                ? allCategories.find((c) => String(c._id) === rawCat)
                : categoryBySlug.get(rawCat.toLowerCase()) ||
                  categoryBySlug.get(`${rawCat.toLowerCase()}s`) ||
                  categoryBySlug.get(rawCat.toLowerCase().replace(/s$/, ''));
            if (!targetCat) {
                return res.json({ providers: [], total: 0, page: 1, pages: 0, city: DEFAULT_LAUNCH_CITY.city });
            }
            targetCatSlug = String(targetCat.slug || '').toLowerCase();
        }

        const targetServiceId = String(service || '').trim();
        const targetService = targetServiceId ? serviceById.get(targetServiceId) : null;
        if (targetServiceId && (!targetService || targetService.isConsultation || (targetCat && String(targetService.categoryId?._id || targetService.categoryId || '') !== String(targetCat._id)))) {
            return res.status(400).json({ code: 'INVALID_SERVICE', message: 'Select an active service in this category.' });
        }
        const targetSubId = String(subService || '').trim();
        if (targetSubId && !filterServiceVisibleHierarchy(targetService)?.subServices?.some(s => String(s._id) === targetSubId)) {
            return res.status(400).json({ code: 'INVALID_SUB_SERVICE', message: 'Select an active sub-service in this service.' });
        }
        const activeRoleIds = targetService ? new Set((await ProviderProfession.find({ isActive: true }).select('_id').lean()).map(p => String(p._id))) : null;
        const matchesSelectedService = (provider, offerings) => {
            if (!targetService) return true;
            const pd = provider.providerDetails || {};
            const roles = new Set(normalizeIdList(pd.approvedProfessionIds).filter(id => activeRoleIds.has(id)));
            if (!roles.size) return false;
            const options = [...(pd.selectedOptions || []), ...offerings];
            const matches = (item) => {
                if (String(item.service?._id || item.service || item.serviceGroupId?._id || item.serviceGroupId || '') !== targetServiceId) return false;
                const result = resolveCatalogOfferingSelection({ serviceGroupId: targetServiceId, subServiceId: item.subServiceId || '', variantId: item.variantId || 'base' }, { categories: allCategories, services: [targetService], allowParentGroupBase: false, allowLegacyPlans: true, matchCompositeVariantKey: true });
                return (!targetSubId || String(result.subServiceId || '') === targetSubId) && hasApprovedRoleForOffering(result, roles);
            };
            return options.some(matches);
        };

        const minPaise = minRate !== '' && Number.isFinite(Number(minRate)) ? Math.round(Number(minRate) * 100) : null;
        const maxPaise = maxRate !== '' && Number.isFinite(Number(maxRate)) ? Math.round(Number(maxRate) * 100) : null;
        const hasRateFilter = minPaise !== null || maxPaise !== null;

        const offeringFilter = {};
        if (targetCat) offeringFilter.categoryId = targetCat._id;
        if (targetService) offeringFilter.serviceGroupId = targetService._id;
        if (hasRateFilter) {
            offeringFilter.hourlyRateInPaise = {};
            if (minPaise !== null) offeringFilter.hourlyRateInPaise.$gte = minPaise;
            if (maxPaise !== null) offeringFilter.hourlyRateInPaise.$lte = maxPaise;
        }

        const offeringsMap = await getActiveOfferingsMap(offeringFilter);

        const userFilter = {
            role: 'provider',
            isBanned: { $ne: true },
            isActive: { $ne: false },
            'providerDetails.profileVisible': { $ne: false },
            'providerDetails.isApproved': true,
        };

        if (verified === 'true') {
            userFilter['providerDetails.verificationStatus'] = { $ne: 'rejected' };
            userFilter['providerDetails.isApproved'] = true;
        }

        if (locality && String(locality).trim()) {
            const safeLoc = String(locality).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            userFilter.$or = [
                { 'address.locality': { $regex: safeLoc, $options: 'i' } },
                { 'providerDetails.serviceAreas': { $regex: safeLoc, $options: 'i' } },
            ];
        }

        const rawProviders = await User.find(userFilter)
            .select('-password -otp -otpExpiry -otpAttempts -locationHistory -addressHistory -addresses -email -phone')
            .lean();

        const searchLower = String(q || '').trim().toLowerCase();
        const cityLower = (cleanCity || DEFAULT_LAUNCH_CITY.city).toLowerCase();

        const filteredUsers = rawProviders.filter((p) => {
            const pid = String(p._id);
            const pd = p.providerDetails || {};
            const eligibleOfferings = offeringsMap.get(pid) || [];
            if (!matchesSelectedService(p, eligibleOfferings)) return false;
            const hasHourlyMatch = eligibleOfferings.length > 0;
            const selectedCats = (pd.selectedCategories || []).map((c) => String(c || '').toLowerCase());
            const selectedSrvs = (pd.selectedServices || []).map(String);

            // Match category via hourly offering, canonical selectedCategoryIds, slug, or selected service
            if (targetCat) {
                const slugVariants = [targetCatSlug, targetCatSlug.replace(/s$/, ''), `${targetCatSlug}s`];
                const selectedCatIds = (pd.selectedCategoryIds || []).map(String);
                const catIdMatched = selectedCatIds.includes(String(targetCat._id));
                const catMatched = selectedCats.some((c) => slugVariants.includes(c));
                const srvMatched = selectedSrvs.some((sid) => {
                    const s = serviceById.get(sid);
                    return s && String(s.categoryId?._id || s.categoryId || '') === String(targetCat._id);
                });
                if (hasRateFilter) {
                    if (!hasHourlyMatch) return false;
                } else if (!hasHourlyMatch && !catIdMatched && !catMatched && !srvMatched) {
                    return false;
                }
            } else if (hasRateFilter) {
                if (!hasHourlyMatch) return false;
            } else if (!hasHourlyMatch && selectedCats.length === 0 && selectedSrvs.length === 0) {
                return false;
            }

            // Location match (Lucknow city / serviceAreas / supportedPincodes)
            const provCity = String(p.address?.city || '').toLowerCase();
            const areaMatchesCity = (pd.serviceAreas || []).some((a) => String(a || '').toLowerCase().includes(cityLower));
            if (cityLower && provCity && provCity !== cityLower && !areaMatchesCity) {
                return false;
            }
            if (cleanPin && /^\d{6}$/.test(cleanPin)) {
                const provPins = pd.supportedPincodes || [];
                const ownPin = String(p.address?.pincode || '');
                if (provPins.length > 0 && !provPins.includes(cleanPin) && ownPin !== cleanPin) {
                    return false;
                }
            }

            if (!searchLower) return true;
            const offText = (offeringsMap.get(pid) || [])
                .map((o) => `${o.title} ${o.description} ${o.categoryId?.name || ''}`)
                .join(' ');
            const optText = (pd.selectedOptions || []).map((o) => o.variantName || '').join(' ');
            const srvText = selectedSrvs.map((sid) => serviceById.get(sid)?.title || '').join(' ');
            const haystack = `${p.name} ${p.fullName || ''} ${pd.title || ''} ${pd.about || ''} ${(pd.skills || []).join(' ')} ${selectedCats.join(' ')} ${srvText} ${optText} ${offText}`.toLowerCase();
            return haystack.includes(searchLower);
        });

        let parsedLat = lat !== '' && Number.isFinite(Number(lat)) ? Number(lat) : null;
        let parsedLng = lng !== '' && Number.isFinite(Number(lng)) ? Number(lng) : null;
        if (parsedLat === null || parsedLng === null) {
            const locList = getNormalizedLucknowLocalities();
            const pinMatch = cleanPin ? locList.find((l) => l.pincode === cleanPin) : null;
            const locLower = String(locality || '').trim().toLowerCase();
            const nameMatch = locLower
                ? locList.find((l) => l.localityName.toLowerCase().includes(locLower))
                : null;
            const fallbackLoc = pinMatch || nameMatch;
            if (fallbackLoc?.coordinates?.length === 2) {
                parsedLng = Number(fallbackLoc.coordinates[0]);
                parsedLat = Number(fallbackLoc.coordinates[1]);
            }
        }
        const savedSet = new Set(
            req.user && Array.isArray(req.user.savedProviders)
                ? req.user.savedProviders.map(String)
                : []
        );

        const baseCards = await buildProviderCards(filteredUsers, {
            offeringsByProvider: offeringsMap,
            savedSet,
            lat: parsedLat,
            lng: parsedLng,
            checkToday: true,
        });
        const userById = new Map(filteredUsers.map((p) => [String(p._id), p]));
        let cards = baseCards.map((c) => {
            const doc = userById.get(String(c._id));
            const extra = doc ? buildProviderCatalogSummary(doc, categoryBySlug, serviceById) : {};
            return { ...c, ...extra };
        });

        if (availableToday === 'true') cards = cards.filter((c) => c.availableToday);
        if (minRating !== '' && Number.isFinite(Number(minRating))) {
            const threshold = Number(minRating);
            cards = cards.filter((c) => (c.rating || 0) >= threshold);
        }

        if (sort === 'price_asc') {
            cards.sort((a, b) => (a.startingHourlyRateInPaise ?? Infinity) - (b.startingHourlyRateInPaise ?? Infinity));
        } else if (sort === 'price_desc') {
            cards.sort((a, b) => (b.startingHourlyRateInPaise ?? 0) - (a.startingHourlyRateInPaise ?? 0));
        } else if (sort === 'rating') {
            cards.sort((a, b) => ((b.rating || 0) - (a.rating || 0)) || (b.reviewCount - a.reviewCount));
        } else if (sort === 'distance') {
            cards.sort(
                (a, b) =>
                    ((a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity)) ||
                    (b.isVerified - a.isVerified) ||
                    ((b.experienceYears || 0) - (a.experienceYears || 0))
            );
        } else {
            cards.sort(
                (a, b) =>
                    (b.isVerified - a.isVerified) ||
                    ((b.rating || 0) - (a.rating || 0)) ||
                    ((b.offeringsCount > 0 ? 1 : 0) - (a.offeringsCount > 0 ? 1 : 0))
            );
        }

        const pageNum = page;
        const limitNum = limit;
        const total = cards.length;
        const pages = Math.ceil(total / limitNum);
        const paginated = cards.slice((pageNum - 1) * limitNum, pageNum * limitNum);

        res.json({
            providers: paginated,
            total,
            page: pageNum,
            pages,
            city: DEFAULT_LAUNCH_CITY.city,
        });
    } catch (error) {
        console.error('listProviders error:', error.message);
        res.status(500).json({ message: 'Unable to load providers.' });
    }
};

// @desc    Public full provider profile with offerings, catalog services/variants, portfolio, reviews & areas
// @route   GET /api/providers/:providerId
// @access  Public
export const getProviderProfile = async (req, res) => {
    try {
        if (!isValidObjectId(req.params.providerId)) {
            return res.status(400).json({ message: 'Invalid provider ID.' });
        }

        const provider = await User.findOne({
            _id: req.params.providerId,
            role: 'provider',
            isBanned: { $ne: true },
            isActive: { $ne: false },
            'providerDetails.profileVisible': { $ne: false },
            'providerDetails.isApproved': true,
        })
            .select('-password -otp -otpExpiry -otpAttempts -locationHistory -addressHistory -addresses -email -phone')
            .lean();

        if (!provider) {
            return res.status(404).json({ message: 'Provider not found.' });
        }

        const [offerings, reviews, allCategories, allServices, consultationDocs, activeProfs] = await Promise.all([
            ProviderOffering.find({
                providerId: provider._id,
                isActive: true,
                isModeratedHidden: { $ne: true },
            })
                .populate('categoryId', 'name slug image isActive')
                .populate('serviceGroupId', 'title slug')
                .sort({ hourlyRateInPaise: 1, title: 1 })
                .lean(),
            Review.find({ provider: provider._id })
                .populate('user', 'name avatar')
                .sort({ createdAt: -1 })
                .limit(20)
                .lean(),
            Category.find({ isActive: true }).select('_id name slug image displayOrder isActive').lean(),
            Service.find({ isActive: true, isApproved: true })
                .populate('categoryId', 'name slug image isActive')
                .populate('provider', 'name')
                .select(
                    '_id title slug category categoryId description servicesIncluded price basePricePaise currency duration estimatedDurationMinutes priceType variants subServices plans images secondaryImage businessType shopDetails displayOrder supportedLocations provider isActive isApproved'
                )
                .lean(),
            ProviderConsultation.find({ providerId: provider._id }).sort({ createdAt: 1 }).lean(),
            ProviderProfession.find({ isActive: true }).select('_id name').lean(),
        ]);

        const categoryBySlug = new Map(allCategories.map((c) => [String(c.slug || '').toLowerCase(), c]));
        const serviceById = new Map(allServices.map((s) => [String(s._id), s]));
        const catalogSummary = buildProviderCatalogSummary(provider, categoryBySlug, serviceById);

        const activeOfferings = offerings
            .filter((o) => !o.categoryId || o.categoryId.isActive !== false)
            .map((o) => ({
                ...o,
                _id: String(o._id),
                hourlyRate: o.hourlyRateInPaise / 100,
                currency: 'INR',
            }));

        const unifiedCatalog = buildProviderUnifiedCatalog({
            provider,
            offerings: activeOfferings,
            categories: allCategories,
            services: allServices,
        });
        const activeProfIds = new Set(activeProfs.map((p) => String(p._id)));
        const profNameById = new Map(activeProfs.map((p) => [String(p._id), p.name]));
        const consultations = resolveProviderActiveConsultations(provider, allCategories, {
            consultationDocs: consultationDocs.length > 0 ? consultationDocs : null,
            activeProfessionIds: activeProfIds,
            professionNameById: profNameById,
        });
        const consultation = consultations[0] || null;

        const reviewCount = reviews.length;
        const rating = reviewCount
            ? Math.round((reviews.reduce((s, r) => s + Number(r.rating || 0), 0) / reviewCount) * 10) / 10
            : null;
        const minRate = activeOfferings.length
            ? Math.min(...activeOfferings.map((o) => o.hourlyRateInPaise))
            : null;
        const portfolio = [
            ...new Set([
                ...(Array.isArray(provider.providerDetails?.images) ? provider.providerDetails.images : []),
                ...activeOfferings.flatMap((o) => o.portfolioImages || []),
            ]),
        ].slice(0, 16);

        const savedSet = new Set(
            req.user && Array.isArray(req.user.savedProviders)
                ? req.user.savedProviders.map(String)
                : []
        );

        res.json({
            provider: {
                ...sanitizePublicProvider(provider, {
                    rating,
                    reviewCount,
                    startingHourlyRateInPaise: minRate,
                    offeringsCount: activeOfferings.length,
                    isSaved: savedSet.has(String(provider._id)),
                }),
                ...catalogSummary,
                weeklySchedule:
                    Array.isArray(provider.providerDetails?.weeklySchedule) &&
                    provider.providerDetails.weeklySchedule.length > 0
                        ? provider.providerDetails.weeklySchedule
                        : DEFAULT_WEEKLY_SCHEDULE,
                portfolio,
            },
            consultation,
            consultations,
            catalog: unifiedCatalog,
            offerings: activeOfferings,
            reviews,
        });
    } catch (error) {
        console.error('getProviderProfile error:', error.message);
        res.status(500).json({ message: 'Unable to load provider profile.' });
    }
};

// @desc    Get real available time slots for a provider on a date
// @route   GET /api/providers/:providerId/availability
// @access  Public
export const getProviderAvailability = async (req, res) => {
    try {
        if (!isValidObjectId(req.params.providerId)) {
            return res.status(400).json({ message: 'Invalid provider ID.' });
        }
        const dateStr = String(req.query.date || getTodayDateStr()).trim();
        const durationMinutes = Math.min(Math.max(30, Number(req.query.durationMinutes) || 60), 480);

        const provider = await User.findOne({
            _id: req.params.providerId,
            role: 'provider',
            isBanned: { $ne: true },
        })
            .select('providerDetails.availability providerDetails.weeklySchedule')
            .lean();
        if (!provider) return res.status(404).json({ message: 'Provider not found.' });
        if (provider.providerDetails?.availability === false) {
            return res.json({ date: dateStr, slots: [], available: false });
        }

        const { start: startDay, end: endDay } = getIstDayBoundsUtc(dateStr);
        const windowStart = new Date(startDay.getTime() - 12 * 3600000);
        const windowEnd = new Date(endDay.getTime() + 12 * 3600000);

        const bookedRanges = await Booking.find({
            provider: provider._id,
            status: { $in: ['pending', 'confirmed', 'in_progress', 'revision_requested'] },
            $or: [
                { scheduledStart: { $gte: windowStart, $lte: windowEnd } },
                { date: { $gte: windowStart, $lte: windowEnd } },
            ],
        })
            .select('date scheduledStart scheduledEnd durationMinutes status')
            .lean();

        const slots = buildAvailableSlots({
            weeklySchedule: provider.providerDetails?.weeklySchedule,
            dateStr,
            durationMinutes,
            bookedRanges,
        });

        res.json({ date: dateStr, durationMinutes, available: slots.length > 0, slots });
    } catch (error) {
        console.error('getProviderAvailability error:', error.message);
        res.status(500).json({ message: 'Unable to load availability.' });
    }
};

// @desc    Save / unsave provider
// @route   POST /api/providers/saved/:providerId
// @access  Private
export const toggleSavedProvider = async (req, res) => {
    try {
        if (!isValidObjectId(req.params.providerId)) {
            return res.status(400).json({ message: 'Invalid provider ID.' });
        }
        const user = await User.findById(req.user._id);
        if (!user) return res.status(404).json({ message: 'User not found.' });

        const targetId = String(req.params.providerId);
        const list = (user.savedProviders || []).map(String);
        const exists = list.includes(targetId);
        user.savedProviders = exists
            ? list.filter((id) => id !== targetId)
            : [...list, targetId];
        await user.save();

        res.json({ saved: !exists, savedProviders: user.savedProviders.map(String) });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    List saved providers for logged-in customer
// @route   GET /api/providers/saved
// @access  Private
export const getSavedProviders = async (req, res) => {
    try {
        const user = await User.findById(req.user._id).select('savedProviders').lean();
        const ids = Array.isArray(user?.savedProviders) ? user.savedProviders : [];
        if (ids.length === 0) return res.json({ providers: [] });

        const providers = await User.find({
            _id: { $in: ids },
            role: 'provider',
            isBanned: { $ne: true },
        })
            .select('-password -otp -otpExpiry -otpAttempts -locationHistory -addressHistory -addresses -email -phone')
            .lean();
        const offeringsMap = await getActiveOfferingsMap({ providerId: { $in: ids } });
        const cards = await buildProviderCards(providers, {
            offeringsByProvider: offeringsMap,
            savedSet: new Set(ids.map(String)),
        });
        res.json({ providers: cards });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Server-side hourly booking quote
// @route   POST /api/provider-bookings/quote
// @access  Private
export const quoteHourlyBooking = async (req, res) => {
    try {
        const { offeringId, durationMinutes } = req.body || {};
        if (!isValidObjectId(offeringId)) {
            return res.status(400).json({ message: 'Valid offering ID is required.' });
        }
        const offering = await ProviderOffering.findOne({
            _id: offeringId,
            isActive: true,
            isModeratedHidden: { $ne: true },
        }).lean();
        if (!offering) return res.status(404).json({ message: 'Provider offering not found or inactive.' });

        const quote = computeHourlyBookingQuote({
            hourlyRateInPaise: offering.hourlyRateInPaise,
            durationMinutes,
            minimumBookingMinutes: offering.minimumBookingMinutes,
            maximumBookingMinutes: offering.maximumBookingMinutes,
            bookingIncrementMinutes: offering.bookingIncrementMinutes,
        });
        if (quote.error) {
            return res.status(quote.statusCode || 400).json({ message: quote.error, code: quote.code });
        }

        const publishedRules = await getPublishedBillingRules();
        const hourlyBilling = calculateBillingQuote(
            {
                catalogSubtotalPaise: quote.subtotalPaise,
                discountPaise: 0,
                paymentMethod: req.body?.paymentMethod || 'cash_on_delivery',
                bookingMode: 'HOURLY_PROVIDER',
                context: {
                    categoryId: String(offering.categoryId || ''),
                    serviceId: String(offering.serviceGroupId || ''),
                    city: String(req.body?.city || 'Lucknow'),
                    pincode: String(req.body?.pincode || ''),
                },
            },
            publishedRules
        );
        quote.platformFeePaise = hourlyBilling.customerFeesPaise;
        quote.taxPaise = hourlyBilling.customerExclusiveTaxPaise + hourlyBilling.customerFeesPaise;
        quote.tax = quote.taxPaise / 100;
        quote.taxRate = hourlyBilling.effectiveTaxRate;
        quote.totalPricePaise = hourlyBilling.customerTotalPaise;
        quote.totalPrice = quote.totalPricePaise / 100;
        quote.feeBreakdown = hourlyBilling.customerFeeBreakdown;
        res.json({ quote, offering: { _id: offering._id, title: offering.title } });
    } catch (error) {
        if (error?.code === 'BILLING_CONFIG_MISSING') {
            return res.status(error.statusCode || 503).json({
                code: error.code,
                message: error.message,
            });
        }
        res.status(500).json({ message: error.message });
    }
};

// @desc    Create a direct hourly booking sent ONLY to the selected provider
// @route   POST /api/provider-bookings
// @access  Private
export const createHourlyBooking = async (req, res) => {
    try {
        const {
            providerId,
            offeringId,
            scheduledStart,
            durationMinutes,
            address,
            customerName,
            customerPhone,
            paymentMethod,
            idempotencyKey,
        } = req.body || {};

        if (!isValidObjectId(providerId) || !isValidObjectId(offeringId)) {
            return res.status(400).json({ message: 'Valid provider and offering IDs are required.' });
        }
        if (String(providerId) === String(req.user._id)) {
            return res.status(400).json({ message: 'You cannot book your own provider account.' });
        }

        const cleanKey =
            typeof idempotencyKey === 'string' && idempotencyKey.trim()
                ? idempotencyKey.trim().slice(0, 128)
                : undefined;
        if (cleanKey) {
            const existing = await Booking.findOne({ user: req.user._id, idempotencyKey: cleanKey });
            if (existing) return res.status(200).json(existing);
        }

        // Enforce one-active-booking-per-customer BEFORE slot checks, notifications, or provider alerts.
        const existingActive = await findCustomerActiveBooking(req.user._id);
        if (existingActive) {
            if (existingActive.status === 'pending' && existingActive.bookingMode !== 'HOURLY_PROVIDER') {
                await processSearchTimeouts({ io: req.io, singleBookingId: existingActive._id }).catch(() => {});
            }
            const stillActive = await findCustomerActiveBooking(req.user._id);
            if (stillActive) {
                return res.status(409).json(buildActiveBookingConflictPayload(stillActive));
            }
        }

        const addrCity = String(address?.city || '').trim();
        const addrPin = String(address?.zipCode || address?.pincode || '').trim();
        const bookingFieldErrors = collectErrors({
            customerName: customerName !== undefined && customerName !== ''
                ? validateFullName(customerName, { required: false, label: 'Customer name' })
                : null,
            customerPhone: customerPhone !== undefined && customerPhone !== ''
                ? validateIndianPhone(customerPhone, { required: false })
                : null,
            'address.street': address?.street
                ? validateTextLength(address.street, { label: 'Street address', max: FIELD_LIMITS.ADDRESS_LINE_MAX })
                : null,
            'address.locality': address?.locality
                ? validateTextLength(address.locality, { label: 'Locality', max: FIELD_LIMITS.LOCATION_NAME_MAX })
                : null,
            'address.zipCode': addrPin ? validatePincode(addrPin, { required: false }) : null,
        });
        if (Object.keys(bookingFieldErrors).length > 0) {
            return sendValidationError(res, bookingFieldErrors);
        }
        if ((addrCity && !isSupportedCity(addrCity)) || (addrPin && /^\d{6}$/.test(addrPin) && !isSupportedPincode(addrPin))) {
            return res.status(400).json({ code: 'CITY_NOT_SUPPORTED', message: UNSUPPORTED_CITY_MESSAGE });
        }

        const [provider, offering] = await Promise.all([
            User.findOne({
                _id: providerId,
                role: 'provider',
                isBanned: { $ne: true },
                'providerDetails.isApproved': true,
                'providerDetails.profileVisible': { $ne: false },
            }).lean(),
            ProviderOffering.findOne({
                _id: offeringId,
                providerId,
                isActive: true,
                isModeratedHidden: { $ne: true },
            }).lean(),
        ]);

        if (!provider || !offering) {
            return res.status(404).json({ message: 'Selected provider or offering is not available.' });
        }

        const modes = provider.providerDetails?.enabledBookingModes;
        if (Array.isArray(modes) && modes.length > 0 && !modes.includes('HOURLY_PROVIDER')) {
            return res.status(400).json({ message: 'This provider is not currently accepting hourly bookings.' });
        }

        // Enforce dynamic profession, required skill & location coverage on direct hourly bookings
        if (offering.serviceGroupId) {
            const hourlyItemSpec = [
                {
                    service: offering.serviceGroupId,
                    categoryId: offering.categoryId,
                    subServiceId: offering.subServiceId || '',
                    variantId: offering.variantId || 'base',
                },
            ];
            const [provFull, extras, liveSrvMap, profCtx] = await Promise.all([
                User.findById(provider._id).select(PROVIDER_MATCH_SELECT).lean(),
                hydrateProviderEligibilityExtras([provider._id]),
                hydrateServicesForItems(hourlyItemSpec, new Map()),
                loadActiveProfessionContext(),
            ]);
            const eligCheck = evaluateProviderEligibility(
                provFull,
                {
                    user: req.user._id,
                    bookingMode: 'HOURLY_PROVIDER',
                    items: hourlyItemSpec,
                    address: { city: addrCity, pincode: addrPin, lat: address?.lat, lng: address?.lng },
                },
                liveSrvMap,
                {
                    radiusKm: 25,
                    offerings: extras.offeringsByProvider.get(String(provider._id)) || [],
                    extraServiceLocations: extras.serviceLocationsByProvider.get(String(provider._id)) || [],
                    activeProfessionIds: profCtx.hasProfessionSystem ? profCtx.activeProfessionIds : null,
                    requireProfessionMapping: profCtx.hasProfessionSystem,
                }
            );
            if (!eligCheck.eligible) {
                return res.status(409).json({
                    code: 'PROVIDER_NOT_ELIGIBLE',
                    reasons: eligCheck.reasons,
                    message: 'This provider is not currently eligible or available for this service in your location.',
                });
            }
        }

        const quote = computeHourlyBookingQuote({
            hourlyRateInPaise: offering.hourlyRateInPaise,
            durationMinutes,
            minimumBookingMinutes: offering.minimumBookingMinutes,
            maximumBookingMinutes: offering.maximumBookingMinutes,
            bookingIncrementMinutes: offering.bookingIncrementMinutes,
        });
        if (quote.error) {
            return res.status(quote.statusCode || 400).json({ message: quote.error, code: quote.code });
        }

        const publishedRules = await getPublishedBillingRules();
        const hourlyBilling = calculateBillingQuote(
            {
                catalogSubtotalPaise: quote.subtotalPaise,
                discountPaise: 0,
                paymentMethod: paymentMethod || 'cash_on_delivery',
                bookingMode: 'HOURLY_PROVIDER',
                context: {
                    categoryId: String(offering.categoryId || ''),
                    serviceId: String(offering.serviceGroupId || ''),
                    city: addrCity || 'Lucknow',
                    pincode: addrPin || '',
                },
            },
            publishedRules
        );
        quote.platformFeePaise = hourlyBilling.customerFeesPaise;
        quote.taxPaise = hourlyBilling.customerExclusiveTaxPaise + hourlyBilling.customerFeesPaise;
        quote.tax = quote.taxPaise / 100;
        quote.taxRate = hourlyBilling.effectiveTaxRate;
        quote.totalPricePaise = hourlyBilling.customerTotalPaise;
        quote.totalPrice = quote.totalPricePaise / 100;
        quote.billingSnapshot = hourlyBilling;

        const start = new Date(scheduledStart);
        if (Number.isNaN(start.getTime()) || start.getTime() < Date.now() - 5 * 60000) {
            return res.status(400).json({ message: 'Choose a valid upcoming date and time slot.' });
        }
        const end = new Date(start.getTime() + quote.durationMinutes * 60000);

        const overlapCheck = await Booking.find({
            provider: provider._id,
            status: { $in: ['pending', 'confirmed', 'in_progress', 'revision_requested'] },
            scheduledStart: { $lt: end },
            scheduledEnd: { $gt: start },
        })
            .select('scheduledStart scheduledEnd status date durationMinutes')
            .lean();

        if (hasScheduleOverlap(overlapCheck, start, end)) {
            return res.status(409).json({
                code: 'SLOT_UNAVAILABLE',
                message: 'That time slot overlaps another booking for this provider. Choose another slot.',
            });
        }

        const startIst = getIstParts(start);
        const endIst = getIstParts(end);
        const hh = String(startIst.hour).padStart(2, '0');
        const mm = String(startIst.minute).padStart(2, '0');
        const eh = String(endIst.hour).padStart(2, '0');
        const em = String(endIst.minute).padStart(2, '0');

        const latNum = Number(address?.lat);
        const lngNum = Number(address?.lng);
        const hasCoords =
            address?.lat !== null &&
            address?.lat !== undefined &&
            address?.lng !== null &&
            address?.lng !== undefined &&
            address?.lat !== '' &&
            address?.lng !== '' &&
            Number.isFinite(latNum) &&
            Number.isFinite(lngNum) &&
            (Math.abs(latNum) > 0.0001 || Math.abs(lngNum) > 0.0001);
        const sanitizedAddress = {
            street: String(address?.street || '').trim(),
            locality: String(address?.locality || '').trim(),
            city: addrCity || DEFAULT_LAUNCH_CITY.city,
            state: String(address?.state || DEFAULT_LAUNCH_CITY.state).trim() || DEFAULT_LAUNCH_CITY.state,
            zipCode: addrPin,
            pincode: addrPin,
            googleMapLink: String(address?.googleMapLink || '').trim(),
            ...(hasCoords ? { lat: latNum, lng: lngNum } : {}),
        };
        const sanitizedPhone = customerPhone
            ? formatIndianPhoneE164(customerPhone) || String(customerPhone).trim()
            : '';

        const created = await saveBookingWithUniqueIds(
            {
                bookingMode: 'HOURLY_PROVIDER',
                user: req.user._id,
                customerId: req.user._id,
                provider: provider._id,
                notifiedProviders: [provider._id],
                providerOfferingId: offering._id,
                service: offering.serviceGroupId || null,
                serviceTitleSnapshot: offering.title,
                variantTitleSnapshot: `${quote.hours} hr hourly booking`,
                hourlyRateInPaise: quote.hourlyRateInPaise,
                durationMinutes: quote.durationMinutes,
                scheduledStart: start,
                scheduledEnd: end,
                date: start,
                timeSlot: `${hh}:${mm} - ${eh}:${em}`,
                address: sanitizedAddress,
                customerName: String(customerName || '').trim(),
                customerPhone: sanitizedPhone,
                notes: String(req.body?.notes || '').trim().slice(0, FIELD_LIMITS.CUSTOMER_NOTES_MAX),
                subtotal: quote.subtotal,
                subtotalPaise: quote.subtotalPaise,
                platformFeePaise: quote.platformFeePaise,
                tax: quote.tax,
                taxPaise: quote.taxPaise,
                taxRate: quote.taxRate,
                billingSnapshot: quote.billingSnapshot || null,
                totalPrice: quote.totalPrice,
                totalPricePaise: quote.totalPricePaise,
                currency: 'INR',
                totalUnits: quote.hours,
                items: offering.serviceGroupId
                    ? [
                          {
                              service: offering.serviceGroupId,
                              categoryId: String(offering.categoryId),
                              serviceGroupId: String(offering.serviceGroupId),
                              subServiceId: offering.subServiceId || '',
                              serviceTitle: offering.title,
                              variantId: offering.variantId || 'hourly',
                              variantName: `${quote.hours} hr @ ₹${quote.hourlyRate}/hr`,
                              unitPrice: quote.hourlyRate,
                              unitPricePaise: quote.hourlyRateInPaise,
                              quantity: Math.max(1, Math.round(quote.hours)),
                              lineTotal: quote.subtotal,
                              lineTotalPaise: quote.subtotalPaise,
                              currency: 'INR',
                              duration: `${quote.durationMinutes} min`,
                          },
                      ]
                    : [],
                paymentMethod: paymentMethod || 'cash_on_delivery',
                status: 'pending',
                ...(cleanKey ? { idempotencyKey: cleanKey } : {}),
            },
            Booking
        );

        const providerEst = computeProviderEarnings({
            bookingMode: 'HOURLY_PROVIDER',
            status: 'pending',
            billingSnapshot: quote.billingSnapshot,
            subtotalPaise: quote.subtotalPaise,
            taxPaise: quote.taxPaise,
            platformFeePaise: quote.platformFeePaise,
            totalPricePaise: quote.totalPricePaise,
            currency: 'INR',
        });

        // Notify ONLY the selected provider (PROVIDER app only, never unrelated providers)
        await dispatchNotification({
            io: req.io,
            recipientId: provider._id,
            senderId: req.user._id,
            appType: 'PROVIDER',
            type: 'booking_request',
            title: 'Direct hourly booking request',
            message: `${offering.title} requested for ${quote.hours} hr (Est. earnings ₹${providerEst.amount}).`,
            pushTitle: 'New hourly booking request',
            pushBody: `${offering.title} (${quote.hours} hr). Tap to review and respond.`,
            link: `/provider-app/jobs/${created._id}`,
            tag: `req-${created._id}`,
            eventId: `hourly-req-${created._id}`,
            relatedEntityId: String(created._id),
            relatedEntityType: 'booking',
        });

        if (req.io) {
            const room = String(provider._id);
            req.io.to(room).emit('bookingUpdate', { type: 'new_hourly_booking', bookingId: String(created._id) });
        }

        const serializedHourly = serializeBooking(created);
        if (req.io) {
            req.io.to(String(req.user._id)).emit('bookingUpdate', serializedHourly);
        }
        res.status(201).json(serializedHourly);
    } catch (error) {
        if (error?.code === 11000 && req.body?.idempotencyKey) {
            const existing = await Booking.findOne({
                user: req.user._id,
                idempotencyKey: String(req.body.idempotencyKey).trim(),
            });
            if (existing) return res.status(200).json(existing);
        }
        if (isActiveSlotDuplicateError(error)) {
            const active = await findCustomerActiveBooking(req.user._id);
            return res.status(409).json(buildActiveBookingConflictPayload(active));
        }
        if (error?.code === 'BILLING_CONFIG_MISSING') {
            return res.status(error.statusCode || 503).json({
                code: error.code,
                message: error.message,
            });
        }
        console.error('createHourlyBooking error:', error.message);
        res.status(500).json({ message: 'Unable to submit hourly booking request.' });
    }
};

// @desc    Assigned provider accepts an hourly booking atomically
// @route   POST /api/provider-bookings/:id/accept
// @access  Private/Provider
export const acceptHourlyBooking = async (req, res) => {
    try {
        if (!isValidObjectId(req.params.id)) {
            return res.status(400).json({ message: 'Invalid booking ID.' });
        }
        const pending = await Booking.findOne({
            _id: req.params.id,
            bookingMode: 'HOURLY_PROVIDER',
            provider: req.user._id,
            status: 'pending',
        }).lean();
        if (!pending) {
            return res.status(409).json({ message: 'Booking not found or already processed.' });
        }
        if (isOfferExpired(pending)) {
            await expireAndCleanupOffers({ io: req.io, singleBookingId: pending._id }).catch(() => {});
            return res.status(409).json({
                code: 'OFFER_EXPIRED',
                message: 'This hourly request has expired and can no longer be accepted.',
            });
        }

        // Server-side outstanding due acceptance gate (blocks ACCEPTANCE ONLY)
        const settlementGate = await assertProviderCanAcceptNewBooking(req.user._id);
        if (!settlementGate.allowed) {
            return res.status(settlementGate.statusCode).json({
                success: false,
                ...settlementGate,
            });
        }

        if (pending.scheduledStart && pending.scheduledEnd) {
            const conflicts = await Booking.find({
                _id: { $ne: pending._id },
                provider: req.user._id,
                status: { $in: ['confirmed', 'in_progress', 'revision_requested'] },
                scheduledStart: { $lt: pending.scheduledEnd },
                scheduledEnd: { $gt: pending.scheduledStart },
            }).lean();
            if (hasScheduleOverlap(conflicts, pending.scheduledStart, pending.scheduledEnd)) {
                return res.status(409).json({ message: 'You already have a confirmed booking overlapping this time slot.' });
            }
        }

        // Revalidate live provider profession, skill & coverage eligibility before confirming hourly booking
        if (pending.service || (Array.isArray(pending.items) && pending.items.length > 0)) {
            const hourlyItems =
                Array.isArray(pending.items) && pending.items.length > 0
                    ? pending.items
                    : [{ service: pending.service, variantId: 'base' }];
            const [provDoc, extras, liveSrvMap, profCtx] = await Promise.all([
                User.findById(req.user._id).select(PROVIDER_MATCH_SELECT).lean(),
                hydrateProviderEligibilityExtras([req.user._id]),
                hydrateServicesForItems(hourlyItems, new Map()),
                loadActiveProfessionContext(),
            ]);
            const acceptCheck = evaluateProviderEligibility(
                provDoc,
                { ...pending, items: hourlyItems },
                liveSrvMap,
                {
                    radiusKm: 25,
                    offerings: extras.offeringsByProvider.get(String(req.user._id)) || [],
                    extraServiceLocations: extras.serviceLocationsByProvider.get(String(req.user._id)) || [],
                    activeProfessionIds: profCtx.hasProfessionSystem ? profCtx.activeProfessionIds : null,
                    requireProfessionMapping: profCtx.hasProfessionSystem,
                }
            );
            if (!acceptCheck.eligible) {
                return res.status(403).json({
                    code: 'PROVIDER_NOT_ELIGIBLE',
                    reasons: acceptCheck.reasons,
                    message: formatEligibilityReasons(
                        acceptCheck.reasons,
                        'You are no longer eligible to accept this booking.'
                    ),
                });
            }
            const snap = buildProfessionSnapshots(
                acceptCheck.matchedProfessionIds || [],
                profCtx.professionMap
            )[0] || null;
            if (snap) {
                pending._matchedProfessionSnap = snap;
            }
        }

        const now = new Date();
        const updated = await Booking.findOneAndUpdate(
            {
                _id: pending._id,
                provider: req.user._id,
                status: 'pending',
                ...buildActiveOfferWindowClause(now),
            },
            {
                $set: {
                    status: 'confirmed',
                    acceptedAt: now,
                    ...(pending._matchedProfessionSnap
                        ? { assignedProfessionSnapshot: pending._matchedProfessionSnap }
                        : {}),
                    serviceOtpAttempts: 0,
                    serviceOtpConsumedAt: null,
                },
                $push: {
                    statusHistory: {
                        status: 'confirmed',
                        at: now,
                        note: 'Provider accepted hourly booking',
                    },
                },
            },
            { returnDocument: 'after' }
        )
            .populate('user', 'name fullName email phone')
            .populate('provider', 'name fullName email phone');

        if (!updated) {
            const latest = await Booking.findById(pending._id)
                .select('status searchExpiresAt expiredAt')
                .lean();
            if (latest && latest.status === 'pending' && isOfferExpired(latest)) {
                await expireAndCleanupOffers({ io: req.io, singleBookingId: pending._id }).catch(() => {});
                return res.status(409).json({
                    code: 'OFFER_EXPIRED',
                    message: 'This hourly request has expired and can no longer be accepted.',
                });
            }
            return res.status(409).json({ message: 'Booking was already accepted or cancelled.' });
        }

        await cleanupStaleBookingRequestNotifications({
            bookingId: updated._id,
            providerIds: [req.user._id],
            io: req.io,
        });

        await ensureBookingChannel(updated._id, { bestEffort: true });

        await dispatchNotification({
            io: req.io,
            recipientId: updated.user._id || updated.user,
            senderId: req.user._id,
            appType: 'CUSTOMER',
            type: 'booking_accepted',
            title: 'Hourly booking confirmed',
            message: `${req.user.name} accepted your request for ${updated.serviceTitleSnapshot}. Share your Service Start PIN when they arrive.`,
            pushTitle: 'Provider accepted your booking',
            pushBody: 'Open SkillNear to view your confirmed hourly booking.',
            link: '/bookings',
            tag: `booking-${updated._id}`,
            eventId: `hourly-accept-${updated._id}`,
            relatedEntityId: String(updated._id),
            relatedEntityType: 'booking',
        });

        const acceptedProviderLocation = await persistAndResolveAcceptLocation({
            UserModel: User,
            providerId: req.user._id,
            incomingLocation: req.body?.providerLocation || null,
        });

        if (req.io) {
            const customerUserId = updated.user._id || updated.user;
            const room = String(customerUserId);
            const customerPin = (await ensureUserServiceOtp(User, customerUserId).catch(() => ({ otp: '' }))).otp || '';
            const customerPayload = {
                ...serializeBooking(updated),
                matchState: 'ACCEPTED',
                ...(customerPin ? { serviceStartOtp: customerPin } : {}),
                providerLocation: acceptedProviderLocation,
            };
            req.io.to(room).emit('bookingAccepted', customerPayload);
            req.io.to(room).emit('bookingUpdate', customerPayload);
        }

        res.json(serializeBookingForProviderRequest(updated, { isRedacted: false }));
    } catch {
        res.status(500).json({ message: 'Could not accept hourly booking.' });
    }
};

// @desc    Assigned provider rejects an hourly booking & returns alternative suggestions (no auto-rebook)
// @route   POST /api/provider-bookings/:id/reject
// @access  Private/Provider
export const rejectHourlyBooking = async (req, res) => {
    try {
        if (!isValidObjectId(req.params.id)) {
            return res.status(400).json({ message: 'Invalid booking ID.' });
        }
        const reason = String(req.body?.reason || '').trim().slice(0, 240);
        const now = new Date();

        const updated = await Booking.findOneAndUpdate(
            { _id: req.params.id, bookingMode: 'HOURLY_PROVIDER', provider: req.user._id, status: 'pending' },
            {
                $set: { status: 'cancelled', cancelledAt: now, rejectionReason: reason },
                $push: {
                    statusHistory: {
                        status: 'cancelled',
                        at: now,
                        note: reason ? `Provider rejected hourly booking: ${reason}` : 'Provider rejected hourly booking',
                    },
                },
            },
            { new: true }
        );
        if (!updated) {
            return res.status(404).json({ message: 'Pending hourly booking not found.' });
        }

        await revokeBookingChatAccess(updated._id, { cancelled: true });
        await cleanupStaleBookingRequestNotifications({
            bookingId: updated._id,
            providerIds: [req.user._id],
            io: req.io,
        });

        await dispatchNotification({
            io: req.io,
            recipientId: updated.user,
            senderId: req.user._id,
            appType: 'CUSTOMER',
            type: 'booking_rejected',
            title: 'Booking request declined',
            message: `${req.user.name} could not accept ${updated.serviceTitleSnapshot}.${reason ? ` Reason: ${reason}` : ''} Browse alternative professionals in your area.`,
            pushTitle: 'Booking request declined',
            pushBody: 'Open SkillNear to choose another available professional.',
            link: '/providers',
            tag: `booking-${updated._id}`,
            eventId: `hourly-reject-${updated._id}`,
            relatedEntityId: String(updated._id),
            relatedEntityType: 'booking',
        });

        if (req.io) {
            const room = String(updated.user);
            req.io.to(room).emit('bookingUpdate', updated);
        }

        res.json(serializeBookingForProviderRequest(updated, { isRedacted: true }));
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Provider: list own hourly offerings
// @route   GET /api/provider/offerings
// @access  Private/Provider
export const getMyOfferings = async (req, res) => {
    try {
        const offerings = await ProviderOffering.find({ providerId: req.user._id })
            .populate('categoryId', 'name slug image isActive')
            .populate('serviceGroupId', 'title slug')
            .sort({ createdAt: -1 })
            .lean();
        res.json({
            offerings: offerings.map((o) => ({
                ...o,
                hourlyRate: o.hourlyRateInPaise / 100,
            })),
        });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Provider: create own hourly offering linked to valid catalog category
// @route   POST /api/provider/offerings
// @access  Private/Provider
export const createMyOffering = async (req, res) => {
    try {
        const { data, errors, isValid } = validateHourlyOfferingInput(req.body, { partial: false });
        if (!isValid) {
            return res.status(400).json({ message: Object.values(errors)[0], errors });
        }
        const category = await Category.findOne({ _id: data.categoryId, isActive: true }).lean();
        if (!category) {
            return res.status(400).json({ code: 'INVALID_CATEGORY', message: 'Selected category does not exist or is inactive.' });
        }

        if (!data.serviceGroupId) {
            return res.status(400).json({
                code: 'INVALID_SERVICE',
                message: 'Select a valid service from the catalog.',
            });
        }

        const srv = await Service.findOne({
            _id: data.serviceGroupId,
            isActive: { $ne: false },
            isApproved: { $ne: false },
        }).lean();
        if (!srv) {
            return res.status(400).json({
                code: 'INVALID_SERVICE',
                message: 'Selected service does not exist in the catalog or is unavailable.',
            });
        }

        const resolved = resolveCatalogOfferingSelection(
            {
                categoryId: data.categoryId,
                serviceGroupId: data.serviceGroupId,
                subServiceId: data.subServiceId,
                variantId: data.variantId,
            },
            {
                categories: [category],
                services: [srv],
                allowParentGroupBase: false,
                allowLegacyPlans: false,
                matchCompositeVariantKey: false,
            }
        );
        if (!resolved.valid) {
            return res.status(400).json({
                code: resolved.code || 'INVALID_OFFERING',
                message: resolved.error,
            });
        }

        const offering = await ProviderOffering.create({
            ...data,
            categoryId: resolved.category._id,
            serviceGroupId: resolved.service._id,
            subServiceId: resolved.subServiceId,
            variantId: resolved.variantId,
            title: resolved.canonicalTitle,
            providerId: req.user._id,
        });
        const populated = await ProviderOffering.findById(offering._id)
            .populate('categoryId', 'name slug image isActive')
            .populate('serviceGroupId', 'title slug')
            .lean();

        res.status(201).json({ offering: { ...populated, hourlyRate: populated.hourlyRateInPaise / 100 } });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Provider: update own hourly offering
// @route   PUT /api/provider/offerings/:id
// @access  Private/Provider
export const updateMyOffering = async (req, res) => {
    try {
        if (!isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid offering ID.' });
        const offering = await ProviderOffering.findOne({ _id: req.params.id, providerId: req.user._id });
        if (!offering) return res.status(404).json({ message: 'Offering not found.' });

        const { data, errors, isValid } = validateHourlyOfferingInput(req.body, { partial: true });
        if (!isValid) {
            return res.status(400).json({ message: Object.values(errors)[0], errors });
        }

        const touchesCatalogRef =
            req.body?.categoryId !== undefined ||
            req.body?.serviceGroupId !== undefined ||
            req.body?.subServiceId !== undefined ||
            req.body?.variantId !== undefined;

        if (touchesCatalogRef) {
            const nextCatId = data.categoryId ?? String(offering.categoryId || '');
            const nextSrvId =
                data.serviceGroupId !== undefined
                    ? String(data.serviceGroupId || '')
                    : String(offering.serviceGroupId || '');
            const nextSubId =
                data.subServiceId !== undefined ? data.subServiceId : String(offering.subServiceId || '');
            const nextVarId =
                data.variantId !== undefined ? data.variantId : String(offering.variantId || '');

            if (!isValidObjectId(nextCatId) || !isValidObjectId(nextSrvId)) {
                return res.status(400).json({
                    code: 'INVALID_SERVICE',
                    message: 'Select a valid category and service from the catalog.',
                });
            }

            const [category, srv] = await Promise.all([
                Category.findOne({ _id: nextCatId, isActive: true }).lean(),
                Service.findOne({
                    _id: nextSrvId,
                    isActive: { $ne: false },
                    isApproved: { $ne: false },
                }).lean(),
            ]);

            if (!category) {
                return res.status(400).json({
                    code: 'INVALID_CATEGORY',
                    message: 'Selected category does not exist or is inactive.',
                });
            }
            if (!srv) {
                return res.status(400).json({
                    code: 'INVALID_SERVICE',
                    message: 'Selected service does not exist in the catalog or is unavailable.',
                });
            }

            const resolved = resolveCatalogOfferingSelection(
                {
                    categoryId: nextCatId,
                    serviceGroupId: nextSrvId,
                    subServiceId: nextSubId,
                    variantId: nextVarId,
                },
                {
                    categories: [category],
                    services: [srv],
                    allowParentGroupBase: false,
                    allowLegacyPlans: false,
                    matchCompositeVariantKey: false,
                }
            );
            if (!resolved.valid) {
                return res.status(400).json({
                    code: resolved.code || 'INVALID_OFFERING',
                    message: resolved.error,
                });
            }

            data.categoryId = resolved.category._id;
            data.serviceGroupId = resolved.service._id;
            data.subServiceId = resolved.subServiceId;
            data.variantId = resolved.variantId;
            data.title = resolved.canonicalTitle;
        } else if (data.title !== undefined) {
            delete data.title;
        }

        Object.assign(offering, data);
        await offering.save();

        const populated = await ProviderOffering.findById(offering._id)
            .populate('categoryId', 'name slug image isActive')
            .populate('serviceGroupId', 'title slug')
            .lean();
        res.json({ offering: { ...populated, hourlyRate: populated.hourlyRateInPaise / 100 } });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Provider: deactivate/remove own hourly offering
// @route   DELETE /api/provider/offerings/:id
// @access  Private/Provider
export const deleteMyOffering = async (req, res) => {
    try {
        if (!isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid offering ID.' });
        const offering = await ProviderOffering.findOne({ _id: req.params.id, providerId: req.user._id });
        if (!offering) return res.status(404).json({ message: 'Offering not found.' });
        offering.isActive = false;
        await offering.save();
        res.json({ message: 'Offering deactivated.' });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Provider: update marketplace schedule, booking modes, skills & service areas
// @route   PUT /api/provider/settings
// @access  Private/Provider
export const updateMyProviderSettings = async (req, res) => {
    try {
        const user = await User.findById(req.user._id);
        if (!user) return res.status(404).json({ message: 'User not found.' });

        const pd = user.providerDetails?.toObject?.() || user.providerDetails || {};
        const updates = {};

        if (Array.isArray(req.body.enabledBookingModes)) {
            const validModes = req.body.enabledBookingModes.filter((m) =>
                ['FIXED_PRICE', 'HOURLY_PROVIDER'].includes(m)
            );
            updates.enabledBookingModes = [...new Set(validModes)];
        }
        if (typeof req.body.profileVisible === 'boolean') updates.profileVisible = req.body.profileVisible;
        if (typeof req.body.availability === 'boolean') updates.availability = req.body.availability;
        if (Number.isFinite(Number(req.body.experienceYears))) {
            updates.experienceYears = Math.min(Math.max(0, Math.trunc(Number(req.body.experienceYears))), 60);
        }
        if (Array.isArray(req.body.skills)) {
            updates.skills = req.body.skills.map((s) => String(s || '').trim()).filter(Boolean).slice(0, 20);
        }
        if (Array.isArray(req.body.supportedPincodes)) {
            updates.supportedPincodes = req.body.supportedPincodes
                .map((p) => String(p || '').replace(/\D/g, '').slice(0, 6))
                .filter((p) => p.length === 6)
                .slice(0, 40);
        }
        if (Array.isArray(req.body.serviceAreas)) {
            updates.serviceAreas = req.body.serviceAreas.map((a) => String(a || '').trim()).filter(Boolean).slice(0, 25);
        }
        if (Array.isArray(req.body.weeklySchedule)) {
            updates.weeklySchedule = req.body.weeklySchedule
                .filter((d) => Number.isInteger(Number(d.dayOfWeek)) && Number(d.dayOfWeek) >= 0 && Number(d.dayOfWeek) <= 6)
                .map((d) => ({
                    dayOfWeek: Number(d.dayOfWeek),
                    isAvailable: Boolean(d.isAvailable),
                    startHour: String(d.startHour || '09:00').slice(0, 5),
                    endHour: String(d.endHour || '19:00').slice(0, 5),
                }));
        }

        user.providerDetails = { ...pd, ...updates };
        user.markModified('providerDetails');
        await user.save();

        res.json({ providerDetails: user.providerDetails });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Provider PWA: real-time partner dashboard summary (redacts unassigned PII)
// @route   GET /api/provider/dashboard-summary
// @access  Private/Provider
export const getProviderAppSummary = async (req, res) => {
    try {
        const providerId = req.user._id;
        const now = new Date();
        const { start: todayStart } = getIstDayBoundsUtc(getIstDateKey(now));

        const activeWindow = buildActiveOfferWindowClause(now);
        const [provDoc, extras, profCtx, bookings, withdrawals] = await Promise.all([
            User.findById(providerId)
                .select(
                    `${PROVIDER_MATCH_SELECT} avatar profileImage email phone`
                )
                .lean(),
            hydrateProviderEligibilityExtras([providerId]),
            loadActiveProfessionContext(),
            Booking.find({
                isArchived: { $ne: true },
                $or: [
                    { provider: providerId },
                    {
                        bookingMode: { $ne: 'HOURLY_PROVIDER' },
                        status: 'pending',
                        expiredAt: null,
                        notifiedProviders: providerId,
                        declinedProviders: { $ne: providerId },
                        ...activeWindow,
                    },
                ],
            })
                .populate({
                    path: 'service',
                    select: 'title category categoryId price images isConsultation',
                    populate: { path: 'categoryId', select: 'name slug image' },
                })
                .populate({
                    path: 'items.service',
                    select: 'title category categoryId isConsultation',
                    populate: { path: 'categoryId', select: 'name slug' },
                })
                .populate('user', 'name avatar phone')
                .sort({ createdAt: -1 }),
            Withdrawal.find({ user: providerId }).select('amount amountPaise status').lean(),
        ]);

        const pLng = Number(provDoc?.geoCoordinates?.coordinates?.[0]);
        const pLat = Number(provDoc?.geoCoordinates?.coordinates?.[1]);
        const providerCoords =
            Number.isFinite(pLat) && Number.isFinite(pLng) && (pLat !== 0 || pLng !== 0)
                ? { lat: pLat, lng: pLng }
                : null;

        const pendingDashboardItems = bookings.flatMap((b) =>
            b.status === 'pending' && b.bookingMode !== 'HOURLY_PROVIDER' && Array.isArray(b.items)
                ? b.items
                : []
        );
        const liveDashboardServices = await hydrateServicesForItems(
            pendingDashboardItems,
            new Map()
        );
        const dashboardEligibilityOpts = {
            radiusKm: 25,
            offerings: extras.offeringsByProvider.get(String(providerId)) || [],
            extraServiceLocations: extras.serviceLocationsByProvider.get(String(providerId)) || [],
            activeProfessionIds: profCtx.hasProfessionSystem ? profCtx.activeProfessionIds : null,
            requireProfessionMapping: profCtx.hasProfessionSystem,
        };

        // Apply the exact same live-catalog strict eligibility gate used by matching, listing & acceptance
        const authorized = bookings.filter((b) => {
            if (b.status === 'pending' && b.bookingMode !== 'HOURLY_PROVIDER') {
                return isProviderEligibleForBooking(
                    provDoc,
                    b,
                    liveDashboardServices,
                    dashboardEligibilityOpts
                );
            }
            return true;
        });

        const sanitized = authorized.map((b) =>
            serializeBookingForProviderRequest(sanitizeBookingForProvider(b, providerCoords))
        );

        const incomingRequests = sanitized.filter(
            (b) => b.status === 'pending' && !isOfferExpired(b, now.getTime())
        );
        const activeJobs = sanitized.filter(
            (b) =>
                String(b.provider?._id || b.provider) === String(providerId) &&
                ['in_progress', 'revision_requested'].includes(b.status)
        );
        const upcomingBookings = sanitized.filter(
            (b) =>
                String(b.provider?._id || b.provider) === String(providerId) &&
                b.status === 'confirmed'
        );
        const completedBookings = sanitized.filter(
            (b) =>
                String(b.provider?._id || b.provider) === String(providerId) &&
                ['completed', 'delivered'].includes(b.status)
        );
        const completedTodayList = completedBookings.filter((b) => {
            const d = new Date(b.completedAt || b.updatedAt || b.createdAt);
            return d >= todayStart;
        });

        const todayEarnings = Math.round(
            completedTodayList.reduce((sum, b) => sum + Number(b.providerEarnings?.amountPaise || 0), 0)
        ) / 100;
        const lifetimeEarnings = Math.round(
            completedBookings
                .filter((b) => b.paymentStatus === 'paid')
                .reduce((sum, b) => sum + Number(b.providerEarnings?.amountPaise || 0), 0)
        ) / 100;
        const withdrawableEarned = Math.round(
            bookings
                .filter(
                    (b) =>
                        String(b.provider) === String(providerId) &&
                        b.paymentStatus === 'paid' &&
                        b.paymentMode !== 'Cash' &&
                        b.paymentMethod !== 'cash_on_delivery'
                )
                .reduce((sum, b) => sum + computeProviderEarnings(b).amountPaise, 0)
        ) / 100;
        const withdrawnAmount = withdrawals
            .filter((w) => ['paid', 'successful'].includes(w.status))
            .reduce((sum, w) => sum + Number(w.amount || 0), 0);
        const pendingWithdrawnAmount = withdrawals
            .filter((w) => ['pending', 'approved', 'processing'].includes(w.status))
            .reduce((sum, w) => sum + Number(w.amount || 0), 0);

        res.json({
            provider: {
                _id: provDoc._id,
                name: provDoc.fullName || provDoc.name,
                avatar: provDoc.profileImage || provDoc.avatar || '',
                availability: provDoc.providerDetails?.availability !== false,
                isApproved: Boolean(provDoc.providerDetails?.isApproved),
                verificationStatus: provDoc.providerDetails?.verificationStatus || 'verified',
                serviceAreas: provDoc.providerDetails?.serviceAreas || [],
                supportedPincodes: provDoc.providerDetails?.supportedPincodes || [],
            },
            summary: {
                todayEarnings: Math.round(todayEarnings * 100) / 100,
                completedToday: completedTodayList.length,
                pendingRequests: incomingRequests.length,
                activeJobsCount: activeJobs.length,
                upcomingCount: upcomingBookings.length,
                lifetimeEarnings: Math.round(lifetimeEarnings * 100) / 100,
                availableBalance: Math.max(
                    0,
                    Math.round((withdrawableEarned - withdrawnAmount - pendingWithdrawnAmount) * 100) / 100
                ),
            },
            activeJob: activeJobs[0] || upcomingBookings[0] || null,
            incomingRequests: incomingRequests.slice(0, 10),
            upcomingBookings: upcomingBookings.slice(0, 10),
        });
    } catch (error) {
        console.error('getProviderAppSummary error:', error.message);
        res.status(500).json({ message: 'Unable to load provider summary.' });
    }
};

// @desc    Admin: list all provider hourly offerings for moderation
// @route   GET /api/admin/provider-offerings
// @access  Private/Admin
export const listAdminProviderOfferings = async (req, res) => {
    try {
        const offerings = await ProviderOffering.find({})
            .populate('providerId', 'name email providerDetails.isApproved providerDetails.verificationStatus')
            .populate('categoryId', 'name slug')
            .sort({ createdAt: -1 })
            .lean();
        res.json({
            offerings: offerings.map((o) => ({
                ...o,
                hourlyRate: o.hourlyRateInPaise / 100,
            })),
        });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Admin: moderate (hide/show) a provider hourly offering without deleting history
// @route   PUT /api/admin/provider-offerings/:id/status
// @access  Private/Admin
export const updateAdminOfferingStatus = async (req, res) => {
    try {
        if (!isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid offering ID.' });
        const offering = await ProviderOffering.findById(req.params.id);
        if (!offering) return res.status(404).json({ message: 'Offering not found.' });
        if (typeof req.body.isActive === 'boolean') offering.isActive = req.body.isActive;
        if (typeof req.body.isModeratedHidden === 'boolean') offering.isModeratedHidden = req.body.isModeratedHidden;
        await offering.save();
        res.json({ offering });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Admin: list providers with verification & booking modes
// @route   GET /api/admin/providers
// @access  Private/Admin
export const listAdminProviders = async (req, res) => {
    try {
        const providers = await User.find({ role: 'provider' })
            .select('name email phone avatar address providerDetails isBanned isActive createdAt')
            .sort({ createdAt: -1 })
            .lean();
        res.json({ providers });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Admin: update provider approval, verification status & allowed booking modes
// @route   PUT /api/admin/providers/:id/verification
// @access  Private/Admin
export const updateAdminProviderVerification = async (req, res) => {
    try {
        if (!isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid provider ID.' });
        const user = await User.findOne({ _id: req.params.id, role: 'provider' });
        if (!user) return res.status(404).json({ message: 'Provider not found.' });

        const pd = user.providerDetails?.toObject?.() || user.providerDetails || {};
        if (typeof req.body.isApproved === 'boolean') pd.isApproved = req.body.isApproved;
        if (['unsubmitted', 'pending', 'verified', 'rejected'].includes(req.body.verificationStatus)) {
            pd.verificationStatus = req.body.verificationStatus;
        }
        if (typeof req.body.profileVisible === 'boolean') pd.profileVisible = req.body.profileVisible;
        if (Array.isArray(req.body.enabledBookingModes)) {
            pd.enabledBookingModes = req.body.enabledBookingModes.filter((m) =>
                ['FIXED_PRICE', 'HOURLY_PROVIDER'].includes(m)
            );
        }

        user.providerDetails = pd;
        user.markModified('providerDetails');
        await user.save();

        if (pd.isApproved === false || pd.verificationStatus === 'rejected') {
            await detachUserSubscriptions({ userId: user._id, appType: 'PROVIDER' });
        }

        res.json({ provider: { _id: user._id, name: user.name, providerDetails: user.providerDetails } });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Admin: list all provider category approval requests (pending first)
// @route   GET /api/admin/category-requests
// @access  Private/Admin
export const listAdminCategoryRequests = async (req, res) => {
    try {
        const [providers, categories] = await Promise.all([
            User.find({
                role: 'provider',
                'providerDetails.categoryRequests.0': { $exists: true },
            })
                .select('name email avatar address providerDetails.categoryRequests providerDetails.isApproved')
                .lean(),
            Category.find({}).select('_id slug name image').lean(),
        ]);

        const catBySlug = new Map(categories.map((c) => [String(c.slug || '').toLowerCase(), c]));
        const items = [];

        for (const p of providers) {
            for (const reqDoc of p.providerDetails?.categoryRequests || []) {
                const slug = String(reqDoc.categorySlug || '').toLowerCase();
                const cat = catBySlug.get(slug);
                items.push({
                    providerId: String(p._id),
                    providerName: p.name,
                    providerEmail: p.email,
                    providerAvatar: p.avatar || '',
                    city: p.address?.city || 'Lucknow',
                    categorySlug: slug,
                    categoryName: reqDoc.categoryName || cat?.name || slug,
                    categoryImage: cat?.image || '',
                    selectedServicesCount: (reqDoc.selectedServices || []).length,
                    selectedOptions: (reqDoc.selectedOptions || []).map((o) => ({
                        variantId: o.variantId,
                        variantName: o.variantName,
                    })),
                    status: reqDoc.status || 'pending',
                    rejectionReason: reqDoc.rejectionReason || '',
                    requestedAt: reqDoc.requestedAt || null,
                    reviewedAt: reqDoc.reviewedAt || null,
                });
            }
        }

        const rank = { pending: 0, rejected: 1, approved: 2 };
        items.sort((a, b) => {
            const diff = (rank[a.status] ?? 9) - (rank[b.status] ?? 9);
            if (diff !== 0) return diff;
            return new Date(b.requestedAt || 0) - new Date(a.requestedAt || 0);
        });

        res.json({ requests: items });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Admin: approve or reject a provider's category request
// @route   PUT /api/admin/category-requests/:providerId/:categorySlug
// @access  Private/Admin
export const reviewAdminCategoryRequest = async (req, res) => {
    try {
        const { providerId, categorySlug } = req.params;
        const action = String(req.body?.action || '').trim();
        const rejectionReason = String(req.body?.rejectionReason || '').trim().slice(0, 240);

        if (!isValidObjectId(providerId) || !['approve', 'reject'].includes(action)) {
            return res.status(400).json({ message: 'Valid provider ID and action (approve/reject) required.' });
        }

        const user = await User.findOne({ _id: providerId, role: 'provider' });
        if (!user) return res.status(404).json({ message: 'Provider not found.' });

        const slug = String(categorySlug || '').trim().toLowerCase();
        const pd = user.providerDetails?.toObject?.() || user.providerDetails || {};
        const requests = Array.isArray(pd.categoryRequests) ? [...pd.categoryRequests] : [];
        const idx = requests.findIndex((r) => String(r.categorySlug || '').toLowerCase() === slug);
        if (idx === -1) {
            return res.status(404).json({ message: 'Category request not found.' });
        }

        const targetReq = requests[idx];
        const cat = await Category.findOne({ slug }).lean();
        const catServices = cat
            ? await Service.find({ categoryId: cat._id }).select('_id').lean()
            : [];
        const catServiceIds = new Set(catServices.map((s) => String(s._id)));

        let liveCats = (pd.selectedCategories || []).filter(
            (c) => String(c || '').toLowerCase() !== slug
        );
        let liveSrvs = (pd.selectedServices || []).filter((id) => !catServiceIds.has(String(id)));
        let liveOpts = (pd.selectedOptions || []).filter((o) => !catServiceIds.has(String(o.service || '')));
        let liveConsults = Array.isArray(pd.categoryConsultations)
            ? [...pd.categoryConsultations]
            : [];

        if (action === 'approve') {
            requests[idx] = {
                ...targetReq,
                status: 'approved',
                rejectionReason: '',
                reviewedAt: new Date(),
                reviewedBy: req.user._id,
            };
            liveCats = [...new Set([...liveCats, slug])];
            liveSrvs = [...new Set([...liveSrvs.map(String), ...(targetReq.selectedServices || []).map(String)])];
            liveOpts = [...liveOpts, ...(targetReq.selectedOptions || [])];
            if (Array.isArray(targetReq.categoryConsultations)) {
                const others = liveConsults.filter(
                    (c) => String(c?.categorySlug || '').toLowerCase() !== slug
                );
                liveConsults = [...others, ...targetReq.categoryConsultations];
            }
            pd.isApproved = true;
            pd.verificationStatus = 'verified';
        } else {
            requests[idx] = {
                ...targetReq,
                status: 'rejected',
                rejectionReason,
                reviewedAt: new Date(),
                reviewedBy: req.user._id,
            };
        }

        user.providerDetails = {
            ...pd,
            selectedCategories: liveCats,
            selectedServices: liveSrvs,
            selectedOptions: liveOpts,
            categoryConsultations: liveConsults,
            categoryRequests: requests,
        };
        user.markModified('providerDetails');
        await user.save();

        await dispatchNotification({
            io: req.io,
            recipientId: user._id,
            senderId: req.user._id,
            appType: 'PROVIDER',
            type: action === 'approve' ? 'booking_accepted' : 'booking_rejected',
            title: action === 'approve' ? 'Category approved' : 'Category request rejected',
            message:
                action === 'approve'
                    ? `Your category "${targetReq.categoryName || slug}" is now verified and visible to customers.`
                    : `Your request for "${targetReq.categoryName || slug}" was rejected.${rejectionReason ? ` Reason: ${rejectionReason}` : ''}`,
            pushTitle: action === 'approve' ? 'Category approved' : 'Category request update',
            pushBody:
                action === 'approve'
                    ? `${targetReq.categoryName || slug} is now live on your profile.`
                    : `Open SkillNear Provider to review admin feedback.`,
            link: '/provider-app/account',
            eventId: `cat-review-${user._id}-${slug}-${Date.now()}`,
            relatedEntityId: slug,
            relatedEntityType: 'category',
        });

        res.json({
            message: action === 'approve' ? 'Category approved and live.' : 'Category request rejected.',
            request: requests[idx],
        });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};
