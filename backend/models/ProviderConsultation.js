import mongoose from 'mongoose';

const providerConsultationSchema = new mongoose.Schema(
    {
        providerId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
            required: true,
            index: true,
        },
        professionId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'ProviderProfession',
            default: null,
        },
        professionName: {
            type: String,
            default: '',
            trim: true,
            maxlength: 100,
        },
        categoryId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Category',
            default: null,
        },
        categorySlug: {
            type: String,
            default: '',
            trim: true,
            lowercase: true,
            maxlength: 100,
        },
        categoryName: {
            type: String,
            default: '',
            trim: true,
            maxlength: 120,
        },
        feeInPaise: {
            type: Number,
            required: true,
            default: 0,
            min: 0,
            max: 5000000,
        },
        description: {
            type: String,
            default: '',
            trim: true,
            maxlength: 240,
        },
        enabled: {
            type: Boolean,
            default: true,
        },
        needsProfessionMapping: {
            type: Boolean,
            default: false,
        },
        legacySource: {
            type: String,
            enum: ['', 'categoryConsultations'],
            default: '',
        },
        migratedFromKey: {
            type: String,
            default: '',
            trim: true,
        },
    },
    {
        collection: 'providerConsultations',
        timestamps: true,
    }
);

// Strict DB-level uniqueness per (providerId, professionId) for mapped consultations,
// preventing duplicate & concurrent-request duplicates while allowing legacy unmapped
// records (professionId: null) to stay flagged for correction without deleting data.
providerConsultationSchema.index(
    { providerId: 1, professionId: 1 },
    {
        unique: true,
        partialFilterExpression: { professionId: { $type: 'objectId' } },
        name: 'uniq_provider_profession_consultation',
    }
);

providerConsultationSchema.index(
    { providerId: 1, migratedFromKey: 1 },
    {
        unique: true,
        partialFilterExpression: { migratedFromKey: { $type: 'string', $gt: '' } },
        name: 'uniq_provider_legacy_migration_key',
    }
);

providerConsultationSchema.index({ providerId: 1, enabled: 1 });
providerConsultationSchema.index({ categoryId: 1, professionId: 1, enabled: 1 });

const ProviderConsultation = mongoose.model('ProviderConsultation', providerConsultationSchema);

export default ProviderConsultation;
