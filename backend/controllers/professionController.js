import mongoose from 'mongoose';
import ProviderProfession from '../models/ProviderProfession.js';
import Service from '../models/Service.js';
import User from '../models/User.js';
import ProviderApplication from '../models/ProviderApplication.js';
import { notifyProvidersForNewCatalogItems } from '../services/catalogNotificationService.js';
import ProviderOffering from '../models/ProviderOffering.js';
import {
    canonicalItemSkillKey,
    getServiceMappingSummary,
    normalizeIdList,
    normalizeProfessionName,
    normalizeSkillList,
    resolveEffectiveItemProfessions,
    slugifyProfession,
} from '../utils/professionHelpers.js';
import { isValidObjectId } from '../utils/security.js';
import { buildServiceGroupNode } from '../utils/catalogHelpers.js';

const toObjectId = (id) => new mongoose.Types.ObjectId(String(id));

const countProfessionReferences = async (profIdStr) => {
    const objId = toObjectId(profIdStr);
    const [
        approvedProviderCount,
        pendingProviderCount,
        serviceGroupCount,
        subServiceCount,
        variantCount,
        applicationCount,
    ] = await Promise.all([
        User.countDocuments({
            role: 'provider',
            'providerDetails.approvedProfessionIds': objId,
        }),
        User.countDocuments({
            role: 'provider',
            'providerDetails.pendingProfessionIds': objId,
        }),
        Service.countDocuments({
            businessType: { $ne: 'shop' },
            isDeleted: { $ne: true },
            eligibleProfessionIds: objId,
        }),
        Service.countDocuments({
            businessType: { $ne: 'shop' },
            isDeleted: { $ne: true },
            'subServices.eligibleProfessionIds': objId,
        }),
        Service.countDocuments({
            businessType: { $ne: 'shop' },
            isDeleted: { $ne: true },
            $or: [
                { 'variants.eligibleProfessionIds': objId },
                { 'subServices.variants.eligibleProfessionIds': objId },
            ],
        }),
        ProviderApplication.countDocuments({
            selectedProfessionIds: objId,
        }),
    ]);

    const serviceCount = Math.max(serviceGroupCount, serviceGroupCount);
    const totalServiceRefs = serviceGroupCount + subServiceCount + variantCount;
    const totalRefs =
        approvedProviderCount +
        pendingProviderCount +
        totalServiceRefs +
        applicationCount;

    return {
        approvedProviderCount,
        pendingProviderCount,
        serviceGroupCount,
        subServiceCount,
        variantCount,
        applicationCount,
        serviceCount,
        totalServiceRefs,
        totalRefs,
    };
};

// @desc    List active dynamic provider professions (public & provider onboarding)
// @route   GET /api/professions
// @access  Public
export const listActiveProfessions = async (_req, res) => {
    try {
        res.set('Cache-Control', 'no-store');
        const professions = await ProviderProfession.find({ isActive: true })
            .select('_id name slug description icon sortOrder isActive')
            .sort({ sortOrder: 1, name: 1 })
            .lean();
        return res.json({ professions });
    } catch (error) {
        console.error('listActiveProfessions error:', error.message);
        return res.status(500).json({ message: 'Unable to load provider professions.' });
    }
};

// @desc    List active catalog services mapped to a specific profession
// @route   GET /api/professions/:id/services
// @access  Public
export const getProfessionServices = async (req, res) => {
    try {
        const { id } = req.params;
        if (!isValidObjectId(id)) {
            return res.status(400).json({ message: 'Invalid profession ID.' });
        }
        const profession = await ProviderProfession.findOne({ _id: id, isActive: true })
            .select('_id name slug description icon')
            .lean();
        if (!profession) {
            return res.status(404).json({ message: 'Profession not found or inactive.' });
        }

        const services = await Service.find({
            businessType: { $ne: 'shop' },
            isDeleted: { $ne: true },
            isActive: true,
            isApproved: true,
        })
            .populate('categoryId', 'name slug isActive')
            .sort({ displayOrder: 1, title: 1 })
            .lean();

        const targetId = String(profession._id);
        const mappedGroups = [];
        for (const srv of services) {
            if (srv.categoryId && srv.categoryId.isActive === false) continue;
            const node = buildServiceGroupNode(srv, { includeInactive: false });
            if (!node) continue;

            const matchingSubs = [];
            for (const sub of node.subServices || []) {
                const subMatch = (sub.eligibleProfessionIds || []).includes(targetId);
                const matchingVars = (sub.variants || []).filter((v) =>
                    (v.eligibleProfessionIds || []).includes(targetId)
                );
                if (matchingVars.length > 0) {
                    matchingSubs.push({ ...sub, variants: matchingVars });
                } else if (subMatch && (!sub.variants || sub.variants.length === 0)) {
                    matchingSubs.push(sub);
                }
            }
            if (matchingSubs.length > 0) {
                mappedGroups.push({
                    ...node,
                    subServices: matchingSubs,
                });
            }
        }

        return res.json({ profession, services: mappedGroups });
    } catch (error) {
        console.error('getProfessionServices error:', error.message);
        return res.status(500).json({ message: 'Unable to load services for this profession.' });
    }
};

// @desc    Admin: list ALL professions with provider/service counts & unmapped warnings
// @route   GET /api/admin/professions
// @access  Private/Admin
export const listAdminProfessions = async (_req, res) => {
    try {
        const [professions, providers, services] = await Promise.all([
            ProviderProfession.find({}).sort({ sortOrder: 1, name: 1 }).lean(),
            User.find({ role: 'provider' })
                .select('providerDetails.approvedProfessionIds providerDetails.pendingProfessionIds providerDetails.isApproved')
                .lean(),
            Service.find({ businessType: { $ne: 'shop' }, isDeleted: { $ne: true } })
                .select('_id title category categoryId isActive isApproved eligibleProfessionIds subServices variants')
                .lean(),
        ]);

        const activeProfSet = new Set(
            professions.filter((p) => p.isActive !== false).map((p) => String(p._id))
        );

        const approvedProvByProf = new Map();
        const pendingProvByProf = new Map();
        for (const p of providers) {
            const pd = p.providerDetails || {};
            for (const id of normalizeIdList(pd.approvedProfessionIds)) {
                approvedProvByProf.set(id, (approvedProvByProf.get(id) || 0) + 1);
            }
            for (const id of normalizeIdList(pd.pendingProfessionIds)) {
                pendingProvByProf.set(id, (pendingProvByProf.get(id) || 0) + 1);
            }
        }

        const serviceGroupsByProf = new Map();
        const unmappedActiveServices = [];
        let totalUnmappedLeaves = 0;

        for (const srv of services) {
            const summary = getServiceMappingSummary(srv, activeProfSet);
            for (const pid of summary.professionIds) {
                if (!serviceGroupsByProf.has(pid)) serviceGroupsByProf.set(pid, new Set());
                serviceGroupsByProf.get(pid).add(String(srv._id));
            }
            if (srv.isActive !== false && srv.isApproved !== false && summary.hasUnmappedActiveItems) {
                totalUnmappedLeaves += summary.unmappedLeaves.length;
                unmappedActiveServices.push({
                    serviceId: String(srv._id),
                    title: srv.title,
                    category: srv.category,
                    unmappedLeaves: summary.unmappedLeaves,
                });
            }
        }

        const rows = professions.map((prof) => {
            const idStr = String(prof._id);
            const approvedProviderCount = approvedProvByProf.get(idStr) || 0;
            const pendingProviderCount = pendingProvByProf.get(idStr) || 0;
            const serviceIds = Array.from(serviceGroupsByProf.get(idStr) || []);
            return {
                ...prof,
                approvedProviderCount,
                pendingProviderCount,
                serviceCount: serviceIds.length,
                mappedServiceIds: serviceIds,
                hasZeroProviders: prof.isActive !== false && approvedProviderCount === 0,
            };
        });

        return res.json({
            professions: rows,
            warnings: {
                unmappedActiveServicesCount: unmappedActiveServices.length,
                unmappedActiveLeavesCount: totalUnmappedLeaves,
                unmappedActiveServices,
                rolesWithoutProvidersCount: rows.filter((r) => r.hasZeroProviders).length,
            },
        });
    } catch (error) {
        console.error('listAdminProfessions error:', error.message);
        return res.status(500).json({ message: 'Unable to load provider professions.' });
    }
};

// @desc    Admin: create a dynamic provider profession
// @route   POST /api/admin/professions
// @access  Private/Admin
export const createProfession = async (req, res) => {
    try {
        const name = String(req.body?.name || '').trim();
        const rawSlug = String(req.body?.slug || '').trim();
        const slug = slugifyProfession(rawSlug || name);
        const description = String(req.body?.description || '').trim().slice(0, 400);
        const icon = String(req.body?.icon || 'wrench').trim().slice(0, 40) || 'wrench';
        const isActive = req.body?.isActive !== undefined ? Boolean(req.body.isActive) : true;
        const sortOrder = Number.isFinite(Number(req.body?.sortOrder))
            ? Math.trunc(Number(req.body.sortOrder))
            : await ProviderProfession.countDocuments({});

        const errors = {};
        if (name.length < 2) errors.name = 'Profession name must be at least 2 characters.';
        if (slug.length < 2) errors.slug = 'Enter a valid unique slug.';
        if (Object.keys(errors).length > 0) {
            return res.status(400).json({ message: Object.values(errors)[0], errors });
        }

        const existing = await ProviderProfession.findOne({
            $or: [{ nameNormalized: normalizeProfessionName(name) }, { slug }],
        }).lean();
        if (existing) {
            const isNameDup = existing.nameNormalized === normalizeProfessionName(name);
            return res.status(409).json({
                code: 'DUPLICATE_PROFESSION',
                message: isNameDup
                    ? `Profession "${name}" already exists.`
                    : `Slug "${slug}" is already used.`,
                errors: isNameDup ? { name: 'Profession name already exists.' } : { slug: 'Slug already exists.' },
            });
        }

        const created = await ProviderProfession.create({
            name,
            nameNormalized: normalizeProfessionName(name),
            slug,
            description,
            icon,
            isActive,
            sortOrder,
            createdBy: req.user._id,
            updatedBy: req.user._id,
        });

        return res.status(201).json({ profession: created });
    } catch (error) {
        if (error?.code === 11000) {
            return res.status(409).json({
                code: 'DUPLICATE_PROFESSION',
                message: 'A profession with that name or slug already exists.',
            });
        }
        console.error('createProfession error:', error.message);
        return res.status(500).json({ message: error.message || 'Unable to create profession.' });
    }
};

// @desc    Admin: update/rename a dynamic provider profession
// @route   PUT /api/admin/professions/:id
// @access  Private/Admin
export const updateProfession = async (req, res) => {
    try {
        const { id } = req.params;
        if (!isValidObjectId(id)) {
            return res.status(400).json({ message: 'Invalid profession ID.' });
        }
        const doc = await ProviderProfession.findById(id);
        if (!doc) return res.status(404).json({ message: 'Profession not found.' });

        const nextName = req.body?.name !== undefined ? String(req.body.name).trim() : doc.name;
        const nextSlug =
            req.body?.slug !== undefined ? slugifyProfession(req.body.slug || nextName) : doc.slug;

        const errors = {};
        if (nextName.length < 2) errors.name = 'Profession name must be at least 2 characters.';
        if (nextSlug.length < 2) errors.slug = 'Enter a valid unique slug.';
        if (Object.keys(errors).length > 0) {
            return res.status(400).json({ message: Object.values(errors)[0], errors });
        }

        const dup = await ProviderProfession.findOne({
            _id: { $ne: doc._id },
            $or: [{ nameNormalized: normalizeProfessionName(nextName) }, { slug: nextSlug }],
        }).lean();
        if (dup) {
            const isNameDup = dup.nameNormalized === normalizeProfessionName(nextName);
            return res.status(409).json({
                code: 'DUPLICATE_PROFESSION',
                message: isNameDup
                    ? `Profession "${nextName}" already exists.`
                    : `Slug "${nextSlug}" is already used.`,
                errors: isNameDup ? { name: 'Profession name already exists.' } : { slug: 'Slug already exists.' },
            });
        }

        doc.name = nextName;
        doc.nameNormalized = normalizeProfessionName(nextName);
        doc.slug = nextSlug;
        if (req.body?.description !== undefined) {
            doc.description = String(req.body.description || '').trim().slice(0, 400);
        }
        if (req.body?.icon !== undefined) {
            doc.icon = String(req.body.icon || 'wrench').trim().slice(0, 40) || 'wrench';
        }
        if (req.body?.sortOrder !== undefined && Number.isFinite(Number(req.body.sortOrder))) {
            doc.sortOrder = Math.trunc(Number(req.body.sortOrder));
        }
        doc.updatedBy = req.user._id;
        await doc.save();

        return res.json({ profession: doc });
    } catch (error) {
        if (error?.code === 11000) {
            return res.status(409).json({ message: 'Duplicate profession name or slug.' });
        }
        console.error('updateProfession error:', error.message);
        return res.status(500).json({ message: error.message || 'Unable to update profession.' });
    }
};

// @desc    Admin: reorder professions
// @route   PUT /api/admin/professions/reorder
// @access  Private/Admin
export const reorderProfessions = async (req, res) => {
    try {
        const items = Array.isArray(req.body?.items) ? req.body.items : [];
        const ops = items
            .filter((it) => isValidObjectId(it?.id) && Number.isFinite(Number(it?.sortOrder)))
            .map((it) => ({
                updateOne: {
                    filter: { _id: toObjectId(it.id) },
                    update: { $set: { sortOrder: Math.trunc(Number(it.sortOrder)), updatedBy: req.user._id } },
                },
            }));
        if (ops.length > 0) {
            await ProviderProfession.bulkWrite(ops);
        }
        return res.json({ message: 'Profession order saved.' });
    } catch (error) {
        console.error('reorderProfessions error:', error.message);
        return res.status(500).json({ message: 'Unable to reorder professions.' });
    }
};

// @desc    Admin: activate/deactivate profession with impact confirmation check
// @route   PUT /api/admin/professions/:id/status
// @access  Private/Admin
export const updateProfessionStatus = async (req, res) => {
    try {
        const { id } = req.params;
        if (!isValidObjectId(id)) {
            return res.status(400).json({ message: 'Invalid profession ID.' });
        }
        const doc = await ProviderProfession.findById(id);
        if (!doc) return res.status(404).json({ message: 'Profession not found.' });

        const nextActive = Boolean(req.body?.isActive);
        const confirmImpact = Boolean(req.body?.confirmImpact);

        if (!nextActive && doc.isActive !== false) {
            const refs = await countProfessionReferences(id);
            if (refs.totalRefs > 0 && !confirmImpact) {
                return res.status(409).json({
                    code: 'IMPACT_CONFIRMATION_REQUIRED',
                    message: `Disabling "${doc.name}" affects ${refs.approvedProviderCount} approved provider(s) and ${refs.totalServiceRefs} service mapping(s). Confirm to disable without deleting historical references.`,
                    impact: refs,
                });
            }
        }

        doc.isActive = nextActive;
        doc.updatedBy = req.user._id;
        await doc.save();

        return res.json({
            profession: doc,
            message: `${doc.name} ${nextActive ? 'activated' : 'deactivated'}.`,
        });
    } catch (error) {
        console.error('updateProfessionStatus error:', error.message);
        return res.status(500).json({ message: 'Unable to update profession status.' });
    }
};

// @desc    Admin: delete unreferenced profession (strictly blocks referenced deletions)
// @route   DELETE /api/admin/professions/:id
// @access  Private/Admin
export const deleteProfession = async (req, res) => {
    try {
        const { id } = req.params;
        if (!isValidObjectId(id)) {
            return res.status(400).json({ message: 'Invalid profession ID.' });
        }
        const doc = await ProviderProfession.findById(id);
        if (!doc) return res.status(404).json({ message: 'Profession not found.' });

        const refs = await countProfessionReferences(id);
        if (refs.totalRefs > 0) {
            return res.status(409).json({
                code: 'PROFESSION_REFERENCED',
                message: `Cannot delete "${doc.name}" because it is referenced by ${refs.approvedProviderCount + refs.pendingProviderCount} provider(s), ${refs.totalServiceRefs} service mapping(s), and ${refs.applicationCount} application(s). Disable it instead to preserve historical records.`,
                impact: refs,
            });
        }

        await doc.deleteOne();
        return res.json({ message: `Deleted profession "${doc.name}".` });
    } catch (error) {
        console.error('deleteProfession error:', error.message);
        return res.status(500).json({ message: 'Unable to delete profession.' });
    }
};

// @desc    Admin: map/unmap a profession across service groups
// @route   PUT /api/admin/professions/:id/services
// @access  Private/Admin
export const updateProfessionServiceMappings = async (req, res) => {
    try {
        const { id } = req.params;
        if (!isValidObjectId(id)) {
            return res.status(400).json({ message: 'Invalid profession ID.' });
        }
        const doc = await ProviderProfession.findById(id).lean();
        if (!doc) return res.status(404).json({ message: 'Profession not found.' });

        const targetIds = new Set(normalizeIdList(req.body?.serviceIds));
        const objId = toObjectId(id);
        const targetObjIds = Array.from(targetIds).map(toObjectId);

        // Snapshot newly-mapped services so we can notify eligible providers if they were previously unmapped
        const targetBeforeDocs =
            targetObjIds.length > 0
                ? await Service.find({
                      _id: { $in: targetObjIds },
                      businessType: { $ne: 'shop' },
                      isDeleted: { $ne: true },
                  }).lean()
                : [];

        // Add profession to selected service groups
        if (targetObjIds.length > 0) {
            await Service.updateMany(
                { _id: { $in: targetObjIds }, businessType: { $ne: 'shop' }, isDeleted: { $ne: true } },
                { $addToSet: { eligibleProfessionIds: objId } }
            );

            const targetAfterDocs = await Service.find({
                _id: { $in: targetObjIds },
                businessType: { $ne: 'shop' },
                isDeleted: { $ne: true },
            })
                .populate('categoryId', 'slug name')
                .lean();
            const beforeById = new Map(targetBeforeDocs.map((s) => [String(s._id), s]));
            for (const afterDoc of targetAfterDocs) {
                const beforeDoc = beforeById.get(String(afterDoc._id)) || null;
                await notifyProvidersForNewCatalogItems({
                    io: req.io,
                    beforeDoc,
                    afterDoc,
                    senderId: req.user?._id || null,
                });
            }
        }

        // Remove profession from unselected service groups
        await Service.updateMany(
            {
                _id: { $nin: targetObjIds },
                businessType: { $ne: 'shop' },
                isDeleted: { $ne: true },
                eligibleProfessionIds: objId,
            },
            { $pull: { eligibleProfessionIds: objId } }
        );

        return res.json({
            message: `Updated service mappings for "${doc.name}".`,
            serviceIds: Array.from(targetIds),
        });
    } catch (error) {
        console.error('updateProfessionServiceMappings error:', error.message);
        return res.status(500).json({ message: 'Unable to update service mappings.' });
    }
};

// @desc    Admin: preview which professions & providers a service reaches + unmapped warnings
// @route   GET /api/admin/catalog/services/:id/profession-preview
// @access  Private/Admin
export const getServiceProfessionPreview = async (req, res) => {
    try {
        const { id } = req.params;
        if (!isValidObjectId(id)) {
            return res.status(400).json({ message: 'Invalid service ID.' });
        }
        const [service, professions] = await Promise.all([
            Service.findById(id).lean(),
            ProviderProfession.find({}).select('_id name slug isActive').lean(),
        ]);
        if (!service || service.businessType === 'shop') {
            return res.status(404).json({ message: 'Service not found.' });
        }

        const activeProfSet = new Set(
            professions.filter((p) => p.isActive !== false).map((p) => String(p._id))
        );
        const profMap = new Map(professions.map((p) => [String(p._id), p]));
        const summary = getServiceMappingSummary(service, activeProfSet);

        const groupEff = resolveEffectiveItemProfessions(service, null, null);
        const matchedObjIds = summary.professionIds.map(toObjectId);
        const eligibleProviderCount =
            matchedObjIds.length > 0
                ? await User.countDocuments({
                      role: 'provider',
                      isBanned: { $ne: true },
                      isActive: { $ne: false },
                      'providerDetails.isApproved': true,
                      'providerDetails.approvedProfessionIds': { $in: matchedObjIds },
                  })
                : 0;

        return res.json({
            serviceId: String(service._id),
            title: service.title,
            groupProfessions: groupEff.eligibleProfessionIds
                .map((pid) => profMap.get(pid))
                .filter(Boolean),
            summary,
            eligibleProviderCount,
            reachableProfessions: summary.professionIds
                .map((pid) => profMap.get(pid))
                .filter(Boolean),
        });
    } catch (error) {
        console.error('getServiceProfessionPreview error:', error.message);
        return res.status(500).json({ message: 'Unable to preview profession reach.' });
    }
};

const SKILL_ACRONYMS = new Set([
    'ac', 'tv', 'ro', 'uv', 'led', 'lcd', 'pcb', 'cctv', 'ups', 'mcb', 'dg',
    'wifi', 'dc', 'hd', 'ev', 'hvac', 'dth', 'plc', 'cpu', 'smps', 'rccb',
]);

const humanizeSkillKey = (raw = '') =>
    String(raw || '')
        .split(/[-_\s]+/)
        .filter(Boolean)
        .map((part) => {
            const lower = part.toLowerCase();
            if (SKILL_ACRONYMS.has(lower)) return lower.toUpperCase();
            return lower.charAt(0).toUpperCase() + lower.slice(1);
        })
        .join(' ');

const collectServiceIdsFromSkillKeys = (skillKeys = []) => {
    const ids = [];
    for (const raw of skillKeys) {
        const key = String(raw || '').trim();
        const match = key.match(/^(?:svc|sub|var):([a-f0-9]{24})(?::|$)/i);
        if (match) ids.push(match[1]);
    }
    return ids;
};

const matchSubByKey = (sub, key) => {
    const k = String(key || '').trim();
    if (!k) return false;
    return String(sub?._id || '') === k || String(sub?.slug || '').toLowerCase() === k.toLowerCase();
};

const matchVarByKey = (v, key) => {
    const k = String(key || '').trim();
    if (!k) return false;
    return (
        String(v?._id || '') === k ||
        String(v?.slug || '').toLowerCase() === k.toLowerCase()
    );
};

const resolveVerifiedSkillItems = (skillKeys = [], srvMap = new Map()) => {
    const items = [];
    const seenLabels = new Set();

    for (const rawKey of skillKeys) {
        const key = String(rawKey || '').trim();
        if (!key) continue;

        let item = null;
        if (key.startsWith('svc:') || key.startsWith('sub:') || key.startsWith('var:')) {
            const cleaned = key.replace(/::/g, ':');
            const parts = cleaned.split(':');
            const prefix = parts[0];
            const sid = parts[1];
            const srv = srvMap.get(String(sid || ''));
            if (!srv) continue;

            const subs = Array.isArray(srv.subServices) ? srv.subServices : [];
            const flatVars = Array.isArray(srv.variants) ? srv.variants : [];

            if (prefix === 'svc') {
                item = {
                    key,
                    label: String(srv.title || '').trim(),
                    serviceTitle: String(srv.title || '').trim(),
                    kind: 'service',
                    isCatalogKey: true,
                };
            } else if (prefix === 'sub') {
                const subKey = parts[2] || '';
                const matchedSub = subs.find((s) => matchSubByKey(s, subKey));
                if (!matchedSub) continue;
                item = {
                    key,
                    label: String(matchedSub.title || srv.title || '').trim(),
                    serviceTitle: String(srv.title || '').trim(),
                    kind: 'subService',
                    isCatalogKey: true,
                };
            } else if (prefix === 'var') {
                const firstId = parts[2] || '';
                const secondId = parts[3] || '';
                let matchedSub = null;
                let matchedVar = null;

                if (secondId) {
                    matchedSub = subs.find((s) => matchSubByKey(s, firstId)) || null;
                    if (matchedSub && Array.isArray(matchedSub.variants)) {
                        matchedVar = matchedSub.variants.find((v) => matchVarByKey(v, secondId)) || null;
                    }
                } else if (firstId) {
                    matchedSub = subs.find((s) => matchSubByKey(s, firstId)) || null;
                    if (!matchedSub) {
                        for (const s of subs) {
                            const foundV = Array.isArray(s.variants)
                                ? s.variants.find((v) => matchVarByKey(v, firstId))
                                : null;
                            if (foundV) {
                                matchedSub = s;
                                matchedVar = foundV;
                                break;
                            }
                        }
                    }
                    if (!matchedVar && !matchedSub && flatVars.length > 0) {
                        matchedVar = flatVars.find((v) => matchVarByKey(v, firstId)) || null;
                    }
                }

                if (matchedVar) {
                    item = {
                        key,
                        label: String(matchedVar.title || matchedVar.name || matchedSub?.title || srv.title || '').trim(),
                        serviceTitle: String(srv.title || '').trim(),
                        kind: 'variant',
                        isCatalogKey: true,
                    };
                } else if (matchedSub) {
                    item = {
                        key,
                        label: String(matchedSub.title || srv.title || '').trim(),
                        serviceTitle: String(srv.title || '').trim(),
                        kind: 'subService',
                        isCatalogKey: true,
                    };
                } else {
                    continue;
                }
            }
        } else {
            item = {
                key,
                label: humanizeSkillKey(key),
                serviceTitle: '',
                kind: 'custom',
                isCatalogKey: false,
            };
        }

        if (!item || !item.label) continue;
        const labelDedupe = `${item.serviceTitle.toLowerCase()}::${item.label.toLowerCase()}`;
        if (seenLabels.has(labelDedupe)) continue;
        seenLabels.add(labelDedupe);
        items.push(item);
    }

    return items;
};

// @desc    Admin: approve/revoke a provider's professions and explicit skills
// @route   PUT /api/admin/users/:userId/provider-professions
// @access  Private/Admin
export const updateAdminProviderProfessions = async (req, res) => {
    try {
        const { userId } = req.params;
        if (!isValidObjectId(userId)) {
            return res.status(400).json({ message: 'Invalid user ID.' });
        }
        const user = await User.findById(userId);
        if (!user) return res.status(404).json({ message: 'User not found.' });
        if (user.role !== 'provider') {
            return res.status(400).json({ message: 'Professions can only be managed for provider accounts.' });
        }

        const approvedIds = normalizeIdList(req.body?.approvedProfessionIds);
        const pendingIds = normalizeIdList(req.body?.pendingProfessionIds).filter(
            (id) => !approvedIds.includes(id)
        );
        const approvedSkills = normalizeSkillList(req.body?.approvedSkills);
        const pendingSkills = normalizeSkillList(req.body?.pendingSkills).filter(
            (sk) => !approvedSkills.includes(sk)
        );

        const allIds = [...new Set([...approvedIds, ...pendingIds])];
        if (allIds.length > 3) return res.status(400).json({ code: "PROFESSION_LIMIT", message: "A provider can have at most 3 approved or pending professional roles." });
        if (allIds.length > 0) {
            const foundCount = await ProviderProfession.countDocuments({
                _id: { $in: allIds.map(toObjectId) },
            });
            if (foundCount !== allIds.length) {
                return res.status(400).json({ message: 'One or more profession IDs do not exist.' });
            }
        }

        const reviewNote = String(req.body?.professionReviewNote || '').trim().slice(0, 400);
        const nextStatus =
            req.body?.professionReviewStatus &&
            ['none', 'pending', 'approved', 'rejected', 'needs_review'].includes(req.body.professionReviewStatus)
                ? req.body.professionReviewStatus
                : pendingIds.length > 0 || pendingSkills.length > 0
                ? 'pending'
                : approvedIds.length > 0
                ? 'approved'
                : 'none';

        const existingPd = user.providerDetails?.toObject
            ? user.providerDetails.toObject()
            : { ...(user.providerDetails || {}) };

        user.providerDetails = {
            ...existingPd,
            approvedProfessionIds: approvedIds,
            pendingProfessionIds: pendingIds,
            approvedSkills,
            pendingSkills,
            professionReviewStatus: nextStatus,
            professionReviewNote: reviewNote,
        };
        user.markModified('providerDetails');
        await user.save();

        // Sync approvedProfessionIds to latest APPROVED application for consistency
        await ProviderApplication.updateMany(
            { userId: user._id, status: 'APPROVED', isLatestRevision: true },
            { $set: { approvedProfessionIds: approvedIds.map(toObjectId) } }
        );

        const persistedDetails = {
            approvedProfessionIds: approvedIds,
            pendingProfessionIds: pendingIds,
            approvedSkills,
            pendingSkills,
            professionReviewStatus: nextStatus,
            professionReviewNote: reviewNote,
        };

        if (req.io) {
            req.io.to(String(user._id)).emit('providerProfessionsUpdated', {
                providerId: String(user._id),
                ...persistedDetails,
                updatedAt: new Date().toISOString(),
            });
        }

        return res.json({
            message: 'Provider professions and skills updated.',
            providerDetails: persistedDetails,
        });
    } catch (error) {
        console.error('updateAdminProviderProfessions error:', error.message);
        return res.status(500).json({ message: error.message || 'Unable to update provider professions.' });
    }
};

// @desc    Provider: fetch own approved/pending professions, skills, and offered services
// @route   GET /api/provider/professions
// @access  Private/Provider
export const getMyProviderProfessions = async (req, res) => {
    try {
        res.set('Cache-Control', 'no-store');
        const user = await User.findById(req.user._id)
            .select('role providerDetails')
            .lean();
        if (!user || user.role !== 'provider') {
            return res.status(403).json({ message: 'Provider account required.' });
        }

        const pd = user.providerDetails || {};
        const approvedIds = normalizeIdList(pd.approvedProfessionIds);
        const approvedIdSet = new Set(approvedIds);
        const pendingIds = normalizeIdList(pd.pendingProfessionIds).filter(
            (id) => !approvedIdSet.has(id)
        );
        const approvedSkills = normalizeSkillList(pd.approvedSkills);
        const approvedSkillSet = new Set(approvedSkills);
        const pendingSkills = normalizeSkillList(pd.pendingSkills).filter(
            (sk) => !approvedSkillSet.has(sk)
        );

        const [allActive, referencedProfs, offerings] = await Promise.all([
            ProviderProfession.find({ isActive: true })
                .select('_id name slug description icon sortOrder isActive')
                .sort({ sortOrder: 1, name: 1 })
                .lean(),
            approvedIds.length > 0 || pendingIds.length > 0
                ? ProviderProfession.find({
                      _id: { $in: [...new Set([...approvedIds, ...pendingIds])].map(toObjectId) },
                  })
                      .select('_id name slug description icon sortOrder isActive')
                      .lean()
                : Promise.resolve([]),
            ProviderOffering.find({
                providerId: user._id,
                isActive: true,
                isModeratedHidden: { $ne: true },
            })
                .select('serviceGroupId subServiceId variantId title categoryId')
                .lean(),
        ]);

        const profMap = new Map(referencedProfs.map((p) => [String(p._id), p]));
        const approvedProfessions = approvedIds.map((id) => profMap.get(id)).filter(Boolean);
        const pendingProfessions = pendingIds.map((id) => profMap.get(id)).filter(Boolean);

        // Resolve exact offered service labels and skill labels from DB using real IDs
        const srvIdSet = new Set([
            ...normalizeIdList(pd.selectedServices),
            ...(Array.isArray(pd.selectedOptions)
                ? pd.selectedOptions.map((o) => String(o?.service || '')).filter(isValidObjectId)
                : []),
            ...offerings.map((o) => String(o?.serviceGroupId || '')).filter(isValidObjectId),
            ...collectServiceIdsFromSkillKeys(approvedSkills),
            ...collectServiceIdsFromSkillKeys(pendingSkills),
        ]);
        const srvDocs =
            srvIdSet.size > 0
                ? await Service.find({ _id: { $in: Array.from(srvIdSet).map(toObjectId) } })
                      .select('_id title category categoryId isConsultation subServices variants')
                      .populate('categoryId', 'name')
                      .lean()
                : [];
        const srvMap = new Map(srvDocs.map((s) => [String(s._id), s]));

        const offeredServices = [];
        const seenKeys = new Set();
        const leafServiceIds = new Set();
        const variantSubIds = new Set();
        const pushOffered = (sid, subId = '', varId = 'base', fallbackLabel = '') => {
            const srv = srvMap.get(String(sid));
            if (!srv) return;

            let resolvedSubId = String(subId || '').trim();
            let resolvedVarId = String(varId || 'base').trim() || 'base';
            let title = String(fallbackLabel || srv.title || '').trim();
            let isLeaf = false;
            let isParentSubWithVariants = false;

            const subs = Array.isArray(srv.subServices) ? srv.subServices : [];
            if (subs.length > 0) {
                // Handle both modern (subId, varId) and legacy (empty subId, varId holding subId or nested varId)
                let matchedSub = resolvedSubId
                    ? subs.find((s) => String(s._id) === resolvedSubId)
                    : null;
                let matchedVar = null;

                if (!matchedSub && resolvedVarId !== 'base') {
                    matchedSub = subs.find((s) => String(s._id) === resolvedVarId) || null;
                    if (!matchedSub) {
                        for (const s of subs) {
                            const foundV = Array.isArray(s.variants)
                                ? s.variants.find((x) => String(x._id) === resolvedVarId)
                                : null;
                            if (foundV) {
                                matchedSub = s;
                                matchedVar = foundV;
                                break;
                            }
                        }
                    }
                } else if (matchedSub && resolvedVarId !== 'base' && Array.isArray(matchedSub.variants)) {
                    matchedVar =
                        matchedSub.variants.find((x) => String(x._id) === resolvedVarId) || null;
                }

                if (matchedSub) {
                    resolvedSubId = String(matchedSub._id || '');
                    const subHasVariants =
                        Array.isArray(matchedSub.variants) && matchedSub.variants.length > 0;
                    if (matchedVar) {
                        resolvedVarId = String(matchedVar._id || 'base');
                        title = String(matchedVar.title || matchedVar.name || matchedSub.title).trim();
                        isLeaf = true;
                        variantSubIds.add(`${srv._id}::${resolvedSubId}`);
                    } else {
                        resolvedVarId = 'base';
                        title = String(matchedSub.title || title).trim();
                        isParentSubWithVariants = subHasVariants;
                        isLeaf = !subHasVariants;
                    }
                }
            } else if (resolvedVarId !== 'base' && Array.isArray(srv.variants)) {
                const matchedVar = srv.variants.find((x) => String(x._id) === resolvedVarId);
                if (matchedVar) {
                    title = String(matchedVar.title || matchedVar.name || srv.title).trim();
                    isLeaf = true;
                }
            }

            if (isLeaf) {
                leafServiceIds.add(String(srv._id));
            }
            const dedupeKey = isLeaf
                ? `${srv._id}::${resolvedSubId}::${resolvedVarId}`
                : `${srv._id}::title::${title.toLowerCase()}`;
            if (seenKeys.has(dedupeKey)) return;
            seenKeys.add(dedupeKey);

            offeredServices.push({
                skillKey: canonicalItemSkillKey(srv._id, resolvedSubId, resolvedVarId),
                serviceId: String(srv._id),
                subServiceId: resolvedSubId,
                variantId: resolvedVarId,
                isLeaf,
                isParentSubWithVariants,
                title,
                serviceTitle: srv.title,
                categoryName: srv.categoryId?.name || srv.category || '',
                isConsultation: Boolean(srv.isConsultation),
            });
        };

        for (const opt of Array.isArray(pd.selectedOptions) ? pd.selectedOptions : []) {
            pushOffered(opt?.service, opt?.subServiceId || '', opt?.variantId || 'base', opt?.variantName || '');
        }
        for (const off of offerings) {
            pushOffered(off?.serviceGroupId, off?.subServiceId || '', off?.variantId || 'base', off?.title || '');
        }
        for (const sid of normalizeIdList(pd.selectedServices)) {
            if (!offeredServices.some((o) => o.serviceId === sid)) {
                pushOffered(sid, '', 'base');
            }
        }

        // Drop parent group / parent sub-service entries whenever specific leaf items exist under them,
        // and deduplicate identical display titles inside the same service group.
        const finalTitleSeen = new Set();
        const dedupedOfferedServices = offeredServices.filter((item) => {
            if (!item.isLeaf && !item.isParentSubWithVariants && leafServiceIds.has(item.serviceId)) {
                return false;
            }
            if (item.isParentSubWithVariants && variantSubIds.has(`${item.serviceId}::${item.subServiceId}`)) {
                return false;
            }
            const labelKey = `${item.serviceId}::${String(item.title || '').toLowerCase()}`;
            if (finalTitleSeen.has(labelKey)) return false;
            finalTitleSeen.add(labelKey);
            return true;
        });

        const approvedSkillItems = resolveVerifiedSkillItems(approvedSkills, srvMap);
        const pendingSkillItems = resolveVerifiedSkillItems(pendingSkills, srvMap);

        return res.json({
            isApproved: Boolean(pd.isApproved),
            verificationStatus: pd.verificationStatus || 'unsubmitted',
            professionReviewStatus: pd.professionReviewStatus || 'none',
            professionReviewNote: pd.professionReviewNote || '',
            approvedProfessions,
            pendingProfessions,
            approvedSkills,
            pendingSkills,
            approvedSkillItems,
            pendingSkillItems,
            offeredServices: dedupedOfferedServices,
            availableProfessions: allActive,
        });
    } catch (error) {
        console.error('getMyProviderProfessions error:', error.message);
        return res.status(500).json({ message: 'Unable to load your professions and skills.' });
    }
};

// @desc    Provider: request additional professions/skills (strictly pending until admin approves)
// @route   POST /api/provider/professions/request
// @access  Private/Provider
export const requestProviderProfessions = async (req, res) => {
    try {
        const user = await User.findById(req.user._id);
        if (!user || user.role !== 'provider') {
            return res.status(403).json({ message: 'Provider account required.' });
        }

        const requestedProfIds = normalizeIdList(req.body?.requestedProfessionIds);
        const requestedSkills = normalizeSkillList(req.body?.requestedSkills);
        const note = String(req.body?.note || '').trim().slice(0, 400);

        if (requestedProfIds.length === 0 && requestedSkills.length === 0) {
            return res.status(400).json({
                message: 'Select at least one profession or enter at least one skill key to request.',
            });
        }

        if (requestedProfIds.length > 0) {
            const validCount = await ProviderProfession.countDocuments({
                _id: { $in: requestedProfIds.map(toObjectId) },
                isActive: true,
            });
            if (validCount !== requestedProfIds.length) {
                return res.status(400).json({
                    message: 'One or more selected professions are invalid or inactive.',
                });
            }
        }

        const existingPd = user.providerDetails?.toObject
            ? user.providerDetails.toObject()
            : { ...(user.providerDetails || {}) };

        const approvedProfSet = new Set(normalizeIdList(existingPd.approvedProfessionIds));
        const approvedSkillSet = new Set(normalizeSkillList(existingPd.approvedSkills));

        const nextPendingProfs = Array.from(
            new Set([
                ...normalizeIdList(existingPd.pendingProfessionIds),
                ...requestedProfIds.filter((id) => !approvedProfSet.has(id)),
            ])
        );
        if (new Set([...approvedProfSet, ...nextPendingProfs]).size > 3) return res.status(400).json({ code: "PROFESSION_LIMIT", message: "A provider can request at most 3 professional roles in total." });
        const nextPendingSkills = Array.from(
            new Set([
                ...normalizeSkillList(existingPd.pendingSkills),
                ...requestedSkills.filter((sk) => !approvedSkillSet.has(sk)),
            ])
        );

        const newProfAdded = nextPendingProfs.length > normalizeIdList(existingPd.pendingProfessionIds).length;
        const newSkillAdded = nextPendingSkills.length > normalizeSkillList(existingPd.pendingSkills).length;
        if (!newProfAdded && !newSkillAdded) {
            return res.status(400).json({
                message: 'The selected professions or skills are already approved or pending review.',
            });
        }

        user.providerDetails = {
            ...existingPd,
            // Never touch approvedProfessionIds, approvedSkills, isApproved, or auth role!
            pendingProfessionIds: nextPendingProfs,
            pendingSkills: nextPendingSkills,
            professionReviewStatus: 'pending',
            ...(note ? { professionReviewNote: note } : {}),
        };
        user.markModified('providerDetails');
        await user.save();

        if (req.io) {
            req.io.to(String(user._id)).emit('providerProfessionsUpdated', {
                providerId: String(user._id),
                approvedProfessionIds: normalizeIdList(existingPd.approvedProfessionIds),
                pendingProfessionIds: nextPendingProfs,
                approvedSkills: normalizeSkillList(existingPd.approvedSkills),
                pendingSkills: nextPendingSkills,
                professionReviewStatus: 'pending',
                updatedAt: new Date().toISOString(),
            });
        }

        return res.status(201).json({
            message: 'Your profession and skill request has been submitted for admin approval.',
            pendingProfessionIds: nextPendingProfs,
            pendingSkills: nextPendingSkills,
            professionReviewStatus: 'pending',
        });
    } catch (error) {
        console.error('requestProviderProfessions error:', error.message);
        return res.status(500).json({ message: error.message || 'Unable to submit request.' });
    }
};
