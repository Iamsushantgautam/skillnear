import HomeSection from '../models/HomeSection.js';
import Category from '../models/Category.js';
import Service from '../models/Service.js';
import { isSafeAssetUrl, slugifyCategory, filterServiceVisibleHierarchy } from '../utils/catalogHelpers.js';
import { isValidObjectId } from '../utils/security.js';

const normalizePrice = (entry) => {
    if (!entry) return null;
    if (entry.priceInPaise !== null && entry.priceInPaise !== undefined && Number.isFinite(Number(entry.priceInPaise))) {
        return Math.round(Number(entry.priceInPaise)) / 100;
    }
    if (entry.pricePaise !== null && entry.pricePaise !== undefined && Number.isFinite(Number(entry.pricePaise))) {
        return Math.round(Number(entry.pricePaise)) / 100;
    }
    if (entry.price !== null && entry.price !== undefined && entry.price !== '' && Number.isFinite(Number(entry.price))) {
        return Number(entry.price);
    }
    return null;
};

const pickImage = (primary = '', secondary = '', preference = 'primary', custom = '') => {
    const c = String(custom || '').trim();
    if (c) return c;
    const p = String(primary || '').trim();
    const s = String(secondary || '').trim();
    if (preference === 'secondary') return s;
    if (preference === 'auto') return s || p;
    return p;
};

const isSafeSeeAllPath = (value = '') => {
    const trimmed = String(value || '').trim();
    if (!trimmed) return true;
    return trimmed.startsWith('/') && !trimmed.startsWith('//');
};

export const validateHomeSectionInput = (body = {}, { partial = false } = {}) => {
    const errors = {};
    const data = {};

    if (!partial || body.title !== undefined) {
        const title = String(body.title || '').trim();
        if (!title || title.length < 2) {
            errors.title = 'Section title must be at least 2 characters.';
        } else {
            data.title = title.slice(0, 100);
        }
    }

    if (body.subtitle !== undefined) {
        data.subtitle = String(body.subtitle || '').trim().slice(0, 180);
    }

    if (body.sectionType !== undefined) {
        if (!['cards', 'images'].includes(body.sectionType)) {
            errors.sectionType = 'Section type must be cards or images.';
        } else {
            data.sectionType = body.sectionType;
        }
    }

    if (body.hideTitle !== undefined) {
        data.hideTitle = Boolean(body.hideTitle);
    }

    if (body.displayOrder !== undefined) {
        const order = Number(body.displayOrder);
        if (!Number.isFinite(order)) errors.displayOrder = 'Display order must be a number.';
        else data.displayOrder = Math.trunc(order);
    }

    if (body.isActive !== undefined) {
        data.isActive = Boolean(body.isActive);
    }

    if (body.visibleCardsDesktop !== undefined) {
        const n = Math.trunc(Number(body.visibleCardsDesktop));
        if (!Number.isFinite(n) || n < 2 || n > 6) {
            errors.visibleCardsDesktop = 'Visible cards on desktop must be between 2 and 6.';
        } else {
            data.visibleCardsDesktop = n;
        }
    }

    if (body.maxCards !== undefined) {
        const n = Math.trunc(Number(body.maxCards));
        if (!Number.isFinite(n) || n < 1 || n > 30) {
            errors.maxCards = 'Max cards must be between 1 and 30.';
        } else {
            data.maxCards = n;
        }
    }

    if (body.showArrows !== undefined) data.showArrows = Boolean(body.showArrows);
    if (body.autoplay !== undefined) data.autoplay = Boolean(body.autoplay);
    if (body.hideWithoutImage !== undefined) data.hideWithoutImage = Boolean(body.hideWithoutImage);

    if (body.seeAllLabel !== undefined) {
        data.seeAllLabel = String(body.seeAllLabel || 'See all').trim().slice(0, 40) || 'See all';
    }

    if (body.seeAllTo !== undefined) {
        const path = String(body.seeAllTo || '').trim();
        if (!isSafeSeeAllPath(path)) {
            errors.seeAllTo = 'See all link must be an internal path starting with "/".';
        } else {
            data.seeAllTo = path;
        }
    }

    if (body.imagePreference !== undefined) {
        if (!['primary', 'secondary', 'auto'].includes(body.imagePreference)) {
            errors.imagePreference = 'Image mode must be primary, secondary, or auto.';
        } else {
            data.imagePreference = body.imagePreference;
        }
    }

    if (body.cards !== undefined) {
        if (!Array.isArray(body.cards)) {
            errors.cards = 'Cards must be an array.';
        } else {
            const cleanCards = [];
            for (let i = 0; i < body.cards.length; i += 1) {
                const raw = body.cards[i];
                if (!raw || typeof raw !== 'object') continue;
                const itemType = String(raw.itemType || '').trim();
                if (!['category', 'service', 'subService', 'variant'].includes(itemType)) {
                    errors.cards = `Card #${i + 1} has invalid item type.`;
                    break;
                }
                if (itemType === 'category' && !isValidObjectId(raw.categoryId)) {
                    errors.cards = `Card #${i + 1} requires a valid category.`;
                    break;
                }
                if (itemType !== 'category' && !isValidObjectId(raw.serviceId)) {
                    errors.cards = `Card #${i + 1} requires a valid service.`;
                    break;
                }
                const customImage = String(raw.customImage || '').trim();
                if (!isSafeAssetUrl(customImage)) {
                    errors.cards = `Card #${i + 1} has an invalid custom image URL or path.`;
                    break;
                }
                const pref = ['inherit', 'primary', 'secondary'].includes(raw.imagePreference)
                    ? raw.imagePreference
                    : 'inherit';

                const card = {
                    itemType,
                    categoryId: isValidObjectId(raw.categoryId) ? raw.categoryId : null,
                    serviceId: isValidObjectId(raw.serviceId) ? raw.serviceId : null,
                    subServiceId: String(raw.subServiceId || '').trim(),
                    variantId: String(raw.variantId || '').trim(),
                    customTitle: String(raw.customTitle || '').trim().slice(0, 100),
                    customImage,
                    imagePreference: pref,
                    displayOrder: Number.isFinite(Number(raw.displayOrder)) ? Math.trunc(Number(raw.displayOrder)) : i,
                    isActive: raw.isActive !== false,
                };
                if (isValidObjectId(raw._id)) card._id = raw._id;
                cleanCards.push(card);
            }
            if (!errors.cards) data.cards = cleanCards;
        }
    }

    if (body.images !== undefined) {
        if (!Array.isArray(body.images)) {
            errors.images = 'Images must be an array.';
        } else {
            const cleanImages = [];
            for (let i = 0; i < body.images.length; i += 1) {
                const raw = body.images[i];
                if (!raw || typeof raw !== 'object') continue;
                const img = String(raw.image || '').trim();
                if (!img) continue;
                if (!isSafeAssetUrl(img)) {
                    errors.images = `Image #${i + 1} must be a valid https:// URL or relative file path.`;
                    break;
                }
                const linkTo = String(raw.linkTo || '').trim();
                if (!isSafeSeeAllPath(linkTo)) {
                    errors.images = `Image #${i + 1} link must be an internal path starting with "/".`;
                    break;
                }
                const slide = {
                    image: img,
                    alt: String(raw.alt || '').trim().slice(0, 140),
                    linkTo,
                    displayOrder: Number.isFinite(Number(raw.displayOrder)) ? Math.trunc(Number(raw.displayOrder)) : i,
                    isActive: raw.isActive !== false,
                };
                if (isValidObjectId(raw._id)) slide._id = raw._id;
                cleanImages.push(slide);
            }
            if (!errors.images) data.images = cleanImages;
        }
    }

    return { data, errors, isValid: Object.keys(errors).length === 0 };
};

export const resolveHomeCard = (card, section, { categoryMap, serviceMap }) => {
    if (!card || card.isActive === false) return null;

    const effectivePref =
        card.imagePreference && card.imagePreference !== 'inherit'
            ? card.imagePreference
            : section.imagePreference || 'primary';

    if (card.itemType === 'category') {
        const cat = categoryMap.get(String(card.categoryId || ''));
        if (!cat || cat.isActive === false) return null;
        const primaryImage = cat.image || '';
        const secondaryImage = cat.secondaryImage || '';
        const image = pickImage(primaryImage, secondaryImage, effectivePref, card.customImage);
        if (section.hideWithoutImage && !image) return null;
        return {
            cardId: String(card._id || `cat-${cat._id}`),
            itemType: 'category',
            title: card.customTitle || cat.name,
            categoryName: cat.name,
            categorySlug: cat.slug,
            image,
            primaryImage,
            secondaryImage,
            customImage: String(card.customImage || '').trim(),
            imagePreference: card.imagePreference || 'inherit',
            effectiveImagePreference: effectivePref,
            actionMode: 'navigate',
            to: `/categories/${cat.slug}`,
            price: null,
            isStartingAt: false,
            isBookable: true,
        };
    }

    const srv = serviceMap.get(String(card.serviceId || ''));
    if (!srv || srv.isActive === false || srv.isApproved === false) return null;

    const cat = categoryMap.get(String(srv.categoryId?._id || srv.categoryId || ''));
    if (!cat || cat.isActive !== true) {
        const bySlug = [...categoryMap.values()].find(
            (c) => String(c.slug || '').toLowerCase() === slugifyCategory(srv.category || '')
        );
        if (!cat && bySlug && bySlug.isActive !== true) return null;
        if (cat && cat.isActive !== true) return null;
    }

    const catSlug = cat?.slug || slugifyCategory(srv.category || '');
    const catName = cat?.name || srv.category || '';
    const catPath = catSlug ? `/categories/${catSlug}` : '/';
    const subs = Array.isArray(srv.subServices) ? srv.subServices : [];

    if (card.itemType === 'service') {
        const visibleSrv = filterServiceVisibleHierarchy(srv);
        if (!visibleSrv) return null;
        const primaryImage = srv.images?.[0] || '';
        const secondaryImage = srv.secondaryImage || srv.images?.[1] || '';
        const image = pickImage(primaryImage, secondaryImage, effectivePref, card.customImage);
        if (section.hideWithoutImage && !image) return null;

        const visibleSubs = Array.isArray(visibleSrv.subServices) ? visibleSrv.subServices : [];
        const bookablePrices = [];
        for (const s of visibleSubs) {
            const vList = Array.isArray(s.variants) ? s.variants : [];
            if (vList.length > 0) {
                for (const v of vList) {
                    const vp = normalizePrice(v);
                    if (vp !== null) bookablePrices.push(vp);
                }
            } else {
                const sp = normalizePrice(s);
                if (sp !== null) bookablePrices.push(sp);
            }
        }
        const ownPrice = visibleSubs.length === 0 ? normalizePrice(visibleSrv) : null;
        if (ownPrice !== null && ownPrice > 0) bookablePrices.push(ownPrice);

        const price = bookablePrices.length > 0 ? Math.min(...bookablePrices) : null;
        return {
            cardId: String(card._id || `srv-${srv._id}`),
            itemType: 'service',
            serviceId: String(srv._id),
            title: card.customTitle || srv.title,
            categoryName: catName,
            categorySlug: catSlug,
            image,
            primaryImage,
            secondaryImage,
            customImage: String(card.customImage || '').trim(),
            imagePreference: card.imagePreference || 'inherit',
            effectiveImagePreference: effectivePref,
            actionMode: 'drawer',
            to: `${catPath}?service=${srv._id}`,
            price,
            currency: srv.currency || 'INR',
            isStartingAt: bookablePrices.length > 1,
            isBookable: price !== null,
        };
    }

    const sub = subs.find(
        (s) => String(s._id || '') === card.subServiceId || s.slug === card.subServiceId
    );
    if (!sub || sub.isActive === false || sub.isAvailable === false) return null;

    if (card.itemType === 'subService') {
        const primaryImage = sub.image || '';
        const secondaryImage = sub.secondaryImage || '';
        const image = pickImage(primaryImage, secondaryImage, effectivePref, card.customImage);
        if (section.hideWithoutImage && !image) return null;

        const vars = Array.isArray(sub.variants) ? sub.variants : [];
        const activePricedVars = vars.filter((v) => {
            const vp = normalizePrice(v);
            return v.isActive !== false && v.isAvailable !== false && vp !== null;
        });
        // Active sub-service with variants whose variants are all inactive -> hide completely (no base fallback!)
        if (vars.length > 0 && activePricedVars.length === 0) return null;
        const ownPrice = vars.length === 0 ? normalizePrice(sub) : null;
        const price = vars.length > 0
            ? Math.min(...activePricedVars.map(normalizePrice))
            : ownPrice;
        const isBookable = vars.length > 0
            ? activePricedVars.length > 0
            : (sub.isActive !== false && sub.isAvailable !== false && ownPrice !== null);

        return {
            cardId: String(card._id || `sub-${srv._id}-${sub._id || sub.slug}`),
            itemType: 'subService',
            serviceId: String(srv._id),
            subServiceId: String(sub._id || sub.slug),
            title: card.customTitle || sub.title,
            categoryName: `${catName} · ${srv.title}`,
            categorySlug: catSlug,
            image,
            primaryImage,
            secondaryImage,
            customImage: String(card.customImage || '').trim(),
            imagePreference: card.imagePreference || 'inherit',
            effectiveImagePreference: effectivePref,
            actionMode: 'drawer',
            to: `${catPath}?service=${srv._id}`,
            price,
            currency: srv.currency || 'INR',
            hasVariants: vars.length > 0,
            optionCount: activePricedVars.length,
            isStartingAt: activePricedVars.length > 1,
            isBookable,
        };
    }

    // variant
    const vars = Array.isArray(sub.variants) ? sub.variants : [];
    const variant = vars.find(
        (v) => String(v._id || '') === card.variantId || v.slug === card.variantId
    );
    if (!variant || variant.isActive === false || variant.isAvailable === false) return null;

    const primaryImage = variant.image || '';
    const secondaryImage = variant.secondaryImage || '';
    const image = pickImage(primaryImage, secondaryImage, effectivePref, card.customImage);
    if (section.hideWithoutImage && !image) return null;

    const vPrice = normalizePrice(variant);
    const isBookable =
        sub.isActive !== false &&
        variant.isActive !== false &&
        variant.isAvailable !== false &&
        vPrice !== null;

    return {
        cardId: String(card._id || `var-${srv._id}-${sub._id || sub.slug}-${variant._id || variant.slug}`),
        itemType: 'variant',
        serviceId: String(srv._id),
        subServiceId: String(sub._id || sub.slug),
        variantId: String(variant._id || variant.slug),
        title: card.customTitle || variant.title || variant.name,
        categoryName: `${srv.title} · ${sub.title}`,
        categorySlug: catSlug,
        image,
        primaryImage,
        secondaryImage,
        customImage: String(card.customImage || '').trim(),
        imagePreference: card.imagePreference || 'inherit',
        effectiveImagePreference: effectivePref,
        actionMode: 'drawer',
        to: `${catPath}?service=${srv._id}`,
        price: vPrice,
        currency: srv.currency || 'INR',
        isStartingAt: false,
        isBookable,
    };
};

// @desc    Public homepage carousel sections resolved from live catalog
// @route   GET /api/catalog/home-sections
// @access  Public
export const getPublicHomeSections = async (req, res) => {
    try {
        const [totalSections, sections, categories, services] = await Promise.all([
            HomeSection.countDocuments({}),
            HomeSection.find({ isActive: true }).sort({ displayOrder: 1, createdAt: 1 }).lean(),
            Category.find({}).lean(),
            Service.find({ isActive: true, isApproved: true, isDeleted: { $ne: true }, businessType: { $ne: 'shop' } }).populate('categoryId', 'name slug isActive').lean(),
        ]);

        const categoryMap = new Map(categories.map((c) => [String(c._id), c]));
        const serviceMap = new Map(services.map((s) => [String(s._id), s]));

        const resolvedSections = sections
            .map((section) => {
                const sectionType = section.sectionType === 'images' ? 'images' : 'cards';
                const maxCards = Math.min(Math.max(Number(section.maxCards) || 10, 1), 30);

                if (sectionType === 'images') {
                    const images = [...(section.images || [])]
                        .filter((img) => img && img.isActive !== false && String(img.image || '').trim())
                        .sort((a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0))
                        .slice(0, maxCards)
                        .map((img, idx) => ({
                            slideId: String(img._id || `img-${idx}`),
                            image: String(img.image).trim(),
                            alt: img.alt || section.title,
                            linkTo: img.linkTo || '',
                        }));

                    if (images.length === 0) return null;

                    return {
                        _id: String(section._id),
                        sectionType: 'images',
                        hideTitle: Boolean(section.hideTitle),
                        title: section.title,
                        subtitle: section.subtitle || '',
                        displayOrder: section.displayOrder ?? 0,
                        visibleCardsDesktop: Math.min(Math.max(Number(section.visibleCardsDesktop) || 3, 2), 6),
                        maxCards,
                        showArrows: section.showArrows !== false,
                        autoplay: Boolean(section.autoplay),
                        seeAllLabel: section.seeAllLabel || 'See all',
                        seeAllTo: section.seeAllTo || '',
                        images,
                        cards: [],
                    };
                }

                const sortedCards = [...(section.cards || [])].sort(
                    (a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0)
                );
                const cards = sortedCards
                    .map((card) => resolveHomeCard(card, section, { categoryMap, serviceMap }))
                    .filter(Boolean)
                    .slice(0, maxCards);

                if (cards.length === 0) return null;

                return {
                    _id: String(section._id),
                    sectionType: 'cards',
                    hideTitle: Boolean(section.hideTitle),
                    title: section.title,
                    subtitle: section.subtitle || '',
                    displayOrder: section.displayOrder ?? 0,
                    visibleCardsDesktop: Math.min(Math.max(Number(section.visibleCardsDesktop) || 5, 2), 6),
                    maxCards,
                    showArrows: section.showArrows !== false,
                    autoplay: Boolean(section.autoplay),
                    seeAllLabel: section.seeAllLabel || 'See all',
                    seeAllTo: section.seeAllTo || '',
                    imagePreference: section.imagePreference || 'primary',
                    cards,
                    images: [],
                };
            })
            .filter(Boolean);

        res.set('Cache-Control', 'no-store');
        res.json({
            hasConfiguredSections: totalSections > 0,
            sections: resolvedSections,
        });
    } catch (error) {
        console.error('getPublicHomeSections error:', error.message);
        res.status(500).json({ message: 'Unable to load homepage sections.' });
    }
};

// @desc    Admin: list all home carousel sections
// @route   GET /api/admin/home-sections
// @access  Private/Admin
export const listAdminHomeSections = async (req, res) => {
    try {
        const sections = await HomeSection.find({})
            .sort({ displayOrder: 1, createdAt: 1 })
            .lean();
        res.json({ sections });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Admin: create home carousel section
// @route   POST /api/admin/home-sections
// @access  Private/Admin
export const createHomeSection = async (req, res) => {
    try {
        const { data, errors, isValid } = validateHomeSectionInput(req.body, { partial: false });
        if (!isValid) {
            return res.status(400).json({ message: Object.values(errors)[0], errors });
        }
        if (data.displayOrder === undefined) {
            const last = await HomeSection.findOne({}).sort({ displayOrder: -1 }).select('displayOrder').lean();
            data.displayOrder = (last?.displayOrder ?? -1) + 1;
        }
        const section = await HomeSection.create(data);
        res.status(201).json({ section });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Admin: update home carousel section
// @route   PUT /api/admin/home-sections/:id
// @access  Private/Admin
export const updateHomeSection = async (req, res) => {
    try {
        if (!isValidObjectId(req.params.id)) {
            return res.status(400).json({ message: 'Invalid section ID.' });
        }
        const section = await HomeSection.findById(req.params.id);
        if (!section) {
            return res.status(404).json({ message: 'Home section not found.' });
        }
        const { data, errors, isValid } = validateHomeSectionInput(req.body, { partial: true });
        if (!isValid) {
            return res.status(400).json({ message: Object.values(errors)[0], errors });
        }
        Object.assign(section, data);
        await section.save();
        res.json({ section });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Admin: reorder home carousel sections atomically
// @route   PUT /api/admin/home-sections/reorder
// @access  Private/Admin
export const reorderHomeSections = async (req, res) => {
    try {
        const items = Array.isArray(req.body?.items) ? req.body.items : [];
        const ops = items
            .filter((item) => isValidObjectId(item?.id) && Number.isFinite(Number(item?.displayOrder)))
            .map((item) => ({
                updateOne: {
                    filter: { _id: item.id },
                    update: { $set: { displayOrder: Math.trunc(Number(item.displayOrder)) } },
                },
            }));
        if (ops.length === 0) {
            return res.status(400).json({ message: 'Provide valid section order items.' });
        }
        await HomeSection.bulkWrite(ops);
        const sections = await HomeSection.find({}).sort({ displayOrder: 1, createdAt: 1 }).lean();
        res.json({ sections });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Admin: toggle home section visibility
// @route   PUT /api/admin/home-sections/:id/status
// @access  Private/Admin
export const updateHomeSectionStatus = async (req, res) => {
    try {
        if (!isValidObjectId(req.params.id)) {
            return res.status(400).json({ message: 'Invalid section ID.' });
        }
        if (typeof req.body?.isActive !== 'boolean') {
            return res.status(400).json({ message: 'isActive boolean is required.' });
        }
        const section = await HomeSection.findById(req.params.id);
        if (!section) {
            return res.status(404).json({ message: 'Home section not found.' });
        }
        section.isActive = req.body.isActive;
        await section.save();
        res.json({ section });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Admin: delete home section
// @route   DELETE /api/admin/home-sections/:id
// @access  Private/Admin
export const deleteHomeSection = async (req, res) => {
    try {
        if (!isValidObjectId(req.params.id)) {
            return res.status(400).json({ message: 'Invalid section ID.' });
        }
        const section = await HomeSection.findById(req.params.id);
        if (!section) {
            return res.status(404).json({ message: 'Home section not found.' });
        }
        await section.deleteOne();
        res.json({ message: 'Home section deleted.' });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};
