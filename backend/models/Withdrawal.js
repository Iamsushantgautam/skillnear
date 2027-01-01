import mongoose from 'mongoose';

const withdrawalSchema = new mongoose.Schema(
    {
        user: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
            required: true,
        },
        providerId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
        },
        amount: {
            type: Number,
            required: true,
            min: 1,
        },
        amountPaise: {
            type: Number,
            min: 100,
        },
        currency: {
            type: String,
            default: 'INR',
        },
        ledgerMode: {
            type: String,
            enum: ['LIVE', 'TEST'],
            default: 'LIVE',
            index: true,
        },
        status: {
            type: String,
            enum: ['pending', 'approved', 'processing', 'paid', 'successful', 'rejected', 'cancelled'],
            default: 'pending',
        },
        method: {
            type: String,
            required: true,
        },
        payoutMethodReference: {
            type: String,
            default: '',
        },
        details: {
            type: String,
            required: true,
        },
        referenceId: { type: String, trim: true, default: '' },
        transactionReference: {
            type: String,
            default: '',
        },
        idempotencyKey: {
            type: String,
            trim: true,
        },
        requestedAt: {
            type: Date,
            default: Date.now,
        },
        processedAt: {
            type: Date,
        },
        processedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
        },
        rejectionReason: {
            type: String,
            default: '',
        },
        cancelledAt: {
            type: Date,
            default: null,
        },
        isDeleted: {
            type: Boolean,
            default: false,
            index: true,
        },
        hiddenFromActive: {
            type: Boolean,
            default: false,
            index: true,
        },
        deletedAt: {
            type: Date,
            default: null,
        },
        deletedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
            default: null,
        },
        deletionReason: {
            type: String,
            trim: true,
            maxlength: 500,
            default: '',
        },
        deletionOperationId: {
            type: String,
            trim: true,
            default: '',
        },
        deletionConfirmationMode: {
            type: String,
            trim: true,
            default: '',
        },
        recoveryReference: {
            type: String,
            trim: true,
            default: '',
        },
        reversedAt: {
            type: Date,
            default: null,
        },
    },
    {
        collection: 'withdrawals',
        timestamps: true,
    }
);

withdrawalSchema.index({ user: 1, ledgerMode: 1, createdAt: -1 });
withdrawalSchema.index({ user: 1, createdAt: -1 });
withdrawalSchema.index({ status: 1, createdAt: -1 });
withdrawalSchema.index(
    { user: 1, idempotencyKey: 1 },
    { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } }
);

withdrawalSchema.pre('save', function () {
    if (this.user && !this.providerId) this.providerId = this.user;
    if (this.method && !this.payoutMethodReference) this.payoutMethodReference = this.method;
    this.amountPaise = Math.round((Number(this.amount || 0) + Number.EPSILON) * 100);
});

const Withdrawal = mongoose.models.Withdrawal || mongoose.model('Withdrawal', withdrawalSchema);
export default Withdrawal;
