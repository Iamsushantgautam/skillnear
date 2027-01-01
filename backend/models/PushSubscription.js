import mongoose from 'mongoose';

const pushSubscriptionSchema = new mongoose.Schema(
    {
        userId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
            required: true,
            index: true,
        },
        installationId: {
            type: String,
            required: true,
            trim: true,
            maxlength: 128,
        },
        appType: {
            type: String,
            enum: ['CUSTOMER', 'PROVIDER'],
            required: true,
            default: 'CUSTOMER',
        },
        sessionId: {
            type: String,
            default: '',
            trim: true,
        },
        endpoint: {
            type: String,
            required: true,
            trim: true,
        },
        keys: {
            p256dh: { type: String, required: true },
            auth: { type: String, required: true },
        },
        userAgent: {
            type: String,
            default: '',
            maxlength: 400,
        },
        status: {
            type: String,
            enum: ['active', 'revoked', 'expired'],
            default: 'active',
        },
        lastError: {
            type: String,
            default: '',
            maxlength: 300,
        },
        lastSuccessAt: {
            type: Date,
        },
    },
    {
        collection: 'pushSubscriptions',
        timestamps: true,
    }
);

pushSubscriptionSchema.index({ endpoint: 1, appType: 1 }, { unique: true });
pushSubscriptionSchema.index({ userId: 1, appType: 1, status: 1 });
pushSubscriptionSchema.index({ userId: 1, installationId: 1, appType: 1 });
pushSubscriptionSchema.index({ sessionId: 1 });

const PushSubscription =
    mongoose.models.PushSubscription ||
    mongoose.model('PushSubscription', pushSubscriptionSchema);

export default PushSubscription;
