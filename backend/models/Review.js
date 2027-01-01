import mongoose from 'mongoose';

const reviewSchema = new mongoose.Schema(
    {
        user: {
            type: mongoose.Schema.Types.ObjectId,
            required: true,
            ref: 'User',
        },
        customerId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
        },
        provider: {
            type: mongoose.Schema.Types.ObjectId,
            required: true,
            ref: 'User',
        },
        providerId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
        },
        bookingId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Booking',
        },
        service: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Service',
        },
        serviceId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Service',
        },
        rating: {
            type: Number,
            required: true,
            min: 1,
            max: 5,
        },
        comment: {
            type: String,
            required: true,
            trim: true,
        },
        images: [String],
        moderationStatus: {
            type: String,
            enum: ['published', 'pending', 'hidden'],
            default: 'published',
        },
    },
    {
        collection: 'reviews',
        timestamps: true,
    }
);

reviewSchema.index({ service: 1, moderationStatus: 1, createdAt: -1 });
reviewSchema.index({ provider: 1, createdAt: -1 });
reviewSchema.index(
    { user: 1, service: 1 },
    { unique: true, partialFilterExpression: { service: { $type: 'objectId' } } }
);

reviewSchema.pre('save', function () {
    if (this.user && !this.customerId) this.customerId = this.user;
    if (this.provider && !this.providerId) this.providerId = this.provider;
    if (this.service && !this.serviceId) this.serviceId = this.service;
});

const Review = mongoose.models.Review || mongoose.model('Review', reviewSchema);
export default Review;
