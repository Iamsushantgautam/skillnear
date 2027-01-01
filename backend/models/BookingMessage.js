import mongoose from 'mongoose';

const bookingMessageSchema = new mongoose.Schema(
    {
        bookingId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Booking',
            required: true,
            index: true,
        },
        senderId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
            required: true,
        },
        senderRole: {
            type: String,
            enum: ['customer', 'provider'],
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
        collection: 'bookingMessages',
        timestamps: { createdAt: true, updatedAt: false },
    }
);

bookingMessageSchema.index({ bookingId: 1, createdAt: 1 });

const BookingMessage =
    mongoose.models.BookingMessage ||
    mongoose.model('BookingMessage', bookingMessageSchema);

export default BookingMessage;
