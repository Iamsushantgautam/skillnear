import mongoose from 'mongoose';

const providerOfferingSchema = new mongoose.Schema(
    {
        providerId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
            required: true,
            index: true,
        },
        categoryId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Category',
            required: true,
            index: true,
        },
        serviceGroupId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Service',
            default: null,
        },
        subServiceId: {
            type: String,
            default: '',
            trim: true,
        },
        variantId: {
            type: String,
            default: '',
            trim: true,
        },
        title: {
            type: String,
            required: true,
            trim: true,
        },
        description: {
            type: String,
            default: '',
            trim: true,
        },
        hourlyRateInPaise: {
            type: Number,
            required: true,
            min: 0,
        },
        minimumBookingMinutes: {
            type: Number,
            default: 60,
            min: 30,
            max: 480,
        },
        maximumBookingMinutes: {
            type: Number,
            default: 480,
            min: 30,
            max: 720,
        },
        bookingIncrementMinutes: {
            type: Number,
            default: 60,
            min: 15,
            max: 120,
        },
        supportedLocations: {
            type: [String],
            default: ['Lucknow'],
        },
        portfolioImages: {
            type: [String],
            default: [],
        },
        isActive: {
            type: Boolean,
            default: true,
        },
        isModeratedHidden: {
            type: Boolean,
            default: false,
        },
    },
    {
        collection: 'providerOfferings',
        timestamps: true,
    }
);

providerOfferingSchema.index({ providerId: 1, isActive: 1, isModeratedHidden: 1 });
providerOfferingSchema.index({ categoryId: 1, isActive: 1, isModeratedHidden: 1, hourlyRateInPaise: 1 });
providerOfferingSchema.index({ supportedLocations: 1, isActive: 1 });

const ProviderOffering =
    mongoose.models.ProviderOffering || mongoose.model('ProviderOffering', providerOfferingSchema);

export default ProviderOffering;
