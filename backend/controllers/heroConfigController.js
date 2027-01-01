import HeroConfig from '../models/HeroConfig.js';
import Category from '../models/Category.js';
import Service from '../models/Service.js';
import { filterServiceVisibleHierarchy } from '../utils/catalogHelpers.js';
import { isValidObjectId } from '../utils/security.js';

export const DEFAULT_PRIMARY_SLUGS = [
    'plumbers',
    'carpenters',
    'cleaning',
    'painting-and-water-proofing',
    'appliance-repair',
    'electricians',
];

export const DEFAULT_SECONDARY_SLUGS = [
    'native-smart-lock',
    'electronics',
];

const sanitizeCategoryList = (rawList, fieldName, errors, limit = 12) => {
    if (!Array.isArray(rawList)) {
        errors[fieldName] = 'Must be an array of category selections.';
        return [];
    }
    const seen = new Set();
    const cleaned = [];
    for (let i = 0; i < rawList.length; i += 1) {
        const raw = rawList[i];
        const categoryId = String(raw?.categoryId || raw?._id || '').trim();
        if (!isValidObjectId(categoryId)) {
            errors[fieldName] = `Item #${i + 1} requires a valid category.`;
            return [];
        }
        const serviceId = String(raw?.serviceId || '').trim();
        const subServiceId = String(raw?.subServiceId || '').trim();
        if ((serviceId && !isValidObjectId(serviceId)) || (subServiceId && (!serviceId || !isValidObjectId(subServiceId)))) {
            errors[fieldName] = `Item #${i + 1} requires a valid service hierarchy.`;
            return [];
        }
        const key = [categoryId, serviceId, subServiceId].join(':');
        if (seen.has(key)) continue;
        seen.add(key);
        cleaned.push({
            categoryId,
            ...(serviceId ? { serviceId } : {}),
            ...(subServiceId ? { subServiceId } : {}),
            label: String(raw?.label || '').trim().slice(0, 60),
            displayOrder: cleaned.length,
        });
        if (cleaned.length >= limit) break;
    }
    return cleaned;
};

export const validateHeroConfigInput = (body = {}, { manual = false } = {}) => {
    const errors = {};
    const data = {};

    if (body.primaryCategories !== undefined) {
        data.primaryCategories = sanitizeCategoryList(body.primaryCategories, 'primaryCategories', errors, manual ? 100 : 12);
    }

    if (body.secondaryCategories !== undefined) {
        data.secondaryCategories = sanitizeCategoryList(body.secondaryCategories, 'secondaryCategories', errors);
    }

    if (manual) for (const key of ['primaryTitle', 'mobileTitle', 'primarySubtitle']) {
        if (body[key] !== undefined) data[key] = String(body[key] || '').trim().slice(0, 150);
    }
    if (body.secondaryTitle !== undefined) {
        data.secondaryTitle = String(body.secondaryTitle || '').trim().slice(0, 80);
    }

    return {
        data,
        errors,
        isValid: Object.keys(errors).length === 0,
    };
};

const toResolvedTile = (cat, order, label = '') => ({
    categoryId: String(cat._id),
    slug: cat.slug,
    name: cat.name || cat.title || cat.slug,
    label: String(label || '').trim() || cat.name || cat.title || cat.slug,
    image: String(cat.image || '').trim(),
    secondaryImage: String(cat.secondaryImage || '').trim(),
    displayOrder: order,
});

export const resolveHeroConfig = (configDoc, categories = [], { includeInactive = false, services = [], manual = false } = {}) => {
    const validCategories = includeInactive
        ? categories
        : categories.filter((c) => c && c.isActive !== false);
    const byId = new Map(validCategories.map((c) => [String(c._id), c]));
    const bySlug = new Map(validCategories.map((c) => [String(c.slug || '').toLowerCase(), c]));

    if (!configDoc && manual) return { configured: false, primary: validCategories.filter(c=>c.isActive !== false).map((c,i)=>toResolvedTile(c,i)), primaryTitle: 'Browse by category', mobileTitle: 'Popular Services', primarySubtitle: 'Pick a trade to compare professionals charging per hour', secondary: [] };
    if (!configDoc) {
        const primary = DEFAULT_PRIMARY_SLUGS.map((slug) => bySlug.get(slug))
            .filter(Boolean)
            .map((cat, idx) => toResolvedTile(cat, idx));
        const secondary = DEFAULT_SECONDARY_SLUGS.map((slug) => bySlug.get(slug))
            .filter(Boolean)
            .map((cat, idx) => toResolvedTile(cat, idx));
        return {
            configured: false,
            primary,
            secondaryTitle: 'Smart Home Services',
            secondary,
        };
    }

    const serviceById = new Map(services.map(s => [String(s._id), s]));
    const resolveList = (list = []) =>
        [...list]
            .sort((a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0))
            .map((entry) => {
                const cat = byId.get(String(entry.categoryId || ''));
                if (!cat) return null;
                if (!entry.serviceId) return toResolvedTile(cat, entry.displayOrder ?? 0, entry.label);
                const raw = serviceById.get(String(entry.serviceId));
                if (!raw || (manual && raw.isConsultation) || String(raw.categoryId?._id || raw.categoryId || '') !== String(cat._id) || raw.businessType === 'shop' || raw.isDeleted === true) return null;
                const service = includeInactive ? raw : filterServiceVisibleHierarchy(raw);
                if (!service) return null;
                const sub = entry.subServiceId ? service.subServices?.find(s => String(s._id || '') === String(entry.subServiceId)) : null;
                if (entry.subServiceId && !sub) return null;
                const node = sub || service;
                const name = node.title || node.name;
                return { ...toResolvedTile(cat, entry.displayOrder ?? 0), serviceId: String(raw._id), ...(sub ? { subServiceId: String(sub._id) } : {}), name, label: String(entry.label || '').trim() || name, image: sub ? (sub.image || '') : (service.images?.[0] || ''), secondaryImage: sub ? (sub.secondaryImage || '') : (service.secondaryImage || service.images?.[1] || '') };
            })
            .filter(Boolean)
            .map((item, idx) => ({ ...item, displayOrder: idx }));

    return {
        configured: true,
        ...(manual ? { primaryTitle: configDoc.primaryTitle ?? 'Browse by category', mobileTitle: configDoc.mobileTitle ?? 'Popular Services', primarySubtitle: configDoc.primarySubtitle ?? 'Pick a trade to compare professionals charging per hour' } : {}),
        primary: resolveList(configDoc.primaryCategories),
        secondaryTitle: String(configDoc.secondaryTitle ?? 'Smart Home Services').trim(),
        secondary: resolveList(configDoc.secondaryCategories),
    };
};

const loadHeroServices = async (config) => {
    const ids = [...new Set([...(config?.primaryCategories || []), ...(config?.secondaryCategories || [])].map(x=>String(x.serviceId || '')).filter(Boolean))];
    return ids.length ? Service.find({ _id: { $in: ids } }).select('categoryId title images secondaryImage subServices variants isActive isApproved isDeleted businessType isConsultation').lean() : [];
};

// @desc    Public hero category slots resolved with live DB primary images
// @route   GET /api/catalog/hero-config
// @access  Public
const handlePublicConfig = async (req, res, manual = false) => {
    try {
        const [configDoc, categories] = await Promise.all([
            HeroConfig.findOne({ key: manual ? 'manual-pickup' : 'default' }).lean(),
            Category.find({ isActive: true }).sort({ displayOrder: 1, name: 1 }).lean(),
        ]);
        res.set('Cache-Control', 'no-store');
        res.json(resolveHeroConfig(configDoc, categories, { includeInactive: false, manual, services: await loadHeroServices(configDoc) }));
    } catch (error) {
        console.error('getPublicHeroConfig error:', error.message);
        res.status(500).json({ message: 'Unable to load hero categories.' });
    }
};

// @desc    Admin: get hero category configuration
// @route   GET /api/admin/hero-config
// @access  Private/Admin
const handleAdminConfig = async (req, res, manual = false) => {
    try {
        const [configDoc, categories] = await Promise.all([
            HeroConfig.findOne({ key: manual ? 'manual-pickup' : 'default' }).lean(),
            Category.find({}).sort({ displayOrder: 1, name: 1 }).lean(),
        ]);
        res.json(resolveHeroConfig(configDoc, categories, { includeInactive: true, manual, services: await loadHeroServices(configDoc) }));
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Admin: update hero category configuration and ordering
// @route   PUT /api/admin/hero-config
// @access  Private/Admin
const handleUpdateConfig = async (req, res, manual = false) => {
    try {
        const { data, errors, isValid } = validateHeroConfigInput(req.body, { manual });
        if (!isValid) {
            return res.status(400).json({ message: Object.values(errors)[0], errors });
        }

        const updatePayload = {
            ...(manual ? Object.fromEntries(['primaryTitle', 'mobileTitle', 'primarySubtitle'].filter(k => data[k] !== undefined).map(k => [k, data[k]])) : {}),
            ...(data.primaryCategories !== undefined ? { primaryCategories: data.primaryCategories } : {}),
            ...(data.secondaryCategories !== undefined ? { secondaryCategories: data.secondaryCategories } : {}),
            ...(data.secondaryTitle !== undefined ? { secondaryTitle: data.secondaryTitle } : {}),
        };

        const categories = await Category.find({}).sort({ displayOrder: 1, name: 1 }).lean();
        const selectedServices = await loadHeroServices(updatePayload);
        const validated = resolveHeroConfig(updatePayload, categories, { includeInactive: true, manual, services: selectedServices });
        if ((data.primaryCategories && validated.primary.length !== data.primaryCategories.length) || (data.secondaryCategories && validated.secondary.length !== data.secondaryCategories.length)) {
            return res.status(400).json({ message: 'One or more hero selections no longer match the catalog.' });
        }
        const configDoc = await HeroConfig.findOneAndUpdate(
            { key: manual ? 'manual-pickup' : 'default' },
            { $set: updatePayload, $setOnInsert: { key: manual ? 'manual-pickup' : 'default' } },
            { new: true, upsert: true }
        ).lean();

        res.json(resolveHeroConfig(configDoc, categories, { includeInactive: true, manual, services: await loadHeroServices(configDoc) }));
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

export const getPublicHeroConfig = (req,res) => handlePublicConfig(req,res);
export const getAdminHeroConfig = (req,res) => handleAdminConfig(req,res);
export const updateHeroConfig = (req,res) => handleUpdateConfig(req,res);
export const getPublicManualConfig = (req,res) => handlePublicConfig(req,res,true);
export const getAdminManualConfig = (req,res) => handleAdminConfig(req,res,true);
export const updateManualConfig = (req,res) => handleUpdateConfig(req,res,true);
