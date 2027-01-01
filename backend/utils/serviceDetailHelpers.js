import { isSafeAssetUrl } from './catalogHelpers.js';

export const MAX_GALLERY_IMAGES = 12;
export const MAX_COVER_BANNER_IMAGES = 10;
export const MAX_PROCESS_IMAGES = 10;
export const MAX_PROCESS_STEPS = 12;
export const MAX_PROMISE_ITEMS = 12;
export const MAX_FAQ_ITEMS = 20;

const ALLOWED_PROMISE_ICONS = new Set([
    'shield',
    'check',
    'clock',
    'badge',
    'wrench',
    'sparkles',
    'lock',
    'wallet',
]);

const ASSET_ERROR = 'Image must be a valid https:// URL or relative web path.';

const toBoundedOrder = (val, fallback = 0) => {
    const num = Number(val);
    return Number.isFinite(num) ? Math.trunc(num) : fallback;
};

const cleanUrl = (raw, label, errors) => {
    const val = String(raw || '').trim();
    if (!val) return '';
    if (!isSafeAssetUrl(val)) {
        errors[label] = ASSET_ERROR;
        return '';
    }
    return val;
};

export const normalizeSubServiceKey = (raw = 'base') => {
    const clean = String(raw || '').trim();
    return clean || 'base';
};

export const normalizeBannerSlides = (rawList = [], legacySingleImage = '') => {
    const cleaned = Array.isArray(rawList)
        ? rawList
              .filter((s) => s && String(typeof s === 'string' ? s : s.url || '').trim())
              .map((s, idx) =>
                  typeof s === 'string'
                      ? {
                            url: s.trim(),
                            alt: '',
                            title: '',
                            description: '',
                            displayOrder: idx,
                        }
                      : {
                            ...(s._id ? { _id: s._id } : {}),
                            url: String(s.url || '').trim(),
                            alt: String(s.alt || '').trim(),
                            title: String(s.title || '').trim(),
                            description: String(s.description || '').trim(),
                            displayOrder: toBoundedOrder(s.displayOrder, idx),
                        }
              )
              .sort((a, b) => a.displayOrder - b.displayOrder)
              .map((s, idx) => ({ ...s, displayOrder: idx }))
        : [];
    if (cleaned.length > 0) return cleaned;

    const legacy = String(legacySingleImage || '').trim();
    if (!legacy) return [];
    return [
        {
            url: legacy,
            alt: '',
            title: '',
            description: '',
            displayOrder: 0,
        },
    ];
};

const validateBannerSlides = (rawList, fieldPrefix, maxCount, label, errors) => {
    const arr = Array.isArray(rawList) ? rawList : [];
    if (arr.length > maxCount) {
        errors[fieldPrefix] = `${label} supports at most ${maxCount} images.`;
    }
    const out = [];
    for (let i = 0; i < Math.min(arr.length, maxCount); i += 1) {
        const entry = arr[i];
        const rawUrl = typeof entry === 'string' ? entry : entry?.url;
        const url = cleanUrl(rawUrl, `${fieldPrefix}.${i}.url`, errors);
        if (!url) continue;
        out.push({
            url,
            alt: String(typeof entry === 'object' ? entry?.alt || '' : '').trim().slice(0, 160),
            title: String(typeof entry === 'object' ? entry?.title || '' : '').trim().slice(0, 120),
            description: String(typeof entry === 'object' ? entry?.description || '' : '').trim().slice(0, 280),
            displayOrder: toBoundedOrder(typeof entry === 'object' ? entry?.displayOrder : i, i),
        });
    }
    out.sort((a, b) => a.displayOrder - b.displayOrder);
    out.forEach((s, idx) => { s.displayOrder = idx; });
    return out;
};

export const getDefaultDetailConfig = () => ({
    displayDescription: '',
    galleryImages: [],
    coverBanner: {
        enabled: false,
        images: [],
    },
    howItWorks: {
        visible: true,
        title: 'How it works',
        displayOrder: 1,
        image: '',
        imagesEnabled: true,
        images: [],
        steps: [],
    },
    topTechnicians: {
        visible: true,
        title: 'Top technicians',
        displayOrder: 2,
        image: '',
        headline: '',
        description: '',
        showEligibleProviders: true,
    },
    ourPromises: {
        visible: true,
        title: 'Our promises',
        displayOrder: 3,
        image: '',
        items: [],
    },
    faqs: {
        visible: true,
        title: 'Frequently asked questions',
        displayOrder: 4,
        image: '',
        items: [],
    },
    reviews: {
        visible: true,
        title: 'Customer reviews',
        displayOrder: 5,
    },
});

/**
 * Validates and sanitizes admin ServiceDetail input.
 * Rejects unsafe media URLs and enforces reasonable item caps.
 */
export const validateServiceDetailInput = (body = {}) => {
    const errors = {};
    const defaults = getDefaultDetailConfig();

    const displayDescription = String(body.displayDescription || '').trim().slice(0, 2000);

    // Gallery images
    const rawGallery = Array.isArray(body.galleryImages) ? body.galleryImages : [];
    if (rawGallery.length > MAX_GALLERY_IMAGES) {
        errors.galleryImages = `Gallery supports at most ${MAX_GALLERY_IMAGES} images.`;
    }
    const galleryImages = [];
    for (let i = 0; i < Math.min(rawGallery.length, MAX_GALLERY_IMAGES); i += 1) {
        const img = rawGallery[i];
        const url = cleanUrl(typeof img === 'string' ? img : img?.url, `galleryImages.${i}`, errors);
        if (!url) continue;
        galleryImages.push({
            url,
            alt: String(typeof img === 'object' ? img?.alt || '' : '').trim().slice(0, 160),
            isCover: Boolean(typeof img === 'object' && img?.isCover),
            displayOrder: toBoundedOrder(typeof img === 'object' ? img?.displayOrder : i, i),
        });
    }
    galleryImages.sort((a, b) => a.displayOrder - b.displayOrder);
    if (galleryImages.length > 0) {
        const coverIdx = galleryImages.findIndex((g) => g.isCover);
        const activeCover = coverIdx >= 0 ? coverIdx : 0;
        galleryImages.forEach((g, idx) => {
            g.isCover = idx === activeCover;
            g.displayOrder = idx;
        });
    }

    // Top Cover Banner (independent optional landscape carousel)
    const rawCover = body.coverBanner && typeof body.coverBanner === 'object' ? body.coverBanner : {};
    const coverImages = validateBannerSlides(
        rawCover.images,
        'coverBanner.images',
        MAX_COVER_BANNER_IMAGES,
        'Cover Banner',
        errors
    );
    const coverBanner = {
        enabled: Boolean(rawCover.enabled),
        images: coverImages,
    };

    // How It Works
    const rawHow = body.howItWorks && typeof body.howItWorks === 'object' ? body.howItWorks : {};
    const rawSteps = Array.isArray(rawHow.steps) ? rawHow.steps : [];
    if (rawSteps.length > MAX_PROCESS_STEPS) {
        errors.howItWorks = `How it works supports at most ${MAX_PROCESS_STEPS} steps.`;
    }
    const steps = [];
    for (let i = 0; i < Math.min(rawSteps.length, MAX_PROCESS_STEPS); i += 1) {
        const st = rawSteps[i];
        if (!st || typeof st !== 'object') continue;
        const title = String(st.title || '').trim().slice(0, 120);
        const description = String(st.description || '').trim().slice(0, 500);
        const image = cleanUrl(st.image, `howItWorks.steps.${i}.image`, errors);
        if (!title && !description) continue;
        if (!title) {
            errors[`howItWorks.steps.${i}.title`] = `Step #${i + 1} requires a title.`;
            continue;
        }
        steps.push({
            title,
            description,
            image,
            displayOrder: toBoundedOrder(st.displayOrder, i),
        });
    }
    steps.sort((a, b) => a.displayOrder - b.displayOrder);
    steps.forEach((s, idx) => { s.displayOrder = idx; });

    const legacyHowImg = cleanUrl(rawHow.image, 'howItWorks.image', errors);
    const hasExplicitHowImages = Array.isArray(rawHow.images);
    const processImages = hasExplicitHowImages
        ? validateBannerSlides(
              rawHow.images,
              'howItWorks.images',
              MAX_PROCESS_IMAGES,
              'How It Works Images',
              errors
          )
        : normalizeBannerSlides([], legacyHowImg);

    const howItWorks = {
        visible: rawHow.visible !== undefined ? Boolean(rawHow.visible) : defaults.howItWorks.visible,
        title: String(rawHow.title || defaults.howItWorks.title).trim().slice(0, 80) || defaults.howItWorks.title,
        displayOrder: toBoundedOrder(rawHow.displayOrder, defaults.howItWorks.displayOrder),
        image: hasExplicitHowImages ? (processImages[0]?.url || '') : legacyHowImg,
        imagesEnabled: rawHow.imagesEnabled !== undefined ? Boolean(rawHow.imagesEnabled) : defaults.howItWorks.imagesEnabled,
        images: processImages,
        steps,
    };

    // Top Technicians
    const rawTech = body.topTechnicians && typeof body.topTechnicians === 'object' ? body.topTechnicians : {};
    const topTechnicians = {
        visible: rawTech.visible !== undefined ? Boolean(rawTech.visible) : defaults.topTechnicians.visible,
        title: String(rawTech.title || defaults.topTechnicians.title).trim().slice(0, 80) || defaults.topTechnicians.title,
        displayOrder: toBoundedOrder(rawTech.displayOrder, defaults.topTechnicians.displayOrder),
        image: cleanUrl(rawTech.image, 'topTechnicians.image', errors),
        headline: String(rawTech.headline || '').trim().slice(0, 120),
        description: String(rawTech.description || '').trim().slice(0, 600),
        showEligibleProviders: rawTech.showEligibleProviders !== undefined
            ? Boolean(rawTech.showEligibleProviders)
            : defaults.topTechnicians.showEligibleProviders,
    };

    // Our Promises
    const rawPromises = body.ourPromises && typeof body.ourPromises === 'object' ? body.ourPromises : {};
    const rawPromiseItems = Array.isArray(rawPromises.items) ? rawPromises.items : [];
    if (rawPromiseItems.length > MAX_PROMISE_ITEMS) {
        errors.ourPromises = `Our promises supports at most ${MAX_PROMISE_ITEMS} items.`;
    }
    const promiseItems = [];
    for (let i = 0; i < Math.min(rawPromiseItems.length, MAX_PROMISE_ITEMS); i += 1) {
        const item = rawPromiseItems[i];
        if (!item || typeof item !== 'object') continue;
        const title = String(item.title || '').trim().slice(0, 100);
        const description = String(item.description || '').trim().slice(0, 320);
        const image = cleanUrl(item.image, `ourPromises.items.${i}.image`, errors);
        const iconRaw = String(item.icon || 'shield').trim().toLowerCase();
        const icon = ALLOWED_PROMISE_ICONS.has(iconRaw) ? iconRaw : 'shield';
        if (!title && !description) continue;
        if (!title) {
            errors[`ourPromises.items.${i}.title`] = `Promise #${i + 1} requires a title.`;
            continue;
        }
        promiseItems.push({
            title,
            description,
            icon,
            image,
            displayOrder: toBoundedOrder(item.displayOrder, i),
        });
    }
    promiseItems.sort((a, b) => a.displayOrder - b.displayOrder);
    promiseItems.forEach((p, idx) => { p.displayOrder = idx; });

    const ourPromises = {
        visible: rawPromises.visible !== undefined ? Boolean(rawPromises.visible) : defaults.ourPromises.visible,
        title: String(rawPromises.title || defaults.ourPromises.title).trim().slice(0, 80) || defaults.ourPromises.title,
        displayOrder: toBoundedOrder(rawPromises.displayOrder, defaults.ourPromises.displayOrder),
        image: cleanUrl(rawPromises.image, 'ourPromises.image', errors),
        items: promiseItems,
    };

    // FAQs
    const rawFaqs = body.faqs && typeof body.faqs === 'object' ? body.faqs : {};
    const rawFaqItems = Array.isArray(rawFaqs.items) ? rawFaqs.items : [];
    if (rawFaqItems.length > MAX_FAQ_ITEMS) {
        errors.faqs = `FAQs support at most ${MAX_FAQ_ITEMS} items.`;
    }
    const faqItems = [];
    for (let i = 0; i < Math.min(rawFaqItems.length, MAX_FAQ_ITEMS); i += 1) {
        const item = rawFaqItems[i];
        if (!item || typeof item !== 'object') continue;
        const question = String(item.question || '').trim().slice(0, 220);
        const answer = String(item.answer || '').trim().slice(0, 1000);
        if (!question && !answer) continue;
        if (!question || !answer) {
            errors[`faqs.items.${i}`] = `FAQ #${i + 1} requires both a question and an answer.`;
            continue;
        }
        faqItems.push({
            question,
            answer,
            displayOrder: toBoundedOrder(item.displayOrder, i),
        });
    }
    faqItems.sort((a, b) => a.displayOrder - b.displayOrder);
    faqItems.forEach((f, idx) => { f.displayOrder = idx; });

    const faqs = {
        visible: rawFaqs.visible !== undefined ? Boolean(rawFaqs.visible) : defaults.faqs.visible,
        title: String(rawFaqs.title || defaults.faqs.title).trim().slice(0, 80) || defaults.faqs.title,
        displayOrder: toBoundedOrder(rawFaqs.displayOrder, defaults.faqs.displayOrder),
        image: cleanUrl(rawFaqs.image, 'faqs.image', errors),
        items: faqItems,
    };

    // Reviews section display configuration (never creates fake reviews)
    const rawReviews = body.reviews && typeof body.reviews === 'object' ? body.reviews : {};
    const reviews = {
        visible: rawReviews.visible !== undefined ? Boolean(rawReviews.visible) : defaults.reviews.visible,
        title: String(rawReviews.title || defaults.reviews.title).trim().slice(0, 80) || defaults.reviews.title,
        displayOrder: toBoundedOrder(rawReviews.displayOrder, defaults.reviews.displayOrder),
    };

    return {
        data: {
            displayDescription,
            galleryImages,
            coverBanner,
            howItWorks,
            topTechnicians,
            ourPromises,
            faqs,
            reviews,
        },
        errors,
        isValid: Object.keys(errors).length === 0,
    };
};

/**
 * Builds the ordered gallery array for the modal slider.
 * 1. Admin gallery images (cover first, sorted by displayOrder).
 * 2. Fallback to the item's own [secondaryImage, image], deduplicated.
 * 3. Empty array when no images exist (modal hides the slider cleanly).
 */
export const buildDetailGallery = (detailDoc, itemNode = null) => {
    const rawGallery = Array.isArray(detailDoc?.galleryImages)
        ? detailDoc.galleryImages.filter((g) => String(g?.url || '').trim())
        : [];
    if (rawGallery.length > 0) {
        const sorted = [...rawGallery].sort((a, b) => {
            if (Boolean(a.isCover) !== Boolean(b.isCover)) return a.isCover ? -1 : 1;
            return Number(a.displayOrder || 0) - Number(b.displayOrder || 0);
        });
        return sorted.map((g, idx) => ({
            url: String(g.url).trim(),
            alt: String(g.alt || itemNode?.title || '').trim(),
            isCover: idx === 0,
        }));
    }

    const candidates = [itemNode?.secondaryImage, itemNode?.image]
        .map((u) => String(u || '').trim())
        .filter(Boolean);
    const unique = [...new Set(candidates)];
    return unique.map((url, idx) => ({
        url,
        alt: String(itemNode?.title || '').trim(),
        isCover: idx === 0,
    }));
};

/**
 * Builds ordered public sections descriptor so the modal renders strictly
 * active, configured sections without empty placeholders or hardcoded claims.
 */
export const buildCoverBanner = (detailDoc) => {
    const raw = detailDoc?.coverBanner;
    const images = normalizeBannerSlides(raw?.images, '');
    return {
        enabled: Boolean(raw?.enabled) && images.length > 0,
        images,
    };
};

export const buildPublicDetailSections = (detailDoc, { reviews = [] } = {}) => {
    const cfg = detailDoc || getDefaultDetailConfig();
    const sections = [];

    const howSteps = Array.isArray(cfg.howItWorks?.steps) ? cfg.howItWorks.steps : [];
    const howImagesEnabled = cfg.howItWorks?.imagesEnabled !== false;
    const howImages = howImagesEnabled
        ? normalizeBannerSlides(cfg.howItWorks?.images, cfg.howItWorks?.image)
        : [];
    if (cfg.howItWorks?.visible !== false && (howSteps.length > 0 || howImages.length > 0)) {
        sections.push({
            key: 'howItWorks',
            title: cfg.howItWorks.title || 'Our process',
            displayOrder: Number(cfg.howItWorks.displayOrder ?? 1),
            image: String(cfg.howItWorks.image || '').trim(),
            imagesEnabled: howImagesEnabled,
            images: howImages,
            steps: [...howSteps].sort((a, b) => Number(a.displayOrder || 0) - Number(b.displayOrder || 0)),
        });
    }

    const techImage = String(cfg.topTechnicians?.image || '').trim();
    if (cfg.topTechnicians?.visible !== false && techImage) {
        sections.push({
            key: 'topTechnicians',
            title: cfg.topTechnicians.title || 'Top technicians',
            displayOrder: Number(cfg.topTechnicians.displayOrder ?? 2),
            image: techImage,
        });
    }

    if (cfg.ourPromises?.visible !== false && Array.isArray(cfg.ourPromises?.items) && cfg.ourPromises.items.length > 0) {
        sections.push({
            key: 'ourPromises',
            title: cfg.ourPromises.title || 'Our promises',
            displayOrder: Number(cfg.ourPromises.displayOrder ?? 3),
            image: String(cfg.ourPromises.image || '').trim(),
            items: [...cfg.ourPromises.items].sort((a, b) => Number(a.displayOrder || 0) - Number(b.displayOrder || 0)),
        });
    }

    if (cfg.faqs?.visible !== false && Array.isArray(cfg.faqs?.items) && cfg.faqs.items.length > 0) {
        sections.push({
            key: 'faqs',
            title: cfg.faqs.title || 'Frequently asked questions',
            displayOrder: Number(cfg.faqs.displayOrder ?? 4),
            image: String(cfg.faqs.image || '').trim(),
            items: [...cfg.faqs.items].sort((a, b) => Number(a.displayOrder || 0) - Number(b.displayOrder || 0)),
        });
    }

    if (cfg.reviews?.visible !== false && reviews.length > 0) {
        sections.push({
            key: 'reviews',
            title: cfg.reviews.title || 'Customer reviews',
            displayOrder: Number(cfg.reviews.displayOrder ?? 5),
        });
    }

    return sections.sort((a, b) => a.displayOrder - b.displayOrder);
};
