import mongoose from 'mongoose';

/**
 * Immutable per-booking payment finalization record.
 * Database-level unique indexes guarantee:
 *   1. The same booking can never produce a second successful payment transaction.
 *   2. Every stored payment reference is globally unique.
 */
const bookingPaymentRecordSchema = new mongoose.Schema(
    {
        bookingId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Booking',
            required: true,
            unique: true,
            index: true,
        },
        serviceOrderId: {
            type: String,
            default: '',
            trim: true,
        },
        providerId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
            required: true,
            index: true,
        },
        customerId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
            default: null,
        },
        amountPaise: {
            type: Number,
            required: true,
            min: 100,
        },
        currency: {
            type: String,
            default: 'INR',
            uppercase: true,
        },
        paymentMode: {
            type: String,
            enum: ['Online', 'Cash'],
            required: true,
        },
        paymentMethod: {
            type: String,
            default: 'upi',
            trim: true,
        },
        paymentReference: {
            type: String,
            required: true,
            unique: true,
            index: true,
            trim: true,
        },
        confirmationSource: {
            type: String,
            enum: [
                'SIMULATED_DEV_QR_COLLECTED',
                'RAZORPAY_VERIFIED',
                'BANK_VERIFIED',
                'CASH_CONFIRMED',
            ],
            required: true,
        },
        isSimulated: {
            type: Boolean,
            default: false,
        },
        ledgerMode: {
            type: String,
            enum: ['TEST', 'LIVE'],
            default: 'TEST',
            index: true,
        },
        confirmedAt: {
            type: Date,
            required: true,
            default: Date.now,
        },
        confirmedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
            required: true,
        },
        metadata: {
            type: mongoose.Schema.Types.Mixed,
            default: {},
        },
    },
    { timestamps: true }
);

const BookingPaymentRecord =
    mongoose.models.BookingPaymentRecord ||
    mongoose.model('BookingPaymentRecord', bookingPaymentRecordSchema);

export default BookingPaymentRecord;
