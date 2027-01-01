import crypto from 'node:crypto';
import multer from 'multer';
import User from '../models/User.js';
import Category from '../models/Category.js';
import Service from '../models/Service.js';
import Notification from '../models/Notification.js';
import ProviderOffering from '../models/ProviderOffering.js';
import ProviderApplication from '../models/ProviderApplication.js';
import ProviderOnboardingConfig from '../models/ProviderOnboardingConfig.js';
import ProviderProfession from '../models/ProviderProfession.js';
import {
    filterServiceVisibleHierarchy,
    slugifyCategory,
} from '../utils/catalogHelpers.js';
import {
    normalizeIdList,
    normalizeSkillList,
    resolveEffectiveItemProfessions,
} from '../utils/professionHelpers.js';
import {
    MAX_DOC_BYTES,
    ALLOWED_DOC_TYPES,
    IDENTITY_DOC_TYPES,
    DOC_TYPE_LABELS,
    validateUploadBuffer,
    maskDocumentId,
    saveEncryptedDocument,
    readDecryptedDocument,
    deleteEncryptedDocument,
} from '../utils/documentVault.js';
import {
    getNormalizedLucknowLocalities,
    normalizeAndValidateLocations,
    validateAndPriceOfferings,
    validateCategoryConsultations,
    buildCategoryEligibleProfessionMap,
    validateWeeklySchedule,
    normalizeWeeklySchedule,
    validateDocumentChecklist,
    sanitizeApplicationForApplicant,
    sanitizeApplicationForAdmin,
} from '../utils/providerApplicationHelpers.js';
import { generateApprovedApplicationPdf } from '../utils/applicationPdf.js';
import { DEFAULT_LAUNCH_CITY } from '../config/launchCities.js';
import { isValidObjectId } from '../utils/security.js';
import { formatIstDate } from '../utils/istTime.js';
import {
    FIELD_LIMITS,
    validateFullName,
    validateIndianPhone,
    formatIndianPhoneE164,
    validateTextLength,
    validateNumberRange,
    validateDocumentIdFormat,
    collectErrors,
} from '../utils/validationRules.js';
import { sendValidationError } from '../middleware/validationMiddleware.js';
import { sendEmail, sendAdminAlert } from '../utils/sendEmail.js';
import { dispatchNotification } from '../services/pushNotificationService.js';

const ACTIVE_STATUSES = ['DRAFT', 'PENDING_REVIEW', 'UNDER_REVIEW', 'CHANGES_REQUESTED'];

const memoryUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_DOC_BYTES + 1024 },
});

export const uploadSingleDocumentMiddleware = (req, res, next) => {
    memoryUpload.single('file')(req, res, (err) => {
        if (err) {
            if (err.code === 'LIMIT_FILE_SIZE') {
                return res.status(413).json({
                    code: 'FILE_TOO_LARGE',
                    message: 'Document exceeds the maximum allowed file size.',
                });
            }
            return res.status(400).json({ message: err.message || 'Invalid document upload.' });
        }
        return next();
    });
};

const getOrCreateConfig = async () => {
    let cfg = await ProviderOnboardingConfig.findOne({ configKey: 'default' }).lean();
    if (!cfg) {
        const created = await ProviderOnboardingConfig.create({ configKey: 'default' });
        cfg = created.toObject();
    }
    return cfg;
};

const generateApplicationNumber = () => {
    const year = new Date().getFullYear();
    const token = crypto.randomBytes(3).toString('hex').toUpperCase();
    return `SN-APP-${year}-${token}`;
};

const notifyUserAndAdmins = async ({ io, userId, title, message, link = '/become-a-provider' }) => {
    try {
        if (userId) {
            const isApproved = /approved/i.test(String(title || ''));
            await dispatchNotification({
                io,
                recipientId: userId,
                appType: 'CUSTOMER',
                type: isApproved ? 'provider_approved' : 'system',
                title,
                message,
                pushTitle: title,
                pushBody: isApproved
                    ? 'Your SkillNear Provider account is approved. Open SkillNear to install the Provider app.'
                    : message,
                link,
                relatedEntityType: 'provider_application',
            });
        }
    } catch (err) {
        console.error('[ProviderApplication] Failed to save user notification:', err.message);
    }
};

const notifyAdmins = async ({ io, title, message, link = '/provider-applications' }) => {
    try {
        const admins = await User.find({ role: 'admin' }).select('_id').lean();
        if (admins.length === 0) return;
        for (const a of admins) {
            await dispatchNotification({
                io,
                recipientId: a._id,
                appType: 'ADMIN',
                type: 'system',
                title,
                message,
                link,
                relatedEntityType: 'provider_application',
            });
        }
    } catch (err) {
        console.error('[ProviderApplication] Failed to notify admins:', err.message);
    }
};

const loadPublishedCatalog = async () => {
    const [categories, rawServices] = await Promise.all([
        Category.find({ isActive: true }).sort({ displayOrder: 1, title: 1 }).lean(),
        Service.find({
            isActive: { $ne: false },
            isApproved: { $ne: false },
            isDeleted: { $ne: true },
            businessType: { $ne: 'shop' },
        })
            .sort({ displayOrder: 1, title: 1 })
            .lean(),
    ]);
    const services = rawServices
        .map((s) => filterServiceVisibleHierarchy(s))
        .filter(Boolean);
    return { categories, services };
};

// @desc   Get public onboarding configuration (doc requirements + Lucknow localities)
// @route  GET /api/provider-applications/config
// @access Private
export const getOnboardingConfig = async (req, res) => {
    try {
        const cfg = await getOrCreateConfig();
        return res.json({
            location: {
                country: DEFAULT_LAUNCH_CITY.country,
                state: DEFAULT_LAUNCH_CITY.state,
                city: DEFAULT_LAUNCH_CITY.city,
                pincodePrefix: DEFAULT_LAUNCH_CITY.pincodePrefix,
                localities: getNormalizedLucknowLocalities(),
            },
            documents: {
                requireIdentityDocument: cfg.requireIdentityDocument !== false,
                acceptedIdentityDocTypes: cfg.acceptedIdentityDocTypes || [...IDENTITY_DOC_TYPES],
                requireSkillCertificate: Boolean(cfg.requireSkillCertificate),
                maxFileSizeMb: cfg.maxFileSizeMb || 5,
                allowedFormats: ['pdf', 'jpg', 'png', 'webp'],
                labels: DOC_TYPE_LABELS,
            },
            policy: {
                allowReapplyAfterReject: cfg.allowReapplyAfterReject !== false,
                reapplyCooldownDays: cfg.reapplyCooldownDays || 0,
                retentionDaysAfterReject: cfg.retentionDaysAfterReject || 90,
            },
        });
    } catch (err) {
        return res.status(500).json({ message: err.message || 'Could not load onboarding config.' });
    }
};

// @desc   Get live published catalog hierarchy directly from SkillNear-DB for onboarding
// @route  GET /api/provider-applications/catalog
// @access Private
export const getOnboardingCatalog = async (_req, res) => {
    try {
        const [{ categories, services }, professions] = await Promise.all([
            loadPublishedCatalog(),
            ProviderProfession.find({ isActive: true })
                .select('_id name slug description icon sortOrder isActive')
                .sort({ sortOrder: 1, name: 1 })
                .lean(),
        ]);
        const activeCatIdsWithEligibleServices = new Set();
        const activeCatSlugsWithEligibleServices = new Set();
        for (const s of services) {
            const catIdStr = s.categoryId && typeof s.categoryId === 'object'
                ? String(s.categoryId._id || '')
                : String(s.categoryId || '');
            if (catIdStr) activeCatIdsWithEligibleServices.add(catIdStr);
            const catSlug = slugifyCategory(
                (s.categoryId && typeof s.categoryId === 'object' ? s.categoryId.slug : '') ||
                    s.category ||
                    ''
            );
            if (catSlug) activeCatSlugsWithEligibleServices.add(catSlug);
        }

        const safeCategories = categories
            .filter((c) => {
                const cId = c._id ? String(c._id) : '';
                const cSlug = slugifyCategory(c.slug || c.name || c.title || '');
                return (
                    (cId && activeCatIdsWithEligibleServices.has(cId)) ||
                    (cSlug && activeCatSlugsWithEligibleServices.has(cSlug))
                );
            })
            .map((c) => ({
            _id: c._id,
            name: c.name || c.title || '',
            title: c.title || c.name || '',
            slug: c.slug || '',
            image: c.image || '',
            description: c.description || '',
            displayOrder: c.displayOrder ?? 0,
        }));
        const safeServices = services.map((s) => ({
            _id: s._id,
            categoryId: s.categoryId,
            category: s.category || '',
            title: s.title || '',
            slug: s.slug || '',
            image: s.image || (Array.isArray(s.images) ? s.images[0] || '' : ''),
            secondaryImage: String(s.secondaryImage || (Array.isArray(s.images) ? s.images[1] || '' : '')).trim(),
            images: Array.isArray(s.images) ? s.images : [],
            description: s.description || '',
            price: s.price ?? 0,
            priceInPaise: s.priceInPaise ?? null,
            displayOrder: s.displayOrder ?? 0,
            isActive: s.isActive !== false,
            isConsultation: Boolean(s.isConsultation),
            eligibleProfessionIds: normalizeIdList(s.eligibleProfessionIds),
            requiredSkillKeys: normalizeSkillList(s.requiredSkillKeys),
            subServices: Array.isArray(s.subServices)
                ? s.subServices
                      .filter((sub) => sub && sub.isActive !== false)
                      .map((sub) => {
                          const subEff = resolveEffectiveItemProfessions(s, sub, null);
                          return {
                          _id: sub._id,
                          title: sub.title || '',
                          slug: sub.slug || '',
                          image: String(sub.image || '').trim(),
                          secondaryImage: String(sub.secondaryImage || '').trim(),
                          description: sub.description || '',
                          price: sub.price ?? null,
                          priceInPaise: sub.priceInPaise ?? null,
                          isActive: sub.isActive !== false,
                          professionOverride: Boolean(sub.professionOverride),
                          eligibleProfessionIds: subEff.eligibleProfessionIds,
                          requiredSkillKeys: subEff.requiredSkillKeys,
                          variants: Array.isArray(sub.variants)
                              ? sub.variants
                                    .filter((v) => v && v.isActive !== false && v.isAvailable !== false)
                                    .map((v) => {
                                        const vEff = resolveEffectiveItemProfessions(s, sub, v);
                                        return {
                                        _id: v._id,
                                        title: v.title || v.name || '',
                                        slug: v.slug || '',
                                        image: String(v.image || '').trim(),
                                        secondaryImage: String(v.secondaryImage || '').trim(),
                                        description: v.description || '',
                                        price: v.price ?? null,
                                        priceInPaise: v.priceInPaise ?? null,
                                        isActive: v.isActive !== false,
                                        professionOverride: Boolean(v.professionOverride),
                                        eligibleProfessionIds: vEff.eligibleProfessionIds,
                                        requiredSkillKeys: vEff.requiredSkillKeys,
                                        };
                                    })
                              : [],
                          };
                      })
                : [],
            variants: Array.isArray(s.variants)
                ? s.variants
                      .filter((v) => v && v.isAvailable !== false && v.isActive !== false)
                      .map((v) => {
                          const vEff = resolveEffectiveItemProfessions(s, null, v);
                          return {
                          _id: v._id,
                          title: v.title || v.name || '',
                          name: v.name || v.title || '',
                          image: String(v.image || '').trim(),
                          secondaryImage: String(v.secondaryImage || '').trim(),
                          description: v.description || '',
                          price: v.price ?? null,
                          priceInPaise: v.priceInPaise ?? null,
                          isAvailable: v.isAvailable !== false,
                          professionOverride: Boolean(v.professionOverride),
                          eligibleProfessionIds: vEff.eligibleProfessionIds,
                          requiredSkillKeys: vEff.requiredSkillKeys,
                          };
                      })
                : [],
        }));
        return res.json({ professions, categories: safeCategories, services: safeServices });
    } catch (err) {
        return res.status(500).json({ message: err.message || 'Could not load service catalog.' });
    }
};

// @desc   Get logged-in user's latest provider application (state-sanitized)
// @route  GET /api/provider-applications/me
// @access Private
export const getMyApplication = async (req, res) => {
    try {
        const cfg = await getOrCreateConfig();
        const app = await ProviderApplication.findOne({
            userId: req.user._id,
            isLatestRevision: true,
        })
            .sort({ updatedAt: -1 })
            .lean();

        return res.json({
            application: app
                ? sanitizeApplicationForApplicant(app, {
                      allowReapplyAfterReject: cfg.allowReapplyAfterReject !== false,
                  })
                : null,
            role: req.user.role,
            isApprovedProvider: Boolean(req.user.providerDetails?.isApproved && req.user.role === 'provider'),
        });
    } catch (err) {
        return res.status(500).json({ message: err.message || 'Could not load your application.' });
    }
};

// @desc   Create or update a provider application draft (keeps customer role active)
// @route  POST /api/provider-applications/draft
// @access Private
export const saveDraft = async (req, res) => {
    try {
        const cfg = await getOrCreateConfig();
        const user = await User.findById(req.user._id);
        if (!user) return res.status(404).json({ message: 'Account not found.' });

        let app = await ProviderApplication.findOne({
            userId: req.user._id,
            isLatestRevision: true,
            status: { $in: ACTIVE_STATUSES },
        });

        // Prevent duplicate active applications that are already under review
        if (app && (app.status === 'PENDING_REVIEW' || app.status === 'UNDER_REVIEW')) {
            return res.status(409).json({
                code: 'APPLICATION_LOCKED',
                message: 'Your application is currently under review and cannot be edited.',
            });
        }

        // Check rejection reapply policy if no active app
        if (!app) {
            const lastRejected = await ProviderApplication.findOne({
                userId: req.user._id,
                isLatestRevision: true,
                status: 'REJECTED',
            })
                .sort({ reviewedAt: -1 })
                .lean();

            if (lastRejected) {
                if (cfg.allowReapplyAfterReject === false) {
                    return res.status(403).json({
                        code: 'REAPPLY_DISABLED',
                        message: 'Reapplication is currently disabled by admin policy.',
                    });
                }
                const cooldownDays = Number(cfg.reapplyCooldownDays || 0);
                if (cooldownDays > 0 && lastRejected.reviewedAt) {
                    const nextAllowed =
                        new Date(lastRejected.reviewedAt).getTime() + cooldownDays * 86400000;
                    if (Date.now() < nextAllowed) {
                        return res.status(403).json({
                            code: 'REAPPLY_COOLDOWN',
                            message: `You can reapply after ${formatIstDate(nextAllowed)}.`,
                        });
                    }
                }
            }

            // Already approved? Allow viewing instead of duplicate application
            if (user.role === 'provider' && user.providerDetails?.isApproved) {
                const approved = await ProviderApplication.findOne({
                    userId: req.user._id,
                    status: 'APPROVED',
                    isLatestRevision: true,
                }).lean();
                if (approved) {
                    return res.status(409).json({
                        code: 'ALREADY_APPROVED',
                        message: 'Your provider account is already approved.',
                    });
                }
            }

            app = new ProviderApplication({
                userId: req.user._id,
                applicationNumber: generateApplicationNumber(),
                revision: 1,
                isLatestRevision: true,
                status: 'DRAFT',
                personalDetails: {
                    fullName: user.name || user.fullName || '',
                    email: user.email || '',
                    phone: user.phone || '',
                    profileImage: user.avatar || user.profileImage || '',
                    businessName: '',
                },
                auditLog: [
                    {
                        action: 'DRAFT_CREATED',
                        actorId: req.user._id,
                        actorRole: 'customer',
                        note: 'Started provider onboarding application.',
                    },
                ],
            });
        }

        const {
            personalDetails,
            professionalDetails,
            serviceLocations,
            selectedOfferings,
            selectedProfessionIds,
            selectedSkillKeys,
            categoryConsultations,
            weeklySchedule,
            termsAccepted,
            accuracyConfirmed,
            documentConsentAccepted,
        } = req.body || {};

        if (personalDetails && typeof personalDetails === 'object') {
            app.personalDetails = {
                fullName: String(personalDetails.fullName ?? app.personalDetails.fullName ?? user.name ?? '').trim().slice(0, 120),
                email: String(user.email || app.personalDetails.email || '').trim().toLowerCase(),
                phone: String(personalDetails.phone ?? app.personalDetails.phone ?? '').replace(/[^\d+]/g, '').slice(0, 15),
                profileImage: String(personalDetails.profileImage ?? app.personalDetails.profileImage ?? '').trim().slice(0, 500),
                businessName: String(personalDetails.businessName ?? app.personalDetails.businessName ?? '').trim().slice(0, 120),
            };
        }

        if (professionalDetails && typeof professionalDetails === 'object') {
            const exp = Number(professionalDetails.experienceYears ?? app.professionalDetails.experienceYears ?? 0);
            app.professionalDetails = {
                title: String(professionalDetails.title ?? app.professionalDetails.title ?? '').trim().slice(0, 120),
                experienceYears: Number.isFinite(exp) ? Math.min(60, Math.max(0, Math.round(exp))) : 0,
                description: String(professionalDetails.description ?? app.professionalDetails.description ?? '').trim().slice(0, 1200),
            };
        }

        if (Array.isArray(serviceLocations)) {
            if (serviceLocations.length === 0) {
                app.serviceLocations = [];
            } else {
                const locCheck = normalizeAndValidateLocations(serviceLocations);
                if (!locCheck.valid) {
                    return res.status(400).json({ code: 'INVALID_LOCATION', message: locCheck.error });
                }
                app.serviceLocations = locCheck.locations;
            }
        }

        if (Array.isArray(selectedOfferings)) {
            if (selectedOfferings.length === 0) {
                app.selectedOfferings = [];
            } else {
                const catalog = await loadPublishedCatalog();
                const allowedLocIds = (app.serviceLocations || []).map((l) => l.localityId);
                const offCheck = validateAndPriceOfferings(selectedOfferings, {
                    categories: catalog.categories,
                    services: catalog.services,
                    allowedLocalityIds: allowedLocIds.length > 0 ? allowedLocIds : null,
                });
                if (!offCheck.valid) {
                    return res.status(400).json({ code: offCheck.code || 'INVALID_OFFERING', message: offCheck.error });
                }
                app.selectedOfferings = offCheck.offerings;
            }
        }

        if (Array.isArray(selectedProfessionIds)) {
            const cleanProfIds = normalizeIdList(selectedProfessionIds);
            if (cleanProfIds.length > 3) return res.status(400).json({ code: "PROFESSION_LIMIT", message: "Select at most 3 professional roles." });
            if (cleanProfIds.length > 0) {
                const activeCount = await ProviderProfession.countDocuments({
                    _id: { $in: cleanProfIds },
                    isActive: true,
                });
                if (activeCount !== cleanProfIds.length) {
                    return res.status(400).json({
                        code: 'INVALID_PROFESSION_SELECTION',
                        message: 'One or more selected professions are invalid or inactive.',
                    });
                }
            }
            app.selectedProfessionIds = cleanProfIds;
        }

        if (Array.isArray(selectedSkillKeys)) {
            app.selectedSkillKeys = normalizeSkillList(selectedSkillKeys);
        }

        if (Array.isArray(categoryConsultations)) {
            if (categoryConsultations.length === 0) {
                app.categoryConsultations = [];
            } else {
                const catalog = await loadPublishedCatalog();
                const activeProfs = await ProviderProfession.find({ isActive: true }).select('_id name').lean();
                const activeProfSet = new Set(activeProfs.map((p) => String(p._id)));
                const profNameById = new Map(activeProfs.map((p) => [String(p._id), p.name]));
                const categoryEligibleProfessionIdsByCatId = buildCategoryEligibleProfessionMap(
                    catalog.services,
                    activeProfSet
                );
                const consultCheck = validateCategoryConsultations(categoryConsultations, {
                    categories: catalog.categories,
                    allowedCategoryId: null,
                    activeProfessionIds: activeProfSet,
                    categoryEligibleProfessionIdsByCatId,
                    professionNameById: profNameById,
                    requireProfession: false,
                });
                if (!consultCheck.valid) {
                    return res.status(400).json({ code: consultCheck.code || 'INVALID_CONSULTATION', message: consultCheck.error });
                }
                app.categoryConsultations = consultCheck.consultations;
            }
        }

        if (Array.isArray(weeklySchedule)) {
            app.weeklySchedule = normalizeWeeklySchedule(weeklySchedule);
        }

        if (typeof termsAccepted === 'boolean') app.termsAccepted = termsAccepted;
        if (typeof accuracyConfirmed === 'boolean') app.accuracyConfirmed = accuracyConfirmed;
        if (typeof documentConsentAccepted === 'boolean') {
            app.documentConsentAccepted = documentConsentAccepted;
        }

        await app.save();

        return res.json({
            application: sanitizeApplicationForApplicant(app, {
                allowReapplyAfterReject: cfg.allowReapplyAfterReject !== false,
            }),
        });
    } catch (err) {
        if (err?.code === 11000) {
            return res.status(409).json({
                code: 'DUPLICATE_ACTIVE_APPLICATION',
                message: 'You already have an active provider application.',
            });
        }
        return res.status(500).json({ message: err.message || 'Could not save draft.' });
    }
};

// @desc   Upload an encrypted verification document to a draft/changes-requested application
// @route  POST /api/provider-applications/:id/documents
// @access Private (owner only)
export const uploadApplicationDocument = async (req, res) => {
    try {
        const { id } = req.params;
        if (!isValidObjectId(id)) return res.status(400).json({ message: 'Invalid application ID.' });

        const cfg = await getOrCreateConfig();
        const app = await ProviderApplication.findById(id).select('+documents.storageKey');
        if (!app) return res.status(404).json({ message: 'Application not found.' });
        if (String(app.userId) !== String(req.user._id)) {
            return res.status(403).json({ message: 'Not authorized to modify this application.' });
        }
        if (app.status !== 'DRAFT' && app.status !== 'CHANGES_REQUESTED') {
            return res.status(409).json({ message: 'Documents cannot be changed while application is locked.' });
        }

        const docType = String(req.body?.docType || '').trim();
        if (!ALLOWED_DOC_TYPES.includes(docType)) {
            return res.status(400).json({ message: 'Unsupported document type.' });
        }

        const maxBytes = (Number(cfg.maxFileSizeMb || 5) || 5) * 1024 * 1024;
        const fileCheck = validateUploadBuffer(req.file?.buffer, req.file?.mimetype, maxBytes);
        if (!fileCheck.valid) {
            return res.status(400).json({ code: fileCheck.code, message: fileCheck.message });
        }

        const rawDocNum = String(req.body?.documentNumber || '').trim();
        if (rawDocNum) {
            const idErr = validateDocumentIdFormat(docType, rawDocNum);
            if (idErr) {
                return sendValidationError(res, { documentNumber: idErr });
            }
        }

        const maskedId = IDENTITY_DOC_TYPES.includes(docType)
            ? maskDocumentId(docType, rawDocNum)
            : rawDocNum.toUpperCase().slice(0, 30);

        const storageKey = await saveEncryptedDocument(req.file.buffer);
        const replaceDocId = String(req.body?.replaceDocId || '').trim();

        let previousKey = '';
        if (replaceDocId && isValidObjectId(replaceDocId)) {
            const idx = app.documents.findIndex((d) => String(d._id) === replaceDocId);
            if (idx >= 0) {
                previousKey = app.documents[idx].storageKey;
                app.documents[idx] = {
                    docType,
                    label: String(req.body?.label || DOC_TYPE_LABELS[docType] || docType).trim().slice(0, 80),
                    maskedId,
                    storageKey,
                    mimeType: fileCheck.mimeType,
                    originalName: String(req.file.originalname || `document${fileCheck.ext}`).slice(0, 120),
                    sizeBytes: req.file.buffer.length,
                    verificationStatus: 'pending',
                    rejectionNote: '',
                    uploadedAt: new Date(),
                };
            }
        }

        if (!previousKey) {
            // Limit total documents per application to keep vault bounded
            if (app.documents.length >= 10) {
                await deleteEncryptedDocument(storageKey);
                return res.status(400).json({ message: 'Maximum 10 documents allowed per application.' });
            }
            app.documents.push({
                docType,
                label: String(req.body?.label || DOC_TYPE_LABELS[docType] || docType).trim().slice(0, 80),
                maskedId,
                storageKey,
                mimeType: fileCheck.mimeType,
                originalName: String(req.file.originalname || `document${fileCheck.ext}`).slice(0, 120),
                sizeBytes: req.file.buffer.length,
                verificationStatus: 'pending',
                uploadedAt: new Date(),
            });
        }

        await app.save();
        if (previousKey) {
            await deleteEncryptedDocument(previousKey);
        }

        return res.status(201).json({
            application: sanitizeApplicationForApplicant(app, {
                allowReapplyAfterReject: cfg.allowReapplyAfterReject !== false,
            }),
        });
    } catch (err) {
        return res.status(500).json({ message: err.message || 'Document upload failed.' });
    }
};

// @desc   Remove a document from a draft/changes-requested application
// @route  DELETE /api/provider-applications/:id/documents/:docId
// @access Private (owner only)
export const deleteApplicationDocument = async (req, res) => {
    try {
        const { id, docId } = req.params;
        if (!isValidObjectId(id) || !isValidObjectId(docId)) {
            return res.status(400).json({ message: 'Invalid ID.' });
        }
        const cfg = await getOrCreateConfig();
        const app = await ProviderApplication.findById(id).select('+documents.storageKey');
        if (!app) return res.status(404).json({ message: 'Application not found.' });
        if (String(app.userId) !== String(req.user._id)) {
            return res.status(403).json({ message: 'Not authorized.' });
        }
        if (app.status !== 'DRAFT' && app.status !== 'CHANGES_REQUESTED') {
            return res.status(409).json({ message: 'Documents cannot be deleted while application is locked.' });
        }

        const doc = app.documents.id(docId);
        if (!doc) return res.status(404).json({ message: 'Document not found.' });
        const key = doc.storageKey;
        doc.deleteOne();
        await app.save();
        await deleteEncryptedDocument(key);

        return res.json({
            application: sanitizeApplicationForApplicant(app, {
                allowReapplyAfterReject: cfg.allowReapplyAfterReject !== false,
            }),
        });
    } catch (err) {
        return res.status(500).json({ message: err.message || 'Could not remove document.' });
    }
};

// @desc   Stream a decrypted private verification document (owner or admin ONLY)
// @route  GET /api/provider-applications/:id/documents/:docId
// @access Private (owner or admin)
export const downloadApplicationDocument = async (req, res) => {
    try {
        const { id, docId } = req.params;
        if (!isValidObjectId(id) || !isValidObjectId(docId)) {
            return res.status(400).json({ message: 'Invalid ID.' });
        }
        const app = await ProviderApplication.findById(id).select('+documents.storageKey').lean();
        if (!app) return res.status(404).json({ message: 'Application not found.' });

        const isOwner = String(app.userId) === String(req.user._id);
        const isAdmin = req.user.role === 'admin';
        if (!isOwner && !isAdmin) {
            return res.status(403).json({ message: 'Not authorized to access this private document.' });
        }

        const doc = (app.documents || []).find((d) => String(d._id) === docId);
        if (!doc) return res.status(404).json({ message: 'Document not found.' });

        const plaintext = await readDecryptedDocument(doc.storageKey);
        const safeName = String(doc.originalName || 'document').replace(/[^\w.-]/g, '_');

        res.set({
            'Content-Type': doc.mimeType || 'application/octet-stream',
            'Content-Disposition': `inline; filename="${safeName}"`,
            'Cache-Control': 'no-store, private, max-age=0',
            'X-Content-Type-Options': 'nosniff',
        });
        return res.send(plaintext);
    } catch (err) {
        return res.status(500).json({ message: err.message || 'Could not retrieve document.' });
    }
};

const runFullApplicationValidation = async (app, cfg) => {
    const p = app.personalDetails || {};
    const pr = app.professionalDetails || {};

    const fieldErrors = collectErrors({
        fullName: validateFullName(p.fullName),
        phone: validateIndianPhone(p.phone),
        businessName: validateTextLength(p.businessName, { label: 'Business name', max: FIELD_LIMITS.BUSINESS_NAME_MAX }),
        title: validateTextLength(pr.title, { label: 'Professional title', required: true, min: FIELD_LIMITS.PROFESSIONAL_TITLE_MIN, max: FIELD_LIMITS.PROFESSIONAL_TITLE_MAX }),
        experienceYears: validateNumberRange(pr.experienceYears, { label: 'Experience', min: FIELD_LIMITS.EXPERIENCE_MIN, max: FIELD_LIMITS.EXPERIENCE_MAX, integer: true }),
        description: validateTextLength(pr.description, { label: 'Professional description', required: true, min: FIELD_LIMITS.PROFESSIONAL_DESC_MIN, max: FIELD_LIMITS.PROFESSIONAL_DESC_MAX }),
    });
    const firstErr = Object.values(fieldErrors)[0];
    if (firstErr) {
        return { valid: false, message: firstErr, errors: fieldErrors };
    }
    p.phone = formatIndianPhoneE164(p.phone);

    const locCheck = normalizeAndValidateLocations(app.serviceLocations || []);
    if (!locCheck.valid) return { valid: false, message: locCheck.error };

    const docCheck = validateDocumentChecklist(app.documents || [], cfg);
    if (!docCheck.valid) return { valid: false, message: docCheck.error };

    const catalog = await loadPublishedCatalog();
    const offCheck = validateAndPriceOfferings(app.selectedOfferings || [], {
        categories: catalog.categories,
        services: catalog.services,
        allowedLocalityIds: locCheck.locations.map((l) => l.localityId),
    });
    if (!offCheck.valid) return { valid: false, message: offCheck.error };

    const activeProfs = await ProviderProfession.find({ isActive: true }).select('_id name').lean();
    const activeProfSet = new Set(activeProfs.map((p) => String(p._id)));
    const profNameById = new Map(activeProfs.map((p) => [String(p._id), p.name]));
    const categoryEligibleProfessionIdsByCatId = buildCategoryEligibleProfessionMap(
        catalog.services,
        activeProfSet
    );
    if (normalizeIdList(app.selectedProfessionIds).length > 3) return { valid: false, message: "Select at most 3 professional roles." };
    const consultCheck = validateCategoryConsultations(app.categoryConsultations || [], {
        categories: catalog.categories,
        allowedCategoryId: null,
        activeProfessionIds: activeProfSet,
        providerApprovedProfessionIds: new Set(normalizeIdList(app.selectedProfessionIds)),
        categoryEligibleProfessionIdsByCatId,
        professionNameById: profNameById,
        requireProfession: true,
        requireCategoryMapping: true,
    });
    if (!consultCheck.valid) return { valid: false, message: consultCheck.error };

    const scheduleCheck = validateWeeklySchedule(app.weeklySchedule || [], {
        requireAtLeastOneDay: true,
    });
    if (!scheduleCheck.valid) return { valid: false, message: scheduleCheck.error };

    if (!app.accuracyConfirmed || !app.termsAccepted || !app.documentConsentAccepted) {
        return {
            valid: false,
            message: 'Confirm accuracy, provider terms, and document processing consent before submitting.',
        };
    }

    return {
        valid: true,
        locations: locCheck.locations,
        offerings: offCheck.offerings,
        consultations: consultCheck.consultations,
        schedule: scheduleCheck.schedule,
    };
};

// @desc   Submit draft application (creates immutable PENDING_REVIEW state)
// @route  POST /api/provider-applications/:id/submit
// @access Private (owner only)
export const submitApplication = async (req, res) => {
    try {
        const { id } = req.params;
        if (!isValidObjectId(id)) return res.status(400).json({ message: 'Invalid application ID.' });

        const idempotencyKey = String(req.body?.idempotencyKey || req.headers['x-idempotency-key'] || '').trim();
        if (idempotencyKey) {
            const existing = await ProviderApplication.findOne({
                userId: req.user._id,
                idempotencyKey,
            }).lean();
            if (existing) {
                return res.json({
                    idempotentReplay: true,
                    application: sanitizeApplicationForApplicant(existing),
                });
            }
        }

        const cfg = await getOrCreateConfig();
        const app = await ProviderApplication.findById(id).select('+documents.storageKey');
        if (!app) return res.status(404).json({ message: 'Application not found.' });
        if (String(app.userId) !== String(req.user._id)) {
            return res.status(403).json({ message: 'Not authorized.' });
        }
        if (app.status === 'PENDING_REVIEW' || app.status === 'UNDER_REVIEW') {
            return res.status(409).json({
                code: 'ALREADY_SUBMITTED',
                message: 'This application has already been submitted and is awaiting review.',
            });
        }
        if (app.status !== 'DRAFT') {
            return res.status(409).json({ message: 'Only draft applications can be submitted here.' });
        }

        const validation = await runFullApplicationValidation(app, cfg);
        if (!validation.valid) {
            return res.status(400).json({ code: 'VALIDATION_FAILED', message: validation.message });
        }

        app.serviceLocations = validation.locations;
        app.selectedOfferings = validation.offerings;
        app.categoryConsultations = validation.consultations;
        app.weeklySchedule = validation.schedule;
        app.status = 'PENDING_REVIEW';
        app.submittedAt = new Date();
        if (idempotencyKey) app.idempotencyKey = idempotencyKey;
        app.auditLog.push({
            action: 'SUBMITTED',
            actorId: req.user._id,
            actorRole: 'customer',
            note: `Submitted revision ${app.revision} for admin review.`,
        });
        await app.save();

        await notifyAdmins({
            io: req.io,
            title: 'New provider application',
            message: `${app.personalDetails.fullName} submitted ${app.applicationNumber} (Rev ${app.revision}) for review.`,
            link: '/provider-applications',
        });

        sendAdminAlert({
            subject: `New Provider Application: ${app.applicationNumber}`,
            text: `${app.personalDetails.fullName} submitted application ${app.applicationNumber} (Rev ${app.revision}) in ${app.serviceLocations[0]?.city || 'Lucknow'}.`,
            idempotencyKey: `pa-submit-${app._id}`,
        }).catch(() => {});

        return res.json({
            application: sanitizeApplicationForApplicant(app, {
                allowReapplyAfterReject: cfg.allowReapplyAfterReject !== false,
            }),
        });
    } catch (err) {
        return res.status(500).json({ message: err.message || 'Could not submit application.' });
    }
};

// @desc   Resubmit after CHANGES_REQUESTED as a new immutable revision (preserving prior revision)
// @route  POST /api/provider-applications/:id/resubmit
// @access Private (owner only)
export const resubmitApplication = async (req, res) => {
    try {
        const { id } = req.params;
        if (!isValidObjectId(id)) return res.status(400).json({ message: 'Invalid application ID.' });

        const cfg = await getOrCreateConfig();
        const current = await ProviderApplication.findById(id).select('+documents.storageKey');
        if (!current) return res.status(404).json({ message: 'Application not found.' });
        if (String(current.userId) !== String(req.user._id)) {
            return res.status(403).json({ message: 'Not authorized.' });
        }
        if (current.status !== 'CHANGES_REQUESTED') {
            return res.status(409).json({
                message: 'Resubmission is only available when admin requests changes.',
            });
        }

        const validation = await runFullApplicationValidation(current, cfg);
        if (!validation.valid) {
            return res.status(400).json({ code: 'VALIDATION_FAILED', message: validation.message });
        }

        // Preserve prior revision as immutable archived history
        const prevSnapshot = current.toObject();
        current.isLatestRevision = false;
        current.auditLog.push({
            action: 'SUPERSEDED_BY_REVISION',
            actorId: req.user._id,
            actorRole: 'customer',
            note: `Superseded by revision ${current.revision + 1}.`,
        });
        await current.save();

        const nextRevision = new ProviderApplication({
            userId: current.userId,
            applicationNumber: current.applicationNumber,
            revision: (current.revision || 1) + 1,
            parentApplicationId: current._id,
            isLatestRevision: true,
            personalDetails: prevSnapshot.personalDetails,
            professionalDetails: prevSnapshot.professionalDetails,
            serviceLocations: validation.locations,
            documents: prevSnapshot.documents.map((d) => ({
                ...d,
                _id: undefined,
                verificationStatus: d.verificationStatus === 'verified' ? 'verified' : 'pending',
                rejectionNote: '',
            })),
            selectedOfferings: validation.offerings,
            categoryConsultations: validation.consultations,
            weeklySchedule: validation.schedule,
            termsAccepted: prevSnapshot.termsAccepted,
            accuracyConfirmed: prevSnapshot.accuracyConfirmed,
            documentConsentAccepted: prevSnapshot.documentConsentAccepted,
            status: 'PENDING_REVIEW',
            submittedAt: new Date(),
            auditLog: [
                ...(prevSnapshot.auditLog || []),
                {
                    action: 'RESUBMITTED',
                    actorId: req.user._id,
                    actorRole: 'customer',
                    note: `Resubmitted revision ${(current.revision || 1) + 1} after corrections.`,
                },
            ],
        });
        await nextRevision.save();

        await notifyAdmins({
            io: req.io,
            title: 'Revised provider application',
            message: `${nextRevision.personalDetails.fullName} resubmitted ${nextRevision.applicationNumber} (Rev ${nextRevision.revision}).`,
            link: '/provider-applications',
        });

        return res.status(201).json({
            application: sanitizeApplicationForApplicant(nextRevision, {
                allowReapplyAfterReject: cfg.allowReapplyAfterReject !== false,
            }),
        });
    } catch (err) {
        return res.status(500).json({ message: err.message || 'Could not resubmit application.' });
    }
};

// @desc   Download approved application PDF (owner ONLY if APPROVED, or admin)
// @route  GET /api/provider-applications/:id/pdf
// @access Private (owner or admin)
export const downloadApprovedApplicationPdf = async (req, res) => {
    try {
        const { id } = req.params;
        if (!isValidObjectId(id)) return res.status(400).json({ message: 'Invalid application ID.' });

        const app = await ProviderApplication.findById(id).lean();
        if (!app) return res.status(404).json({ message: 'Application not found.' });

        const isOwner = String(app.userId) === String(req.user._id);
        const isAdmin = req.user.role === 'admin';
        if (!isOwner && !isAdmin) {
            return res.status(403).json({ message: 'Not authorized to download this PDF.' });
        }

        if (app.status !== 'APPROVED') {
            return res.status(403).json({
                code: 'PDF_NOT_AVAILABLE',
                message: 'Application PDF is available only after admin approval.',
            });
        }

        const pdfBuffer = generateApprovedApplicationPdf(app.approvedSnapshot || app);
        res.set({
            'Content-Type': 'application/pdf',
            'Content-Disposition': `attachment; filename="${app.applicationNumber}.pdf"`,
            'Cache-Control': 'no-store, private',
            'X-Content-Type-Options': 'nosniff',
        });
        return res.send(pdfBuffer);
    } catch (err) {
        return res.status(500).json({ message: err.message || 'Could not generate PDF.' });
    }
};

// ============================================================================
// ADMIN ENDPOINTS (protect + admin middleware enforced on routes)
// ============================================================================

export const getAdminOnboardingConfig = async (req, res) => {
    try {
        const cfg = await getOrCreateConfig();
        return res.json({ config: cfg });
    } catch (err) {
        return res.status(500).json({ message: err.message });
    }
};

export const updateAdminOnboardingConfig = async (req, res) => {
    try {
        const {
            requireIdentityDocument,
            acceptedIdentityDocTypes,
            requireSkillCertificate,
            allowReapplyAfterReject,
            reapplyCooldownDays,
            maxFileSizeMb,
            retentionDaysAfterReject,
        } = req.body || {};

        const safeIdentityTypes = Array.isArray(acceptedIdentityDocTypes)
            ? acceptedIdentityDocTypes.filter((t) => IDENTITY_DOC_TYPES.includes(t))
            : undefined;

        const update = { updatedBy: req.user._id };
        if (typeof requireIdentityDocument === 'boolean') update.requireIdentityDocument = requireIdentityDocument;
        if (safeIdentityTypes && safeIdentityTypes.length > 0) update.acceptedIdentityDocTypes = safeIdentityTypes;
        if (typeof requireSkillCertificate === 'boolean') update.requireSkillCertificate = requireSkillCertificate;
        if (typeof allowReapplyAfterReject === 'boolean') update.allowReapplyAfterReject = allowReapplyAfterReject;
        if (reapplyCooldownDays !== undefined) update.reapplyCooldownDays = Math.min(365, Math.max(0, Number(reapplyCooldownDays) || 0));
        if (maxFileSizeMb !== undefined) update.maxFileSizeMb = Math.min(10, Math.max(1, Number(maxFileSizeMb) || 5));
        if (retentionDaysAfterReject !== undefined) update.retentionDaysAfterReject = Math.min(365, Math.max(7, Number(retentionDaysAfterReject) || 90));

        const cfg = await ProviderOnboardingConfig.findOneAndUpdate(
            { configKey: 'default' },
            { $set: update },
            { new: true, upsert: true }
        ).lean();

        return res.json({ config: cfg });
    } catch (err) {
        return res.status(500).json({ message: err.message });
    }
};

export const listAdminApplications = async (req, res) => {
    try {
        const { status = 'ALL', city = '', locality = '', category = '', q = '' } = req.query;
        const filter = { isLatestRevision: true };

        if (status && status !== 'ALL') {
            filter.status = status;
        }
        if (city) {
            filter['serviceLocations.city'] = new RegExp(String(city).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
        }
        if (locality) {
            const rx = new RegExp(String(locality).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
            filter.$or = [
                { 'serviceLocations.localityName': rx },
                { 'serviceLocations.pincode': rx },
            ];
        }
        if (category) {
            filter['selectedOfferings.categorySlug'] = String(category).toLowerCase().trim();
        }
        if (q) {
            const rx = new RegExp(String(q).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
            const searchOr = [
                { applicationNumber: rx },
                { 'personalDetails.fullName': rx },
                { 'personalDetails.email': rx },
                { 'personalDetails.phone': rx },
                { 'professionalDetails.title': rx },
            ];
            filter.$and = filter.$and ? [...filter.$and, { $or: searchOr }] : [{ $or: searchOr }];
        }

        const apps = await ProviderApplication.find(filter)
            .sort({ submittedAt: -1, updatedAt: -1 })
            .lean();

        const counts = await ProviderApplication.aggregate([
            { $match: { isLatestRevision: true } },
            { $group: { _id: '$status', count: { $sum: 1 } } },
        ]);
        const statusCounts = Object.fromEntries(counts.map((c) => [c._id, c.count]));

        return res.json({
            applications: apps.map(sanitizeApplicationForAdmin),
            counts: statusCounts,
        });
    } catch (err) {
        return res.status(500).json({ message: err.message || 'Could not load applications.' });
    }
};

export const getAdminApplicationById = async (req, res) => {
    try {
        const { id } = req.params;
        if (!isValidObjectId(id)) return res.status(400).json({ message: 'Invalid ID.' });

        const app = await ProviderApplication.findById(id).lean();
        if (!app) return res.status(404).json({ message: 'Application not found.' });

        const revisions = await ProviderApplication.find({
            applicationNumber: app.applicationNumber,
        })
            .sort({ revision: -1 })
            .select('_id revision status submittedAt reviewedAt reviewNotes changeRequestReason rejectionReason')
            .lean();

        return res.json({
            application: sanitizeApplicationForAdmin(app),
            revisions,
        });
    } catch (err) {
        return res.status(500).json({ message: err.message });
    }
};

export const markApplicationUnderReview = async (req, res) => {
    try {
        const { id } = req.params;
        if (!isValidObjectId(id)) return res.status(400).json({ message: 'Invalid ID.' });

        const app = await ProviderApplication.findById(id);
        if (!app) return res.status(404).json({ message: 'Application not found.' });
        if (app.status !== 'PENDING_REVIEW') {
            return res.status(409).json({ message: 'Only pending applications can be marked under review.' });
        }

        app.status = 'UNDER_REVIEW';
        app.reviewedBy = req.user._id;
        app.auditLog.push({
            action: 'MARKED_UNDER_REVIEW',
            actorId: req.user._id,
            actorRole: 'admin',
            note: String(req.body?.note || 'Review started by admin.').trim().slice(0, 500),
        });
        await app.save();

        await notifyUserAndAdmins({
            io: req.io,
            userId: app.userId,
            title: 'Application under review',
            message: `Your application ${app.applicationNumber} is now under review.`,
        });

        return res.json({ application: sanitizeApplicationForAdmin(app) });
    } catch (err) {
        return res.status(500).json({ message: err.message });
    }
};

export const reviewApplicationDocument = async (req, res) => {
    try {
        const { id, docId } = req.params;
        const { status, note = '' } = req.body || {};
        if (!isValidObjectId(id) || !isValidObjectId(docId)) {
            return res.status(400).json({ message: 'Invalid ID.' });
        }
        if (!['verified', 'rejected', 'pending'].includes(status)) {
            return res.status(400).json({ message: 'Invalid document verification status.' });
        }

        const app = await ProviderApplication.findById(id);
        if (!app) return res.status(404).json({ message: 'Application not found.' });
        const doc = app.documents.id(docId);
        if (!doc) return res.status(404).json({ message: 'Document not found.' });

        doc.verificationStatus = status;
        doc.rejectionNote = status === 'rejected' ? String(note || '').trim().slice(0, 300) : '';
        doc.verifiedAt = new Date();
        doc.verifiedBy = req.user._id;
        app.auditLog.push({
            action: `DOCUMENT_${status.toUpperCase()}`,
            actorId: req.user._id,
            actorRole: 'admin',
            note: `${doc.label || doc.docType}: ${status}${doc.rejectionNote ? ` — ${doc.rejectionNote}` : ''}`,
        });
        await app.save();

        return res.json({ application: sanitizeApplicationForAdmin(app) });
    } catch (err) {
        return res.status(500).json({ message: err.message });
    }
};

export const decideApplication = async (req, res) => {
    try {
        const { id } = req.params;
        const { decision, reason = '', reviewNotes = '' } = req.body || {};
        if (!isValidObjectId(id)) return res.status(400).json({ message: 'Invalid ID.' });
        if (!['APPROVED', 'CHANGES_REQUESTED', 'REJECTED'].includes(decision)) {
            return res.status(400).json({ message: 'Decision must be APPROVED, CHANGES_REQUESTED, or REJECTED.' });
        }

        const app = await ProviderApplication.findById(id);
        if (!app) return res.status(404).json({ message: 'Application not found.' });
        if (!['PENDING_REVIEW', 'UNDER_REVIEW'].includes(app.status)) {
            return res.status(409).json({ message: `Cannot decide application in status ${app.status}.` });
        }

        const cleanReason = String(reason || '').trim().slice(0, 800);
        const cleanNotes = String(reviewNotes || '').trim().slice(0, 800);

        if ((decision === 'CHANGES_REQUESTED' || decision === 'REJECTED') && !cleanReason) {
            return res.status(400).json({ message: 'Please provide a clear reason for the applicant.' });
        }

        app.status = decision;
        app.reviewedAt = new Date();
        app.reviewedBy = req.user._id;
        app.reviewNotes = cleanNotes || cleanReason;

        if (decision === 'CHANGES_REQUESTED') {
            app.changeRequestReason = cleanReason;
            app.auditLog.push({
                action: 'CHANGES_REQUESTED',
                actorId: req.user._id,
                actorRole: 'admin',
                note: cleanReason,
            });
            await app.save();

            await notifyUserAndAdmins({
                io: req.io,
                userId: app.userId,
                title: 'Corrections requested',
                message: `Changes requested on ${app.applicationNumber}: ${cleanReason}`,
            });

            return res.json({ application: sanitizeApplicationForAdmin(app) });
        }

        if (decision === 'REJECTED') {
            app.rejectionReason = cleanReason;
            app.auditLog.push({
                action: 'REJECTED',
                actorId: req.user._id,
                actorRole: 'admin',
                note: cleanReason,
            });
            await app.save();

            await notifyUserAndAdmins({
                io: req.io,
                userId: app.userId,
                title: 'Application rejected',
                message: `Your application ${app.applicationNumber} was not approved: ${cleanReason}`,
            });

            return res.json({ application: sanitizeApplicationForAdmin(app) });
        }

        // APPROVED: atomically activate provider profile, sync offerings, snapshot & email
        const user = await User.findById(app.userId);
        if (!user) return res.status(404).json({ message: 'Applicant user record not found.' });

        const now = new Date();
        app.approvalDate = now;

        // Mark offerings verified in approved snapshot (exclude storageKey)
        const approvedOfferings = (app.selectedOfferings || []).map((o) => ({
            ...o.toObject(),
            qualificationStatus: 'verified',
        }));
        app.selectedOfferings = approvedOfferings;

        app.approvedSnapshot = {
            applicationNumber: app.applicationNumber,
            revision: app.revision,
            status: 'APPROVED',
            submittedAt: app.submittedAt,
            approvalDate: now,
            reviewedAt: now,
            personalDetails: app.personalDetails.toObject ? app.personalDetails.toObject() : app.personalDetails,
            professionalDetails: app.professionalDetails.toObject ? app.professionalDetails.toObject() : app.professionalDetails,
            serviceLocations: (app.serviceLocations || []).map((l) => (l.toObject ? l.toObject() : l)),
            documents: (app.documents || []).map((d) => ({
                docType: d.docType,
                label: d.label || DOC_TYPE_LABELS[d.docType] || d.docType,
                maskedId: d.maskedId || '',
                verificationStatus: d.verificationStatus,
                uploadedAt: d.uploadedAt,
            })),
            selectedOfferings: approvedOfferings,
            categoryConsultations: (app.categoryConsultations || []).map((c) => (c.toObject ? c.toObject() : c)),
            weeklySchedule: normalizeWeeklySchedule(app.weeklySchedule),
        };

        app.auditLog.push({
            action: 'APPROVED',
            actorId: req.user._id,
            actorRole: 'admin',
            note: cleanNotes || 'Approved and activated provider profile.',
        });

        // Update User profile atomically with approved categories, services, options & localities
        const categorySlugs = Array.from(new Set(approvedOfferings.map((o) => o.categorySlug).filter(Boolean)));
        const categoryIds = Array.from(new Set(approvedOfferings.map((o) => String(o.categoryId || '')).filter((id) => /^[a-f0-9]{24}$/i.test(id))));
        const serviceIds = Array.from(new Set(approvedOfferings.map((o) => String(o.serviceGroupId)).filter(Boolean)));
        const pincodes = Array.from(new Set((app.serviceLocations || []).map((l) => l.pincode).filter(Boolean)));
        const areaNames = Array.from(new Set((app.serviceLocations || []).map((l) => l.localityName).filter(Boolean)));
        const enabledModesSet = new Set();
        for (const off of approvedOfferings) {
            if (off.bookingMode === 'FIXED_PRICE' || off.bookingMode === 'BOTH') enabledModesSet.add('FIXED_PRICE');
            if (off.bookingMode === 'HOURLY_PROVIDER' || off.bookingMode === 'BOTH') enabledModesSet.add('HOURLY_PROVIDER');
        }
        const optionsList = approvedOfferings.map((off) => ({
            service: off.serviceGroupId,
            subServiceId: String(off.subServiceId || ''),
            variantId: String(off.variantId || 'base'),
            variantName: [off.subServiceTitle, off.variantTitle].filter(Boolean).join(' — ') || off.serviceGroupTitle,
        }));

        const primaryLoc = app.serviceLocations?.[0];
        user.role = 'provider';
        user.activeMode = 'provider';
        if (app.personalDetails.fullName) user.name = app.personalDetails.fullName;
        if (app.personalDetails.phone) user.phone = app.personalDetails.phone;
        if (app.personalDetails.profileImage) user.avatar = app.personalDetails.profileImage;
        if (primaryLoc) {
            user.address = {
                ...(user.address || {}),
                locality: primaryLoc.localityName,
                city: primaryLoc.city,
                state: primaryLoc.state,
                pincode: primaryLoc.pincode,
                zipCode: primaryLoc.pincode,
                country: 'India',
            };
            if (Array.isArray(primaryLoc.coordinates?.coordinates)) {
                user.geoCoordinates = primaryLoc.coordinates;
            }
        }

        const existingDetails = user.providerDetails?.toObject
            ? user.providerDetails.toObject()
            : { ...(user.providerDetails || {}) };

        const approvedProfIds = normalizeIdList(app.selectedProfessionIds);
        const approvedSkillKeys = normalizeSkillList(app.selectedSkillKeys);
        app.approvedProfessionIds = approvedProfIds;

        user.providerDetails = {
            ...existingDetails,
            isApproved: true,
            verificationStatus: 'verified',
            providerType: 'Services',
            title: app.professionalDetails.title || existingDetails.title || '',
            about: app.professionalDetails.description || existingDetails.about || '',
            experienceYears: Number(app.professionalDetails.experienceYears || 0),
            availability: true,
            profileVisible: true,
            enabledBookingModes: Array.from(enabledModesSet),
            supportedPincodes: pincodes,
            serviceLocations: (app.serviceLocations || []).map((l) => (l.toObject ? l.toObject() : l)),
            serviceAreas: areaNames,
            weeklySchedule: normalizeWeeklySchedule(app.weeklySchedule),
            categoryConsultations: (app.categoryConsultations || []).map((c) => (c.toObject ? c.toObject() : c)),
            selectedCategories: categorySlugs,
            selectedCategoryIds: categoryIds,
            selectedServices: serviceIds,
            selectedOptions: optionsList,
            approvedProfessionIds:
                approvedProfIds.length > 0
                    ? approvedProfIds
                    : normalizeIdList(existingDetails.approvedProfessionIds),
            pendingProfessionIds: [],
            approvedSkills:
                approvedSkillKeys.length > 0
                    ? approvedSkillKeys
                    : normalizeSkillList(existingDetails.approvedSkills),
            pendingSkills: [],
            professionReviewStatus:
                approvedProfIds.length > 0
                    ? 'approved'
                    : existingDetails.professionReviewStatus || 'none',
        };

        await Promise.all([user.save(), app.save()]);

        // Sync hourly offerings into ProviderOffering collection (idempotent upsert by composite key)
        const hourlyOfferings = approvedOfferings.filter(
            (o) => (o.bookingMode === 'HOURLY_PROVIDER' || o.bookingMode === 'BOTH') && o.hourlyRateInPaise > 0
        );
        for (const off of hourlyOfferings) {
            await ProviderOffering.findOneAndUpdate(
                {
                    providerId: user._id,
                    categoryId: off.categoryId,
                    serviceGroupId: off.serviceGroupId,
                    subServiceId: off.subServiceId || '',
                    variantId: off.variantId || 'base',
                },
                {
                    $set: {
                        title: [off.subServiceTitle, off.variantTitle].filter(Boolean).join(' — ') || off.serviceGroupTitle,
                        description: app.professionalDetails.description || '',
                        hourlyRateInPaise: off.hourlyRateInPaise,
                        supportedLocations: [DEFAULT_LAUNCH_CITY.city, ...pincodes],
                        isActive: true,
                        isModeratedHidden: false,
                    },
                },
                { upsert: true, new: true }
            );
        }

        await notifyUserAndAdmins({
            io: req.io,
            userId: user._id,
            title: 'Provider application approved!',
            message: `Congratulations! ${app.applicationNumber} is approved. Your services are now live in SkillNear.`,
            link: '/provider-app/',
        });

        sendEmail({
            to: user.email,
            subject: `Approved: Your SkillNear Provider Application (${app.applicationNumber})`,
            html: `<p>Hi ${user.name},</p><p>Your provider application <strong>${app.applicationNumber}</strong> has been approved.</p><p>Your approved services are now active in SkillNear. You can switch between Customer and Provider modes from your dashboard and download your approved application PDF anytime.</p>`,
            text: `Hi ${user.name}, your provider application ${app.applicationNumber} has been approved. Visit your SkillNear dashboard to manage your services and download your approval PDF.`,
            idempotencyKey: `pa-approved-${app._id}`,
        }).catch(() => {});

        return res.json({ application: sanitizeApplicationForAdmin(app) });
    } catch (err) {
        return res.status(500).json({ message: err.message || 'Could not process decision.' });
    }
};
