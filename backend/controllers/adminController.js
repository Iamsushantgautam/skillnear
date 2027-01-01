import User from '../models/User.js';
import Service from '../models/Service.js';
import Booking from '../models/Booking.js';
import Withdrawal from '../models/Withdrawal.js';
import {
    dispatchNotification,
    detachUserSubscriptions,
} from '../services/pushNotificationService.js';
import {
    ledgerModeFilter,
    normalizeLedgerMode,
    recordWithdrawalLedgerEvent,
    transitionWithdrawalStatus,
} from '../services/settlementLedgerService.js';
import {
    ACTIVE_BOOKING_FILTER,
    getAdminDataIntegrityReport,
} from '../services/bookingLifecycleService.js';
import ProviderLedgerEntry from '../models/ProviderLedgerEntry.js';
import mongoose from 'mongoose';
import Review from '../models/Review.js';
import ProviderApplication from '../models/ProviderApplication.js';
import ProviderOffering from '../models/ProviderOffering.js';
import Category from '../models/Category.js';
import ProviderProfession from '../models/ProviderProfession.js';
import {
    formatIndianPhoneE164,
    normalizeIndianPhone,
} from '../utils/validationRules.js';
import {
    validateAndPriceOfferings,
    validateCategoryConsultations,
    buildCategoryEligibleProfessionMap,
} from '../utils/providerApplicationHelpers.js';
import { DEFAULT_LAUNCH_CITY } from '../config/launchCities.js';
import { isValidObjectId } from '../utils/security.js';
import {
    getAllowlistedProjectAssets,
    syncProjectAssets,
    resolveProjectAssetIssue,
} from '../utils/projectAssets.js';
import { v2 as cloudinary } from 'cloudinary';
import { annotateProfileOwners } from '../utils/mediaProfileOwners.js';

const extractResourceFolder = (r = {}) => {
    if (r.asset_folder && String(r.asset_folder).trim()) return String(r.asset_folder).trim();
    if (r.folder && String(r.folder).trim()) return String(r.folder).trim();
    const pid = String(r.public_id || '');
    const slash = pid.lastIndexOf('/');
    if (slash > 0) return pid.slice(0, slash);
    return 'Root';
};

// @desc    Get media from Cloudinary library (supports folders, search, imagesOnly & pagination)
// @route   GET /api/admin/media
// @access  Private/Admin
export const getGlobalMedia = async (req, res) => {
    try {
        cloudinary.config({
            cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
            api_key: process.env.CLOUDINARY_API_KEY,
            api_secret: process.env.CLOUDINARY_API_SECRET
        });

        const imagesOnly = String(req.query?.imagesOnly || '').toLowerCase() === 'true';
        const scope = String(req.query?.scope || 'skillnear').toLowerCase();
        const search = String(req.query?.search || '').trim().toLowerCase();
        const folderFilter = String(req.query?.folder || '').trim();
        const maxResults = Math.min(Math.max(Number(req.query?.maxResults) || 200, 1), 500);
        const nextCursor = String(req.query?.nextCursor || '').trim() || undefined;

        const baseOpts = {
            type: 'upload',
            ...(imagesOnly ? { resource_type: 'image' } : {}),
            max_results: maxResults,
            ...(nextCursor ? { next_cursor: nextCursor } : {}),
        };

        let result;
        let isFallback = false;

        if (scope === 'all') {
            const prefix =
                folderFilter && folderFilter !== 'all' && folderFilter !== 'Root'
                    ? `${folderFilter.replace(/^\/+|\/+$/g, '')}/`
                    : undefined;
            result = await cloudinary.api.resources({
                ...baseOpts,
                ...(prefix ? { prefix } : {}),
            });
        } else {
            // Legacy MediaVault behavior: prioritize skillnear/ folder, fall back cleanly to root
            result = await cloudinary.api.resources({
                ...baseOpts,
                prefix: 'skillnear/',
            });
            if (!result.resources || result.resources.length === 0) {
                result = await cloudinary.api.resources({
                    ...baseOpts,
                    prefix: 'skillnear',
                });
            }
            if (!result.resources || result.resources.length === 0) {
                try {
                    const searchRes = await cloudinary.search
                        .expression(imagesOnly ? 'folder:skillnear AND resource_type:image' : 'folder:skillnear')
                        .max_results(maxResults)
                        .execute();
                    if (searchRes.resources && searchRes.resources.length > 0) {
                        result = searchRes;
                    }
                } catch {
                    /* search API may be unavailable on some Cloudinary plans */
                }
            }
            isFallback = !result.resources || result.resources.length === 0;
            if (isFallback) {
                result = await cloudinary.api.resources(baseOpts);
            }
        }

        const rawResources = Array.isArray(result?.resources) ? result.resources : [];
        const folderSet = new Set();

        try {
            const folderRes = await cloudinary.api.root_folders();
            for (const f of folderRes?.folders || []) {
                if (f?.path) folderSet.add(String(f.path));
                else if (f?.name) folderSet.add(String(f.name));
            }
        } catch {
            /* root_folders API optional on restricted plans */
        }

        let resources = rawResources
            .filter((r) => !imagesOnly || r.resource_type === 'image')
            .map((r) => {
                const folder = extractResourceFolder(r);
                folderSet.add(folder);
                return {
                    asset_id: r.asset_id,
                    public_id: r.public_id,
                    secure_url: r.secure_url,
                    url: r.secure_url || r.url,
                    folder,
                    format: r.format,
                    resource_type: r.resource_type,
                    bytes: r.bytes,
                    width: r.width,
                    height: r.height,
                    created_at: r.created_at,
                };
            });

        if (folderFilter && folderFilter.toLowerCase() !== 'all') {
            resources = resources.filter(
                (r) => r.folder === folderFilter || r.folder.startsWith(`${folderFilter}/`)
            );
        }

        if (search) {
            resources = resources.filter(
                (r) =>
                    String(r.public_id || '').toLowerCase().includes(search) ||
                    String(r.folder || '').toLowerCase().includes(search) ||
                    String(r.format || '').toLowerCase().includes(search)
            );
        }

        if (String(req.query?.includeProfileOwners || '').toLowerCase() === 'true' && resources.length) {
            const urls = resources.map(r => r.secure_url || r.url).filter(Boolean);
            const applications = await ProviderApplication.find({ 'personalDetails.profileImage': { $in: urls } }).select('userId personalDetails.profileImage').lean();
            const users = await User.find({ $or: [ { avatar: { $in: urls } }, { profileImage: { $in: urls } }, { _id: { $in: applications.map(a => a.userId) } } ] }).select('_id username avatar profileImage').lean();
            resources = annotateProfileOwners(resources, users, applications);
        }

        resources.sort((a, b) => {
            const ta = a.created_at ? new Date(a.created_at).getTime() : 0;
            const tb = b.created_at ? new Date(b.created_at).getTime() : 0;
            return tb - ta;
        });

        const folders = Array.from(folderSet).filter(Boolean).sort((a, b) => a.localeCompare(b));

        res.set('Cache-Control', 'no-store');
        res.json({
            success: true,
            resources,
            folders,
            total: resources.length,
            nextCursor: result?.next_cursor || null,
            isFallback,
        });
    } catch (error) {
        console.error('Cloudinary fetch error:', error.message);
        res.status(500).json({ message: 'Failed to fetch cloud media', error: error.message });
    }
};

// @desc    List allowlisted project assets (client/public + published src/assets manifest)
// @route   GET /api/admin/media/project-assets
// @access  Private/Admin
export const getProjectAssets = async (req, res) => {
    try {
        const search = String(req.query?.search || '').trim();
        const folder = String(req.query?.folder || '').trim();
        const recursive = req.query?.recursive === '1' || req.query?.recursive === 'true';
        const refresh = req.query?.refresh === '1' || req.query?.refresh === 'true';
        const payload = getAllowlistedProjectAssets({ search, folder, recursive, refresh });
        res.set('Cache-Control', 'no-store');
        res.json({ success: true, ...payload });
    } catch (error) {
        console.error('getProjectAssets error:', error?.name || 'Error');
        res.status(500).json({ message: 'Failed to load project assets.' });
    }
};

// @desc    Explicitly rescan client/src/assets & client/public and rebuild the project assets manifest
// @route   POST /api/admin/media/project-assets/refresh
// @access  Private/Admin
export const refreshProjectAssets = async (req, res) => {
    try {
        const result = syncProjectAssets();
        const payload = getAllowlistedProjectAssets({
            search: String(req.body?.search || req.query?.search || '').trim(),
            folder: String(req.body?.folder || req.query?.folder || '').trim(),
            recursive: Boolean(req.body?.recursive),
            refresh: false,
        });
        res.set('Cache-Control', 'no-store');
        res.json({
            success: true,
            copiedCount: result.copiedCount,
            reconciledMoves: result.reconciledMoves.length,
            replacedInPlace: result.replacedInPlace.length,
            missingCount: result.missingCount,
            ambiguousCount: result.ambiguousCount,
            ...payload,
        });
    } catch (error) {
        console.error('refreshProjectAssets error:', error?.name || 'Error');
        res.status(500).json({ message: 'Failed to refresh project assets.' });
    }
};

// @desc    Explicitly resolve a missing/ambiguous/replaced managed asset while preserving its stable assetId
// @route   POST /api/admin/media/project-assets/:assetId/resolve
// @access  Private/Admin
export const resolveProjectAsset = async (req, res) => {
    try {
        const assetId = String(req.params.assetId || '').trim();
        const targetUrl = String(req.body?.targetUrl || req.body?.url || '').trim();
        const targetRelPath = String(req.body?.targetRelPath || req.body?.relPath || '').trim();
        const resolved = resolveProjectAssetIssue({
            assetId,
            targetUrl,
            targetRelPath,
        });
        if (!resolved.ok) {
            return res.status(resolved.statusCode || 400).json({ message: resolved.message });
        }
        const payload = getAllowlistedProjectAssets({ refresh: false });
        if (req.io) {
            req.io.emit('projectAssetsUpdated', {
                generatedAt: payload.generatedAt,
                resolvedAssetId: assetId,
                missingCount: payload.issuesSummary?.missingCount || 0,
                ambiguousCount: payload.issuesSummary?.ambiguousCount || 0,
            });
        }
        res.set('Cache-Control', 'no-store');
        return res.json({ success: true, asset: resolved.asset, ...payload });
    } catch (error) {
        console.error('resolveProjectAsset error:', error?.name || 'Error');
        return res.status(500).json({ message: 'Failed to resolve project asset.' });
    }
};

// @desc    Get dashboard analytics (real data)
// @route   GET /api/admin/analytics
// @access  Private/Admin
export const getAnalytics = async (req, res) => {
    try {
        const totalUsers = await User.countDocuments();
        const providers = await User.countDocuments({ role: 'provider' });
        const customers = await User.countDocuments({ role: 'customer' });
        const pendingProviders = await User.countDocuments({
            role: 'provider',
            'providerDetails.isApproved': { $ne: true }
        });
        const pendingApplications = await ProviderApplication.countDocuments({
            isLatestRevision: true,
            status: { $in: ['PENDING_REVIEW', 'UNDER_REVIEW'] },
        });

        const [totalServices, pendingServices, totalShops, pendingShops] = await Promise.all([
            Service.countDocuments({
                businessType: { $ne: 'shop' },
                isDeleted: { $ne: true },
                isApproved: true,
                isActive: true,
            }),
            Service.countDocuments({
                businessType: { $ne: 'shop' },
                isDeleted: { $ne: true },
                isApproved: false,
            }),
            Service.countDocuments({
                businessType: 'shop',
                isDeleted: { $ne: true },
                isApproved: true,
                isActive: true,
            }),
            Service.countDocuments({
                businessType: 'shop',
                isDeleted: { $ne: true },
                $or: [
                    { isApproved: false, moderationStatus: { $ne: 'rejected' } },
                    { 'pendingShopEdit.status': 'pending' },
                ],
            }),
        ]);

        const [totalBookings, archivedBookings, completedBookings, ledgerDues, integrity] = await Promise.all([
            Booking.countDocuments(ACTIVE_BOOKING_FILTER),
            Booking.countDocuments({ isArchived: true }),
            Booking.find({
                ...ACTIVE_BOOKING_FILTER,
                status: { $in: ['completed', 'delivered'] },
                isDemoPayment: { $ne: true },
                recordType: { $ne: 'TEST' },
            })
                .select('totalPrice totalPricePaise paymentStatus billingSnapshot.companyGrossSettlementDuePaise')
                .lean(),
            ProviderLedgerEntry.find({ bucket: { $in: ['COMPANY_DUES', 'SETTLEMENT_PAID'] } })
                .select('bucket direction amountPaise entryType metadata')
                .lean(),
            getAdminDataIntegrityReport(),
        ]);

        // Authoritative commission revenue from immutable ledger when available; active completed bookings fallback otherwise
        const hasLedger = ledgerDues.length > 0;
        const ledgerCompanyDuePaise = ledgerDues.reduce((acc, e) => {
            const amt = Number(e.amountPaise || 0);
            if (e.entryType === 'COMPANY_DUE_ACCRUED') {
                return acc + (e.direction === 'DEBIT' ? amt : -amt);
            }
            if (e.entryType === 'COMPANY_DUE_OFFSET_ONLINE') {
                return acc + (e.direction === 'CREDIT' ? amt : -amt);
            }
            if (
                e.entryType === 'ADMIN_ADJUSTMENT' &&
                (e.metadata?.archiveReversalOf || e.metadata?.bookingDeleteReversalOf)
            ) {
                if (e.bucket === 'COMPANY_DUES' && e.direction === 'CREDIT') return acc - amt;
                if (e.bucket === 'SETTLEMENT_PAID' && e.direction === 'DEBIT') return acc - amt;
            }
            return acc;
        }, 0);
        const snapshotRevenuePaise = completedBookings.reduce((acc, b) => {
            const due = Number(b.billingSnapshot?.companyGrossSettlementDuePaise);
            return acc + (Number.isFinite(due) && due >= 0 ? due : 0);
        }, 0);
        const totalRevenue = hasLedger
            ? Math.max(0, ledgerCompanyDuePaise) / 100
            : snapshotRevenuePaise / 100;

        // Recent bookings (last 5 active, non-archived)
        const recentBookings = await Booking.find(ACTIVE_BOOKING_FILTER)
            .sort({ createdAt: -1 })
            .limit(5)
            .populate('user', 'name avatar')
            .populate('service', 'title price');

        // Map 'user' => 'customer' for the frontend
        const mappedBookings = recentBookings.map(b => ({
            _id: b._id,
            customer: b.user,
            service: b.service,
            totalPrice: b.totalPrice,
            status: b.status,
            createdAt: b.createdAt,
        }));

        res.json({
            users: { totalUsers, providers, customers, pendingProviders },
            providerApplications: { pending: pendingApplications },
            services: { totalServices, pendingServices },
            shops: { totalShops, pendingShops },
            bookings: { totalBookings, archivedBookings, recentBookings: mappedBookings },
            revenue: totalRevenue,
            revenueSource: hasLedger ? 'ledger' : 'active_bookings',
            integrity,
        });
    } catch (error) {
        console.error('Analytics error:', error);
        res.status(500).json({ message: error.message });
    }
};

// @desc    Get ALL services (for admin — includes unapproved)
// @route   GET /api/admin/services
// @access  Private/Admin
export const getAdminServices = async (req, res) => {
    try {
        const { status, businessType } = req.query; // status: 'pending' | 'approved' | 'rejected' | 'all'
        const conditions = [{ isDeleted: { $ne: true } }];

        if (businessType === 'shop') {
            conditions.push({ businessType: 'shop' });
        } else if (businessType === 'service') {
            conditions.push({ businessType: { $ne: 'shop' } });
        }

        if (status === 'pending') {
            if (businessType === 'shop') {
                conditions.push({
                    $or: [
                        { isApproved: false, moderationStatus: { $ne: 'rejected' } },
                        { 'pendingShopEdit.status': 'pending' },
                    ],
                });
            } else if (businessType === 'service') {
                conditions.push({ isApproved: false });
            } else {
                conditions.push({
                    $or: [{ isApproved: false }, { 'pendingShopEdit.status': 'pending' }],
                });
            }
        } else if (status === 'approved') {
            conditions.push({ isApproved: true });
        } else if (status === 'rejected') {
            conditions.push({ moderationStatus: 'rejected' });
        }

        const filter = conditions.length === 1 ? conditions[0] : { $and: conditions };
        const sort = businessType === 'shop' ? { updatedAt: -1, createdAt: -1 } : { createdAt: -1 };

        const services = await Service.find(filter)
            .populate('provider', 'name email avatar')
            .populate('categoryId', 'name slug isActive')
            .sort(sort);

        res.json(services);
    } catch (error) {
        console.error('getAdminServices error:', error);
        res.status(500).json({ message: error.message });
    }
};

// @desc    Approve a service gig
// @route   PUT /api/admin/services/:id/approve
// @access  Private/Admin
export const approveService = async (req, res) => {
    try {
        const service = await Service.findById(req.params.serviceId);
        if (!service || service.isDeleted === true) {
            return res.status(404).json({ message: 'Service not found' });
        }

        service.isApproved = true;
        service.isActive = true;
        service.moderationStatus = 'approved';
        service.rejectionReason = '';
        await service.save();

        res.json({ message: 'Service approved successfully', service });
    } catch (error) {
        console.error('approveService error:', error);
        res.status(500).json({ message: error.message });
    }
};

// @desc    Reject / Unapprove a service gig
// @route   PUT /api/admin/services/:id/reject
// @access  Private/Admin
export const rejectService = async (req, res) => {
    try {
        const service = await Service.findById(req.params.serviceId);
        if (!service || service.isDeleted === true) {
            return res.status(404).json({ message: 'Service not found' });
        }

        service.isApproved = false;
        service.isActive = false;
        service.moderationStatus = 'rejected';
        service.rejectionReason = String(req.body?.reason || '').trim().slice(0, 300);
        await service.save();

        res.json({ message: 'Service rejected successfully', service });
    } catch (error) {
        console.error('rejectService error:', error);
        res.status(500).json({ message: error.message });
    }
};

// @desc    Delete a service (admin)
// @route   DELETE /api/admin/services/:id
// @access  Private/Admin
export const deleteAdminService = async (req, res) => {
    try {
        const service = await Service.findById(req.params.serviceId);
        if (!service || service.isDeleted === true) {
            return res.status(404).json({ message: 'Service not found' });
        }

        // Preserve shop moderation history via soft delete and cancel any pending revision
        if (service.businessType === 'shop') {
            service.isDeleted = true;
            service.deletedAt = new Date();
            service.deletedBy = req.user._id;
            service.isActive = false;
            service.isApproved = false;
            service.pendingShopEdit = {
                status: 'none',
                revision: Number(service.pendingShopEdit?.revision || 0),
                submittedAt: null,
                reviewedAt: new Date(),
                rejectionReason: '',
                data: null,
            };
            await service.save();
            return res.json({ message: 'Shop deleted', softDeleted: true });
        }

        const bookingCount = await Booking.countDocuments({
            $or: [{ service: service._id }, { 'items.service': service._id }],
        });
        if (bookingCount > 0) {
            return res.status(409).json({
                code: 'SERVICE_REFERENCED_BY_BOOKINGS',
                message: `Cannot delete "${service.title}" because ${bookingCount} booking(s) reference it. Disable or reject it instead to preserve historical records.`,
            });
        }

        await service.deleteOne();
        res.json({ message: 'Service deleted' });
    } catch (error) {
        console.error('deleteAdminService error:', error);
        res.status(500).json({ message: error.message });
    }
};

// @desc    Get ALL users (for admin)
// @route   GET /api/admin/users
// @access  Private/Admin
export const getAllUsers = async (req, res) => {
    try {
        const users = await User.find({}).select('-password -otp -otpExpiry -otpAttempts').sort({ createdAt: -1 });
        res.json(users);
    } catch (error) {
        console.error('getAllUsers error:', error);
        res.status(500).json({ message: error.message });
    }
};

// @desc    Update a user's role
// @route   PUT /api/admin/users/:userId/role
// @access  Private/Admin
export const updateUserRole = async (req, res) => {
    try {
        const allowedRoles = ['customer', 'provider', 'admin'];
        const { role } = req.body;
        if (!allowedRoles.includes(role)) {
            return res.status(400).json({ message: `Invalid role. Allowed: ${allowedRoles.join(', ')}` });
        }

        const user = await User.findById(req.params.userId);
        if (!user) return res.status(404).json({ message: 'User not found' });

        user.role = role;
        // If changing from provider to customer, disable provider approval, reset activeMode, and revoke provider push alerts
        if (role === 'customer') {
            user.activeMode = 'customer';
            if (user.providerDetails) {
                user.providerDetails.isApproved = false;
            }
            await detachUserSubscriptions({ userId: user._id, appType: 'PROVIDER' });
        }
        
        await user.save();
        res.json({ message: `Role updated to ${role}`, user });
    } catch (error) {
        console.error('updateUserRole error:', error);
        res.status(500).json({ message: error.message });
    }
};

// @desc    Toggle user ban status
// @route   PUT /api/admin/users/:userId/ban
// @access  Private/Admin
export const toggleUserBan = async (req, res) => {
    try {
        const user = await User.findById(req.params.userId);
        if (!user) return res.status(404).json({ message: 'User not found' });

        user.isBanned = !user.isBanned;
        await user.save();
        if (user.isBanned) {
            await detachUserSubscriptions({ userId: user._id });
        }
        res.json({ message: user.isBanned ? 'User banned' : 'User unbanned', user });
    } catch (error) {
        console.error('toggleUserBan error:', error);
        res.status(500).json({ message: error.message });
    }
};

// @desc    Create new user (Admin only)
// @route   POST /api/admin/users
// @access  Private/Admin
export const createNewUser = async (req, res) => {
    try {
        const { name, email, password, role, phone } = req.body;
        const phoneRaw = String(phone ?? '').trim();
        let normalizedPhone = '';
        if (phoneRaw) {
            const digits = normalizeIndianPhone(phoneRaw);
            if (!/^\d{10}$/.test(digits)) {
                return res.status(400).json({ message: 'Phone number must be exactly 10 digits.' });
            }
            normalizedPhone = formatIndianPhoneE164(digits) || `+91${digits}`;
        }

        const userExists = await User.findOne({ email });
        if (userExists) {
            return res.status(400).json({ message: 'User already exists' });
        }

        const user = await User.create({
            name,
            email,
            password,
            role: role || 'customer',
            phone: normalizedPhone,
        });

        if (user) {
            res.status(201).json({
                _id: user._id,
                name: user.name,
                email: user.email,
                role: user.role,
                phone: user.phone
            });
        } else {
            res.status(400).json({ message: 'Invalid user data' });
        }
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Get all withdrawals (filtered by ledgerMode; LIVE default)
// @route   GET /api/admin/withdrawals
// @access  Private/Admin
export const getWithdrawals = async (req, res) => {
    try {
        const rawMode = String(req.query.mode || 'LIVE').trim().toUpperCase();
        const statusFilter = String(req.query.status || 'ALL').trim().toLowerCase();
        const search = String(req.query.search || '').trim();
        const userId = String(req.query.userId || '').trim();
        const envelope = String(req.query.envelope || '').toLowerCase() === 'true';
        const includeDeleted = String(req.query.includeDeleted || '').toLowerCase() === 'true';

        const modeFilter =
            rawMode === 'ALL'
                ? {}
                : ledgerModeFilter(normalizeLedgerMode(rawMode));

        const baseFilter = {
            ...modeFilter,
            ...(includeDeleted ? {} : { isDeleted: { $ne: true } }),
        };
        if (userId && mongoose.Types.ObjectId.isValid(userId)) {
            baseFilter.$and = [
                ...(baseFilter.$and || []),
                { $or: [{ user: userId }, { providerId: userId }] },
            ];
        }

        const allInMode = await Withdrawal.find(baseFilter)
            .populate('user', 'name fullName email phone avatar')
            .populate('providerId', 'name fullName email phone avatar')
            .populate('processedBy', 'name fullName email')
            .sort({ createdAt: -1 })
            .lean();

        const counts = {
            all: allInMode.length,
            pending: 0,
            approved: 0,
            processing: 0,
            paid: 0,
            rejected: 0,
            cancelled: 0,
        };
        for (const w of allInMode) {
            const st = String(w.status || 'pending').toLowerCase();
            if (st === 'successful' || st === 'paid') counts.paid += 1;
            else if (st in counts) counts[st] += 1;
        }

        const q = search.toLowerCase();
        const filtered = allInMode.filter((w) => {
            const st = String(w.status || 'pending').toLowerCase();
            if (statusFilter && statusFilter !== 'all') {
                if (statusFilter === 'paid') {
                    if (st !== 'paid' && st !== 'successful') return false;
                } else if (statusFilter === 'reversed' || statusFilter === 'cancelled') {
                    if (st !== 'cancelled') return false;
                } else if (st !== statusFilter) {
                    return false;
                }
            }
            if (q) {
                const hay = [
                    String(w._id),
                    w.user?.fullName,
                    w.user?.name,
                    w.user?.email,
                    w.providerId?.fullName,
                    w.providerId?.name,
                    w.providerId?.email,
                    w.method,
                    w.details,
                    w.referenceId,
                    w.transactionReference,
                    w.rejectionReason,
                ]
                    .filter(Boolean)
                    .join(' ')
                    .toLowerCase();
                if (!hay.includes(q)) return false;
            }
            return true;
        });

        res.set('Cache-Control', 'no-store');
        if (envelope) {
            return res.json({
                ledgerMode: rawMode === 'ALL' ? 'ALL' : normalizeLedgerMode(rawMode),
                counts,
                withdrawals: filtered,
            });
        }
        return res.json(filtered);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Update withdrawal status atomically with strict lifecycle transitions
// @route   PUT /api/admin/withdrawals/:id
// @access  Private/Admin
export const updateWithdrawalStatus = async (req, res) => {
    try {
        const allowedStatuses = ['approved', 'processing', 'paid', 'successful', 'rejected', 'cancelled'];
        const nextStatus = String(req.body?.status || '').trim().toLowerCase();
        if (!nextStatus || !allowedStatuses.includes(nextStatus)) {
            return res.status(400).json({
                message: `Invalid status. Allowed: ${allowedStatuses.join(', ')}`,
            });
        }

        const result = await transitionWithdrawalStatus({
            withdrawalId: req.params.id,
            nextStatus,
            transactionReference:
                typeof req.body?.transactionReference === 'string'
                    ? req.body.transactionReference.trim()
                    : '',
            rejectionReason:
                typeof req.body?.rejectionReason === 'string'
                    ? req.body.rejectionReason.trim()
                    : '',
            actorId: req.user._id,
            actorRole: req.user.role || 'admin',
            io: req.io,
        });

        res.json(result.withdrawal);
    } catch (error) {
        res.status(error.statusCode || 500).json({
            code: error.code,
            message: error.message,
        });
    }
};

// @desc    Delete a pending/rejected withdrawal request (never paid/processing payouts)
// @route   DELETE /api/admin/withdrawals/:id
// @access  Private/Admin
export const deleteWithdrawal = async (req, res) => {
    const session = await mongoose.startSession();
    try {
        let deleted = null;
        await session.withTransaction(async () => {
            const withdrawal = await Withdrawal.findById(req.params.id).session(session);
            if (!withdrawal) {
                const err = new Error('Withdrawal request not found');
                err.statusCode = 404;
                throw err;
            }
            if (['approved', 'processing', 'paid', 'successful'].includes(withdrawal.status)) {
                const err = new Error(
                    `Cannot delete a withdrawal in "${withdrawal.status}" status. Accounting payout records must remain auditable.`
                );
                err.statusCode = 409;
                err.code = 'WITHDRAWAL_NOT_DELETABLE';
                throw err;
            }
            if (withdrawal.status === 'pending') {
                await recordWithdrawalLedgerEvent({
                    withdrawal,
                    eventType: 'WITHDRAWAL_REVERSED',
                    actorId: req.user._id,
                    session,
                });
            }
            await withdrawal.deleteOne({ session });
            deleted = withdrawal;
        });
        if (req.io && deleted) {
            const pId = String(deleted.user || deleted.providerId || '');
            if (pId) {
                req.io.to(pId).emit('settlementUpdated', { providerId: pId });
            }
        }
        res.json({ message: 'Withdrawal request deleted successfully', id: String(deleted?._id || '') });
    } catch (error) {
        console.error('deleteWithdrawal error:', error.message);
        res.status(error.statusCode || 500).json({ code: error.code, message: error.message });
    } finally {
        await session.endSession();
    }
};

// @desc    Get user full details including offerings, legacy gigs, reviews, and bookings
// @route   GET /api/admin/users/:userId/full-details
// @access  Private/Admin
export const getUserFullDetails = async (req, res) => {
    try {
        const userId = req.params.userId || req.params.id;
        const user = await User.findById(userId).select('-password');
        if (!user) return res.status(404).json({ message: 'User not found' });

        // Fetch modern provider offerings (hourly/catalog), legacy gigs, latest onboarding application, bookings, reviews & withdrawals
        const [offeringsRaw, legacyGigs, latestApplication, bookings, reviews, withdrawals] = await Promise.all([
            ProviderOffering.find({ providerId: user._id })
                .populate('categoryId', 'name slug image')
                .populate('serviceGroupId', 'title images description category')
                .sort({ createdAt: -1 }),
            Service.find({ provider: user._id }).sort({ createdAt: -1 }),
            ProviderApplication.findOne({ userId: user._id, isLatestRevision: true })
                .sort({ updatedAt: -1 })
                .select('applicationNumber status selectedOfferings categoryConsultations professionalDetails.title serviceLocations')
                .lean(),
            Booking.find({
                $or: [{ user: user._id }, { customerId: user._id }, { provider: user._id }],
            })
                .populate('service', 'title images price')
                .populate('user', 'name email avatar')
                .populate('provider', 'name email avatar')
                .sort({ createdAt: -1 }),
            Review.find({
                $or: [
                    { provider: user._id },
                    { providerId: user._id },
                    { user: user._id },
                    { customerId: user._id },
                ],
            })
                .populate('user', 'name avatar')
                .populate('provider', 'name avatar')
                .populate('service', 'title')
                .sort({ createdAt: -1 }),
            Withdrawal.find({ user: user._id }).sort({ createdAt: -1 }),
        ]);

        const normalizedOfferings = offeringsRaw.map((off) => {
            const cat = off.categoryId && typeof off.categoryId === 'object' ? off.categoryId : null;
            const grp = off.serviceGroupId && typeof off.serviceGroupId === 'object' ? off.serviceGroupId : null;
            const images = Array.isArray(off.portfolioImages) && off.portfolioImages.length > 0
                ? off.portfolioImages
                : Array.isArray(grp?.images) && grp.images.length > 0
                    ? grp.images
                    : cat?.image
                        ? [cat.image]
                        : [];
            return {
                _id: off._id,
                source: 'offering',
                title: off.title || grp?.title || 'Service offering',
                serviceGroupTitle: grp?.title || '',
                category: cat?.name || grp?.category || '',
                description: off.description || grp?.description || '',
                images,
                hourlyRateInPaise: Number(off.hourlyRateInPaise || 0),
                price: Number(off.hourlyRateInPaise || 0) / 100,
                isHourly: true,
                minimumBookingMinutes: off.minimumBookingMinutes || 60,
                maximumBookingMinutes: off.maximumBookingMinutes || 480,
                supportedLocations: Array.isArray(off.supportedLocations) ? off.supportedLocations : [],
                isApproved: Boolean(user.providerDetails?.isApproved) && !off.isModeratedHidden,
                isActive: Boolean(off.isActive) && !off.isModeratedHidden,
                isModeratedHidden: Boolean(off.isModeratedHidden),
                createdAt: off.createdAt,
            };
        });

        const normalizedLegacy = legacyGigs.map((g) => ({
            ...g.toObject(),
            source: 'legacy',
            isHourly: false,
        }));

        const gigs = [...normalizedOfferings, ...normalizedLegacy];

        // Resolve provider's selected catalog services for fallback / overview context
        let selectedCatalogServices = [];
        const selectedIds = Array.isArray(user.providerDetails?.selectedServices)
            ? user.providerDetails.selectedServices
            : [];
        const selectedCatIds = Array.isArray(user.providerDetails?.selectedCategoryIds)
            ? user.providerDetails.selectedCategoryIds
            : [];
        if (user.role === 'provider' && (selectedIds.length > 0 || selectedCatIds.length > 0)) {
            const [catDocs, svcDocs] = await Promise.all([
                selectedCatIds.length > 0
                    ? Category.find({ _id: { $in: selectedCatIds } }).select('name slug image').lean()
                    : [],
                selectedIds.length > 0
                    ? Service.find({ _id: { $in: selectedIds } }).select('title category description images isActive isApproved').lean()
                    : [],
            ]);
            const catByName = new Map(catDocs.map((c) => [String(c.name || '').toLowerCase(), c]));
            selectedCatalogServices = svcDocs.map((s) => ({
                _id: s._id,
                title: s.title,
                category: s.category || catByName.get(String(s.category || '').toLowerCase())?.name || '',
                description: s.description || '',
                images: Array.isArray(s.images) ? s.images : [],
                isActive: s.isActive !== false,
                isApproved: s.isApproved !== false,
            }));
        }

        let selectedOfferings = Array.isArray(latestApplication?.selectedOfferings)
            ? latestApplication.selectedOfferings
            : [];

        // Hydrate selectedOfferings from ProviderOffering / providerDetails.selectedOptions when no application exists
        if (user.role === 'provider' && selectedOfferings.length === 0) {
            const rawOpts = Array.isArray(user.providerDetails?.selectedOptions)
                ? user.providerDetails.selectedOptions
                : [];
            const refSrvIds = Array.from(
                new Set(
                    [
                        ...rawOpts.map((o) => String(o?.service || '')),
                        ...normalizedOfferings.map((o) => String(o?.serviceGroupId || '')),
                    ].filter((sid) => /^[a-f0-9]{24}$/i.test(sid))
                )
            );
            const refCatIds = Array.from(
                new Set(
                    [
                        ...selectedCatIds.map(String),
                        ...normalizedOfferings.map((o) => String(o?.categoryId?._id || o?.categoryId || '')),
                    ].filter((cid) => /^[a-f0-9]{24}$/i.test(cid))
                )
            );
            if (refSrvIds.length > 0) {
                const [hydCats, hydSrvs] = await Promise.all([
                    refCatIds.length > 0
                        ? Category.find({ _id: { $in: refCatIds } }).select('name slug image').lean()
                        : Category.find({}).select('name slug image').lean(),
                    Service.find({ _id: { $in: refSrvIds } })
                        .select('title category categoryId price priceInPaise basePricePaise subServices variants images')
                        .lean(),
                ]);
                const hCatById = new Map(hydCats.map((c) => [String(c._id), c]));
                const hCatBySlug = new Map(hydCats.map((c) => [String(c.slug || '').toLowerCase(), c]));
                const hSrvById = new Map(hydSrvs.map((s) => [String(s._id), s]));
                const offByKey = new Map();
                for (const po of normalizedOfferings) {
                    const key = `${String(po.serviceGroupId || '')}::${String(po.subServiceId || '')}::${String(po.variantId || 'base')}`;
                    offByKey.set(key, po);
                }

                const hydrated = [];
                const seenH = new Set();
                const pushFromRef = ({ srvId, subId = '', varId = 'base', po = null }) => {
                    const srv = hSrvById.get(String(srvId));
                    if (!srv) return;
                    const cat =
                        hCatById.get(String(srv.categoryId || '')) ||
                        hCatBySlug.get(String(srv.category || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')) ||
                        null;
                    let subTitle = '';
                    let varTitle = '';
                    let fixedPaise = Number(srv.priceInPaise || srv.basePricePaise || 0) || Math.round(Number(srv.price || 0) * 100);
                    let resolvedSubId = String(subId || '').trim();
                    let resolvedVarId = String(varId || 'base').trim() || 'base';
                    const subs = Array.isArray(srv.subServices) ? srv.subServices : [];
                    if (resolvedSubId && subs.length > 0) {
                        const sub = subs.find((s) => String(s._id || '') === resolvedSubId || String(s.slug || '') === resolvedSubId);
                        if (sub) {
                            subTitle = sub.title || '';
                            fixedPaise = Number(sub.priceInPaise || 0) || Math.round(Number(sub.price || 0) * 100);
                            const vMatch = resolvedVarId !== 'base'
                                ? (sub.variants || []).find((v) => String(v._id || '') === resolvedVarId || String(v.slug || '') === resolvedVarId)
                                : null;
                            if (vMatch) {
                                varTitle = vMatch.title || vMatch.name || '';
                                fixedPaise = Number(vMatch.priceInPaise || 0) || Math.round(Number(vMatch.price || 0) * 100);
                            }
                        }
                    } else if (resolvedVarId !== 'base' && subs.length > 0) {
                        const parts = resolvedVarId.includes('::') ? resolvedVarId.split('::') : [resolvedVarId, ''];
                        const sub = subs.find((s) => String(s._id || '') === parts[0] || String(s.slug || '') === parts[0]);
                        if (sub) {
                            resolvedSubId = String(sub._id || sub.slug || '');
                            subTitle = sub.title || '';
                            if (parts[1]) {
                                const vMatch = (sub.variants || []).find((v) => String(v._id || '') === parts[1] || String(v.slug || '') === parts[1]);
                                if (vMatch) {
                                    resolvedVarId = String(vMatch._id || vMatch.slug || '');
                                    varTitle = vMatch.title || vMatch.name || '';
                                    fixedPaise = Number(vMatch.priceInPaise || 0) || Math.round(Number(vMatch.price || 0) * 100);
                                }
                            } else {
                                resolvedVarId = 'base';
                                fixedPaise = Number(sub.priceInPaise || 0) || Math.round(Number(sub.price || 0) * 100);
                            }
                        }
                    }
                    const key = `${String(srv._id)}::${resolvedSubId}::${resolvedVarId}`;
                    if (seenH.has(key)) return;
                    seenH.add(key);
                    const matchedPo = po || offByKey.get(key) || null;
                    const hourlyPaise = Number(matchedPo?.hourlyRateInPaise || 0);
                    hydrated.push({
                        categoryId: cat?._id || srv.categoryId || null,
                        categorySlug: cat?.slug || '',
                        categoryName: cat?.name || srv.category || '',
                        serviceGroupId: srv._id,
                        serviceGroupTitle: srv.title || '',
                        subServiceId: resolvedSubId,
                        subServiceTitle: subTitle,
                        variantId: resolvedVarId,
                        variantTitle: varTitle,
                        bookingMode: hourlyPaise > 0 ? 'BOTH' : 'FIXED_PRICE',
                        fixedPriceInPaise: fixedPaise,
                        proposedFixedPriceInPaise: fixedPaise,
                        hourlyRateInPaise: hourlyPaise,
                        localityIds: [],
                        qualificationStatus: user.providerDetails?.isApproved ? 'verified' : 'pending',
                    });
                };
                for (const opt of rawOpts) {
                    pushFromRef({
                        srvId: opt?.service,
                        subId: opt?.subServiceId || '',
                        varId: opt?.variantId || 'base',
                    });
                }
                for (const po of normalizedOfferings) {
                    if (po.isActive === false) continue;
                    pushFromRef({
                        srvId: po.serviceGroupId,
                        subId: po.subServiceId || '',
                        varId: po.variantId || 'base',
                        po,
                    });
                }
                selectedOfferings = hydrated;
            }
        }

        const categoryConsultations =
            Array.isArray(user.providerDetails?.categoryConsultations) &&
            user.providerDetails.categoryConsultations.length > 0
                ? user.providerDetails.categoryConsultations
                : Array.isArray(latestApplication?.categoryConsultations)
                    ? latestApplication.categoryConsultations
                    : [];

        const serviceLocations =
            Array.isArray(user.providerDetails?.serviceLocations) &&
            user.providerDetails.serviceLocations.length > 0
                ? user.providerDetails.serviceLocations
                : Array.isArray(latestApplication?.serviceLocations)
                    ? latestApplication.serviceLocations
                    : [];

        res.json({
            user,
            gigs,
            selectedCatalogServices,
            selectedOfferings,
            categoryConsultations,
            serviceLocations,
            professionInfo: {
                approvedProfessionIds: Array.isArray(user.providerDetails?.approvedProfessionIds)
                    ? user.providerDetails.approvedProfessionIds.map(String)
                    : [],
                pendingProfessionIds: Array.isArray(user.providerDetails?.pendingProfessionIds)
                    ? user.providerDetails.pendingProfessionIds.map(String)
                    : [],
                approvedSkills: Array.isArray(user.providerDetails?.approvedSkills)
                    ? user.providerDetails.approvedSkills
                    : [],
                pendingSkills: Array.isArray(user.providerDetails?.pendingSkills)
                    ? user.providerDetails.pendingSkills
                    : [],
                professionReviewStatus: user.providerDetails?.professionReviewStatus || 'none',
                professionReviewNote: user.providerDetails?.professionReviewNote || '',
            },
            applicationSummary: latestApplication
                ? {
                      _id: latestApplication._id,
                      applicationNumber: latestApplication.applicationNumber,
                      status: latestApplication.status,
                  }
                : null,
            bookings,
            reviews,
            withdrawals,
        });
    } catch (error) {
        console.error('getUserFullDetails error:', error);
        res.status(500).json({ message: error.message });
    }
};

// @desc    Delete media from Cloudinary
// @route   DELETE /api/admin/media/:publicId
// @access  Private/Admin
export const deleteMedia = async (req, res) => {
    try {
        const { publicId } = req.query;
        
        if (!publicId) {
            return res.status(400).json({ message: "Public ID is required" });
        }
        
        cloudinary.config({
            cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
            api_key: process.env.CLOUDINARY_API_KEY,
            api_secret: process.env.CLOUDINARY_API_SECRET
        });

        const result = await cloudinary.uploader.destroy(publicId);

        if (result.result === 'ok') {
            res.json({ success: true, message: "Media deleted successfully" });
        } else {
            res.status(400).json({ success: false, message: "Failed to delete media", result });
        }
    } catch (error) {
        console.error("Cloudinary delete error:", error);
        res.status(500).json({ message: "Failed to delete media", error: error.message });
    }
};

// @desc    Admin: Update a provider's selected category, services, variants, pricing & consultation
// @route   PUT /api/admin/users/:userId/provider-services
// @access  Private/Admin
export const updateAdminProviderServices = async (req, res) => {
    try {
        const userId = req.params.userId || req.params.id;
        if (!isValidObjectId(userId)) {
            return res.status(400).json({ message: 'Invalid user ID.' });
        }

        const user = await User.findById(userId);
        if (!user) return res.status(404).json({ message: 'User not found.' });
        if (user.role !== 'provider') {
            return res.status(400).json({ message: 'Only provider accounts can have managed services.' });
        }

        const rawOfferings = Array.isArray(req.body?.selectedOfferings) ? req.body.selectedOfferings : [];
        const rawConsultations = Array.isArray(req.body?.categoryConsultations)
            ? req.body.categoryConsultations
            : [];

        const [categories, services, latestApp] = await Promise.all([
            Category.find({ isActive: { $ne: false } }).sort({ displayOrder: 1, name: 1 }).lean(),
            Service.find({ isActive: { $ne: false }, isApproved: { $ne: false } })
                .sort({ displayOrder: 1, title: 1 })
                .lean(),
            ProviderApplication.findOne({ userId: user._id, isLatestRevision: true }).sort({ updatedAt: -1 }),
        ]);

        const serviceLocations =
            Array.isArray(user.providerDetails?.serviceLocations) && user.providerDetails.serviceLocations.length > 0
                ? user.providerDetails.serviceLocations
                : Array.isArray(latestApp?.serviceLocations)
                    ? latestApp.serviceLocations
                    : [];
        const allowedLocalityIds = serviceLocations.map((l) => l.localityId).filter(Boolean);

        let validatedOfferings = [];
        if (rawOfferings.length > 0) {
            const offCheck = validateAndPriceOfferings(rawOfferings, {
                categories,
                services,
                allowedLocalityIds: allowedLocalityIds.length > 0 ? allowedLocalityIds : null,
            });
            if (!offCheck.valid) {
                return res.status(400).json({
                    code: offCheck.code || 'INVALID_OFFERING',
                    message: offCheck.error,
                });
            }
            validatedOfferings = offCheck.offerings.map((o) => ({
                ...o,
                qualificationStatus: user.providerDetails?.isApproved ? 'verified' : o.qualificationStatus,
            }));
        }

        const activeProfsForConsult = await ProviderProfession.find({ isActive: true }).select('_id name').lean();
        const activeProfSetForConsult = new Set(activeProfsForConsult.map((p) => String(p._id)));
        const profNameByIdForConsult = new Map(activeProfsForConsult.map((p) => [String(p._id), p.name]));
        const catEligibleProfMap = buildCategoryEligibleProfessionMap(services, activeProfSetForConsult);
        const approvedProfSetForConsult = new Set(
            Array.isArray(user.providerDetails?.approvedProfessionIds)
                ? user.providerDetails.approvedProfessionIds.map(String)
                : []
        );
        const consultCheck = validateCategoryConsultations(rawConsultations, {
            categories,
            allowedCategoryId: null,
            activeProfessionIds: activeProfSetForConsult,
            providerApprovedProfessionIds: approvedProfSetForConsult,
            categoryEligibleProfessionIdsByCatId: catEligibleProfMap,
            professionNameById: profNameByIdForConsult,
            requireProfession: false,
        });
        if (!consultCheck.valid) {
            return res.status(400).json({
                code: consultCheck.code || 'INVALID_CONSULTATION',
                message: consultCheck.error,
            });
        }
        const validatedConsultations = consultCheck.consultations;

        const categorySlugs = Array.from(
            new Set(
                [
                    ...validatedOfferings.map((o) => o.categorySlug),
                    ...validatedConsultations.map((c) => c.categorySlug),
                ].filter(Boolean)
            )
        );
        const categoryIds = Array.from(
            new Set(
                [
                    ...validatedOfferings.map((o) => String(o.categoryId || '')),
                    ...validatedConsultations.map((c) => String(c.categoryId || '')),
                ].filter((cid) => /^[a-f0-9]{24}$/i.test(cid))
            )
        );
        const serviceIds = Array.from(
            new Set(validatedOfferings.map((o) => String(o.serviceGroupId)).filter(Boolean))
        );
        const optionsList = validatedOfferings.map((off) => ({
            service: off.serviceGroupId,
            subServiceId: String(off.subServiceId || ''),
            variantId: String(off.variantId || 'base'),
            variantName:
                [off.subServiceTitle, off.variantTitle].filter(Boolean).join(' — ') ||
                off.serviceGroupTitle,
        }));
        const enabledModesSet = new Set();
        for (const off of validatedOfferings) {
            if (off.bookingMode === 'FIXED_PRICE' || off.bookingMode === 'BOTH') enabledModesSet.add('FIXED_PRICE');
            if (off.bookingMode === 'HOURLY_PROVIDER' || off.bookingMode === 'BOTH') enabledModesSet.add('HOURLY_PROVIDER');
        }

        const existingPd = user.providerDetails?.toObject
            ? user.providerDetails.toObject()
            : { ...(user.providerDetails || {}) };

        user.providerDetails = {
            ...existingPd,
            selectedCategories: categorySlugs,
            selectedCategoryIds: categoryIds,
            selectedServices: serviceIds,
            selectedOptions: optionsList,
            categoryConsultations: validatedConsultations,
            enabledBookingModes: Array.from(enabledModesSet),
        };
        user.markModified('providerDetails');

        const saveTasks = [user.save()];

        if (latestApp) {
            latestApp.selectedOfferings = validatedOfferings;
            latestApp.categoryConsultations = validatedConsultations;
            if (latestApp.status === 'APPROVED' && latestApp.approvedSnapshot) {
                latestApp.approvedSnapshot.selectedOfferings = validatedOfferings;
                latestApp.approvedSnapshot.categoryConsultations = validatedConsultations;
                latestApp.markModified('approvedSnapshot');
            }
            latestApp.auditLog.push({
                action: 'ADMIN_UPDATED_SERVICES',
                actorId: req.user._id,
                actorRole: 'admin',
                note: `Updated provider services (${validatedOfferings.length} offerings, ${validatedConsultations.length} consultation).`,
            });
            saveTasks.push(latestApp.save());
        }

        await Promise.all(saveTasks);

        // Sync ProviderOffering collection: upsert active hourly/both offerings and deactivate removed ones
        const pincodes = Array.isArray(existingPd.supportedPincodes) && existingPd.supportedPincodes.length > 0
            ? existingPd.supportedPincodes
            : serviceLocations.map((l) => l.pincode).filter(Boolean);
        const hourlyOfferings = validatedOfferings.filter(
            (o) => (o.bookingMode === 'HOURLY_PROVIDER' || o.bookingMode === 'BOTH') && Number(o.hourlyRateInPaise || 0) > 0
        );
        const activeKeys = new Set();
        for (const off of hourlyOfferings) {
            const key = `${String(off.categoryId)}::${String(off.serviceGroupId)}::${String(off.subServiceId || '')}::${String(off.variantId || 'base')}`;
            activeKeys.add(key);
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
                        title:
                            [off.subServiceTitle, off.variantTitle].filter(Boolean).join(' — ') ||
                            off.serviceGroupTitle,
                        description: existingPd.about || '',
                        hourlyRateInPaise: off.hourlyRateInPaise,
                        supportedLocations: [DEFAULT_LAUNCH_CITY.city, ...pincodes],
                        isActive: true,
                        isModeratedHidden: false,
                    },
                },
                { upsert: true, new: true }
            );
        }

        const existingOfferingDocs = await ProviderOffering.find({ providerId: user._id, isActive: true })
            .select('_id categoryId serviceGroupId subServiceId variantId')
            .lean();
        const staleIds = existingOfferingDocs
            .filter((po) => {
                const key = `${String(po.categoryId || '')}::${String(po.serviceGroupId || '')}::${String(po.subServiceId || '')}::${String(po.variantId || 'base')}`;
                return !activeKeys.has(key);
            })
            .map((po) => po._id);
        if (staleIds.length > 0) {
            await ProviderOffering.updateMany({ _id: { $in: staleIds } }, { $set: { isActive: false } });
        }

        return res.json({
            message: 'Provider services and consultation updated.',
            selectedOfferings: validatedOfferings,
            categoryConsultations: validatedConsultations,
        });
    } catch (error) {
        console.error('updateAdminProviderServices error:', error);
        return res.status(500).json({ message: error.message || 'Could not update provider services.' });
    }
};

