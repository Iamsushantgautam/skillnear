import mongoose from 'mongoose';
import Category from '../models/Category.js';
import Service from '../models/Service.js';
import Booking from '../models/Booking.js';
import ProviderProfession from '../models/ProviderProfession.js';
import { getServiceMappingSummary, normalizeIdList } from '../utils/professionHelpers.js';
import { notifyProvidersForNewCatalogItems } from '../services/catalogNotificationService.js';

const emitCatalogUpdated = (io, payload = {}) => {
    if (!io) return;
    io.emit('catalogUpdated', {
        ...payload,
        updatedAt: new Date().toISOString(),
    });
};

const handleCatalogServerError = (res, error, context = 'catalog') => {
    if (error?.name === 'ValidationError' && error?.errors) {
        const fieldErrors = {};
        for (const [k, v] of Object.entries(error.errors)) {
            if (v?.message) fieldErrors[k] = v.message;
        }
        const firstMsg = Object.values(fieldErrors)[0] || 'Validation failed. Check highlighted fields.';
        return res.status(400).json({ message: firstMsg, errors: fieldErrors });
    }
    if (error?.name === 'CastError') {
        return res.status(400).json({ message: 'Invalid identifier or value format.' });
    }
    if (error?.code === 11000) {
        return res.status(409).json({ message: 'A duplicate catalog record already exists.' });
    }
    console.error(`[AdminCatalog] ${context}:`, {
        name: error?.name || 'Error',
        code: error?.code || '',
    });
    return res.status(500).json({
        message: 'Server error while processing catalog request. Please try again.',
    });
};

const validateAssignedProfessionIds = async (rawIds = []) => {
    const cleanIds = normalizeIdList(rawIds);
    if (rawIds !== undefined && Array.isArray(rawIds) && rawIds.length > 0 && cleanIds.length === 0) {
        return { valid: false, message: 'Provide valid profession IDs.' };
    }
    if (cleanIds.length === 0) return { valid: true, ids: [] };

    const activeDocs = await ProviderProfession.find({
        _id: { $in: cleanIds.map((id) => new mongoose.Types.ObjectId(id)) },
        isActive: true,
    })
        .select('_id')
        .lean();
    if (activeDocs.length !== cleanIds.length) {
        return {
            valid: false,
            code: 'INVALID_PROFESSION',
            message: 'One or more selected professions do not exist or are inactive.',
        };
    }
    return { valid: true, ids: cleanIds };
};

const attachMappingSummary = async (serviceDoc) => {
    if (!serviceDoc || serviceDoc.businessType === 'shop') {
        return serviceDoc ? { ...serviceDoc, mappingSummary: null } : serviceDoc;
    }
    const activeProfs = await ProviderProfession.find({ isActive: true }).select('_id').lean();
    const activeProfSet = new Set(activeProfs.map((p) => String(p._id)));
    return {
        ...serviceDoc,
        mappingSummary: getServiceMappingSummary(serviceDoc, activeProfSet),
    };
};
import {
    slugifyCategory,
    validateCategoryInput,
    validateCatalogServiceInput,
} from '../utils/catalogHelpers.js';
import { isValidObjectId } from '../utils/security.js';
import { DEFAULT_LAUNCH_CITY, isSupportedCity } from '../config/launchCities.js';

const countBookingsByService = async (serviceIds = []) => {
    const validIds = serviceIds.filter(isValidObjectId).map((id) => new mongoose.Types.ObjectId(id));
    if (validIds.length === 0) return new Map();

    const rows = await Booking.aggregate([
        {
            $match: {
                $or: [
                    { service: { $in: validIds } },
                    { 'items.service': { $in: validIds } },
                ],
            },
        },
        {
            $project: {
                refs: {
                    $setUnion: [
                        ['$service'],
                        {
                            $map: {
                                input: { $ifNull: ['$items', []] },
                                as: 'item',
                                in: '$$item.service',
                            },
                        },
                    ],
                },
            },
        },
        { $unwind: '$refs' },
        { $match: { refs: { $in: validIds } } },
        { $group: { _id: '$refs', count: { $sum: 1 } } },
    ]);

    const map = new Map();
    for (const row of rows) {
        map.set(String(row._id), row.count);
    }
    return map;
};

// @desc    List all categories with service & booking counts
// @route   GET /api/admin/catalog/categories
// @access  Private/Admin
export const listAdminCategories = async (req, res) => {
    try {
        const categories = await Category.find({})
            .sort({ displayOrder: 1, name: 1 })
            .lean();

        const services = await Service.find({})
            .select('_id category categoryId isActive isApproved')
            .lean();

        const bookingCounts = await countBookingsByService(services.map((s) => String(s._id)));

        const statsByCatId = new Map();
        const statsBySlug = new Map();

        for (const srv of services) {
            const catId = srv.categoryId ? String(srv.categoryId) : '';
            const slug = slugifyCategory(srv.category);
            const bCount = bookingCounts.get(String(srv._id)) || 0;

            const bucket = catId
                ? (statsByCatId.get(catId) || { serviceCount: 0, activeServiceCount: 0, bookingCount: 0 })
                : (statsBySlug.get(slug) || { serviceCount: 0, activeServiceCount: 0, bookingCount: 0 });

            bucket.serviceCount += 1;
            if (srv.isActive && srv.isApproved) bucket.activeServiceCount += 1;
            bucket.bookingCount += bCount;

            if (catId) statsByCatId.set(catId, bucket);
            else if (slug) statsBySlug.set(slug, bucket);
        }

        const payload = categories.map((cat) => {
            const idStr = String(cat._id);
            const byId = statsByCatId.get(idStr) || { serviceCount: 0, activeServiceCount: 0, bookingCount: 0 };
            const bySlug = statsBySlug.get(cat.slug) || { serviceCount: 0, activeServiceCount: 0, bookingCount: 0 };
            return {
                ...cat,
                serviceCount: byId.serviceCount + bySlug.serviceCount,
                activeServiceCount: byId.activeServiceCount + bySlug.activeServiceCount,
                bookingCount: byId.bookingCount + bySlug.bookingCount,
            };
        });

        res.json({ categories: payload });
    } catch (error) {
        return handleCatalogServerError(res, error, 'listAdminCategories');
    }
};

// @desc    Create a service category
// @route   POST /api/admin/catalog/categories
// @access  Private/Admin
export const createCategory = async (req, res) => {
    try {
        const { data, errors, isValid } = validateCategoryInput(req.body, { partial: false });
        if (!isValid) {
            return res.status(400).json({ message: Object.values(errors)[0], errors });
        }

        const existing = await Category.findOne({ slug: data.slug });
        if (existing) {
            return res.status(409).json({
                message: `A category with slug "${data.slug}" already exists.`,
            });
        }

        if (data.displayOrder === undefined) {
            const maxCat = await Category.findOne({}).sort({ displayOrder: -1 }).select('displayOrder').lean();
            data.displayOrder = (maxCat?.displayOrder ?? -1) + 1;
        }

        const category = await Category.create(data);

        // Link any existing services matching this category slug/name that do not yet have categoryId
        await Service.updateMany(
            {
                categoryId: null,
                category: { $regex: `^${category.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, $options: 'i' },
            },
            { $set: { categoryId: category._id, category: category.name } }
        );
        emitCatalogUpdated(req.io, { type: 'category', id: String(category._id), action: 'create' });

        res.status(201).json({ category });
    } catch (error) {
        if (error?.code === 11000) {
            return res.status(409).json({ message: 'A category with this slug already exists.' });
        }
        return handleCatalogServerError(res, error, 'createCategory');
    }
};

// @desc    Update a service category
// @route   PUT /api/admin/catalog/categories/:id
// @access  Private/Admin
export const updateCategory = async (req, res) => {
    try {
        if (!isValidObjectId(req.params.id)) {
            return res.status(400).json({ message: 'Invalid category ID.' });
        }

        const category = await Category.findById(req.params.id);
        if (!category) {
            return res.status(404).json({ message: 'Category not found.' });
        }

        const { data, errors, isValid } = validateCategoryInput(req.body, { partial: true });
        if (!isValid) {
            return res.status(400).json({ message: Object.values(errors)[0], errors });
        }

        if (data.slug && data.slug !== category.slug) {
            const conflict = await Category.findOne({ slug: data.slug, _id: { $ne: category._id } });
            if (conflict) {
                return res.status(409).json({
                    message: `Another category already uses slug "${data.slug}".`,
                });
            }
        }

        const prevName = category.name;
        Object.assign(category, data);
        await category.save();

        // Keep legacy Service.category text field synced with renamed Category.name
        if (data.name && data.name !== prevName) {
            await Service.updateMany(
                { categoryId: category._id },
                { $set: { category: category.name } }
            );
        }
        emitCatalogUpdated(req.io, { type: 'category', id: String(category._id), action: 'update' });

        res.json({ category });
    } catch (error) {
        if (error?.code === 11000) {
            return res.status(409).json({ message: 'A category with this slug already exists.' });
        }
        return handleCatalogServerError(res, error, 'updateCategory');
    }
};

// @desc    Reorder categories atomically
// @route   PUT /api/admin/catalog/categories/reorder
// @access  Private/Admin
export const reorderCategories = async (req, res) => {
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
            return res.status(400).json({ message: 'Provide valid category order items.' });
        }

        await Category.bulkWrite(ops);
        const categories = await Category.find({}).sort({ displayOrder: 1, name: 1 }).lean();
        res.json({ categories });
    } catch (error) {
        return handleCatalogServerError(res, error, 'reorderCategories');
    }
};

// @desc    Enable or disable a category
// @route   PUT /api/admin/catalog/categories/:id/status
// @access  Private/Admin
export const updateCategoryStatus = async (req, res) => {
    try {
        if (!isValidObjectId(req.params.id)) {
            return res.status(400).json({ message: 'Invalid category ID.' });
        }

        const category = await Category.findById(req.params.id);
        if (!category) {
            return res.status(404).json({ message: 'Category not found.' });
        }

        if (typeof req.body?.isActive !== 'boolean') {
            return res.status(400).json({ message: 'isActive boolean is required.' });
        }

        category.isActive = req.body.isActive;
        await category.save();
        emitCatalogUpdated(req.io, { type: 'category', id: String(category._id), isActive: category.isActive, action: 'status' });
        res.json({ category });
    } catch (error) {
        return handleCatalogServerError(res, error, 'updateCategoryStatus');
    }
};

// @desc    Delete category only if no services reference it
// @route   DELETE /api/admin/catalog/categories/:id
// @access  Private/Admin
export const deleteCategory = async (req, res) => {
    try {
        if (!isValidObjectId(req.params.id)) {
            return res.status(400).json({ message: 'Invalid category ID.' });
        }

        const category = await Category.findById(req.params.id);
        if (!category) {
            return res.status(404).json({ message: 'Category not found.' });
        }

        const escapedName = category.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const serviceCount = await Service.countDocuments({
            $or: [
                { categoryId: category._id },
                { category: { $regex: `^${escapedName}$`, $options: 'i' } },
            ],
        });

        if (serviceCount > 0) {
            return res.status(409).json({
                code: 'CATEGORY_IN_USE',
                message: `Cannot delete "${category.name}" because ${serviceCount} service(s) belong to it. Disable the category instead to preserve historical records.`,
            });
        }

        await category.deleteOne();
        emitCatalogUpdated(req.io, { type: 'category', id: String(category._id), action: 'delete' });
        res.json({ message: 'Category deleted.' });
    } catch (error) {
        return handleCatalogServerError(res, error, 'deleteCategory');
    }
};

// @desc    List catalog services for admin with filters and booking reference counts
// @route   GET /api/admin/catalog/services
// @access  Private/Admin
export const listAdminCatalogServices = async (req, res) => {
    try {
        const filter = {};
        if (req.query.categoryId && isValidObjectId(req.query.categoryId)) {
            filter.categoryId = req.query.categoryId;
        }
        if (req.query.status === 'active') {
            filter.isActive = true;
            filter.isApproved = true;
        } else if (req.query.status === 'inactive') {
            filter.$or = [{ isActive: false }, { isApproved: false }];
        }
        if (req.query.keyword && String(req.query.keyword).trim()) {
            const kw = String(req.query.keyword).trim();
            const kwCond = [
                { title: { $regex: kw, $options: 'i' } },
                { category: { $regex: kw, $options: 'i' } },
                { description: { $regex: kw, $options: 'i' } },
                { 'variants.name': { $regex: kw, $options: 'i' } },
            ];
            if (filter.$or) {
                filter.$and = [{ $or: filter.$or }, { $or: kwCond }];
                delete filter.$or;
            } else {
                filter.$or = kwCond;
            }
        }

        const [services, activeProfs] = await Promise.all([
            Service.find(filter)
                .populate('categoryId', 'name slug isActive displayOrder')
                .populate('provider', 'name email avatar')
                .sort({ displayOrder: 1, createdAt: -1 })
                .lean(),
            ProviderProfession.find({ isActive: true }).select('_id name slug').lean(),
        ]);

        const activeProfSet = new Set(activeProfs.map((p) => String(p._id)));
        const bookingCounts = await countBookingsByService(services.map((s) => String(s._id)));

        const payload = services.map((srv) => ({
            ...srv,
            bookingCount: bookingCounts.get(String(srv._id)) || 0,
            mappingSummary:
                srv.businessType === 'shop'
                    ? null
                    : getServiceMappingSummary(srv, activeProfSet),
        }));

        res.json({ services: payload, activeProfessions: activeProfs });
    } catch (error) {
        return handleCatalogServerError(res, error, 'listAdminCatalogServices');
    }
};

// @desc    Create a centralized catalog service under an existing category
// @route   POST /api/admin/catalog/services
// @access  Private/Admin
export const createCatalogService = async (req, res) => {
    try {
        const { data, errors, isValid } = validateCatalogServiceInput(req.body, { partial: false });
        if (!isValid) {
            return res.status(400).json({ message: Object.values(errors)[0], errors });
        }

        const category = await Category.findById(data.categoryId).lean();
        if (!category) {
            return res.status(404).json({ message: 'Selected category was not found.' });
        }

        if (data.isConsultation === true) {
            const existingConsult = await Service.findOne({
                categoryId: category._id,
                isConsultation: true,
            })
                .select('_id title')
                .lean();
            if (existingConsult) {
                return res.status(409).json({
                    code: 'DUPLICATE_CONSULTATION',
                    message: `"${category.name}" already has a consultation service ("${existingConsult.title}"). Edit that entry instead of creating a duplicate.`,
                });
            }
        }

        const existingCatService = await Service.findOne({
            categoryId: category._id,
            isCatalogManaged: true,
            businessType: 'service',
        })
            .select('provider')
            .lean();

        if (data.displayOrder === undefined) {
            const lastSrv = await Service.findOne({ categoryId: category._id })
                .sort({ displayOrder: -1 })
                .select('displayOrder')
                .lean();
            data.displayOrder = (lastSrv?.displayOrder ?? -1) + 1;
        }

        const supportedLocations =
            Array.isArray(data.supportedLocations) && data.supportedLocations.length > 0
                ? data.supportedLocations
                : [DEFAULT_LAUNCH_CITY.city];
        const includesLaunchCity = supportedLocations.some((entry) => isSupportedCity(entry));
        const defaultLocation = includesLaunchCity
            ? {
                  city: DEFAULT_LAUNCH_CITY.city,
                  state: DEFAULT_LAUNCH_CITY.state,
                  isRemote: false,
              }
            : { isRemote: false };

        if (data.eligibleProfessionIds !== undefined) {
            const profCheck = await validateAssignedProfessionIds(data.eligibleProfessionIds);
            if (!profCheck.valid) {
                return res.status(400).json({
                    code: profCheck.code || 'INVALID_PROFESSION',
                    message: profCheck.message,
                    errors: { eligibleProfessionIds: profCheck.message },
                });
            }
            data.eligibleProfessionIds = profCheck.ids;
        }

        const service = await Service.create({
            ...data,
            category: category.name,
            categoryId: category._id,
            provider: existingCatService?.provider || req.user._id,
            businessType: 'service',
            supportedLocations,
            location: defaultLocation,
            isApproved: true,
            isActive: data.isActive !== undefined ? data.isActive : true,
            isCatalogManaged: true,
        });

        const populated = await Service.findById(service._id)
            .populate('categoryId', 'name slug isActive displayOrder')
            .populate('provider', 'name email avatar')
            .lean();

        await notifyProvidersForNewCatalogItems({
            io: req.io,
            beforeDoc: null,
            afterDoc: populated,
            senderId: req.user?._id || null,
        });

        const withSummary = await attachMappingSummary({ ...populated, bookingCount: 0 });
        emitCatalogUpdated(req.io, { type: 'service', id: String(service._id), action: 'create' });
        res.status(201).json({ service: withSummary });
    } catch (error) {
        return handleCatalogServerError(res, error, 'createCatalogService');
    }
};

// @desc    Update a catalog service (preserves existing variant _id references)
// @route   PUT /api/admin/catalog/services/:id
// @access  Private/Admin
export const updateCatalogService = async (req, res) => {
    try {
        if (!isValidObjectId(req.params.id)) {
            return res.status(400).json({ message: 'Invalid service ID.' });
        }

        const service = await Service.findById(req.params.id);
        if (!service) {
            return res.status(404).json({ message: 'Service not found.' });
        }
        const beforeDoc = service.toObject ? service.toObject() : { ...service };

        const { data, errors, isValid } = validateCatalogServiceInput(req.body, { partial: true });
        if (!isValid) {
            return res.status(400).json({ message: Object.values(errors)[0], errors });
        }

        const nextCategoryId = data.categoryId || service.categoryId;
        const nextIsConsultation =
            data.isConsultation !== undefined ? Boolean(data.isConsultation) : Boolean(service.isConsultation);

        if (nextIsConsultation && !service.isConsultation) {
            const hasSubServices =
                (Array.isArray(service.subServices) && service.subServices.length > 0) ||
                (Array.isArray(data.subServices) && data.subServices.length > 0);
            if (hasSubServices) {
                return res.status(400).json({
                    code: 'REGULAR_SERVICE_WITH_SUBSERVICES',
                    message: 'Cannot convert a regular service with sub-services into a consultation. Use Add Consultation to create a standalone consultation service.',
                });
            }
        }

        if (nextIsConsultation && nextCategoryId) {
            const duplicateConsult = await Service.findOne({
                _id: { $ne: service._id },
                categoryId: nextCategoryId,
                isConsultation: true,
            })
                .select('_id title')
                .lean();
            if (duplicateConsult) {
                return res.status(409).json({
                    code: 'DUPLICATE_CONSULTATION',
                    message: `This category already has a consultation service ("${duplicateConsult.title}"). Edit that entry instead of creating a duplicate.`,
                });
            }
        }

        if (data.categoryId) {
            const category = await Category.findById(data.categoryId).lean();
            if (!category) {
                return res.status(404).json({ message: 'Selected category was not found.' });
            }
            service.categoryId = category._id;
            service.category = category.name;
            delete data.categoryId;
        }

        if (data.variants !== undefined) {
            // Preserve existing Mongoose subdocument _ids whenever supplied
            service.variants = data.variants.map((variant) => {
                if (variant._id) {
                    return variant;
                }
                const { _id, ...rest } = variant;
                return rest;
            });
            delete data.variants;
        }

        if (data.eligibleProfessionIds !== undefined) {
            const profCheck = await validateAssignedProfessionIds(data.eligibleProfessionIds);
            if (!profCheck.valid) {
                return res.status(400).json({
                    code: profCheck.code || 'INVALID_PROFESSION',
                    message: profCheck.message,
                    errors: { eligibleProfessionIds: profCheck.message },
                });
            }
            data.eligibleProfessionIds = profCheck.ids;
        }

        Object.assign(service, data);
        await service.save();

        const populated = await Service.findById(service._id)
            .populate('categoryId', 'name slug isActive displayOrder')
            .populate('provider', 'name email avatar')
            .lean();
        await notifyProvidersForNewCatalogItems({
            io: req.io,
            beforeDoc,
            afterDoc: populated,
            senderId: req.user?._id || null,
        });
        const bookingCounts = await countBookingsByService([String(service._id)]);

        const withSummary = await attachMappingSummary({
            ...populated,
            bookingCount: bookingCounts.get(String(service._id)) || 0,
        });
        emitCatalogUpdated(req.io, { type: 'service', id: String(service._id), action: 'update' });
        res.json({
            service: withSummary,
        });
    } catch (error) {
        return handleCatalogServerError(res, error, 'updateCatalogService');
    }
};

// @desc    Reorder services atomically
// @route   PUT /api/admin/catalog/services/reorder
// @access  Private/Admin
export const reorderCatalogServices = async (req, res) => {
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
            return res.status(400).json({ message: 'Provide valid service order items.' });
        }

        await Service.bulkWrite(ops);
        res.json({ message: 'Service order updated.' });
    } catch (error) {
        return handleCatalogServerError(res, error, 'reorderCatalogServices');
    }
};

// @desc    Enable or disable a catalog service
// @route   PUT /api/admin/catalog/services/:id/status
// @access  Private/Admin
export const updateCatalogServiceStatus = async (req, res) => {
    try {
        if (!isValidObjectId(req.params.id)) {
            return res.status(400).json({ message: 'Invalid service ID.' });
        }

        const service = await Service.findById(req.params.id);
        if (!service) {
            return res.status(404).json({ message: 'Service not found.' });
        }
        const beforeDoc = service.toObject ? service.toObject() : { ...service };

        if (typeof req.body?.isActive !== 'boolean') {
            return res.status(400).json({ message: 'isActive boolean is required.' });
        }

        service.isActive = req.body.isActive;
        if (typeof req.body?.isApproved === 'boolean') {
            service.isApproved = req.body.isApproved;
        }
        await service.save();

        const populated = await Service.findById(service._id)
            .populate('categoryId', 'name slug isActive displayOrder')
            .populate('provider', 'name email avatar')
            .lean();
        await notifyProvidersForNewCatalogItems({
            io: req.io,
            beforeDoc,
            afterDoc: populated,
            senderId: req.user?._id || null,
        });
        const bookingCounts = await countBookingsByService([String(service._id)]);

        const withSummary = await attachMappingSummary({
            ...populated,
            bookingCount: bookingCounts.get(String(service._id)) || 0,
        });
        emitCatalogUpdated(req.io, { type: 'service', id: String(service._id), isActive: service.isActive, action: 'status' });
        res.json({
            service: withSummary,
        });
    } catch (error) {
        return handleCatalogServerError(res, error, 'updateCatalogServiceStatus');
    }
};

// @desc    Safely delete a catalog service (refuses if referenced by bookings)
// @route   DELETE /api/admin/catalog/services/:id
// @access  Private/Admin
export const deleteCatalogService = async (req, res) => {
    try {
        if (!isValidObjectId(req.params.id)) {
            return res.status(400).json({ message: 'Invalid service ID.' });
        }

        const service = await Service.findById(req.params.id);
        if (!service) {
            return res.status(404).json({ message: 'Service not found.' });
        }

        const bookingCount = await Booking.countDocuments({
            $or: [
                { service: service._id },
                { 'items.service': service._id },
            ],
        });

        if (bookingCount > 0) {
            return res.status(409).json({
                code: 'SERVICE_REFERENCED_BY_BOOKINGS',
                message: `Cannot delete "${service.title}" because ${bookingCount} historical booking(s) reference it. Disable the service instead to preserve records.`,
            });
        }

        await service.deleteOne();
        emitCatalogUpdated(req.io, { type: 'service', id: String(service._id), action: 'delete' });
        res.json({ message: 'Service deleted.' });
    } catch (error) {
        return handleCatalogServerError(res, error, 'deleteCatalogService');
    }
};

// @desc    Bulk import validated multi-level catalog groups (idempotent by categoryId + slug)
// @route   POST /api/admin/catalog/import
// @access  Private/Admin
export const bulkImportCatalogGroups = async (req, res) => {
    try {
        const groups = Array.isArray(req.body?.groups) ? req.body.groups : [];
        if (groups.length === 0) {
            return res.status(400).json({ message: 'Provide a non-empty groups array.' });
        }

        const results = { created: 0, updated: 0, failed: [] };

        for (let i = 0; i < groups.length; i += 1) {
            const raw = groups[i];
            const { data, errors, isValid } = validateCatalogServiceInput(raw, { partial: false });
            if (!isValid) {
                results.failed.push({ index: i, title: raw?.title || '', error: Object.values(errors)[0] });
                continue;
            }
            const category = await Category.findById(data.categoryId).lean();
            if (!category) {
                results.failed.push({ index: i, title: data.title, error: 'Category not found.' });
                continue;
            }

            const slug = raw.slug ? String(raw.slug).trim().toLowerCase() : data.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
            const existing = await Service.findOne({ categoryId: category._id, slug });
            if (existing) {
                const beforeDoc = existing.toObject ? existing.toObject() : { ...existing };
                Object.assign(existing, data, { slug, category: category.name, isCatalogManaged: true });
                await existing.save();
                await notifyProvidersForNewCatalogItems({
                    io: req.io,
                    beforeDoc,
                    afterDoc: { ...(existing.toObject ? existing.toObject() : existing), categoryId: category },
                    senderId: req.user?._id || null,
                });
                results.updated += 1;
            } else {
                const created = await Service.create({
                    ...data,
                    slug,
                    category: category.name,
                    categoryId: category._id,
                    provider: req.user._id,
                    businessType: 'service',
                    isCatalogManaged: true,
                    isApproved: data.isActive === true,
                    isActive: Boolean(data.isActive),
                });
                await notifyProvidersForNewCatalogItems({
                    io: req.io,
                    beforeDoc: null,
                    afterDoc: { ...(created.toObject ? created.toObject() : created), categoryId: category },
                    senderId: req.user?._id || null,
                });
                results.created += 1;
            }
        }

        res.json(results);
    } catch (error) {
        return handleCatalogServerError(res, error, 'bulkImportCatalogGroups');
    }
};
