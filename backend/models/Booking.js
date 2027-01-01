import mongoose from 'mongoose';
import {
    generateServiceOrderId,
    assignUniqueIdsToBookingItems,
} from '../utils/bookingIds.js';
import {
    computeActiveSlotKey,
    isBookingActiveStatus,
} from '../utils/bookingStatus.js';

const bookingSchema = new mongoose.Schema(
    {
        serviceOrderId: {
            type: String,
            trim: true,
        },
        invoiceNumber: {
            type: String,
            trim: true,
            uppercase: true,
        },
        invoiceId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Invoice',
            default: null,
        },
        invoiceIssued: {
            type: Boolean,
            default: false,
        },
        invoiceIssuedAt: {
            type: Date,
            default: null,
        },
        user: {
            type: mongoose.Schema.Types.ObjectId,
            required: true,
            ref: 'User',
        },
        customerId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
        },
        bookingMode: {
            type: String,
            enum: ['FIXED_PRICE', 'HOURLY_PROVIDER'],
            default: 'FIXED_PRICE',
            index: true,
        },
        providerOfferingId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'ProviderOffering',
            default: null,
        },
        preferredProvider: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
            default: null,
        },
        bookingSource: {
            type: String,
            trim: true,
            default: 'AUTO_MATCH',
        },
        service: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Service',
            default: null,
        },
        serviceTitleSnapshot: {
            type: String,
            default: '',
        },
        variantTitleSnapshot: {
            type: String,
            default: '',
        },
        hourlyRateInPaise: {
            type: Number,
            min: 0,
        },
        durationMinutes: {
            type: Number,
            min: 0,
        },
        scheduledStart: {
            type: Date,
        },
        scheduledEnd: {
            type: Date,
        },
        platformFeePaise: {
            type: Number,
            default: 0,
            min: 0,
        },
        discountPaise: {
            type: Number,
            default: 0,
            min: 0,
        },
        amountPaidPaise: {
            type: Number,
            default: 0,
            min: 0,
        },
        refundedPaise: {
            type: Number,
            default: 0,
            min: 0,
        },
        estimatedDurationMinutes: {
            type: Number,
            min: 0,
        },
        rejectionReason: {
            type: String,
            default: '',
        },
        notes: {
            type: String,
            trim: true,
            maxlength: 500,
            default: '',
        },
        provider: {
            type: mongoose.Schema.Types.ObjectId,
            required: true,
            ref: 'User',
        },
        notifiedProviders: {
            type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
            default: [],
        },
        declinedProviders: {
            type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
            default: [],
        },
        date: {
            type: Date,
            required: true,
        },
        timeSlot: {
            type: String,
            required: true,
        },
        address: {
            street: String,
            locality: String,
            city: String,
            state: String,
            zipCode: String,
            pincode: String,
            googleMapLink: String,
            lat: Number,
            lng: Number,
        },
        customerName: {
            type: String,
        },
        customerPhone: {
            type: String,
        },
        totalPrice: {
            type: Number,
            required: true,
        },
        totalPricePaise: {
            type: Number,
            min: 0,
        },
        currency: {
            type: String,
            default: 'INR',
        },
        subtotal: {
            type: Number,
            default: 0,
        },
        subtotalPaise: {
            type: Number,
            min: 0,
        },
        tax: {
            type: Number,
            default: 0,
        },
        taxPaise: {
            type: Number,
            min: 0,
        },
        taxRate: {
            type: Number,
            default: 0,
        },
        totalUnits: {
            type: Number,
            default: 1,
        },
        items: [
            {
                serviceItemId: { type: String, trim: true, uppercase: true },
                service: {
                    type: mongoose.Schema.Types.ObjectId,
                    ref: 'Service',
                    default: null,
                },
                isConsultation: { type: Boolean, default: false },
                pricingBasis: { type: String, default: '' },
                categoryId: { type: String, default: '' },
                category: { type: String, default: '' },
                serviceGroupId: { type: String, default: '' },
                subServiceId: { type: String, default: '' },
                subServiceTitle: { type: String, default: '' },
                serviceTitle: { type: String, required: true },
                variantId: { type: String, required: true },
                variantTitle: { type: String, default: '' },
                variantName: { type: String, required: true },
                leafName: { type: String, default: '' },
                image: { type: String, default: '' },
                secondaryImage: { type: String, default: '' },
                unitPrice: { type: Number, required: true, min: 0 },
                unitPricePaise: { type: Number, min: 0 },
                quantity: { type: Number, required: true, min: 1 },
                lineTotal: { type: Number, required: true, min: 0 },
                lineTotalPaise: { type: Number, min: 0 },
                currency: { type: String, default: 'INR' },
                duration: { type: String, default: '' },
                requiredSkillKeys: { type: [String], default: [] },
                eligibleProfessionSnapshots: {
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
        ],
        assignedProfessionSnapshot: {
            type: {
                professionId: { type: String, default: '' },
                name: { type: String, default: '' },
                slug: { type: String, default: '' },
            },
            default: null,
        },
        professionRequirementSnapshot: {
            type: [mongoose.Schema.Types.Mixed],
            default: [],
        },
        idempotencyKey: {
            type: String,
            trim: true,
        },
        status: {
            type: String,
            enum: ['pending', 'confirmed', 'in_progress', 'delivered', 'completed', 'revision_requested', 'cancelled'],
            default: 'pending',
        },
        paymentMethod: {
            type: String,
            required: true,
            default: 'pending',
        },
        paymentStatus: {
            type: String,
            enum: ['pending', 'unpaid', 'paid', 'failed', 'refunded'],
            default: 'pending',
        },
        paymentReference: {
            type: String,
            default: '',
        },
        paymentConfirmationSource: {
            type: String,
            default: '',
        },
        paymentGateway: {
            type: String,
            default: '',
        },
        upiVpa: {
            type: String,
            default: '',
            trim: true,
        },
        utrNumber: {
            type: String,
            default: '',
            trim: true,
            uppercase: true,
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
            default: '',
            trim: true,
            maxlength: 300,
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
        paymentGatewayOrderId: {
            type: String,
            default: '',
        },
        paymentGatewayPaymentId: {
            type: String,
            default: '',
        },
        paymentGatewayAmountPaise: {
            type: Number,
            default: null,
        },
        paymentGatewayCurrency: {
            type: String,
            default: 'INR',
        },
        paymentConfirmedAt: {
            type: Date,
            default: null,
        },
        paymentConfirmedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
            default: null,
        },
        isDemoPayment: {
            type: Boolean,
            default: false,
        },
        demoPaymentReceiptId: { type: String, default: '' },
        demoPaymentAmountPaise: { type: Number, default: null },
        demoPaymentMethod: { type: String, default: '' },
        demoPaymentStatus: {
            type: String,
            enum: ['', 'pending', 'paid', 'failed'],
            default: '',
        },
        paymentQrOrderId: { type: String, default: '' },
        paymentQrImageUrl: { type: String, default: '' },
        paymentQrExpiresAt: { type: Date, default: null },
        paymentQrStatus: {
            type: String,
            enum: ['', 'pending', 'verified', 'failed', 'expired'],
            default: '',
        },
        paymentQrIsDemo: { type: Boolean, default: false },
        recordType: {
            type: String,
            enum: ['LIVE', 'TEST'],
            default: 'LIVE',
        },
        isArchived: {
            type: Boolean,
            default: false,
            index: true,
        },
        isDeleted: {
            type: Boolean,
            default: false,
            index: true,
        },
        deletionStatus: {
            type: String,
            enum: ['NONE', 'REFUND_PENDING', 'REFUND_FAILED', 'COMPLETED'],
            default: 'NONE',
            index: true,
        },
        deletionRefundId: { type: String, default: '' },
        deletionRefundStatus: { type: String, default: '' },
        deletionRefundAmountPaise: { type: Number, default: 0 },
        deletionRequestedAt: { type: Date, default: null },
        deletionCompletedAt: { type: Date, default: null },
        deletionReason: { type: String, trim: true, maxlength: 500, default: '' },
        deletedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
        // Populated strictly while the booking is active (`!isArchived` and non-terminal status).
        // Cleared to null when Completed/Delivered/Cancelled/Archived so MongoDB's unique partial
        // index guarantees at most ONE active booking per customer atomically.
        activeSlotKey: {
            type: String,
            default: null,
        },
        archivedAt: {
            type: Date,
            default: null,
        },
        archivedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
            default: null,
        },
        archiveReason: {
            type: String,
            trim: true,
            maxlength: 500,
            default: '',
        },
        billingSnapshot: {
            type: mongoose.Schema.Types.Mixed,
            default: null,
        },
        ledgerRecordedAt: {
            type: Date,
            default: null,
        },
        ledgerAllocation: {
            type: mongoose.Schema.Types.Mixed,
            default: null,
        },
        testLedgerRecordedAt: {
            type: Date,
            default: null,
        },
        testLedgerAllocation: {
            type: mongoose.Schema.Types.Mixed,
            default: null,
        },
        serviceOtpHash: {
            type: String,
            select: false,
        },
        serviceOtpEncrypted: {
            type: String,
            select: false,
        },
        serviceOtpExpiry: {
            type: Date,
            select: false,
        },
        serviceOtpAttempts: {
            type: Number,
            default: 0,
            select: false,
        },
        serviceOtpLastSentAt: {
            type: Date,
            default: null,
            select: false,
        },
        serviceOtpConsumedAt: {
            type: Date,
            default: null,
            select: false,
        },
        serviceOtpVerifiedAt: {
            type: Date,
        },
        startedAt: {
            type: Date,
        },
        acceptedAt: {
            type: Date,
        },
        searchExpiresAt: {
            type: Date,
        },
        searchPhase: {
            type: String,
            enum: ['SEARCHING', 'AWAITING_EXTENSION_DECISION', 'CLOSED'],
            default: 'SEARCHING',
        },
        searchDurationSeconds: {
            type: Number,
            min: 0,
            default: null,
        },
        searchExtensionDurationSeconds: {
            type: Number,
            min: 0,
            default: null,
        },
        searchExtensionsUsed: {
            type: Number,
            min: 0,
            default: 0,
        },
        searchMaxExtensions: {
            type: Number,
            min: 0,
            default: null,
        },
        searchDecisionTimeoutSeconds: {
            type: Number,
            min: 0,
            default: null,
        },
        searchDecisionExpiresAt: {
            type: Date,
            default: null,
        },
        searchPausedAt: {
            type: Date,
            default: null,
        },
        expiredAt: {
            type: Date,
            default: null,
        },
        completedAt: {
            type: Date,
        },
        cancelledAt: {
            type: Date,
        },
        cancellationReason: {
            type: String,
            trim: true,
            default: '',
        },
        // Admin-only private cancellation metadata (never selected by default or exposed to providers)
        cancellationDetails: {
            type: {
                reasonCode: { type: String, trim: true, default: '' },
                reasonLabel: { type: String, trim: true, default: '' },
                customReason: { type: String, trim: true, maxlength: 250, default: '' },
                cancelledBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
                cancelledByRole: { type: String, trim: true, default: '' },
                wasAssigned: { type: Boolean, default: false },
                cancelledAt: { type: Date, default: null },
            },
            default: null,
            select: false,
        },
        statusHistory: [
            {
                status: { type: String, required: true },
                at: { type: Date, default: Date.now },
                note: { type: String, default: '' },
            },
        ],
        revisions: [
            {
                note: String,
                date: {
                    type: Date,
                    default: Date.now,
                },
            },
        ],
        deliveryProof: {
            type: String,
        },
        paymentMode: {
            type: String,
            default: 'Pending',
        },
        // Stream Chat channel reference only (no message bodies stored in MongoDB)
        streamChannelType: {
            type: String,
            default: 'booking',
        },
        streamChannelId: {
            type: String,
            trim: true,
        },
        streamChatEnabled: {
            type: Boolean,
            default: false,
        },
        streamChatSyncError: {
            type: String,
            default: '',
        },
    },
    {
        collection: 'bookings',
        timestamps: true,
    }
);

bookingSchema.index({ user: 1, createdAt: -1 });
bookingSchema.index({ provider: 1, status: 1, createdAt: -1 });
bookingSchema.index({ notifiedProviders: 1, status: 1, createdAt: -1 });
bookingSchema.index({ status: 1, searchExpiresAt: 1 });
bookingSchema.index({ status: 1, searchPhase: 1, searchExpiresAt: 1 });
bookingSchema.index({ status: 1, searchPhase: 1, searchDecisionExpiresAt: 1 });
bookingSchema.index({ status: 1, createdAt: -1 });
bookingSchema.index({ isArchived: 1, status: 1, createdAt: -1 });
bookingSchema.index({ provider: 1, bookingMode: 1, scheduledStart: 1, scheduledEnd: 1, status: 1 });
bookingSchema.index({ user: 1, bookingMode: 1, createdAt: -1 });
bookingSchema.index(
    { user: 1, idempotencyKey: 1 },
    { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } }
);
bookingSchema.index(
    { serviceOrderId: 1 },
    { unique: true, partialFilterExpression: { serviceOrderId: { $type: 'string' } } }
);
bookingSchema.index(
    { invoiceNumber: 1 },
    { unique: true, partialFilterExpression: { invoiceNumber: { $type: 'string' } } }
);
bookingSchema.index(
    { paymentGatewayOrderId: 1 },
    { unique: true, partialFilterExpression: { paymentGatewayOrderId: { $type: 'string', $gt: '' } } }
);
bookingSchema.index(
    { paymentGatewayPaymentId: 1 },
    { unique: true, partialFilterExpression: { paymentGatewayPaymentId: { $type: 'string', $gt: '' } } }
);
bookingSchema.index(
    { utrNumber: 1 },
    { unique: true, partialFilterExpression: { utrNumber: { $type: 'string', $gt: '' } } }
);
bookingSchema.index(
    { 'items.serviceItemId': 1 },
    { unique: true, partialFilterExpression: { 'items.serviceItemId': { $type: 'string' } } }
);
bookingSchema.index(
    { activeSlotKey: 1 },
    {
        name: 'unique_active_booking_per_customer',
        unique: true,
        partialFilterExpression: { activeSlotKey: { $type: 'string' } },
    }
);

bookingSchema.pre('save', function () {
    if (this.user && !this.customerId) this.customerId = this.user;
    if (!this.serviceOrderId) {
        this.serviceOrderId = generateServiceOrderId();
    }
    this.serviceOrderId = String(this.serviceOrderId).trim();
    this.activeSlotKey = computeActiveSlotKey({
        userId: this.user,
        status: this.status,
        isArchived: this.isArchived,
    });
    this.subtotalPaise = Math.round((Number(this.subtotal || 0) + Number.EPSILON) * 100);
    this.taxPaise = Math.round((Number(this.tax || 0) + Number.EPSILON) * 100);
    this.totalPricePaise = Math.round((Number(this.totalPrice || 0) + Number.EPSILON) * 100);
    if (Array.isArray(this.items)) {
        assignUniqueIdsToBookingItems(this.items, this.serviceOrderId);
        for (const item of this.items) {
            item.unitPricePaise = Math.round((Number(item.unitPrice || 0) + Number.EPSILON) * 100);
            item.lineTotalPaise = Math.round((Number(item.lineTotal || 0) + Number.EPSILON) * 100);
        }
    }
});

// Defense-in-depth: ensure any atomic update transitioning to a terminal status
// or archiving a booking always releases the customer's active-booking slot lock.
bookingSchema.pre(['findOneAndUpdate', 'updateOne'], function () {
    const update = this.getUpdate();
    if (!update || Array.isArray(update)) return;
    const setObj = update.$set || {};
    const nextStatus = setObj.status !== undefined ? setObj.status : update.status;
    const nextArchived = setObj.isArchived !== undefined ? setObj.isArchived : update.isArchived;

    if (nextArchived === true || (nextStatus !== undefined && !isBookingActiveStatus(nextStatus))) {
        if (!update.$set) update.$set = {};
        update.$set.activeSlotKey = null;
        this.setUpdate(update);
    }
});

const Booking = mongoose.models.Booking || mongoose.model('Booking', bookingSchema);
export default Booking;
