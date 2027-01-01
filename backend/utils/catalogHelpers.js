import { sanitizeServiceVariants } from './bookingPricing.js';
import { toPaise } from './security.js';
import {
    normalizeIdList,
    normalizeSkillList,
    resolveEffectiveItemProfessions,
} from './professionHelpers.js';

export const slugifyCategory = (value = '') =>
    String(value || '')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');

export const escapeRegex = (value = '') =>
    String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export const isSafeAssetUrl = (value = '') => {
    const trimmed = String(value || '').trim();
    if (!trimmed) return true;
    if (trimmed.includes('..') || trimmed.includes('\\')) return false;
    if (/^[a-z]:/i.test(trimmed)) return false;
    if (/^\/?public\//i.test(trimmed)) return false;
    if (/^\/?(client\/)?src\/assets\//i.test(trimmed)) return false;
    if (trimmed.startsWith('/')) {
        if (trimmed.startsWith('//')) return false;
        const pathOnly = trimmed.split('?')[0].split('#')[0];
        return /\.(png|jpe?g|webp|svg|avif)$/i.test(pathOnly);
    }
    if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) {
        try {
            const parsed = new URL(trimmed);
            return parsed.protocol === 'https:' || parsed.protocol === 'http:';
        } catch {
            return false;
        }
    }
    return /^[a-z0-9._\-/]+\.(png|jpe?g|webp|svg|avif)$/i.test(trimmed);
};

const ASSET_PATH_ERROR =
    'Must be a valid https:// URL or deployable image path (e.g. /images/service.webp). Do not use Windows paths, /public, or src/assets.';

export const getServiceLowestPrice = (service) => {
    if (!service) return null;
    if (Array.isArray(service.variants) && service.variants.length > 0) {
        const prices = service.variants
            .filter((v) => v.isAvailable !== false && Number.isFinite(Number(v.price)))
            .map((v) => Number(v.price));
        if (prices.length > 0) return Math.min(...prices);
    }
    if (Array.isArray(service.plans) && service.plans.length > 0) {
        const prices = service.plans
            .filter((p) => Number.isFinite(Number(p.price)))
            .map((p) => Number(p.price));
        if (prices.length > 0) return Math.min(...prices);
    }
    if (service.businessType === 'shop') {
        const fee = Number(service.shopDetails?.homeServiceFee);
        return Number.isFinite(fee) && fee > 0 ? fee : null;
    }
    const price = Number(service.price);
    return Number.isFinite(price) && price >= 0 ? price : null;
};

const countServiceOptions = (service) => {
    if (Array.isArray(service.variants) && service.variants.length > 0) {
        return service.variants.filter((v) => v.isAvailable !== false).length;
    }
    if (Array.isArray(service.plans) && service.plans.length > 0) {
        return service.plans.length;
    }
    if (service.businessType === 'shop' && !service.shopDetails?.isHomeService) {
        return 0;
    }
    return 1;
};

const sortServicesByOrder = (services = []) =>
    [...services].sort((a, b) => {
        const orderA = Number.isFinite(Number(a?.displayOrder)) ? Number(a.displayOrder) : 0;
        const orderB = Number.isFinite(Number(b?.displayOrder)) ? Number(b.displayOrder) : 0;
        if (orderA !== orderB) return orderA - orderB;

        const ratingA = Number(a?.rating || 0);
        const ratingB = Number(b?.rating || 0);
        if (ratingA !== ratingB) return ratingB - ratingA;

        const timeA = a?.createdAt ? new Date(a.createdAt).getTime() : 0;
        const timeB = b?.createdAt ? new Date(b.createdAt).getTime() : 0;
        return timeB - timeA;
    });

export const resolveServiceCategorySlug = (service, categoriesById = new Map()) => {
    if (service?.categoryId) {
        const key = typeof service.categoryId === 'object'
            ? String(service.categoryId._id || '')
            : String(service.categoryId);
        const doc = categoriesById.get(key);
        if (doc?.slug) return doc.slug;
        if (typeof service.categoryId === 'object' && service.categoryId.slug) {
            return service.categoryId.slug;
        }
    }
    return slugifyCategory(service?.category || '');
};

export const buildCategoryCatalog = (services = [], categoryDocs = [], options = {}) => {
    const { includeEmpty = false } = options;
    const map = new Map();
    const categoriesById = new Map();
    const disabledSlugs = new Set();

    for (const doc of categoryDocs) {
        if (!doc) continue;
        const slug = doc.slug || slugifyCategory(doc.name);
        if (!slug) continue;
        if (doc._id) categoriesById.set(String(doc._id), { ...doc, slug });

        if (doc.isActive !== true) {
            disabledSlugs.add(slug);
            continue;
        }

        map.set(slug, {
            categoryRefId: doc._id ? String(doc._id) : null,
            categoryId: slug,
            slug,
            name: doc.name,
            description: doc.description || '',
            image: doc.image || '',
            secondaryImage: doc.secondaryImage || '',
            displayOrder: Number.isFinite(Number(doc.displayOrder)) ? Number(doc.displayOrder) : 0,
            isActive: true,
            serviceCount: 0,
            optionCount: 0,
            startingPrice: null,
            currency: 'INR',
            businessTypes: new Set(),
            subCategories: new Map(),
        });
    }

    for (const service of services) {
        const slug = resolveServiceCategorySlug(service, categoriesById);
        if (!slug || disabledSlugs.has(slug)) continue;

        if (!map.has(slug)) {
            const rawName = String(service?.category || '').trim();
            if (!rawName) continue;
            map.set(slug, {
                categoryRefId: null,
                categoryId: slug,
                slug,
                name: rawName,
                description: '',
                image: '',
                displayOrder: 9999,
                isActive: true,
                serviceCount: 0,
                optionCount: 0,
                startingPrice: null,
                currency: service.currency || 'INR',
                businessTypes: new Set(),
                subCategories: new Map(),
            });
        }

        const entry = map.get(slug);
        entry.serviceCount += 1;
        entry.optionCount += countServiceOptions(service);
        if (service.businessType) entry.businessTypes.add(service.businessType);
        const subName = String(service?.subCategory || '').trim();
        const subSlug = slugifyCategory(subName);
        if (subSlug) {
            const prevSub = entry.subCategories.get(subSlug) || { slug: subSlug, name: subName, serviceCount: 0 };
            prevSub.serviceCount += 1;
            entry.subCategories.set(subSlug, prevSub);
        }
        if (service.currency && entry.serviceCount === 1) {
            entry.currency = service.currency;
        }

        if (!entry.image && Array.isArray(service.images) && service.images.length > 0) {
            const firstImg = String(service.images[0] || '').trim();
            if (firstImg) entry.image = firstImg;
        }

        const lowest = getServiceLowestPrice(service);
        if (lowest !== null && (entry.startingPrice === null || lowest < entry.startingPrice)) {
            entry.startingPrice = lowest;
        }
    }

    return Array.from(map.values())
        .filter((entry) => includeEmpty || entry.serviceCount > 0)
        .map((item) => ({
            ...item,
            businessTypes: Array.from(item.businessTypes),
            subCategories: Array.from(item.subCategories.values()).sort((a, b) => a.name.localeCompare(b.name)),
        }))
        .sort((a, b) => {
            if (a.displayOrder !== b.displayOrder) return a.displayOrder - b.displayOrder;
            return a.name.localeCompare(b.name);
        });
};

const toInrFromItem = (item) => {
    if (item?.priceInPaise !== null && item?.priceInPaise !== undefined && Number.isFinite(Number(item.priceInPaise))) {
        return Math.round(Number(item.priceInPaise)) / 100;
    }
    if (item?.pricePaise !== null && item?.pricePaise !== undefined && Number.isFinite(Number(item.pricePaise))) {
        return Math.round(Number(item.pricePaise)) / 100;
    }
    if (item?.price !== null && item?.price !== undefined && Number.isFinite(Number(item.price))) {
        return Number(item.price);
    }
    return null;
};

const toPaiseFromItem = (item) => {
    if (item?.priceInPaise !== null && item?.priceInPaise !== undefined && Number.isFinite(Number(item.priceInPaise))) {
        return Math.max(0, Math.round(Number(item.priceInPaise)));
    }
    if (item?.pricePaise !== null && item?.pricePaise !== undefined && Number.isFinite(Number(item.pricePaise))) {
        return Math.max(0, Math.round(Number(item.pricePaise)));
    }
    if (item?.price !== null && item?.price !== undefined && Number.isFinite(Number(item.price))) {
        return Math.max(0, Math.round((Number(item.price) + Number.EPSILON) * 100));
    }
    return null;
};

/**
 * Normalizes any Service document (4-level subServices[] OR legacy flat service)
 * into ONE canonical global ServiceGroup node for customers, providers, and APIs.
 * Catalog visibility never filters by customer city, supportedLocations, or PIN code;
 * inactive items and descendants of inactive parents are strictly excluded.
 */
export const isCatalogServiceRecordActive = (service) =>
    Boolean(
        service &&
            service.businessType !== 'shop' &&
            service.isActive !== false &&
            service.isApproved !== false &&
            service.isDeleted !== true
    );

export const isCatalogSubActive = (sub) =>
    Boolean(sub && sub.isActive !== false && sub.isAvailable !== false);

export const isCatalogVariantActive = (v) =>
    Boolean(v && v.isActive !== false && v.isAvailable !== false);

/**
 * Single shared catalog visibility filter that checks the ORIGINAL hierarchy
 * (subServices, sub.variants, flat variants) BEFORE pruning inactive children.
 * - Active parent with subServices[] whose children are all inactive -> returns null (no base fallback).
 * - Active sub-service with variants[] whose variants are all inactive -> omitted (no base fallback).
 * - Active flat service with variants[] whose variants are all inactive -> returns null (no base fallback).
 * - Genuine standalone active service (no subServices[], no variants[]) -> preserved.
 * - `includeInactive: true` returns the untouched document for Admin management.
 */
export const filterServiceVisibleHierarchy = (service, { includeInactive = false } = {}) => {
    if (!service) return null;
    if (includeInactive) return service;
    if (!isCatalogServiceRecordActive(service)) return null;

    const rawSubs = Array.isArray(service.subServices) ? service.subServices : [];
    if (rawSubs.length > 0) {
        const visibleSubs = [];
        for (const sub of rawSubs) {
            if (!isCatalogSubActive(sub)) continue;
            const rawVars = Array.isArray(sub.variants) ? sub.variants : [];
            if (rawVars.length > 0) {
                const visibleVars = rawVars.filter(isCatalogVariantActive);
                if (visibleVars.length === 0) continue; // Never fall back to sub-service base
                visibleSubs.push({ ...sub, variants: visibleVars });
            } else {
                visibleSubs.push({ ...sub, variants: [] });
            }
        }
        if (visibleSubs.length === 0) return null; // Never fall back to parent base
        return { ...service, subServices: visibleSubs };
    }

    const rawFlatVars = Array.isArray(service.variants) ? service.variants : [];
    if (rawFlatVars.length > 0) {
        const visibleVars = rawFlatVars.filter(isCatalogVariantActive);
        if (visibleVars.length === 0) return null; // Never fall back to service base
        return { ...service, variants: visibleVars };
    }

    return { ...service };
};

export const buildServiceGroupNode = (service, { includeInactive = false } = {}) => {
    if (!service) return null;
    const rawSubServicesOriginal = Array.isArray(service.subServices) ? service.subServices : [];
    const rawFlatVarsOriginal = Array.isArray(service.variants) ? service.variants : [];

    if (!includeInactive) {
        if (!isCatalogServiceRecordActive(service)) {
            return null;
        }
    }
    const groupId = String(service._id || '');
    const catId = service.categoryId && typeof service.categoryId === 'object'
        ? String(service.categoryId._id || '')
        : String(service.categoryId || '');
    const catSlug = service.categoryId && typeof service.categoryId === 'object' && service.categoryId.slug
        ? service.categoryId.slug
        : slugifyCategory(service.category || '');
    const currency = service.currency || 'INR';
    const providerId = service.provider && typeof service.provider === 'object'
        ? String(service.provider._id || '')
        : String(service.provider || '');
    const providerName = service.provider && typeof service.provider === 'object'
        ? String(service.provider.name || '')
        : '';
    const hasRealReviews = Number(service.numReviews) > 0 && Number(service.rating) > 0;

    const rawSubServices = rawSubServicesOriginal;
    let normalizedSubs = [];

    if (rawSubServices.length > 0) {
        normalizedSubs = rawSubServices
            .filter((sub) => includeInactive || isCatalogSubActive(sub))
            .map((sub, idx) => {
                const rawVars = Array.isArray(sub.variants) ? sub.variants : [];
                const activeVars = rawVars
                    .filter((v) => includeInactive || isCatalogVariantActive(v))
                    .map((v, vIdx) => {
                        const vPrice = toInrFromItem(v);
                        const vPaise = toPaiseFromItem(v);
                        return {
                            variantId: v._id ? String(v._id) : `${slugifyCategory(v.title || v.name || `opt-${vIdx}`)}`,
                            title: v.title || v.name,
                            name: v.title || v.name,
                            slug: v.slug || slugifyCategory(v.title || v.name),
                            image: String(v.image || '').trim(),
                            secondaryImage: String(v.secondaryImage || '').trim(),
                            description: v.description || '',
                            price: vPrice,
                            priceInPaise: vPaise,
                            currency,
                            duration: v.duration || (v.durationMinutes ? `${v.durationMinutes} min` : '') || sub.duration || '',
                            durationMinutes: v.durationMinutes ?? sub.durationMinutes ?? null,
                            inclusions: Array.isArray(v.inclusions) ? v.inclusions : [],
                            exclusions: Array.isArray(v.exclusions) ? v.exclusions : [],
                            maxQuantity: Number.isInteger(Number(v.maxQuantity)) ? Number(v.maxQuantity) : 10,
                            isActive: v.isActive !== false,
                            isAvailable: v.isAvailable !== false && vPrice !== null,
                            displayOrder: Number.isFinite(Number(v.displayOrder)) ? Number(v.displayOrder) : vIdx,
                            ...(() => {
                                const eff = resolveEffectiveItemProfessions(service, sub, v);
                                return {
                                    professionOverride: Boolean(v.professionOverride),
                                    eligibleProfessionIds: eff.eligibleProfessionIds,
                                    requiredSkillKeys: eff.requiredSkillKeys,
                                    professionSource: eff.source,
                                };
                            })(),
                        };
                    })
                    .sort((a, b) => a.displayOrder - b.displayOrder);

                // If original sub-service defines variants[] and all are inactive/unavailable, omit it (never fall back to base!)
                if (!includeInactive && rawVars.length > 0 && activeVars.length === 0) {
                    return null;
                }

                const pricedVars = activeVars.filter((v) => v.isAvailable && v.price !== null);
                const ownPrice = toInrFromItem(sub);
                const ownPaise = toPaiseFromItem(sub);
                const hasVariants = rawVars.length > 0 ? activeVars.length > 0 : false;
                const startingPrice = hasVariants
                    ? (pricedVars.length > 0 ? Math.min(...pricedVars.map((v) => v.price)) : null)
                    : ownPrice;

                return {
                    subServiceId: sub._id ? String(sub._id) : (sub.slug || `sub-${idx}`),
                    serviceGroupId: groupId,
                    categoryId: catId || catSlug,
                    title: sub.title,
                    slug: sub.slug || slugifyCategory(sub.title),
                    image: String(sub.image || '').trim(),
                    secondaryImage: String(sub.secondaryImage || '').trim(),
                    description: sub.description || '',
                    price: hasVariants ? null : ownPrice,
                    priceInPaise: hasVariants ? null : ownPaise,
                    startingPrice,
                    hasVariants,
                    optionCount: activeVars.length,
                    currency,
                    duration: sub.duration || (sub.durationMinutes ? `${sub.durationMinutes} min` : ''),
                    durationMinutes: sub.durationMinutes ?? null,
                    inclusions: Array.isArray(sub.inclusions) ? sub.inclusions : [],
                    exclusions: Array.isArray(sub.exclusions) ? sub.exclusions : [],
                    maxQuantity: Number.isInteger(Number(sub.maxQuantity)) ? Number(sub.maxQuantity) : 10,
                    isActive: sub.isActive !== false,
                    isAvailable: sub.isAvailable !== false && (hasVariants ? pricedVars.length > 0 : ownPrice !== null),
                    displayOrder: Number.isFinite(Number(sub.displayOrder)) ? Number(sub.displayOrder) : idx,
                    providerId,
                    providerName,
                    rating: null,
                    numReviews: 0,
                    ...(() => {
                        const eff = resolveEffectiveItemProfessions(service, sub, null);
                        return {
                            professionOverride: Boolean(sub.professionOverride),
                            eligibleProfessionIds: eff.eligibleProfessionIds,
                            requiredSkillKeys: eff.requiredSkillKeys,
                            professionSource: eff.source,
                        };
                    })(),
                    variants: activeVars,
                };
            })
            .filter(Boolean)
            .sort((a, b) => a.displayOrder - b.displayOrder);

        // Parent group with subServices[] whose descendants are all inactive must never show as standalone/empty
        if (!includeInactive && normalizedSubs.length === 0) {
            return null;
        }
    }

    // Flat / legacy services without subServices[] surface directly as a 'base' row.
    // Groups that explicitly define subServices[] never fall back to a ghost parent row when all children are inactive.
    if (normalizedSubs.length === 0 && rawSubServices.length === 0) {
        const legacyVars = rawFlatVarsOriginal;
        const legacyPlans = Array.isArray(service.plans) ? service.plans : [];
        let mappedVars = [];

        if (legacyVars.length > 0) {
            mappedVars = legacyVars
                .filter((v) => includeInactive || isCatalogVariantActive(v))
                .map((v, vIdx) => {
                    const vp = toInrFromItem(v);
                    return {
                        variantId: v._id ? String(v._id) : String(v.name || `var-${vIdx}`),
                        title: v.title || v.name,
                        name: v.title || v.name,
                        slug: v.slug || slugifyCategory(v.title || v.name),
                        image: String(v.image || '').trim(),
                        secondaryImage: String(v.secondaryImage || '').trim(),
                        description: v.description || '',
                        price: vp,
                        priceInPaise: toPaiseFromItem(v),
                        currency,
                        duration: v.duration || service.duration || '',
                        durationMinutes: v.durationMinutes ?? null,
                        inclusions: Array.isArray(v.inclusions) ? v.inclusions : [],
                        exclusions: Array.isArray(v.exclusions) ? v.exclusions : [],
                        maxQuantity: Number.isInteger(Number(v.maxQuantity)) ? Number(v.maxQuantity) : 10,
                        isActive: v.isActive !== false,
                        isAvailable: v.isAvailable !== false && vp !== null,
                        displayOrder: Number.isFinite(Number(v.displayOrder)) ? Number(v.displayOrder) : vIdx,
                        ...(() => {
                            const eff = resolveEffectiveItemProfessions(service, null, v);
                            return {
                                professionOverride: Boolean(v.professionOverride),
                                eligibleProfessionIds: eff.eligibleProfessionIds,
                                requiredSkillKeys: eff.requiredSkillKeys,
                                professionSource: eff.source,
                            };
                        })(),
                    };
                });
            // If original flat service defines variants[] and all are inactive/unavailable, omit it (never fall back to base!)
            if (!includeInactive && mappedVars.length === 0) {
                return null;
            }
        } else if (legacyPlans.length > 0) {
            mappedVars = legacyPlans.map((p, idx) => {
                const pp = Number.isFinite(Number(p.price)) ? Number(p.price) : null;
                return {
                    variantId: p._id ? String(p._id) : `plan:${idx}`,
                    title: p.name || `Option ${idx + 1}`,
                    name: p.name || `Option ${idx + 1}`,
                    slug: slugifyCategory(p.name || `option-${idx + 1}`),
                    image: '',
                    secondaryImage: '',
                    description: p.description || '',
                    price: pp,
                    priceInPaise: pp !== null ? Math.round((pp + Number.EPSILON) * 100) : null,
                    currency,
                    duration: p.deliveryTime || service.duration || '',
                    durationMinutes: null,
                    inclusions: Array.isArray(p.features) ? p.features : [],
                    exclusions: [],
                    maxQuantity: 10,
                    isActive: true,
                    isAvailable: pp !== null,
                    displayOrder: idx,
                };
            });
        }

        const isShop = service.businessType === 'shop';
        const basePrice = isShop
            ? (Number(service.shopDetails?.homeServiceFee) > 0 ? Number(service.shopDetails.homeServiceFee) : null)
            : (Number.isFinite(Number(service.price)) ? Number(service.price) : null);
        const hasVariants = mappedVars.length > 0;
        const pricedVars = mappedVars.filter((v) => v.isAvailable && v.price !== null);
        const startingPrice = hasVariants
            ? (pricedVars.length > 0 ? Math.min(...pricedVars.map((v) => v.price)) : null)
            : basePrice;

        normalizedSubs = [
            {
                subServiceId: 'base',
                legacyServiceId: groupId,
                serviceGroupId: groupId,
                categoryId: catId || catSlug,
                title: service.title,
                slug: service.slug || slugifyCategory(service.title),
                image: String(service.images?.[0] || '').trim(),
                secondaryImage: String(service.secondaryImage || service.images?.[1] || '').trim(),
                description: service.description || '',
                price: hasVariants ? null : basePrice,
                priceInPaise: hasVariants || basePrice === null ? null : Math.round((basePrice + Number.EPSILON) * 100),
                startingPrice,
                hasVariants,
                optionCount: mappedVars.length,
                currency,
                duration: service.duration || '',
                durationMinutes: service.estimatedDurationMinutes ?? null,
                inclusions: Array.isArray(service.servicesIncluded) ? service.servicesIncluded : [],
                exclusions: [],
                maxQuantity: 10,
                isActive: service.isActive !== false,
                isAvailable: isShop && !service.shopDetails?.isHomeService && basePrice === null
                    ? false
                    : (hasVariants ? pricedVars.length > 0 : basePrice !== null),
                displayOrder: 0,
                providerId,
                providerName,
                rating: hasRealReviews ? Number(service.rating) : null,
                numReviews: hasRealReviews ? Number(service.numReviews) : 0,
                isShop,
                ...(() => {
                    const eff = resolveEffectiveItemProfessions(service, null, null);
                    return {
                        professionOverride: false,
                        eligibleProfessionIds: eff.eligibleProfessionIds,
                        requiredSkillKeys: eff.requiredSkillKeys,
                        professionSource: eff.source,
                    };
                })(),
                directionsUrl: service.shopDetails?.googleMapsLink ||
                    (service.geoCoordinates?.coordinates?.[1] && service.geoCoordinates?.coordinates?.[0]
                        ? `https://www.google.com/maps/dir/?api=1&destination=${service.geoCoordinates.coordinates[1]},${service.geoCoordinates.coordinates[0]}`
                        : ''),
                variants: mappedVars,
            },
        ];
    }

    const groupPrices = normalizedSubs
        .map((s) => s.startingPrice)
        .filter((p) => Number.isFinite(p));

    const isConsultation = Boolean(service.isConsultation);
    const consultationFeeCovers = String(service.consultationFeeCovers || '').trim();

    return {
        serviceGroupId: groupId,
        _id: groupId,
        categoryId: catId || catSlug,
        categorySlug: catSlug,
        categoryName: service.category || '',
        title: service.title,
        slug: service.slug || slugifyCategory(service.title),
        image: service.images?.[0] || '',
        secondaryImage: service.secondaryImage || service.images?.[1] || '',
        images: Array.isArray(service.images) ? service.images : [],
        description: service.description || '',
        subCategory: service.subCategory || '',
        serviceType: isConsultation ? 'consultation' : 'service',
        isConsultation,
        consultationFeeCovers,
        supportedLocations: Array.isArray(service.supportedLocations) ? service.supportedLocations : ['Lucknow'],
        displayOrder: Number.isFinite(Number(service.displayOrder)) ? Number(service.displayOrder) : 0,
        isActive: service.isActive !== false,
        eligibleProfessionIds: normalizeIdList(service.eligibleProfessionIds),
        requiredSkillKeys: normalizeSkillList(service.requiredSkillKeys),
        startingPrice: groupPrices.length > 0 ? Math.min(...groupPrices) : null,
        currency,
        rating: hasRealReviews ? Number(service.rating) : null,
        numReviews: hasRealReviews ? Number(service.numReviews) : 0,
        subServices: isConsultation
            ? normalizedSubs.map((s) => ({
                  ...s,
                  isConsultation: true,
                  consultationFeeCovers,
              }))
            : normalizedSubs,
    };
};

export const validateSubServicesInput = (rawSubServices = []) => {
    if (!Array.isArray(rawSubServices)) return { subServices: [], error: 'subServices must be an array.', fieldErrors: { subServices: 'subServices must be an array.' } };
    const seenSlugs = new Set();
    const cleaned = [];
    const fieldErrors = {};
    const recordError = (key, msg) => {
        if (!fieldErrors[key]) fieldErrors[key] = msg;
    };

    for (let i = 0; i < rawSubServices.length; i += 1) {
        const raw = rawSubServices[i];
        if (!raw || typeof raw !== 'object') continue;
        const title = String(raw.title || raw.name || '').trim();
        const displayTitle = title || `#${i + 1}`;
        let slug = '';
        if (!title) {
            recordError(`subServices.${i}.title`, `Sub-service #${i + 1} requires a title.`);
        } else {
            slug = slugifyCategory(raw.slug || title);
            if (!slug) {
                recordError(`subServices.${i}.title`, `Sub-service "${title}" requires a valid slug.`);
            } else if (seenSlugs.has(slug)) {
                recordError(`subServices.${i}.title`, `Duplicate sibling sub-service slug "${slug}".`);
            } else {
                seenSlugs.add(slug);
            }
        }

        const rawPrice = raw.priceInPaise !== undefined && raw.priceInPaise !== null && raw.priceInPaise !== ''
            ? Number(raw.priceInPaise) / 100
            : (raw.price !== undefined && raw.price !== null && raw.price !== '' ? Number(raw.price) : null);
        const validSubPrice = rawPrice === null || (Number.isFinite(rawPrice) && rawPrice >= 0);
        if (!validSubPrice) {
            recordError(`subServices.${i}.price`, `Sub-service "${displayTitle}" has an invalid price.`);
        }

        const varSlugs = new Set();
        const cleanedVars = [];
        if (Array.isArray(raw.variants)) {
            for (let j = 0; j < raw.variants.length; j += 1) {
                const rv = raw.variants[j];
                if (!rv || typeof rv !== 'object') continue;
                const vTitle = String(rv.title || rv.name || '').trim();
                const displayVar = vTitle || `#${j + 1}`;
                let vSlug = '';
                if (!vTitle) {
                    recordError(`subServices.${i}.variants.${j}.title`, `Variant #${j + 1} under "${displayTitle}" requires a title.`);
                } else {
                    vSlug = slugifyCategory(rv.slug || vTitle);
                    if (varSlugs.has(vSlug)) {
                        recordError(`subServices.${i}.variants.${j}.title`, `Duplicate variant slug "${vSlug}" under "${displayTitle}".`);
                    } else {
                        varSlugs.add(vSlug);
                    }
                }

                const vPrice = rv.priceInPaise !== undefined && rv.priceInPaise !== null && rv.priceInPaise !== ''
                    ? Number(rv.priceInPaise) / 100
                    : (rv.price !== undefined && rv.price !== null && rv.price !== '' ? Number(rv.price) : null);
                const validVarPrice = vPrice === null || (Number.isFinite(vPrice) && vPrice >= 0);
                if (!validVarPrice) {
                    recordError(`subServices.${i}.variants.${j}.price`, `Variant "${displayVar}" under "${displayTitle}" has an invalid price.`);
                }

                const vImage = String(rv.image || '').trim();
                const vSecondaryImage = String(rv.secondaryImage || '').trim();
                if (!isSafeAssetUrl(vImage)) {
                    recordError(`subServices.${i}.variants.${j}.image`, `Variant "${displayVar}" under "${displayTitle}" has an invalid primary image. ${ASSET_PATH_ERROR}`);
                }
                if (!isSafeAssetUrl(vSecondaryImage)) {
                    recordError(`subServices.${i}.variants.${j}.secondaryImage`, `Variant "${displayVar}" under "${displayTitle}" has an invalid secondary image. ${ASSET_PATH_ERROR}`);
                }

                const varDoc = {
                    name: vTitle,
                    title: vTitle,
                    slug: vSlug,
                    image: vImage,
                    secondaryImage: vSecondaryImage,
                    description: String(rv.description || '').trim(),
                    price: validVarPrice && vPrice !== null ? Math.round((vPrice + Number.EPSILON) * 100) / 100 : null,
                    pricePaise: validVarPrice && vPrice !== null ? Math.round((vPrice + Number.EPSILON) * 100) : null,
                    priceInPaise: validVarPrice && vPrice !== null ? Math.round((vPrice + Number.EPSILON) * 100) : null,
                    duration: String(rv.duration || '').trim(),
                    durationMinutes: Number.isFinite(Number(rv.durationMinutes)) ? Math.max(0, Math.trunc(Number(rv.durationMinutes))) : undefined,
                    inclusions: Array.isArray(rv.inclusions) ? rv.inclusions.map((s) => String(s).trim()).filter(Boolean) : [],
                    exclusions: Array.isArray(rv.exclusions) ? rv.exclusions.map((s) => String(s).trim()).filter(Boolean) : [],
                    supportedLocations: Array.isArray(rv.supportedLocations) && rv.supportedLocations.length > 0 ? rv.supportedLocations : ['Lucknow'],
                    maxQuantity: Number.isInteger(Number(rv.maxQuantity)) ? Math.min(Math.max(Number(rv.maxQuantity), 1), 50) : 10,
                    isActive: rv.isActive !== false,
                    isAvailable: rv.isAvailable !== false && validVarPrice && vPrice !== null,
                    displayOrder: Number.isFinite(Number(rv.displayOrder)) ? Math.trunc(Number(rv.displayOrder)) : j,
                    professionOverride: Boolean(rv.professionOverride),
                    eligibleProfessionIds: Boolean(rv.professionOverride) ? normalizeIdList(rv.eligibleProfessionIds) : [],
                    requiredSkillKeys: Boolean(rv.professionOverride) ? normalizeSkillList(rv.requiredSkillKeys) : [],
                };
                if (rv._id && /^[a-f0-9]{24}$/i.test(String(rv._id))) varDoc._id = String(rv._id);
                cleanedVars.push(varDoc);
            }
        }

        const subImage = String(raw.image || '').trim();
        const subSecondaryImage = String(raw.secondaryImage || '').trim();
        if (!isSafeAssetUrl(subImage)) {
            recordError(`subServices.${i}.image`, `Sub-service "${displayTitle}" has an invalid primary image. ${ASSET_PATH_ERROR}`);
        }
        if (!isSafeAssetUrl(subSecondaryImage)) {
            recordError(`subServices.${i}.secondaryImage`, `Sub-service "${displayTitle}" has an invalid secondary image. ${ASSET_PATH_ERROR}`);
        }

        const subDoc = {
            title,
            slug,
            image: subImage,
            secondaryImage: subSecondaryImage,
            description: String(raw.description || '').trim(),
            price: validSubPrice && rawPrice !== null ? Math.round((rawPrice + Number.EPSILON) * 100) / 100 : null,
            pricePaise: validSubPrice && rawPrice !== null ? Math.round((rawPrice + Number.EPSILON) * 100) : null,
            priceInPaise: validSubPrice && rawPrice !== null ? Math.round((rawPrice + Number.EPSILON) * 100) : null,
            duration: String(raw.duration || '').trim(),
            durationMinutes: Number.isFinite(Number(raw.durationMinutes)) ? Math.max(0, Math.trunc(Number(raw.durationMinutes))) : undefined,
            inclusions: Array.isArray(raw.inclusions) ? raw.inclusions.map((s) => String(s).trim()).filter(Boolean) : [],
            exclusions: Array.isArray(raw.exclusions) ? raw.exclusions.map((s) => String(s).trim()).filter(Boolean) : [],
            supportedLocations: Array.isArray(raw.supportedLocations) && raw.supportedLocations.length > 0 ? raw.supportedLocations : ['Lucknow'],
            maxQuantity: Number.isInteger(Number(raw.maxQuantity)) ? Math.min(Math.max(Number(raw.maxQuantity), 1), 50) : 10,
            isActive: raw.isActive !== false,
            isAvailable: raw.isAvailable !== false,
            displayOrder: Number.isFinite(Number(raw.displayOrder)) ? Math.trunc(Number(raw.displayOrder)) : i,
            professionOverride: Boolean(raw.professionOverride),
            eligibleProfessionIds: Boolean(raw.professionOverride) ? normalizeIdList(raw.eligibleProfessionIds) : [],
            requiredSkillKeys: Boolean(raw.professionOverride) ? normalizeSkillList(raw.requiredSkillKeys) : [],
            variants: cleanedVars,
        };
        if (raw._id && /^[a-f0-9]{24}$/i.test(String(raw._id))) subDoc._id = String(raw._id);
        cleaned.push(subDoc);
    }

    const firstError = Object.values(fieldErrors)[0] || null;
    if (firstError) {
        return { subServices: [], error: firstError, fieldErrors };
    }
    return { subServices: cleaned, error: null, fieldErrors: {} };
};

export const buildCategoryPayload = (categoryIdOrSlug, services = [], categoryDoc = null) => {
    const rawKey = String(categoryIdOrSlug || '').trim();
    const targetSlug = categoryDoc?.slug || slugifyCategory(rawKey);
    if (!targetSlug && !categoryDoc) return null;

    if (categoryDoc && categoryDoc.isActive === false) return null;

    const categoryDocs = categoryDoc ? [categoryDoc] : [];
    const matching = services
        .filter((srv) => {
            if (!isCatalogServiceRecordActive(srv)) {
                return false;
            }
            if (categoryDoc?._id && srv?.categoryId) {
                const srvCatId = typeof srv.categoryId === 'object'
                    ? String(srv.categoryId._id || '')
                    : String(srv.categoryId);
                if (srvCatId === String(categoryDoc._id)) return true;
            }
            return slugifyCategory(srv?.category) === targetSlug;
        })
        .map((srv) => filterServiceVisibleHierarchy(srv))
        .filter(Boolean);

    if (matching.length === 0 && !categoryDoc) return null;

    const summary = buildCategoryCatalog(matching, categoryDocs, { includeEmpty: true })
        .find((c) => c.categoryId === targetSlug);

    if (!summary) return null;

    const sorted = sortServicesByOrder(matching);
    const builtGroups = sorted
        .map((srv) => buildServiceGroupNode(srv))
        .filter((g) => g && g.subServices.length > 0);
    // Keep regular service groups first and place the consultation group at the end.
    const regularGroups = builtGroups.filter((g) => !g.isConsultation);
    const consultationGroups = builtGroups.filter((g) => g.isConsultation);
    const serviceGroups = [...regularGroups, ...consultationGroups];

    return {
        category: summary,
        subCategories: summary.subCategories || [],
        serviceGroups,
        consultation: consultationGroups[0] || null,
        services: sorted,
    };
};

export const validateCategoryInput = (body = {}, { partial = false } = {}) => {
    const errors = {};
    const data = {};

    if (!partial || body.name !== undefined) {
        const name = String(body.name || '').trim();
        if (!name || name.length < 2) {
            errors.name = 'Category name must be at least 2 characters.';
        } else {
            data.name = name;
        }
    }

    if (!partial || body.slug !== undefined) {
        const rawSlug = body.slug !== undefined ? String(body.slug || '').trim() : data.name || '';
        const slug = slugifyCategory(rawSlug);
        if (!slug) {
            errors.slug = 'A valid URL slug is required.';
        } else {
            data.slug = slug;
        }
    }

    if (body.description !== undefined) {
        data.description = String(body.description || '').trim().slice(0, 500);
    }

    if (body.image !== undefined) {
        const img = String(body.image || '').trim();
        if (!isSafeAssetUrl(img)) {
            errors.image = ASSET_PATH_ERROR;
        } else {
            data.image = img;
        }
    }

    if (body.secondaryImage !== undefined) {
        const secImg = String(body.secondaryImage || '').trim();
        if (!isSafeAssetUrl(secImg)) {
            errors.secondaryImage = ASSET_PATH_ERROR;
        } else {
            data.secondaryImage = secImg;
        }
    }

    if (body.displayOrder !== undefined) {
        const order = Number(body.displayOrder);
        if (!Number.isFinite(order)) {
            errors.displayOrder = 'Display order must be a valid number.';
        } else {
            data.displayOrder = Math.trunc(order);
        }
    }

    if (body.isActive !== undefined) {
        data.isActive = Boolean(body.isActive);
    }

    if (body.isConsultation !== undefined) {
        data.isConsultation = Boolean(body.isConsultation);
    }

    if (body.consultationFeeCovers !== undefined) {
        data.consultationFeeCovers = String(body.consultationFeeCovers || '').trim().slice(0, 500);
    }

    return { data, errors, isValid: Object.keys(errors).length === 0 };
};

export const validateCatalogServiceInput = (body = {}, { partial = false } = {}) => {
    const errors = {};
    const data = {};

    const rawTitle = body.title !== undefined ? body.title : body.name;
    if (!partial || rawTitle !== undefined) {
        const title = String(rawTitle || '').trim();
        if (!title || title.length < 2) {
            errors.title = 'Service name must be at least 2 characters.';
        } else {
            data.title = title;
        }
    }

    if (!partial || body.description !== undefined) {
        const description = String(body.description || '').trim();
        if (!description) {
            errors.description = 'Service description is required.';
        } else {
            data.description = description;
        }
    }

    if (!partial || body.categoryId !== undefined) {
        const catId = String(body.categoryId || '').trim();
        if (!/^[a-f0-9]{24}$/i.test(catId)) {
            errors.categoryId = 'Please select a valid category.';
        } else {
            data.categoryId = catId;
        }
    }

    if (body.subCategory !== undefined) {
        data.subCategory = String(body.subCategory || '').trim();
    }

    if (body.unit !== undefined) {
        data.unit = String(body.unit || 'service').trim().slice(0, 40) || 'service';
    }

    if (body.duration !== undefined) {
        data.duration = String(body.duration || '').trim().slice(0, 60);
    }

    if (body.currency !== undefined) {
        const cur = String(body.currency || 'INR').trim().toUpperCase();
        data.currency = ['INR', 'USD', 'EUR', 'GBP'].includes(cur) ? cur : 'INR';
    } else if (!partial) {
        data.currency = 'INR';
    }

    if (body.priceType !== undefined) {
        const pt = String(body.priceType || 'fixed').trim();
        if (!['fixed', 'starting_at', 'hourly'].includes(pt)) {
            errors.priceType = 'Price type must be fixed, starting_at, or hourly.';
        } else {
            data.priceType = pt;
        }
    }

    if (body.displayOrder !== undefined) {
        const order = Number(body.displayOrder);
        if (!Number.isFinite(order)) {
            errors.displayOrder = 'Display order must be a valid number.';
        } else {
            data.displayOrder = Math.trunc(order);
        }
    }

    if (body.isActive !== undefined) {
        data.isActive = Boolean(body.isActive);
    }

    if (body.isConsultation !== undefined) {
        data.isConsultation = Boolean(body.isConsultation);
    }

    if (body.consultationFeeCovers !== undefined) {
        data.consultationFeeCovers = String(body.consultationFeeCovers || '').trim().slice(0, 500);
    }

    if (body.image !== undefined || body.secondaryImage !== undefined || body.images !== undefined) {
        let primaryImg = '';
        let secondaryImg = '';
        let extras = [];

        if (body.image !== undefined || body.secondaryImage !== undefined) {
            primaryImg = String(body.image !== undefined ? body.image : (Array.isArray(body.images) ? body.images[0] || '' : '')).trim();
            secondaryImg = String(body.secondaryImage !== undefined ? body.secondaryImage : (Array.isArray(body.images) ? body.images[1] || '' : '')).trim();
            extras = Array.isArray(body.images) ? body.images.slice(2).map((img) => String(img || '').trim()).filter(Boolean) : [];
        } else {
            const rawList = Array.isArray(body.images) ? body.images.map((img) => String(img || '').trim()).filter(Boolean) : [];
            primaryImg = rawList[0] || '';
            secondaryImg = rawList[1] || '';
            extras = rawList.slice(2);
        }

        const cleanImages = [primaryImg, secondaryImg, ...extras].filter(Boolean);
        if (!isSafeAssetUrl(primaryImg)) {
            errors.image = ASSET_PATH_ERROR;
            errors.images = ASSET_PATH_ERROR;
        }
        if (!isSafeAssetUrl(secondaryImg)) {
            errors.secondaryImage = ASSET_PATH_ERROR;
            errors.images = ASSET_PATH_ERROR;
        }
        if (cleanImages.some((url) => !isSafeAssetUrl(url))) {
            errors.images = ASSET_PATH_ERROR;
        } else if (!errors.image && !errors.secondaryImage) {
            data.images = cleanImages;
            data.secondaryImage = secondaryImg;
        }
    }

    if (body.subServices !== undefined) {
        const { subServices, error, fieldErrors: subFieldErrors } = validateSubServicesInput(body.subServices);
        if (error) {
            errors.subServices = error;
            if (subFieldErrors && typeof subFieldErrors === 'object') {
                Object.assign(errors, subFieldErrors);
            }
        } else {
            data.subServices = subServices;
        }
    }

    if (body.supportedLocations !== undefined && Array.isArray(body.supportedLocations)) {
        data.supportedLocations = body.supportedLocations.map((s) => String(s).trim()).filter(Boolean);
    }

    if (body.eligibleProfessionIds !== undefined) {
        data.eligibleProfessionIds = normalizeIdList(body.eligibleProfessionIds);
    }

    if (body.requiredSkillKeys !== undefined) {
        data.requiredSkillKeys = normalizeSkillList(body.requiredSkillKeys);
    }

    if (body.variants !== undefined) {
        const sanitized = sanitizeServiceVariants(body.variants);
        if (Array.isArray(body.variants) && body.variants.length > 0 && sanitized.length === 0) {
            errors.variants = 'Each variant requires a name and a non-negative price in INR.';
        } else {
            data.variants = sanitized;
        }
    }

    if (!partial || body.price !== undefined) {
        const hasVariants = Array.isArray(data.variants) && data.variants.length > 0;
        const subPrices = [];
        if (Array.isArray(data.subServices)) {
            for (const sub of data.subServices) {
                if (sub?.price !== null && sub?.price !== undefined && Number.isFinite(Number(sub.price))) {
                    subPrices.push(Number(sub.price));
                }
                for (const v of Array.isArray(sub?.variants) ? sub.variants : []) {
                    if (v?.price !== null && v?.price !== undefined && Number.isFinite(Number(v.price))) {
                        subPrices.push(Number(v.price));
                    }
                }
            }
        }
        const priceNum = Number(body.price);
        if (body.price === '' || body.price === null || body.price === undefined) {
            if (hasVariants) {
                data.price = Math.min(...data.variants.map((v) => v.price));
            } else if (subPrices.length > 0) {
                data.price = Math.min(...subPrices);
            } else if (!partial) {
                errors.price = 'Price in INR is required (or add at least one priced sub-service/variant).';
            }
        } else if (!Number.isFinite(priceNum) || priceNum < 0) {
            errors.price = 'Price must be a non-negative number.';
        } else {
            data.price = Math.round((priceNum + Number.EPSILON) * 100) / 100;
        }
    }

    if (!partial && data.variants && data.variants.length > 0 && data.priceType === undefined) {
        data.priceType = 'starting_at';
    }

    return { data, errors, isValid: Object.keys(errors).length === 0 };
};

const readCatalogItemPaise = (item) => {
    if (!item || typeof item !== 'object') return 0;
    const raw =
        item.priceInPaise !== null && item.priceInPaise !== undefined && item.priceInPaise !== ''
            ? Number(item.priceInPaise)
            : item.pricePaise !== null && item.pricePaise !== undefined && item.pricePaise !== ''
            ? Number(item.pricePaise)
            : item.basePricePaise !== null && item.basePricePaise !== undefined && item.basePricePaise !== ''
            ? Number(item.basePricePaise)
            : null;
    if (raw !== null && Number.isFinite(raw) && raw > 0) {
        return Math.max(0, Math.round(raw));
    }
    return Math.max(0, Math.round(toPaise(item.price || 0)));
};

// Reuses canonical exported visibility predicates (isCatalogSubActive, isCatalogVariantActive) defined above

const matchesCatalogSub = (sub, id) => {
    const target = String(id || '').trim();
    if (!target || !sub) return false;
    const targetLower = target.toLowerCase();
    return (
        String(sub._id || '') === target ||
        String(sub.subServiceId || '') === target ||
        String(sub.slug || '').trim().toLowerCase() === targetLower
    );
};

const matchesCatalogVariant = (variant, id) => {
    const target = String(id || '').trim();
    if (!target || !variant) return false;
    const targetLower = target.toLowerCase();
    return (
        String(variant._id || '') === target ||
        String(variant.variantId || '') === target ||
        String(variant.slug || '').trim().toLowerCase() === targetLower ||
        String(variant.name || variant.title || '').trim().toLowerCase() === targetLower
    );
};

const getCatSlug = (cat) =>
    String(cat?.slug || slugifyCategory(cat?.name || cat?.title || '')).trim().toLowerCase();

/**
 * Single authoritative DB catalog hierarchy validator for providers.
 * Ensures category, service group, sub-service, and variant ALL exist as
 * active, approved, mutually-consistent records in the catalog database.
 */
export const resolveCatalogOfferingSelection = (
    raw = {},
    {
        categories = [],
        services = [],
        allowParentGroupBase = false,
        allowLegacyPlans = false,
        matchCompositeVariantKey = false,
    } = {}
) => {
    const catById = new Map();
    const catBySlug = new Map();
    for (const c of categories) {
        if (!c) continue;
        if (c._id !== undefined && c._id !== null) catById.set(String(c._id), c);
        const slug = getCatSlug(c);
        if (slug) catBySlug.set(slug, c);
    }

    const srvById = new Map();
    for (const s of services) {
        if (!s || s._id === undefined || s._id === null) continue;
        srvById.set(String(s._id), s);
    }

    const srvId = String(raw?.serviceGroupId || raw?.serviceId || raw?.service || '').trim();
    if (!srvId) {
        return {
            valid: false,
            code: 'INVALID_SERVICE',
            error: 'Select a valid service from the catalog.',
        };
    }

    const srv = srvById.get(srvId);
    if (!isCatalogServiceRecordActive(srv)) {
        return {
            valid: false,
            code: 'INVALID_SERVICE',
            error: 'Selected service does not exist in the catalog or is unavailable.',
        };
    }

    // Resolve the service's authoritative category strictly from the Category DB collection
    const srvCatRef = srv.categoryId;
    const srvCatIdStr =
        srvCatRef && typeof srvCatRef === 'object'
            ? String(srvCatRef._id || '').trim()
            : String(srvCatRef || '').trim();
    let cat = srvCatIdStr
        ? catById.get(srvCatIdStr) || null
        : catBySlug.get(slugifyCategory(srv.category || '')) || null;

    if (!cat || cat.isActive === false) {
        return {
            valid: false,
            code: 'INVALID_CATEGORY',
            error: 'The selected service does not belong to an active catalog category.',
        };
    }

    // Cross-check any caller-supplied categoryId / categorySlug against the service's DB category
    const reqCatId = String(raw?.categoryId || '').trim();
    if (reqCatId) {
        const reqCat = catById.get(reqCatId);
        if (!reqCat || reqCat.isActive === false) {
            return {
                valid: false,
                code: 'INVALID_CATEGORY',
                error: 'Selected category does not exist in the catalog or is inactive.',
            };
        }
        if (String(reqCat._id) !== String(cat._id)) {
            return {
                valid: false,
                code: 'CATEGORY_MISMATCH',
                error: `Service "${srv.title}" does not belong to category "${reqCat.title || reqCat.name}".`,
            };
        }
    }

    const reqCatSlug = slugifyCategory(raw?.categorySlug || '');
    if (reqCatSlug) {
        const catSlug = getCatSlug(cat);
        const reqCatBySlug = catBySlug.get(reqCatSlug);
        if (!reqCatBySlug || reqCatBySlug.isActive === false) {
            return {
                valid: false,
                code: 'INVALID_CATEGORY',
                error: 'Selected category does not exist in the catalog or is inactive.',
            };
        }
        if (reqCatSlug !== catSlug) {
            return {
                valid: false,
                code: 'CATEGORY_MISMATCH',
                error: `Service "${srv.title}" does not belong to the selected category.`,
            };
        }
    }

    const rawSubId = String(raw?.subServiceId || '').trim();
    const rawVarId = String(raw?.variantId || '').trim();
    const varIdNorm = rawVarId || 'base';
    const srvBasePaise = readCatalogItemPaise(srv);

    const allSubs = Array.isArray(srv.subServices) ? srv.subServices : [];
    const allFlatVars = Array.isArray(srv.variants) ? srv.variants : [];
    const allPlans = allowLegacyPlans && Array.isArray(srv.plans) ? srv.plans : [];

    const buildOk = (resolved) => ({
        valid: true,
        category: cat,
        service: srv,
        categoryId: cat._id,
        categorySlug: getCatSlug(cat),
        categoryName: cat.title || cat.name || '',
        serviceGroupId: srv._id,
        serviceGroupTitle: srv.title || '',
        ...resolved,
    });

    // Case A: Service has subServices[] in the DB
    if (allSubs.length > 0) {
        // Composite variantId mode (used by ProviderCatalogSelector: 'base', 'subKey', 'vKey', 'subKey::vKey')
        if (matchCompositeVariantKey && !rawSubId) {
            if (varIdNorm === 'base') {
                if (!allowParentGroupBase) {
                    return {
                        valid: false,
                        code: 'INVALID_SUB_SERVICE',
                        error: `Select a valid sub-service from "${srv.title}".`,
                    };
                }
                if (!filterServiceVisibleHierarchy(srv)) {
                    return {
                        valid: false,
                        code: 'INVALID_SERVICE',
                        error: `Selected service "${srv.title}" has no active selectable options.`,
                    };
                }
                return buildOk({
                    subServiceId: '',
                    subServiceTitle: '',
                    variantId: 'base',
                    variantTitle: '',
                    canonicalTitle: srv.title || '',
                    fixedPriceInPaise: srvBasePaise,
                });
            }

            if (varIdNorm.includes('::')) {
                const [left, right] = varIdNorm.split('::');
                const sub = allSubs.find((s) => matchesCatalogSub(s, left));
                if (!sub || !isCatalogSubActive(sub)) {
                    return {
                        valid: false,
                        code: 'INVALID_SUB_SERVICE',
                        error: `Selected sub-service does not exist or is inactive in "${srv.title}".`,
                    };
                }
                const subVars = Array.isArray(sub.variants) ? sub.variants : [];
                const v = subVars.find((entry) => matchesCatalogVariant(entry, right));
                if (!v || !isCatalogVariantActive(v)) {
                    return {
                        valid: false,
                        code: 'INVALID_VARIANT',
                        error: `Selected variant does not exist or is inactive in "${sub.title}".`,
                    };
                }
                const vTitle = v.title || v.name || '';
                const subKey = String(sub._id || sub.subServiceId || sub.slug || '');
                const vKey = String(v._id || v.variantId || v.slug || '');
                return buildOk({
                    subServiceId: subKey,
                    subServiceTitle: sub.title || '',
                    variantId: `${subKey}::${vKey}`,
                    variantTitle: vTitle,
                    canonicalTitle: `${sub.title} — ${vTitle}`,
                    fixedPriceInPaise: readCatalogItemPaise(v),
                });
            }

            const strippedSub = varIdNorm.startsWith('sub:') ? varIdNorm.slice(4) : varIdNorm;
            const subMatch = allSubs.find((s) => matchesCatalogSub(s, strippedSub));
            if (subMatch) {
                if (!isCatalogSubActive(subMatch)) {
                    return {
                        valid: false,
                        code: 'INVALID_SUB_SERVICE',
                        error: `Selected sub-service is inactive in "${srv.title}".`,
                    };
                }
                const subVars = Array.isArray(subMatch.variants) ? subMatch.variants : [];
                if (subVars.length > 0) {
                    return {
                        valid: false,
                        code: 'INVALID_VARIANT',
                        error: `Select a specific variant for "${subMatch.title}".`,
                    };
                }
                const subKey = String(subMatch._id || subMatch.subServiceId || subMatch.slug || '');
                return buildOk({
                    subServiceId: subKey,
                    subServiceTitle: subMatch.title || '',
                    variantId: subKey,
                    variantTitle: '',
                    canonicalTitle: subMatch.title || '',
                    fixedPriceInPaise: readCatalogItemPaise(subMatch),
                });
            }

            for (const sub of allSubs) {
                if (!isCatalogSubActive(sub)) continue;
                const subVars = Array.isArray(sub.variants) ? sub.variants : [];
                const v = subVars.find((entry) => matchesCatalogVariant(entry, varIdNorm));
                if (v) {
                    if (!isCatalogVariantActive(v)) {
                        return {
                            valid: false,
                            code: 'INVALID_VARIANT',
                            error: `Selected variant is inactive in "${sub.title}".`,
                        };
                    }
                    const vTitle = v.title || v.name || '';
                    const subKey = String(sub._id || sub.subServiceId || sub.slug || '');
                    return buildOk({
                        subServiceId: subKey,
                        subServiceTitle: sub.title || '',
                        variantId: String(v._id || v.variantId || v.slug || ''),
                        variantTitle: vTitle,
                        canonicalTitle: `${sub.title} — ${vTitle}`,
                        fixedPriceInPaise: readCatalogItemPaise(v),
                    });
                }
            }

            return {
                valid: false,
                code: 'INVALID_VARIANT',
                error: `Selected sub-service or variant does not exist in "${srv.title}".`,
            };
        }

        // Strict separate subServiceId + variantId mode
        if (!rawSubId) {
            return {
                valid: false,
                code: 'INVALID_SUB_SERVICE',
                error: `Select a valid sub-service from "${srv.title}".`,
            };
        }

        const sub = allSubs.find((s) => matchesCatalogSub(s, rawSubId));
        if (!sub || !isCatalogSubActive(sub)) {
            return {
                valid: false,
                code: 'INVALID_SUB_SERVICE',
                error: `Selected sub-service does not exist or is inactive in "${srv.title}".`,
            };
        }

        const subKey = String(sub._id || sub.subServiceId || sub.slug || '');
        const allSubVars = Array.isArray(sub.variants) ? sub.variants : [];
        if (allSubVars.length > 0) {
            if (!rawVarId || rawVarId === 'base') {
                return {
                    valid: false,
                    code: 'INVALID_VARIANT',
                    error: `Select a valid variant for "${sub.title}".`,
                };
            }
            const v = allSubVars.find((entry) => matchesCatalogVariant(entry, rawVarId));
            if (!v || !isCatalogVariantActive(v)) {
                return {
                    valid: false,
                    code: 'INVALID_VARIANT',
                    error: `Selected variant does not exist or is inactive in "${sub.title}".`,
                };
            }
            const vTitle = v.title || v.name || '';
            return buildOk({
                subServiceId: subKey,
                subServiceTitle: sub.title || '',
                variantId: String(v._id || v.variantId || v.slug || ''),
                variantTitle: vTitle,
                canonicalTitle: `${sub.title} — ${vTitle}`,
                fixedPriceInPaise: readCatalogItemPaise(v),
            });
        }

        if (rawVarId && rawVarId !== 'base') {
            return {
                valid: false,
                code: 'INVALID_VARIANT',
                error: `"${sub.title}" does not have that variant in the catalog.`,
            };
        }

        return buildOk({
            subServiceId: subKey,
            subServiceTitle: sub.title || '',
            variantId: 'base',
            variantTitle: '',
            canonicalTitle: sub.title || '',
            fixedPriceInPaise: readCatalogItemPaise(sub),
        });
    }

    // Any subServiceId on a service with no subServices[] is invalid
    if (rawSubId) {
        return {
            valid: false,
            code: 'INVALID_SUB_SERVICE',
            error: `"${srv.title}" does not have sub-services in the catalog.`,
        };
    }

    // Case B: Service has flat variants[] in the DB
    if (allFlatVars.length > 0) {
        if (varIdNorm === 'base') {
            if (allowParentGroupBase) {
                if (!filterServiceVisibleHierarchy(srv)) {
                    return {
                        valid: false,
                        code: 'INVALID_SERVICE',
                        error: `Selected service "${srv.title}" has no active selectable options.`,
                    };
                }
                return buildOk({
                    subServiceId: '',
                    subServiceTitle: '',
                    variantId: 'base',
                    variantTitle: '',
                    canonicalTitle: srv.title || '',
                    fixedPriceInPaise: srvBasePaise,
                });
            }
            return {
                valid: false,
                code: 'INVALID_VARIANT',
                error: `Select a valid variant from "${srv.title}".`,
            };
        }

        const v = allFlatVars.find((entry) => matchesCatalogVariant(entry, varIdNorm));
        if (!v || !isCatalogVariantActive(v)) {
            return {
                valid: false,
                code: 'INVALID_VARIANT',
                error: `Selected variant does not exist or is inactive in "${srv.title}".`,
            };
        }

        const vTitle = v.name || v.title || '';
        return buildOk({
            subServiceId: '',
            subServiceTitle: '',
            variantId: String(v._id || v.variantId || v.slug || vTitle),
            variantTitle: vTitle,
            canonicalTitle: `${srv.title} — ${vTitle}`,
            fixedPriceInPaise: readCatalogItemPaise(v),
        });
    }

    // Case C: Legacy plans[] in the DB (only when explicitly enabled)
    if (allPlans.length > 0) {
        if (varIdNorm === 'base' && allowParentGroupBase) {
            return buildOk({
                subServiceId: '',
                subServiceTitle: '',
                variantId: 'base',
                variantTitle: '',
                canonicalTitle: srv.title || '',
                fixedPriceInPaise: srvBasePaise,
            });
        }
        const matchIdx = allPlans.findIndex(
            (p, idx) =>
                (p._id ? String(p._id) : `plan:${idx}`) === varIdNorm ||
                String(p.name || '').trim().toLowerCase() === varIdNorm.toLowerCase()
        );
        if (matchIdx === -1) {
            return {
                valid: false,
                code: 'INVALID_VARIANT',
                error: `Selected option does not exist in "${srv.title}".`,
            };
        }
        const plan = allPlans[matchIdx];
        const planName = plan.name || `Option ${matchIdx + 1}`;
        return buildOk({
            subServiceId: '',
            subServiceTitle: '',
            variantId: plan._id ? String(plan._id) : `plan:${matchIdx}`,
            variantTitle: planName,
            canonicalTitle: `${srv.title} — ${planName}`,
            fixedPriceInPaise: readCatalogItemPaise(plan),
        });
    }

    // Case D: Standalone service (no sub-services, no variants)
    if (varIdNorm !== 'base') {
        return {
            valid: false,
            code: 'INVALID_VARIANT',
            error: `"${srv.title}" does not have variants in the catalog.`,
        };
    }

    return buildOk({
        subServiceId: '',
        subServiceTitle: '',
        variantId: 'base',
        variantTitle: '',
        canonicalTitle: srv.title || '',
        fixedPriceInPaise: srvBasePaise,
    });
};
