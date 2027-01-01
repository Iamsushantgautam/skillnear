import Category from '../models/Category.js';
import Service from '../models/Service.js';
import User from '../models/User.js';

export const MAX_USER_SHOPS = 3;
export const SHOP_LIMIT_MESSAGE = 'You can add up to 3 shops.';

const SHOP_LOCK_STALE_MS = 15000;
const SHOP_LOCK_MAX_ATTEMPTS = 20;
const SHOP_LOCK_RETRY_MS = 35;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const acquireUserShopLock = async (userId) => {
    for (let attempt = 0; attempt < SHOP_LOCK_MAX_ATTEMPTS; attempt += 1) {
        const now = new Date();
        const staleBefore = new Date(now.getTime() - SHOP_LOCK_STALE_MS);
        const acquired = await User.findOneAndUpdate(
            {
                _id: userId,
                $or: [
                    { shopCreateLockAt: { $exists: false } },
                    { shopCreateLockAt: null },
                    { shopCreateLockAt: { $lt: staleBefore } },
                ],
            },
            { $set: { shopCreateLockAt: now } },
            { returnDocument: 'after' }
        ).select('_id').lean();
        if (acquired) return now;
        await sleep(SHOP_LOCK_RETRY_MS);
    }
    return null;
};

const releaseUserShopLock = async (userId, lockTime) => {
    if (!lockTime) return;
    await User.updateOne(
        { _id: userId, shopCreateLockAt: lockTime },
        { $set: { shopCreateLockAt: null } }
    ).catch(() => {});
};
import {
    slugifyCategory,
    escapeRegex,
    filterServiceVisibleHierarchy,
    isCatalogServiceRecordActive,
} from '../utils/catalogHelpers.js';
import { validateShopImagesInput } from '../utils/shopMedia.js';
import {
    DEFAULT_LAUNCH_CITY,
    isSupportedCity,
    isSupportedPincode,
    buildServiceLaunchCityScope,
} from '../config/launchCities.js';

// @desc    Fetch all approved active catalog services globally (shops remain launch-city scoped)
// @route   GET /api/services
// @access  Public
export const getServices = async (req, res) => {
    try {
        const isShopQuery = req.query.businessType === 'shop';
        const rawPin = String(req.query.pincode || '').trim();
        const rawCity = String(req.query.location || '').trim();

        const andClauses = [];

        // Keep geographic launch-city filtering strictly for local Nearby Shops discovery
        if (isShopQuery) {
            if (rawPin && /^\d{6}$/.test(rawPin) && !isSupportedPincode(rawPin)) {
                return res.json([]);
            }
            if (rawCity && rawCity.toLowerCase() !== 'all of india' && !isSupportedCity(rawCity)) {
                return res.json([]);
            }
            andClauses.push({ $or: buildServiceLaunchCityScope() });
        }

        if (req.query.keyword && String(req.query.keyword).trim()) {
            const safeKw = escapeRegex(String(req.query.keyword).trim());
            andClauses.push({
                $or: [
                    { title: { $regex: safeKw, $options: 'i' } },
                    { category: { $regex: safeKw, $options: 'i' } },
                    { subCategory: { $regex: safeKw, $options: 'i' } },
                    { description: { $regex: safeKw, $options: 'i' } },
                    { 'variants.name': { $regex: safeKw, $options: 'i' } },
                    { 'subServices.title': { $regex: safeKw, $options: 'i' } },
                ],
            });
        }

        const query = {
            isActive: true,
            isApproved: true,
            isDeleted: { $ne: true },
            businessType: isShopQuery ? 'shop' : { $ne: 'shop' },
            ...(andClauses.length > 0 ? { $and: andClauses } : {}),
        };

        if (req.query.category && String(req.query.category).trim()) {
            query.category = {
                $regex: escapeRegex(String(req.query.category).trim()),
                $options: 'i',
            };
        }
        if (req.query.gender && ['male', 'female', 'unisex'].includes(req.query.gender)) {
            query.targetGender = req.query.gender;
        }

        const [disabledCategories, rawServices] = await Promise.all([
            Category.find({ isActive: { $ne: true } }).select('_id slug name').lean(),
            Service.find(query)
                .select('-pendingShopEdit -deletedBy -deletedAt -isDeleted')
                .populate('categoryId', 'name slug isActive displayOrder')
                .populate('provider', 'name username avatar')
                .sort({ displayOrder: 1, createdAt: -1 })
                .lean(),
        ]);

        const disabledIds = new Set(disabledCategories.map((c) => String(c._id)));
        const disabledSlugs = new Set(disabledCategories.map((c) => c.slug || slugifyCategory(c.name)));

        let services = disabledCategories.length === 0
            ? rawServices
            : rawServices.filter((srv) => {
                const catId = srv.categoryId?._id ? String(srv.categoryId._id) : (srv.categoryId ? String(srv.categoryId) : '');
                if (catId && disabledIds.has(catId)) return false;
                return !disabledSlugs.has(slugifyCategory(srv.category));
            });

        if (!isShopQuery) {
            services = services
                .map((srv) => filterServiceVisibleHierarchy(srv))
                .filter(Boolean);
        }

        // Surface matching locality/pincode shops first; global service catalog order is location-independent
        if (isShopQuery && rawPin && isSupportedPincode(rawPin)) {
            services = [...services].sort((a, b) => {
                const aDirect =
                    a.location?.zipCode === rawPin ||
                    (Array.isArray(a.coveragePincodes) && a.coveragePincodes.includes(rawPin))
                        ? 0
                        : 1;
                const bDirect =
                    b.location?.zipCode === rawPin ||
                    (Array.isArray(b.coveragePincodes) && b.coveragePincodes.includes(rawPin))
                        ? 0
                        : 1;
                return aDirect - bDirect;
            });
        }

        res.set('Cache-Control', 'no-store');
        res.json(services);
    } catch (error) {
        console.error('getServices error:', error.message);
        res.status(500).json({ message: 'Unable to load services right now.' });
    }
};

// @desc    Fetch single catalog service (used by legacy redirects, bookings & invoices)
// @route   GET /api/services/:id
// @access  Public
export const getServiceById = async (req, res) => {
    try {
        if (!/^[a-f0-9]{24}$/i.test(String(req.params.id || '').trim())) {
            return res.status(400).json({ message: 'Invalid service ID.' });
        }
        const service = await Service.findById(req.params.id)
            .select('-pendingShopEdit -deletedBy -deletedAt')
            .populate('categoryId', 'name slug isActive displayOrder')
            .populate(
                'provider',
                'name username avatar createdAt providerDetails.isApproved providerDetails.experienceYears providerDetails.serviceAreas'
            )
            .lean();

        if (service && service.isDeleted !== true) {
            if (service.businessType !== 'shop') {
                const catDisabled =
                    service.categoryId &&
                    typeof service.categoryId === 'object' &&
                    service.categoryId.isActive === false;
                if (catDisabled || !isCatalogServiceRecordActive(service)) {
                    return res.status(404).json({ message: 'Service is currently unavailable.' });
                }
                const pruned = filterServiceVisibleHierarchy(service);
                if (!pruned) {
                    return res.status(404).json({ message: 'Service has no active options available.' });
                }
                res.set('Cache-Control', 'no-store');
                return res.json(pruned);
            }
            res.set('Cache-Control', 'no-store');
            return res.json(service);
        } else {
            return res.status(404).json({ message: 'Service not found' });
        }
    } catch (error) {
        console.error('getServiceById error:', error.message);
        res.status(500).json({ message: 'Unable to load service details.' });
    }
};

// @desc    Fetch nearby approved active catalog services
// @route   GET /api/services/nearby
// @access  Public
export const getNearbyServices = async (req, res) => {
    try {
        const { lng, lat, distance = 5 } = req.query;

        if (!lng || !lat) {
            return res.status(400).json({ message: 'Longitude and latitude are required' });
        }

        const lngNum = parseFloat(lng);
        const latNum = parseFloat(lat);
        const distNum = Math.min(Math.max(parseFloat(distance) || 5, 0.5), 100);
        if (!Number.isFinite(lngNum) || !Number.isFinite(latNum)) {
            return res.status(400).json({ message: 'Invalid coordinates.' });
        }

        const radius = distNum / 6378.1;

        const [disabledCategories, rawServices] = await Promise.all([
            Category.find({ isActive: { $ne: true } }).select('_id slug name').lean(),
            Service.find({
                isActive: true,
                isApproved: true,
                isDeleted: { $ne: true },
                businessType: { $ne: 'shop' },
                geoCoordinates: {
                    $geoWithin: {
                        $centerSphere: [[lngNum, latNum], radius]
                    }
                }
            })
                .populate('categoryId', 'name slug isActive displayOrder')
                .populate('provider', 'name avatar')
                .lean(),
        ]);

        const disabledIds = new Set(disabledCategories.map((c) => String(c._id)));
        const disabledSlugs = new Set(disabledCategories.map((c) => c.slug || slugifyCategory(c.name)));

        const services = (disabledCategories.length === 0
            ? rawServices
            : rawServices.filter((srv) => {
                const catId = srv.categoryId?._id ? String(srv.categoryId._id) : (srv.categoryId ? String(srv.categoryId) : '');
                if (catId && disabledIds.has(catId)) return false;
                return !disabledSlugs.has(slugifyCategory(srv.category));
            }))
            .map((srv) => filterServiceVisibleHierarchy(srv))
            .filter(Boolean);

        res.set('Cache-Control', 'no-store');
        res.json(services);
    } catch (error) {
        console.error('getNearbyServices error:', error.message);
        res.status(500).json({ message: 'Unable to load nearby services.' });
    }
};

const OBJECT_ID_RE = /^[a-f0-9]{24}$/i;

const findDuplicateShop = async ({ title, pincode, excludeId = null }) => {
    const filter = {
        businessType: 'shop',
        isDeleted: { $ne: true },
        title: { $regex: `^${escapeRegex(title)}$`, $options: 'i' },
        'location.zipCode': pincode,
    };
    if (excludeId && OBJECT_ID_RE.test(String(excludeId))) {
        filter._id = { $ne: excludeId };
    }
    return Service.findOne(filter).select('_id title moderationStatus').lean();
};

const parseShopPayload = async (body = {}) => {
    const errors = {};
    const title = String(body.name || body.title || '').trim();
    if (title.length < 2 || title.length > 120) {
        errors.name = 'Shop name must be between 2 and 120 characters.';
    }

    const rawCategoryId = String(body.categoryId || '').trim();
    const rawCategoryName = String(body.category || '').trim();
    let categoryDoc = null;

    if (rawCategoryId && OBJECT_ID_RE.test(rawCategoryId)) {
        categoryDoc = await Category.findById(rawCategoryId)
            .select('_id name slug isActive')
            .lean();
    } else if (rawCategoryId || rawCategoryName) {
        const lookupVal = rawCategoryName || rawCategoryId;
        categoryDoc = await Category.findOne({
            $or: [
                { name: { $regex: `^${escapeRegex(lookupVal)}$`, $options: 'i' } },
                { slug: slugifyCategory(lookupVal) },
            ],
        })
            .select('_id name slug isActive')
            .lean();
    }

    if (!categoryDoc) {
        errors.categoryId = 'Please select a valid active category from the SkillNear catalog.';
    } else if (categoryDoc.isActive !== true) {
        errors.categoryId = 'This category is currently disabled. Please choose an active category.';
    }

    const address = String(body.address || '').trim();
    if (address.length < 5 || address.length > 300) {
        errors.address = 'Business address must be between 5 and 300 characters.';
    }

    const city = String(body.city || DEFAULT_LAUNCH_CITY.city).trim() || DEFAULT_LAUNCH_CITY.city;
    const state = String(body.state || DEFAULT_LAUNCH_CITY.state || 'Uttar Pradesh').trim() || 'Uttar Pradesh';
    const area = String(body.area || body.locality || '').trim().slice(0, 120);
    const pincode = String(body.pincode || body.zipCode || '').replace(/\D/g, '').slice(0, 6);

    if (!/^\d{6}$/.test(pincode)) {
        errors.pincode = 'Please enter a valid 6-digit PIN code.';
    }

    const rawPhone = String(body.publicPhone || body.phone || '').replace(/\D/g, '');
    if (rawPhone && !/^[6-9]\d{9}$/.test(rawPhone)) {
        errors.publicPhone = 'Enter a valid 10-digit Indian mobile number.';
    }

    const rawLat = body.lat;
    const rawLng = body.lng;
    let geoCoordinates = { type: 'Point', coordinates: [0, 0] };
    const hasCoords =
        rawLat !== null && rawLat !== undefined && rawLat !== '' &&
        rawLng !== null && rawLng !== undefined && rawLng !== '';
    if (hasCoords) {
        const lat = Number(rawLat);
        const lng = Number(rawLng);
        if (
            !Number.isFinite(lat) || !Number.isFinite(lng) ||
            lat < -90 || lat > 90 || lng < -180 || lng > 180
        ) {
            errors.location = 'Map coordinates must be valid latitude and longitude values.';
        } else if (Math.abs(lat) > 0.0001 || Math.abs(lng) > 0.0001) {
            geoCoordinates = { type: 'Point', coordinates: [lng, lat] };
        }
    }

    const imgCheck = validateShopImagesInput(body);
    if (imgCheck.error) {
        errors.photos = imgCheck.error;
    }

    const errorKeys = Object.keys(errors);
    if (errorKeys.length > 0) {
        return { error: errors[errorKeys[0]], errors, code: imgCheck.code };
    }

    const rawDesc = String(body.description || '').trim().slice(0, 600);
    const description =
        rawDesc || `${title} — local ${categoryDoc.name} shop in ${[area, city].filter(Boolean).join(', ')}.`;

    return {
        data: {
            title,
            category: categoryDoc.name,
            categoryId: categoryDoc._id,
            description,
            images: imgCheck.images,
            location: {
                city,
                state,
                address,
                zipCode: pincode,
                isRemote: false,
            },
            coveragePincodes: [pincode],
            geoCoordinates,
            supportedLocations: [city],
            shopDetails: {
                area,
                publicPhone: rawPhone,
            },
        },
    };
};

// @desc    Get shop listings submitted by the authenticated user
// @route   GET /api/services/shops/mine
// @access  Private
export const getMyShops = async (req, res) => {
    try {
        const shops = await Service.find({
            businessType: 'shop',
            provider: req.user._id,
            isDeleted: { $ne: true },
        })
            .populate('categoryId', 'name slug isActive')
            .sort({ updatedAt: -1 })
            .lean();

        const isAdmin = req.user?.role === 'admin';
        const shopCount = shops.length;
        const maxShops = isAdmin ? null : MAX_USER_SHOPS;
        const canAddShop = isAdmin ? true : shopCount < MAX_USER_SHOPS;

        res.set('Cache-Control', 'no-store');
        res.json({ shops, shopCount, maxShops, canAddShop });
    } catch (error) {
        console.error('getMyShops error:', error.message);
        res.status(500).json({ message: 'Unable to load your shop listings right now.' });
    }
};

// @desc    Submit a new local shop listing (customer or provider; requires admin approval)
// @route   POST /api/services/shops
// @access  Private
export const createShopListing = async (req, res) => {
    const isAdmin = req.user?.role === 'admin';
    let lockTime = null;
    try {
        const parsed = await parseShopPayload(req.body);
        if (parsed.error) {
            return res.status(400).json({ message: parsed.error, errors: parsed.errors });
        }

        if (!isAdmin) {
            lockTime = await acquireUserShopLock(req.user._id);
            if (!lockTime) {
                return res.status(429).json({
                    code: 'SHOP_SUBMISSION_BUSY',
                    message: 'Another shop submission is in progress. Please try again.',
                });
            }

            const existingCount = await Service.countDocuments({
                businessType: 'shop',
                provider: req.user._id,
                isDeleted: { $ne: true },
            });
            if (existingCount >= MAX_USER_SHOPS) {
                return res.status(409).json({
                    code: 'SHOP_LIMIT_REACHED',
                    message: SHOP_LIMIT_MESSAGE,
                    shopCount: existingCount,
                    maxShops: MAX_USER_SHOPS,
                });
            }
        }

        const duplicate = await findDuplicateShop({
            title: parsed.data.title,
            pincode: parsed.data.location.zipCode,
        });
        if (duplicate) {
            return res.status(409).json({
                code: 'DUPLICATE_SHOP',
                message: 'A shop listing with this name and PIN code already exists.',
                errors: { name: 'A shop listing with this name and PIN code already exists.' },
            });
        }

        const shop = await Service.create({
            ...parsed.data,
            provider: req.user._id,
            businessType: 'shop',
            isCatalogManaged: false,
            price: 0,
            basePricePaise: 0,
            priceType: 'fixed',
            isActive: false,
            isApproved: false,
            moderationStatus: 'pending',
            rejectionReason: '',
        });

        const nextCount = isAdmin
            ? undefined
            : await Service.countDocuments({
                businessType: 'shop',
                provider: req.user._id,
                isDeleted: { $ne: true },
            });

        res.status(201).json({
            message: 'Shop submitted for admin approval.',
            shop,
            ...(isAdmin ? { maxShops: null } : { shopCount: nextCount, maxShops: MAX_USER_SHOPS }),
        });
    } catch (error) {
        console.error('createShopListing error:', error.message);
        res.status(500).json({ message: 'Unable to submit shop listing right now.' });
    } finally {
        if (lockTime) {
            await releaseUserShopLock(req.user._id, lockTime);
        }
    }
};

// @desc    Edit an owned shop listing (resets to pending admin approval)
// @route   PUT /api/services/shops/:id
// @access  Private (owner only)
export const updateShopListing = async (req, res) => {
    try {
        const id = String(req.params.id || '').trim();
        if (!OBJECT_ID_RE.test(id)) {
            return res.status(400).json({ message: 'Invalid shop listing ID.' });
        }

        const existing = await Service.findOne({ _id: id, businessType: 'shop', isDeleted: { $ne: true } });
        if (!existing) {
            return res.status(404).json({ message: 'Shop listing not found.' });
        }

        if (String(existing.provider) !== String(req.user._id)) {
            return res.status(403).json({ message: 'You can only edit your own shop listings.' });
        }

        const parsed = await parseShopPayload(req.body);
        if (parsed.error) {
            return res.status(400).json({ message: parsed.error, errors: parsed.errors });
        }

        const duplicate = await findDuplicateShop({
            title: parsed.data.title,
            pincode: parsed.data.location.zipCode,
            excludeId: existing._id,
        });
        if (duplicate) {
            return res.status(409).json({
                code: 'DUPLICATE_SHOP',
                message: 'Another shop listing with this name and PIN code already exists.',
                errors: { name: 'Another shop listing with this name and PIN code already exists.' },
            });
        }

        // Approved & active shops stay live while proposed changes wait in pendingShopEdit
        if (existing.isApproved && existing.isActive) {
            const nextRevision = Number(existing.pendingShopEdit?.revision || 0) + 1;
            existing.pendingShopEdit = {
                status: 'pending',
                revision: nextRevision,
                submittedAt: new Date(),
                reviewedAt: null,
                rejectionReason: '',
                data: parsed.data,
            };
            await existing.save();

            return res.json({
                message: 'Update submitted for admin review. Your approved shop stays live.',
                shop: existing,
                hasPendingEdit: true,
            });
        }

        existing.title = parsed.data.title;
        existing.category = parsed.data.category;
        existing.categoryId = parsed.data.categoryId;
        existing.description = parsed.data.description;
        existing.images = parsed.data.images;
        existing.location = parsed.data.location;
        existing.coveragePincodes = parsed.data.coveragePincodes;
        existing.geoCoordinates = parsed.data.geoCoordinates;
        existing.supportedLocations = parsed.data.supportedLocations;
        existing.shopDetails = {
            ...(existing.shopDetails?.toObject?.() || existing.shopDetails || {}),
            area: parsed.data.shopDetails.area,
            publicPhone: parsed.data.shopDetails.publicPhone,
        };
        // First-time / rejected drafts require admin approval before going live
        existing.isActive = false;
        existing.isApproved = false;
        existing.moderationStatus = 'pending';
        existing.rejectionReason = '';
        existing.pendingShopEdit = {
            status: 'none',
            revision: Number(existing.pendingShopEdit?.revision || 0),
            submittedAt: null,
            reviewedAt: null,
            rejectionReason: '',
            data: null,
        };

        await existing.save();

        res.json({
            message: 'Changes submitted for admin approval.',
            shop: existing,
            hasPendingEdit: false,
        });
    } catch (error) {
        console.error('updateShopListing error:', error.message);
        res.status(500).json({ message: 'Unable to update shop listing right now.' });
    }
};

// @desc    Admin creates a shop listing directly (approved & live by default)
// @route   POST /api/admin/shops
// @access  Private/Admin
export const createAdminShop = async (req, res) => {
    try {
        const parsed = await parseShopPayload(req.body);
        if (parsed.error) {
            return res.status(400).json({ message: parsed.error, errors: parsed.errors });
        }

        const duplicate = await findDuplicateShop({
            title: parsed.data.title,
            pincode: parsed.data.location.zipCode,
        });
        if (duplicate) {
            return res.status(409).json({
                code: 'DUPLICATE_SHOP',
                message: 'A shop listing with this name and PIN code already exists.',
                errors: { name: 'A shop listing with this name and PIN code already exists.' },
            });
        }

        const shop = await Service.create({
            ...parsed.data,
            provider: req.user._id,
            businessType: 'shop',
            isCatalogManaged: false,
            price: 0,
            basePricePaise: 0,
            priceType: 'fixed',
            isActive: true,
            isApproved: true,
            moderationStatus: 'approved',
            rejectionReason: '',
        });

        res.status(201).json({
            message: 'Shop created and published.',
            shop,
        });
    } catch (error) {
        console.error('createAdminShop error:', error.message);
        res.status(500).json({ message: 'Unable to create shop listing right now.' });
    }
};

// @desc    Admin updates any shop listing directly
// @route   PUT /api/admin/shops/:serviceId
// @access  Private/Admin
export const updateAdminShop = async (req, res) => {
    try {
        const id = String(req.params.serviceId || '').trim();
        if (!OBJECT_ID_RE.test(id)) {
            return res.status(400).json({ message: 'Invalid shop listing ID.' });
        }

        const existing = await Service.findOne({ _id: id, businessType: 'shop', isDeleted: { $ne: true } });
        if (!existing) {
            return res.status(404).json({ message: 'Shop listing not found.' });
        }

        const parsed = await parseShopPayload(req.body);
        if (parsed.error) {
            return res.status(400).json({ message: parsed.error, errors: parsed.errors });
        }

        const duplicate = await findDuplicateShop({
            title: parsed.data.title,
            pincode: parsed.data.location.zipCode,
            excludeId: existing._id,
        });
        if (duplicate) {
            return res.status(409).json({
                code: 'DUPLICATE_SHOP',
                message: 'Another shop listing with this name and PIN code already exists.',
                errors: { name: 'Another shop listing with this name and PIN code already exists.' },
            });
        }

        existing.title = parsed.data.title;
        existing.category = parsed.data.category;
        existing.categoryId = parsed.data.categoryId;
        existing.description = parsed.data.description;
        existing.images = parsed.data.images;
        existing.location = parsed.data.location;
        existing.coveragePincodes = parsed.data.coveragePincodes;
        existing.geoCoordinates = parsed.data.geoCoordinates;
        existing.supportedLocations = parsed.data.supportedLocations;
        existing.shopDetails = {
            ...(existing.shopDetails?.toObject?.() || existing.shopDetails || {}),
            area: parsed.data.shopDetails.area,
            publicPhone: parsed.data.shopDetails.publicPhone,
        };
        // Admin direct edit supersedes any pending revision
        existing.pendingShopEdit = {
            status: 'none',
            revision: Number(existing.pendingShopEdit?.revision || 0),
            submittedAt: null,
            reviewedAt: new Date(),
            rejectionReason: '',
            data: null,
        };

        await existing.save();

        res.json({
            message: 'Shop updated successfully.',
            shop: existing,
        });
    } catch (error) {
        console.error('updateAdminShop error:', error.message);
        res.status(500).json({ message: 'Unable to update shop listing right now.' });
    }
};

// @desc    Soft-delete a shop listing (owner or admin only); cancels pending edits and frees quota slot
// @route   DELETE /api/services/shops/:id
// @access  Private (owner or admin)
export const deleteShopListing = async (req, res) => {
    try {
        const id = String(req.params.id || '').trim();
        if (!OBJECT_ID_RE.test(id)) {
            return res.status(400).json({ message: 'Invalid shop listing ID.' });
        }

        const existing = await Service.findOne({ _id: id, businessType: 'shop', isDeleted: { $ne: true } });
        if (!existing) {
            return res.status(404).json({ message: 'Shop listing not found.' });
        }

        const isAdmin = req.user?.role === 'admin';
        const isOwner = String(existing.provider) === String(req.user._id);
        if (!isOwner && !isAdmin) {
            return res.status(403).json({ message: 'You can only delete your own shop listings.' });
        }

        existing.isDeleted = true;
        existing.deletedAt = new Date();
        existing.deletedBy = req.user._id;
        existing.isActive = false;
        existing.isApproved = false;
        existing.pendingShopEdit = {
            status: 'none',
            revision: Number(existing.pendingShopEdit?.revision || 0),
            submittedAt: null,
            reviewedAt: new Date(),
            rejectionReason: '',
            data: null,
        };
        await existing.save();

        const shopCount = await Service.countDocuments({
            businessType: 'shop',
            provider: existing.provider,
            isDeleted: { $ne: true },
        });
        const maxShops = isAdmin && isOwner ? null : MAX_USER_SHOPS;

        res.json({
            message: 'Shop deleted.',
            shopId: String(existing._id),
            shopCount,
            maxShops,
            canAddShop: maxShops === null ? true : shopCount < maxShops,
        });
    } catch (error) {
        console.error('deleteShopListing error:', error.message);
        res.status(500).json({ message: 'Unable to delete shop listing right now.' });
    }
};

// @desc    Atomically approve a pending shop revision (blocks stale revision approvals)
// @route   PUT /api/admin/shops/:serviceId/revision/approve
// @access  Private/Admin
export const approveShopRevision = async (req, res) => {
    try {
        const id = String(req.params.serviceId || '').trim();
        if (!OBJECT_ID_RE.test(id)) {
            return res.status(400).json({ message: 'Invalid shop listing ID.' });
        }

        const requestedRev = req.body?.revision !== undefined && req.body?.revision !== ''
            ? Number(req.body.revision)
            : null;

        const current = await Service.findOne({ _id: id, businessType: 'shop', isDeleted: { $ne: true } }).lean();
        if (!current) {
            return res.status(404).json({ message: 'Shop listing not found.' });
        }
        if (current.pendingShopEdit?.status !== 'pending' || !current.pendingShopEdit?.data) {
            return res.status(409).json({
                code: 'NO_PENDING_REVISION',
                message: 'There is no pending update to approve for this shop.',
            });
        }
        if (requestedRev !== null && Number(current.pendingShopEdit.revision) !== requestedRev) {
            return res.status(409).json({
                code: 'REVISION_STALE',
                message: 'A newer edit was submitted. Refresh and review the latest changes before approving.',
            });
        }

        const proposed = current.pendingShopEdit.data;
        const duplicate = await findDuplicateShop({
            title: proposed.title,
            pincode: proposed.location?.zipCode,
            excludeId: current._id,
        });
        if (duplicate) {
            return res.status(409).json({
                code: 'DUPLICATE_SHOP',
                message: 'Another shop listing with this name and PIN code already exists.',
            });
        }

        const revMatch = Number(current.pendingShopEdit.revision);
        const updated = await Service.findOneAndUpdate(
            {
                _id: current._id,
                businessType: 'shop',
                isDeleted: { $ne: true },
                'pendingShopEdit.status': 'pending',
                'pendingShopEdit.revision': revMatch,
            },
            {
                $set: {
                    title: proposed.title,
                    category: proposed.category,
                    categoryId: proposed.categoryId,
                    description: proposed.description,
                    images: Array.isArray(proposed.images) ? proposed.images : [],
                    location: proposed.location,
                    coveragePincodes: Array.isArray(proposed.coveragePincodes) ? proposed.coveragePincodes : [],
                    geoCoordinates: proposed.geoCoordinates,
                    supportedLocations: Array.isArray(proposed.supportedLocations) ? proposed.supportedLocations : [],
                    shopDetails: {
                        ...(current.shopDetails || {}),
                        area: proposed.shopDetails?.area || '',
                        publicPhone: proposed.shopDetails?.publicPhone || '',
                    },
                    isActive: true,
                    isApproved: true,
                    moderationStatus: 'approved',
                    rejectionReason: '',
                    'pendingShopEdit.status': 'none',
                    'pendingShopEdit.data': null,
                    'pendingShopEdit.rejectionReason': '',
                    'pendingShopEdit.reviewedAt': new Date(),
                },
            },
            { returnDocument: 'after' }
        ).lean();

        if (!updated) {
            return res.status(409).json({
                code: 'REVISION_STALE',
                message: 'A newer edit was submitted before approval completed. Refresh and review again.',
            });
        }

        res.json({
            message: 'Pending shop update approved and published.',
            shop: updated,
        });
    } catch (error) {
        console.error('approveShopRevision error:', error.message);
        res.status(500).json({ message: 'Unable to approve pending shop update.' });
    }
};

// @desc    Reject a pending shop revision while keeping the last approved shop live
// @route   PUT /api/admin/shops/:serviceId/revision/reject
// @access  Private/Admin
export const rejectShopRevision = async (req, res) => {
    try {
        const id = String(req.params.serviceId || '').trim();
        if (!OBJECT_ID_RE.test(id)) {
            return res.status(400).json({ message: 'Invalid shop listing ID.' });
        }

        const requestedRev = req.body?.revision !== undefined && req.body?.revision !== ''
            ? Number(req.body.revision)
            : null;
        const reason = String(req.body?.reason || '').trim().slice(0, 300);

        const matchFilter = {
            _id: id,
            businessType: 'shop',
            isDeleted: { $ne: true },
            'pendingShopEdit.status': 'pending',
            ...(requestedRev !== null ? { 'pendingShopEdit.revision': requestedRev } : {}),
        };

        const updated = await Service.findOneAndUpdate(
            matchFilter,
            {
                $set: {
                    'pendingShopEdit.status': 'rejected',
                    'pendingShopEdit.rejectionReason': reason,
                    'pendingShopEdit.reviewedAt': new Date(),
                },
            },
            { returnDocument: 'after' }
        ).lean();

        if (!updated) {
            return res.status(409).json({
                code: 'REVISION_STALE',
                message: 'This pending update is no longer current. Please refresh and review again.',
            });
        }

        res.json({
            message: 'Pending shop update rejected. The approved version remains live.',
            shop: updated,
        });
    } catch (error) {
        console.error('rejectShopRevision error:', error.message);
        res.status(500).json({ message: 'Unable to reject pending shop update.' });
    }
};
