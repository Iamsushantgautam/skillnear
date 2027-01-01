import { buildServiceGroupNode, slugifyCategory } from './catalogHelpers.js';

const normalizeOfferingKey = (groupId, subId = '', variantId = '') =>
    `${String(groupId || '').trim()}::${String(subId || '').trim()}::${String(variantId || 'base').trim()}`;

const formatHourlyOfferingSummary = (off) => {
    if (!off) return null;
    const ratePaise = Math.max(0, Math.round(Number(off.hourlyRateInPaise || 0)));
    return {
        _id: String(off._id),
        title: String(off.title || '').trim(),
        description: String(off.description || '').trim(),
        hourlyRateInPaise: ratePaise,
        hourlyRate: ratePaise / 100,
        currency: 'INR',
        minimumBookingMinutes: Number(off.minimumBookingMinutes || 60),
        maximumBookingMinutes: Number(off.maximumBookingMinutes || 480),
        bookingIncrementMinutes: Number(off.bookingIncrementMinutes || 60),
    };
};

const extractCatId = (ref) => {
    if (!ref) return '';
    if (typeof ref === 'object') return String(ref._id || '').trim();
    return String(ref).trim();
};

export const isConsultationItem = (item) => {
    if (!item || typeof item !== 'object') return false;
    const srvId = String(item.serviceGroupId || item.serviceId || item.service || '').trim();
    const varId = String(item.variantId || '').trim().toLowerCase();
    return Boolean(
        item.isConsultation === true ||
            varId === 'consultation' ||
            srvId.startsWith('consultation:')
    );
};

/**
 * Distinguishes manual provider-profile consultation hires (`consultation:<providerId>:<categoryId>`)
 * from regular catalog consultation services (which carry a real Service ObjectId and follow the
 * standard cart, checkout, matching, and multi-item booking pipeline).
 */
export const isManualProviderConsultationItem = (item) => {
    if (!item || typeof item !== 'object') return false;
    const srvId = String(item.serviceGroupId || item.serviceId || item.service || '').trim();
    const varId = String(item.variantId || '').trim().toLowerCase();
    return Boolean(srvId.startsWith('consultation:') || varId === 'consultation');
};

export const parseConsultationKey = (rawKey = '') => {
    const str = String(rawKey || '').trim();
    if (!str.startsWith('consultation:')) return null;
    const parts = str.split(':');
    if (parts.length < 3) return null;
    const providerId = String(parts[1] || '').trim();
    const categoryKey = String(parts[2] || '').trim();
    const professionId = parts.length >= 4 ? String(parts[3] || '').trim() : '';
    if (!providerId || !categoryKey) return null;
    return { providerId, categoryKey, professionId };
};

/**
 * Resolves ALL active, eligible consultation offerings for a provider.
 * Supports ProviderConsultation documents (authoritative) and falls back to
 * legacy providerDetails.categoryConsultations. Whenever a consultation has a
 * professionId, that profession MUST currently be approved for the provider
 * (and active if activeProfessionIds is provided). Revoked or unmapped records
 * are never exposed for new bookings, while DB records & history stay intact.
 */
export const resolveProviderActiveConsultations = (
    providerDoc,
    categories = [],
    {
        consultationDocs = null,
        activeProfessionIds = null,
        professionNameById = null,
    } = {}
) => {
    if (!providerDoc || typeof providerDoc !== 'object') return [];
    const pd = providerDoc.providerDetails || {};
    if (
        providerDoc.isBanned === true ||
        providerDoc.isActive === false ||
        pd.isApproved !== true ||
        pd.profileVisible === false
    ) {
        return [];
    }

    const approvedProfSet = new Set(
        (Array.isArray(pd.approvedProfessionIds) ? pd.approvedProfessionIds : []).map((id) =>
            String(id?._id || id || '').trim()
        )
    );
    const activeCatsById = new Map();
    const activeCatsBySlug = new Map();
    for (const cat of Array.isArray(categories) ? categories : []) {
        if (!cat || cat.isActive === false) continue;
        const slug = String(cat.slug || slugifyCategory(cat.name || '')).toLowerCase();
        if (cat._id) activeCatsById.set(String(cat._id), { ...cat, slug });
        if (slug) activeCatsBySlug.set(slug, { ...cat, slug });
    }

    const sourceList = Array.isArray(consultationDocs)
        ? consultationDocs
        : Array.isArray(pd.categoryConsultations)
          ? pd.categoryConsultations
          : [];
    const usingAuthoritativeDocs = Array.isArray(consultationDocs);
    const providerId = String(providerDoc._id || '').trim();
    const providerName = String(providerDoc.fullName || providerDoc.name || 'Provider').trim();
    const seenKeys = new Set();
    const results = [];

    for (const entry of sourceList) {
        if (!entry || entry.enabled === false) continue;
        if (entry.needsProfessionMapping === true) continue;

        const feeRaw = entry.feeInPaise;
        if (feeRaw === undefined || feeRaw === null || feeRaw === '' || !Number.isFinite(Number(feeRaw))) {
            continue;
        }
        const feeInPaise = Math.round(Number(feeRaw));
        if (feeInPaise < 0 || feeInPaise > 5000000) continue;

        const profId = extractCatId(entry.professionId);
        if (usingAuthoritativeDocs && !profId) continue;
        if (profId) {
            if (!approvedProfSet.has(profId)) continue;
            if (activeProfessionIds instanceof Set && !activeProfessionIds.has(profId)) continue;
        }

        const entryCatId = extractCatId(entry.categoryId);
        const entryCatSlug = slugifyCategory(entry.categorySlug || entry.categoryName || '');
        const catDoc =
            (entryCatId && activeCatsById.get(entryCatId)) ||
            (entryCatSlug && activeCatsBySlug.get(entryCatSlug)) ||
            null;
        if (!catDoc) continue;

        const catId = String(catDoc._id || entryCatId || catDoc.slug).trim();
        const catName = String(catDoc.name || entry.categoryName || '').trim();
        if (!providerId || !catId || !catName) continue;

        const dedupKey = profId ? `prof:${profId}` : `cat:${catId}`;
        if (seenKeys.has(dedupKey)) continue;
        seenKeys.add(dedupKey);

        const resolvedProfName =
            (profId && professionNameById instanceof Map && professionNameById.get(profId)) ||
            String(entry.professionName || '').trim();
        const title = resolvedProfName
            ? `${resolvedProfName} Consultation`
            : 'Consultation & Inspection';
        const consultationId = profId
            ? `consultation:${providerId}:${catId}:${profId}`
            : `consultation:${providerId}:${catId}`;

        results.push({
            consultationId,
            recordId: entry._id ? String(entry._id) : '',
            providerId,
            providerName,
            professionId: profId,
            professionName: resolvedProfName,
            categoryId: catId,
            categorySlug: String(catDoc.slug || entryCatSlug || '').trim(),
            categoryName: catName,
            categoryImage: String(catDoc.image || '').trim(),
            title,
            description: String(entry.description || '').trim(),
            priceInPaise: feeInPaise,
            price: feeInPaise / 100,
            currency: 'INR',
            pricingBasis: 'per visit',
            maxQuantity: 1,
            isConsultation: true,
        });
    }

    return results;
};

/**
 * Resolves a single active, approved consultation offering for a provider.
 * When requestedConsultationId or requestedProfessionId is supplied, matches that
 * specific offering strictly (never falling back to a different profession's fee).
 */
export const resolveProviderActiveConsultation = (
    providerDoc,
    categories = [],
    options = {}
) => {
    const list = resolveProviderActiveConsultations(providerDoc, categories, options);
    if (list.length === 0) return null;

    const reqId = String(options?.requestedConsultationId || '').trim();
    const reqProfId = String(options?.requestedProfessionId || '').trim();
    const reqCatKey = String(options?.requestedCategoryKey || '').trim().toLowerCase();

    if (reqProfId) {
        return list.find((item) => item.professionId === reqProfId) || null;
    }
    if (reqId) {
        const exact = list.find((item) => item.consultationId === reqId);
        if (exact) return exact;
        const parsed = parseConsultationKey(reqId);
        if (parsed?.professionId) {
            return list.find((item) => item.professionId === parsed.professionId) || null;
        }
        if (parsed?.categoryKey) {
            return (
                list.find(
                    (item) =>
                        item.categoryId === parsed.categoryKey ||
                        item.categorySlug === parsed.categoryKey.toLowerCase()
                ) || null
            );
        }
        return null;
    }
    if (reqCatKey) {
        return (
            list.find(
                (item) =>
                    item.categoryId === reqCatKey || item.categorySlug === reqCatKey
            ) || null
        );
    }

    return list[0];
};

/**
 * Single authoritative builder for the public provider profile catalog.
 * Combines a provider's active approved catalog links and active non-moderated
 * ProviderOffering records against the central Category/Service collections.
 * Reuses buildServiceGroupNode so fixed-price catalog pricing is never duplicated.
 * Excludes inactive, unapproved, and moderated-hidden offerings.
 */
export const buildProviderUnifiedCatalog = ({
    provider,
    offerings = [],
    categories = [],
    services = [],
    city = 'Lucknow',
} = {}) => {
    if (!provider || typeof provider !== 'object') return [];

    const activeCategoriesById = new Map();
    const activeCategoriesBySlug = new Map();
    for (const cat of Array.isArray(categories) ? categories : []) {
        if (!cat || cat.isActive === false) continue;
        const slug = String(cat.slug || slugifyCategory(cat.name || '')).toLowerCase();
        if (cat._id) activeCategoriesById.set(String(cat._id), { ...cat, slug });
        if (slug) activeCategoriesBySlug.set(slug, { ...cat, slug });
    }

    const activeServicesById = new Map();
    for (const srv of Array.isArray(services) ? services : []) {
        if (!srv || srv.businessType === 'shop' || srv.isDeleted === true || srv.isActive === false || srv.isApproved === false) continue;
        if (srv._id) activeServicesById.set(String(srv._id), srv);
    }

    const pd = provider.providerDetails || {};
    const selectedServiceIds = new Set(
        (Array.isArray(pd.selectedServices) ? pd.selectedServices : [])
            .map((id) => String(id || '').trim())
            .filter(Boolean)
    );
    const selectedOptions = Array.isArray(pd.selectedOptions) ? pd.selectedOptions : [];

    // Filter strictly to active, non-moderated offerings in active categories
    const activeOfferings = (Array.isArray(offerings) ? offerings : []).filter((off) => {
        if (!off || off.isActive === false || off.isModeratedHidden === true) return false;
        const catId = extractCatId(off.categoryId);
        if (catId && activeCategoriesById.size > 0 && !activeCategoriesById.has(catId)) {
            return false;
        }
        return true;
    });

    // Track which catalog services/sub-services/variants the provider explicitly offers
    const targetedServiceIds = new Set();
    const allowedSubIdsByService = new Map(); // serviceId -> Set(subId)
    const allowedVariantIdsBySub = new Map(); // `${serviceId}::${subId}` -> Set(variantId)
    const offeringByExactKey = new Map(); // group::sub::var -> offering
    const offeringByGroupSub = new Map(); // group::sub -> offering (when variantId empty/'base')
    const offeringByGroupOnly = new Map(); // group -> offering (when sub/variant empty)
    const matchedOfferingIds = new Set();

    const recordSelection = (srvId, subId = '', varId = '') => {
        const sId = String(srvId || '').trim();
        if (!sId || !activeServicesById.has(sId)) return;
        targetedServiceIds.add(sId);
        const subKey = String(subId || '').trim();
        const varKey = String(varId || '').trim();
        if (subKey) {
            if (!allowedSubIdsByService.has(sId)) allowedSubIdsByService.set(sId, new Set());
            allowedSubIdsByService.get(sId).add(subKey);
            if (varKey && varKey !== 'base') {
                const gsKey = `${sId}::${subKey}`;
                if (!allowedVariantIdsBySub.has(gsKey)) allowedVariantIdsBySub.set(gsKey, new Set());
                allowedVariantIdsBySub.get(gsKey).add(varKey);
            }
        } else if (varKey && varKey !== 'base') {
            // Legacy selectedOptions storing only (service, variantId) without subServiceId
            const gsKey = `${sId}::*`;
            if (!allowedVariantIdsBySub.has(gsKey)) allowedVariantIdsBySub.set(gsKey, new Set());
            allowedVariantIdsBySub.get(gsKey).add(varKey);
        }
    };

    for (const opt of selectedOptions) {
        if (!opt) continue;
        recordSelection(opt.service || opt.serviceGroupId, opt.subServiceId, opt.variantId);
    }
    for (const off of activeOfferings) {
        const gId = extractCatId(off.serviceGroupId);
        if (!gId || !activeServicesById.has(gId)) continue;
        const subId = String(off.subServiceId || '').trim();
        const varId = String(off.variantId || '').trim();
        recordSelection(gId, subId, varId);
        const summary = formatHourlyOfferingSummary(off);
        if (subId && varId && varId !== 'base') {
            offeringByExactKey.set(normalizeOfferingKey(gId, subId, varId), summary);
        } else if (subId) {
            offeringByGroupSub.set(`${gId}::${subId}`, summary);
        } else if (varId && varId !== 'base') {
            offeringByExactKey.set(normalizeOfferingKey(gId, '', varId), summary);
        } else {
            offeringByGroupOnly.set(gId, summary);
        }
    }

    const allServiceIds = new Set([...selectedServiceIds, ...targetedServiceIds]);
    const categoryBuckets = new Map(); // catSlug -> { categoryId, slug, name, image, displayOrder, serviceGroups: [] }

    const ensureCategoryBucket = (catDoc, fallbackSlug = '', fallbackName = '', fallbackImage = '') => {
        const slug = String(
            catDoc?.slug || fallbackSlug || slugifyCategory(catDoc?.name || fallbackName || '')
        ).toLowerCase();
        if (!slug) return null;
        if (!categoryBuckets.has(slug)) {
            categoryBuckets.set(slug, {
                categoryId: catDoc?._id ? String(catDoc._id) : slug,
                slug,
                name: String(catDoc?.name || fallbackName || slug).trim(),
                image: String(catDoc?.image || fallbackImage || '').trim(),
                displayOrder: Number.isFinite(Number(catDoc?.displayOrder))
                    ? Number(catDoc.displayOrder)
                    : 9999,
                serviceGroups: [],
            });
        }
        return categoryBuckets.get(slug);
    };

    for (const srvId of allServiceIds) {
        const srv = activeServicesById.get(srvId);
        if (!srv) continue;

        const srvCatId = extractCatId(srv.categoryId);
        const srvCatSlug = slugifyCategory(
            (typeof srv.categoryId === 'object' ? srv.categoryId?.slug : '') || srv.category || ''
        );
        const catDoc =
            (srvCatId && activeCategoriesById.get(srvCatId)) ||
            (srvCatSlug && activeCategoriesBySlug.get(srvCatSlug)) ||
            null;
        if (!catDoc && activeCategoriesById.size > 0) continue;

        const groupNode = buildServiceGroupNode(srv, { city, includeInactive: false });
        if (!groupNode) continue;

        const hasExplicitFilter = allowedSubIdsByService.has(srvId) || allowedVariantIdsBySub.has(`${srvId}::*`);
        const allowedSubs = allowedSubIdsByService.get(srvId) || null;
        const legacyWildcardVars = allowedVariantIdsBySub.get(`${srvId}::*`) || null;
        const groupFallbackOffering = offeringByGroupOnly.get(srvId) || null;

        const filteredSubs = [];
        for (const sub of Array.isArray(groupNode.subServices) ? groupNode.subServices : []) {
            const subId = String(sub.subServiceId || '').trim();
            if (allowedSubs && allowedSubs.size > 0 && !allowedSubs.has(subId)) {
                continue;
            }

            const rawVars = Array.isArray(sub.variants) ? sub.variants : [];
            const explicitVarFilter =
                allowedVariantIdsBySub.get(`${srvId}::${subId}`) || legacyWildcardVars || null;

            let nextVariants = rawVars;
            if (rawVars.length > 0 && hasExplicitFilter && explicitVarFilter && explicitVarFilter.size > 0) {
                nextVariants = rawVars.filter((v) => explicitVarFilter.has(String(v.variantId || '').trim()));
                if (nextVariants.length === 0) continue;
            }

            if (nextVariants.length > 0) {
                const enrichedVars = nextVariants.map((v) => {
                    const matched =
                        offeringByExactKey.get(normalizeOfferingKey(srvId, subId, v.variantId)) ||
                        offeringByExactKey.get(normalizeOfferingKey(srvId, '', v.variantId)) ||
                        null;
                    if (matched) matchedOfferingIds.add(matched._id);
                    return {
                        ...v,
                        hourlyOffering: matched,
                    };
                });
                const pricedVars = enrichedVars.filter((v) => v.isAvailable !== false && v.price !== null);
                filteredSubs.push({
                    ...sub,
                    hasVariants: true,
                    optionCount: enrichedVars.length,
                    price: null,
                    priceInPaise: null,
                    startingPrice:
                        pricedVars.length > 0
                            ? Math.min(...pricedVars.map((v) => Number(v.price)))
                            : null,
                    isAvailable: pricedVars.length > 0,
                    hourlyOffering: null,
                    variants: enrichedVars,
                });
            } else {
                const matched =
                    offeringByGroupSub.get(`${srvId}::${subId}`) ||
                    offeringByExactKey.get(normalizeOfferingKey(srvId, subId, 'base')) ||
                    groupFallbackOffering ||
                    null;
                if (matched) matchedOfferingIds.add(matched._id);
                filteredSubs.push({
                    ...sub,
                    hasVariants: false,
                    optionCount: 0,
                    hourlyOffering: matched,
                    variants: [],
                });
            }
        }

        if (filteredSubs.length === 0) continue;

        const bucket = ensureCategoryBucket(
            catDoc,
            groupNode.categorySlug,
            groupNode.categoryName,
            groupNode.image
        );
        if (!bucket) continue;

        bucket.serviceGroups.push({
            ...groupNode,
            categoryId: bucket.categoryId,
            categorySlug: bucket.slug,
            categoryName: bucket.name,
            subServices: filteredSubs,
        });
    }

    // Include standalone active hourly ProviderOfferings that aren't linked to a specific Service sub-item
    for (const off of activeOfferings) {
        const offId = String(off._id);
        if (matchedOfferingIds.has(offId)) continue;

        const catId = extractCatId(off.categoryId);
        const catObj =
            (catId && activeCategoriesById.get(catId)) ||
            (typeof off.categoryId === 'object' ? off.categoryId : null);
        const bucket = ensureCategoryBucket(
            catObj,
            catObj?.slug,
            catObj?.name || 'Services',
            catObj?.image
        );
        if (!bucket) continue;

        const summary = formatHourlyOfferingSummary(off);
        let standaloneGroup = bucket.serviceGroups.find((g) => g.isHourlyOnly === true);
        if (!standaloneGroup) {
            standaloneGroup = {
                serviceGroupId: `hourly-${bucket.slug}`,
                categoryId: bucket.categoryId,
                categorySlug: bucket.slug,
                categoryName: bucket.name,
                title: 'Hourly services',
                slug: `hourly-${bucket.slug}`,
                image: bucket.image,
                description: '',
                currency: 'INR',
                isHourlyOnly: true,
                subServices: [],
            };
            bucket.serviceGroups.push(standaloneGroup);
        }

        standaloneGroup.subServices.push({
            subServiceId: `offering-${offId}`,
            serviceGroupId: standaloneGroup.serviceGroupId,
            categoryId: bucket.categoryId,
            title: off.title,
            slug: slugifyCategory(off.title),
            image: (Array.isArray(off.portfolioImages) && off.portfolioImages[0]) || bucket.image || '',
            description: off.description || '',
            price: null,
            priceInPaise: null,
            startingPrice: null,
            hasVariants: false,
            optionCount: 0,
            currency: 'INR',
            duration: `Min ${off.minimumBookingMinutes || 60} min`,
            durationMinutes: Number(off.minimumBookingMinutes || 60),
            inclusions: [],
            exclusions: [],
            maxQuantity: 1,
            isActive: true,
            isAvailable: false,
            isHourlyOnly: true,
            hourlyOffering: summary,
            variants: [],
        });
    }

    return Array.from(categoryBuckets.values())
        .filter((cat) => cat.serviceGroups.length > 0)
        .sort((a, b) => a.displayOrder - b.displayOrder || a.name.localeCompare(b.name));
};
