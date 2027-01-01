import mongoose from 'mongoose';

const heroCategoryItemSchema = new mongoose.Schema(
    {
        categoryId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Category',
            required: true,
        },
        serviceId: { type: mongoose.Schema.Types.ObjectId, ref: 'Service', default: null },
        subServiceId: { type: String, default: '', trim: true },
        label: {
            type: String,
            default: '',
            trim: true,
        },
        displayOrder: {
            type: Number,
            default: 0,
        },
    },
    { _id: false }
);

const heroConfigSchema = new mongoose.Schema(
    {
        key: {
            type: String,
            required: true,
            unique: true,
            default: 'default',
        },
        primaryTitle: { type: String, default: 'Browse by category', trim: true },
        mobileTitle: { type: String, default: 'Popular Services', trim: true },
        primarySubtitle: { type: String, default: 'Pick a trade to compare professionals charging per hour', trim: true },
        primaryCategories: {
            type: [heroCategoryItemSchema],
            default: [],
        },
        secondaryTitle: {
            type: String,
            default: 'Smart Home Services',
            trim: true,
        },
        secondaryCategories: {
            type: [heroCategoryItemSchema],
            default: [],
        },
    },
    {
        collection: 'hero_config',
        timestamps: true,
    }
);

const HeroConfig = mongoose.models.HeroConfig || mongoose.model('HeroConfig', heroConfigSchema);

export default HeroConfig;
