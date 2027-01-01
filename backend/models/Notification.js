import mongoose from 'mongoose';

const notificationSchema = new mongoose.Schema(
    {
        recipient: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
            required: true,
        },
        userId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
        },
        sender: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
        },
        appType: {
            type: String,
            enum: ['CUSTOMER', 'PROVIDER', 'ADMIN', 'ALL'],
            default: 'CUSTOMER',
            index: true,
        },
        eventId: {
            type: String,
            trim: true,
            maxlength: 180,
        },
        pushStatus: {
            type: String,
            enum: ['pending', 'sent', 'skipped', 'failed'],
            default: 'skipped',
        },
        meta: {
            type: mongoose.Schema.Types.Mixed,
            default: undefined,
        },
        type: {
            type: String,
            enum: [
                'booking_request',
                'booking_accepted',
                'booking_rejected',
                'booking_update',
                'payment_confirmed',
                'provider_approved',
                'withdrawal_status',
                'system',
                'new_message',
                'service_update',
            ],
            required: true,
        },
        title: {
            type: String,
            required: true,
        },
        message: {
            type: String,
            required: true,
        },
        relatedEntityId: {
            type: String,
            default: '',
        },
        relatedEntityType: {
            type: String,
            default: '',
        },
        link: {
            type: String,
        },
        clearedForApps: { type: [String], enum: ['CUSTOMER', 'PROVIDER'], default: [] },
        isRead: {
            type: Boolean,
            default: false,
        },
        readAt: {
            type: Date,
        },
    },
    {
        collection: 'notifications',
        timestamps: true,
    }
);

notificationSchema.index({ recipient: 1, isRead: 1, createdAt: -1 });
notificationSchema.index({ recipient: 1, appType: 1, isRead: 1, createdAt: -1 });
notificationSchema.index({ appType: 1, type: 1, relatedEntityType: 1, relatedEntityId: 1 });
notificationSchema.index({ userId: 1, isRead: 1, createdAt: -1 });
notificationSchema.index(
    { eventId: 1 },
    { unique: true, partialFilterExpression: { eventId: { $type: 'string' } } }
);

notificationSchema.pre('save', function () {
    if (this.recipient && !this.userId) this.userId = this.recipient;
    if (this.userId && !this.recipient) this.recipient = this.userId;
    if (this.isRead && !this.readAt) this.readAt = new Date();
});

const Notification = mongoose.models.Notification || mongoose.model('Notification', notificationSchema);
export default Notification;
