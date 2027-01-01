import Booking from '../models/Booking.js';
import BookingMatchTrace from '../models/BookingMatchTrace.js';
import Service from '../models/Service.js';
import Category from '../models/Category.js';
import User from '../models/User.js';
import ProviderConsultation from '../models/ProviderConsultation.js';
import ProviderProfession from '../models/ProviderProfession.js';
import Notification from '../models/Notification.js';
import Withdrawal from '../models/Withdrawal.js';
import ProviderLedgerEntry from '../models/ProviderLedgerEntry.js';
import Review from '../models/Review.js';
import { dispatchNotification } from '../services/pushNotificationService.js';
import {
    evaluateProviderEligibility,
    formatEligibilityReasons,
    isProviderEligibleForBooking,
    isValidLatLng,
    sanitizeBookingForProvider,
} from '../utils/bookingEligibility.js';
import {
    PROVIDER_MATCH_SELECT,
    findEligibleProvidersWithDiagnostics,
    hydrateProviderEligibilityExtras,
    hydrateServicesForItems,
    loadActiveProfessionContext,
} from '../services/providerMatchingService.js';
import { buildProfessionSnapshots } from '../utils/professionHelpers.js';
import {
    upsertBookingMatchTrace,
    markOffersSent,
    acknowledgeOfferReceipt,
    markOfferDeclined,
    finalizeTraceAccepted,
    finalizeTraceClosed,
    getCustomerMonitorLabel,
} from '../services/matchMonitorService.js';
import { normalizeRequestedItems, computeAuthoritativeQuote } from '../utils/bookingPricing.js';
import {
    isManualProviderConsultationItem,
    parseConsultationKey,
    resolveProviderActiveConsultation,
} from '../utils/providerCatalog.js';
import { resolveItemLeafName } from '../utils/itemName.js';
import { hydrateBookingsItemImages } from '../utils/itemImageResolver.js';
import { validatePostAssignmentCancellationReason, resolveCancellationReasonDisplay } from '../utils/cancellationReasons.js';
import {
    extractProviderLocationFromDoc,
    persistAndResolveAcceptLocation,
} from '../utils/providerLocation.js';
import {
    isSupportedCity,
    isSupportedPincode,
    UNSUPPORTED_CITY_MESSAGE,
} from '../config/launchCities.js';
import {
    toPaise,
    isValidObjectId,
} from '../utils/security.js';
import {
    BOOKING_OTP_MAX_ATTEMPTS,
    ensureUserServiceOtp,
    verifyCustomerProfileServicePin,
} from '../utils/userServiceOtp.js';
import {
    saveBookingWithUniqueIds,
    ensureBookingIdsBackfilled,
} from '../utils/bookingIds.js';
import {
    serializeBooking,
    serializeBookingForProviderRequest,
    computeProviderEarnings,
    extractCustomerFeeBreakdown,
} from '../utils/bookingSerializer.js';
import {
    normalizeBookingFilterKey,
    buildMongoStatusMatch,
    matchesBookingStatusFilter,
    buildStatusCountsFromGroups,
    createEmptyStatusCounts,
    parseListPagination,
    shouldReturnWithMeta,
    ACTIVE_BOOKING_STATUSES,
    isBookingActiveStatus,
    isActiveSlotDuplicateError,
} from '../utils/bookingStatus.js';
import {
    issueInvoiceForBooking,
    isBookingEligibleForInvoice,
} from '../services/invoiceService.js';
import {
    getPublishedBillingRules,
    calculateBillingQuote,
} from '../services/billingEngineService.js';
import { clearBookedItemsFromUserCart } from './cartController.js';
import {
    assertProviderCanAcceptNewBooking,
    getProviderFinancialSummary,
    ledgerModeFilter,
    reconcileProviderFinanceLedger,
    recordBookingCompletionLedger,
} from '../services/settlementLedgerService.js';
import {
    assertRazorpayPaymentMatchesOrder,
    createGatewayOrder,
    fetchGatewayPayment,
    getGatewayPublicStatus,
    verifyRazorpayPaymentSignature,
} from '../services/paymentGatewayService.js';

const isCheckoutPrepaidDemoBooking = (booking) =>
    Boolean(
        booking &&
        booking.isDemoPayment === true &&
        String(booking.demoPaymentStatus || '').toLowerCase() === 'paid'
    );
import {
    ACTIVE_BOOKING_FILTER,
    findCustomerActiveBooking,
    buildActiveBookingConflictPayload,
    buildCartLockedConflictPayload,
    isStatusTransitionAllowed,
    validateBookingTransition,
    getBookingDependencySummary,
    safeDeleteBooking,
    deleteBookingWithFinancialCleanup,
    archiveBookingWithAudit,
    emitBookingSyncEvents,
    getAdminDataIntegrityReport,
} from '../services/bookingLifecycleService.js';
import {
    isOfferExpired,
    buildActiveOfferWindowClause,
    cleanupStaleBookingRequestNotifications,
    expireAndCleanupOffers,
} from '../services/offerExpiryService.js';
import {
    getSearchTimeoutConfig,
    buildInitialSearchFields,
    getBookingSearchMeta,
    processSearchTimeouts,
} from '../services/searchTimeoutService.js';
import {
    parseIncomingBookingDate,
    getIstParts,
    getIstMonthBoundsUtc,
} from '../utils/istTime.js';
import {
    FIELD_LIMITS,
    formatIndianPhoneE164,
    validateFullName,
    validateIndianPhone,
    validatePincode,
    validateTextLength,
    validateNumberRange,
    collectErrors,
} from '../utils/validationRules.js';
import { sendValidationError } from '../middleware/validationMiddleware.js';

const SERVICE_WITH_CATEGORY_POPULATE = {
    path: 'service',
    select: 'title category categoryId price images',
    populate: { path: 'categoryId', select: 'name slug image' },
};

export const deriveBookingMatchState = (booking, nowMs = Date.now()) => {
    if (!booking) return 'CANCELLED';
    if (booking.status === 'cancelled') return 'CANCELLED';
    if (
        ['confirmed', 'in_progress', 'delivered', 'completed', 'revision_requested'].includes(
            booking.status
        )
    ) {
        return 'ACCEPTED';
    }
    if (booking.status === 'pending') {
        if (booking.bookingMode !== 'HOURLY_PROVIDER') {
            if (booking.searchPhase === 'AWAITING_EXTENSION_DECISION') {
                const decMs = booking.searchDecisionExpiresAt
                    ? new Date(booking.searchDecisionExpiresAt).getTime()
                    : 0;
                if (decMs > 0 && nowMs >= decMs) {
                    return 'CANCELLED';
                }
                return 'AWAITING_EXTENSION_DECISION';
            }
            const notifiedCount = Array.isArray(booking.notifiedProviders)
                ? booking.notifiedProviders.length
                : 0;
            const expiresMs = booking.searchExpiresAt ? new Date(booking.searchExpiresAt).getTime() : 0;
            if (expiresMs > 0 && nowMs >= expiresMs) {
                return getBookingSearchMeta(booking).canExtend
                    ? 'AWAITING_EXTENSION_DECISION'
                    : 'CANCELLED';
            }
            if (booking.searchPhase === 'SEARCHING' && expiresMs > 0 && nowMs < expiresMs) {
                return 'SEARCHING';
            }
            if (notifiedCount === 0) {
                return 'NO_PROVIDER_AVAILABLE';
            }
        }
        return 'SEARCHING';
    }
    return 'NO_PROVIDER_AVAILABLE';
};

const extractAuthorizedProviderLocation = extractProviderLocationFromDoc;

const formatBookingMatchPayload = (
    bookingDoc,
    viewerUserId,
    {
        viewerRole = '',
        providerLocationDoc = null,
        cancellationDetailsDoc = null,
        customerServiceStartOtp = '',
    } = {}
) => {
    const obj = attachCustomerOtp(bookingDoc, viewerUserId, customerServiceStartOtp);
    const customerFeeBreakdown = extractCustomerFeeBreakdown(obj);
    const rawCancellationDetails = cancellationDetailsDoc || obj.cancellationDetails || null;
    delete obj.billingSnapshot; // Never leak provider earnings or company settlement dues to customers
    delete obj.activeSlotKey; // Internal DB concurrency lock field
    delete obj.cancellationDetails; // Private admin/owner-only metadata — never expose raw object
    const isOwner = String(obj.user?._id || obj.user || '') === String(viewerUserId || '');
    if (isOwner || viewerRole === 'admin') {
        obj.customerFeeBreakdown = customerFeeBreakdown;
        if (obj.status === 'cancelled') {
            const displayReason = resolveCancellationReasonDisplay({
                cancellationDetails: rawCancellationDetails,
                cancellationReason: obj.cancellationReason,
            });
            if (displayReason) {
                obj.cancellationReasonDisplay = displayReason;
            }
        }
    } else {
        delete obj.cancellationReason;
        delete obj.cancellationReasonDisplay;
    }
    const matchState = deriveBookingMatchState(obj);
    const meta = getBookingSearchMeta(obj);
    obj.matchState = matchState;
    obj.extensionsUsed = meta.extensionsUsed;
    obj.maxExtensions = meta.maxExtensions;
    obj.extensionsRemaining = meta.extensionsRemaining;
    obj.extensionDurationSeconds = meta.extensionDurationSeconds;
    obj.decisionTimeoutSeconds = meta.decisionTimeoutSeconds;
    obj.serverTime = new Date().toISOString();
    // Never leak raw provider location fields through the populated object
    if (obj.provider && typeof obj.provider === 'object') {
        delete obj.provider.geoCoordinates;
        delete obj.provider.locationHistory;
    }
    // Never leak unassigned provider identity while still searching or paused
    if (
        matchState === 'SEARCHING' ||
        matchState === 'NO_PROVIDER_AVAILABLE' ||
        matchState === 'AWAITING_EXTENSION_DECISION'
    ) {
        obj.provider = null;
        obj.providerLocation = null;
    } else {
        const isOwner = String(obj.user?._id || obj.user || '') === String(viewerUserId || '');
        const trackingAllowed =
            matchState === 'ACCEPTED' &&
            obj.status === 'confirmed' &&
            !obj.serviceOtpVerifiedAt &&
            (isOwner || viewerRole === 'admin');
        obj.providerLocation = trackingAllowed
            ? extractAuthorizedProviderLocation(providerLocationDoc)
            : null;
    }
    return obj;
};

const attachCustomerOtp = (bookingDoc, viewerUserId, customerServiceStartOtp = '') => {
    const obj = typeof bookingDoc.toObject === 'function' ? bookingDoc.toObject() : { ...bookingDoc };
    const isOwner = String(obj.user?._id || obj.user || '') === String(viewerUserId || '');

    delete obj.serviceOtpHash;
    delete obj.serviceOtpEncrypted;
    delete obj.serviceOtpAttempts;
    delete obj.serviceOtpExpiry;
    delete obj.serviceOtpLastSentAt;

    if (
        isOwner &&
        obj.status === 'confirmed' &&
        !obj.serviceOtpVerifiedAt &&
        customerServiceStartOtp &&
        /^\d{6}$/.test(String(customerServiceStartOtp))
    ) {
        obj.serviceStartOtp = String(customerServiceStartOtp);
    } else {
        delete obj.serviceStartOtp;
    }
    return obj;
};
import {
    ensureBookingChannel,
    revokeBookingChatAccess,
} from '../services/streamChatService.js';

const loadServicesMap = async (requestedItems) => {
    const ids = [...new Set(requestedItems.map((i) => i.serviceId).filter(Boolean))];
    const validIds = ids.filter((id) => /^[a-f0-9]{24}$/i.test(id));
    if (validIds.length === 0) return new Map();
    const services = await Service.find({ _id: { $in: validIds } })
        .populate('categoryId', 'name slug isActive')
        .populate('provider', 'name avatar');
    const map = new Map();
    for (const srv of services) {
        map.set(String(srv._id), srv);
    }
    return map;
};

const roundConsultationMoney = (val) => Math.round((Number(val) + Number.EPSILON) * 100) / 100;

export const computeConsultationQuoteFromDb = async ({
    requestedItems,
    billingRules,
    paymentMethod = 'pending',
    address = null,
    expectedTotal,
    expectedItems = [],
}) => {
    if (requestedItems.length !== 1) {
        return {
            error: 'Consultation must be booked as a single offering with the chosen provider.',
            statusCode: 400,
            code: 'CONSULTATION_SINGLE_ITEM_ONLY',
        };
    }
    const raw = requestedItems[0];
    const parsed = parseConsultationKey(raw.serviceGroupId || raw.serviceId);
    const providerId = String(parsed?.providerId || raw.providerId || '').trim();
    if (!providerId || !isValidObjectId(providerId)) {
        return { error: 'Valid provider is required for consultation.', statusCode: 400, code: 'INVALID_PROVIDER' };
    }
    const qty = Number(raw.quantity || 1);
    if (!Number.isInteger(qty) || qty !== 1) {
        return { error: 'Consultation quantity must be 1 per visit.', statusCode: 400, code: 'INVALID_QUANTITY' };
    }

    const requestedConsultId = String(raw.serviceGroupId || raw.serviceId || '').trim();
    const [providerDoc, activeCategories, consultationDocs, activeProfs] = await Promise.all([
        User.findOne({
            _id: providerId,
            role: 'provider',
            isBanned: { $ne: true },
            isActive: { $ne: false },
            'providerDetails.isApproved': true,
            'providerDetails.profileVisible': { $ne: false },
        }).select(`${PROVIDER_MATCH_SELECT} providerDetails.categoryConsultations providerDetails.approvedProfessionIds providerDetails.profileVisible providerDetails.isApproved`).lean(),
        Category.find({ isActive: true }).select('_id name slug image isActive').lean(),
        ProviderConsultation.find({ providerId }).lean(),
        ProviderProfession.find({ isActive: true }).select('_id name').lean(),
    ]);

    const consultation = resolveProviderActiveConsultation(providerDoc, activeCategories, {
        consultationDocs: consultationDocs.length > 0 ? consultationDocs : null,
        activeProfessionIds: new Set(activeProfs.map((p) => String(p._id))),
        professionNameById: new Map(activeProfs.map((p) => [String(p._id), p.name])),
        requestedConsultationId: requestedConsultId,
        requestedProfessionId: String(parsed?.professionId || raw.professionId || '').trim(),
        requestedCategoryKey: String(parsed?.categoryKey || '').trim(),
    });
    if (!consultation) {
        return {
            error: 'This provider consultation offering is no longer available.',
            statusCode: 404,
            code: 'CONSULTATION_UNAVAILABLE',
        };
    }

    if (!(Array.isArray(billingRules) && billingRules.length > 0 && typeof billingRules._engine === 'function')) {
        return {
            error: 'Billing rates are not configured in the database. Configure Platform Commission (%) and Platform Fee & Tax (%) in Admin → Billing & Statements.',
            code: 'BILLING_CONFIG_MISSING',
            statusCode: 503,
        };
    }

    const subtotalPaise = Math.max(0, Math.round(Number(consultation.priceInPaise || 0)));
    const subtotal = roundConsultationMoney(subtotalPaise / 100);
    const billingSnapshot = billingRules._engine(
        {
            catalogSubtotalPaise: subtotalPaise,
            discountPaise: 0,
            paymentMethod,
            bookingMode: 'FIXED_PRICE',
            context: {
                categoryIds: [consultation.categoryId].filter(Boolean),
                serviceIds: [],
                city: address?.city || 'Lucknow',
                pincode: address?.pincode || address?.zipCode || '',
            },
        },
        billingRules
    );

    const platformFeePaise = billingSnapshot.customerFeesPaise;
    const tax = roundConsultationMoney(
        (billingSnapshot.customerExclusiveTaxPaise + billingSnapshot.customerFeesPaise) / 100
    );
    const totalPrice = roundConsultationMoney(billingSnapshot.customerTotalPaise / 100);

    const changes = [];
    const expItem = Array.isArray(expectedItems) && expectedItems[0] ? expectedItems[0] : null;
    const expUnit = raw.expectedUnitPrice ?? (expItem?.unitPrice !== undefined ? Number(expItem.unitPrice) : undefined);
    if (expUnit !== undefined && Number.isFinite(expUnit) && Math.abs(roundConsultationMoney(expUnit) - subtotal) > 0.009) {
        changes.push({
            type: 'price_changed',
            serviceId: consultation.consultationId,
            serviceTitle: consultation.title,
            variantId: 'consultation',
            variantName: consultation.title,
            previousPrice: roundConsultationMoney(expUnit),
            currentPrice: subtotal,
            message: `Price for "${consultation.title}" updated from ₹${roundConsultationMoney(expUnit)} to ₹${subtotal}.`,
        });
    }
    if (
        expectedTotal !== undefined &&
        expectedTotal !== null &&
        Number.isFinite(Number(expectedTotal)) &&
        Math.abs(roundConsultationMoney(expectedTotal) - totalPrice) > 0.01 &&
        changes.length === 0
    ) {
        changes.push({
            type: 'total_changed',
            previousTotal: roundConsultationMoney(expectedTotal),
            currentTotal: totalPrice,
            message: `Order total updated from ₹${roundConsultationMoney(expectedTotal)} to ₹${totalPrice}.`,
        });
    }

    return {
        isConsultationOrder: true,
        providerDoc,
        consultation,
        quote: {
            providerId: consultation.providerId,
            currency: 'INR',
            taxRate: billingSnapshot.effectiveTaxRate,
            items: [
                {
                    service: null,
                    serviceId: consultation.consultationId,
                    serviceGroupId: consultation.consultationId,
                    categoryId: consultation.categoryId,
                    category: consultation.categoryName,
                    subServiceId: '',
                    subServiceTitle: '',
                    serviceTitle: consultation.title,
                    providerId: consultation.providerId,
                    providerName: consultation.providerName,
                    variantId: 'consultation',
                    variantTitle: '',
                    variantName: consultation.title,
                    leafName: consultation.title,
                    unitPrice: subtotal,
                    quantity: 1,
                    lineTotal: subtotal,
                    currency: 'INR',
                    duration: '',
                    pricingBasis: consultation.pricingBasis,
                    isConsultation: true,
                    maxQuantity: 1,
                    isAvailable: true,
                },
            ],
            itemCount: 1,
            totalUnits: 1,
            subtotal,
            platformFeePaise,
            tax,
            feeBreakdown: billingSnapshot.customerFeeBreakdown,
            totalPrice,
            billingSnapshot,
        },
        changes,
        hasChanges: changes.length > 0,
    };
};

// @desc    Revalidate cart/booking items, prices, availability, and totals on server
// @route   POST /api/bookings/quote
// @access  Public (enforces cart lock when authenticated user has an active booking)
export const quoteBooking = async (req, res) => {
    try {
        res.set('Cache-Control', 'no-store, no-cache, must-revalidate');

        if (req.user?._id) {
            const existingActive = await findCustomerActiveBooking(req.user._id);
            if (existingActive) {
                if (existingActive.status === 'pending' && existingActive.bookingMode !== 'HOURLY_PROVIDER') {
                    await processSearchTimeouts({ io: req.io, singleBookingId: existingActive._id }).catch(() => {});
                }
                const stillActive = await findCustomerActiveBooking(req.user._id);
                if (stillActive) {
                    return res.status(409).json(buildCartLockedConflictPayload(stillActive));
                }
            }
        }

        const requestedItems = normalizeRequestedItems(req.body);
        const hasConsultation = requestedItems.some(isManualProviderConsultationItem);
        const publishedRules = await getPublishedBillingRules();
        const rulesWithEngine = [...publishedRules];
        rulesWithEngine._engine = calculateBillingQuote;

        let result;
        if (hasConsultation) {
            result = await computeConsultationQuoteFromDb({
                requestedItems,
                billingRules: rulesWithEngine,
                paymentMethod: req.body.paymentMethod || 'pending',
                address: req.body.address || null,
                expectedTotal: req.body.expectedTotal,
                expectedItems: req.body.expectedItems,
            });
        } else {
            const servicesById = await loadServicesMap(requestedItems);
            result = computeAuthoritativeQuote({
                requestedItems,
                servicesById,
                expectedTotal: req.body.expectedTotal,
                expectedItems: req.body.expectedItems,
                billingRules: rulesWithEngine,
                paymentMethod: req.body.paymentMethod || 'pending',
                address: req.body.address || null,
            });
        }

        if (result.error) {
            return res.status(result.statusCode || 400).json({
                message: result.error,
                code: result.code,
            });
        }

        // Never leak provider-side billingSnapshot fields to customer quote API
        const publicQuote = { ...result.quote };
        delete publicQuote.billingSnapshot;

        res.json({
            quote: publicQuote,
            changes: result.changes,
            hasChanges: result.hasChanges,
        });
    } catch (error) {
        if (error?.code === 'BILLING_CONFIG_MISSING') {
            return res.status(error.statusCode || 503).json({
                code: error.code,
                message: error.message,
            });
        }
        res.status(500).json({ message: error.message });
    }
};

// @desc    Create new booking (single service or multi-item cart, strictly server-priced)
// @route   POST /api/bookings
// @access  Private
export const createBooking = async (req, res) => {
    try {
        const {
            date,
            timeSlot,
            address,
            paymentMethod,
            customerName,
            customerPhone,
            expectedTotal,
            expectedItems,
            idempotencyKey,
        } = req.body;

        const cleanIdempotencyKey =
            typeof idempotencyKey === 'string' && idempotencyKey.trim().length > 0
                ? idempotencyKey.trim().slice(0, 128)
                : undefined;

        if (cleanIdempotencyKey) {
            const existing = await Booking.findOne({
                user: req.user._id,
                idempotencyKey: cleanIdempotencyKey,
            });
            if (existing) {
                return res.status(200).json(formatBookingMatchPayload(existing, req.user._id));
            }
        }

        // Enforce one-active-booking-per-customer BEFORE matching, notifications, or payments.
        // Lazily settle any elapsed search/decision timeout first so expired requests auto-unlock.
        const existingActive = await findCustomerActiveBooking(req.user._id);
        if (existingActive) {
            if (existingActive.status === 'pending' && existingActive.bookingMode !== 'HOURLY_PROVIDER') {
                await processSearchTimeouts({ io: req.io, singleBookingId: existingActive._id }).catch(() => {});
            }
            const stillActive = await findCustomerActiveBooking(req.user._id);
            if (stillActive) {
                return res.status(409).json(buildActiveBookingConflictPayload(stillActive));
            }
        }

        if (!date || !timeSlot) {
            return res.status(400).json({ message: 'Preferred date and time slot are required.' });
        }

        const addrCity = String(address?.city || '').trim();
        const addrPin = String(address?.zipCode || address?.pincode || '').trim();
        const bookingFieldErrors = collectErrors({
            customerName: customerName !== undefined && customerName !== ''
                ? validateFullName(customerName, { required: false, label: 'Customer name' })
                : null,
            customerPhone: customerPhone !== undefined && customerPhone !== ''
                ? validateIndianPhone(customerPhone, { required: false })
                : null,
            'address.street': address?.street
                ? validateTextLength(address.street, { label: 'Street address', max: FIELD_LIMITS.ADDRESS_LINE_MAX })
                : null,
            'address.locality': address?.locality
                ? validateTextLength(address.locality, { label: 'Locality', max: FIELD_LIMITS.LOCATION_NAME_MAX })
                : null,
            'address.landmark': address?.landmark
                ? validateTextLength(address.landmark, { label: 'Landmark', max: FIELD_LIMITS.LANDMARK_MAX })
                : null,
            'address.zipCode': addrPin ? validatePincode(addrPin, { required: false }) : null,
            notes: req.body?.notes
                ? validateTextLength(req.body.notes, { label: 'Notes', max: FIELD_LIMITS.CUSTOMER_NOTES_MAX })
                : null,
        });
        if (Object.keys(bookingFieldErrors).length > 0) {
            return sendValidationError(res, bookingFieldErrors);
        }

        if (!addrCity && !addrPin && !isValidLatLng(address?.lat, address?.lng)) {
            return res.status(400).json({
                code: 'MISSING_LOCATION',
                message: 'Please select your service locality or address before booking.',
            });
        }
        if ((addrCity && !isSupportedCity(addrCity)) || (addrPin && /^\d{6}$/.test(addrPin) && !isSupportedPincode(addrPin))) {
            return res.status(400).json({
                code: 'CITY_NOT_SUPPORTED',
                message: UNSUPPORTED_CITY_MESSAGE,
            });
        }

        const requestedItems = normalizeRequestedItems(req.body);
        for (const item of requestedItems) {
            const qtyErr = validateNumberRange(item.quantity, {
                label: 'Quantity',
                min: FIELD_LIMITS.QUANTITY_MIN,
                max: FIELD_LIMITS.QUANTITY_MAX,
                integer: true,
            });
            if (qtyErr) {
                return sendValidationError(res, { quantity: qtyErr });
            }
        }
        const hasConsultation = requestedItems.some(isManualProviderConsultationItem);
        const publishedRules = await getPublishedBillingRules();
        const rulesWithEngine = [...publishedRules];
        rulesWithEngine._engine = calculateBillingQuote;

        const servicesById = hasConsultation ? new Map() : await loadServicesMap(requestedItems);
        const result = hasConsultation
            ? await computeConsultationQuoteFromDb({
                  requestedItems,
                  billingRules: rulesWithEngine,
                  paymentMethod: paymentMethod || 'pending',
                  address,
                  expectedTotal,
                  expectedItems,
              })
            : computeAuthoritativeQuote({
                  requestedItems,
                  servicesById,
                  expectedTotal,
                  expectedItems,
                  billingRules: rulesWithEngine,
                  paymentMethod: paymentMethod || 'pending',
                  address,
              });

        if (result.error) {
            return res.status(result.statusCode || 400).json({
                message: result.error,
                code: result.code,
            });
        }

        if (result.hasChanges) {
            return res.status(409).json({
                code: 'PRICE_OR_AVAILABILITY_CHANGED',
                message: 'One or more service prices or availability changed. Please review before confirming.',
                changes: result.changes,
                quote: result.quote,
            });
        }

        const { quote } = result;
        if (!quote.items.length || !quote.providerId) {
            return res.status(400).json({ message: 'No bookable service items were found.' });
        }

        // Discover nearby approved/eligible providers strictly matching category, service/variant, mode, and location
        // For manual consultation hires, bind strictly to the customer's chosen approved provider.
        const bookingMode = 'FIXED_PRICE';
        let matchResult = { providerIds: [], diagnostics: { manualProvider: true } };
        let notifiedProviders = [];

        if (result.isConsultationOrder && result.providerDoc) {
            if (String(result.providerDoc._id) === String(req.user._id)) {
                return res.status(400).json({
                    code: 'SELF_BOOKING_NOT_ALLOWED',
                    message: 'You cannot book your own consultation offering.',
                });
            }
            notifiedProviders = [String(result.providerDoc._id)];
            matchResult = {
                providerIds: notifiedProviders,
                diagnostics: { manualProvider: true, source: 'MANUAL_PROVIDER_CONSULTATION' },
            };
        } else {
            const bookingSpec = {
                user: req.user._id,
                bookingMode,
                items: quote.items,
                address,
            };
            const [assignedProvider, foundMatches, assignedExtras, profCtx] = await Promise.all([
                User.findById(quote.providerId).select(PROVIDER_MATCH_SELECT).lean(),
                findEligibleProvidersWithDiagnostics({
                    address,
                    customerId: req.user._id,
                    requestedItems: quote.items,
                    servicesById,
                    bookingMode,
                }),
                hydrateProviderEligibilityExtras([quote.providerId]),
                loadActiveProfessionContext(),
            ]);
            matchResult = foundMatches;
            const dispatchSet = new Set(matchResult.providerIds.map(String));
            if (
                assignedProvider &&
                isProviderEligibleForBooking(assignedProvider, bookingSpec, servicesById, {
                    offerings: assignedExtras.offeringsByProvider.get(String(quote.providerId)) || [],
                    extraServiceLocations:
                        assignedExtras.serviceLocationsByProvider.get(String(quote.providerId)) || [],
                    activeProfessionIds: profCtx.hasProfessionSystem ? profCtx.activeProfessionIds : null,
                    requireProfessionMapping: profCtx.hasProfessionSystem,
                })
            ) {
                dispatchSet.add(String(quote.providerId));
            }
            notifiedProviders = Array.from(dispatchSet);
            if (notifiedProviders.length === 0) {
                if (process.env.NODE_ENV !== 'production') {
                    console.log('[matching] 0 eligible providers:', JSON.stringify(matchResult.diagnostics));
                }
                if (matchResult.diagnostics?.unmappedItems?.length > 0) {
                    return res.status(409).json({
                        code: 'ITEM_PROFESSION_UNMAPPED',
                        message: `One or more selected services are not yet assigned to an active provider profession (${matchResult.diagnostics.unmappedItems.map((u) => u.label).join(', ')}). Please remove the item or try again later.`,
                        unmappedItems: matchResult.diagnostics.unmappedItems,
                    });
                }
                if (matchResult.diagnostics?.mixedSkillCart) {
                    return res.status(409).json({
                        code: 'MIXED_SKILL_NO_SINGLE_PROVIDER',
                        message: 'No single nearby provider currently has all the approved professions, skills, and services needed for every item in your cart. Please adjust your cart or try again shortly.',
                        ...(process.env.NODE_ENV !== 'production' ? { diagnostics: matchResult.diagnostics } : {}),
                    });
                }
                return res.status(409).json({
                    code: 'PROVIDER_UNAVAILABLE',
                    message: 'No eligible nearby provider is currently available for your selected services and area. Please try again shortly.',
                    ...(process.env.NODE_ENV !== 'production' ? { diagnostics: matchResult.diagnostics } : {}),
                });
            }
        }

        const primaryItem = quote.items[0];
        const primaryLeafName = resolveItemLeafName(primaryItem, primaryItem.serviceTitle || 'Service');
        const summaryLabel =
            quote.items.length === 1
                ? `${primaryLeafName}${primaryItem.quantity > 1 ? ` (× ${primaryItem.quantity})` : ''}`
                : `${primaryLeafName} + ${quote.items.length - 1} more (${quote.totalUnits} units)`;

        const latNum = Number(address?.lat);
        const lngNum = Number(address?.lng);
        const hasCoords =
            address?.lat !== null &&
            address?.lat !== undefined &&
            address?.lng !== null &&
            address?.lng !== undefined &&
            address?.lat !== '' &&
            address?.lng !== '' &&
            Number.isFinite(latNum) &&
            Number.isFinite(lngNum) &&
            (Math.abs(latNum) > 0.0001 || Math.abs(lngNum) > 0.0001);
        const sanitizedAddress = {
            street: String(address?.street || '').trim(),
            locality: String(address?.locality || '').trim(),
            city: addrCity || 'Lucknow',
            state: String(address?.state || 'Uttar Pradesh').trim() || 'Uttar Pradesh',
            zipCode: addrPin,
            pincode: addrPin,
            googleMapLink: String(address?.googleMapLink || '').trim(),
            ...(hasCoords ? { lat: latNum, lng: lngNum } : {}),
        };
        const sanitizedPhone = customerPhone
            ? formatIndianPhoneE164(customerPhone) || String(customerPhone).trim()
            : '';

        const searchConfig = await getSearchTimeoutConfig();
        const searchFields = buildInitialSearchFields(searchConfig, new Date());

        const bookingData = {
            user: req.user._id,
            customerId: req.user._id,
            service: result.isConsultationOrder ? null : primaryItem.service,
            serviceTitleSnapshot: result.isConsultationOrder ? result.consultation.title : '',
            provider: quote.providerId,
            preferredProvider: result.isConsultationOrder ? quote.providerId : null,
            bookingSource: result.isConsultationOrder ? 'MANUAL_PROVIDER_CONSULTATION' : 'AUTO_MATCH',
            notifiedProviders,
            ...searchFields,
            date: parseIncomingBookingDate(date, timeSlot, new Date()),
            timeSlot,
            address: sanitizedAddress,
            customerName: String(customerName || '').trim(),
            customerPhone: sanitizedPhone,
            notes: String(req.body?.notes || '').trim().slice(0, FIELD_LIMITS.CUSTOMER_NOTES_MAX),
            totalPrice: quote.totalPrice,
            totalPricePaise: toPaise(quote.totalPrice),
            currency: quote.currency,
            subtotal: quote.subtotal,
            subtotalPaise: toPaise(quote.subtotal),
            platformFeePaise: quote.platformFeePaise || 0,
            tax: quote.tax,
            taxPaise: toPaise(quote.tax),
            taxRate: quote.taxRate,
            billingSnapshot: quote.billingSnapshot || null,
            totalUnits: quote.totalUnits,
            professionRequirementSnapshot: Array.isArray(matchResult.professionRequirements)
                ? matchResult.professionRequirements
                : [],
            items: quote.items.map((item) => {
                if (item.isConsultation) {
                    return {
                        service: null,
                        isConsultation: true,
                        pricingBasis: String(item.pricingBasis || 'per visit'),
                        categoryId: /^[a-f0-9]{24}$/i.test(String(item.categoryId || '')) ? String(item.categoryId) : '',
                        category: String(item.category || ''),
                        serviceGroupId: String(item.serviceGroupId || ''),
                        subServiceId: '',
                        subServiceTitle: '',
                        serviceTitle: item.serviceTitle,
                        variantId: 'consultation',
                        variantTitle: '',
                        variantName: item.variantName,
                        leafName: item.leafName || item.serviceTitle,
                        unitPrice: item.unitPrice,
                        unitPricePaise: toPaise(item.unitPrice),
                        quantity: 1,
                        lineTotal: item.lineTotal,
                        lineTotalPaise: toPaise(item.lineTotal),
                        currency: item.currency,
                        duration: '',
                    };
                }
                const srvDoc = servicesById.get(String(item.service || ''));
                const catId = String(
                    item.categoryId || srvDoc?.categoryId?._id || srvDoc?.categoryId || ''
                ).trim();
                const catName = String(
                    item.category || srvDoc?.categoryId?.name || srvDoc?.category || ''
                ).trim();
                const itemLeaf = resolveItemLeafName(item, item.serviceTitle || 'Service');
                const reqEntry = (Array.isArray(matchResult.professionRequirements)
                    ? matchResult.professionRequirements
                    : []
                ).find(
                    (r) =>
                        String(r.serviceId) === String(item.service || '') &&
                        String(r.subServiceId || '') === String(item.subServiceId || '') &&
                        String(r.variantId || 'base') === String(item.variantId || 'base')
                );
                return {
                    service: item.service,
                    isConsultation: Boolean(item.isConsultation),
                    pricingBasis: String(item.pricingBasis || ''),
                    categoryId: /^[a-f0-9]{24}$/i.test(catId) ? catId : '',
                    category: catName,
                    serviceGroupId: String(item.serviceGroupId || item.service || ''),
                    subServiceId: String(item.subServiceId || ''),
                    subServiceTitle: String(item.subServiceTitle || ''),
                    serviceTitle: item.serviceTitle,
                    variantId: item.variantId,
                    variantTitle: String(item.variantTitle || ''),
                    variantName: item.variantName,
                    leafName: itemLeaf,
                    unitPrice: item.unitPrice,
                    unitPricePaise: toPaise(item.unitPrice),
                    quantity: item.quantity,
                    lineTotal: item.lineTotal,
                    lineTotalPaise: toPaise(item.lineTotal),
                    currency: item.currency,
                    duration: item.duration,
                    requiredSkillKeys: Array.isArray(reqEntry?.requiredSkillKeys) ? reqEntry.requiredSkillKeys : [],
                    eligibleProfessionSnapshots: Array.isArray(reqEntry?.eligibleProfessions)
                        ? reqEntry.eligibleProfessions
                        : [],
                };
            }),
            // Payment method is collected strictly after service completion — never charged at checkout
            paymentMethod: 'pending',
            paymentMode: 'Pending',
            paymentStatus: 'pending',
        };
        if (cleanIdempotencyKey) {
            bookingData.idempotencyKey = cleanIdempotencyKey;
        }

        const createdBooking = await saveBookingWithUniqueIds(bookingData, Booking);

        // Clear submitted items from the customer's persistent DB cart across all devices
        await clearBookedItemsFromUserCart({
            userId: req.user._id,
            bookedItems: quote.items,
            io: req.io,
        }).catch(() => {});

        const firstServiceDoc = result.isConsultationOrder ? null : servicesById.get(String(primaryItem.service || ''));
        const categoryDisplayName = String(
            result.isConsultationOrder
                ? result.consultation.categoryName
                : firstServiceDoc?.categoryId?.name || firstServiceDoc?.category || primaryItem.serviceTitle || 'Service'
        ).trim();
        const customerLabel = await getCustomerMonitorLabel(req.user._id, String(customerName || req.user.name || ''));

        await upsertBookingMatchTrace({
            booking: createdBooking,
            customerId: req.user._id,
            customerLabel,
            categoryName: categoryDisplayName,
            items: bookingData.items,
            address: sanitizedAddress,
            bookingMode,
            matchResult,
            notifiedProviderIds: notifiedProviders,
            radiusKm: 15,
            isRetry: false,
            io: req.io,
        });

        // Notify customer that search started (CUSTOMER app only)
        const areaSafe = String(sanitizedAddress.locality || addrCity || 'your area').trim();
        await dispatchNotification({
            io: req.io,
            recipientId: req.user._id,
            appType: 'CUSTOMER',
            type: 'booking_update',
            title: 'Finding nearby providers',
            message: `We are notifying eligible professionals near ${areaSafe} for ${summaryLabel}.`,
            pushTitle: 'Searching for a provider',
            pushBody: `Looking for an available professional near ${areaSafe}.`,
            link: `/finding/${createdBooking._id}`,
            tag: `booking-${createdBooking._id}`,
            eventId: `booking-submitted-${createdBooking._id}`,
            relatedEntityId: String(createdBooking._id),
            relatedEntityType: 'booking',
        });

        // Notify every eligible nearby provider (PROVIDER app only, lock-screen safe)
        for (const targetProviderId of notifiedProviders) {
            await dispatchNotification({
                io: req.io,
                recipientId: targetProviderId,
                senderId: req.user._id,
                appType: 'PROVIDER',
                type: 'booking_request',
                title: 'New service request',
                message: `New request for ${summaryLabel} near ${areaSafe}. Accept to claim this job.`,
                pushTitle: 'New service request',
                pushBody: `${primaryItem.serviceTitle || 'Service'} available near ${areaSafe}. Tap to view.`,
                link: `/provider-app/jobs/${createdBooking._id}`,
                tag: `req-${createdBooking._id}`,
                eventId: `booking-req-${createdBooking._id}-${targetProviderId}`,
                relatedEntityId: String(createdBooking._id),
                relatedEntityType: 'booking',
                meta: createdBooking.searchExpiresAt ? { expiresAt: createdBooking.searchExpiresAt } : undefined,
            });

            if (req.io) {
                const providerRoom = String(targetProviderId);
                req.io.to(providerRoom).emit('bookingUpdate', { type: 'new_booking', bookingId: String(createdBooking._id) });
            }
        }

        // Mark offers as SENT only after server dispatch — never RECEIVED until provider client ack
        await markOffersSent({
            bookingId: createdBooking._id,
            providerIds: notifiedProviders,
            eventId: `dispatch-${createdBooking._id}`,
            io: req.io,
        });

        const createdPayload = formatBookingMatchPayload(createdBooking, req.user._id);
        if (req.io) {
            req.io.to(String(req.user._id)).emit('bookingUpdate', createdPayload);
        }
        res.status(201).json(createdPayload);
    } catch (error) {
        if (error?.code === 11000 && req.body?.idempotencyKey) {
            const existing = await Booking.findOne({
                user: req.user._id,
                idempotencyKey: String(req.body.idempotencyKey).trim(),
            });
            if (existing) return res.status(200).json(formatBookingMatchPayload(existing, req.user._id));
        }
        if (isActiveSlotDuplicateError(error)) {
            const active = await findCustomerActiveBooking(req.user._id);
            return res.status(409).json(buildActiveBookingConflictPayload(active));
        }
        if (error?.code === 'BILLING_CONFIG_MISSING') {
            return res.status(error.statusCode || 503).json({
                code: error.code,
                message: error.message,
            });
        }
        res.status(500).json({ message: error.message });
    }
};

// @desc    Get logged in user bookings (supports ?status=, ?mode=, ?page=, ?limit=, ?withMeta=1)
// @route   GET /api/bookings/mybookings
// @access  Private
export const getMyBookings = async (req, res) => {
    try {
        const statusFilter = normalizeBookingFilterKey(req.query.status);
        if (!statusFilter) {
            return res.status(400).json({
                code: 'INVALID_STATUS_FILTER',
                message: 'Invalid booking status filter.',
            });
        }

        const baseFilter = { user: req.user._id, ...ACTIVE_BOOKING_FILTER };
        const mode = String(req.query.mode || '').trim();
        if (['FIXED_PRICE', 'HOURLY_PROVIDER'].includes(mode)) {
            baseFilter.bookingMode = mode;
        }

        const statusMatch = buildMongoStatusMatch(statusFilter);
        const listFilter = statusMatch ? { ...baseFilter, ...statusMatch } : baseFilter;
        const pagination = parseListPagination(req.query);
        const withMeta = shouldReturnWithMeta(req.query);

        let listQuery = Booking.find(listFilter)
            .populate(SERVICE_WITH_CATEGORY_POPULATE)
            .populate({
                path: 'items.service',
                select: 'title category categoryId',
                populate: { path: 'categoryId', select: 'name slug image' },
            })
            .populate('provider', 'name avatar phone')
            .sort({ createdAt: -1 });
        if (pagination.enabled) {
            listQuery = listQuery.skip(pagination.skip).limit(pagination.limit);
        }

        const [bookings, statusGroups, filteredTotal] = await Promise.all([
            listQuery,
            Booking.aggregate([
                { $match: baseFilter },
                { $group: { _id: '$status', count: { $sum: 1 } } },
            ]),
            statusMatch ? Booking.countDocuments(listFilter) : Promise.resolve(null),
        ]);

        const counts = buildStatusCountsFromGroups(statusGroups);
        const total = statusMatch ? Number(filteredTotal || 0) : counts.all;

        await Promise.all(bookings.map((b) => ensureBookingIdsBackfilled(b, Booking)));
        const bookingIds = bookings.map((b) => b._id);
        const reviews = bookingIds.length > 0
            ? await Review.find({ bookingId: { $in: bookingIds }, user: req.user._id })
                  .select('bookingId rating comment createdAt')
                  .lean()
            : [];
        const reviewByBooking = new Map(reviews.map((r) => [String(r.bookingId), r]));
        const needsCustomerPin = bookings.some(
            (b) => b.status === 'confirmed' && !b.serviceOtpVerifiedAt
        );
        const customerPin = needsCustomerPin
            ? (await ensureUserServiceOtp(User, req.user._id)).otp
            : '';
        const hydratedBookings = await hydrateBookingsItemImages(bookings, Service);
        const serialized = hydratedBookings.map((b) => {
            const payload = serializeBooking(attachCustomerOtp(b, req.user._id, customerPin));
            const rev = reviewByBooking.get(String(b._id));
            payload.review = rev
                ? { rating: rev.rating, comment: rev.comment, createdAt: rev.createdAt }
                : null;
            return payload;
        });

        res.setHeader('X-Total-Count', String(total));
        if (withMeta) {
            const limit = pagination.enabled ? pagination.limit : total || serialized.length;
            const totalPages = pagination.enabled && pagination.limit > 0
                ? Math.max(1, Math.ceil(total / pagination.limit))
                : 1;
            return res.json({
                bookings: serialized,
                total,
                page: pagination.page,
                limit,
                totalPages,
                filter: statusFilter,
                counts,
            });
        }
        return res.json(serialized);
    } catch (error) {
        return res.status(500).json({ message: error.message });
    }
};

// @desc    Get bookings & nearby dispatched pending requests for logged in provider
// @route   GET /api/bookings/provider
// @access  Private/Provider
export const getProviderBookings = async (req, res) => {
    try {
        const rawScope = String(req.query.scope || '').trim().toLowerCase();
        if (rawScope && !['active', 'history'].includes(rawScope)) {
            return res.status(400).json({
                code: 'INVALID_SCOPE',
                message: 'Invalid jobs scope.',
            });
        }

        const statusFilter = normalizeBookingFilterKey(req.query.status);
        if (!statusFilter) {
            return res.status(400).json({
                code: 'INVALID_STATUS_FILTER',
                message: 'Invalid booking status filter.',
            });
        }

        const mode = String(req.query.mode || '').trim();
        const modeClause = ['FIXED_PRICE', 'HOURLY_PROVIDER'].includes(mode)
            ? { bookingMode: mode }
            : {};

        const pagination = parseListPagination(req.query);
        const withMeta = shouldReturnWithMeta(req.query);

        // Dedicated completed-only Job History scope (newest completed first, no broadcasts)
        if (rawScope === 'history') {
            const historyFilter = {
                ...ACTIVE_BOOKING_FILTER,
                ...modeClause,
                provider: req.user._id,
                status: { $in: ['completed', 'delivered'] },
            };
            let histQuery = Booking.find(historyFilter)
                .populate(SERVICE_WITH_CATEGORY_POPULATE)
                .populate({
                    path: 'items.service',
                    select: 'title category categoryId',
                    populate: { path: 'categoryId', select: 'name slug image' },
                })
                .populate('user', 'name avatar phone')
                .sort({ completedAt: -1, updatedAt: -1, createdAt: -1 });
            if (pagination.enabled) {
                histQuery = histQuery.skip(pagination.skip).limit(pagination.limit);
            }

            const [provDoc, bookings, total] = await Promise.all([
                User.findById(req.user._id).select('geoCoordinates').lean(),
                histQuery,
                Booking.countDocuments(historyFilter),
            ]);

            await Promise.all(bookings.map((b) => ensureBookingIdsBackfilled(b, Booking)));
            const pLng = Number(provDoc?.geoCoordinates?.coordinates?.[0]);
            const pLat = Number(provDoc?.geoCoordinates?.coordinates?.[1]);
            const providerCoords =
                Number.isFinite(pLat) && Number.isFinite(pLng) && (pLat !== 0 || pLng !== 0)
                    ? { lat: pLat, lng: pLng }
                    : null;

            const completedOnly = bookings.filter((b) =>
                ['completed', 'delivered'].includes(String(b.status || '').toLowerCase())
            );
            const hydratedCompleted = await hydrateBookingsItemImages(completedOnly, Service);
            const serialized = hydratedCompleted.map((b) =>
                serializeBookingForProviderRequest(sanitizeBookingForProvider(b, providerCoords))
            );
            const counts = { ...createEmptyStatusCounts(), completed: total, all: total };

            res.setHeader('X-Total-Count', String(total));
            if (withMeta) {
                const limit = pagination.enabled ? pagination.limit : total || serialized.length;
                const totalPages = pagination.enabled && pagination.limit > 0
                    ? Math.max(1, Math.ceil(total / pagination.limit))
                    : 1;
                return res.json({
                    bookings: serialized,
                    total,
                    page: pagination.page,
                    limit,
                    totalPages,
                    filter: 'completed',
                    scope: 'history',
                    counts,
                });
            }
            return res.json(serialized);
        }

        const now = new Date();
        const activeWindow = buildActiveOfferWindowClause(now);
        const pendingBroadcastClause = {
            bookingMode: { $ne: 'HOURLY_PROVIDER' },
            status: 'pending',
            expiredAt: null,
            notifiedProviders: req.user._id,
            declinedProviders: { $ne: req.user._id },
            ...activeWindow,
        };

        const ownedClause = rawScope === 'active'
            ? {
                  provider: req.user._id,
                  $or: [
                      { status: { $in: ['confirmed', 'in_progress', 'revision_requested'] } },
                      { status: 'pending', expiredAt: null, ...activeWindow },
                  ],
              }
            : {
                  provider: req.user._id,
                  $or: [
                      { status: { $ne: 'pending' } },
                      { status: 'pending', expiredAt: null, ...activeWindow },
                  ],
              };

        const statusMatch = buildMongoStatusMatch(statusFilter);
        const includeBroadcasts = statusFilter === 'all' || statusFilter === 'pending';

        const [provDoc, extras, profCtx, ownedNonPendingGroups, pendingCandidates] = await Promise.all([
            User.findById(req.user._id).select(PROVIDER_MATCH_SELECT).lean(),
            hydrateProviderEligibilityExtras([req.user._id]),
            loadActiveProfessionContext(),
            Booking.aggregate([
                {
                    $match: {
                        ...ACTIVE_BOOKING_FILTER,
                        ...modeClause,
                        provider: req.user._id,
                        status: rawScope === 'active'
                            ? { $in: ['confirmed', 'in_progress', 'revision_requested'] }
                            : { $ne: 'pending' },
                    },
                },
                { $group: { _id: '$status', count: { $sum: 1 } } },
            ]),
            Booking.find({
                ...ACTIVE_BOOKING_FILTER,
                ...modeClause,
                status: 'pending',
                expiredAt: null,
                ...activeWindow,
                $or: [
                    { provider: req.user._id },
                    {
                        bookingMode: { $ne: 'HOURLY_PROVIDER' },
                        notifiedProviders: req.user._id,
                        declinedProviders: { $ne: req.user._id },
                    },
                ],
            })
                .select(
                    'bookingMode user status service items address categoryId serviceTitleSnapshot provider notifiedProviders declinedProviders date timeSlot scheduledStart scheduledEnd durationMinutes estimatedDurationMinutes searchExpiresAt searchPhase searchDecisionExpiresAt expiredAt'
                )
                .populate({
                    path: 'service',
                    select: 'title category categoryId isConsultation',
                    populate: { path: 'categoryId', select: 'name slug' },
                })
                .populate({
                    path: 'items.service',
                    select: 'title category categoryId isConsultation',
                    populate: { path: 'categoryId', select: 'name slug' },
                })
                .lean(),
        ]);

        const provOfferings = extras.offeringsByProvider.get(String(req.user._id)) || [];
        const provLocations = extras.serviceLocationsByProvider.get(String(req.user._id)) || [];
        const eligibilityOpts = {
            radiusKm: 25,
            offerings: provOfferings,
            extraServiceLocations: provLocations,
            activeProfessionIds: profCtx.hasProfessionSystem ? profCtx.activeProfessionIds : null,
            requireProfessionMapping: profCtx.hasProfessionSystem,
        };

        const pendingItemsToHydrate = pendingCandidates.flatMap((b) =>
            b.bookingMode === 'HOURLY_PROVIDER' ? [] : (Array.isArray(b.items) ? b.items : [])
        );
        const livePendingServicesMap = await hydrateServicesForItems(pendingItemsToHydrate, new Map());

        // Re-apply the exact same live-catalog strict eligibility gate used by matching & accept
        // to BOTH pending assigned and pending broadcast non-hourly bookings before counts & pagination
        const eligiblePendingIds = pendingCandidates
            .filter((b) => {
                if (b.bookingMode === 'HOURLY_PROVIDER') {
                    return String(b.provider?._id || b.provider || '') === String(req.user._id);
                }
                return isProviderEligibleForBooking(
                    provDoc,
                    b,
                    livePendingServicesMap,
                    eligibilityOpts
                );
            })
            .map((b) => b._id);

        const counts = buildStatusCountsFromGroups(ownedNonPendingGroups);
        counts.pending += eligiblePendingIds.length;
        counts.all += eligiblePendingIds.length;

        // If an active-scope caller explicitly asks for completed/cancelled, return empty cleanly
        if (rawScope === 'active' && ['completed', 'cancelled'].includes(statusFilter)) {
            res.setHeader('X-Total-Count', '0');
            if (withMeta) {
                return res.json({
                    bookings: [],
                    total: 0,
                    page: pagination.page,
                    limit: pagination.enabled ? pagination.limit : 0,
                    totalPages: 1,
                    filter: statusFilter,
                    scope: 'active',
                    counts,
                });
            }
            return res.json([]);
        }

        const ownedNonPendingClause = {
            provider: req.user._id,
            status:
                rawScope === 'active'
                    ? { $in: ['confirmed', 'in_progress', 'revision_requested'] }
                    : { $ne: 'pending' },
        };

        let listFilter;
        if (!statusMatch) {
            listFilter = eligiblePendingIds.length > 0
                ? {
                      ...ACTIVE_BOOKING_FILTER,
                      ...modeClause,
                      $or: [
                          ownedNonPendingClause,
                          { _id: { $in: eligiblePendingIds } },
                      ],
                  }
                : { ...ACTIVE_BOOKING_FILTER, ...modeClause, ...ownedNonPendingClause };
        } else if (includeBroadcasts) {
            listFilter = eligiblePendingIds.length > 0
                ? {
                      ...ACTIVE_BOOKING_FILTER,
                      ...modeClause,
                      $or: [
                          { ...ownedNonPendingClause, ...statusMatch },
                          { _id: { $in: eligiblePendingIds } },
                      ],
                  }
                : { ...ACTIVE_BOOKING_FILTER, ...modeClause, ...ownedNonPendingClause, ...statusMatch };
        } else {
            // Non-pending filters strictly query assigned provider bookings only (never broadcast offers)
            listFilter = {
                ...ACTIVE_BOOKING_FILTER,
                ...modeClause,
                provider: req.user._id,
                ...statusMatch,
            };
        }

        let listQuery = Booking.find(listFilter)
            .populate(SERVICE_WITH_CATEGORY_POPULATE)
            .populate({
                path: 'items.service',
                select: 'title category categoryId isConsultation',
                populate: { path: 'categoryId', select: 'name slug image' },
            })
            .populate('user', 'name avatar phone')
            .sort({ createdAt: -1 });
        if (pagination.enabled) {
            listQuery = listQuery.skip(pagination.skip).limit(pagination.limit);
        }

        const [bookings, total] = await Promise.all([
            listQuery,
            statusMatch
                ? Booking.countDocuments(listFilter)
                : Promise.resolve(counts.all),
        ]);

        await Promise.all(bookings.map((b) => ensureBookingIdsBackfilled(b, Booking)));
        const pLng = Number(provDoc?.geoCoordinates?.coordinates?.[0]);
        const pLat = Number(provDoc?.geoCoordinates?.coordinates?.[1]);
        const providerCoords =
            Number.isFinite(pLat) && Number.isFinite(pLng) && (pLat !== 0 || pLng !== 0)
                ? { lat: pLat, lng: pLng }
                : null;

        // Defense-in-depth: exclude expired pending offers and enforce identical live eligibility check
        const authorizedBookings = bookings.filter((b) => {
            if (!matchesBookingStatusFilter(b, statusFilter)) return false;
            const rawStatus = String(b.status || '').toLowerCase();
            if (rawScope === 'active' && !['pending', 'confirmed', 'in_progress', 'revision_requested'].includes(rawStatus)) {
                return false;
            }
            if (b.status === 'pending' && isOfferExpired(b, now.getTime())) return false;
            if (b.status === 'pending' && b.bookingMode !== 'HOURLY_PROVIDER') {
                return isProviderEligibleForBooking(
                    provDoc,
                    b,
                    livePendingServicesMap,
                    eligibilityOpts
                );
            }
            return true;
        });

        // Reconcile unknown count cleanly without inflating other buckets
        const hydratedAuthorized = await hydrateBookingsItemImages(authorizedBookings, Service);
        const serialized = hydratedAuthorized.map((b) =>
            serializeBookingForProviderRequest(sanitizeBookingForProvider(b, providerCoords))
        );

        res.setHeader('X-Total-Count', String(total));
        if (withMeta) {
            const limit = pagination.enabled ? pagination.limit : total || serialized.length;
            const totalPages = pagination.enabled && pagination.limit > 0
                ? Math.max(1, Math.ceil(total / pagination.limit))
                : 1;
            return res.json({
                bookings: serialized,
                total,
                page: pagination.page,
                limit,
                totalPages,
                filter: statusFilter,
                ...(rawScope ? { scope: rawScope } : {}),
                counts,
            });
        }
        return res.json(serialized);
    } catch (error) {
        return res.status(500).json({ message: error.message });
    }
};

// @desc    Get the logged-in customer's latest active provider-finding booking
// @route   GET /api/bookings/active
// @access  Private
export const getActiveBooking = async (req, res) => {
    try {
        const active = await Booking.findOne({
            ...ACTIVE_BOOKING_FILTER,
            user: req.user._id,
            status: { $in: ACTIVE_BOOKING_STATUSES },
        })
            .populate(SERVICE_WITH_CATEGORY_POPULATE)
            .populate('provider', 'name fullName avatar profileImage phone')
            .sort({ createdAt: -1 });

        if (!active) {
            return res.json({ activeBooking: null });
        }

        // Process elapsed search/decision deadline lazily so refreshes & reconnects unlock immediately
        if (active.status === 'pending' && active.bookingMode !== 'HOURLY_PROVIDER') {
            await processSearchTimeouts({ io: req.io, singleBookingId: active._id }).catch(() => {});
        }
        const refreshed = await Booking.findById(active._id)
            .populate(SERVICE_WITH_CATEGORY_POPULATE)
            .populate('provider', 'name fullName avatar profileImage phone');

        if (!refreshed || refreshed.isArchived || !isBookingActiveStatus(refreshed.status)) {
            return res.json({ activeBooking: null });
        }

        let providerLocationDoc = null;
        if (
            refreshed.status === 'confirmed' &&
            !refreshed.serviceOtpVerifiedAt &&
            refreshed.provider
        ) {
            const provId = refreshed.provider._id || refreshed.provider;
            providerLocationDoc = await User.findById(provId)
                .select('geoCoordinates locationHistory updatedAt')
                .lean()
                .catch(() => null);
        }

        const customerPin =
            refreshed.status === 'confirmed' && !refreshed.serviceOtpVerifiedAt
                ? (await ensureUserServiceOtp(User, req.user._id)).otp
                : '';
        return res.json({
            activeBooking: formatBookingMatchPayload(refreshed, req.user._id, {
                viewerRole: req.user.role,
                providerLocationDoc,
                customerServiceStartOtp: customerPin,
            }),
        });
    } catch (error) {
        return res.status(500).json({ message: 'Unable to check active booking.' });
    }
};

// @desc    Get real-time match status snapshot for refresh/reconnect recovery
// @route   GET /api/bookings/:id/status
// @access  Private
export const getBookingMatchStatus = async (req, res) => {
    try {
        if (!isValidObjectId(req.params.id)) {
            return res.status(400).json({ message: 'Invalid booking ID.' });
        }
        await processSearchTimeouts({ io: req.io, singleBookingId: req.params.id }).catch(() => {});
        const booking = await Booking.findById(req.params.id)
            .populate('user', 'name fullName avatar profileImage')
            .populate('provider', 'name fullName avatar profileImage phone')
            .populate({
                path: 'service',
                select: 'title category categoryId images',
                populate: { path: 'categoryId', select: 'name slug image' },
            });

        if (!booking) return res.status(404).json({ message: 'Booking not found.' });

        const viewerId = String(req.user._id);
        const isOwner = String(booking.user?._id || booking.user || '') === viewerId;
        const isAssignedProvider = String(booking.provider?._id || booking.provider || '') === viewerId;
        const isNotified =
            Array.isArray(booking.notifiedProviders) &&
            booking.notifiedProviders.some((id) => String(id) === viewerId);

        if (req.user.role !== 'admin' && !isOwner && !isAssignedProvider && !isNotified) {
            return res.status(403).json({ message: 'Not authorized.' });
        }

        let providerLocationDoc = null;
        if (
            booking.status === 'confirmed' &&
            !booking.serviceOtpVerifiedAt &&
            booking.provider &&
            (isOwner || req.user.role === 'admin')
        ) {
            const provId = booking.provider._id || booking.provider;
            providerLocationDoc = await User.findById(provId)
                .select('geoCoordinates locationHistory updatedAt')
                .lean();
        }

        let cancellationDetailsDoc = null;
        if (booking.status === 'cancelled' && (isOwner || req.user.role === 'admin')) {
            const metaDoc = await Booking.findById(booking._id)
                .select('+cancellationDetails cancellationDetails')
                .lean()
                .catch(() => null);
            cancellationDetailsDoc = metaDoc?.cancellationDetails || null;
        }

        const customerPin =
            isOwner && booking.status === 'confirmed' && !booking.serviceOtpVerifiedAt
                ? (await ensureUserServiceOtp(User, req.user._id)).otp
                : '';
        return res.json(
            formatBookingMatchPayload(booking, req.user._id, {
                viewerRole: req.user.role,
                providerLocationDoc,
                cancellationDetailsDoc,
                customerServiceStartOtp: customerPin,
            })
        );
    } catch (error) {
        return res.status(500).json({ message: 'Unable to load booking status.' });
    }
};

// @desc    Atomically cancel a pending or confirmed booking request
// @route   POST /api/bookings/:id/cancel
// @access  Private (Booking Customer)
export const cancelBookingRequest = async (req, res) => {
    try {
        if (!isValidObjectId(req.params.id)) {
            return res.status(400).json({ message: 'Invalid booking ID.' });
        }
        const now = new Date();
        const rawReason = String(req.body?.reason || '').trim().toUpperCase();
        const cancellationReason =
            rawReason === 'NO_PROVIDER_FOUND' ? 'NO_PROVIDER_FOUND' : 'CUSTOMER_CANCELLED';
        const rejectionNote =
            cancellationReason === 'NO_PROVIDER_FOUND'
                ? 'No provider found — cancelled by customer.'
                : 'Cancelled by customer.';
        const previousSnapshot = await Booking.findById(req.params.id)
            .select('notifiedProviders provider user status')
            .lean();

        if (!previousSnapshot) {
            return res.status(404).json({ message: 'Booking not found.' });
        }
        if (String(previousSnapshot.user) !== String(req.user._id)) {
            return res.status(403).json({ message: 'Not authorized to cancel this booking.' });
        }

        const isAssignedCancellation = previousSnapshot.status === 'confirmed';
        let cancellationDetailsToSave = null;
        if (isAssignedCancellation) {
            const validation = validatePostAssignmentCancellationReason({
                reasonCode: req.body?.reasonCode || req.body?.cancellationReasonCode || '',
                customReason: req.body?.customReason || '',
            });
            if (!validation.valid) {
                return res.status(400).json({
                    code: validation.code,
                    message: validation.message,
                });
            }
            cancellationDetailsToSave = {
                reasonCode: validation.reasonCode,
                reasonLabel: validation.reasonLabel,
                customReason: validation.customReason,
                cancelledBy: req.user._id,
                cancelledByRole: req.user.role || 'user',
                wasAssigned: true,
                cancelledAt: now,
            };
        }

        const setFields = {
            status: 'cancelled',
            activeSlotKey: null,
            searchPhase: 'CLOSED',
            searchDecisionExpiresAt: null,
            searchPausedAt: null,
            notifiedProviders: [],
            cancelledAt: now,
            cancellationReason,
            rejectionReason: rejectionNote,
            serviceOtpHash: undefined,
            serviceOtpEncrypted: undefined,
            serviceOtpExpiry: undefined,
            ...(cancellationDetailsToSave ? { cancellationDetails: cancellationDetailsToSave } : {}),
        };

        const updated = await Booking.findOneAndUpdate(
            {
                _id: req.params.id,
                user: req.user._id,
                status: { $in: ['pending', 'confirmed'] },
            },
            {
                $set: setFields,
                $push: {
                    statusHistory: {
                        status: 'cancelled',
                        at: now,
                        note: rejectionNote,
                    },
                },
            },
            { new: true }
        )
            .populate('service', 'title category images')
            .populate('provider', 'name fullName avatar profileImage phone');

        if (!updated) {
            const exists = await Booking.findById(req.params.id).select('user status cancellationReason').lean();
            if (!exists) return res.status(404).json({ message: 'Booking not found.' });
            if (String(exists.user) !== String(req.user._id)) {
                return res.status(403).json({ message: 'Not authorized to cancel this booking.' });
            }
            if (exists.status === 'cancelled') {
                const reasonDoc = await Booking.findById(req.params.id)
                    .select('+cancellationDetails cancellationDetails')
                    .lean()
                    .catch(() => null);
                const resolvedReason = exists.cancellationReason || cancellationReason;
                const displayReason = resolveCancellationReasonDisplay({
                    cancellationDetails: reasonDoc?.cancellationDetails || null,
                    cancellationReason: resolvedReason,
                });
                return res.json({
                    status: 'cancelled',
                    searchPhase: 'CLOSED',
                    cancellationReason: resolvedReason,
                    ...(displayReason ? { cancellationReasonDisplay: displayReason } : {}),
                    matchState: 'CANCELLED',
                    _id: req.params.id,
                });
            }
            return res.status(409).json({
                code: 'CANNOT_CANCEL',
                message: 'This booking can no longer be cancelled after service has started.',
            });
        }

        await revokeBookingChatAccess(updated._id, { cancelled: true });

        await finalizeTraceClosed({
            bookingId: updated._id,
            status: cancellationReason === 'NO_PROVIDER_FOUND' ? 'EXPIRED' : 'CANCELLED',
            note: rejectionNote,
            io: req.io,
        });

        await cleanupStaleBookingRequestNotifications({
            bookingId: updated._id,
            io: req.io,
        });

        const customerPayload = formatBookingMatchPayload(updated, req.user._id, {
            viewerRole: req.user.role,
            cancellationDetailsDoc: cancellationDetailsToSave,
        });
        const providerPayload = formatBookingMatchPayload(updated, null, {
            viewerRole: 'provider',
        });
        const notifyTargets = new Set([
            ...(Array.isArray(previousSnapshot?.notifiedProviders)
                ? previousSnapshot.notifiedProviders.map(String)
                : []),
            ...(previousSnapshot?.provider ? [String(previousSnapshot.provider)] : []),
        ]);

        for (const targetId of notifyTargets) {
            await dispatchNotification({
                io: req.io,
                recipientId: targetId,
                senderId: req.user._id,
                appType: 'PROVIDER',
                type: 'booking_rejected',
                title: 'Booking cancelled',
                message: `The customer cancelled the request for ${updated.service?.title || 'the service'}.`,
                pushTitle: 'Booking cancelled',
                pushBody: 'A customer cancelled their service request. Tap to view jobs.',
                link: `/provider-app/jobs/${updated._id}`,
                tag: `req-${updated._id}`,
                eventId: `booking-cancel-prov-${updated._id}-${targetId}`,
                relatedEntityId: String(updated._id),
                relatedEntityType: 'booking',
            });
            if (req.io) {
                req.io.to(targetId).emit('bookingCancelled', providerPayload);
                req.io.to(targetId).emit('bookingUpdate', providerPayload);
            }
        }
        await dispatchNotification({
            io: req.io,
            recipientId: req.user._id,
            appType: 'CUSTOMER',
            type: 'booking_rejected',
            title: 'Booking cancelled',
            message: `Your booking request for ${updated.service?.title || 'the service'} was cancelled.`,
            pushTitle: 'Booking cancelled',
            pushBody: 'Your service request has been cancelled.',
            link: '/bookings',
            tag: `booking-${updated._id}`,
            eventId: `booking-cancel-cust-${updated._id}`,
            relatedEntityId: String(updated._id),
            relatedEntityType: 'booking',
        });

        if (req.io) {
            const customerRoom = String(req.user._id);
            req.io.to(customerRoom).emit('bookingCancelled', customerPayload);
            req.io.to(customerRoom).emit('bookingUpdate', customerPayload);
            req.io.to(customerRoom).emit('orderChatClosed', {
                bookingId: String(updated._id),
                status: 'cancelled',
            });
            for (const targetId of notifyTargets) {
                req.io.to(targetId).emit('orderChatClosed', {
                    bookingId: String(updated._id),
                    status: 'cancelled',
                });
            }
        }

        return res.json(customerPayload);
    } catch (error) {
        console.error('cancelBookingRequest error:', error.message);
        return res.status(500).json({ message: 'Could not cancel booking request.' });
    }
};

// @desc    Retry matching nearby providers for an expired or empty pending request
// @route   POST /api/bookings/:id/retry
// @access  Private (Booking Customer)
export const retryBookingSearch = async (req, res) => {
    try {
        if (!isValidObjectId(req.params.id)) {
            return res.status(400).json({ message: 'Invalid booking ID.' });
        }
        await processSearchTimeouts({ io: req.io, singleBookingId: req.params.id }).catch(() => {});
        const booking = await Booking.findById(req.params.id);
        if (!booking) return res.status(404).json({ message: 'Booking not found.' });
        if (String(booking.user) !== String(req.user._id)) {
            return res.status(403).json({ message: 'Not authorized to retry this booking.' });
        }
        if (booking.status !== 'pending') {
            return res.status(409).json({
                code: 'NOT_PENDING',
                message: 'Only pending booking requests can be searched again.',
            });
        }

        const servicesById = await loadServicesMap(
            (booking.items || []).map((i) => ({ serviceId: String(i.service || '') }))
        );
        const matchResultRetry = await findEligibleProvidersWithDiagnostics({
            address: booking.address,
            customerId: req.user._id,
            requestedItems: booking.items || [],
            servicesById,
            bookingMode: booking.bookingMode || 'FIXED_PRICE',
            radiusKm: 25,
        });
        const { providerIds: nearbyProviderIds, diagnostics } = matchResultRetry;
        const firstRetryService = servicesById.get(String(booking.items?.[0]?.service || booking.service || ''));
        const retryCategoryName = String(
            firstRetryService?.categoryId?.name || firstRetryService?.category || booking.items?.[0]?.serviceTitle || 'Service'
        ).trim();
        const retryCustomerLabel = await getCustomerMonitorLabel(req.user._id, booking.customerName || req.user.name || '');

        if (nearbyProviderIds.length === 0) {
            if (process.env.NODE_ENV !== 'production') {
                console.log('[matching:retry] 0 eligible providers:', JSON.stringify(diagnostics));
            }
            booking.notifiedProviders = [];
            booking.searchExpiresAt = new Date();
            await booking.save();

            await upsertBookingMatchTrace({
                booking,
                customerId: req.user._id,
                customerLabel: retryCustomerLabel,
                categoryName: retryCategoryName,
                items: booking.items || [],
                address: booking.address,
                bookingMode: booking.bookingMode || 'FIXED_PRICE',
                matchResult: matchResultRetry,
                notifiedProviderIds: [],
                radiusKm: 25,
                isRetry: true,
                io: req.io,
            });
            const payload = formatBookingMatchPayload(booking, req.user._id);
            await dispatchNotification({
                io: req.io,
                recipientId: req.user._id,
                appType: 'CUSTOMER',
                type: 'booking_update',
                title: 'No provider available',
                message: 'No eligible nearby professional is available right now. Try again shortly.',
                pushTitle: 'No provider available',
                pushBody: 'Open SkillNear to retry your booking search.',
                link: `/finding/${booking._id}`,
                tag: `booking-${booking._id}`,
                eventId: `booking-noprovider-${booking._id}-${Date.now()}`,
                relatedEntityId: String(booking._id),
                relatedEntityType: 'booking',
            });
            if (req.io) {
                req.io.to(String(req.user._id)).emit('bookingUpdate', payload);
            }
            return res.status(409).json({
                code: 'NO_PROVIDER_AVAILABLE',
                matchState: 'NO_PROVIDER_AVAILABLE',
                message: 'No eligible nearby provider is available right now. Please try again shortly.',
                booking: payload,
                ...(process.env.NODE_ENV !== 'production' ? { diagnostics } : {}),
            });
        }

        const searchConfigRetry = await getSearchTimeoutConfig();
        booking.notifiedProviders = nearbyProviderIds;
        booking.expiredAt = null;
        booking.searchPhase = 'SEARCHING';
        booking.searchPausedAt = null;
        booking.searchDecisionExpiresAt = null;
        booking.searchExpiresAt = new Date(
            Date.now() + Number(searchConfigRetry.defaultSearchDurationSeconds || 180) * 1000
        );
        await booking.save();

        await upsertBookingMatchTrace({
            booking,
            customerId: req.user._id,
            customerLabel: retryCustomerLabel,
            categoryName: retryCategoryName,
            items: booking.items || [],
            address: booking.address,
            bookingMode: booking.bookingMode || 'FIXED_PRICE',
            matchResult: matchResultRetry,
            notifiedProviderIds: nearbyProviderIds,
            radiusKm: 25,
            isRetry: true,
            io: req.io,
        });

        const populated = await Booking.findById(booking._id)
            .populate(SERVICE_WITH_CATEGORY_POPULATE)
            .populate('provider', 'name fullName avatar profileImage phone');

        const payload = formatBookingMatchPayload(populated, req.user._id);
        const areaLabel = booking.address?.locality || booking.address?.city || 'your area';
        const retryTag = Date.now();

        for (const targetId of nearbyProviderIds) {
            const targetRoom = String(targetId);
            await dispatchNotification({
                io: req.io,
                recipientId: targetId,
                senderId: req.user._id,
                appType: 'PROVIDER',
                type: 'booking_request',
                title: 'New service request',
                message: `Service available near ${areaLabel}. Tap to view and respond.`,
                pushTitle: 'New service request',
                pushBody: `${populated.service?.title || 'Service'} available near ${areaLabel}. Tap to view.`,
                link: `/provider-app/jobs/${booking._id}`,
                tag: `req-${booking._id}`,
                eventId: `booking-retry-${booking._id}-${targetId}-${retryTag}`,
                relatedEntityId: String(booking._id),
                relatedEntityType: 'booking',
                meta: booking.searchExpiresAt ? { expiresAt: booking.searchExpiresAt } : undefined,
            });
            if (req.io) {
                req.io.to(targetRoom).emit('bookingUpdate', {
                    type: 'new_booking',
                    bookingId: String(booking._id),
                });
            }
        }

        await markOffersSent({
            bookingId: booking._id,
            providerIds: nearbyProviderIds,
            eventId: `retry-dispatch-${booking._id}-${retryTag}`,
            io: req.io,
        });

        if (req.io) {
            req.io.to(String(req.user._id)).emit('bookingUpdate', payload);
        }

        return res.json(payload);
    } catch (error) {
        console.error('retryBookingSearch error:', error.message);
        return res.status(500).json({ message: 'Unable to retry provider search.' });
    }
};

// @desc    Extend a paused nearby provider search within configured maxExtensions & decision timeout
// @route   POST /api/bookings/:id/extend-search
// @access  Private (Booking Customer)
export const extendBookingSearch = async (req, res) => {
    try {
        if (!isValidObjectId(req.params.id)) {
            return res.status(400).json({ message: 'Invalid booking ID.' });
        }

        // First enforce any elapsed decision/search deadline atomically
        await processSearchTimeouts({ io: req.io, singleBookingId: req.params.id }).catch(() => {});

        const booking = await Booking.findById(req.params.id);
        if (!booking) return res.status(404).json({ message: 'Booking not found.' });
        if (String(booking.user) !== String(req.user._id)) {
            return res.status(403).json({ message: 'Not authorized to extend this booking search.' });
        }
        if (booking.status === 'cancelled') {
            return res.status(409).json({
                code: 'BOOKING_CANCELLED',
                message: 'This booking has already been cancelled.',
                booking: formatBookingMatchPayload(booking, req.user._id),
            });
        }
        if (booking.status !== 'pending') {
            return res.status(409).json({
                code: 'BOOKING_ALREADY_ACCEPTED',
                message: 'A provider has already accepted this booking.',
                booking: formatBookingMatchPayload(booking, req.user._id),
            });
        }

        const now = new Date();
        const searchConfig = await getSearchTimeoutConfig();
        const meta = getBookingSearchMeta(booking, searchConfig);

        // Idempotency guard: if a duplicate click arrives right after extension already succeeded
        const expectedRaw = req.body?.expectedExtensionsUsed;
        if (
            booking.searchPhase === 'SEARCHING' &&
            booking.searchExpiresAt &&
            new Date(booking.searchExpiresAt).getTime() > now.getTime() &&
            expectedRaw !== undefined &&
            Number(expectedRaw) < meta.extensionsUsed
        ) {
            const populatedDup = await Booking.findById(booking._id)
                .populate(SERVICE_WITH_CATEGORY_POPULATE)
                .populate('provider', 'name fullName avatar profileImage phone');
            return res.json(formatBookingMatchPayload(populatedDup || booking, req.user._id));
        }

        if (booking.searchPhase !== 'AWAITING_EXTENSION_DECISION') {
            return res.status(409).json({
                code: 'NOT_AWAITING_EXTENSION',
                message: 'This booking is not currently paused for a search extension.',
                booking: formatBookingMatchPayload(booking, req.user._id),
            });
        }

        if (!meta.canExtend) {
            return res.status(409).json({
                code: 'MAX_EXTENSIONS_REACHED',
                message: 'Maximum search extensions have already been used for this booking.',
                booking: formatBookingMatchPayload(booking, req.user._id),
            });
        }

        const nextDeadline = new Date(now.getTime() + meta.extensionDurationSeconds * 1000);
        const nextUsed = meta.extensionsUsed + 1;
        const minutesText =
            meta.extensionDurationSeconds % 60 === 0
                ? `${meta.extensionDurationSeconds / 60} min`
                : `${meta.extensionDurationSeconds} sec`;

        // Atomically claim the extension so double-clicks / concurrent cancels never race
        const extended = await Booking.findOneAndUpdate(
            {
                _id: booking._id,
                user: req.user._id,
                status: 'pending',
                searchPhase: 'AWAITING_EXTENSION_DECISION',
                searchExtensionsUsed: meta.extensionsUsed,
                $or: [
                    { searchDecisionExpiresAt: null },
                    { searchDecisionExpiresAt: { $gt: now } },
                ],
            },
            {
                $set: {
                    searchPhase: 'SEARCHING',
                    searchExpiresAt: nextDeadline,
                    searchDecisionExpiresAt: null,
                    searchPausedAt: null,
                    expiredAt: null,
                },
                $inc: {
                    searchExtensionsUsed: 1,
                },
                $push: {
                    statusHistory: {
                        status: 'pending',
                        at: now,
                        note: `Customer extended search by ${minutesText} (${nextUsed}/${meta.maxExtensions})`,
                    },
                },
            },
            { new: true }
        );

        if (!extended) {
            const latest = await Booking.findById(booking._id)
                .populate(SERVICE_WITH_CATEGORY_POPULATE)
                .populate('provider', 'name fullName avatar profileImage phone');
            if (
                latest &&
                latest.status === 'pending' &&
                latest.searchPhase === 'SEARCHING' &&
                latest.searchExpiresAt &&
                new Date(latest.searchExpiresAt).getTime() > now.getTime() &&
                Number(latest.searchExtensionsUsed ?? 0) > meta.extensionsUsed
            ) {
                return res.json(formatBookingMatchPayload(latest, req.user._id));
            }
            return res.status(409).json({
                code: 'EXTEND_CONFLICT',
                message: 'Unable to extend search because the booking state changed.',
                booking: latest ? formatBookingMatchPayload(latest, req.user._id) : null,
            });
        }

        // Re-evaluate strictly eligible providers (excluding providers who declined)
        const servicesById = await loadServicesMap(
            (extended.items || []).map((i) => ({ serviceId: String(i.service || '') }))
        );
        const declinedSet = new Set(
            Array.isArray(extended.declinedProviders)
                ? extended.declinedProviders.map(String)
                : []
        );
        const matchResultExt = await findEligibleProvidersWithDiagnostics({
            address: extended.address,
            customerId: req.user._id,
            requestedItems: extended.items || [],
            servicesById,
            bookingMode: extended.bookingMode || 'FIXED_PRICE',
            radiusKm: 25,
        });
        const eligibleProviderIds = (matchResultExt.providerIds || []).filter(
            (pid) => !declinedSet.has(String(pid))
        );

        await Booking.updateOne(
            { _id: extended._id, status: 'pending', searchPhase: 'SEARCHING' },
            { $set: { notifiedProviders: eligibleProviderIds } }
        );

        const firstService = servicesById.get(String(extended.items?.[0]?.service || extended.service || ''));
        const categoryName = String(
            firstService?.categoryId?.name || firstService?.category || extended.items?.[0]?.serviceTitle || 'Service'
        ).trim();
        const customerLabel = await getCustomerMonitorLabel(req.user._id, extended.customerName || req.user.name || '');

        await upsertBookingMatchTrace({
            booking: { ...extended.toObject(), searchExpiresAt: nextDeadline },
            customerId: req.user._id,
            customerLabel,
            categoryName,
            items: extended.items || [],
            address: extended.address,
            bookingMode: extended.bookingMode || 'FIXED_PRICE',
            matchResult: matchResultExt,
            notifiedProviderIds: eligibleProviderIds,
            radiusKm: 25,
            isRetry: true,
            io: req.io,
        });

        const populated = await Booking.findById(extended._id)
            .populate(SERVICE_WITH_CATEGORY_POPULATE)
            .populate('provider', 'name fullName avatar profileImage phone');

        const payload = formatBookingMatchPayload(populated, req.user._id);
        const areaLabel = extended.address?.locality || extended.address?.city || 'your area';

        for (const targetId of eligibleProviderIds) {
            await dispatchNotification({
                io: req.io,
                recipientId: targetId,
                senderId: req.user._id,
                appType: 'PROVIDER',
                type: 'booking_request',
                title: 'New service request',
                message: `Service available near ${areaLabel}. Tap to view and respond.`,
                pushTitle: 'New service request',
                pushBody: `${populated.service?.title || 'Service'} available near ${areaLabel}. Tap to view.`,
                link: `/provider-app/jobs/${extended._id}`,
                tag: `req-${extended._id}`,
                eventId: `booking-ext-${extended._id}-x${nextUsed}-${targetId}`,
                relatedEntityId: String(extended._id),
                relatedEntityType: 'booking',
                meta: { expiresAt: nextDeadline },
            });
            if (req.io) {
                req.io.to(String(targetId)).emit('bookingUpdate', {
                    type: 'new_booking',
                    bookingId: String(extended._id),
                });
            }
        }

        if (eligibleProviderIds.length > 0) {
            await markOffersSent({
                bookingId: extended._id,
                providerIds: eligibleProviderIds,
                eventId: `ext-dispatch-${extended._id}-x${nextUsed}`,
                io: req.io,
            });
        }

        if (req.io) {
            req.io.to(String(req.user._id)).emit('bookingSearchExtended', payload);
            req.io.to(String(req.user._id)).emit('bookingUpdate', payload);
        }

        return res.json(payload);
    } catch (error) {
        console.error('extendBookingSearch error:', error.message);
        return res.status(500).json({ message: 'Unable to extend provider search.' });
    }
};

// @desc    Get booking by ID (attaches decrypted start OTP solely to the owning customer)
// @route   GET /api/bookings/:id
// @access  Private
export const getBookingById = async (req, res) => {
    try {
        const booking = await Booking.findById(req.params.id)
            .populate('user', 'name fullName avatar phone')
            .populate('provider', 'name fullName avatar phone')
            .populate(SERVICE_WITH_CATEGORY_POPULATE);

        if (!booking) return res.status(404).json({ message: 'Booking not found' });
        if (booking.isDeleted && req.user?.role !== 'admin') {
            return res.status(404).json({ message: 'Booking not found' });
        }

        await ensureBookingIdsBackfilled(booking, Booking);

        const userIdStr = String(req.user._id);
        const isCustomer = String(booking.user?._id || booking.user || '') === userIdStr;
        const isAssignedProvider = String(booking.provider?._id || booking.provider || '') === userIdStr;
        const isNotified = Array.isArray(booking.notifiedProviders) &&
            booking.notifiedProviders.some((id) => String(id) === userIdStr);
        if (
            req.user.role !== 'admin' &&
            !isCustomer &&
            !isAssignedProvider &&
            !isNotified
        ) {
            // Gracefully explain stale expired deep links to providers who actually received the offer
            if (req.user.role === 'provider' && (booking.status === 'pending' || booking.expiredAt)) {
                const trace = await BookingMatchTrace.findOne({ bookingId: booking._id })
                    .select('distinctOfferedProviderIds matchStatus')
                    .lean();
                const wasOffered = Boolean(
                    trace &&
                    Array.isArray(trace.distinctOfferedProviderIds) &&
                    trace.distinctOfferedProviderIds.includes(userIdStr)
                );
                if (wasOffered) {
                    if (isOfferExpired(booking) || trace.matchStatus === 'EXPIRED') {
                        return res.status(410).json({
                            code: 'OFFER_EXPIRED',
                            message: 'This service request has expired and is no longer available.',
                        });
                    }
                    return res.status(409).json({
                        code: 'BOOKING_ALREADY_CLAIMED',
                        message: 'This request is no longer available or was already handled.',
                    });
                }
            }
            return res.status(403).json({ message: 'Not authorized' });
        }

        const [hydratedSingle] = await hydrateBookingsItemImages([booking], Service);
        if (!isCustomer && req.user.role !== 'admin') {
            if (booking.status === 'pending' && isOfferExpired(booking)) {
                await expireAndCleanupOffers({ io: req.io, singleBookingId: booking._id }).catch(() => {});
                return res.status(410).json({
                    code: 'OFFER_EXPIRED',
                    message: 'This service request has expired and is no longer available.',
                });
            }
            const provDoc = await User.findById(req.user._id).select('geoCoordinates').lean();
            const pLng = Number(provDoc?.geoCoordinates?.coordinates?.[0]);
            const pLat = Number(provDoc?.geoCoordinates?.coordinates?.[1]);
            const providerCoords =
                Number.isFinite(pLat) && Number.isFinite(pLng) && (pLat !== 0 || pLng !== 0)
                    ? { lat: pLat, lng: pLng }
                    : null;
            return res.json(
                serializeBookingForProviderRequest(
                    sanitizeBookingForProvider(hydratedSingle, providerCoords)
                )
            );
        }

        const customerPin =
            isCustomer && booking.status === 'confirmed' && !booking.serviceOtpVerifiedAt
                ? (await ensureUserServiceOtp(User, req.user._id)).otp
                : '';
        const payload = serializeBooking(attachCustomerOtp(hydratedSingle, req.user._id, customerPin));
        const rev = await Review.findOne({ bookingId: booking._id })
            .select('rating comment createdAt')
            .lean();
        payload.review = rev
            ? { rating: rev.rating, comment: rev.comment, createdAt: rev.createdAt }
            : null;
        return res.json(payload);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Update booking status (strict state machine, OTP gate, NO direct client payment confirmation)
// @route   PUT /api/bookings/:id/status
// @access  Private
export const updateBookingStatus = async (req, res) => {
    try {
        const rawStatus = String(req.body?.status || '').trim().toLowerCase();
        const booking = await Booking.findById(req.params.id);
        if (!booking) {
            return res.status(404).json({ message: 'Booking not found' });
        }

        const isAdmin = req.user.role === 'admin';
        const isProvider =
            Boolean(booking.provider) && String(booking.provider) === String(req.user._id);
        const isCustomer =
            Boolean(booking.user) && String(booking.user) === String(req.user._id);

        const transition = validateBookingTransition({
            fromStatus: booking.status,
            toStatus: rawStatus,
            actorRole: req.user.role,
            hasAssignedProvider: Boolean(booking.provider),
            otpVerified: Boolean(booking.serviceOtpVerifiedAt),
            isOwner: isCustomer,
            isAssignedProvider: isProvider,
        });
        if (!transition.ok) {
            return res.status(transition.statusCode).json({
                code: transition.code,
                message: transition.message,
            });
        }
        const resolvedStatus = transition.resolvedStatus;

        // Hard settlement due gate when provider transitions a pending booking to confirmed
        if (resolvedStatus === 'confirmed' && booking.status === 'pending' && isProvider) {
            const gate = await assertProviderCanAcceptNewBooking(req.user._id);
            if (!gate.allowed) {
                return res.status(gate.statusCode).json({
                    success: false,
                    ...gate,
                });
            }
        }

        const updateData = { status: resolvedStatus };
        const statusNow = new Date();
        if (resolvedStatus === 'in_progress' && !booking.startedAt && !booking.serviceOtpVerifiedAt) {
            updateData.startedAt = statusNow;
        } else if (resolvedStatus === 'completed') {
            const effectiveEnd = booking.completedAt || statusNow;
            const effectiveStart = booking.serviceOtpVerifiedAt || booking.startedAt;
            if (effectiveStart && new Date(effectiveEnd).getTime() < new Date(effectiveStart).getTime()) {
                return res.status(400).json({
                    code: 'INVALID_SERVICE_TIMESTAMPS',
                    message: 'Completion time cannot be earlier than service start time.',
                });
            }
            if (!booking.completedAt) {
                updateData.completedAt = statusNow;
            }
            // Completing a booking NEVER marks paymentStatus as 'paid' — payment confirmation is separate.
            if (booking.paymentStatus === 'pending') {
                updateData.paymentStatus = 'unpaid';
            }
        } else if (resolvedStatus === 'cancelled') {
            if (!booking.cancelledAt) {
                updateData.cancelledAt = statusNow;
            }
        }

        // Atomic transition guard prevents race conditions / stale overrides
        let updatedBooking = await Booking.findOneAndUpdate(
            { _id: booking._id, status: booking.status },
            {
                $set: updateData,
                $push: {
                    statusHistory: {
                        status: resolvedStatus,
                        at: statusNow,
                        note:
                            resolvedStatus === 'completed'
                                ? 'Service marked completed'
                                : resolvedStatus === 'cancelled'
                                ? 'Booking cancelled'
                                : `Status updated to ${resolvedStatus.replace('_', ' ')}`,
                    },
                },
            },
            { new: true, runValidators: false }
        )
            .populate('user', 'name email phone')
            .populate('provider', 'name email phone')
            .populate({
                path: 'service',
                select: 'title price category categoryId',
                populate: { path: 'categoryId', select: 'name' },
            });

        if (!updatedBooking) {
            return res.status(409).json({
                code: 'STATUS_CONFLICT',
                message: 'Booking status changed concurrently. Refresh and try again.',
            });
        }

        // Idempotently issue immutable invoice & ledger strictly when completed AND validly paid (non-demo)
        if (isBookingEligibleForInvoice(updatedBooking)) {
            try {
                const issuedInvoice = await issueInvoiceForBooking(updatedBooking);
                if (issuedInvoice) {
                    updatedBooking.invoiceId = issuedInvoice._id;
                    updatedBooking.invoiceNumber = issuedInvoice.invoiceNumber;
                    updatedBooking.invoiceIssued = true;
                    updatedBooking.invoiceIssuedAt = issuedInvoice.issuedAt;
                }
            } catch (invErr) {
                console.error('Invoice auto-issue failed (non-fatal):', invErr.message);
            }
        }

        if (
            ['completed', 'delivered'].includes(updatedBooking.status) &&
            updatedBooking.paymentStatus === 'paid' &&
            !updatedBooking.isDemoPayment
        ) {
            try {
                await recordBookingCompletionLedger(updatedBooking, req.user._id);
            } catch (ledgerErr) {
                console.error('Ledger write failed (non-fatal):', ledgerErr.message);
            }
        }

        // Provision or update private Stream booking chat channel on acceptance/cancellation
        if (resolvedStatus === 'confirmed') {
            await ensureBookingChannel(updatedBooking._id, { bestEffort: true });
        } else if (resolvedStatus === 'cancelled') {
            await revokeBookingChatAccess(updatedBooking._id, { cancelled: true });
        }

        // Route notification safely even when provider is unassigned
        const recipientId = isProvider ? updatedBooking.user : updatedBooking.provider;
        const recipientAppType = isProvider ? 'CUSTOMER' : 'PROVIDER';
        const notificationType =
            resolvedStatus === 'confirmed'
                ? 'booking_accepted'
                : resolvedStatus === 'cancelled'
                ? 'booking_rejected'
                : 'service_update';
        const statusLabel = resolvedStatus.replace('_', ' ');

        if (recipientId) {
            await dispatchNotification({
                io: req.io,
                recipientId: recipientId._id || recipientId,
                senderId: req.user._id,
                appType: recipientAppType,
                type: notificationType,
                title: `Booking ${statusLabel}`,
                message: `Your booking for ${updatedBooking.service?.title || 'service'} is now ${statusLabel}.`,
                pushTitle: recipientAppType === 'CUSTOMER' ? `Booking ${statusLabel}` : `Order ${statusLabel}`,
                pushBody:
                    recipientAppType === 'CUSTOMER'
                        ? 'Open SkillNear to view your booking status.'
                        : 'Open SkillNear Provider to view job details.',
                link:
                    recipientAppType === 'PROVIDER'
                        ? `/provider-app/jobs/${updatedBooking._id}`
                        : '/bookings',
                tag: `booking-${updatedBooking._id}`,
                eventId: `booking-status-${updatedBooking._id}-${resolvedStatus}-${booking.status}`,
                relatedEntityId: String(updatedBooking._id),
                relatedEntityType: 'booking',
            });
        }

        await emitBookingSyncEvents({
            io: req.io,
            booking: updatedBooking,
            eventName: resolvedStatus === 'cancelled' ? 'bookingCancelled' : 'bookingUpdate',
            extraPayload: formatBookingMatchPayload(
                updatedBooking,
                updatedBooking.user?._id || updatedBooking.user
            ),
        });
        if (req.io && ['completed', 'cancelled'].includes(resolvedStatus)) {
            const closeEvent = { bookingId: String(updatedBooking._id), status: resolvedStatus };
            if (recipientId) {
                const recipientRoom = recipientId._id ? recipientId._id.toString() : recipientId.toString();
                req.io.to(recipientRoom).emit('orderChatClosed', closeEvent);
            }
            req.io.to(req.user._id.toString()).emit('orderChatClosed', closeEvent);
        }
        return res.json(updatedBooking);
    } catch (error) {
        console.error('updateBookingStatus error:', error.message);
        return res.status(500).json({ message: 'Unable to update booking status.' });
    }
};

// @desc    Get all bookings (Admin only — excludes archived by default)
// @route   GET /api/bookings/all
// @access  Private/Admin
export const getAllBookings = async (req, res) => {
    try {
        const includeArchived = String(req.query.includeArchived || '').toLowerCase() === 'true';
        const filter = includeArchived ? {} : { ...ACTIVE_BOOKING_FILTER };
        const bookings = await Booking.find(filter)
            .select('+cancellationDetails')
            .populate('service', 'title category price images')
            .populate('user', 'name email phone avatar')
            .populate('provider', 'name fullName email phone avatar role')
            .populate('cancellationDetails.cancelledBy', 'name fullName email phone')
            .sort({ createdAt: -1 });
        res.json(bookings);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Get provider dashboard stats (authoritative ledger + active bookings)
// @route   GET /api/bookings/provider/stats
// @access  Private/Provider
export const getProviderStats = async (req, res) => {
    try {
        const providerId = req.user._id;

        // 1. Gigs count
        const [totalGigs, activeGigs, bookings] = await Promise.all([
            Service.countDocuments({ provider: providerId }),
            Service.countDocuments({ provider: providerId, isActive: true, isApproved: true }),
            Booking.find({ provider: providerId, ...ACTIVE_BOOKING_FILTER }),
        ]);

        // Ensure any completed+paid live booking/settlement/withdrawal missing ledger entries is reconciled idempotently
        await reconcileProviderFinanceLedger(providerId, { ledgerMode: 'LIVE' }).catch(() => {});

        // Single authoritative financial summary sourced from immutable ProviderLedgerEntry (LIVE)
        const finSummary = await getProviderFinancialSummary(providerId, { ledgerMode: 'LIVE' });

        const totalOrders = bookings.length;
        const pendingOrders = bookings.filter((b) => b.status === 'pending').length;

        const withdrawnAmount = finSummary.withdrawnPaidPaise / 100;
        const pendingWithdrawnAmount = finSummary.withdrawnReservedPaise / 100;

        const grossEarnings = Math.round(
            bookings
                .filter(
                    (b) =>
                        !b.isDemoPayment &&
                        b.recordType !== 'TEST' &&
                        b.status !== 'cancelled' &&
                        ['paid', 'pending'].includes(b.paymentStatus)
                )
                .reduce((acc, b) => acc + computeProviderEarnings(b).amountPaise, 0)
        ) / 100;

        // 4. Chart Data (Last 6 Months sourced strictly from immutable LIVE NET_EARNINGS ledger entries)
        const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
        const chartData = [];
        const istNow = getIstParts(new Date());
        const sixMonthsStart = getIstMonthBoundsUtc(
            Math.floor((istNow.year * 12 + (istNow.month - 1) - 5) / 12),
            (((istNow.year * 12 + (istNow.month - 1) - 5) % 12 + 12) % 12) + 1
        ).start;
        const ledgerEarningEntries = await ProviderLedgerEntry.find({
            providerId,
            ...ledgerModeFilter('LIVE'),
            bucket: 'NET_EARNINGS',
            createdAt: { $gte: sixMonthsStart },
        })
            .select('direction amountPaise createdAt')
            .lean();

        for (let i = 5; i >= 0; i--) {
            const totalMonths = istNow.year * 12 + (istNow.month - 1) - i;
            const y = Math.floor(totalMonths / 12);
            const m0 = ((totalMonths % 12) + 12) % 12;
            const monthName = months[m0];
            const { start: monthStart, end: monthEnd } = getIstMonthBoundsUtc(y, m0 + 1);

            const monthPaise = ledgerEarningEntries.reduce((sum, entry) => {
                const ts = new Date(entry.createdAt).getTime();
                if (ts < monthStart.getTime() || ts > monthEnd.getTime()) return sum;
                const amt = Math.max(0, Math.round(Number(entry.amountPaise || 0)));
                return sum + (entry.direction === 'CREDIT' ? amt : -amt);
            }, 0);

            chartData.push({ name: monthName, earnings: Math.max(0, monthPaise) / 100 });
        }

        res.json({
            activeGigs,
            totalGigs,
            totalOrders,
            totalEarnings: finSummary.onlinePayoutEarnedPaise / 100,
            lifetimeEarnings: finSummary.netEarningsPaise / 100,
            settlementsPaid: finSummary.settlementsPaidPaise / 100,
            availableOnlineWithdrawal: finSummary.availableOnlineWithdrawalPaise / 100,
            recoverableBalance: finSummary.recoverableBalancePaise / 100,
            cashCollected: finSummary.cashCollectedPaise / 100,
            outstandingDue: finSummary.outstandingDuePaise / 100,
            grossEarnings,
            withdrawnAmount,
            pendingWithdrawnAmount,
            pendingOrders,
            chartData,
            restriction: finSummary.restriction,
        });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Inspect booking dependencies & safe delete vs archive classification (Admin only)
// @route   GET /api/bookings/:id/dependencies
// @access  Private/Admin
export const getBookingDependencies = async (req, res) => {
    try {
        const allowTestCascade = String(req.query.allowTestCascade || '').toLowerCase() === 'true';
        const summary = await getBookingDependencySummary(req.params.id, { allowTestCascade });
        res.json(summary);
    } catch (error) {
        res.status(error.statusCode || 500).json({
            code: error.code || 'DEPENDENCY_CHECK_FAILED',
            message: error.message,
        });
    }
};

// @desc    Live read-only booking & financial orphan report (Admin only)
// @route   GET /api/bookings/integrity
// @access  Private/Admin
export const getDataIntegrityReport = async (req, res) => {
    try {
        const report = await getAdminDataIntegrityReport();
        res.json(report);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Safely bulk-delete up to 200 unpaid/test bookings (Admin only; skips financial/invoiced/ledger bookings)
// @route   POST /api/bookings/bulk-delete
// @access  Private/Admin
export const bulkDeleteBookings = async (req, res) => {
    try {
        const rawIds = Array.isArray(req.body?.bookingIds) ? req.body.bookingIds : [];
        const uniqueIds = [
            ...new Set(
                rawIds
                    .map((id) => String(id || '').trim())
                    .filter((id) => /^[a-f0-9]{24}$/i.test(id))
            ),
        ];

        if (uniqueIds.length === 0) {
            return res.status(400).json({
                code: 'INVALID_BOOKING_IDS',
                message: 'Select at least one valid booking to delete.',
            });
        }
        if (uniqueIds.length > 200) {
            return res.status(400).json({
                code: 'BULK_LIMIT_EXCEEDED',
                message: 'You can bulk-delete at most 200 bookings at a time.',
            });
        }

        const reason =
            String(req.body?.reason || '').trim() || 'Admin bulk deletion of selected bookings';
        const initiateRefund = req.body?.initiateRefund !== false;

        const deletedIds = [];
        const pendingRefundIds = [];
        const skipped = [];

        for (const bookingId of uniqueIds) {
            try {
                const resItem = await deleteBookingWithFinancialCleanup({
                    bookingId,
                    actorId: req.user._id,
                    actorRole: req.user.role,
                    reason,
                    initiateRefund,
                    io: req.io,
                });
                if (resItem.deletionStatus === 'REFUND_PENDING') {
                    pendingRefundIds.push(bookingId);
                } else {
                    deletedIds.push(bookingId);
                }
            } catch (err) {
                skipped.push({
                    id: bookingId,
                    code: err?.code || 'SKIPPED',
                    message: err?.message || 'Could not delete booking.',
                });
            }
        }

        const parts = [`Deleted ${deletedIds.length} booking(s).`];
        if (pendingRefundIds.length > 0) parts.push(`${pendingRefundIds.length} refund(s) pending verification.`);
        if (skipped.length > 0) parts.push(`Skipped ${skipped.length} booking(s).`);

        return res.json({
            requestedCount: uniqueIds.length,
            deletedCount: deletedIds.length,
            pendingRefundCount: pendingRefundIds.length,
            skippedCount: skipped.length,
            deletedIds,
            pendingRefundIds,
            skipped,
            message: parts.join(' '),
        });
    } catch (error) {
        return res.status(500).json({
            code: 'BULK_DELETE_FAILED',
            message: error.message || 'Bulk delete failed.',
        });
    }
};

// @desc    Delete booking & reverse linked financial effects via single shared Test/Live workflow (Admin only)
// @route   DELETE /api/bookings/:id
// @access  Private/Admin
export const deleteBooking = async (req, res) => {
    try {
        const reason = String(req.body?.reason || req.query.reason || 'Admin booking deletion');
        const initiateRefund =
            req.body?.initiateRefund !== false &&
            String(req.query.initiateRefund || '').toLowerCase() !== 'false';

        const result = await deleteBookingWithFinancialCleanup({
            bookingId: req.params.id,
            actorId: req.user._id,
            actorRole: req.user.role,
            reason,
            initiateRefund,
            io: req.io,
        });
        res.status(result.statusCode || 200).json(result);
    } catch (error) {
        res.status(error.statusCode || 500).json({
            code: error.code || 'BOOKING_DELETE_FAILED',
            message: error.message,
            details: error.details || undefined,
        });
    }
};

// @desc    Archive a paid/settled/invoiced booking with audit trail (Admin only)
// @route   POST /api/bookings/:id/archive
// @access  Private/Admin
export const archiveBooking = async (req, res) => {
    try {
        const result = await archiveBookingWithAudit({
            bookingId: req.params.id,
            actorId: req.user._id,
            actorRole: req.user.role,
            reason: req.body?.reason || '',
            voidInvoice: Boolean(req.body?.voidInvoice),
            reverseLedger: Boolean(req.body?.reverseLedger),
            io: req.io,
        });
        res.json(result);
    } catch (error) {
        res.status(error.statusCode || 500).json({
            code: error.code || 'BOOKING_ARCHIVE_FAILED',
            message: error.message,
        });
    }
};

// @desc    Update booking details (Admin only — validates state transitions & syncs ledger/invoice)
// @route   PUT /api/bookings/:id
// @access  Private/Admin
export const updateBooking = async (req, res) => {
    try {
        const { date, timeSlot, totalPrice, status, paymentStatus, provider, paymentMode } = req.body;
        const booking = await Booking.findById(req.params.id);

        if (!booking) {
            return res.status(404).json({ message: 'Booking not found' });
        }
        if (booking.isArchived) {
            return res.status(409).json({
                code: 'BOOKING_ARCHIVED',
                message: 'Archived bookings are locked and cannot be modified.',
            });
        }

        if (status && !isStatusTransitionAllowed(booking.status, status)) {
            return res.status(409).json({
                code: 'INVALID_STATUS_TRANSITION',
                message: `Cannot transition booking from "${booking.status}" to "${status}".`,
            });
        }

        const hasLockedFinancials = Boolean(booking.ledgerRecordedAt || booking.invoiceIssued);
        if (totalPrice !== undefined && totalPrice !== null && totalPrice !== '') {
            const parsedPrice = Number(totalPrice);
            if (!Number.isFinite(parsedPrice) || parsedPrice < 0) {
                return res.status(400).json({ message: 'Total price must be a non-negative finite number.' });
            }
            const nextPaise = Math.round((parsedPrice + Number.EPSILON) * 100);
            const currentPaise = Number(booking.totalPricePaise || Math.round(Number(booking.totalPrice || 0) * 100));
            if (hasLockedFinancials && nextPaise !== currentPaise) {
                return res.status(409).json({
                    code: 'FINANCIAL_SNAPSHOT_LOCKED',
                    message: 'Cannot overwrite total price on an invoiced or ledger-recorded booking. Use Refund or Admin Ledger Adjustment instead.',
                });
            }
            booking.totalPrice = parsedPrice;
            booking.totalPricePaise = nextPaise;
        }

        const previousProviderId = booking.provider?.toString();
        const nextTimeSlot = timeSlot || booking.timeSlot;
        if (date) booking.date = parseIncomingBookingDate(date, nextTimeSlot, booking.date || new Date());
        booking.timeSlot = nextTimeSlot;

        const now = new Date();
        const effectiveProviderId =
            provider && /^[a-f0-9]{24}$/i.test(String(provider)) ? provider : booking.provider;
        if (status && status !== booking.status) {
            const transition = validateBookingTransition({
                fromStatus: booking.status,
                toStatus: status,
                actorRole: 'admin',
                hasAssignedProvider: Boolean(effectiveProviderId),
                otpVerified: Boolean(booking.serviceOtpVerifiedAt),
            });
            if (!transition.ok) {
                return res.status(transition.statusCode).json({
                    code: transition.code,
                    message: transition.message,
                });
            }
            const resolvedStatus = transition.resolvedStatus;
            booking.status = resolvedStatus;
            if (resolvedStatus === 'completed' && !booking.completedAt) booking.completedAt = now;
            if (resolvedStatus === 'cancelled' && !booking.cancelledAt) booking.cancelledAt = now;
            booking.statusHistory = [
                ...(Array.isArray(booking.statusHistory) ? booking.statusHistory : []),
                { status: resolvedStatus, at: now, note: `Updated by admin to ${resolvedStatus}` },
            ];
        }
        if (paymentMode && ['Pending', 'Cash', 'Online'].includes(paymentMode)) {
            booking.paymentMode = paymentMode;
        }
        if (paymentStatus && ['pending', 'unpaid', 'paid', 'failed', 'refunded'].includes(paymentStatus)) {
            if (paymentStatus === 'paid') {
                if (isCheckoutPrepaidDemoBooking(booking)) {
                    return res.status(409).json({
                        code: 'DEMO_PAYMENT_ISOLATED',
                        message: 'Demo-prepaid bookings cannot be marked as real paid revenue.',
                    });
                }
                const isCashBooking =
                    booking.paymentMode === 'Cash' ||
                    (booking.paymentMode !== 'Online' && booking.paymentMethod === 'cash_on_delivery');
                if (!isCashBooking && !booking.paymentGatewayPaymentId) {
                    return res.status(409).json({
                        code: 'VERIFIED_PAYMENT_REQUIRED',
                        message: 'Online bookings cannot be marked paid without verified gateway payment proof.',
                    });
                }
                if (isCashBooking && booking.paymentStatus !== 'paid') {
                    booking.paymentGateway = 'COD';
                    booking.paymentReference = booking.paymentReference || `COD-${booking.serviceOrderId || booking._id}`;
                    booking.paymentConfirmedAt = now;
                    booking.paymentConfirmedBy = req.user._id;
                    booking.statusHistory = [
                        ...(Array.isArray(booking.statusHistory) ? booking.statusHistory : []),
                        { status: booking.status, at: now, note: 'Cash collection confirmed by admin' },
                    ];
                }
                booking.amountPaidPaise =
                    Number(booking.totalPricePaise) > 0
                        ? Math.round(Number(booking.totalPricePaise))
                        : Math.round(Number(booking.totalPrice || 0) * 100);
            }
            booking.paymentStatus = paymentStatus;
        }
        if (provider && /^[a-f0-9]{24}$/i.test(String(provider))) {
            const isNewAssignment =
                booking.status === 'pending' &&
                (String(provider) !== previousProviderId || status === 'confirmed');
            if (isNewAssignment) {
                const gate = await assertProviderCanAcceptNewBooking(provider);
                if (!gate.allowed) {
                    return res.status(gate.statusCode).json({
                        success: false,
                        ...gate,
                    });
                }
            }
            booking.provider = provider;
        }
        const updatedBooking = await booking.save();

        // Sync immutable invoice & provider ledger if admin finalized booking
        if (isBookingEligibleForInvoice(updatedBooking)) {
            try {
                const issuedInvoice = await issueInvoiceForBooking(updatedBooking);
                if (issuedInvoice) {
                    updatedBooking.invoiceId = issuedInvoice._id;
                    updatedBooking.invoiceNumber = issuedInvoice.invoiceNumber;
                    updatedBooking.invoiceIssued = true;
                    updatedBooking.invoiceIssuedAt = issuedInvoice.issuedAt;
                }
            } catch (invErr) {
                console.error('Admin updateBooking invoice issue failed:', invErr.message);
            }
        }
        if (
            ['completed', 'delivered'].includes(updatedBooking.status) &&
            updatedBooking.paymentStatus === 'paid' &&
            !updatedBooking.ledgerRecordedAt
        ) {
            try {
                await recordBookingCompletionLedger(updatedBooking, req.user._id);
            } catch (ledgerErr) {
                console.error('Admin updateBooking ledger write failed:', ledgerErr.message);
            }
        }

        // Sync Stream Chat access if reassigned, accepted, or cancelled
        const nextProviderId = updatedBooking.provider?.toString();
        if (previousProviderId && nextProviderId && previousProviderId !== nextProviderId) {
            await revokeBookingChatAccess(updatedBooking._id, {
                previousProviderId,
                cancelled: updatedBooking.status === 'cancelled',
            });
        } else if (updatedBooking.status === 'cancelled') {
            await revokeBookingChatAccess(updatedBooking._id, { cancelled: true });
        } else if (updatedBooking.status === 'confirmed') {
            await ensureBookingChannel(updatedBooking._id, { bestEffort: true });
        }

        await emitBookingSyncEvents({
            io: req.io,
            booking: updatedBooking,
            eventName: updatedBooking.status === 'cancelled' ? 'bookingCancelled' : 'bookingUpdate',
        });

        const populated = await Booking.findById(updatedBooking._id)
            .populate('service', 'title category price images')
            .populate('user', 'name email phone avatar')
            .populate('provider', 'name email phone avatar');
        res.json(populated);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Atomically accept a pending booking (prevents double-acceptance race conditions)
// @route   POST /api/bookings/:id/accept
// @access  Private/Provider
export const acceptBooking = async (req, res) => {
    try {
        if (!isValidObjectId(req.params.id)) {
            return res.status(400).json({ message: 'Invalid booking ID.' });
        }

        const [pendingMeta, provDoc, acceptExtras] = await Promise.all([
            Booking.findById(req.params.id)
                .select('user status bookingMode address items provider notifiedProviders searchExpiresAt searchPhase searchDecisionExpiresAt expiredAt')
                .populate({
                    path: 'items.service',
                    select: 'title category categoryId isConsultation',
                    populate: { path: 'categoryId', select: 'name slug' },
                })
                .lean(),
            User.findById(req.user._id).select(PROVIDER_MATCH_SELECT).lean(),
            hydrateProviderEligibilityExtras([req.user._id]),
        ]);
        if (!pendingMeta) {
            return res.status(404).json({ message: 'Booking not found.' });
        }
        if (pendingMeta.status !== 'pending') {
            return res.status(409).json({
                code: 'BOOKING_ALREADY_CLAIMED',
                message: 'This booking is no longer pending or was already accepted.',
            });
        }
        if (
            pendingMeta.searchPhase === 'AWAITING_EXTENSION_DECISION' ||
            pendingMeta.searchPhase === 'CLOSED' ||
            isOfferExpired(pendingMeta)
        ) {
            await processSearchTimeouts({ io: req.io, singleBookingId: pendingMeta._id }).catch(() => {});
            await expireAndCleanupOffers({ io: req.io, singleBookingId: pendingMeta._id }).catch(() => {});
            return res.status(409).json({
                code: 'OFFER_EXPIRED',
                message: 'This request has expired and can no longer be accepted.',
            });
        }

        // Explicit authorization guard before eligibility/claim (prevents unnotified/unassigned providers accepting)
        const isDirectHourly = pendingMeta.bookingMode === 'HOURLY_PROVIDER';
        const prevNotified = Array.isArray(pendingMeta.notifiedProviders)
            ? pendingMeta.notifiedProviders.map(String)
            : [];
        const isAuthorizedProvider = isDirectHourly
            ? String(pendingMeta.provider?._id || pendingMeta.provider || '') === String(req.user._id)
            : prevNotified.includes(String(req.user._id));
        if (!isAuthorizedProvider) {
            return res.status(403).json({
                code: 'PROVIDER_NOT_AUTHORIZED',
                message: 'You are not authorized to accept this booking request.',
            });
        }

        // Strict server-side eligibility revalidation before atomic claim (live catalog + active professions + skills + coverage)
        const pidKey = String(req.user._id);
        const [liveServicesMap, profCtx] = await Promise.all([
            hydrateServicesForItems(pendingMeta.items, new Map()),
            loadActiveProfessionContext(),
        ]);
        const acceptEval = evaluateProviderEligibility(provDoc, pendingMeta, liveServicesMap, {
            radiusKm: 25,
            offerings: acceptExtras.offeringsByProvider.get(pidKey) || [],
            extraServiceLocations: acceptExtras.serviceLocationsByProvider.get(pidKey) || [],
            activeProfessionIds: profCtx.hasProfessionSystem ? profCtx.activeProfessionIds : null,
            requireProfessionMapping: profCtx.hasProfessionSystem,
        });
        if (!acceptEval.eligible) {
            return res.status(403).json({
                code: 'PROVIDER_NOT_ELIGIBLE',
                reasons: acceptEval.reasons,
                message: formatEligibilityReasons(acceptEval.reasons),
            });
        }
        const matchedProfSnap = buildProfessionSnapshots(
            acceptEval.matchedProfessionIds || [],
            profCtx.professionMap
        )[0] || null;

        // Server-side outstanding due acceptance gate (blocks ACCEPTANCE ONLY — never hides requests or logs out)
        const settlementGate = await assertProviderCanAcceptNewBooking(req.user._id);
        if (!settlementGate.allowed) {
            return res.status(settlementGate.statusCode).json({
                success: false,
                ...settlementGate,
            });
        }

        const now = new Date();

        const claimFilter = {
            _id: req.params.id,
            status: 'pending',
            searchPhase: { $nin: ['AWAITING_EXTENSION_DECISION', 'CLOSED'] },
            $and: [
                isDirectHourly
                    ? { provider: req.user._id }
                    : { notifiedProviders: req.user._id },
                {
                    $or: [
                        { searchExpiresAt: null },
                        { searchExpiresAt: { $exists: false } },
                        { searchExpiresAt: { $gt: now } },
                    ],
                },
            ],
        };

        const updated = await Booking.findOneAndUpdate(
            claimFilter,
            {
                $set: {
                    provider: req.user._id,
                    status: 'confirmed',
                    searchPhase: 'CLOSED',
                    searchDecisionExpiresAt: null,
                    searchPausedAt: null,
                    acceptedAt: now,
                    notifiedProviders: [req.user._id],
                    ...(matchedProfSnap ? { assignedProfessionSnapshot: matchedProfSnap } : {}),
                    serviceOtpAttempts: 0,
                    serviceOtpConsumedAt: null,
                },
                $push: {
                    statusHistory: {
                        status: 'confirmed',
                        at: now,
                        note: 'Provider accepted booking',
                    },
                },
            },
            { new: true }
        )
            .populate('user', 'name fullName email phone')
            .populate('provider', 'name fullName email phone avatar profileImage')
            .populate('service', 'title price images');

        if (!updated) {
            const latest = await Booking.findById(req.params.id)
                .select('status searchExpiresAt expiredAt')
                .lean();
            if (latest && latest.status === 'pending' && isOfferExpired(latest)) {
                await expireAndCleanupOffers({ io: req.io, singleBookingId: req.params.id }).catch(() => {});
                return res.status(409).json({
                    code: 'OFFER_EXPIRED',
                    message: 'This request has expired and can no longer be accepted.',
                });
            }
            return res.status(409).json({
                code: 'BOOKING_ALREADY_CLAIMED',
                message: 'This booking is no longer pending or was already accepted.',
            });
        }

        await cleanupStaleBookingRequestNotifications({
            bookingId: updated._id,
            providerIds: [...prevNotified, String(req.user._id)],
            io: req.io,
        });

        // Notify ONLY the other previously targeted providers that this offer is closed
        if (req.io) {
            const winnerId = String(req.user._id);
            for (const otherId of prevNotified) {
                if (otherId && otherId !== winnerId) {
                    req.io.to(otherId).emit('bookingClaimed', { bookingId: String(updated._id) });
                }
            }
        }

        await finalizeTraceAccepted({
            bookingId: updated._id,
            providerId: req.user._id,
            providerName: String(req.user.fullName || req.user.name || 'Provider').trim(),
            acceptedAt: now,
            io: req.io,
        });

        await ensureBookingChannel(updated._id, { bestEffort: true });

        await dispatchNotification({
            io: req.io,
            recipientId: updated.user._id || updated.user,
            senderId: req.user._id,
            appType: 'CUSTOMER',
            type: 'booking_accepted',
            title: 'Provider accepted your booking',
            message: `${req.user.name} accepted your request for ${updated.service?.title || 'your service'}. Share your Service Start PIN when they arrive.`,
            pushTitle: 'Provider accepted your booking',
            pushBody: 'Open SkillNear to view your booking.',
            link: `/finding/${updated._id}`,
            tag: `booking-${updated._id}`,
            eventId: `booking-accepted-${updated._id}`,
            relatedEntityId: String(updated._id),
            relatedEntityType: 'booking',
        });

        const acceptedProviderLocation = await persistAndResolveAcceptLocation({
            UserModel: User,
            providerId: req.user._id,
            incomingLocation: req.body?.providerLocation || null,
        });

        if (req.io) {
            const customerUserId = updated.user._id || updated.user;
            const customerRoom = String(customerUserId);
            const customerPin = (await ensureUserServiceOtp(User, customerUserId).catch(() => ({ otp: '' }))).otp || '';
            const customerPayload = {
                ...updated.toObject(),
                matchState: 'ACCEPTED',
                ...(customerPin ? { serviceStartOtp: customerPin } : {}),
                providerLocation: acceptedProviderLocation,
            };
            customerPayload.customerFeeBreakdown = extractCustomerFeeBreakdown(customerPayload);
            delete customerPayload.billingSnapshot;
            delete customerPayload.activeSlotKey;
            delete customerPayload.cancellationDetails;
            if (customerPayload.provider && typeof customerPayload.provider === 'object') {
                delete customerPayload.provider.geoCoordinates;
                delete customerPayload.provider.locationHistory;
            }
            req.io.to(customerRoom).emit('bookingAccepted', customerPayload);
            req.io.to(customerRoom).emit('bookingUpdate', customerPayload);
        }

        // Never return plaintext OTP or customer billing breakdown to the provider
        return res.json(serializeBookingForProviderRequest(updated, { isRedacted: false }));
    } catch (error) {
        console.error('acceptBooking error:', error.message);
        return res.status(500).json({ message: 'Could not accept booking.' });
    }
};

// @desc    Provider declines a pending request (removes only self from broadcast pool; rejects direct hourly)
// @route   POST /api/bookings/:id/decline
// @access  Private/Provider
export const declineBookingRequest = async (req, res) => {
    try {
        if (!isValidObjectId(req.params.id)) {
            return res.status(400).json({ code: 'INVALID_ID', message: 'Invalid booking ID.' });
        }
        const booking = await Booking.findById(req.params.id);
        if (!booking) {
            return res.status(404).json({ code: 'BOOKING_NOT_FOUND', message: 'Booking not found.' });
        }

        const provId = String(req.user._id);
        const alreadyDeclined = Array.isArray(booking.declinedProviders)
            && booking.declinedProviders.some((id) => String(id) === provId);
        if (alreadyDeclined) {
            return res.json({
                message: 'Request already declined.',
                bookingId: String(booking._id),
                alreadyDeclined: true,
                status: booking.status,
            });
        }

        if (booking.status !== 'pending') {
            return res.status(409).json({
                code: 'BOOKING_NOT_PENDING',
                message: 'This booking request is no longer pending or was already processed.',
            });
        }
        if (isOfferExpired(booking)) {
            await expireAndCleanupOffers({ io: req.io, singleBookingId: booking._id }).catch(() => {});
            await cleanupStaleBookingRequestNotifications({
                bookingId: booking._id,
                providerIds: [req.user._id],
                io: req.io,
            });
            return res.status(409).json({
                code: 'OFFER_EXPIRED',
                message: 'This booking request has expired.',
            });
        }

        if (booking.bookingMode === 'HOURLY_PROVIDER') {
            if (String(booking.provider) !== provId) {
                return res.status(403).json({
                    code: 'FORBIDDEN_DECLINE',
                    message: 'Not authorized to decline this request.',
                });
            }
            const cancelledAt = new Date();
            const updated = await Booking.findOneAndUpdate(
                { _id: booking._id, status: 'pending', provider: req.user._id },
                {
                    $set: { status: 'cancelled', cancelledAt },
                    $addToSet: { declinedProviders: req.user._id },
                    $push: {
                        statusHistory: {
                            status: 'cancelled',
                            at: cancelledAt,
                            note: 'Provider declined hourly request',
                        },
                    },
                },
                { new: true }
            );
            if (!updated) {
                return res.status(409).json({
                    code: 'BOOKING_NOT_PENDING',
                    message: 'This booking request was already processed.',
                });
            }
            await dispatchNotification({
                io: req.io,
                recipientId: updated.user,
                senderId: req.user._id,
                appType: 'CUSTOMER',
                type: 'booking_rejected',
                title: 'Booking request declined',
                message: `${req.user.name} could not take your request. Browse other available providers.`,
                pushTitle: 'Booking request declined',
                pushBody: 'Open SkillNear to pick another professional.',
                link: '/providers',
                eventId: `hourly-decline-${updated._id}`,
                relatedEntityId: String(updated._id),
                relatedEntityType: 'booking',
            });
            await cleanupStaleBookingRequestNotifications({
                bookingId: updated._id,
                providerIds: [req.user._id],
                io: req.io,
            });
            return res.json({ status: 'cancelled', bookingId: String(updated._id), declined: true });
        }

        const isTargeted =
            (Array.isArray(booking.notifiedProviders) &&
                booking.notifiedProviders.some((id) => String(id) === provId)) ||
            String(booking.provider) === provId;
        if (!isTargeted) {
            return res.status(403).json({
                code: 'FORBIDDEN_DECLINE',
                message: 'You are not assigned to this booking offer.',
            });
        }

        // Atomically remove only this provider from the broadcast pool — never cancel the whole booking
        const updated = await Booking.findOneAndUpdate(
            { _id: booking._id, status: 'pending' },
            {
                $pull: { notifiedProviders: req.user._id },
                $addToSet: { declinedProviders: req.user._id },
            },
            { new: true }
        );
        if (!updated) {
            return res.status(409).json({
                code: 'BOOKING_NOT_PENDING',
                message: 'This booking request is no longer pending.',
            });
        }

        const remainingProviders = Array.isArray(updated.notifiedProviders)
            ? updated.notifiedProviders.length
            : 0;
        await markOfferDeclined({
            bookingId: updated._id,
            providerId: req.user._id,
            remainingOffers: remainingProviders,
            io: req.io,
        });
        await cleanupStaleBookingRequestNotifications({
            bookingId: updated._id,
            providerIds: [req.user._id],
            io: req.io,
        });
        if (remainingProviders === 0 && req.io) {
            req.io.to(String(updated.user)).emit('bookingUpdate', {
                _id: updated._id,
                status: updated.status,
                matchState: 'NO_PROVIDER_AVAILABLE',
            });
        }

        return res.json({
            message: 'Request declined.',
            bookingId: String(updated._id),
            declined: true,
            remainingOffers: remainingProviders,
            status: updated.status,
        });
    } catch (error) {
        console.error('declineBookingRequest error:', error.message);
        return res.status(500).json({ message: 'Could not decline booking request.' });
    }
};

// @desc    Provider client explicitly acknowledges receipt of a targeted pending request
// @route   POST /api/bookings/:id/ack
// @access  Private/Provider
export const acknowledgeBookingOffer = async (req, res) => {
    try {
        if (!isValidObjectId(req.params.id)) {
            return res.status(400).json({ code: 'INVALID_ID', message: 'Invalid booking ID.' });
        }
        const booking = await Booking.findById(req.params.id)
            .select('status bookingMode provider notifiedProviders searchExpiresAt expiredAt')
            .lean();
        if (!booking) {
            return res.status(404).json({ code: 'BOOKING_NOT_FOUND', message: 'Booking not found.' });
        }
        if (booking.status !== 'pending' || isOfferExpired(booking)) {
            return res.json({
                acknowledged: false,
                expired: isOfferExpired(booking),
                status: booking.status,
                bookingId: String(booking._id),
            });
        }
        const provId = String(req.user._id);
        const isTargeted =
            (Array.isArray(booking.notifiedProviders) &&
                booking.notifiedProviders.some((id) => String(id) === provId)) ||
            (booking.bookingMode === 'HOURLY_PROVIDER' && String(booking.provider) === provId);
        if (!isTargeted) {
            return res.status(403).json({
                code: 'FORBIDDEN_ACK',
                message: 'Not authorized to acknowledge this request.',
            });
        }
        const ackResult = await acknowledgeOfferReceipt({
            bookingId: booking._id,
            providerId: req.user._id,
            eventId: String(req.body?.eventId || '').slice(0, 80),
            io: req.io,
        });
        return res.json({
            acknowledged: Boolean(ackResult.acknowledged),
            alreadyAcknowledged: Boolean(ackResult.alreadyAcknowledged),
            bookingId: String(booking._id),
        });
    } catch (error) {
        console.error('acknowledgeBookingOffer error:', error.message);
        return res.status(500).json({ message: 'Could not acknowledge request receipt.' });
    }
};

// @desc    Select payment method after provider acceptance (cash generates service-start OTP)
// @route   POST /api/bookings/:id/payment-method
// @access  Private (Booking Customer)
export const selectBookingPaymentMethod = async (req, res) => {
    try {
        if (!isValidObjectId(req.params.id)) {
            return res.status(400).json({ message: 'Invalid booking ID.' });
        }
        const method = String(req.body?.paymentMethod || '').trim();
        if (!['cash_on_delivery', 'online'].includes(method)) {
            return res.status(400).json({ message: 'Payment method must be cash_on_delivery or online.' });
        }

        const booking = await Booking.findById(req.params.id);
        if (!booking) return res.status(404).json({ message: 'Booking not found.' });
        if (String(booking.user) !== String(req.user._id)) {
            return res.status(403).json({ message: 'Not authorized for this booking.' });
        }
        if (!['confirmed', 'pending'].includes(booking.status)) {
            return res.status(400).json({ message: 'Payment method cannot be changed at this stage.' });
        }
        if (String(booking.paymentStatus || '').toLowerCase() === 'paid' || isCheckoutPrepaidDemoBooking(booking)) {
            return res.status(409).json({
                code: 'ALREADY_PAID',
                message: 'Payment has already been completed for this booking and cannot be changed.',
            });
        }

        booking.paymentMethod = method;
        booking.paymentMode = method === 'cash_on_delivery' ? 'Cash' : 'Online';
        await booking.save();

        if (req.io) {
            req.io.to(String(booking.user)).emit('bookingUpdate', {
                _id: String(booking._id),
                paymentMethod: booking.paymentMethod,
                paymentMode: booking.paymentMode,
                paymentStatus: booking.paymentStatus,
            });
        }

        if (booking.provider && booking.status === 'confirmed') {
            const label = method === 'cash_on_delivery' ? 'Cash on delivery' : 'Online payment';
            await dispatchNotification({
                io: req.io,
                recipientId: booking.provider,
                senderId: req.user._id,
                appType: 'PROVIDER',
                type: 'payment_confirmed',
                title: 'Payment method selected',
                message: `Customer chose ${label} for this booking.`,
                pushTitle: 'Payment method updated',
                pushBody: `Customer selected ${label}. Open SkillNear Provider for job details.`,
                link: `/provider-app/jobs/${booking._id}`,
                tag: `booking-${booking._id}`,
                eventId: `booking-paymode-${booking._id}-${method}`,
                relatedEntityId: String(booking._id),
                relatedEntityType: 'booking',
            });
        }

        return res.json({
            bookingId: booking._id,
            paymentMethod: booking.paymentMethod,
            paymentStatus: booking.paymentStatus,
        });
    } catch (error) {
        console.error('selectBookingPaymentMethod error:', error.message);
        return res.status(500).json({ message: 'Unable to update payment method.' });
    }
};

// @desc    Deprecated per-booking OTP generation endpoint (bookings now reuse customer profile Service Start PIN)
// @route   POST /api/bookings/:id/otp/generate
// @access  Private (Booking Customer)
export const generateServiceStartOtp = async (_req, res) => {
    return res.status(410).json({
        code: 'PER_BOOKING_OTP_DISABLED',
        message: 'Bookings reuse your 6-digit profile Service Start PIN. View or change it in Manage Profile.',
    });
};

// @desc    Verify and atomically finalize an online booking payment (shared by HTTP verify & webhook)
export const verifyAndFinalizeBookingOnlinePayment = async ({
    bookingId,
    actorId = null,
    gatewayOrderId,
    gatewayPaymentId,
    gatewaySignature,
    expectedAmountPaise = null,
    expectedCurrency = 'INR',
    secretOverride,
    skipSignatureCheck = false,
    io = null,
}) => {
    const booking = await Booking.findById(bookingId);
    if (!booking) {
        const err = new Error('Booking not found.');
        err.statusCode = 404;
        err.code = 'BOOKING_NOT_FOUND';
        throw err;
    }
    if (booking.isDeleted || booking.isArchived || (booking.deletionStatus && booking.deletionStatus !== 'NONE')) {
        const err = new Error('This booking has been deleted or is pending deletion refund verification.');
        err.statusCode = 409;
        err.code = 'BOOKING_DELETED';
        throw err;
    }

    const orderId = String(gatewayOrderId || '').trim();
    const paymentId = String(gatewayPaymentId || '').trim();
    if (!orderId || !paymentId) {
        const err = new Error('Order ID and payment ID are required.');
        err.statusCode = 400;
        err.code = 'INVALID_PAYMENT_PAYLOAD';
        throw err;
    }

    if (!booking.paymentGatewayOrderId || booking.paymentGatewayOrderId !== orderId) {
        const err = new Error('Order ID does not match this booking.');
        err.statusCode = 400;
        err.code = 'PAYMENT_ORDER_MISMATCH';
        throw err;
    }

    const isDemo = booking.isDemoPayment === true;

    const authoritativePaise =
        Number(booking.paymentGatewayAmountPaise) > 0
            ? Math.round(Number(booking.paymentGatewayAmountPaise))
            : Number(booking.totalPricePaise) > 0
            ? Math.round(Number(booking.totalPricePaise))
            : Math.round(Number(booking.totalPrice || 0) * 100);
    const authoritativeCurrency = String(booking.paymentGatewayCurrency || 'INR').toUpperCase();

    if (
        expectedAmountPaise !== null &&
        expectedAmountPaise !== undefined &&
        Math.round(Number(expectedAmountPaise)) !== authoritativePaise
    ) {
        const err = new Error('Verified payment amount does not match booking total.');
        err.statusCode = 400;
        err.code = 'PAYMENT_AMOUNT_MISMATCH';
        throw err;
    }

    if (
        expectedCurrency &&
        String(expectedCurrency).trim().toUpperCase() !== authoritativeCurrency
    ) {
        const err = new Error('Verified payment currency does not match booking currency.');
        err.statusCode = 400;
        err.code = 'PAYMENT_CURRENCY_MISMATCH';
        throw err;
    }

    // Replay-safe idempotency for already paid real or demo booking
    if (!isDemo && booking.paymentStatus === 'paid') {
        return { booking, alreadyPaid: true, isDemo: false };
    }
    if (isDemo && booking.demoPaymentStatus === 'paid') {
        return { booking, alreadyPaid: true, isDemo: true };
    }

    if (!skipSignatureCheck) {
        const ok = verifyRazorpayPaymentSignature({
            orderId,
            paymentId,
            signature: gatewaySignature,
            secretOverride,
        });
        if (!ok) {
            await Booking.updateOne(
                { _id: booking._id, paymentStatus: { $ne: 'paid' } },
                {
                    $set: isDemo
                        ? { demoPaymentStatus: 'failed' }
                        : { paymentStatus: 'failed' },
                }
            );
            const err = new Error('Invalid payment signature. Booking was not marked paid.');
            err.statusCode = 400;
            err.code = 'INVALID_SIGNATURE';
            throw err;
        }

        // Authoritatively fetch the payment from Razorpay to verify captured status, order_id, amount & currency
        const fetchedPayment = await fetchGatewayPayment(paymentId);
        assertRazorpayPaymentMatchesOrder({
            payment: fetchedPayment,
            expectedOrderId: orderId,
            expectedAmountPaise: authoritativePaise,
            expectedCurrency: authoritativeCurrency,
        });
    }

    const now = new Date();
    if (isDemo) {
        // Strictly isolate demo/sandbox payments: NEVER set real paymentStatus='paid', invoice, or ledger.
        const updatedDemo = await Booking.findOneAndUpdate(
            { _id: booking._id, demoPaymentStatus: { $ne: 'paid' } },
            {
                $set: {
                    isDemoPayment: true,
                    demoPaymentStatus: 'paid',
                    paymentGatewayPaymentId: paymentId,
                    paymentConfirmedAt: now,
                    paymentConfirmedBy: actorId || booking.user,
                },
                $push: {
                    statusHistory: {
                        status: booking.status,
                        at: now,
                        note: 'Demo/sandbox payment verified (isolated from live financials)',
                    },
                },
            },
            { new: true }
        );
        if (!updatedDemo) {
            const raceWinner = await Booking.findById(booking._id);
            return { booking: raceWinner, alreadyPaid: true, isDemo: true };
        }
        if (['completed', 'delivered'].includes(updatedDemo.status)) {
            try {
                await recordBookingCompletionLedger(updatedDemo, actorId || updatedDemo.user, {
                    ledgerMode: 'TEST',
                });
            } catch (ledgerErr) {
                console.error('Demo online payment TEST ledger write failed:', ledgerErr.message);
            }
        }
        return { booking: updatedDemo, alreadyPaid: false, isDemo: true };
    }

    const updated = await Booking.findOneAndUpdate(
        {
            _id: booking._id,
            paymentStatus: { $ne: 'paid' },
            paymentGatewayOrderId: orderId,
        },
        {
            $set: {
                paymentMode: 'Online',
                paymentMethod: 'online',
                paymentStatus: 'paid',
                amountPaidPaise: authoritativePaise,
                paymentReference: paymentId,
                paymentGatewayPaymentId: paymentId,
                paymentConfirmedAt: now,
                paymentConfirmedBy: actorId || booking.user,
            },
            $push: {
                statusHistory: {
                    status: booking.status,
                    at: now,
                    note: `Online payment verified (${paymentId})`,
                },
            },
        },
        { new: true }
    );

    if (!updated) {
        const raceWinner = await Booking.findById(booking._id);
        return { booking: raceWinner, alreadyPaid: true, isDemo: false };
    }

    if (isBookingEligibleForInvoice(updated)) {
        try {
            const issued = await issueInvoiceForBooking(updated);
            if (issued) {
                updated.invoiceId = issued._id;
                updated.invoiceNumber = issued.invoiceNumber;
                updated.invoiceIssued = true;
                updated.invoiceIssuedAt = issued.issuedAt;
            }
        } catch (invErr) {
            console.error('Online payment invoice issue failed:', invErr.message);
        }
    }

    if (['completed', 'delivered'].includes(updated.status) && updated.paymentStatus === 'paid') {
        try {
            await recordBookingCompletionLedger(updated, actorId || updated.user);
        } catch (ledgerErr) {
            console.error('Online payment ledger write failed:', ledgerErr.message);
        }
    }

    await emitBookingSyncEvents({
        io,
        booking: updated,
        eventName: 'bookingUpdate',
    });

    return { booking: updated, alreadyPaid: false, isDemo: false };
};

// @desc    Create authoritative online payment order for an unpaid booking
// @route   POST /api/bookings/:id/payment/order
// @access  Private (customer owner or admin)
export const createBookingPaymentOrder = async (req, res) => {
    try {
        if (!isValidObjectId(req.params.id)) {
            return res.status(400).json({ message: 'Invalid booking ID.' });
        }
        const booking = await Booking.findById(req.params.id);
        if (!booking) return res.status(404).json({ message: 'Booking not found.' });

        const isOwner = Boolean(booking.user) && String(booking.user) === String(req.user._id);
        if (!isOwner && req.user.role !== 'admin') {
            return res.status(403).json({ code: 'FORBIDDEN_ACTION', message: 'Not authorized to pay for this booking.' });
        }
        if (booking.isDeleted || booking.isArchived || (booking.deletionStatus && booking.deletionStatus !== 'NONE')) {
            return res.status(409).json({ code: 'BOOKING_DELETED', message: 'This booking is deleted or pending deletion and cannot accept payments.' });
        }
        if (booking.status === 'cancelled') {
            return res.status(409).json({ code: 'BOOKING_CANCELLED', message: 'Cancelled bookings cannot be paid.' });
        }
        if (booking.paymentStatus === 'paid' || isCheckoutPrepaidDemoBooking(booking)) {
            return res.status(409).json({ code: 'ALREADY_PAID', message: 'This booking is already paid.' });
        }

        const amountPaise =
            Number(booking.totalPricePaise) > 0
                ? Math.round(Number(booking.totalPricePaise))
                : Math.round(Number(booking.totalPrice || 0) * 100);
        if (!Number.isFinite(amountPaise) || amountPaise < 100) {
            return res.status(400).json({ code: 'INVALID_AMOUNT', message: 'Booking payable amount is invalid.' });
        }

        const gw = getGatewayPublicStatus();
        if (
            booking.paymentGateway === 'RAZORPAY' &&
            booking.paymentGatewayOrderId &&
            Number(booking.paymentGatewayAmountPaise) === amountPaise &&
            Boolean(booking.isDemoPayment) === gw.isTestMode
        ) {
            return res.json({
                reused: true,
                order: {
                    gateway: 'RAZORPAY',
                    gatewayOrderId: booking.paymentGatewayOrderId,
                    keyId: gw.keyId,
                    amountPaise,
                    currency: booking.paymentGatewayCurrency || 'INR',
                    mode: gw.mode,
                    isTestMode: gw.isTestMode,
                    isDemoPayment: Boolean(booking.isDemoPayment),
                },
            });
        }

        const order = await createGatewayOrder({
            amountPaise,
            currency: 'INR',
            receipt: `bk-${String(booking._id).slice(-12)}`,
            notes: { purpose: 'booking_payment', bookingId: String(booking._id) },
            ledgerMode: gw.isTestMode ? 'TEST' : 'LIVE',
        });
        const isTestOrder = Boolean(order.isTestMode);

        booking.paymentGateway = 'RAZORPAY';
        booking.paymentGatewayOrderId = order.gatewayOrderId;
        booking.paymentGatewayAmountPaise = order.amountPaise;
        booking.paymentGatewayCurrency = order.currency || 'INR';
        booking.isDemoPayment = isTestOrder;
        booking.recordType = isTestOrder ? 'TEST' : 'LIVE';
        if (isTestOrder) booking.demoPaymentStatus = 'pending';
        await booking.save();

        return res.status(201).json({
            reused: false,
            order: {
                ...order,
                isDemoPayment: isTestOrder,
            },
        });
    } catch (err) {
        return res.status(err.statusCode || 500).json({
            code: err.code || 'PAYMENT_ORDER_FAILED',
            message: err.message || 'Unable to create payment order.',
        });
    }
};

// @desc    Verify online booking payment signature & finalize atomically
// @route   POST /api/bookings/:id/payment/verify
// @access  Private (customer owner or admin)
export const verifyBookingOnlinePayment = async (req, res) => {
    try {
        if (!isValidObjectId(req.params.id)) {
            return res.status(400).json({ message: 'Invalid booking ID.' });
        }
        const booking = await Booking.findById(req.params.id).select('user provider status');
        if (!booking) return res.status(404).json({ message: 'Booking not found.' });

        const isOwner = Boolean(booking.user) && String(booking.user) === String(req.user._id);
        const isAssignedProvider =
            Boolean(booking.provider) &&
            String(booking.provider) === String(req.user._id) &&
            ['completed', 'delivered'].includes(String(booking.status || '').toLowerCase());
        if (!isOwner && !isAssignedProvider && req.user.role !== 'admin') {
            return res.status(403).json({ code: 'FORBIDDEN_ACTION', message: 'Not authorized to verify this payment.' });
        }

        const { gatewayOrderId, gatewayPaymentId, gatewaySignature } = req.body || {};
        if (!gatewayOrderId || !gatewayPaymentId || !gatewaySignature) {
            return res.status(400).json({
                code: 'INVALID_PAYMENT_PAYLOAD',
                message: 'Order ID, payment ID, and gateway signature are required.',
            });
        }

        const result = await verifyAndFinalizeBookingOnlinePayment({
            bookingId: booking._id,
            actorId: req.user._id,
            gatewayOrderId,
            gatewayPaymentId,
            gatewaySignature,
            io: req.io,
        });

        return res.json({
            verified: true,
            alreadyPaid: result.alreadyPaid,
            isDemoPayment: result.isDemo,
            paymentStatus: result.booking.paymentStatus,
            demoPaymentStatus: result.booking.demoPaymentStatus || '',
            booking: result.booking,
        });
    } catch (err) {
        return res.status(err.statusCode || 500).json({
            code: err.code || 'PAYMENT_VERIFICATION_FAILED',
            message: err.message || 'Unable to verify payment.',
        });
    }
};

// @desc    Audited Cash-on-Delivery collection confirmation (assigned provider or admin only)
// @route   POST /api/bookings/:id/confirm-cash-payment
// @access  Private (assigned provider or admin)
export const confirmBookingCashPayment = async (req, res) => {
    try {
        if (!isValidObjectId(req.params.id)) {
            return res.status(400).json({ message: 'Invalid booking ID.' });
        }
        const booking = await Booking.findById(req.params.id);
        if (!booking) return res.status(404).json({ message: 'Booking not found.' });

        const isAdmin = req.user.role === 'admin';
        const isAssignedProvider =
            Boolean(booking.provider) && String(booking.provider) === String(req.user._id);
        if (!isAdmin && !isAssignedProvider) {
            return res.status(403).json({
                code: 'FORBIDDEN_ACTION',
                message: 'Only the assigned provider or an admin can confirm cash collection.',
            });
        }
        if (booking.isDeleted || booking.isArchived || (booking.deletionStatus && booking.deletionStatus !== 'NONE')) {
            return res.status(409).json({
                code: 'BOOKING_DELETED',
                message: 'This booking is deleted or pending deletion and cannot accept payments.',
            });
        }

        if (isCheckoutPrepaidDemoBooking(booking)) {
            return res.status(409).json({
                code: 'ALREADY_PAID',
                message: 'Payment has already been verified for this booking.',
            });
        }
        const rawMode = String(booking.paymentMode || '').trim().toLowerCase();
        const isExplicitOnlineBooking = rawMode === 'online' || (rawMode !== 'cash' && rawMode !== 'pending' && ['online', 'upi'].includes(String(booking.paymentMethod || '').toLowerCase()));
        if (isExplicitOnlineBooking) {
            return res.status(409).json({
                code: 'NOT_CASH_BOOKING',
                message: 'Cash confirmation is not allowed for online payment bookings.',
            });
        }
        if (req.body?.cashReceivedConfirmed !== true) {
            return res.status(400).json({
                code: 'CASH_CONFIRMATION_REQUIRED',
                message: 'Confirm that cash was actually received before marking this booking as paid.',
            });
        }
        if (!['completed', 'delivered'].includes(String(booking.status || '').toLowerCase())) {
            return res.status(409).json({
                code: 'BOOKING_NOT_COMPLETED',
                message: 'Complete the service before confirming cash collection.',
            });
        }
        if (!booking.serviceOtpVerifiedAt) {
            return res.status(409).json({
                code: 'OTP_REQUIRED',
                message: 'Service start OTP must be verified before confirming cash collection.',
            });
        }
        if (booking.paymentStatus === 'paid') {
            return res.json({ confirmed: true, alreadyPaid: true, booking });
        }

        const now = new Date();
        const authoritativePaise =
            Number(booking.totalPricePaise) > 0
                ? Math.round(Number(booking.totalPricePaise))
                : Math.round(Number(booking.totalPrice || 0) * 100);
        const codRef = `COD-${booking.serviceOrderId || booking._id}`;

        const updated = await Booking.findOneAndUpdate(
            {
                _id: booking._id,
                paymentStatus: { $ne: 'paid' },
                demoPaymentStatus: { $ne: 'paid' },
                status: { $in: ['completed', 'delivered'] },
            },
            {
                $set: {
                    paymentMode: 'Cash',
                    paymentMethod: 'cash_on_delivery',
                    paymentGateway: 'COD',
                    paymentStatus: 'paid',
                    amountPaidPaise: authoritativePaise,
                    paymentReference: codRef,
                    paymentConfirmedAt: now,
                    paymentConfirmedBy: req.user._id,
                },
                $push: {
                    statusHistory: {
                        status: booking.status,
                        at: now,
                        note: `Cash collection confirmed by ${isAdmin ? 'admin' : 'provider'} (${codRef})`,
                    },
                },
            },
            { new: true }
        );

        if (!updated) {
            const raceWinner = await Booking.findById(booking._id);
            return res.json({ confirmed: true, alreadyPaid: true, booking: raceWinner });
        }

        if (isBookingEligibleForInvoice(updated)) {
            try {
                const issued = await issueInvoiceForBooking(updated);
                if (issued) {
                    updated.invoiceId = issued._id;
                    updated.invoiceNumber = issued.invoiceNumber;
                    updated.invoiceIssued = true;
                    updated.invoiceIssuedAt = issued.issuedAt;
                }
            } catch (invErr) {
                console.error('COD invoice issue failed:', invErr.message);
            }
        }
        try {
            await recordBookingCompletionLedger(updated, req.user._id);
        } catch (ledgerErr) {
            console.error('COD ledger write failed:', ledgerErr.message);
        }

        await emitBookingSyncEvents({
            io: req.io,
            booking: updated,
            eventName: 'bookingUpdate',
        });

        return res.json({ confirmed: true, alreadyPaid: false, booking: updated });
    } catch (err) {
        console.error('confirmBookingCashPayment error:', err.message);
        return res.status(500).json({ message: 'Unable to confirm cash payment.' });
    }
};

// @desc    Verify customer profile Service Start PIN atomically (assigned provider only -> starts booking once)
// @route   POST /api/bookings/:id/otp/verify
// @access  Private (Assigned Provider)
export const verifyServiceStartOtp = async (req, res) => {
    try {
        if (!isValidObjectId(req.params.id)) {
            return res.status(400).json({ message: 'Invalid booking ID.' });
        }
        const pin = String(req.body?.otp || req.body?.pin || '').trim();
        if (!/^\d{6}$/.test(pin)) {
            return res.status(400).json({ message: 'Enter a valid 6-digit Service Start PIN.' });
        }

        const booking = await Booking.findById(req.params.id).select(
            '+serviceOtpAttempts +serviceOtpConsumedAt'
        );
        if (!booking) return res.status(404).json({ message: 'Booking not found.' });

        const isAdmin = req.user.role === 'admin';
        const isAssignedProvider =
            Boolean(booking.provider) && String(booking.provider) === String(req.user._id);
        if (!isAssignedProvider && !isAdmin) {
            return res.status(403).json({
                code: 'FORBIDDEN_ACTION',
                message: 'Only the assigned provider can verify the Service Start PIN.',
            });
        }

        const transition = validateBookingTransition({
            fromStatus: booking.status,
            toStatus: 'in_progress',
            actorRole: req.user.role,
            hasAssignedProvider: Boolean(booking.provider),
            isAssignedProvider,
            viaOtpVerification: true,
        });
        if (!transition.ok) {
            return res.status(transition.statusCode).json({
                code: transition.code,
                message: transition.message,
            });
        }
        if (booking.serviceOtpConsumedAt || booking.serviceOtpVerifiedAt) {
            return res.status(409).json({
                code: 'OTP_ALREADY_USED',
                message: 'This booking has already been started.',
            });
        }
        if ((booking.serviceOtpAttempts || 0) >= BOOKING_OTP_MAX_ATTEMPTS) {
            return res.status(429).json({
                code: 'OTP_MAX_ATTEMPTS',
                message: 'Too many invalid PIN attempts. Please wait before trying again or contact support.',
            });
        }

        // Verify strictly against the booked customer's latest stored profile PIN hash
        const customerDoc = await User.findById(booking.user)
            .select('+serviceStartOtpHash')
            .lean();
        if (!customerDoc?.serviceStartOtpHash) {
            return res.status(400).json({
                code: 'PIN_NOT_CONFIGURED',
                message: 'Customer has not configured a Service Start PIN yet.',
            });
        }

        const matchesCustomerPin = verifyCustomerProfileServicePin(
            pin,
            customerDoc.serviceStartOtpHash
        );

        if (!matchesCustomerPin) {
            const incremented = await Booking.findOneAndUpdate(
                {
                    _id: booking._id,
                    status: 'confirmed',
                    serviceOtpConsumedAt: null,
                    serviceOtpVerifiedAt: null,
                },
                { $inc: { serviceOtpAttempts: 1 } },
                { new: true }
            ).select('+serviceOtpAttempts');
            const attempts = Number(incremented?.serviceOtpAttempts ?? (booking.serviceOtpAttempts || 0) + 1);
            if (attempts >= BOOKING_OTP_MAX_ATTEMPTS) {
                return res.status(429).json({
                    code: 'OTP_MAX_ATTEMPTS',
                    message: 'Too many invalid PIN attempts. Please wait before trying again or contact support.',
                });
            }
            return res.status(400).json({
                code: 'OTP_INVALID',
                message: 'Invalid Service Start PIN.',
            });
        }

        const now = new Date();
        // Atomic once-only confirmed -> in_progress start (never modifies customer's reusable profile PIN)
        const updated = await Booking.findOneAndUpdate(
            {
                _id: booking._id,
                status: 'confirmed',
                provider: booking.provider,
                serviceOtpConsumedAt: null,
                serviceOtpVerifiedAt: null,
            },
            {
                $set: {
                    status: 'in_progress',
                    serviceOtpVerifiedAt: now,
                    startedAt: now,
                    serviceOtpConsumedAt: now,
                    serviceOtpAttempts: 0,
                },
                $unset: {
                    serviceOtpHash: '',
                    serviceOtpEncrypted: '',
                    serviceOtpExpiry: '',
                },
                $push: {
                    statusHistory: { status: 'in_progress', at: now, note: 'Service Start PIN verified' },
                },
            },
            { new: true }
        );

        if (!updated) {
            return res.status(409).json({
                code: 'OTP_REPLAY_OR_STATE_CONFLICT',
                message: 'This booking has already been started or its state changed.',
            });
        }

        await dispatchNotification({
            io: req.io,
            recipientId: updated.user,
            senderId: req.user._id,
            appType: 'CUSTOMER',
            type: 'booking_update',
            title: 'Service started',
            message: 'Your Service Start PIN was verified and your service is now in progress.',
            pushTitle: 'Service started',
            pushBody: 'Your professional has verified your PIN and started your service.',
            link: `/finding/${updated._id}`,
            tag: `booking-${updated._id}`,
            eventId: `booking-started-${updated._id}`,
            relatedEntityId: String(updated._id),
            relatedEntityType: 'booking',
        });

        if (req.io) {
            const payload = {
                _id: updated._id,
                status: updated.status,
                serviceOtpVerifiedAt: updated.serviceOtpVerifiedAt,
            };
            req.io.to(String(updated.user)).emit('bookingUpdate', payload);
            if (updated.provider) {
                req.io.to(String(updated.provider)).emit('bookingUpdate', payload);
            }
        }

        return res.json({ message: 'PIN verified. Service started.', status: updated.status });
    } catch (error) {
        console.error('verifyServiceStartOtp error:', error.message);
        return res.status(500).json({ message: 'Unable to verify Service Start PIN.' });
    }
};

// @desc    Admin manual assignment / reassignment with identical server-side eligibility checks
// @route   POST /api/admin/bookings/:id/assign-provider
// @access  Private/Admin
export const assignBookingProviderByAdmin = async (req, res) => {
    try {
        const bookingId = req.params.id;
        const providerId = String(req.body?.providerId || '').trim();
        if (!isValidObjectId(bookingId) || !isValidObjectId(providerId)) {
            return res.status(400).json({ message: 'Valid bookingId and providerId are required.' });
        }

        const [booking, provDoc, extras, profCtx] = await Promise.all([
            Booking.findById(bookingId)
                .select('user status bookingMode address items provider notifiedProviders service')
                .lean(),
            User.findById(providerId).select(PROVIDER_MATCH_SELECT).lean(),
            hydrateProviderEligibilityExtras([providerId]),
            loadActiveProfessionContext(),
        ]);
        if (!booking) {
            return res.status(404).json({ message: 'Booking not found.' });
        }
        if (['completed', 'delivered', 'cancelled'].includes(booking.status)) {
            return res.status(409).json({
                code: 'BOOKING_NOT_ASSIGNABLE',
                message: `Cannot assign a provider to a ${booking.status} booking.`,
            });
        }
        if (!provDoc) {
            return res.status(404).json({ message: 'Target provider not found.' });
        }

        const liveServicesMap = await hydrateServicesForItems(booking.items, new Map());
        const evalResult = evaluateProviderEligibility(provDoc, booking, liveServicesMap, {
            radiusKm: 25,
            offerings: extras.offeringsByProvider.get(providerId) || [],
            extraServiceLocations: extras.serviceLocationsByProvider.get(providerId) || [],
            activeProfessionIds: profCtx.hasProfessionSystem ? profCtx.activeProfessionIds : null,
            requireProfessionMapping: profCtx.hasProfessionSystem,
        });

        if (!evalResult.eligible) {
            return res.status(409).json({
                code: 'PROVIDER_NOT_ELIGIBLE',
                reasons: evalResult.reasons,
                message: `Selected provider is not eligible for this booking (${evalResult.reasons.join(', ')}).`,
            });
        }

        const matchedSnap = buildProfessionSnapshots(
            evalResult.matchedProfessionIds || [],
            profCtx.professionMap
        )[0] || null;
        const now = new Date();
        const prevNotified = Array.isArray(booking.notifiedProviders)
            ? booking.notifiedProviders.map(String)
            : [];

        const updated = await Booking.findByIdAndUpdate(
            bookingId,
            {
                $set: {
                    provider: provDoc._id,
                    status: booking.status === 'pending' ? 'confirmed' : booking.status,
                    searchPhase: 'CLOSED',
                    searchDecisionExpiresAt: null,
                    searchPausedAt: null,
                    acceptedAt: now,
                    notifiedProviders: [provDoc._id],
                    ...(matchedSnap ? { assignedProfessionSnapshot: matchedSnap } : {}),
                },
                $push: {
                    statusHistory: {
                        status: booking.status === 'pending' ? 'confirmed' : booking.status,
                        at: now,
                        note: `Admin assigned provider ${provDoc.fullName || provDoc.name || providerId}${matchedSnap ? ` (${matchedSnap.name})` : ''}`,
                    },
                },
            },
            { returnDocument: 'after' }
        )
            .populate('user', 'name fullName email phone')
            .populate('provider', 'name fullName email phone avatar profileImage')
            .populate('service', 'title price images');

        await cleanupStaleBookingRequestNotifications({
            bookingId: updated._id,
            providerIds: [...prevNotified, providerId],
            io: req.io,
        }).catch(() => {});

        return res.json({
            message: 'Provider assigned successfully.',
            booking: updated,
            assignedProfession: matchedSnap,
        });
    } catch (error) {
        console.error('assignBookingProviderByAdmin error:', error.message);
        return res.status(500).json({ message: error.message || 'Unable to assign provider.' });
    }
};
