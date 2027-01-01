import mongoose from 'mongoose';

const billingRuleVersionSchema = new mongoose.Schema(
    {
        ruleId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'BillingRule',
            required: true,
            index: true,
        },
        ruleKey: {
            type: String,
            required: true,
            trim: true,
            lowercase: true,
        },
        version: {
            type: Number,
            required: true,
            min: 1,
        },
        action: {
            type: String,
            enum: ['PUBLISHED', 'DEACTIVATED', 'ARCHIVED'],
            required: true,
        },
        snapshot: {
            type: mongoose.Schema.Types.Mixed,
            required: true,
        },
        changedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
            default: null,
        },
        reason: {
            type: String,
            trim: true,
            maxlength: 300,
            default: '',
        },
    },
    {
        collection: 'billing_rule_versions',
        timestamps: true,
    }
);

billingRuleVersionSchema.index({ ruleId: 1, version: -1 });
billingRuleVersionSchema.index({ ruleKey: 1, version: -1 });

const BillingRuleVersion =
    mongoose.models.BillingRuleVersion ||
    mongoose.model('BillingRuleVersion', billingRuleVersionSchema);
export default BillingRuleVersion;
