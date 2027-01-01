import Cart from '../models/Cart.js';
import Service from '../models/Service.js';
import Category from '../models/Category.js';
import User from '../models/User.js';
import ProviderConsultation from '../models/ProviderConsultation.js';
import ProviderProfession from '../models/ProviderProfession.js';
import {
    resolveServiceOption,
    MAX_ALLOWED_QUANTITY,
} from '../utils/bookingPricing.js';
import { resolveItemLeafName } from '../utils/itemName.js';
import { hydrateCartItemsImages } from '../utils/itemImageResolver.js';
import {
    isManualProviderConsultationItem,
    parseConsultationKey,
    resolveProviderActiveConsultation,
} from '../utils/providerCatalog.js';
import {
    findCustomerActiveBooking,
    buildCartLockedConflictPayload,
} from '../services/bookingLifecycleService.js';
import { processSearchTimeouts } from '../services/searchTimeoutService.js';
import { isValidObjectId } from '../utils/security.js';

const MAX_RETRIES = 4;

export const getCartLineKey = (serviceId, variantId = 'base', subServiceId = '') => {
    const s = String(serviceId || '').trim();
    const sub = String(subServiceId || '').trim();
    const v = String(variantId || 'base').trim();
    if (sub && sub !== 'base') return `${s}::${sub}::${v}`;
    return `${s}::${v}`;
};

export const normalizeCategoryKey = (category = '') =>
    String(category || '')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');

const isSameCategory = (a, b) => {
    if (!a || !b) return true;
    if (a === b) return true;
    if (a.endsWith('s') && a.slice(0, -1) === b) return true;
    if (b.endsWith('s') && b.slice(0, -1) === a) return true;
    return false;
};

export const formatCartPayload = (cartDoc, { cartLocked = false, activeBookingId = '', userId = '' } = {}) => ({
    userId: String(cartDoc?.user || userId || ''),
    items: Array.isArray(cartDoc?.items) ? cartDoc.items : [],
    version: Number(cartDoc?.version || 0),
    updatedAt: cartDoc?.updatedAt ? new Date(cartDoc.updatedAt).toISOString() : null,
    cartLocked: Boolean(cartLocked),
    ...(activeBookingId ? { activeBookingId: String(activeBookingId) } : {}),
});

const emitCartUpdated = (io, userId, payload) => {
    if (!io || !userId) return;
    io.to(String(userId)).emit('cartUpdated', payload);
};

const getActiveLockInfo = async (userId, io) => {
    const existingActive = await findCustomerActiveBooking(userId);
    if (!existingActive) return null;
    if (existingActive.status === 'pending' && existingActive.bookingMode !== 'HOURLY_PROVIDER') {
        await processSearchTimeouts({ io, singleBookingId: existingActive._id }).catch(() => {});
    }
    return findCustomerActiveBooking(userId);
};

/**
 * Resolves a single requested cart item against authoritative MongoDB Service catalog.
 * Never trusts client-supplied price, title, provider, category, or maxQuantity.
 */
const resolveCanonicalCartItem = async (raw = {}) => {
    if (isManualProviderConsultationItem(raw)) {
        const parsed = parseConsultationKey(raw.serviceGroupId || raw.serviceId);
        const providerId = String(parsed?.providerId || raw.providerId || '').trim();
        if (!providerId || !isValidObjectId(providerId)) {
            return { error: 'Valid provider is required for consultation.', code: 'INVALID_PROVIDER', statusCode: 400 };
        }
        const requestedConsultId = String(raw.serviceGroupId || raw.serviceId || '').trim();
        const [providerDoc, activeCategories, consultationDocs, activeProfs] = await Promise.all([
            User.findOne({
                _id: providerId,
                role: 'provider',
                isBanned: { $ne: true },
                isActive: { $ne: false },
                'providerDetails.isApproved': true,
                'providerDetails.profileVisible': { $ne: false },
            }).lean(),
            Category.find({ isActive: true }).select('_id name slug image isActive').lean(),
            ProviderConsultation.find({ providerId }).lean(),
            ProviderProfession.find({ isActive: true }).select('_id name').lean(),
        ]);
        const consultation = resolveProviderActiveConsultation(providerDoc, activeCategories, {
            consultationDocs: consultationDocs.length > 0 ? consultationDocs : null,
            activeProfessionIds: new Set(activeProfs.map((p) => String(p._id))),
            professionNameById: new Map(activeProfs.map((p) => [String(p._id), p.name])),
            requestedConsultationId: requestedConsultId,
            requestedProfessionId: String(parsed?.professionId || raw.professionId || '').trim(),
            requestedCategoryKey: String(parsed?.categoryKey || '').trim(),
        });
        if (!consultation) {
            return {
                error: 'This provider consultation offering is no longer available.',
                code: 'CONSULTATION_UNAVAILABLE',
                statusCode: 404,
            };
        }
        return {
            item: {
                categoryId: consultation.categoryId,
                serviceGroupId: consultation.consultationId,
                serviceId: consultation.consultationId,
                subServiceId: '',
                serviceTitle: consultation.title,
                subServiceTitle: '',
                variantTitle: '',
                leafName: consultation.title,
                image: '',
                secondaryImage: '',
                serviceImage: '',
                category: consultation.categoryName,
                selectedLocation: String(raw.selectedLocation || 'Lucknow').trim() || 'Lucknow',
                providerId: consultation.providerId,
                providerName: consultation.providerName,
                variantId: 'consultation',
                variantName: consultation.title,
                unitPrice: consultation.price,
                currency: consultation.currency,
                duration: '',
                pricingBasis: consultation.pricingBasis,
                isConsultation: true,
                maxQuantity: 1,
                isAvailable: true,
            },
        };
    }

    const serviceId = String(raw.serviceGroupId || raw.serviceId || '').trim();
    if (!serviceId || !isValidObjectId(serviceId)) {
        return { error: 'Valid service ID is required.', code: 'INVALID_SERVICE', statusCode: 400 };
    }

    const service = await Service.findById(serviceId)
        .populate('categoryId', 'name slug isActive')
        .populate('provider', 'name avatar')
        .lean();

    if (!service) {
        return { error: 'This service is no longer available.', code: 'SERVICE_NOT_FOUND', statusCode: 404 };
    }
    if (service.businessType === 'shop') {
        return {
            error: 'Local shop listings cannot be added to the service cart.',
            code: 'SHOP_NOT_BOOKABLE',
            statusCode: 400,
        };
    }
    if (
        service.isActive === false ||
        service.isApproved === false ||
        service.isDeleted === true ||
        (service.categoryId && typeof service.categoryId === 'object' && service.categoryId.isActive === false)
    ) {
        return { error: `"${service.title}" is currently unavailable.`, code: 'UNAVAILABLE', statusCode: 400 };
    }

    const resolved = resolveServiceOption(service, raw.variantId, raw.subServiceId);
    if (resolved.error) {
        return { error: resolved.error, code: resolved.code || 'UNAVAILABLE', statusCode: 400 };
    }

    const { option } = resolved;
    if (option.isAvailable === false) {
        return { error: `"${option.variantName}" is currently unavailable.`, code: 'UNAVAILABLE', statusCode: 400 };
    }

    const maxQuantity = Math.min(
        MAX_ALLOWED_QUANTITY,
        Math.max(1, Number(option.maxQuantity || MAX_ALLOWED_QUANTITY))
    );
    const providerId = String(service.provider?._id || service.provider || '').trim();
    const providerName = String(service.provider?.name || '').trim();
    const categoryName = String(service.category || service.categoryId?.name || '').trim();
    const categoryId = String(
        service.categoryId && typeof service.categoryId === 'object'
            ? service.categoryId._id || ''
            : service.categoryId || raw.categoryId || ''
    ).trim();
    const sanitizeSafeUrl = (value) => {
        const clean = String(value || '').trim();
        return !clean || /^https?:\/\//i.test(clean) || (clean.startsWith('/') && !clean.startsWith('//'))
            ? clean
            : '';
    };
    const safeDbPrimary = sanitizeSafeUrl(option.image);
    const safeDbSecondary = sanitizeSafeUrl(option.secondaryImage);
    const leafName = resolveItemLeafName(
        {
            leafName: option.leafName,
            variantTitle: option.variantTitle,
            variantName: option.variantName,
            subServiceTitle: option.subServiceTitle,
            serviceTitle: service.title,
        },
        String(service.title || 'Service')
    );

    return {
        item: {
            categoryId,
            serviceGroupId: serviceId,
            serviceId,
            subServiceId: String(option.subServiceId || raw.subServiceId || '').trim(),
            serviceTitle: String(service.title || ''),
            subServiceTitle: String(option.subServiceTitle || '').trim(),
            variantTitle: String(option.variantTitle || '').trim(),
            leafName,
            image: safeDbPrimary,
            secondaryImage: safeDbSecondary,
            serviceImage: safeDbSecondary || safeDbPrimary,
            category: categoryName,
            selectedLocation: String(raw.selectedLocation || 'Lucknow').trim() || 'Lucknow',
            providerId,
            providerName,
            variantId: String(option.variantId || 'base').trim(),
            variantName: leafName,
            unitPrice: Math.max(0, Number(option.unitPrice || 0)),
            currency: String(option.currency || 'INR'),
            duration: String(option.duration || ''),
            pricingBasis: service.isConsultation ? 'per visit' : '',
            isConsultation: Boolean(service.isConsultation),
            maxQuantity,
            isAvailable: true,
        },
    };
};

/**
 * Atomic optimistic-concurrency updater for a user's Cart document.
 * Guarantees simultaneous edits from multiple devices never silently overwrite each other.
 */
export const applyAtomicCartMutation = async (userId, mutatorFn, { deviceId = '' } = {}) => {
    for (let attempt = 0; attempt < MAX_RETRIES; attempt += 1) {
        const current = await Cart.findOne({ user: userId }).lean();
        const currentItems = Array.isArray(current?.items) ? current.items : [];
        const currentVersion = Number(current?.version || 0);

        const outcome = await mutatorFn(currentItems, currentVersion);
        if (outcome?.error) {
            return outcome;
        }
        if (outcome?.unchanged && current) {
            return { cart: current, changed: false };
        }

        const nextItems = Array.isArray(outcome?.items) ? outcome.items : currentItems;
        const cleanDeviceId = String(deviceId || '').trim().slice(0, 80);

        if (!current) {
            try {
                const created = await Cart.create({
                    user: userId,
                    items: nextItems,
                    version: 1,
                    updatedByDeviceId: cleanDeviceId,
                });
                return { cart: created.toObject(), changed: true };
            } catch (err) {
                if (err?.code === 11000) continue; // Another device created cart simultaneously; retry!
                throw err;
            }
        }

        const updated = await Cart.findOneAndUpdate(
            { user: userId, version: currentVersion },
            {
                $set: {
                    items: nextItems,
                    updatedByDeviceId: cleanDeviceId,
                },
                $inc: { version: 1 },
            },
            { returnDocument: 'after' }
        ).lean();

        if (updated) {
            return { cart: updated, changed: true };
        }
        // Version changed concurrently on another device; retry cleanly with latest DB state!
    }

    const latest = await Cart.findOne({ user: userId }).lean();
    return {
        error: 'Your cart was updated on another device. Please review and try again.',
        code: 'CART_VERSION_CONFLICT',
        statusCode: 409,
        cart: latest,
    };
};

/**
 * Pure line-merge helper (also exported for unit testing).
 */
export const mergeCartItemList = (currentItems = [], canonicalItem, addQty = 1, { autoReplaceCategory = false } = {}) => {
    const qtyToAdd = Math.floor(Number(addQty));
    if (!Number.isFinite(qtyToAdd) || qtyToAdd < 1) {
        return { error: 'Quantity must be at least 1.', code: 'INVALID_QUANTITY', statusCode: 400 };
    }

    const incomingCatKey = normalizeCategoryKey(canonicalItem.category || canonicalItem.categoryId || '');
    const existingCatItem = currentItems.find((i) => normalizeCategoryKey(i.category || i.categoryId || ''));
    const existingCategory = existingCatItem
        ? String(existingCatItem.category || existingCatItem.categoryId || '').trim()
        : '';
    const existingCatKey = normalizeCategoryKey(existingCategory);

    let workingItems = currentItems.map((i) => ({ ...i }));
    let replacedCategory = null;

    if (existingCatKey && incomingCatKey && !isSameCategory(existingCatKey, incomingCatKey)) {
        if (!autoReplaceCategory) {
            return {
                error: `Only one category is allowed at a time. Remove your ${existingCategory} items first.`,
                code: 'DIFFERENT_CATEGORY',
                statusCode: 409,
                existingCategory,
                nextCategory: canonicalItem.category,
            };
        }
        workingItems = [];
        replacedCategory = existingCategory;
    }

    const incomingProviderId = String(canonicalItem.providerId || '');
    const existingProviderIds = [
        ...new Set(workingItems.map((i) => String(i.providerId || '')).filter(Boolean)),
    ];
    if (
        incomingProviderId &&
        existingProviderIds.length > 0 &&
        !existingProviderIds.includes(incomingProviderId)
    ) {
        return {
            error: 'Your cart has items from another provider. Clear your cart first.',
            code: 'DIFFERENT_PROVIDER',
            statusCode: 409,
        };
    }

    const key = getCartLineKey(canonicalItem.serviceId, canonicalItem.variantId, canonicalItem.subServiceId);
    const maxQty = Math.min(MAX_ALLOWED_QUANTITY, Math.max(1, Number(canonicalItem.maxQuantity || MAX_ALLOWED_QUANTITY)));
    const existingIdx = workingItems.findIndex(
        (i) => getCartLineKey(i.serviceId, i.variantId, i.subServiceId) === key
    );

    if (existingIdx !== -1) {
        const existing = workingItems[existingIdx];
        if (existing.quantity >= maxQty) {
            return {
                error: `Maximum ${maxQty} units allowed.`,
                code: 'MAX_QUANTITY',
                statusCode: 400,
                maxQuantity: maxQty,
            };
        }
        workingItems[existingIdx] = {
            ...existing,
            ...canonicalItem,
            maxQuantity: maxQty,
            quantity: Math.min(maxQty, existing.quantity + qtyToAdd),
        };
        return { items: workingItems, replacedCategory };
    }

    workingItems.push({
        ...canonicalItem,
        maxQuantity: maxQty,
        quantity: Math.min(maxQty, qtyToAdd),
    });
    return { items: workingItems, replacedCategory };
};

/**
 * Clears booked items from a user's persistent DB Cart after a booking succeeds
 * and broadcasts cartUpdated so all other devices clear immediately.
 */
export const clearBookedItemsFromUserCart = async ({ userId, bookedItems = [], io = null }) => {
    if (!userId || !Array.isArray(bookedItems) || bookedItems.length === 0) return null;
    const keySet = new Set(
        bookedItems.map((i) => getCartLineKey(i.serviceGroupId || i.serviceId || i.service, i.variantId, i.subServiceId))
    );
    const res = await applyAtomicCartMutation(userId, (currentItems) => {
        const filtered = currentItems.filter(
            (i) => !keySet.has(getCartLineKey(i.serviceId, i.variantId, i.subServiceId))
        );
        if (filtered.length === currentItems.length) {
            return { items: currentItems, unchanged: true };
        }
        return { items: filtered };
    });
    if (res?.cart && res.changed) {
        emitCartUpdated(io, userId, formatCartPayload(res.cart, { userId }));
    }
    return res?.cart || null;
};

// @desc    Get authenticated user's persistent cart
// @route   GET /api/cart
// @access  Private
export const getCart = async (req, res) => {
    try {
        res.set('Cache-Control', 'no-store, no-cache, must-revalidate');
        const [cart, activeBooking] = await Promise.all([
            Cart.findOne({ user: req.user._id }).lean(),
            getActiveLockInfo(req.user._id, req.io),
        ]);
        const hydratedCart =
            cart && Array.isArray(cart.items) && cart.items.length > 0
                ? { ...cart, items: await hydrateCartItemsImages(cart.items, Service) }
                : cart;
        return res.json(
            formatCartPayload(hydratedCart, {
                userId: req.user._id,
                cartLocked: Boolean(activeBooking),
                activeBookingId: activeBooking?._id ? String(activeBooking._id) : '',
            })
        );
    } catch (error) {
        console.error('getCart error:', error.message);
        return res.status(500).json({ message: 'Unable to load your cart right now.' });
    }
};

// @desc    Atomically add or increment an item in authenticated user's cart
// @route   POST /api/cart/items
// @access  Private
export const addCartItem = async (req, res) => {
    try {
        res.set('Cache-Control', 'no-store, no-cache, must-revalidate');
        const activeBooking = await getActiveLockInfo(req.user._id, req.io);
        if (activeBooking) {
            return res.status(409).json(buildCartLockedConflictPayload(activeBooking));
        }

        const resolved = await resolveCanonicalCartItem(req.body || {});
        if (resolved.error) {
            return res.status(resolved.statusCode || 400).json({
                code: resolved.code,
                message: resolved.error,
            });
        }

        const addQty = req.body?.quantity !== undefined ? Number(req.body.quantity) : 1;
        const autoReplaceCategory = Boolean(req.body?.autoReplaceCategory);
        const deviceId = String(req.headers['x-device-id'] || req.body?.deviceId || '').trim();

        const outcome = await applyAtomicCartMutation(
            req.user._id,
            (currentItems) => mergeCartItemList(currentItems, resolved.item, addQty, { autoReplaceCategory }),
            { deviceId }
        );

        if (outcome.error) {
            return res.status(outcome.statusCode || 400).json({
                code: outcome.code,
                message: outcome.error,
                ...(outcome.existingCategory ? { existingCategory: outcome.existingCategory } : {}),
                ...(outcome.nextCategory ? { nextCategory: outcome.nextCategory } : {}),
                ...(outcome.maxQuantity ? { maxQuantity: outcome.maxQuantity } : {}),
                ...(outcome.cart ? { cart: formatCartPayload(outcome.cart, { userId: req.user._id }) } : {}),
            });
        }

        const payload = formatCartPayload(outcome.cart, { userId: req.user._id });
        emitCartUpdated(req.io, req.user._id, payload);
        return res.status(200).json({
            ...payload,
            ...(outcome.replacedCategory ? { replacedCategory: outcome.replacedCategory } : {}),
        });
    } catch (error) {
        console.error('addCartItem error:', error.message);
        return res.status(500).json({ message: 'Unable to update your cart right now.' });
    }
};

// @desc    Atomically replace authenticated user's cart with one validated item
// @route   POST /api/cart/replace
// @access  Private
export const replaceCartWithItem = async (req, res) => {
    try {
        res.set('Cache-Control', 'no-store, no-cache, must-revalidate');
        const activeBooking = await getActiveLockInfo(req.user._id, req.io);
        if (activeBooking) {
            return res.status(409).json(buildCartLockedConflictPayload(activeBooking));
        }

        const resolved = await resolveCanonicalCartItem(req.body || {});
        if (resolved.error) {
            return res.status(resolved.statusCode || 400).json({
                code: resolved.code,
                message: resolved.error,
            });
        }

        const qty = Math.min(
            resolved.item.maxQuantity,
            Math.max(1, Math.floor(Number(req.body?.quantity || 1)))
        );
        const deviceId = String(req.headers['x-device-id'] || req.body?.deviceId || '').trim();

        const outcome = await applyAtomicCartMutation(
            req.user._id,
            () => ({ items: [{ ...resolved.item, quantity: qty }] }),
            { deviceId }
        );

        if (outcome.error) {
            return res.status(outcome.statusCode || 400).json({
                code: outcome.code,
                message: outcome.error,
                ...(outcome.cart ? { cart: formatCartPayload(outcome.cart, { userId: req.user._id }) } : {}),
            });
        }

        const payload = formatCartPayload(outcome.cart, { userId: req.user._id });
        emitCartUpdated(req.io, req.user._id, payload);
        return res.json(payload);
    } catch (error) {
        console.error('replaceCartWithItem error:', error.message);
        return res.status(500).json({ message: 'Unable to update your cart right now.' });
    }
};

// @desc    Atomically set exact quantity (0 removes item) for a cart line
// @route   PUT /api/cart/items
// @access  Private
export const setCartItemQuantity = async (req, res) => {
    try {
        res.set('Cache-Control', 'no-store, no-cache, must-revalidate');
        const activeBooking = await getActiveLockInfo(req.user._id, req.io);
        if (activeBooking) {
            return res.status(409).json(buildCartLockedConflictPayload(activeBooking));
        }

        const serviceId = String(req.body?.serviceGroupId || req.body?.serviceId || '').trim();
        const subServiceId = String(req.body?.subServiceId || '').trim();
        const variantId = String(req.body?.variantId || 'base').trim();
        const rawQty = Number(req.body?.quantity);
        if (!serviceId) {
            return res.status(400).json({ code: 'INVALID_SERVICE', message: 'Valid service ID is required.' });
        }
        if (!Number.isFinite(rawQty)) {
            return res.status(400).json({ code: 'INVALID_QUANTITY', message: 'Valid quantity is required.' });
        }

        const nextQty = Math.floor(rawQty);
        const lineKey = getCartLineKey(serviceId, variantId, subServiceId);
        const deviceId = String(req.headers['x-device-id'] || req.body?.deviceId || '').trim();

        let canonicalForCheck = null;
        if (nextQty > 0) {
            const resolved = await resolveCanonicalCartItem({ serviceId, subServiceId, variantId });
            if (resolved.error) {
                return res.status(resolved.statusCode || 400).json({
                    code: resolved.code,
                    message: resolved.error,
                });
            }
            if (nextQty > resolved.item.maxQuantity) {
                return res.status(400).json({
                    code: 'MAX_QUANTITY',
                    message: `Maximum ${resolved.item.maxQuantity} units allowed.`,
                    maxQuantity: resolved.item.maxQuantity,
                });
            }
            canonicalForCheck = resolved.item;
        }

        const outcome = await applyAtomicCartMutation(
            req.user._id,
            (currentItems) => {
                if (nextQty <= 0) {
                    const filtered = currentItems.filter(
                        (i) => getCartLineKey(i.serviceId, i.variantId, i.subServiceId) !== lineKey
                    );
                    return { items: filtered, unchanged: filtered.length === currentItems.length };
                }
                const idx = currentItems.findIndex(
                    (i) => getCartLineKey(i.serviceId, i.variantId, i.subServiceId) === lineKey
                );
                if (idx === -1) {
                    return {
                        error: 'Cart item not found on server. Refreshing your cart.',
                        code: 'ITEM_NOT_FOUND',
                        statusCode: 404,
                    };
                }
                const updated = currentItems.map((item, i) =>
                    i === idx
                        ? {
                              ...item,
                              ...(canonicalForCheck || {}),
                              quantity: nextQty,
                          }
                        : item
                );
                return { items: updated };
            },
            { deviceId }
        );

        if (outcome.error) {
            return res.status(outcome.statusCode || 400).json({
                code: outcome.code,
                message: outcome.error,
                ...(outcome.cart ? { cart: formatCartPayload(outcome.cart, { userId: req.user._id }) } : {}),
            });
        }

        const payload = formatCartPayload(outcome.cart, { userId: req.user._id });
        if (outcome.changed) {
            emitCartUpdated(req.io, req.user._id, payload);
        }
        return res.json(payload);
    } catch (error) {
        console.error('setCartItemQuantity error:', error.message);
        return res.status(500).json({ message: 'Unable to update quantity right now.' });
    }
};

// @desc    Atomically remove one line item from authenticated user's cart
// @route   DELETE /api/cart/items
// @access  Private
export const removeCartItem = async (req, res) => {
    try {
        res.set('Cache-Control', 'no-store, no-cache, must-revalidate');
        const activeBooking = await getActiveLockInfo(req.user._id, req.io);
        if (activeBooking) {
            return res.status(409).json(buildCartLockedConflictPayload(activeBooking));
        }

        const serviceId = String(req.body?.serviceGroupId || req.body?.serviceId || req.query?.serviceId || '').trim();
        const subServiceId = String(req.body?.subServiceId ?? req.query?.subServiceId ?? '').trim();
        const variantId = String(req.body?.variantId || req.query?.variantId || 'base').trim();
        if (!serviceId) {
            return res.status(400).json({ code: 'INVALID_SERVICE', message: 'Valid service ID is required.' });
        }

        const lineKey = getCartLineKey(serviceId, variantId, subServiceId);
        const deviceId = String(req.headers['x-device-id'] || req.body?.deviceId || '').trim();

        const outcome = await applyAtomicCartMutation(
            req.user._id,
            (currentItems) => {
                const filtered = currentItems.filter(
                    (i) => getCartLineKey(i.serviceId, i.variantId, i.subServiceId) !== lineKey
                );
                return { items: filtered, unchanged: filtered.length === currentItems.length };
            },
            { deviceId }
        );

        const payload = formatCartPayload(outcome.cart, { userId: req.user._id });
        if (outcome.changed) {
            emitCartUpdated(req.io, req.user._id, payload);
        }
        return res.json(payload);
    } catch (error) {
        console.error('removeCartItem error:', error.message);
        return res.status(500).json({ message: 'Unable to remove item right now.' });
    }
};

// @desc    Atomically clear authenticated user's cart
// @route   DELETE /api/cart
// @access  Private
export const clearUserCart = async (req, res) => {
    try {
        res.set('Cache-Control', 'no-store, no-cache, must-revalidate');
        const activeBooking = await getActiveLockInfo(req.user._id, req.io);
        if (activeBooking) {
            return res.status(409).json(buildCartLockedConflictPayload(activeBooking));
        }

        const deviceId = String(req.headers['x-device-id'] || req.body?.deviceId || '').trim();
        const outcome = await applyAtomicCartMutation(
            req.user._id,
            (currentItems) => ({
                items: [],
                unchanged: currentItems.length === 0,
            }),
            { deviceId }
        );

        const payload = formatCartPayload(outcome.cart, { userId: req.user._id });
        if (outcome.changed) {
            emitCartUpdated(req.io, req.user._id, payload);
        }
        return res.json(payload);
    } catch (error) {
        console.error('clearUserCart error:', error.message);
        return res.status(500).json({ message: 'Unable to clear cart right now.' });
    }
};
