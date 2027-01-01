import mongoose from 'mongoose';
import User from '../models/User.js';
import Category from '../models/Category.js';
import Service from '../models/Service.js';
import ProviderProfession from '../models/ProviderProfession.js';
import ProviderConsultation from '../models/ProviderConsultation.js';
import { slugifyCategory } from '../utils/catalogHelpers.js';
import { normalizeIdList } from '../utils/professionHelpers.js';
import { buildCategoryEligibleProfessionMap } from '../utils/providerApplicationHelpers.js';
import { isValidObjectId } from '../utils/security.js';

const MAX_FEE_PAISE = 5000000;

const parseFeeInPaise = (body = {}) => {
    let feeInPaise = NaN;
    if (body.feeInPaise !== undefined && body.feeInPaise !== null && body.feeInPaise !== '') {
        feeInPaise = Math.round(Number(body.feeInPaise));
    } else if (body.feeInr !== undefined && body.feeInr !== null && body.feeInr !== '') {
        feeInPaise = Math.round(Number(body.feeInr) * 100);
    } else if (body.fee !== undefined && body.fee !== null && body.fee !== '') {
        feeInPaise = Math.round(Number(body.fee) * 100);
    }
    if (!Number.isFinite(feeInPaise) || feeInPaise < 0 || feeInPaise > MAX_FEE_PAISE) {
        return { valid: false, error: 'Consultation fee must be between ₹0 and ₹50,000.' };
    }
    return { valid: true, feeInPaise };
};

/**
 * Pure builder computing the provider's verified professions, eligible categories per
 * profession, live eligibility status for every consultation, and remaining slots.
 */
export const buildConsultationOverview = ({
    userDoc,
    consultationDocs = [],
    categories = [],
    services = [],
    professions = [],
} = {}) => {
    const pd = userDoc?.providerDetails || {};
    const activeProfsById = new Map();
    const activeProfSet = new Set();

    for (const p of Array.isArray(professions) ? professions : []) {
        if (!p || p.isActive === false) continue;
        const pid = String(p._id);
        activeProfsById.set(pid, p);
        activeProfSet.add(pid);
    }

    const approvedProfIds = normalizeIdList(pd.approvedProfessionIds).filter((pid) =>
        activeProfSet.has(pid)
    );
    const approvedProfSet = new Set(approvedProfIds);
    const approvedProfessions = approvedProfIds
        .map((pid) => activeProfsById.get(pid))
        .filter(Boolean)
        .map((p) => ({
            _id: String(p._id),
            name: String(p.name || '').trim(),
            slug: String(p.slug || '').trim(),
            icon: String(p.icon || 'wrench').trim(),
        }));

    const activeCatsById = new Map();
    for (const c of Array.isArray(categories) ? categories : []) {
        if (!c || c.isActive === false) continue;
        activeCatsById.set(String(c._id), c);
    }

    const eligibleMapByCatId = buildCategoryEligibleProfessionMap(
        (Array.isArray(services) ? services : []).filter(
            (s) => s && s.isActive !== false && s.isApproved !== false
        ),
        activeProfSet
    );

    // Map each active professionId -> active categories whose consultation allows it
    const categoriesByProfId = new Map();
    for (const [catId, profSet] of eligibleMapByCatId.entries()) {
        const cat = activeCatsById.get(String(catId));
        if (!cat) continue;
        for (const pid of profSet) {
            if (!categoriesByProfId.has(pid)) categoriesByProfId.set(pid, []);
            categoriesByProfId.get(pid).push({
                _id: String(cat._id),
                name: String(cat.name || '').trim(),
                slug: String(cat.slug || slugifyCategory(cat.name || '')).toLowerCase(),
                image: String(cat.image || '').trim(),
            });
        }
    }

    const mappedProfIds = new Set();
    const consultations = (Array.isArray(consultationDocs) ? consultationDocs : []).map((doc) => {
        const profId = doc.professionId ? String(doc.professionId._id || doc.professionId) : '';
        const profObj = profId ? activeProfsById.get(profId) || null : null;
        const catId = doc.categoryId ? String(doc.categoryId._id || doc.categoryId) : '';
        const catObj = catId ? activeCatsById.get(catId) || null : null;
        const eligibleCatsForProf = profId ? categoriesByProfId.get(profId) || [] : [];

        let isEligible = true;
        let unavailableReason = '';
        let unavailableMessage = '';

        if (!profId || doc.needsProfessionMapping) {
            isEligible = false;
            unavailableReason = 'UNMAPPED';
            unavailableMessage = 'Assign a verified profession to publish this consultation.';
        } else if (!profObj) {
            isEligible = false;
            unavailableReason = 'PROFESSION_INACTIVE';
            unavailableMessage = 'This profession is currently inactive. Unavailable for new bookings.';
        } else if (!approvedProfSet.has(profId)) {
            isEligible = false;
            unavailableReason = 'PROFESSION_REVOKED';
            unavailableMessage =
                'Profession verification is no longer active. Unavailable for new bookings.';
        } else if (catId) {
            const catEligibleProfs = eligibleMapByCatId.get(catId);
            if (!catObj || !catEligibleProfs || !catEligibleProfs.has(profId)) {
                isEligible = false;
                unavailableReason = 'CATEGORY_UNMAPPED';
                unavailableMessage =
                    'This profession is no longer mapped to the selected category consultation.';
            }
        }

        if (profId && approvedProfSet.has(profId)) {
            mappedProfIds.add(profId);
        }

        return {
            _id: String(doc._id),
            providerId: String(doc.providerId),
            professionId: profId,
            professionName: profObj?.name || String(doc.professionName || '').trim(),
            categoryId: catId,
            categorySlug: catObj?.slug || String(doc.categorySlug || '').toLowerCase(),
            categoryName: catObj?.name || String(doc.categoryName || '').trim(),
            categoryImage: catObj?.image || '',
            feeInPaise: Math.max(0, Math.round(Number(doc.feeInPaise || 0))),
            price: Math.max(0, Math.round(Number(doc.feeInPaise || 0))) / 100,
            description: String(doc.description || '').trim(),
            enabled: doc.enabled !== false,
            needsProfessionMapping: Boolean(!profId || doc.needsProfessionMapping),
            isEligible: Boolean(doc.enabled !== false && isEligible),
            unavailableReason,
            unavailableMessage,
            eligibleCategories: eligibleCatsForProf,
            updatedAt: doc.updatedAt || null,
            createdAt: doc.createdAt || null,
        };
    });

    const eligibleProfessions = approvedProfessions.map((prof) => {
        const mappedCats = categoriesByProfId.get(prof._id) || [];
        return {
            ...prof,
            hasConsultation: mappedProfIds.has(prof._id),
            eligibleCategories: mappedCats,
        };
    });

    const availableProfessions = eligibleProfessions.filter((p) => !p.hasConsultation);
    const limit = approvedProfessions.length;
    const count = mappedProfIds.size;
    const unmappedCount = consultations.filter((c) => c.needsProfessionMapping).length;

    return {
        consultations,
        approvedProfessions,
        eligibleProfessions,
        availableProfessions,
        limit,
        count,
        totalRecords: consultations.length,
        unmappedCount,
    };
};

const loadContextForProvider = async (providerId) => {
    const [userDoc, consultationDocs, categories, services, professions] = await Promise.all([
        User.findById(providerId).select('role providerDetails').lean(),
        ProviderConsultation.find({ providerId }).sort({ createdAt: 1 }).lean(),
        Category.find({ isActive: true }).select('_id name slug image isActive').lean(),
        Service.find({ isActive: { $ne: false }, isApproved: { $ne: false } })
            .select('_id categoryId category isConsultation eligibleProfessionIds subServices variants isActive isApproved')
            .lean(),
        ProviderProfession.find({}).select('_id name slug icon isActive').lean(),
    ]);
    return { userDoc, consultationDocs, categories, services, professions };
};

/**
 * Mirrors active mapped ProviderConsultation documents back to User.providerDetails.categoryConsultations
 * so legacy readers remain synchronized without inventing mappings.
 */
const syncLegacyCategoryConsultations = async (providerId) => {
    const docs = await ProviderConsultation.find({
        providerId,
        enabled: true,
        professionId: { $type: 'objectId' },
    })
        .sort({ createdAt: 1 })
        .lean();

    const mirrored = docs.map((d) => ({
        ...(d.categoryId ? { categoryId: d.categoryId } : {}),
        categorySlug: d.categorySlug || '',
        categoryName: d.categoryName || '',
        professionId: d.professionId,
        professionName: d.professionName || '',
        enabled: true,
        feeInPaise: d.feeInPaise,
        description: d.description || '',
    }));

    await User.updateOne(
        { _id: providerId },
        { $set: { 'providerDetails.categoryConsultations': mirrored } }
    );
};

const resolveCategoryForProfession = ({
    rawCategoryId = '',
    rawCategorySlug = '',
    professionId,
    categories = [],
    services = [],
    activeProfSet = new Set(),
}) => {
    const eligibleMapByCatId = buildCategoryEligibleProfessionMap(
        services.filter((s) => s && s.isActive !== false && s.isApproved !== false),
        activeProfSet
    );
    const activeCatsById = new Map(categories.filter((c) => c && c.isActive !== false).map((c) => [String(c._id), c]));
    const matchingCats = [];
    for (const [catId, profSet] of eligibleMapByCatId.entries()) {
        if (profSet.has(professionId) && activeCatsById.has(catId)) {
            matchingCats.push(activeCatsById.get(catId));
        }
    }

    if (matchingCats.length === 0) {
        return {
            valid: false,
            code: 'CONSULTATION_UNMAPPED',
            statusCode: 400,
            message:
                'This profession is not mapped to any active category consultation yet. Ask an admin to map it first.',
        };
    }

    if (rawCategoryId || rawCategorySlug) {
        const cleanSlug = slugifyCategory(rawCategorySlug);
        const chosen = matchingCats.find(
            (c) =>
                (rawCategoryId && String(c._id) === String(rawCategoryId)) ||
                (cleanSlug && String(c.slug || '').toLowerCase() === cleanSlug)
        );
        if (!chosen) {
            return {
                valid: false,
                code: 'PROFESSION_CATEGORY_MISMATCH',
                statusCode: 400,
                message: 'Selected profession is not eligible for the selected category consultation.',
            };
        }
        return { valid: true, category: chosen };
    }

    return { valid: true, category: matchingCats[0] };
};

// @desc    List the authenticated provider's profession-based consultations + slot limits
// @route   GET /api/provider/consultations
// @access  Private/Provider
export const getMyConsultations = async (req, res) => {
    try {
        const ctx = await loadContextForProvider(req.user._id);
        if (!ctx.userDoc) return res.status(404).json({ message: 'Provider account not found.' });
        res.json(buildConsultationOverview(ctx));
    } catch (error) {
        console.error('getMyConsultations error:', error?.name || 'Error');
        res.status(500).json({ message: 'Unable to load consultations.' });
    }
};

// @desc    Create a consultation for one of the provider's verified professions
// @route   POST /api/provider/consultations
// @access  Private/Provider
export const createMyConsultation = async (req, res) => {
    try {
        const professionId = String(req.body?.professionId || '').trim();
        if (!professionId || !isValidObjectId(professionId)) {
            return res.status(400).json({
                code: 'PROFESSION_REQUIRED',
                message: 'Select one of your verified professions for this consultation.',
                errors: { professionId: 'Select a verified profession.' },
            });
        }

        const feeCheck = parseFeeInPaise(req.body);
        if (!feeCheck.valid) {
            return res.status(400).json({
                code: 'INVALID_FEE',
                message: feeCheck.error,
                errors: { feeInr: feeCheck.error },
            });
        }

        const description = String(req.body?.description || '').trim().slice(0, 240);
        const ctx = await loadContextForProvider(req.user._id);
        if (!ctx.userDoc) return res.status(404).json({ message: 'Provider account not found.' });

        const activeProfsById = new Map(
            ctx.professions.filter((p) => p && p.isActive !== false).map((p) => [String(p._id), p])
        );
        const activeProfSet = new Set(activeProfsById.keys());
        const approvedProfIds = normalizeIdList(ctx.userDoc.providerDetails?.approvedProfessionIds).filter((pid) =>
            activeProfSet.has(pid)
        );
        const approvedProfSet = new Set(approvedProfIds);

        if (approvedProfIds.length === 0) {
            return res.status(403).json({
                code: 'NO_VERIFIED_PROFESSIONS',
                message: 'At least one admin-verified profession is required before adding a consultation.',
            });
        }

        if (!approvedProfSet.has(professionId)) {
            return res.status(403).json({
                code: 'PROFESSION_NOT_APPROVED',
                message:
                    'Selected profession is not verified for your account. Pending, rejected, or revoked professions cannot offer consultations.',
                errors: { professionId: 'Choose an active, verified profession.' },
            });
        }

        const existingForProf = ctx.consultationDocs.find(
            (doc) => doc.professionId && String(doc.professionId) === professionId
        );
        if (existingForProf) {
            return res.status(409).json({
                code: 'DUPLICATE_CONSULTATION',
                message: 'You already have a consultation for this profession. Edit the existing one instead.',
                errors: { professionId: 'A consultation already exists for this profession.' },
            });
        }

        const usedApprovedCount = new Set(
            ctx.consultationDocs
                .map((d) => (d.professionId ? String(d.professionId) : ''))
                .filter((pid) => pid && approvedProfSet.has(pid))
        ).size;
        if (usedApprovedCount >= approvedProfIds.length) {
            return res.status(409).json({
                code: 'CONSULTATION_LIMIT_REACHED',
                message: `You have reached the maximum of ${approvedProfIds.length} consultations (1 per verified profession).`,
            });
        }

        const catCheck = resolveCategoryForProfession({
            rawCategoryId: String(req.body?.categoryId || '').trim(),
            rawCategorySlug: String(req.body?.categorySlug || '').trim(),
            professionId,
            categories: ctx.categories,
            services: ctx.services,
            activeProfSet,
        });
        if (!catCheck.valid) {
            return res.status(catCheck.statusCode).json({
                code: catCheck.code,
                message: catCheck.message,
                errors: { categoryId: catCheck.message },
            });
        }

        const profDoc = activeProfsById.get(professionId);
        const created = await ProviderConsultation.create({
            providerId: req.user._id,
            professionId: new mongoose.Types.ObjectId(professionId),
            professionName: profDoc?.name || '',
            categoryId: catCheck.category._id,
            categorySlug: catCheck.category.slug || '',
            categoryName: catCheck.category.name || '',
            feeInPaise: feeCheck.feeInPaise,
            description,
            enabled: req.body?.enabled !== false,
            needsProfessionMapping: false,
        });

        await syncLegacyCategoryConsultations(req.user._id);
        const updatedCtx = await loadContextForProvider(req.user._id);
        res.status(201).json({
            consultationId: String(created._id),
            message: 'Consultation created.',
            ...buildConsultationOverview(updatedCtx),
        });
    } catch (error) {
        if (error?.code === 11000) {
            return res.status(409).json({
                code: 'DUPLICATE_CONSULTATION',
                message: 'A consultation already exists for this profession.',
                errors: { professionId: 'A consultation already exists for this profession.' },
            });
        }
        console.error('createMyConsultation error:', error?.name || 'Error');
        res.status(500).json({ message: 'Unable to create consultation.' });
    }
};

// @desc    Update an existing provider consultation (pricing, description, status, or profession mapping)
// @route   PUT /api/provider/consultations/:id
// @access  Private/Provider
export const updateMyConsultation = async (req, res) => {
    try {
        if (!isValidObjectId(req.params.id)) {
            return res.status(400).json({ message: 'Invalid consultation ID.' });
        }

        const doc = await ProviderConsultation.findOne({
            _id: req.params.id,
            providerId: req.user._id,
        });
        if (!doc) {
            return res.status(404).json({ message: 'Consultation not found.' });
        }

        const ctx = await loadContextForProvider(req.user._id);
        if (!ctx.userDoc) return res.status(404).json({ message: 'Provider account not found.' });

        const nextProfId =
            req.body?.professionId !== undefined
                ? String(req.body.professionId || '').trim()
                : doc.professionId
                  ? String(doc.professionId)
                  : '';

        if (!nextProfId || !isValidObjectId(nextProfId)) {
            return res.status(400).json({
                code: 'PROFESSION_REQUIRED',
                message: 'Select a verified profession for this consultation.',
                errors: { professionId: 'Select a verified profession.' },
            });
        }

        const activeProfsById = new Map(
            ctx.professions.filter((p) => p && p.isActive !== false).map((p) => [String(p._id), p])
        );
        const activeProfSet = new Set(activeProfsById.keys());
        const approvedProfSet = new Set(
            normalizeIdList(ctx.userDoc.providerDetails?.approvedProfessionIds).filter((pid) =>
                activeProfSet.has(pid)
            )
        );

        if (!approvedProfSet.has(nextProfId)) {
            return res.status(403).json({
                code: 'PROFESSION_NOT_APPROVED',
                message:
                    'Selected profession is not verified for your account. Pending, rejected, or revoked professions cannot offer consultations.',
                errors: { professionId: 'Choose an active, verified profession.' },
            });
        }

        const conflict = await ProviderConsultation.findOne({
            _id: { $ne: doc._id },
            providerId: req.user._id,
            professionId: nextProfId,
        })
            .select('_id')
            .lean();
        if (conflict) {
            return res.status(409).json({
                code: 'DUPLICATE_CONSULTATION',
                message: 'Another consultation is already linked to this profession.',
                errors: { professionId: 'A consultation already exists for this profession.' },
            });
        }

        const feeCheck =
            req.body?.feeInPaise !== undefined ||
            req.body?.feeInr !== undefined ||
            req.body?.fee !== undefined
                ? parseFeeInPaise(req.body)
                : { valid: true, feeInPaise: doc.feeInPaise };
        if (!feeCheck.valid) {
            return res.status(400).json({
                code: 'INVALID_FEE',
                message: feeCheck.error,
                errors: { feeInr: feeCheck.error },
            });
        }

        const catCheck = resolveCategoryForProfession({
            rawCategoryId: String(req.body?.categoryId || doc.categoryId || '').trim(),
            rawCategorySlug: String(req.body?.categorySlug || doc.categorySlug || '').trim(),
            professionId: nextProfId,
            categories: ctx.categories,
            services: ctx.services,
            activeProfSet,
        });
        if (!catCheck.valid) {
            // Allow saving if only toggling off an existing revoked/unmapped consultation
            if (req.body?.enabled !== false) {
                return res.status(catCheck.statusCode).json({
                    code: catCheck.code,
                    message: catCheck.message,
                    errors: { categoryId: catCheck.message },
                });
            }
        }

        const profDoc = activeProfsById.get(nextProfId);
        doc.professionId = new mongoose.Types.ObjectId(nextProfId);
        doc.professionName = profDoc?.name || doc.professionName || '';
        if (catCheck.valid) {
            doc.categoryId = catCheck.category._id;
            doc.categorySlug = catCheck.category.slug || '';
            doc.categoryName = catCheck.category.name || '';
        }
        doc.feeInPaise = feeCheck.feeInPaise;
        if (req.body?.description !== undefined) {
            doc.description = String(req.body.description || '').trim().slice(0, 240);
        }
        if (typeof req.body?.enabled === 'boolean') {
            doc.enabled = req.body.enabled;
        }
        doc.needsProfessionMapping = false;
        await doc.save();

        await syncLegacyCategoryConsultations(req.user._id);
        const updatedCtx = await loadContextForProvider(req.user._id);
        res.json({
            message: 'Consultation updated.',
            ...buildConsultationOverview(updatedCtx),
        });
    } catch (error) {
        if (error?.code === 11000) {
            return res.status(409).json({
                code: 'DUPLICATE_CONSULTATION',
                message: 'Another consultation is already linked to this profession.',
                errors: { professionId: 'A consultation already exists for this profession.' },
            });
        }
        console.error('updateMyConsultation error:', error?.name || 'Error');
        res.status(500).json({ message: 'Unable to update consultation.' });
    }
};

// @desc    Remove a provider's consultation offering (historical bookings remain untouched)
// @route   DELETE /api/provider/consultations/:id
// @access  Private/Provider
export const deleteMyConsultation = async (req, res) => {
    try {
        if (!isValidObjectId(req.params.id)) {
            return res.status(400).json({ message: 'Invalid consultation ID.' });
        }

        const deleted = await ProviderConsultation.findOneAndDelete({
            _id: req.params.id,
            providerId: req.user._id,
        });
        if (!deleted) {
            return res.status(404).json({ message: 'Consultation not found.' });
        }

        await syncLegacyCategoryConsultations(req.user._id);
        const updatedCtx = await loadContextForProvider(req.user._id);
        res.json({
            message: 'Consultation removed.',
            ...buildConsultationOverview(updatedCtx),
        });
    } catch (error) {
        console.error('deleteMyConsultation error:', error?.name || 'Error');
        res.status(500).json({ message: 'Unable to remove consultation.' });
    }
};
