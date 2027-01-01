import mongoose from 'mongoose';

const billingRuleScopeSchema = new mongoose.Schema(
    {
        level: {
            type: String,
            enum: ['GLOBAL', 'CATEGORY', 'SERVICE', 'LOCATION'],
            default: 'GLOBAL',
        },
        categoryIds: {
            type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Category' }],
            default: [],
        },
        serviceIds: {
            type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Service' }],
            default: [],
        },
        cities: {
            type: [{ type: String, trim: true }],
            default: [],
        },
        pincodes: {
            type: [{ type: String, trim: true }],
            default: [],
        },
        bookingModes: {
            type: [{ type: String, enum: ['FIXED_PRICE', 'HOURLY_PROVIDER'] }],
            default: [],
        },
    },
    { _id: false }
);

const billingRuleSchema = new mongoose.Schema(
    {
        ruleKey: {
            type: String,
            required: true,
            trim: true,
            lowercase: true,
        },
        version: {
            type: Number,
            default: 1,
            min: 1,
        },
        name: {
            type: String,
            required: true,
            trim: true,
            maxlength: 100,
        },
        description: {
            type: String,
            trim: true,
            maxlength: 300,
            default: '',
        },
        type: {
            type: String,
            enum: [
                'GST',
                'TAX',
                'PLATFORM_FEE',
                'COMMISSION',
                'SERVICE_CHARGE',
                'HANDLING_FEE',
                'CUSTOM_FEE',
            ],
            required: true,
        },
        valueType: {
            type: String,
            enum: ['PERCENTAGE', 'FIXED_PAISE'],
            required: true,
        },
        // Stored in basis points (100 bps = 1%, 1800 bps = 18%) to avoid floating-point drift
        rateBps: {
            type: Number,
            default: 0,
            min: 0,
            max: 10000,
        },
        fixedPaise: {
            type: Number,
            default: 0,
            min: 0,
        },
        calculationBase: {
            type: String,
            enum: [
                'ITEM_SUBTOTAL',
                'TAXABLE_SUBTOTAL',
                'CUSTOMER_PRE_TAX',
                'TOTAL_INCLUDING_FEES',
            ],
            default: 'ITEM_SUBTOTAL',
        },
        taxInclusion: {
            type: String,
            enum: ['EXCLUSIVE', 'INCLUSIVE'],
            default: 'EXCLUSIVE',
        },
        payer: {
            type: String,
            enum: ['CUSTOMER', 'PROVIDER', 'COMPANY'],
            default: 'CUSTOMER',
        },
        recipient: {
            type: String,
            enum: ['COMPANY', 'TAX_AUTHORITY', 'PROVIDER'],
            default: 'COMPANY',
        },
        // Explicitly controls statutory remittance liability without assuming every GST rule is a provider deduction
        remittedBy: {
            type: String,
            enum: ['COMPANY', 'PROVIDER', 'NONE'],
            default: 'COMPANY',
        },
        scope: {
            type: billingRuleScopeSchema,
            default: () => ({ level: 'GLOBAL' }),
        },
        priority: {
            type: Number,
            default: 100,
            min: 0,
            max: 1000,
        },
        conflictGroup: {
            type: String,
            trim: true,
            lowercase: true,
            default: '',
        },
        effectiveFrom: {
            type: Date,
            default: Date.now,
        },
        effectiveTo: {
            type: Date,
            default: null,
        },
        status: {
            type: String,
            enum: ['DRAFT', 'PUBLISHED', 'INACTIVE', 'ARCHIVED'],
            default: 'DRAFT',
            index: true,
        },
        publishedAt: {
            type: Date,
            default: null,
        },
        publishedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
            default: null,
        },
        updatedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
            default: null,
        },
    },
    {
        collection: 'billing_rules',
        timestamps: true,
    }
);

billingRuleSchema.index({ ruleKey: 1 }, { unique: true });
billingRuleSchema.index({ status: 1, priority: 1, effectiveFrom: 1 });
billingRuleSchema.index({ 'scope.level': 1, status: 1 });

const BillingRule =
    mongoose.models.BillingRule || mongoose.model('BillingRule', billingRuleSchema);
export default BillingRule;
