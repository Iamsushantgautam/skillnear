const GENERIC_PLACEHOLDERS = new Set([
    'standard',
    'standard service',
    'standard service (per hr)',
    'standard (per hr)',
    'base',
]);

export const isGenericVariantLabel = (value = '') => {
    const normalized = String(value || '').trim().toLowerCase();
    return !normalized || GENERIC_PLACEHOLDERS.has(normalized);
};

/**
 * Resolves the exact selected terminal (leaf) item name strictly from structured fields.
 * Never splits concatenated strings or infers names by parsing separators.
 */
export const resolveItemLeafName = (item, fallback = 'Service') => {
    if (!item || typeof item !== 'object') return fallback;

    const parentNames = new Set(
        [item.serviceTitle, item.subServiceTitle]
            .map((v) => String(v || '').trim().toLowerCase())
            .filter(Boolean)
    );
    const hasSpecificVariantId = (() => {
        const vid = String(item.variantId || '').trim().toLowerCase();
        return Boolean(vid && vid !== 'base' && vid !== 'standard');
    })();

    const candidateLeaf = [item.leafName, item.itemName, item.variantTitle, item.variantName]
        .map((v) => String(v || '').trim())
        .filter((v) => !isGenericVariantLabel(v));

    // Prefer a non-parent leaf label when ancestor titles also appear in a legacy field
    const nonParent = candidateLeaf.find((v) => !parentNames.has(v.toLowerCase()));
    if (nonParent) return nonParent;

    if (!hasSpecificVariantId && candidateLeaf.length > 0) return candidateLeaf[0];

    const subServiceTitle = String(item.subServiceTitle || '').trim();
    if (!hasSpecificVariantId && subServiceTitle) return subServiceTitle;

    if (candidateLeaf.length > 0) return candidateLeaf[0];
    if (subServiceTitle) return subServiceTitle;

    const serviceTitle = String(item.serviceTitle || item.title || '').trim();
    if (serviceTitle) return serviceTitle;

    return fallback;
};

/**
 * Resolves the main category label strictly from structured category metadata.
 */
export const resolveItemCategory = (item, booking = null, fallback = '') => {
    const fromItem =
        String(item?.category || '').trim() ||
        (item?.service?.categoryId && typeof item.service.categoryId === 'object'
            ? String(item.service.categoryId.name || '').trim()
            : '') ||
        String(item?.service?.category || '').trim();
    if (fromItem) return fromItem;

    if (booking && typeof booking === 'object') {
        const fromBooking =
            (booking.category && typeof booking.category === 'object'
                ? String(booking.category.name || '').trim()
                : '') ||
            (booking.service?.categoryId && typeof booking.service.categoryId === 'object'
                ? String(booking.service.categoryId.name || '').trim()
                : '') ||
            String(booking.service?.category || '').trim();
        if (fromBooking) return fromBooking;
    }

    return fallback;
};
