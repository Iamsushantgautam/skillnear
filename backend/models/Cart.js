import mongoose from 'mongoose';

const cartItemSchema = new mongoose.Schema(
    {
        categoryId: { type: String, default: '' },
        serviceGroupId: { type: String, default: '' },
        serviceId: { type: String, required: true, trim: true },
        subServiceId: { type: String, default: '', trim: true },
        serviceTitle: { type: String, default: '' },
        subServiceTitle: { type: String, default: '' },
        variantTitle: { type: String, default: '' },
        leafName: { type: String, default: '' },
        image: { type: String, default: '' },
        secondaryImage: { type: String, default: '' },
        serviceImage: { type: String, default: '' },
        category: { type: String, default: '' },
        selectedLocation: { type: String, default: 'Lucknow' },
        providerId: { type: String, default: '' },
        providerName: { type: String, default: '' },
        variantId: { type: String, default: 'base', trim: true },
        variantName: { type: String, default: 'Standard service' },
        unitPrice: { type: Number, required: true, min: 0 },
        currency: { type: String, default: 'INR' },
        duration: { type: String, default: '' },
        pricingBasis: { type: String, default: '' },
        isConsultation: { type: Boolean, default: false },
        maxQuantity: { type: Number, default: 10, min: 1, max: 10 },
        isAvailable: { type: Boolean, default: true },
        quantity: { type: Number, required: true, min: 1, max: 10 },
    },
    { _id: false }
);

const cartSchema = new mongoose.Schema(
    {
        user: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
            required: true,
            unique: true,
            index: true,
        },
        items: {
            type: [cartItemSchema],
            default: [],
        },
        version: {
            type: Number,
            default: 1,
            min: 1,
        },
        updatedByDeviceId: {
            type: String,
            default: '',
        },
    },
    { timestamps: true }
);

const Cart = mongoose.models.Cart || mongoose.model('Cart', cartSchema);

export default Cart;
