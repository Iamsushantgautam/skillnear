import mongoose from 'mongoose';

const galleryImageSchema = new mongoose.Schema(
    {
        url: { type: String, required: true, trim: true },
        alt: { type: String, default: '', trim: true },
        isCover: { type: Boolean, default: false },
        displayOrder: { type: Number, default: 0 },
    },
    { _id: true }
);

const bannerSlideSchema = new mongoose.Schema(
    {
        url: { type: String, required: true, trim: true },
        alt: { type: String, default: '', trim: true },
        title: { type: String, default: '', trim: true },
        description: { type: String, default: '', trim: true },
        displayOrder: { type: Number, default: 0 },
    },
    { _id: true }
);

const processStepSchema = new mongoose.Schema(
    {
        title: { type: String, required: true, trim: true },
        description: { type: String, default: '', trim: true },
        image: { type: String, default: '', trim: true },
        displayOrder: { type: Number, default: 0 },
    },
    { _id: true }
);

const promiseItemSchema = new mongoose.Schema(
    {
        title: { type: String, required: true, trim: true },
        description: { type: String, default: '', trim: true },
        icon: { type: String, default: 'shield', trim: true },
        image: { type: String, default: '', trim: true },
        displayOrder: { type: Number, default: 0 },
    },
    { _id: true }
);

const faqItemSchema = new mongoose.Schema(
    {
        question: { type: String, required: true, trim: true },
        answer: { type: String, required: true, trim: true },
        displayOrder: { type: Number, default: 0 },
    },
    { _id: true }
);

const serviceDetailSchema = new mongoose.Schema(
    {
        serviceId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Service',
            required: true,
            index: true,
        },
        // 'base' for standalone/consultation/group-level items, or the exact subService._id string
        subServiceId: {
            type: String,
            required: true,
            default: 'base',
            trim: true,
        },
        displayDescription: {
            type: String,
            default: '',
            trim: true,
        },
        galleryImages: {
            type: [galleryImageSchema],
            default: [],
        },
        coverBanner: {
            enabled: { type: Boolean, default: false },
            images: { type: [bannerSlideSchema], default: [] },
        },
        howItWorks: {
            visible: { type: Boolean, default: true },
            title: { type: String, default: 'How it works', trim: true },
            displayOrder: { type: Number, default: 1 },
            image: { type: String, default: '', trim: true },
            imagesEnabled: { type: Boolean, default: true },
            images: { type: [bannerSlideSchema], default: [] },
            steps: { type: [processStepSchema], default: [] },
        },
        topTechnicians: {
            visible: { type: Boolean, default: true },
            title: { type: String, default: 'Top technicians', trim: true },
            displayOrder: { type: Number, default: 2 },
            image: { type: String, default: '', trim: true },
            headline: { type: String, default: '', trim: true },
            description: { type: String, default: '', trim: true },
            showEligibleProviders: { type: Boolean, default: true },
        },
        ourPromises: {
            visible: { type: Boolean, default: true },
            title: { type: String, default: 'Our promises', trim: true },
            displayOrder: { type: Number, default: 3 },
            image: { type: String, default: '', trim: true },
            items: { type: [promiseItemSchema], default: [] },
        },
        faqs: {
            visible: { type: Boolean, default: true },
            title: { type: String, default: 'Frequently asked questions', trim: true },
            displayOrder: { type: Number, default: 4 },
            image: { type: String, default: '', trim: true },
            items: { type: [faqItemSchema], default: [] },
        },
        reviews: {
            visible: { type: Boolean, default: true },
            title: { type: String, default: 'Customer reviews', trim: true },
            displayOrder: { type: Number, default: 5 },
        },
        updatedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
            default: null,
        },
    },
    {
        collection: 'serviceDetails',
        timestamps: true,
    }
);

serviceDetailSchema.index({ serviceId: 1, subServiceId: 1 }, { unique: true });

const ServiceDetail =
    mongoose.models.ServiceDetail || mongoose.model('ServiceDetail', serviceDetailSchema);

export default ServiceDetail;
