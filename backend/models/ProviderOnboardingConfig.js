import mongoose from 'mongoose';

const providerOnboardingConfigSchema = new mongoose.Schema(
    {
        configKey: {
            type: String,
            default: 'default',
            unique: true,
        },
        requireIdentityDocument: {
            type: Boolean,
            default: true,
        },
        acceptedIdentityDocTypes: {
            type: [String],
            default: ['aadhaar', 'pan', 'driving_licence', 'voter_id'],
        },
        requireSkillCertificate: {
            type: Boolean,
            default: false,
        },
        allowReapplyAfterReject: {
            type: Boolean,
            default: true,
        },
        reapplyCooldownDays: {
            type: Number,
            default: 0,
            min: 0,
            max: 365,
        },
        maxFileSizeMb: {
            type: Number,
            default: 5,
            min: 1,
            max: 10,
        },
        retentionDaysAfterReject: {
            type: Number,
            default: 90,
            min: 7,
            max: 365,
        },
        updatedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
        },
    },
    {
        collection: 'platform_settings',
        timestamps: true,
    }
);

const ProviderOnboardingConfig =
    mongoose.models.ProviderOnboardingConfig ||
    mongoose.model('ProviderOnboardingConfig', providerOnboardingConfigSchema);

export default ProviderOnboardingConfig;
