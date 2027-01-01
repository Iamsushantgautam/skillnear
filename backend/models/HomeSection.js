import mongoose from 'mongoose';

const homeCardSchema = new mongoose.Schema(
    {
        itemType: {
            type: String,
            enum: ['category', 'service', 'subService', 'variant'],
            required: true,
        },
        categoryId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Category',
            default: null,
        },
        serviceId: {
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
        customTitle: {
            type: String,
            default: '',
            trim: true,
        },
        customImage: {
            type: String,
            default: '',
            trim: true,
        },
        imagePreference: {
            type: String,
            enum: ['inherit', 'primary', 'secondary'],
            default: 'inherit',
        },
        displayOrder: {
            type: Number,
            default: 0,
        },
        isActive: {
            type: Boolean,
            default: true,
        },
    },
    { _id: true }
);

const homeImageSlideSchema = new mongoose.Schema(
    {
        image: {
            type: String,
            required: true,
            trim: true,
        },
        alt: {
            type: String,
            default: '',
            trim: true,
        },
        linkTo: {
            type: String,
            default: '',
            trim: true,
        },
        displayOrder: {
            type: Number,
            default: 0,
        },
        isActive: {
            type: Boolean,
            default: true,
        },
    },
    { _id: true }
);

const homeSectionSchema = new mongoose.Schema(
    {
        title: {
            type: String,
            required: true,
            trim: true,
        },
        subtitle: {
            type: String,
            default: '',
            trim: true,
        },
        sectionType: {
            type: String,
            enum: ['cards', 'images'],
            default: 'cards',
        },
        hideTitle: {
            type: Boolean,
            default: false,
        },
        displayOrder: {
            type: Number,
            default: 0,
        },
        isActive: {
            type: Boolean,
            default: true,
        },
        visibleCardsDesktop: {
            type: Number,
            default: 5,
            min: 2,
            max: 6,
        },
        maxCards: {
            type: Number,
            default: 10,
            min: 1,
            max: 30,
        },
        showArrows: {
            type: Boolean,
            default: true,
        },
        autoplay: {
            type: Boolean,
            default: false,
        },
        seeAllLabel: {
            type: String,
            default: 'See all',
            trim: true,
        },
        seeAllTo: {
            type: String,
            default: '',
            trim: true,
        },
        imagePreference: {
            type: String,
            enum: ['primary', 'secondary', 'auto'],
            default: 'primary',
        },
        hideWithoutImage: {
            type: Boolean,
            default: true,
        },
        cards: {
            type: [homeCardSchema],
            default: [],
        },
        images: {
            type: [homeImageSlideSchema],
            default: [],
        },
    },
    {
        collection: 'home_sections',
        timestamps: true,
    }
);

homeSectionSchema.index({ isActive: 1, displayOrder: 1, createdAt: 1 });

const HomeSection =
    mongoose.models.HomeSection || mongoose.model('HomeSection', homeSectionSchema);

export default HomeSection;
