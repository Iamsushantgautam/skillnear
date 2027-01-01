import Review from '../models/Review.js';
import Service from '../models/Service.js';
import Booking from '../models/Booking.js';
import { isValidObjectId } from '../utils/security.js';
import {
    FIELD_LIMITS,
    validateNumberRange,
    validateTextLength,
    validateObjectId,
    collectErrors,
} from '../utils/validationRules.js';
import { sendValidationError } from '../middleware/validationMiddleware.js';

const updateServiceRating = async (serviceId) => {
    if (!serviceId) return;
    const reviews = await Review.find({
        service: serviceId,
        moderationStatus: { $ne: 'hidden' },
    })
        .select('rating')
        .lean();
    const numReviews = reviews.length;
    const rating =
        numReviews === 0
            ? 0
            : Math.round((reviews.reduce((acc, item) => item.rating + acc, 0) / numReviews) * 100) / 100;

    await Service.findByIdAndUpdate(serviceId, { rating, numReviews });
};

// @desc    Add a verified review (completed booking required, rating 1-5)
// @route   POST /api/reviews
// @access  Private
export const addReview = async (req, res) => {
    try {
        const { serviceId, bookingId, rating, comment, images } = req.body || {};
        const numericRating = Number(rating);

        const fieldErrors = collectErrors({
            serviceId: validateObjectId(serviceId, 'service ID'),
            rating: validateNumberRange(rating, {
                label: 'Rating',
                min: FIELD_LIMITS.REVIEW_RATING_MIN,
                max: FIELD_LIMITS.REVIEW_RATING_MAX,
                integer: true,
            }),
            comment: validateTextLength(comment, {
                label: 'Review comment',
                required: true,
                min: FIELD_LIMITS.REVIEW_TEXT_MIN,
                max: FIELD_LIMITS.REVIEW_TEXT_MAX,
            }),
        });
        if (Object.keys(fieldErrors).length > 0) {
            return sendValidationError(res, fieldErrors);
        }

        const alreadyReviewed = await Review.findOne({
            user: req.user._id,
            service: serviceId,
        }).lean();

        if (alreadyReviewed) {
            return res.status(400).json({ message: 'Service already reviewed' });
        }

        const bookingFilter = {
            user: req.user._id,
            status: 'completed',
            $or: [{ service: serviceId }, { 'items.service': serviceId }],
        };
        if (bookingId && isValidObjectId(bookingId)) {
            bookingFilter._id = bookingId;
        }
        const completedBooking = await Booking.findOne(bookingFilter).lean();

        if (!completedBooking) {
            return res.status(403).json({
                message: 'You can only review services from bookings marked as completed.',
            });
        }

        const service = await Service.findById(serviceId).select('provider').lean();
        if (!service) {
            return res.status(404).json({ message: 'Service not found' });
        }

        const review = await Review.create({
            user: req.user._id,
            customerId: req.user._id,
            provider: completedBooking.provider || service.provider,
            providerId: completedBooking.provider || service.provider,
            bookingId: completedBooking._id,
            service: serviceId,
            serviceId,
            rating: numericRating,
            comment: String(comment).trim(),
            images: Array.isArray(images) ? images : [],
            moderationStatus: 'published',
        });

        await updateServiceRating(serviceId);
        return res.status(201).json({ message: 'Review added', review });
    } catch (error) {
        if (error?.code === 11000) {
            return res.status(400).json({ message: 'Service already reviewed' });
        }
        console.error('addReview error:', error.message);
        return res.status(500).json({ message: 'Unable to submit review.' });
    }
};

// @desc    Update a review
// @route   PUT /api/reviews/:id
// @access  Private
export const updateReview = async (req, res) => {
    try {
        if (!isValidObjectId(req.params.id)) {
            return res.status(400).json({ message: 'Invalid review ID.' });
        }
        const review = await Review.findById(req.params.id);
        if (!review) {
            return res.status(404).json({ message: 'Review not found' });
        }
        if (review.user.toString() !== req.user._id.toString()) {
            return res.status(403).json({ message: 'Not authorized to edit this review' });
        }

        const fieldErrors = {};
        if (req.body.rating !== undefined) {
            const err = validateNumberRange(req.body.rating, {
                label: 'Rating',
                min: FIELD_LIMITS.REVIEW_RATING_MIN,
                max: FIELD_LIMITS.REVIEW_RATING_MAX,
                integer: true,
            });
            if (err) fieldErrors.rating = err;
            else review.rating = Number(req.body.rating);
        }
        if (req.body.comment !== undefined) {
            const err = validateTextLength(req.body.comment, {
                label: 'Review comment',
                required: true,
                min: FIELD_LIMITS.REVIEW_TEXT_MIN,
                max: FIELD_LIMITS.REVIEW_TEXT_MAX,
            });
            if (err) fieldErrors.comment = err;
            else review.comment = String(req.body.comment).trim();
        }
        if (Object.keys(fieldErrors).length > 0) {
            return sendValidationError(res, fieldErrors);
        }

        const updatedReview = await review.save();
        await updateServiceRating(review.service);
        return res.json(updatedReview);
    } catch (error) {
        return res.status(500).json({ message: 'Unable to update review.' });
    }
};

// @desc    Delete a review
// @route   DELETE /api/reviews/:id
// @access  Private
export const deleteReview = async (req, res) => {
    try {
        if (!isValidObjectId(req.params.id)) {
            return res.status(400).json({ message: 'Invalid review ID.' });
        }
        const review = await Review.findById(req.params.id);
        if (!review) {
            return res.status(404).json({ message: 'Review not found' });
        }
        if (review.user.toString() !== req.user._id.toString() && req.user.role !== 'admin') {
            return res.status(403).json({ message: 'Not authorized to delete this review' });
        }

        const serviceId = review.service;
        await review.deleteOne();
        await updateServiceRating(serviceId);
        return res.json({ message: 'Review removed' });
    } catch (error) {
        return res.status(500).json({ message: 'Unable to delete review.' });
    }
};

// @desc    Get published reviews for a service
// @route   GET /api/reviews/service/:serviceId
// @access  Public
export const getServiceReviews = async (req, res) => {
    try {
        if (!isValidObjectId(req.params.serviceId)) {
            return res.status(400).json({ message: 'Invalid service ID.' });
        }
        const reviews = await Review.find({
            service: req.params.serviceId,
            moderationStatus: { $ne: 'hidden' },
        })
            .populate('user', 'name fullName avatar profileImage')
            .sort({ createdAt: -1 })
            .lean();
        return res.json(reviews);
    } catch (error) {
        return res.status(500).json({ message: 'Unable to load reviews.' });
    }
};

// @desc    Check if user is eligible to review a service
// @route   GET /api/reviews/check-eligibility/:serviceId
// @access  Private
export const checkEligibility = async (req, res) => {
    try {
        if (!isValidObjectId(req.params.serviceId)) {
            return res.status(400).json({ message: 'Invalid service ID.' });
        }
        const [completedBooking, alreadyReviewed] = await Promise.all([
            Booking.findOne({
                user: req.user._id,
                status: 'completed',
                $or: [{ service: req.params.serviceId }, { 'items.service': req.params.serviceId }],
            }).lean(),
            Review.findOne({
                user: req.user._id,
                service: req.params.serviceId,
            }).lean(),
        ]);

        return res.json({
            isEligible: Boolean(completedBooking),
            alreadyReviewed: Boolean(alreadyReviewed),
            reviewId: alreadyReviewed ? alreadyReviewed._id : null,
        });
    } catch (error) {
        return res.status(500).json({ message: 'Unable to check eligibility.' });
    }
};

// @desc    Get all reviews written by the logged-in user
// @route   GET /api/reviews/me
// @access  Private
export const getMyReviews = async (req, res) => {
    try {
        const reviews = await Review.find({ user: req.user._id })
            .populate('service', 'title images')
            .populate('provider', 'name fullName')
            .sort({ createdAt: -1 })
            .lean();
        return res.json(reviews);
    } catch (error) {
        return res.status(500).json({ message: 'Unable to load reviews.' });
    }
};

// @desc    Get all reviews received by the logged-in provider
// @route   GET /api/reviews/provider
// @access  Private
export const getProviderReviews = async (req, res) => {
    try {
        const reviews = await Review.find({ provider: req.user._id })
            .populate('user', 'name fullName avatar profileImage')
            .populate('service', 'title')
            .sort({ createdAt: -1 })
            .lean();
        return res.json(reviews);
    } catch (error) {
        return res.status(500).json({ message: 'Unable to load provider reviews.' });
    }
};
