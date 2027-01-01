import { resolveAsset } from './assetResolver.js';
import { getCategoryPath, getServiceCategorySlug, toCategoryId } from './catalog.js';

const normalizePrice = (entry) => {
  if (!entry) return null;
  if (
    entry.priceInPaise !== null &&
    entry.priceInPaise !== undefined &&
    Number.isFinite(Number(entry.priceInPaise))
  ) {
    return Math.round(Number(entry.priceInPaise)) / 100;
  }
  if (
    entry.pricePaise !== null &&
    entry.pricePaise !== undefined &&
    Number.isFinite(Number(entry.pricePaise))
  ) {
    return Math.round(Number(entry.pricePaise)) / 100;
  }
  if (entry.price !== null && entry.price !== undefined && entry.price !== '' && Number.isFinite(Number(entry.price))) {
    return Number(entry.price);
  }
  return null;
};

const getDurationLabel = (entry) => {
  if (!entry) return '';
  if (entry.duration) return String(entry.duration);
  if (Number.isFinite(Number(entry.durationMinutes)) && Number(entry.durationMinutes) > 0) {
    return `${Number(entry.durationMinutes)} min`;
  }
  return '';
};

const sortByOrder = (list = []) =>
  [...list].sort((a, b) => {
    const orderA = Number.isFinite(Number(a?.displayOrder)) ? Number(a.displayOrder) : 0;
    const orderB = Number.isFinite(Number(b?.displayOrder)) ? Number(b.displayOrder) : 0;
    if (orderA !== orderB) return orderA - orderB;
    return String(a?.title || a?.name || '').localeCompare(String(b?.title || b?.name || ''));
  });

/**
 * Extracts normalized active, selectable sub-services & nested variants for a Service document.
 * Checks the ORIGINAL hierarchy before pruning:
 * - Never restores inactive sub-services or inactive/unavailable variants.
 * - Never falls back to a parent/sub-service base row when all children are inactive.
 */
export const extractServiceHierarchy = (srv) => {
  const rawSubs = sortByOrder(Array.isArray(srv?.subServices) ? srv.subServices : []);
  if (rawSubs.length === 0) {
    const rawLegacyVars = Array.isArray(srv?.variants) ? srv.variants : [];
    if (rawLegacyVars.length > 0) {
      const activeLegacyVars = rawLegacyVars.filter(
        (v) => v && v.isActive !== false && v.isAvailable !== false
      );
      if (activeLegacyVars.length === 0) {
        return {
          subServices: [],
          legacyVariants: [],
          hasActiveSelectable: false,
          previewMode: false,
          lowestPrice: null,
          pricedCount: 0,
          hasMultiplePrices: false,
          chips: [],
        };
      }
      const prices = activeLegacyVars
        .map((v) => normalizePrice(v))
        .filter((p) => p !== null);
      return {
        subServices: [],
        legacyVariants: activeLegacyVars,
        hasActiveSelectable: true,
        previewMode: false,
        lowestPrice: prices.length > 0 ? Math.min(...prices) : null,
        pricedCount: prices.length,
        hasMultiplePrices: new Set(prices).size > 1 || prices.length > 1,
        chips: activeLegacyVars.map((v, idx) => ({
          key: v._id ? String(v._id) : `legacy-${idx}`,
          label: v.title || v.name,
          price: normalizePrice(v),
          isBookable: normalizePrice(v) !== null,
          isVariant: true,
        })),
      };
    }

    const ownPrice = normalizePrice(srv);
    const hasLegacyPrice = ownPrice !== null && ownPrice > 0;
    return {
      subServices: [],
      legacyVariants: [],
      hasActiveSelectable: true,
      previewMode: false,
      lowestPrice: hasLegacyPrice ? ownPrice : null,
      pricedCount: hasLegacyPrice ? 1 : 0,
      hasMultiplePrices: false,
      chips: [],
    };
  }

  const activeSubs = rawSubs.filter((s) => s && s.isActive !== false && s.isAvailable !== false);
  const bookablePrices = [];
  const chips = [];
  const subServices = [];

  for (let sIdx = 0; sIdx < activeSubs.length; sIdx += 1) {
    const sub = activeSubs[sIdx];
    const rawVars = sortByOrder(Array.isArray(sub.variants) ? sub.variants : []);
    const activeVars = rawVars.filter((v) => v && v.isActive !== false && v.isAvailable !== false);

    // Sub-service with variants whose variants are ALL inactive -> hide completely (no base fallback!)
    if (rawVars.length > 0 && activeVars.length === 0) {
      continue;
    }

    const variants = activeVars.map((v, vIdx) => {
      const vPrice = normalizePrice(v);
      const isBookable = vPrice !== null;
      if (isBookable) bookablePrices.push(vPrice);
      const label = v.title || v.name || `Option ${vIdx + 1}`;
      chips.push({
        key: v._id ? String(v._id) : `sub-${sIdx}-var-${vIdx}`,
        label,
        parentTitle: sub.title,
        price: isBookable ? vPrice : null,
        isBookable,
        isVariant: true,
      });
      return {
        variantId: v._id ? String(v._id) : v.slug || `var-${sIdx}-${vIdx}`,
        title: label,
        slug: v.slug || toCategoryId(label),
        description: v.description || sub.description || '',
        image: v.image || '',
        secondaryImage: v.secondaryImage || '',
        duration: getDurationLabel(v) || getDurationLabel(sub),
        maxQuantity:
          Number.isInteger(Number(v.maxQuantity)) && Number(v.maxQuantity) >= 1
            ? Number(v.maxQuantity)
            : 10,
        price: vPrice,
        isActive: true,
        isBookable,
      };
    });

    const subPrice = normalizePrice(sub);
    const hasVariants = rawVars.length > 0;
    const isBookable = !hasVariants && subPrice !== null;

    if (isBookable) bookablePrices.push(subPrice);

    if (!hasVariants) {
      chips.push({
        key: sub._id ? String(sub._id) : `sub-${sIdx}`,
        label: sub.title,
        parentTitle: srv.title,
        price: isBookable ? subPrice : null,
        isBookable,
        isVariant: false,
      });
    }

    subServices.push({
      subServiceId: sub._id ? String(sub._id) : sub.slug || `sub-${sIdx}`,
      title: sub.title,
      slug: sub.slug || toCategoryId(sub.title),
      description: sub.description || '',
      image: sub.image || '',
      secondaryImage: sub.secondaryImage || '',
      duration: getDurationLabel(sub),
      maxQuantity:
        Number.isInteger(Number(sub.maxQuantity)) && Number(sub.maxQuantity) >= 1
          ? Number(sub.maxQuantity)
          : 10,
      price: hasVariants ? null : subPrice,
      hasVariants,
      isActive: true,
      isBookable,
      variants,
    });
  }

  const uniquePrices = [...new Set(bookablePrices)];
  const lowestPrice = bookablePrices.length > 0 ? Math.min(...bookablePrices) : null;

  return {
    subServices,
    hasActiveSelectable: subServices.length > 0,
    previewMode: false,
    lowestPrice,
    pricedCount: bookablePrices.length,
    hasMultiplePrices: uniquePrices.length > 1 || bookablePrices.length > 1,
    chips,
  };
};

export const normalizeAssetSrc = (value = '') => {
  const trimmed = String(value || '').trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed) || trimmed.startsWith('data:')) return trimmed;
  return resolveAsset(trimmed);
};

/**
 * Builds homepage shelf cards directly from live database services and categories.
 * Priced/bookable service groups sort first so active Lucknow offerings appear immediately.
 * - When `secondaryImageOnly` is true, renders strictly the saved secondary cover image
 *   (falling back to DB primary image on load error if a path is missing) and omits items without one.
 * - When `dbImageOnly` is true, renders strictly the saved DB primary image (`images[0]`)
 *   with zero local artwork substitution, omitting items that have no DB primary image.
 */
export const buildHomeCategoryCards = (
  services = [],
  categories = [],
  { categoryMatcher, sectionLabel = 'Services', secondaryImageOnly = false, dbImageOnly = false }
) => {
  if (!Array.isArray(services) || !categoryMatcher) return [];

  const matched = services.filter((srv) => {
    if (!srv || srv.businessType === 'shop' || srv.isActive === false) return false;
    const catText = `${srv.category || ''} ${srv.categoryId?.name || ''} ${srv.categoryId?.slug || ''}`.toLowerCase();
    return categoryMatcher.test(catText);
  });

  const cards = matched.map((srv) => {
    const hierarchy = extractServiceHierarchy(srv);
    if (!hierarchy.hasActiveSelectable) {
      return null;
    }
    const catSlug = getServiceCategorySlug(srv);
    const matchedCat = categories.find(
      (c) => c.categoryId === catSlug || c.slug === catSlug
    );
    const categoryName = matchedCat?.name || srv.categoryId?.name || srv.category || sectionLabel;
    const categoryPath = getCategoryPath(matchedCat?.categoryId || catSlug, srv._id);

    const dbPrimary = normalizeAssetSrc(srv.images?.[0] || '');
    const ownSecondary = normalizeAssetSrc(srv.secondaryImage || srv.images?.[1] || '');
    const secondaryImage = ownSecondary;

    if (secondaryImageOnly && !secondaryImage) {
      return null;
    }

    if (dbImageOnly && !secondaryImageOnly && !dbPrimary) {
      return null;
    }

    const image = secondaryImageOnly
      ? secondaryImage
      : dbImageOnly
      ? dbPrimary
      : secondaryImage || dbPrimary;

    const priceInfo =
      hierarchy.lowestPrice !== null
        ? {
            price: hierarchy.lowestPrice,
            isStartingAt: hierarchy.hasMultiplePrices || hierarchy.chips.length > 1,
          }
        : null;

    const variantChipCount = hierarchy.chips.filter((c) => c.isVariant).length;
    const optionCount = hierarchy.chips.length || hierarchy.subServices.length;
    const optionNoun =
      variantChipCount > 0
        ? variantChipCount === 1
          ? 'variant'
          : 'variants'
        : optionCount === 1
        ? 'subcategory'
        : 'subcategories';

    return {
      id: String(srv._id),
      title: srv.title,
      image,
      primaryImage: dbPrimary,
      secondaryImage,
      categoryName,
      categoryPath,
      currency: srv.currency || 'INR',
      priceInfo,
      isBookable: Boolean(priceInfo),
      chips: hierarchy.chips,
      optionCount,
      optionNoun,
      previewMode: hierarchy.previewMode,
      displayOrder: Number.isFinite(Number(srv.displayOrder)) ? Number(srv.displayOrder) : 0,
      catalogState: {
        exactService: srv,
        priceInfo,
        isExactMatch: true,
        subServices: [srv],
        categoryPath,
        categoryName,
      },
    };
  }).filter(Boolean);

  return cards.sort((a, b) => {
    if (a.isBookable !== b.isBookable) return a.isBookable ? -1 : 1;
    if (a.displayOrder !== b.displayOrder) return a.displayOrder - b.displayOrder;
    return a.title.localeCompare(b.title);
  });
};
