import mongoose from 'mongoose';

const billingSettingsSchema = new mongoose.Schema(
    {
        _id: {
            type: String,
            default: 'global',
        },
        version: {
            type: Number,
            default: 1,
            min: 1,
        },
        settlementRestrictionEnabled: {
            type: Boolean,
            default: false,
        },
        // Default Rs. 1,000 limit in integer paise
        maxOutstandingDuePaise: {
            type: Number,
            default: 100000,
            min: 0,
        },
        // Optional warning threshold below the maximum limit
        warningThresholdPaise: {
            type: Number,
            default: 70000,
            min: 0,
        },
        allowPartialSettlement: {
            type: Boolean,
            default: true,
        },
        minPartialSettlementPaise: {
            type: Number,
            default: 10000,
            min: 100,
        },
        // Authoritative baseline rates (basis points: 100 bps = 1%). Must be explicitly saved by admin; null means unconfigured.
        defaultCustomerTaxBps: {
            type: Number,
            default: null,
            min: 0,
            max: 10000,
        },
        defaultProviderCommissionBps: {
            type: Number,
            default: null,
            min: 0,
            max: 10000,
        },
        currency: {
            type: String,
            default: 'INR',
        },
        updatedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
            default: null,
        },
    },
    {
        collection: 'billing_settings',
        timestamps: true,
    }
);

const BillingSettings =
    mongoose.models.BillingSettings ||
    mongoose.model('BillingSettings', billingSettingsSchema);
export default BillingSettings;
