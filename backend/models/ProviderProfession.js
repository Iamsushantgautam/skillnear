import mongoose from 'mongoose';

const normalizeName = (value = '') =>
    String(value || '')
        .trim()
        .toLowerCase()
        .replace(/\s+/g, ' ');

const toSlug = (value = '') =>
    String(value || '')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');

const providerProfessionSchema = new mongoose.Schema(
    {
        name: {
            type: String,
            required: true,
            trim: true,
            maxlength: 80,
        },
        nameNormalized: {
            type: String,
            required: true,
            trim: true,
            lowercase: true,
        },
        slug: {
            type: String,
            required: true,
            trim: true,
            lowercase: true,
            maxlength: 96,
        },
        description: {
            type: String,
            default: '',
            trim: true,
            maxlength: 400,
        },
        icon: {
            type: String,
            default: 'wrench',
            trim: true,
            maxlength: 40,
        },
        isActive: {
            type: Boolean,
            default: true,
        },
        sortOrder: {
            type: Number,
            default: 0,
        },
        createdBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
            default: null,
        },
        updatedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
            default: null,
        },
    },
    {
        collection: 'providerProfessions',
        timestamps: true,
    }
);

providerProfessionSchema.index({ slug: 1 }, { unique: true });
providerProfessionSchema.index({ nameNormalized: 1 }, { unique: true });
providerProfessionSchema.index({ isActive: 1, sortOrder: 1, name: 1 });

providerProfessionSchema.pre('validate', function () {
    if (this.name) {
        this.name = String(this.name).trim();
        this.nameNormalized = normalizeName(this.name);
        if (!this.slug) {
            this.slug = toSlug(this.name);
        }
    }
    if (this.slug) {
        this.slug = toSlug(this.slug);
    }
});

const ProviderProfession =
    mongoose.models.ProviderProfession ||
    mongoose.model('ProviderProfession', providerProfessionSchema);

export default ProviderProfession;
