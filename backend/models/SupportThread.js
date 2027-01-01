import mongoose from 'mongoose';

const supportThreadSchema = new mongoose.Schema(
    {
        ticketNumber: {
            type: String,
            trim: true,
            uppercase: true,
            maxlength: 24,
            default: '',
        },
        bookingId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Booking',
            default: null,
        },
        customerId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
            required: true,
            index: true,
        },
        clientRequestId: {
            type: String,
            trim: true,
            maxlength: 120,
            default: '',
        },
        subject: {
            type: String,
            trim: true,
            maxlength: 120,
            default: '',
        },
        issueCode: {
            type: String,
            trim: true,
            default: '',
        },
        issueLabel: {
            type: String,
            trim: true,
            maxlength: 120,
            default: '',
        },
        status: {
            type: String,
            enum: ['open', 'resolved'],
            default: 'open',
            index: true,
        },
        lastMessageText: {
            type: String,
            trim: true,
            maxlength: 2000,
            default: '',
        },
        lastMessageSenderRole: {
            type: String,
            enum: ['', 'customer', 'admin'],
            default: '',
        },
        lastMessageAt: {
            type: Date,
            default: null,
        },
        unreadForAdmin: {
            type: Number,
            default: 0,
            min: 0,
        },
        unreadForCustomer: {
            type: Number,
            default: 0,
            min: 0,
        },
        resolvedAt: {
            type: Date,
            default: null,
        },
        resolvedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
            default: null,
        },
    },
    {
        collection: 'supportThreads',
        timestamps: true,
    }
);

// Keep strictly one thread per (bookingId, customerId) when linked to a booking,
// while allowing multiple general (bookingId: null) support tickets per customer.
supportThreadSchema.index(
    { bookingId: 1, customerId: 1 },
    { unique: true, partialFilterExpression: { bookingId: { $type: 'objectId' } } }
);
supportThreadSchema.index(
    { customerId: 1, clientRequestId: 1 },
    { unique: true, partialFilterExpression: { clientRequestId: { $type: 'string', $gt: '' } } }
);
supportThreadSchema.index({ ticketNumber: 1 }, { sparse: true });
supportThreadSchema.index({ status: 1, lastMessageAt: -1 });

const SupportThread =
    mongoose.models.SupportThread ||
    mongoose.model('SupportThread', supportThreadSchema);

export default SupportThread;
