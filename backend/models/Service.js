import mongoose from 'mongoose';

const variantSchema = new mongoose.Schema(
    {
        name: { type: String, required: true, trim: true },
        title: { type: String, trim: true },
        slug: { type: String, trim: true, lowercase: true },
        description: { type: String, default: '', trim: true },
        image: { type: String, default: '', trim: true },
        secondaryImage: { type: String, default: '', trim: true },
        price: { type: Number, min: 0, default: null },
        pricePaise: { type: Number, min: 0, default: null },
        priceInPaise: { type: Number, min: 0, default: null },
        duration: { type: String, default: '', trim: true },
        durationMinutes: { type: Number, min: 0 },
        inclusions: { type: [String], default: [] },
        exclusions: { type: [String], default: [] },
        supportedLocations: { type: [String], default: ['Lucknow'] },
        maxQuantity: { type: Number, default: 10, min: 1, max: 50 },
        isActive: { type: Boolean, default: true },
        isAvailable: { type: Boolean, default: true },
        displayOrder: { type: Number, default: 0 },
        professionOverride: { type: Boolean, default: false },
        eligibleProfessionIds: {
            type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'ProviderProfession' }],
            default: [],
        },
        requiredSkillKeys: { type: [String], default: [] },
    },
    { _id: true }
);

const subServiceSchema = new mongoose.Schema(
    {
        title: { type: String, required: true, trim: true },
        slug: { type: String, required: true, trim: true, lowercase: true },
        image: { type: String, default: '', trim: true },
        secondaryImage: { type: String, default: '', trim: true },
        description: { type: String, default: '', trim: true },
        price: { type: Number, min: 0, default: null },
        pricePaise: { type: Number, min: 0, default: null },
        priceInPaise: { type: Number, min: 0, default: null },
        duration: { type: String, default: '', trim: true },
        durationMinutes: { type: Number, min: 0 },
        inclusions: { type: [String], default: [] },
        exclusions: { type: [String], default: [] },
        supportedLocations: { type: [String], default: ['Lucknow'] },
        maxQuantity: { type: Number, default: 10, min: 1, max: 50 },
        isActive: { type: Boolean, default: true },
        isAvailable: { type: Boolean, default: true },
        displayOrder: { type: Number, default: 0 },
        professionOverride: { type: Boolean, default: false },
        eligibleProfessionIds: {
            type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'ProviderProfession' }],
            default: [],
        },
        requiredSkillKeys: { type: [String], default: [] },
        variants: { type: [variantSchema], default: [] },
    },
    { _id: true }
);

const serviceSchema = new mongoose.Schema(
    {
        provider: {
            type: mongoose.Schema.Types.ObjectId,
            required: true,
            ref: 'User',
        },
        title: {
            type: String,
            required: true,
            trim: true,
        },
        slug: {
            type: String,
            trim: true,
            lowercase: true,
        },
        category: {
            type: String,
            required: true,
        },
        categoryId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Category',
            default: null,
        },
        subCategory: {
            type: String,
            default: '',
        },
        unit: {
            type: String,
            default: 'service',
            trim: true,
        },
        displayOrder: {
            type: Number,
            default: 0,
        },
        supportedLocations: {
            type: [String],
            default: ['Lucknow'],
        },
        isCatalogManaged: {
            type: Boolean,
            default: false,
        },
        isConsultation: {
            type: Boolean,
            default: false,
        },
        consultationFeeCovers: {
            type: String,
            default: '',
            trim: true,
        },
        eligibleProfessionIds: {
            type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'ProviderProfession' }],
            default: [],
        },
        requiredSkillKeys: {
            type: [String],
            default: [],
        },
        businessType: {
            type: String,
            enum: ['service', 'shop'],
            default: 'service',
        },
        targetGender: {
            type: String,
            enum: ['male', 'female', 'unisex'],
            default: 'unisex',
        },
        experience: {
            type: Number,
            default: 0,
        },
        jobsCompleted: {
            type: Number,
            default: 0,
        },
        description: {
            type: String,
            required: true,
        },
        servicesIncluded: [String],
        price: {
            type: Number,
            default: 0,
        },
        basePricePaise: {
            type: Number,
            min: 0,
            default: 0,
        },
        currency: {
            type: String,
            default: 'INR',
        },
        duration: {
            type: String,
            default: '',
        },
        estimatedDurationMinutes: {
            type: Number,
            min: 0,
        },
        priceType: {
            type: String,
            enum: ['hourly', 'fixed', 'starting_at'],
            default: 'fixed',
        },
        variants: [variantSchema],
        // Level 3 -> Level 4 hierarchy (Service Group -> Sub-services -> Optional Variants)
        subServices: { type: [subServiceSchema], default: [] },
        plans: [
            {
                name: String,
                price: Number,
                description: String,
                features: [String],
                deliveryTime: String,
            },
        ],
        images: [String],
        secondaryImage: {
            type: String,
            default: '',
            trim: true,
        },
        rating: {
            type: Number,
            default: 0,
        },
        numReviews: {
            type: Number,
            default: 0,
        },
        location: {
            city: String,
            state: String,
            address: String,
            zipCode: String,
            isRemote: {
                type: Boolean,
                default: false,
            },
        },
        shopDetails: {
            openingTime: String,
            closingTime: String,
            isHomeDelivery: Boolean,
            isHomeService: { type: Boolean, default: false },
            homeServiceFee: { type: Number, default: 0 },
            shopType: String,
            shopAge: { type: Number, default: 0 },
            googleMapsLink: { type: String, default: '' },
            area: { type: String, default: '', trim: true },
            publicPhone: { type: String, default: '', trim: true },
        },
        geoCoordinates: {
            type: {
                type: String,
                enum: ['Point'],
                default: 'Point',
            },
            coordinates: {
                type: [Number],
                default: [0, 0],
            },
        },
        coveragePincodes: [String],
        isActive: {
            type: Boolean,
            default: true,
        },
        isApproved: {
            type: Boolean,
            default: true,
        },
        moderationStatus: {
            type: String,
            enum: ['pending', 'approved', 'rejected'],
            default: 'approved',
        },
        rejectionReason: {
            type: String,
            default: '',
            trim: true,
        },
        // Non-unpublishing revision payload for edits to already-approved shops (never exposed publicly)
        pendingShopEdit: {
            status: {
                type: String,
                enum: ['none', 'pending', 'rejected'],
                default: 'none',
            },
            revision: {
                type: Number,
                default: 0,
            },
            submittedAt: {
                type: Date,
                default: null,
            },
            reviewedAt: {
                type: Date,
                default: null,
            },
            rejectionReason: {
                type: String,
                default: '',
                trim: true,
            },
            data: {
                type: mongoose.Schema.Types.Mixed,
                default: null,
            },
        },
        isDeleted: {
            type: Boolean,
            default: false,
        },
        deletedAt: {
            type: Date,
            default: null,
        },
        deletedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
            default: null,
        },
    },
    {
        collection: 'services',
        timestamps: true,
    }
);

serviceSchema.index({ businessType: 1, isDeleted: 1, isApproved: 1, isActive: 1 });

serviceSchema.index({ categoryId: 1, isActive: 1, isApproved: 1, displayOrder: 1 });
serviceSchema.index({ categoryId: 1, isConsultation: 1 });
serviceSchema.index({ eligibleProfessionIds: 1, isActive: 1, isApproved: 1 });
serviceSchema.index({ 'subServices.eligibleProfessionIds': 1 });
serviceSchema.index({ 'subServices.variants.eligibleProfessionIds': 1 });
serviceSchema.index({ supportedLocations: 1, isActive: 1 });
serviceSchema.index({ 'location.city': 1, 'location.zipCode': 1, isActive: 1 });
serviceSchema.index({ slug: 1 }, { sparse: true });
serviceSchema.index({ categoryId: 1, slug: 1 }, { sparse: true });
serviceSchema.index({ geoCoordinates: '2dsphere' });

const syncVariantMoney = (v) => {
    if (v.title && !v.name) v.name = v.title;
    if (v.name && !v.title) v.title = v.name;
    if (v.priceInPaise !== null && v.priceInPaise !== undefined && Number.isFinite(Number(v.priceInPaise))) {
        const paise = Math.max(0, Math.round(Number(v.priceInPaise)));
        v.priceInPaise = paise;
        v.pricePaise = paise;
        v.price = Math.round(paise) / 100;
    } else if (v.price !== null && v.price !== undefined && Number.isFinite(Number(v.price))) {
        const paise = Math.max(0, Math.round((Number(v.price) + Number.EPSILON) * 100));
        v.pricePaise = paise;
        v.priceInPaise = paise;
    }
    if (!v.slug && (v.title || v.name)) {
        v.slug = String(v.title || v.name)
            .trim()
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '');
    }
};

serviceSchema.pre('save', function () {
    if (!this.slug && this.title) {
        this.slug = String(this.title)
            .trim()
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '');
    }
    if (Number.isFinite(Number(this.price))) {
        this.basePricePaise = Math.round((Number(this.price) + Number.EPSILON) * 100);
    }
    if (Array.isArray(this.variants)) {
        for (const v of this.variants) syncVariantMoney(v);
    }
    if (Array.isArray(this.subServices)) {
        for (const sub of this.subServices) {
            if (sub.priceInPaise !== null && sub.priceInPaise !== undefined && Number.isFinite(Number(sub.priceInPaise))) {
                const paise = Math.max(0, Math.round(Number(sub.priceInPaise)));
                sub.priceInPaise = paise;
                sub.pricePaise = paise;
                sub.price = Math.round(paise) / 100;
            } else if (sub.price !== null && sub.price !== undefined && Number.isFinite(Number(sub.price))) {
                const paise = Math.max(0, Math.round((Number(sub.price) + Number.EPSILON) * 100));
                sub.pricePaise = paise;
                sub.priceInPaise = paise;
            }
            if (Array.isArray(sub.variants)) {
                for (const v of sub.variants) syncVariantMoney(v);
            }
        }
    }
});

const Service = mongoose.models.Service || mongoose.model('Service', serviceSchema);
export default Service;
