import mongoose from 'mongoose';

const billingAuditLogSchema = new mongoose.Schema(
    {
        action: {
            type: String,
            required: true,
            trim: true,
            index: true,
        },
        entityType: {
            type: String,
            enum: [
                'BILLING_RULE',
                'BILLING_SETTINGS',
                'PROVIDER_SETTLEMENT',
                'WITHDRAWAL',
                'LEDGER',
                'TRANSACTION_DELETION',
                'REFUND',
                'BOOKING_BILLING',
                'REMINDER',
                'BOOKING',
                'RECONCILIATION',
            ],
            required: true,
            index: true,
        },
        entityId: {
            type: String,
            trim: true,
            default: '',
        },
        actorId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
            default: null,
        },
        actorRole: {
            type: String,
            default: 'system',
        },
        reason: {
            type: String,
            trim: true,
            maxlength: 500,
            default: '',
        },
        before: {
            type: mongoose.Schema.Types.Mixed,
            default: null,
        },
        after: {
            type: mongoose.Schema.Types.Mixed,
            default: null,
        },
        metadata: {
            type: mongoose.Schema.Types.Mixed,
            default: null,
        },
    },
    {
        collection: 'billing_audit_logs',
        timestamps: true,
    }
);

billingAuditLogSchema.index({ createdAt: -1 });
billingAuditLogSchema.index({ entityType: 1, entityId: 1, createdAt: -1 });

const BillingAuditLog =
    mongoose.models.BillingAuditLog ||
    mongoose.model('BillingAuditLog', billingAuditLogSchema);
export default BillingAuditLog;
