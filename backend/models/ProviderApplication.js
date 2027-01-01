import mongoose from 'mongoose';

const serviceLocationSchema = new mongoose.Schema(
    {
        localityId: { type: String, required: true, trim: true },
        state: { type: String, required: true, trim: true, default: 'Uttar Pradesh' },
        city: { type: String, required: true, trim: true, default: 'Lucknow' },
        pincode: { type: String, required: true, trim: true },
        localityName: { type: String, required: true, trim: true },
        radiusKm: { type: Number, default: 5, min: 1, max: 30 },
        coordinates: {
            type: {
                type: String,
                enum: ['Point'],
                default: 'Point',
            },
            coordinates: {
                type: [Number],
                default: [80.9462, 26.8467], // [lng, lat] Lucknow center fallback
            },
        },
    },
    { _id: false }
);

const applicationDocumentSchema = new mongoose.Schema(
    {
        docType: {
            type: String,
            enum: [
                'aadhaar',
                'pan',
                'driving_licence',
                'voter_id',
                'skill_certificate',
                'supporting_document',
            ],
            required: true,
        },
        label: { type: String, default: '', trim: true },
        maskedId: { type: String, default: '', trim: true },
        storageKey: { type: String, required: true, select: false },
        mimeType: { type: String, required: true },
        originalName: { type: String, required: true, trim: true },
        sizeBytes: { type: Number, required: true, min: 1 },
        verificationStatus: {
            type: String,
            enum: ['pending', 'verified', 'rejected'],
            default: 'pending',
        },
        rejectionNote: { type: String, default: '', trim: true },
        uploadedAt: { type: Date, default: Date.now },
        verifiedAt: Date,
        verifiedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    },
    { _id: true }
);

const selectedOfferingSchema = new mongoose.Schema(
    {
        categoryId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Category',
            required: true,
        },
        categorySlug: { type: String, required: true, trim: true, lowercase: true },
        categoryName: { type: String, required: true, trim: true },
        serviceGroupId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Service',
            required: true,
        },
        serviceGroupTitle: { type: String, required: true, trim: true },
        subServiceId: { type: String, default: '', trim: true },
        subServiceTitle: { type: String, default: '', trim: true },
        variantId: { type: String, default: 'base', trim: true },
        variantTitle: { type: String, default: '', trim: true },
        bookingMode: {
            type: String,
            enum: ['FIXED_PRICE', 'HOURLY_PROVIDER', 'BOTH'],
            default: 'BOTH',
        },
        fixedPriceInPaise: { type: Number, default: 0, min: 0 },
        proposedFixedPriceInPaise: { type: Number, default: 0, min: 0 },
        hourlyRateInPaise: { type: Number, default: 0, min: 0 },
        localityIds: { type: [String], default: [] },
        qualificationStatus: {
            type: String,
            enum: ['pending', 'verified', 'rejected'],
            default: 'pending',
        },
    },
    { _id: true }
);

const categoryConsultationSchema = new mongoose.Schema(
    {
        categoryId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Category',
            required: true,
        },
        categorySlug: { type: String, required: true, trim: true, lowercase: true },
        categoryName: { type: String, required: true, trim: true },
        professionId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'ProviderProfession',
        },
        professionName: { type: String, default: '', trim: true },
        enabled: { type: Boolean, default: true },
        feeInPaise: { type: Number, default: 0, min: 0 },
        description: { type: String, default: '', trim: true },
    },
    { _id: false }
);

const workingDaySchema = new mongoose.Schema(
    {
        dayOfWeek: { type: Number, min: 0, max: 6, required: true },
        isAvailable: { type: Boolean, default: true },
        startHour: { type: String, default: '09:00', trim: true },
        endHour: { type: String, default: '19:00', trim: true },
    },
    { _id: false }
);

const auditEntrySchema = new mongoose.Schema(
    {
        action: { type: String, required: true, trim: true },
        actorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
        actorRole: { type: String, default: 'customer', trim: true },
        note: { type: String, default: '', trim: true },
        at: { type: Date, default: Date.now },
    },
    { _id: false }
);

const providerApplicationSchema = new mongoose.Schema(
    {
        userId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
            required: true,
            index: true,
        },
        applicationNumber: {
            type: String,
            required: true,
            trim: true,
        },
        revision: {
            type: Number,
            default: 1,
            min: 1,
        },
        parentApplicationId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'ProviderApplication',
            default: null,
        },
        isLatestRevision: {
            type: Boolean,
            default: true,
        },
        idempotencyKey: {
            type: String,
            sparse: true,
            unique: true,
            trim: true,
        },
        personalDetails: {
            fullName: { type: String, default: '', trim: true },
            email: { type: String, default: '', trim: true, lowercase: true },
            phone: { type: String, default: '', trim: true },
            profileImage: { type: String, default: '', trim: true },
            businessName: { type: String, default: '', trim: true },
        },
        professionalDetails: {
            title: { type: String, default: '', trim: true },
            experienceYears: { type: Number, default: 0, min: 0, max: 60 },
            description: { type: String, default: '', trim: true },
        },
        serviceLocations: {
            type: [serviceLocationSchema],
            default: [],
        },
        documents: {
            type: [applicationDocumentSchema],
            default: [],
        },
        selectedOfferings: {
            type: [selectedOfferingSchema],
            default: [],
        },
        selectedProfessionIds: {
            type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'ProviderProfession' }],
            default: [],
        },
        selectedSkillKeys: {
            type: [String],
            default: [],
        },
        approvedProfessionIds: {
            type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'ProviderProfession' }],
            default: [],
        },
        categoryConsultations: {
            type: [categoryConsultationSchema],
            default: [],
        },
        weeklySchedule: {
            type: [workingDaySchema],
            default: [],
        },
        termsAccepted: { type: Boolean, default: false },
        accuracyConfirmed: { type: Boolean, default: false },
        documentConsentAccepted: { type: Boolean, default: false },
        status: {
            type: String,
            enum: [
                'DRAFT',
                'PENDING_REVIEW',
                'UNDER_REVIEW',
                'CHANGES_REQUESTED',
                'APPROVED',
                'REJECTED',
            ],
            default: 'DRAFT',
            index: true,
        },
        submittedAt: Date,
        reviewedAt: Date,
        reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
        approvalDate: Date,
        reviewNotes: { type: String, default: '', trim: true },
        changeRequestReason: { type: String, default: '', trim: true },
        rejectionReason: { type: String, default: '', trim: true },
        auditLog: {
            type: [auditEntrySchema],
            default: [],
        },
        approvedSnapshot: {
            type: mongoose.Schema.Types.Mixed,
            default: null,
        },
    },
    {
        collection: 'providerApplications',
        timestamps: true,
    }
);

providerApplicationSchema.index({ applicationNumber: 1, revision: 1 }, { unique: true });
providerApplicationSchema.index({ userId: 1, status: 1, isLatestRevision: 1 });
providerApplicationSchema.index(
    { userId: 1 },
    {
        unique: true,
        partialFilterExpression: {
            isLatestRevision: true,
            status: { $in: ['DRAFT', 'PENDING_REVIEW', 'UNDER_REVIEW', 'CHANGES_REQUESTED'] },
        },
        name: 'unique_active_application_per_user',
    }
);
providerApplicationSchema.index({ 'selectedOfferings.categoryId': 1, 'selectedOfferings.serviceGroupId': 1 });
providerApplicationSchema.index({ selectedProfessionIds: 1 });
providerApplicationSchema.index({ 'serviceLocations.city': 1, 'serviceLocations.pincode': 1 });
providerApplicationSchema.index({ 'serviceLocations.coordinates': '2dsphere' });

const ProviderApplication =
    mongoose.models.ProviderApplication ||
    mongoose.model('ProviderApplication', providerApplicationSchema);

export default ProviderApplication;
