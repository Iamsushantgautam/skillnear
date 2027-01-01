import mongoose from 'mongoose';

const invoiceItemSchema = new mongoose.Schema(
    {
        serviceItemId: { type: String, trim: true, default: '' },
        serviceGroupId: { type: String, trim: true, default: '' },
        subServiceId: { type: String, trim: true, default: '' },
        variantId: { type: String, trim: true, default: '' },
        category: { type: String, default: '', trim: true },
        serviceImage: { type: String, default: '', trim: true },
        leafName: { type: String, default: '', trim: true },
        title: { type: String, required: true, trim: true },
        variant: { type: String, default: '', trim: true },
        quantity: { type: Number, required: true, min: 1 },
        unitRatePaise: { type: Number, required: true, min: 0 },
        durationMinutes: { type: Number, default: null, min: 0 },
        durationLabel: { type: String, default: '', trim: true },
        amountPaise: { type: Number, required: true, min: 0 },
        professionSnapshot: {
            type: [
                {
                    _id: false,
                    professionId: { type: String, default: '' },
                    name: { type: String, default: '' },
                    slug: { type: String, default: '' },
                },
            ],
            default: [],
        },
    },
    { _id: false }
);

const invoiceAdjustmentSchema = new mongoose.Schema(
    {
        type: { type: String, enum: ['refund', 'adjustment'], required: true },
        amountPaise: { type: Number, required: true, min: 0 },
        reason: { type: String, default: '', trim: true },
        reference: { type: String, default: '', trim: true },
        createdAt: { type: Date, default: Date.now },
        createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    },
    { _id: true }
);

const invoiceSchema = new mongoose.Schema(
    {
        invoiceNumber: {
            type: String,
            required: true,
            trim: true,
            uppercase: true,
        },
        bookingId: {
            type: mongoose.Schema.Types.ObjectId,
            required: true,
            ref: 'Booking',
        },
        serviceId: {
            type: String,
            required: true,
            trim: true,
        },
        customerId: {
            type: mongoose.Schema.Types.ObjectId,
            required: true,
            ref: 'User',
        },
        providerId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
            default: null,
        },
        issuedAt: {
            type: Date,
            required: true,
            default: Date.now,
        },
        status: {
            type: String,
            enum: ['ISSUED', 'ADJUSTED', 'VOID'],
            default: 'ISSUED',
        },
        currency: {
            type: String,
            default: 'INR',
        },
        issuer: {
            businessName: { type: String, default: 'SkillNear' },
            supportEmail: { type: String, default: 'support@skillnear.in' },
            address: { type: String, default: '' },
            gstin: { type: String, default: '' },
        },
        customerSnapshot: {
            name: { type: String, default: '' },
            email: { type: String, default: '' },
            address: { type: String, default: '' },
        },
        providerSnapshot: {
            name: { type: String, default: '' },
            professionName: { type: String, default: '' },
            professionSlug: { type: String, default: '' },
        },
        categoryName: { type: String, default: '' },
        bookingMode: {
            type: String,
            enum: ['FIXED_PRICE', 'HOURLY_PROVIDER'],
            default: 'FIXED_PRICE',
        },
        serviceDate: { type: Date, default: null },
        timeSlot: { type: String, default: '' },
        serviceLocation: { type: String, default: '' },
        serviceStartedAt: { type: Date, default: null },
        serviceCompletedAt: { type: Date, default: null },
        estimatedDurationMinutes: { type: Number, default: null, min: 0 },
        actualDurationMinutes: { type: Number, default: null, min: 0 },
        items: { type: [invoiceItemSchema], default: [] },
        subtotalPaise: { type: Number, required: true, min: 0 },
        discountPaise: { type: Number, default: 0, min: 0 },
        platformFeePaise: { type: Number, default: 0, min: 0 },
        taxPaise: { type: Number, default: 0, min: 0 },
        taxRate: { type: Number, default: 0, min: 0 },
        feeBreakdown: {
            type: [
                {
                    _id: false,
                    ruleKey: { type: String, trim: true, default: '' },
                    label: { type: String, trim: true, default: '' },
                    type: { type: String, trim: true, default: '' },
                    taxInclusion: { type: String, trim: true, default: 'EXCLUSIVE' },
                    amountPaise: { type: Number, required: true, min: 0 },
                },
            ],
            default: [],
        },
        totalDuePaise: { type: Number, required: true, min: 0 },
        amountPaidPaise: { type: Number, default: 0, min: 0 },
        outstandingPaise: { type: Number, default: 0, min: 0 },
        refundedPaise: { type: Number, default: 0, min: 0 },
        paymentMethod: { type: String, default: '' },
        paymentStatus: { type: String, default: 'pending' },
        paymentReference: { type: String, default: '' },
        gatewayOrderId: { type: String, trim: true, default: '' },
        gatewayPaymentId: { type: String, trim: true, default: '' },
        gatewayRefundId: { type: String, trim: true, default: '' },
        hiddenFromActive: { type: Boolean, default: false, index: true },
        billingNotes: { type: String, default: 'Computer-generated invoice. No signature required.' },
        adjustments: { type: [invoiceAdjustmentSchema], default: [] },
    },
    {
        collection: 'invoices',
        timestamps: true,
    }
);

invoiceSchema.index({ invoiceNumber: 1 }, { unique: true });
invoiceSchema.index({ bookingId: 1 }, { unique: true });
invoiceSchema.index({ serviceId: 1 });
invoiceSchema.index({ customerId: 1, issuedAt: -1 });
invoiceSchema.index({ providerId: 1, issuedAt: -1 });

const Invoice = mongoose.models.Invoice || mongoose.model('Invoice', invoiceSchema);
export default Invoice;
