import Service from '../models/Service.js';
import ServiceDetail from '../models/ServiceDetail.js';
import Review from '../models/Review.js';
import User from '../models/User.js';
import ProviderOffering from '../models/ProviderOffering.js';
import { buildServiceGroupNode, slugifyCategory } from '../utils/catalogHelpers.js';
import {
    buildCoverBanner,
    buildDetailGallery,
    buildPublicDetailSections,
    getDefaultDetailConfig,
    normalizeBannerSlides,
    normalizeSubServiceKey,
    validateServiceDetailInput,
} from '../utils/serviceDetailHelpers.js';
import { isValidObjectId } from '../utils/security.js';
import { DEFAULT_LAUNCH_CITY } from '../config/launchCities.js';

const resolveItemFromService = (service, rawSubServiceId, { includeInactive = false } = {}) => {
    const city = DEFAULT_LAUNCH_CITY.city;
    const group = buildServiceGroupNode(service, { city, includeInactive });
    if (!group) return { group: null, item: null };

    const targetKey = normalizeSubServiceKey(rawSubServiceId);
    const matched = group.subServices.find(
        (sub) =>
            String(sub.subServiceId) === targetKey ||
            (targetKey !== 'base' && sub.slug === slugifyCategory(targetKey))
    );

    if (matched) {
        return { group, item: matched };
    }

    return { group, item: null };
};

const fetchEligibleVerifiedProviders = async (service, categoryId, limit = 6) => {
    const serviceIdStr = String(service._id);
    const categoryObjId = categoryId && isValidObjectId(String(categoryId)) ? String(categoryId) : null;

    const offeringOr = [{ serviceGroupId: service._id }];
    if (categoryObjId) offeringOr.push({ categoryId: categoryObjId });

    const offeringProviderIds = await ProviderOffering.distinct('providerId', {
        isActive: true,
        isModeratedHidden: { $ne: true },
        $or: offeringOr,
    });

    const userOr = [
        { 'providerDetails.selectedServices': serviceIdStr },
        ...(categoryObjId ? [{ 'providerDetails.selectedCategoryIds': categoryObjId }] : []),
        ...(offeringProviderIds.length > 0 ? [{ _id: { $in: offeringProviderIds } }] : []),
    ];

    const providers = await User.find({
        role: 'provider',
        isBanned: { $ne: true },
        'providerDetails.isApproved': true,
        $or: userOr,
    })
        .select('name avatar profileImage providerDetails.isVerified providerDetails.locality providerDetails.city providerDetails.experienceYears')
        .sort({ 'providerDetails.isVerified': -1, createdAt: -1 })
        .limit(limit)
        .lean();

    return providers.map((p) => {
        const expYears = Number(p.providerDetails?.experienceYears || 0);
        return {
            _id: String(p._id),
            name: String(p.name || 'Provider').trim(),
            avatar: String(p.avatar || p.profileImage || '').trim(),
            isVerified: Boolean(p.providerDetails?.isVerified),
            locality: String(p.providerDetails?.locality || '').trim(),
            city: String(p.providerDetails?.city || '').trim(),
            experienceYears: Number.isFinite(expYears) && expYears > 0 ? expYears : null,
        };
    });
};

const computeReviewSummary = (reviews = []) => {
    const count = reviews.length;
    if (count === 0) {
        return { count: 0, averageRating: null };
    }
    const sum = reviews.reduce((acc, r) => acc + Number(r.rating || 0), 0);
    return {
        count,
        averageRating: Math.round((sum / count) * 10) / 10,
    };
};

// @desc    Get full public details payload for one catalog service item (including consultation)
// @route   GET /api/catalog/services/:serviceId/items/:subServiceId/details
// @access  Public
export const getPublicServiceItemDetails = async (req, res) => {
    try {
        res.set('Cache-Control', 'no-store');
        const { serviceId } = req.params;
        const subKey = normalizeSubServiceKey(req.params.subServiceId);

        if (!isValidObjectId(serviceId)) {
            return res.status(400).json({ code: 'INVALID_SERVICE_ID', message: 'Invalid service ID.' });
        }

        const service = await Service.findById(serviceId)
            .populate('categoryId', 'name slug isActive displayOrder')
            .populate('provider', 'name avatar createdAt')
            .lean();

        if (!service || service.isActive === false || service.isApproved === false || service.businessType === 'shop') {
            return res.status(404).json({ code: 'SERVICE_NOT_FOUND', message: 'Service not found.' });
        }
        if (service.categoryId && typeof service.categoryId === 'object' && service.categoryId.isActive === false) {
            return res.status(404).json({ code: 'CATEGORY_DISABLED', message: 'This category is unavailable.' });
        }

        const { group, item } = resolveItemFromService(service, subKey, { includeInactive: false });
        if (!group || !item) {
            return res.status(404).json({ code: 'ITEM_NOT_FOUND', message: 'Service item not found.' });
        }

        const resolvedSubId = String(item.subServiceId || 'base');

        const [detailDoc, rawReviews] = await Promise.all([
            ServiceDetail.findOne({ serviceId: service._id, subServiceId: resolvedSubId }).lean(),
            Review.find({
                service: service._id,
                moderationStatus: { $nin: ['hidden', 'pending'] },
            })
                .populate('user', 'name fullName avatar profileImage')
                .sort({ createdAt: -1 })
                .limit(25)
                .lean(),
        ]);

        const reviews = rawReviews.map((rev) => ({
            _id: String(rev._id),
            rating: Number(rev.rating),
            comment: String(rev.comment || '').trim(),
            images: Array.isArray(rev.images) ? rev.images.filter(Boolean) : [],
            createdAt: rev.createdAt,
            reviewerName: String(rev.user?.fullName || rev.user?.name || 'Customer').trim(),
            reviewerAvatar: String(rev.user?.avatar || rev.user?.profileImage || '').trim(),
        }));

        const reviewSummary = computeReviewSummary(reviews);
        const gallery = buildDetailGallery(detailDoc, item);
        const coverBanner = buildCoverBanner(detailDoc);
        const sections = buildPublicDetailSections(detailDoc, { reviews });
        const displayDescription = String(detailDoc?.displayDescription || '').trim() || item.description || '';

        return res.json({
            serviceGroup: {
                serviceGroupId: group.serviceGroupId,
                categoryId: group.categoryId,
                categorySlug: group.categorySlug,
                categoryName: group.categoryName,
                title: group.title,
                isConsultation: group.isConsultation,
                consultationFeeCovers: group.consultationFeeCovers,
            },
            item: {
                ...item,
                description: displayDescription,
                rating: reviewSummary.averageRating,
                numReviews: reviewSummary.count,
            },
            coverBanner,
            gallery,
            variants: Array.isArray(item.variants) ? item.variants : [],
            sections,
            reviews: {
                summary: reviewSummary,
                items: reviews,
            },
            hasCustomDetails: Boolean(detailDoc),
        });
    } catch (error) {
        console.error('getPublicServiceItemDetails error:', error.message);
        return res.status(500).json({ message: 'Unable to load service details.' });
    }
};

// @desc    Get admin editing payload for one service item's dynamic details
// @route   GET /api/admin/catalog/services/:serviceId/items/:subServiceId/details
// @access  Private/Admin
export const getAdminServiceItemDetails = async (req, res) => {
    try {
        const { serviceId } = req.params;
        const subKey = normalizeSubServiceKey(req.params.subServiceId);

        if (!isValidObjectId(serviceId)) {
            return res.status(400).json({ message: 'Invalid service ID.' });
        }

        const service = await Service.findById(serviceId)
            .populate('categoryId', 'name slug isActive')
            .lean();
        if (!service || service.businessType === 'shop') {
            return res.status(404).json({ message: 'Service not found.' });
        }

        const { group, item } = resolveItemFromService(service, subKey, { includeInactive: true });
        if (!group || !item) {
            return res.status(404).json({
                code: 'ITEM_NOT_FOUND',
                message: 'Service item not found under this service.',
            });
        }

        const resolvedSubId = String(item.subServiceId || 'base');
        const categoryId = service.categoryId && typeof service.categoryId === 'object'
            ? service.categoryId._id
            : service.categoryId;

        const [detailDoc, rawReviews, eligibleProviders] = await Promise.all([
            ServiceDetail.findOne({ serviceId: service._id, subServiceId: resolvedSubId }).lean(),
            Review.find({ service: service._id })
                .populate('user', 'name fullName avatar profileImage')
                .sort({ createdAt: -1 })
                .limit(50)
                .lean(),
            fetchEligibleVerifiedProviders(service, categoryId, 6),
        ]);

        const defaults = getDefaultDetailConfig();
        const details = detailDoc
            ? {
                  ...defaults,
                  ...detailDoc,
                  coverBanner: {
                      enabled: Boolean(detailDoc.coverBanner?.enabled),
                      images: normalizeBannerSlides(detailDoc.coverBanner?.images, ''),
                  },
                  howItWorks: {
                      ...defaults.howItWorks,
                      ...(detailDoc.howItWorks || {}),
                      imagesEnabled: detailDoc.howItWorks?.imagesEnabled !== false,
                      images: normalizeBannerSlides(
                          detailDoc.howItWorks?.images,
                          detailDoc.howItWorks?.image
                      ),
                  },
                  topTechnicians: { ...defaults.topTechnicians, ...(detailDoc.topTechnicians || {}) },
                  ourPromises: { ...defaults.ourPromises, ...(detailDoc.ourPromises || {}) },
                  faqs: { ...defaults.faqs, ...(detailDoc.faqs || {}) },
                  reviews: { ...defaults.reviews, ...(detailDoc.reviews || {}) },
              }
            : {
                  ...defaults,
                  serviceId: String(service._id),
                  subServiceId: resolvedSubId,
              };

        return res.json({
            serviceGroup: {
                serviceGroupId: group.serviceGroupId,
                categoryName: group.categoryName,
                categorySlug: group.categorySlug,
                title: group.title,
                isConsultation: group.isConsultation,
                consultationFeeCovers: group.consultationFeeCovers,
            },
            item,
            details,
            hasCustomDetails: Boolean(detailDoc),
            eligibleProviders,
            reviews: rawReviews.map((rev) => ({
                _id: String(rev._id),
                rating: Number(rev.rating),
                comment: String(rev.comment || '').trim(),
                moderationStatus: rev.moderationStatus || 'published',
                createdAt: rev.createdAt,
                reviewerName: String(rev.user?.fullName || rev.user?.name || 'Customer').trim(),
            })),
        });
    } catch (error) {
        console.error('getAdminServiceItemDetails error:', error.message);
        return res.status(500).json({ message: 'Unable to load service item details.' });
    }
};

// @desc    Create or update dynamic details for a specific catalog service item
// @route   PUT /api/admin/catalog/services/:serviceId/items/:subServiceId/details
// @access  Private/Admin
export const upsertAdminServiceItemDetails = async (req, res) => {
    try {
        const { serviceId } = req.params;
        const subKey = normalizeSubServiceKey(req.params.subServiceId);

        if (!isValidObjectId(serviceId)) {
            return res.status(400).json({ message: 'Invalid service ID.' });
        }

        const service = await Service.findById(serviceId).lean();
        if (!service || service.businessType === 'shop') {
            return res.status(404).json({ message: 'Service not found.' });
        }

        const { item } = resolveItemFromService(service, subKey, { includeInactive: true });
        if (!item) {
            return res.status(404).json({
                code: 'ITEM_NOT_FOUND',
                message: 'Service item not found under this service.',
            });
        }

        const { data, errors, isValid } = validateServiceDetailInput(req.body || {});
        if (!isValid) {
            return res.status(400).json({
                message: Object.values(errors)[0] || 'Invalid service details payload.',
                errors,
            });
        }

        const resolvedSubId = String(item.subServiceId || 'base');
        const saved = await ServiceDetail.findOneAndUpdate(
            { serviceId: service._id, subServiceId: resolvedSubId },
            {
                $set: {
                    ...data,
                    serviceId: service._id,
                    subServiceId: resolvedSubId,
                    updatedBy: req.user._id,
                },
            },
            { upsert: true, returnDocument: 'after', runValidators: true, setDefaultsOnInsert: true }
        ).lean();

        return res.json({ details: saved, message: 'Service details saved.' });
    } catch (error) {
        console.error('upsertAdminServiceItemDetails error:', error.message);
        return res.status(500).json({ message: error.message || 'Unable to save service details.' });
    }
};

// @desc    Reset custom dynamic details for one catalog service item
// @route   DELETE /api/admin/catalog/services/:serviceId/items/:subServiceId/details
// @access  Private/Admin
export const deleteAdminServiceItemDetails = async (req, res) => {
    try {
        const { serviceId } = req.params;
        const subKey = normalizeSubServiceKey(req.params.subServiceId);

        if (!isValidObjectId(serviceId)) {
            return res.status(400).json({ message: 'Invalid service ID.' });
        }

        const service = await Service.findById(serviceId).lean();
        if (!service || service.businessType === 'shop') {
            return res.status(404).json({ message: 'Service not found.' });
        }

        const { item } = resolveItemFromService(service, subKey, { includeInactive: true });
        if (!item) {
            return res.status(404).json({
                code: 'ITEM_NOT_FOUND',
                message: 'Service item not found under this service.',
            });
        }

        const resolvedSubId = String(item.subServiceId || 'base');
        await ServiceDetail.deleteOne({ serviceId: service._id, subServiceId: resolvedSubId });
        return res.json({ message: 'Custom service details reset to defaults.' });
    } catch (error) {
        return res.status(500).json({ message: error.message || 'Unable to reset service details.' });
    }
};

// @desc    Moderate an existing real customer review (published / hidden only — never creates fake reviews)
// @route   PATCH /api/admin/reviews/:reviewId/moderation
// @access  Private/Admin
export const moderateAdminReview = async (req, res) => {
    try {
        const { reviewId } = req.params;
        if (!isValidObjectId(reviewId)) {
            return res.status(400).json({ message: 'Invalid review ID.' });
        }

        const nextStatus = String(req.body?.moderationStatus || '').trim();
        if (!['published', 'hidden'].includes(nextStatus)) {
            return res.status(400).json({ message: 'moderationStatus must be "published" or "hidden".' });
        }

        const review = await Review.findById(reviewId);
        if (!review) {
            return res.status(404).json({ message: 'Review not found.' });
        }

        review.moderationStatus = nextStatus;
        await review.save();

        if (review.service) {
            const visibleReviews = await Review.find({
                service: review.service,
                moderationStatus: { $nin: ['hidden', 'pending'] },
            })
                .select('rating')
                .lean();
            const numReviews = visibleReviews.length;
            const rating = numReviews === 0
                ? 0
                : Math.round((visibleReviews.reduce((acc, r) => acc + Number(r.rating || 0), 0) / numReviews) * 100) / 100;
            await Service.findByIdAndUpdate(review.service, { rating, numReviews });
        }

        return res.json({
            review: {
                _id: String(review._id),
                moderationStatus: review.moderationStatus,
            },
        });
    } catch (error) {
        return res.status(500).json({ message: error.message || 'Unable to update review visibility.' });
    }
};
