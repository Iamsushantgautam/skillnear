import mongoose from 'mongoose';

const supportMessageSchema = new mongoose.Schema(
    {
        threadId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'SupportThread',
            required: true,
            index: true,
        },
        bookingId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Booking',
            default: null,
            index: true,
        },
        senderId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
            required: true,
        },
        senderRole: {
            type: String,
            enum: ['customer', 'admin'],
            required: true,
        },
        text: {
            type: String,
            required: true,
            trim: true,
            maxlength: 2000,
        },
    },
    {
        collection: 'supportMessages',
        timestamps: { createdAt: true, updatedAt: false },
    }
);

supportMessageSchema.index({ threadId: 1, createdAt: 1 });

const SupportMessage =
    mongoose.models.SupportMessage ||
    mongoose.model('SupportMessage', supportMessageSchema);

export default SupportMessage;
