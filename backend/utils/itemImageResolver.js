const HEX_OBJECT_ID_RE = /^[a-f0-9]{24}$/i;

const cleanUrl = (value) => String(value || '').trim();

const extractServiceOwnImages = (serviceDoc) => ({
    image: cleanUrl(serviceDoc?.images?.[0]?.url || serviceDoc?.images?.[0] || ''),
    secondaryImage: cleanUrl(
        serviceDoc?.secondaryImage || serviceDoc?.images?.[1]?.url || serviceDoc?.images?.[1] || ''
    ),
});

/**
 * Resolves the exact catalog node's own `{ image, secondaryImage }` strictly from
 * its matching `subServiceId` / `variantId` (or standalone `serviceDoc` ONLY when it
 * has no sub-services or variants). Never falls back to parent service or category covers.
 */
export const resolveExactItemImagesFromService = (serviceDoc, item) => {
    if (!serviceDoc || typeof serviceDoc !== 'object' || !item || typeof item !== 'object') {
        return { image: '', secondaryImage: '' };
    }

    const subId = String(item.subServiceId || '').trim();
    const varId = String(item.variantId || '').trim();
    const varLower = varId.toLowerCase();
    const hasSpecificVar = Boolean(varId && varLower !== 'base' && varLower !== 'standard');
    const subs = Array.isArray(serviceDoc.subServices) ? serviceDoc.subServices : [];
    const topVars = Array.isArray(serviceDoc.variants) ? serviceDoc.variants : [];

    if (subs.length > 0) {
        if (!subId) return { image: '', secondaryImage: '' };
        const sub = subs.find(
            (s) =>
                (s._id && String(s._id) === subId) ||
                String(s.slug || '').toLowerCase() === subId.toLowerCase()
        );
        if (!sub) return { image: '', secondaryImage: '' };
        const subVars = Array.isArray(sub.variants) ? sub.variants : [];
        if (hasSpecificVar && subVars.length > 0) {
            const matchedVar = subVars.find(
                (v) =>
                    (v._id && String(v._id) === varId) ||
                    String(v.slug || '').toLowerCase() === varLower ||
                    String(v.title || v.name || '').trim().toLowerCase() === varLower
            );
            if (!matchedVar) return { image: '', secondaryImage: '' };
            return {
                image: cleanUrl(matchedVar.image),
                secondaryImage: cleanUrl(matchedVar.secondaryImage),
            };
        }
        return {
            image: cleanUrl(sub.image),
            secondaryImage: cleanUrl(sub.secondaryImage),
        };
    }

    if (hasSpecificVar && topVars.length > 0) {
        const matchedVar = topVars.find(
            (v) =>
                (v._id && String(v._id) === varId) ||
                String(v.slug || '').toLowerCase() === varLower ||
                String(v.title || v.name || '').trim().toLowerCase() === varLower
        );
        if (!matchedVar) return { image: '', secondaryImage: '' };
        return {
            image: cleanUrl(matchedVar.image),
            secondaryImage: cleanUrl(matchedVar.secondaryImage),
        };
    }

    if (topVars.length === 0 && subs.length === 0) {
        return extractServiceOwnImages(serviceDoc);
    }

    return { image: '', secondaryImage: '' };
};

const getItemServiceId = (item) => {
    const raw = item?.serviceGroupId || item?.serviceId || item?.service?._id || item?.service || '';
    const str = String(raw || '').trim();
    return HEX_OBJECT_ID_RE.test(str) ? str : '';
};

const needsImageHydration = (item) =>
    item &&
    typeof item === 'object' &&
    !cleanUrl(item.image) &&
    !cleanUrl(item.secondaryImage) &&
    !item.isConsultation &&
    Boolean(getItemServiceId(item));

/**
 * Pure helper to fill missing `image` / `secondaryImage` on legacy cart or booking snapshots
 * without overwriting historical names, prices, quantities, or existing image fields.
 */
export const hydrateItemsWithOwnImages = (items = [], servicesById = new Map()) => {
    if (!Array.isArray(items) || items.length === 0) return items;
    return items.map((item) => {
        if (!needsImageHydration(item)) return item;
        const serviceDoc = servicesById.get(getItemServiceId(item));
        if (!serviceDoc) return item;
        const { image, secondaryImage } = resolveExactItemImagesFromService(serviceDoc, item);
        if (!image && !secondaryImage) return item;
        return {
            ...(typeof item.toObject === 'function' ? item.toObject() : item),
            image,
            secondaryImage,
        };
    });
};

const loadServicesMap = async (ids, ServiceModel) => {
    const uniqueIds = [...new Set(ids.filter((id) => HEX_OBJECT_ID_RE.test(id)))];
    if (uniqueIds.length === 0 || !ServiceModel || typeof ServiceModel.find !== 'function') {
        return new Map();
    }
    const docs = await ServiceModel.find({ _id: { $in: uniqueIds } })
        .select('_id images secondaryImage subServices variants')
        .lean()
        .catch(() => []);
    return new Map(docs.map((d) => [String(d._id), d]));
};

export const hydrateCartItemsImages = async (items = [], ServiceModel) => {
    if (!Array.isArray(items) || items.length === 0) return items;
    const ids = items.filter(needsImageHydration).map(getItemServiceId);
    if (ids.length === 0) return items;
    const servicesById = await loadServicesMap(ids, ServiceModel);
    return hydrateItemsWithOwnImages(items, servicesById);
};

export const hydrateBookingsItemImages = async (bookings = [], ServiceModel) => {
    if (!Array.isArray(bookings) || bookings.length === 0) return bookings;
    const ids = [];
    for (const b of bookings) {
        const items = Array.isArray(b?.items) ? b.items : [];
        for (const it of items) {
            if (needsImageHydration(it)) ids.push(getItemServiceId(it));
        }
    }
    if (ids.length === 0) return bookings;
    const servicesById = await loadServicesMap(ids, ServiceModel);
    return bookings.map((b) => {
        const raw = typeof b?.toObject === 'function' ? b.toObject() : b;
        if (!Array.isArray(raw?.items) || raw.items.length === 0) return b;
        if (!raw.items.some(needsImageHydration)) return b;
        return {
            ...raw,
            items: hydrateItemsWithOwnImages(raw.items, servicesById),
        };
    });
};
