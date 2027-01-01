import mongoose from 'mongoose';

const providerSettlementSchema = new mongoose.Schema(
    {
        settlementNumber: {
            type: String,
            required: true,
            trim: true,
            uppercase: true,
        },
        receiptNumber: {
            type: String,
            trim: true,
            uppercase: true,
            default: '',
        },
        providerId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
            required: true,
        },
        ledgerMode: {
            type: String,
            enum: ['LIVE', 'TEST'],
            default: 'LIVE',
            index: true,
        },
        amountPaise: {
            type: Number,
            required: true,
            min: 100,
        },
        currency: {
            type: String,
            default: 'INR',
        },
        outstandingBeforePaise: {
            type: Number,
            required: true,
            min: 0,
        },
        outstandingAfterPaise: {
            type: Number,
            default: null,
            min: 0,
        },
        settlementType: {
            type: String,
            enum: ['FULL', 'PARTIAL', 'MANUAL_RECONCILED'],
            default: 'FULL',
        },
        status: {
            type: String,
            enum: ['CREATED', 'PENDING', 'PAID', 'FAILED', 'CANCELLED', 'EXPIRED'],
            default: 'CREATED',
            index: true,
        },
        gateway: {
            // 'RAZORPAY' and 'SANDBOX_SIGNED' retained strictly read-only for historical audit documents
            type: String,
            enum: ['DIRECT_UPI', 'RAZORPAY', 'SANDBOX_SIGNED', 'MANUAL_ADMIN'],
            default: 'DIRECT_UPI',
        },
        upiVpa: {
            type: String,
            trim: true,
            default: '',
        },
        upiQrImageUrl: {
            type: String,
            default: '',
        },
        utrNumber: {
            type: String,
            trim: true,
            uppercase: true,
            default: '',
        },
        utrStatus: {
            type: String,
            enum: ['', 'PENDING_VERIFICATION', 'VERIFIED', 'REJECTED'],
            default: '',
        },
        utrSubmittedAt: {
            type: Date,
            default: null,
        },
        utrSubmittedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
            default: null,
        },
        utrRejectionReason: {
            type: String,
            trim: true,
            maxlength: 300,
            default: '',
        },
        utrHistory: {
            type: [
                {
                    utrNumber: { type: String, trim: true, uppercase: true, default: '' },
                    status: { type: String, default: 'PENDING_VERIFICATION' },
                    submittedAt: { type: Date, default: Date.now },
                    submittedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
                    reviewedAt: { type: Date, default: null },
                    reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
                    reason: { type: String, default: '' },
                },
            ],
            default: [],
        },
        gatewayOrderId: {
            type: String,
            trim: true,
        },
        gatewayPaymentId: {
            type: String,
            trim: true,
        },
        gatewaySignature: {
            type: String,
            select: false,
            default: '',
        },
        idempotencyKey: {
            type: String,
            trim: true,
        },
        failureReason: {
            type: String,
            trim: true,
            maxlength: 300,
            default: '',
        },
        notes: {
            type: String,
            trim: true,
            maxlength: 500,
            default: '',
        },
        paidAt: {
            type: Date,
            default: null,
        },
        expiresAt: {
            type: Date,
            default: null,
        },
        cancelledAt: {
            type: Date,
            default: null,
        },
        expiredAt: {
            type: Date,
            default: null,
        },
        verifiedAt: {
            type: Date,
            default: null,
        },
        verifiedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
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
        refundReference: {
            type: String,
            trim: true,
            default: '',
        },
        gatewayRefundId: {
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
        collection: 'provider_settlements',
        timestamps: true,
    }
);

providerSettlementSchema.index({ settlementNumber: 1 }, { unique: true });
providerSettlementSchema.index({ providerId: 1, ledgerMode: 1, status: 1, createdAt: -1 });
providerSettlementSchema.index({ providerId: 1, createdAt: -1 });
providerSettlementSchema.index(
    { providerId: 1, ledgerMode: 1, amountPaise: 1 },
    {
        unique: true,
        partialFilterExpression: { status: { $in: ['CREATED', 'PENDING'] } },
    }
);
providerSettlementSchema.index(
    { gatewayOrderId: 1 },
    { unique: true, partialFilterExpression: { gatewayOrderId: { $type: 'string' } } }
);
providerSettlementSchema.index(
    { gatewayPaymentId: 1 },
    { unique: true, partialFilterExpression: { gatewayPaymentId: { $type: 'string' } } }
);
providerSettlementSchema.index(
    { utrNumber: 1 },
    { unique: true, partialFilterExpression: { utrNumber: { $type: 'string', $gt: '' } } }
);
providerSettlementSchema.index(
    { providerId: 1, idempotencyKey: 1 },
    { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } }
);

const ProviderSettlement =
    mongoose.models.ProviderSettlement ||
    mongoose.model('ProviderSettlement', providerSettlementSchema);
export default ProviderSettlement;
