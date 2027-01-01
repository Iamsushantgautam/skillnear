import mongoose from 'mongoose';

const ledgerBreakdownItemSchema = new mongoose.Schema(
    {
        ruleKey: { type: String, trim: true, default: '' },
        ruleName: { type: String, trim: true, default: '' },
        type: { type: String, trim: true, default: '' },
        amountPaise: { type: Number, required: true, min: 0 },
        payer: { type: String, trim: true, default: '' },
        recipient: { type: String, trim: true, default: '' },
        remittedBy: { type: String, trim: true, default: '' },
    },
    { _id: false }
);

/**
 * Append-only immutable provider financial ledger.
 * Historical entries are never overwritten; corrections and refunds create new reversal entries.
 */
const providerLedgerEntrySchema = new mongoose.Schema(
    {
        eventId: {
            type: String,
            required: true,
            trim: true,
        },
        providerId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
            required: true,
        },
        bookingId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Booking',
            default: null,
        },
        serviceId: {
            type: String,
            trim: true,
            default: '',
        },
        settlementId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'ProviderSettlement',
            default: null,
        },
        withdrawalId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Withdrawal',
            default: null,
        },
        transactionRef: {
            type: String,
            trim: true,
            default: '',
        },
        gatewayOrderId: {
            type: String,
            trim: true,
            default: '',
        },
        gatewayPaymentId: {
            type: String,
            trim: true,
            default: '',
        },
        gatewayRefundId: {
            type: String,
            trim: true,
            default: '',
        },
        hiddenFromActive: {
            type: Boolean,
            default: false,
            index: true,
        },
        entryType: {
            type: String,
            enum: [
                'BOOKING_CASH_COLLECTED',
                'BOOKING_ONLINE_COLLECTED',
                'COMPANY_DUE_ACCRUED',
                'COMPANY_DUE_OFFSET_ONLINE',
                'PROVIDER_NET_EARNING_CREDITED',
                'ONLINE_PAYOUT_CREDITED',
                'SETTLEMENT_PAYMENT_VERIFIED',
                'WITHDRAWAL_RESERVED',
                'WITHDRAWAL_PAID',
                'WITHDRAWAL_REVERSED',
                'REFUND_ADJUSTMENT',
                'ADMIN_ADJUSTMENT',
            ],
            required: true,
        },
        ledgerMode: {
            type: String,
            enum: ['LIVE', 'TEST'],
            default: 'LIVE',
            index: true,
        },
        bucket: {
            type: String,
            enum: [
                'CASH_COLLECTED',
                'ONLINE_COLLECTED',
                'NET_EARNINGS',
                'COMPANY_DUES',
                'ONLINE_PAYOUT',
                'SETTLEMENT_PAID',
                'WITHDRAWALS_PAID',
            ],
            required: true,
        },
        direction: {
            type: String,
            enum: ['CREDIT', 'DEBIT'],
            required: true,
        },
        amountPaise: {
            type: Number,
            required: true,
            min: 1,
        },
        currency: {
            type: String,
            default: 'INR',
        },
        breakdown: {
            type: [ledgerBreakdownItemSchema],
            default: [],
        },
        notes: {
            type: String,
            trim: true,
            maxlength: 500,
            default: '',
        },
        createdBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
            default: null,
        },
        metadata: {
            type: mongoose.Schema.Types.Mixed,
            default: null,
        },
    },
    {
        collection: 'provider_ledger_entries',
        timestamps: true,
    }
);

providerLedgerEntrySchema.index({ eventId: 1 }, { unique: true });
providerLedgerEntrySchema.index({ providerId: 1, ledgerMode: 1, hiddenFromActive: 1, createdAt: -1 });
providerLedgerEntrySchema.index({ providerId: 1, ledgerMode: 1, bucket: 1, createdAt: -1 });
providerLedgerEntrySchema.index({ providerId: 1, ledgerMode: 1, createdAt: -1 });
providerLedgerEntrySchema.index({ providerId: 1, bucket: 1, createdAt: -1 });
providerLedgerEntrySchema.index({ providerId: 1, createdAt: -1 });
providerLedgerEntrySchema.index({ gatewayPaymentId: 1 }, { sparse: true });
providerLedgerEntrySchema.index({ gatewayOrderId: 1 }, { sparse: true });
providerLedgerEntrySchema.index({ bookingId: 1 });
providerLedgerEntrySchema.index({ bookingId: 1, entryType: 1, ledgerMode: 1 });
providerLedgerEntrySchema.index({ serviceId: 1 });
providerLedgerEntrySchema.index({ settlementId: 1 });

const ProviderLedgerEntry =
    mongoose.models.ProviderLedgerEntry ||
    mongoose.model('ProviderLedgerEntry', providerLedgerEntrySchema);
export default ProviderLedgerEntry;
