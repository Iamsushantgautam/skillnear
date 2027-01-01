import mongoose from 'mongoose';

const coordinatesSchema = new mongoose.Schema(
    {
        lat: { type: Number, default: null },
        lng: { type: Number, default: null },
    },
    { _id: false }
);

const offerEntrySchema = new mongoose.Schema(
    {
        providerId: { type: String, required: true },
        providerName: { type: String, default: 'Provider' },
        categoryName: { type: String, default: '' },
        locality: { type: String, default: '' },
        pincode: { type: String, default: '' },
        distanceKm: { type: Number, default: null },
        coordinates: { type: coordinatesSchema, default: () => ({ lat: null, lng: null }) },
        coordinateSource: {
            type: String,
            enum: ['CONFIGURED_SERVICE_AREA', 'LAST_KNOWN_GPS', 'DEMO_VIRTUAL', 'UNAVAILABLE'],
            default: 'UNAVAILABLE',
        },
        status: {
            type: String,
            enum: [
                'ELIGIBLE',
                'OFFER_CREATED',
                'SENT',
                'RECEIVED',
                'DECLINED',
                'EXPIRED',
                'ACCEPTED',
                'CLOSED',
            ],
            default: 'ELIGIBLE',
        },
        offerCreatedAt: { type: Date, default: null },
        sentAt: { type: Date, default: null },
        acknowledgedAt: { type: Date, default: null },
        declinedAt: { type: Date, default: null },
        acceptedAt: { type: Date, default: null },
        closedAt: { type: Date, default: null },
        attempts: { type: Number, default: 1 },
        lastEventId: { type: String, default: '' },
    },
    { _id: false }
);

const excludedCandidateSchema = new mongoose.Schema(
    {
        providerId: { type: String, required: true },
        providerName: { type: String, default: 'Provider' },
        categoryName: { type: String, default: '' },
        reasons: { type: [String], default: [] },
        distanceKm: { type: Number, default: null },
    },
    { _id: false }
);

const itemSummarySchema = new mongoose.Schema(
    {
        title: { type: String, default: '' },
        variantName: { type: String, default: '' },
        quantity: { type: Number, default: 1 },
    },
    { _id: false }
);

const matchEventSchema = new mongoose.Schema(
    {
        eventId: { type: String, required: true },
        type: { type: String, required: true },
        providerId: { type: String, default: '' },
        at: { type: Date, default: Date.now },
        note: { type: String, default: '' },
    },
    { _id: false }
);

const acceptedSummarySchema = new mongoose.Schema(
    {
        providerId: { type: String, default: '' },
        providerName: { type: String, default: '' },
        distanceKm: { type: Number, default: null },
        acceptedAt: { type: Date, default: null },
        uniqueProvidersOffered: { type: Number, default: 0 },
        searchRadiusKm: { type: Number, default: 0 },
    },
    { _id: false }
);

const bookingMatchTraceSchema = new mongoose.Schema(
    {
        bookingId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Booking',
            required: false,
            default: null,
        },
        serviceOrderId: { type: String, default: '' },
        customerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
        customerLabel: { type: String, default: 'Customer' },
        categoryName: { type: String, default: 'Service' },
        itemsSummary: { type: [itemSummarySchema], default: [] },
        bookingMode: { type: String, default: 'FIXED_PRICE' },
        locality: { type: String, default: '' },
        city: { type: String, default: 'Lucknow' },
        pincode: { type: String, default: '' },
        customerLocation: {
            lat: { type: Number, default: null },
            lng: { type: Number, default: null },
            source: {
                type: String,
                enum: ['SELECTED_ADDRESS', 'UNAVAILABLE'],
                default: 'UNAVAILABLE',
            },
        },
        searchRadiusKm: { type: Number, default: 15 },
        retryCount: { type: Number, default: 0 },
        matchStatus: {
            type: String,
            enum: ['SEARCHING', 'ACCEPTED', 'NO_PROVIDER_AVAILABLE', 'CANCELLED', 'EXPIRED'],
            default: 'SEARCHING',
        },
        startedAt: { type: Date, default: Date.now },
        expiresAt: { type: Date, default: null },
        acceptedAt: { type: Date, default: null },
        closedAt: { type: Date, default: null },
        distinctOfferedProviderIds: { type: [String], default: [] },
        totalUniqueOffers: { type: Number, default: 0 },
        offers: { type: [offerEntrySchema], default: [] },
        excludedCandidates: { type: [excludedCandidateSchema], default: [] },
        acceptedSummary: { type: acceptedSummarySchema, default: null },
        events: { type: [matchEventSchema], default: [] },
    },
    {
        timestamps: true,
        collection: 'booking_match_traces',
    }
);

bookingMatchTraceSchema.index(
    { bookingId: 1 },
    { unique: true, partialFilterExpression: { bookingId: { $type: 'objectId' } } }
);
bookingMatchTraceSchema.index({ matchStatus: 1, startedAt: -1 });
bookingMatchTraceSchema.index({ matchStatus: 1, expiresAt: 1 });
bookingMatchTraceSchema.index({ startedAt: -1 });
bookingMatchTraceSchema.index({ serviceOrderId: 1 });

const BookingMatchTrace = mongoose.model('BookingMatchTrace', bookingMatchTraceSchema);

export default BookingMatchTrace;
