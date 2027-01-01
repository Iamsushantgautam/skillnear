import Category from '../models/Category.js';
import Service from '../models/Service.js';
import {
    buildCategoryCatalog,
    buildCategoryPayload,
    buildServiceGroupNode,
    filterServiceVisibleHierarchy,
    slugifyCategory,
    escapeRegex,
} from '../utils/catalogHelpers.js';
import {
    normalizeRequestedItems,
    computeAuthoritativeQuote,
} from '../utils/bookingPricing.js';
import {
    DEFAULT_LAUNCH_CITY,
    SUPPORTED_CITIES,
    isSupportedCity,
    isSupportedPincode,
    getLaunchLocationConfig,
} from '../config/launchCities.js';
import { isValidObjectId } from '../utils/security.js';
import {
    getPublishedBillingRules,
    calculateBillingQuote,
} from '../services/billingEngineService.js';
import {
    findCustomerActiveBooking,
    buildCartLockedConflictPayload,
} from '../services/bookingLifecycleService.js';
import { processSearchTimeouts } from '../services/searchTimeoutService.js';

const resolveCoverageFlag = (query = {}) => {
    const rawPin = String(query.pincode || '').trim();
    const rawCity = String(query.city || query.location || '').trim();

    if (rawPin && /^\d{6}$/.test(rawPin)) {
        return isSupportedPincode(rawPin);
    }
    if (rawCity && rawCity.toLowerCase() !== 'all of india') {
        return isSupportedCity(rawCity);
    }
    return true;
};

/**
 * Global catalog query: strictly excludes inactive, unapproved, soft-deleted,
 * and local shop listings. Never filters by customer city, PIN code,
 * service-level location.city, supportedLocations, coveragePincodes,
 * isCatalogManaged, or provider availability.
 */
const buildGlobalCatalogFilter = (query = {}) => {
    const filter = {
        isActive: true,
        isApproved: true,
        isDeleted: { $ne: true },
        businessType: { $ne: 'shop' },
    };
    const andClauses = [];

    if (query.subCategory && String(query.subCategory).trim()) {
        const safeSub = escapeRegex(String(query.subCategory).trim());
        filter.subCategory = { $regex: `^${safeSub}$`, $options: 'i' };
    }

    if (query.keyword && String(query.keyword).trim()) {
        const safeKw = escapeRegex(String(query.keyword).trim());
        andClauses.push({
            $or: [
                { title: { $regex: safeKw, $options: 'i' } },
                { description: { $regex: safeKw, $options: 'i' } },
                { subCategory: { $regex: safeKw, $options: 'i' } },
                { 'variants.name': { $regex: safeKw, $options: 'i' } },
                { 'subServices.title': { $regex: safeKw, $options: 'i' } },
                { 'plans.name': { $regex: safeKw, $options: 'i' } },
            ],
        });
    }

    if (andClauses.length > 0) {
        filter.$and = andClauses;
    }

    return filter;
};

const excludeDisabledCategoryServices = (services, categoryDocs) => {
    const disabledIds = new Set();
    const disabledSlugs = new Set();
    for (const cat of categoryDocs) {
        if (cat.isActive !== true) {
            disabledIds.add(String(cat._id));
            disabledSlugs.add(cat.slug || slugifyCategory(cat.name));
        }
    }
    if (disabledIds.size === 0 && disabledSlugs.size === 0) return services;
    return services.filter((srv) => {
        const catId = srv.categoryId
            ? (typeof srv.categoryId === 'object' ? String(srv.categoryId._id || '') : String(srv.categoryId))
            : '';
        if (catId && disabledIds.has(catId)) return false;
        const slug = slugifyCategory(srv.category);
        return !disabledSlugs.has(slug);
    });
};

// @desc    Return shared launch-city configuration for provider coverage & booking addresses
// @route   GET /api/catalog/locations
// @access  Public
export const getCatalogLocations = (req, res) => {
    res.json(getLaunchLocationConfig());
};

// @desc    Get all active global service categories (independent of customer location)
// @route   GET /api/catalog/categories
// @access  Public
export const getCatalogCategories = async (req, res) => {
    try {
        const filter = buildGlobalCatalogFilter(req.query);
        const coverageAvailable = resolveCoverageFlag(req.query);

        const [categoryDocs, rawServices] = await Promise.all([
            Category.find({}).sort({ displayOrder: 1, name: 1 }).lean(),
            Service.find(filter)
                .select('category categoryId subCategory businessType currency price plans variants subServices shopDetails images displayOrder isConsultation isActive isApproved isDeleted')
                .lean(),
        ]);

        const services = excludeDisabledCategoryServices(rawServices, categoryDocs)
            .map((srv) => filterServiceVisibleHierarchy(srv))
            .filter(Boolean);
        const includeEmpty =
            req.query.includeEmpty === 'true' ||
            (!req.query.keyword && !req.query.businessType);

        const categories = buildCategoryCatalog(services, categoryDocs, { includeEmpty });
        res.set('Cache-Control', 'no-store');
        res.json({
            categories,
            city: DEFAULT_LAUNCH_CITY.city,
            supportedCities: [...SUPPORTED_CITIES],
            coverageAvailable,
        });
    } catch (error) {
        console.error('getCatalogCategories error:', error.message);
        res.status(500).json({ message: 'Unable to load service categories.' });
    }
};

// @desc    Get a single active global category and all active services + sub-services + variants
// @route   GET /api/catalog/categories/:categoryId
// @access  Public
export const getCatalogCategoryById = async (req, res) => {
    try {
        const rawParam = String(req.params.categoryId || req.params.slug || '').trim();
        const targetSlug = slugifyCategory(rawParam);
        if (!rawParam || (!targetSlug && !isValidObjectId(rawParam))) {
            return res.status(400).json({
                code: 'INVALID_CATEGORY_ID',
                message: 'Invalid category identifier.',
            });
        }

        const filter = buildGlobalCatalogFilter(req.query);
        const coverageAvailable = resolveCoverageFlag(req.query);

        // Allow singular/plural slugs seamlessly (e.g. /categories/plumber <-> /categories/plumbers)
        const slugCandidates = targetSlug
            ? [...new Set([targetSlug, `${targetSlug}s`, targetSlug.endsWith('s') ? targetSlug.slice(0, -1) : targetSlug])]
            : [];

        const categoryQuery = isValidObjectId(rawParam)
            ? { $or: [{ _id: rawParam }, { slug: { $in: slugCandidates } }] }
            : { slug: { $in: slugCandidates } };

        const [categoryDoc, disabledCategories] = await Promise.all([
            Category.findOne(categoryQuery).lean(),
            Category.find({ isActive: { $ne: true } }).select('_id slug name isActive').lean(),
        ]);

        if (categoryDoc && categoryDoc.isActive !== true) {
            return res.status(404).json({
                code: 'CATEGORY_DISABLED',
                message: 'This service category is currently unavailable.',
            });
        }

        const categoryFilter = { ...filter };
        const categoryOr = [];
        if (categoryDoc?._id) {
            categoryOr.push({ categoryId: categoryDoc._id });
        }
        const nameCandidates = [
            ...(categoryDoc?.name ? [categoryDoc.name] : []),
            ...slugCandidates.map((s) => s.replace(/-/g, ' ')),
            ...slugCandidates,
        ];
        for (const cand of new Set(nameCandidates.map((n) => String(n || '').trim()).filter(Boolean))) {
            categoryOr.push({ category: { $regex: `^${escapeRegex(cand)}$`, $options: 'i' } });
        }
        if (categoryOr.length > 0) {
            categoryFilter.$and = [...(filter.$and || []), { $or: categoryOr }];
        }

        const rawServices = await Service.find(categoryFilter)
            .populate('categoryId', 'name slug isActive displayOrder')
            .populate('provider', 'name username avatar createdAt')
            .sort({ displayOrder: 1, rating: -1, createdAt: -1 })
            .lean();

        const services = excludeDisabledCategoryServices(rawServices, disabledCategories);
        const payload = buildCategoryPayload(categoryDoc?.slug || targetSlug || rawParam, services, categoryDoc);

        if (!payload) {
            return res.status(404).json({
                code: 'CATEGORY_NOT_FOUND',
                message: 'No active services found for this category.',
            });
        }

        res.set('Cache-Control', 'no-store');
        res.json({
            ...payload,
            city: DEFAULT_LAUNCH_CITY.city,
            supportedCities: [...SUPPORTED_CITIES],
            coverageAvailable,
        });
    } catch (error) {
        console.error('getCatalogCategoryById error:', error.message);
        res.status(500).json({ message: 'Unable to load options for this category.' });
    }
};

// @desc    Get one sub-service and its active bookable variants (global)
// @route   GET /api/services/:groupId/sub-services/:subServiceId
// @access  Public
export const getSubServiceById = async (req, res) => {
    try {
        const { groupId, subServiceId } = req.params;
        if (!isValidObjectId(groupId)) {
            return res.status(400).json({ code: 'INVALID_GROUP_ID', message: 'Invalid service group ID.' });
        }
        const service = await Service.findById(groupId)
            .populate('categoryId', 'name slug isActive displayOrder')
            .populate('provider', 'name username avatar createdAt')
            .lean();
        if (
            !service ||
            service.isActive === false ||
            service.isApproved === false ||
            service.isDeleted === true ||
            service.businessType === 'shop'
        ) {
            return res.status(404).json({ code: 'GROUP_NOT_FOUND', message: 'Service group not found.' });
        }
        if (service.categoryId && typeof service.categoryId === 'object' && service.categoryId.isActive === false) {
            return res.status(404).json({ code: 'CATEGORY_DISABLED', message: 'This service category is currently unavailable.' });
        }

        const group = buildServiceGroupNode(service);
        const sub = group?.subServices?.find(
            (s) => s.subServiceId === subServiceId || s.slug === slugifyCategory(subServiceId)
        );
        if (!sub) {
            return res.status(404).json({ code: 'SUB_SERVICE_NOT_FOUND', message: 'Sub-service not found.' });
        }

        res.json({
            serviceGroup: {
                serviceGroupId: group.serviceGroupId,
                title: group.title,
                categoryId: group.categoryId,
                categorySlug: group.categorySlug,
            },
            subService: sub,
        });
    } catch (error) {
        console.error('getSubServiceById error:', error.message);
        res.status(500).json({ message: 'Unable to load sub-service options.' });
    }
};

// @desc    Validate cart items server-side (authoritative prices & availability, never trusts client)
// @route   POST /api/cart/validate
// @access  Public (enforces cart lock when authenticated user has an active booking)
export const validateCart = async (req, res) => {
    try {
        res.set('Cache-Control', 'no-store, no-cache, must-revalidate');

        if (req.user?._id) {
            const existingActive = await findCustomerActiveBooking(req.user._id);
            if (existingActive) {
                if (existingActive.status === 'pending' && existingActive.bookingMode !== 'HOURLY_PROVIDER') {
                    await processSearchTimeouts({ io: req.io, singleBookingId: existingActive._id }).catch(() => {});
                }
                const stillActive = await findCustomerActiveBooking(req.user._id);
                if (stillActive) {
                    return res.status(409).json(buildCartLockedConflictPayload(stillActive));
                }
            }
        }

        const requestedItems = normalizeRequestedItems(req.body || {});
        if (requestedItems.length === 0) {
            return res.json({
                valid: true,
                hasChanges: false,
                changes: [],
                quote: { items: [], itemCount: 0, totalUnits: 0, subtotal: 0, tax: 0, totalPrice: 0, currency: 'INR' },
            });
        }

        const serviceIds = [...new Set(requestedItems.map((i) => i.serviceId).filter(isValidObjectId))];
        const [docs, publishedRules] = await Promise.all([
            Service.find({ _id: { $in: serviceIds } })
                .populate('categoryId', 'name slug isActive')
                .populate('provider', 'name avatar')
                .lean(),
            getPublishedBillingRules(),
        ]);
        const servicesById = new Map(docs.map((d) => [String(d._id), d]));
        const rulesWithEngine = [...publishedRules];
        rulesWithEngine._engine = calculateBillingQuote;

        const result = computeAuthoritativeQuote({
            requestedItems,
            servicesById,
            expectedTotal: req.body?.expectedTotal,
            expectedItems: req.body?.expectedItems,
            billingRules: rulesWithEngine,
            paymentMethod: req.body?.paymentMethod || 'cash_on_delivery',
            address: req.body?.address || null,
        });

        if (result.error) {
            return res.status(result.statusCode || 400).json({
                valid: false,
                code: result.code,
                message: result.error,
            });
        }

        const publicQuote = { ...result.quote };
        delete publicQuote.billingSnapshot;

        res.json({
            valid: !result.changes.some((c) => c.type === 'unavailable' || c.type === 'quantity_exceeded'),
            hasChanges: result.hasChanges,
            changes: result.changes,
            quote: publicQuote,
        });
    } catch (error) {
        if (error?.code === 'BILLING_CONFIG_MISSING') {
            return res.status(error.statusCode || 503).json({
                valid: false,
                code: error.code,
                message: error.message,
            });
        }
        console.error('validateCart error:', error.message);
        res.status(500).json({ message: 'Unable to validate cart right now.' });
    }
};
