import { computeDisplayDuration, formatDurationMinutes } from './istTime.js';
import { resolveItemLeafName } from './itemName.js';

export { formatDurationMinutes };

/**
 * Canonical booking serializer shared across card, details, and API responses.
 * Computes real durations strictly from verified UTC timestamps (never fabricates),
 * preserves integer-paise monetary totals, and never leaks OTP hashes or secrets.
 */

// Reuses the existing 10% platform commission rule documented in adminController.js
export const PLATFORM_COMMISSION_RATE = 0.10;

export const computeProviderEarnings = (rawBooking) => {
    if (!rawBooking) {
        return {
            amountPaise: 0,
            amount: 0,
            currency: 'INR',
            isEstimated: false,
            label: 'Your Earnings',
            grossServicePaise: 0,
            commissionPaise: 0,
            commissionRate: PLATFORM_COMMISSION_RATE,
        };
    }
    const obj = typeof rawBooking.toObject === 'function' ? rawBooking.toObject() : rawBooking;
    const snap = obj.billingSnapshot;
    const status = String(obj.status || 'pending').toLowerCase();
    const isHourly = obj.bookingMode === 'HOURLY_PROVIDER';
    const isEstimated = isHourly && !['completed', 'delivered'].includes(status);

    // Prefer immutable billing snapshot captured by the global billing engine
    if (snap && Number.isFinite(Number(snap.providerNetEarningsPaise))) {
        const amountPaise = Math.max(0, Math.round(Number(snap.providerNetEarningsPaise)));
        const grossServicePaise = Math.max(
            0,
            Math.round(Number(snap.taxableSubtotalPaise || snap.catalogSubtotalPaise || amountPaise))
        );
        const commissionPaise = Math.max(
            0,
            Math.round(Number(snap.providerDeductionsPaise || grossServicePaise - amountPaise))
        );
        return {
            amountPaise,
            amount: amountPaise / 100,
            currency: String(obj.currency || 'INR'),
            isEstimated,
            label: isEstimated ? 'Estimated Earnings' : 'Your Earnings',
            grossServicePaise,
            commissionPaise,
            commissionRate: grossServicePaise > 0 ? Math.round((commissionPaise / grossServicePaise) * 10000) / 10000 : PLATFORM_COMMISSION_RATE,
        };
    }

    const subtotalPaise = toSafePaise(obj.subtotalPaise, obj.subtotal);
    const taxPaise = toSafePaise(obj.taxPaise, obj.tax);
    const platformFeePaise = toSafePaise(obj.platformFeePaise, 0);
    const totalPaise = toSafePaise(obj.totalPricePaise, obj.totalPrice);

    // Base provider earnings strictly on the pre-tax, pre-platform-fee service amount
    let grossServicePaise = subtotalPaise;
    if (grossServicePaise <= 0 && totalPaise > 0) {
        const netOfCustomerFees = totalPaise - taxPaise - platformFeePaise;
        grossServicePaise = netOfCustomerFees > 0 ? netOfCustomerFees : totalPaise;
    }

    const commissionPaise = Math.round(grossServicePaise * PLATFORM_COMMISSION_RATE);
    const amountPaise = Math.max(0, grossServicePaise - commissionPaise);

    return {
        amountPaise,
        amount: amountPaise / 100,
        currency: String(obj.currency || 'INR'),
        isEstimated,
        label: isEstimated ? 'Estimated Earnings' : 'Your Earnings',
        grossServicePaise,
        commissionPaise,
        commissionRate: PLATFORM_COMMISSION_RATE,
    };
};

/**
 * Role-specific strict allowlist serializer for provider-facing booking/request APIs.
 * Excludes individual item prices, customer subtotal/total, GST/tax, platform fees,
 * discounts, OTP secrets, and pre-acceptance private customer address/contact details.
 */
export const serializeBookingForProviderRequest = (
    rawBooking,
    { isRedacted, distanceKm = null } = {}
) => {
    if (!rawBooking) return null;
    const obj = typeof rawBooking.toObject === 'function' ? rawBooking.toObject() : { ...rawBooking };
    delete obj.cancellationDetails; // Private admin-only metadata — never expose to providers

    const status = String(obj.status || 'pending').toLowerCase();
    const redact =
        typeof isRedacted === 'boolean'
            ? isRedacted
            : Boolean(obj.isRedacted || status === 'pending');
    const isClosed = ['completed', 'delivered', 'cancelled', 'rejected'].includes(status);

    const serviceId = String(obj.serviceOrderId || '').trim();
    const estimatedMinutes = getEstimatedDurationMinutes(obj);
    const actualStartedAt = obj.serviceOtpVerifiedAt || obj.startedAt || null;
    const actualCompletedAt = obj.completedAt || null;
    const actualDuration = computeDisplayDuration(actualStartedAt, actualCompletedAt);
    const actualMinutes = actualDuration ? actualDuration.totalMinutes : null;

    const earnings = computeProviderEarnings(obj);

    const rawService = obj.service && typeof obj.service === 'object' ? obj.service : null;
    const rawCat =
        rawService?.categoryId && typeof rawService.categoryId === 'object'
            ? rawService.categoryId
            : null;
    const safeCategory = rawCat
        ? {
              _id: rawCat._id,
              name: rawCat.name || '',
              slug: rawCat.slug || '',
              image: rawCat.image || '',
          }
        : null;
    const safeService = rawService
        ? {
              _id: rawService._id,
              title: rawService.title || '',
              category: rawService.category || safeCategory?.name || '',
              images: Array.isArray(rawService.images) ? rawService.images : [],
              ...(safeCategory ? { categoryId: safeCategory } : {}),
          }
        : obj.service || null;

    const safeItems = Array.isArray(obj.items)
        ? obj.items.map((item) => {
              const itemSrv =
                  item?.service && typeof item.service === 'object'
                      ? {
                            _id: item.service._id,
                            title: item.service.title || '',
                            category: item.service.category || '',
                            ...(item.service.categoryId && typeof item.service.categoryId === 'object'
                                ? {
                                      categoryId: {
                                          _id: item.service.categoryId._id,
                                          name: item.service.categoryId.name || '',
                                          slug: item.service.categoryId.slug || '',
                                          image: item.service.categoryId.image || '',
                                      },
                                  }
                                : {}),
                        }
                      : item?.service || null;
              return {
                  serviceItemId: String(item?.serviceItemId || ''),
                  service: itemSrv,
                  category: String(item?.category || ''),
                  subServiceId: String(item?.subServiceId || ''),
                  subServiceTitle: String(item?.subServiceTitle || ''),
                  serviceTitle: String(item?.serviceTitle || ''),
                  variantId: String(item?.variantId || ''),
                  variantTitle: String(item?.variantTitle || ''),
                  variantName: String(item?.variantName || ''),
                  leafName: resolveItemLeafName(item, String(item?.serviceTitle || 'Service')),
                  image: String(item?.image || '').trim(),
                  secondaryImage: String(item?.secondaryImage || '').trim(),
                  quantity: Math.max(1, Number(item?.quantity || 1)),
                  duration: String(item?.duration || ''),
                  durationMinutes: parseDurationTextToMinutes(item?.duration),
                  isConsultation: Boolean(item?.isConsultation),
                  pricingBasis: String(item?.pricingBasis || ''),
              };
          })
        : [];

    const rawAddress = obj.address && typeof obj.address === 'object' ? obj.address : {};
    const safeAddress = redact
        ? {
              locality: String(rawAddress.locality || ''),
              city: String(rawAddress.city || 'Lucknow'),
              state: String(rawAddress.state || 'Uttar Pradesh'),
              pincode: String(rawAddress.pincode || rawAddress.zipCode || ''),
          }
        : {
              street: String(rawAddress.street || ''),
              locality: String(rawAddress.locality || ''),
              city: String(rawAddress.city || 'Lucknow'),
              state: String(rawAddress.state || 'Uttar Pradesh'),
              pincode: String(rawAddress.pincode || rawAddress.zipCode || ''),
              zipCode: String(rawAddress.zipCode || rawAddress.pincode || ''),
              ...(rawAddress.landmark ? { landmark: String(rawAddress.landmark) } : {}),
              ...(rawAddress.googleMapLink ? { googleMapLink: String(rawAddress.googleMapLink) } : {}),
              ...(Number.isFinite(Number(rawAddress.lat)) ? { lat: Number(rawAddress.lat) } : {}),
              ...(Number.isFinite(Number(rawAddress.lng)) ? { lng: Number(rawAddress.lng) } : {}),
          };

    const rawUser = obj.user && typeof obj.user === 'object' ? obj.user : null;
    const safeUser = redact
        ? rawUser
            ? { _id: rawUser._id, name: 'Customer' }
            : null
        : rawUser
        ? {
              _id: rawUser._id,
              name: rawUser.name || rawUser.fullName || 'Customer',
              fullName: rawUser.fullName || rawUser.name || 'Customer',
              avatar: rawUser.avatar || rawUser.profileImage || '',
              ...(!isClosed && rawUser.phone ? { phone: rawUser.phone } : {}),
          }
        : obj.user || null;

    const rawProvider = obj.provider && typeof obj.provider === 'object' ? obj.provider : null;
    const safeProvider = rawProvider
        ? {
              _id: rawProvider._id,
              name: rawProvider.name || rawProvider.fullName || '',
              fullName: rawProvider.fullName || rawProvider.name || '',
              avatar: rawProvider.avatar || rawProvider.profileImage || '',
          }
        : obj.provider || null;

    const resolvedDistance = Number.isFinite(Number(distanceKm))
        ? Number(distanceKm)
        : Number.isFinite(Number(obj.distanceKm))
        ? Number(obj.distanceKm)
        : null;

    const invoiceIssued = Boolean(obj.invoiceIssued || obj.invoiceId);
    const paymentStatus = String(obj.paymentStatus || 'pending').toLowerCase();

    return {
        _id: obj._id,
        serviceId,
        serviceOrderId: serviceId,
        status: obj.status || 'pending',
        bookingMode: obj.bookingMode || 'FIXED_PRICE',
        category: safeCategory,
        service: safeService,
        serviceTitleSnapshot: String(obj.serviceTitleSnapshot || ''),
        variantTitleSnapshot: String(obj.variantTitleSnapshot || ''),
        items: safeItems,
        address: safeAddress,
        isRedacted: redact,
        ...(resolvedDistance !== null ? { distanceKm: resolvedDistance } : {}),
        customerName: redact ? 'Nearby Customer' : String(obj.customerName || rawUser?.fullName || rawUser?.name || 'Customer'),
        customerPhone: redact || isClosed ? '' : String(obj.customerPhone || rawUser?.phone || ''),
        user: safeUser,
        provider: safeProvider,
        date: obj.date || null,
        timeSlot: String(obj.timeSlot || ''),
        scheduledStart: obj.scheduledStart || null,
        scheduledEnd: obj.scheduledEnd || null,
        durationMinutes: Number.isFinite(Number(obj.durationMinutes)) ? Number(obj.durationMinutes) : null,
        estimatedDurationMinutes: estimatedMinutes,
        duration: {
            estimatedMinutes,
            actualMinutes,
            exactElapsedMs: actualDuration ? actualDuration.exactElapsedMs : null,
            exactElapsedSeconds: actualDuration ? actualDuration.exactElapsedSeconds : null,
            rawElapsedMinutes: actualDuration ? actualDuration.rawElapsedMinutes : null,
            actualStartedAt,
            actualCompletedAt,
        },
        notes: String(obj.notes || '').trim(),
        searchExpiresAt: obj.searchExpiresAt || null,
        paymentMethod: String(obj.paymentMethod || 'pending'),
        paymentMode: String(obj.paymentMode || 'Pending'),
        paymentStatus,
        upiVpa: String(obj.upiVpa || ''),
        utrNumber: String(obj.utrNumber || ''),
        utrStatus: String(obj.utrStatus || ''),
        utrSubmittedAt: obj.utrSubmittedAt || null,
        utrRejectionReason: String(obj.utrRejectionReason || ''),
        isDemoPayment: Boolean(obj.isDemoPayment),
        demoPaymentStatus: String(obj.demoPaymentStatus || ''),
        demoPaymentReceiptId: String(obj.demoPaymentReceiptId || ''),
        paymentQrOrderId: String(obj.paymentQrOrderId || ''),
        paymentQrStatus: String(obj.paymentQrStatus || ''),
        paymentQrExpiresAt: obj.paymentQrExpiresAt || null,
        paymentQrIsDemo: false,
        ...(['completed', 'delivered'].includes(status)
            ? {
                  totalPricePaise: toSafePaise(obj.totalPricePaise, obj.totalPrice),
                  amountDuePaise:
                      paymentStatus === 'paid' || (obj.isDemoPayment && obj.demoPaymentStatus === 'paid')
                          ? 0
                          : toSafePaise(obj.totalPricePaise, obj.totalPrice),
              }
            : {}),
        // Gross order value only; keep the customer billing breakdown redacted.
        bookingValuePaise: toSafePaise(obj.totalPricePaise, obj.totalPrice),
        currency: earnings.currency,
        providerEarnings: {
            amountPaise: earnings.amountPaise,
            amount: earnings.amount,
            currency: earnings.currency,
            isEstimated: earnings.isEstimated,
            label: earnings.label,
        },
        serviceOtpVerifiedAt: obj.serviceOtpVerifiedAt || null,
        startedAt: obj.startedAt || null,
        acceptedAt: obj.acceptedAt || null,
        completedAt: obj.completedAt || null,
        cancelledAt: obj.cancelledAt || null,
        invoiceIssued,
        invoiceNumber: invoiceIssued ? String(obj.invoiceNumber || '') : '',
        invoiceId: invoiceIssued ? obj.invoiceId || null : null,
        isArchived: Boolean(obj.isArchived),
        archivedAt: obj.archivedAt || null,
        archiveReason: String(obj.archiveReason || ''),
        recordType: obj.recordType || 'LIVE',
        statusHistory: Array.isArray(obj.statusHistory) ? obj.statusHistory : [],
        createdAt: obj.createdAt || null,
        updatedAt: obj.updatedAt || null,
    };
};

export const parseDurationTextToMinutes = (text) => {
    const raw = String(text || '').trim().toLowerCase();
    if (!raw) return null;
    let total = 0;
    const hrMatch = raw.match(/(\d+(?:\.\d+)?)\s*(?:hr|hrs|hour|hours|h)\b/);
    const minMatch = raw.match(/(\d+(?:\.\d+)?)\s*(?:min|mins|minute|minutes|m)\b/);
    if (hrMatch) total += Math.round(Number(hrMatch[1]) * 60);
    if (minMatch) total += Math.round(Number(minMatch[1]));
    if (!hrMatch && !minMatch) {
        const plain = raw.match(/^(\d+)$/);
        if (plain) total = Number(plain[1]);
    }
    return total > 0 ? total : null;
};

export const getEstimatedDurationMinutes = (booking) => {
    if (Number.isFinite(Number(booking?.estimatedDurationMinutes)) && Number(booking.estimatedDurationMinutes) > 0) {
        return Math.round(Number(booking.estimatedDurationMinutes));
    }
    if (booking?.bookingMode === 'HOURLY_PROVIDER' && Number(booking?.durationMinutes) > 0) {
        return Math.round(Number(booking.durationMinutes));
    }
    const items = Array.isArray(booking?.items) ? booking.items : [];
    let sum = 0;
    let found = false;
    for (const item of items) {
        const parsed = parseDurationTextToMinutes(item?.duration);
        if (parsed) {
            sum += parsed * Math.max(1, Number(item?.quantity || 1));
            found = true;
        }
    }
    return found ? sum : null;
};

export const getActualDurationMinutes = (booking) => {
    const startRaw = booking?.serviceOtpVerifiedAt || booking?.startedAt || null;
    const endRaw = booking?.completedAt || null;
    const result = computeDisplayDuration(startRaw, endRaw);
    return result ? result.totalMinutes : null;
};

export const toSafePaise = (paiseField, rupeeFallback = 0) => {
    if (Number.isFinite(Number(paiseField)) && paiseField !== null && paiseField !== undefined) {
        return Math.max(0, Math.round(Number(paiseField)));
    }
    const r = Number(rupeeFallback || 0);
    return Number.isFinite(r) && r > 0 ? Math.round((r + Number.EPSILON) * 100) : 0;
};

const sortCustomerFeeEntries = (entries) =>
    [...entries].sort((a, b) => {
        const aIsBase = a.ruleKey === 'default-customer-tax' ? 0 : 1;
        const bIsBase = b.ruleKey === 'default-customer-tax' ? 0 : 1;
        if (aIsBase !== bIsBase) return aIsBase - bIsBase;
        const pDiff = Number(a.priority ?? 100) - Number(b.priority ?? 100);
        if (pDiff !== 0) return pDiff;
        return String(a.ruleKey || '').localeCompare(String(b.ruleKey || ''));
    });

/**
 * Extracts customer-payable billing rows from an immutable booking snapshot without
 * combining charges, inventing names/rates, or exposing provider-side deductions.
 * Prefers billingSnapshot.customerFeeBreakdown; falls back to CUSTOMER-payer rows
 * in billingSnapshot.appliedRules for older snapshots.
 */
export const extractCustomerFeeBreakdown = (rawBooking) => {
    const snap = rawBooking?.billingSnapshot;
    if (!snap || typeof snap !== 'object') return [];

    const source =
        Array.isArray(snap.customerFeeBreakdown) && snap.customerFeeBreakdown.length > 0
            ? snap.customerFeeBreakdown
            : Array.isArray(snap.appliedRules) && snap.appliedRules.length > 0
            ? snap.appliedRules.filter((r) => String(r?.payer || '').toUpperCase() === 'CUSTOMER')
            : [];

    if (source.length === 0) return [];

    const normalized = source
        .filter((entry) => entry && typeof entry === 'object')
        .map((entry, idx) => ({
            ruleKey: String(entry.ruleKey || `fee-${idx}`),
            label: String(entry.label || entry.name || 'Fee').trim() || 'Fee',
            type: String(entry.type || ''),
            valueType: String(entry.valueType || ''),
            rateBps: Number.isFinite(Number(entry.rateBps)) ? Number(entry.rateBps) : 0,
            fixedPaise: Number.isFinite(Number(entry.fixedPaise)) ? Math.max(0, Math.round(Number(entry.fixedPaise))) : 0,
            taxInclusion: String(entry.taxInclusion || 'EXCLUSIVE'),
            amountPaise: Math.max(0, Math.round(Number(entry.amountPaise || 0))),
            priority: Number.isFinite(Number(entry.priority)) ? Number(entry.priority) : 100,
        }));

    return sortCustomerFeeEntries(normalized);
};

export const serializeBooking = (rawBooking) => {
    if (!rawBooking) return null;
    const obj = typeof rawBooking.toObject === 'function' ? rawBooking.toObject() : { ...rawBooking };
    delete obj.cancellationDetails; // Private admin-only metadata — never expose to providers

    // Strip sensitive OTP hash/ciphertext fields & provider-internal billing snapshot from customer responses
    delete obj.serviceOtpHash;
    delete obj.serviceOtpEncrypted;
    delete obj.serviceOtpExpiry;
    delete obj.serviceOtpAttempts;
    delete obj.cancellationDetails;
    const customerFeeBreakdown = extractCustomerFeeBreakdown(obj);
    delete obj.billingSnapshot;

    const serviceId = String(obj.serviceOrderId || '').trim();
    const estimatedMinutes = getEstimatedDurationMinutes(obj);
    const actualStartedAt = obj.serviceOtpVerifiedAt || obj.startedAt || null;
    const actualCompletedAt = obj.completedAt || null;
    const actualDuration = computeDisplayDuration(actualStartedAt, actualCompletedAt);
    const actualMinutes = actualDuration ? actualDuration.totalMinutes : null;

    const subtotalPaise = toSafePaise(obj.subtotalPaise, obj.subtotal);
    const discountPaise = toSafePaise(obj.discountPaise, 0);
    const platformFeePaise = toSafePaise(obj.platformFeePaise, 0);
    const taxPaise = toSafePaise(obj.taxPaise, obj.tax);
    const totalPaise = toSafePaise(obj.totalPricePaise, obj.totalPrice);
    const refundedPaise = toSafePaise(obj.refundedPaise, 0);

    const paymentStatus = String(obj.paymentStatus || 'pending').toLowerCase();
    const amountPaidPaise =
        obj.amountPaidPaise !== undefined && obj.amountPaidPaise !== null && Number(obj.amountPaidPaise) >= 0 && (Number(obj.amountPaidPaise) > 0 || paymentStatus !== 'paid')
            ? Math.round(Number(obj.amountPaidPaise))
            : paymentStatus === 'paid'
            ? totalPaise
            : 0;
    const outstandingPaise = Math.max(0, totalPaise - amountPaidPaise);

    const invoiceIssued = Boolean(obj.invoiceIssued || obj.invoiceId);

    const items = Array.isArray(obj.items)
        ? obj.items.map((item) => {
              const unitPaise = toSafePaise(item?.unitPricePaise, item?.unitPrice);
              const linePaise = toSafePaise(item?.lineTotalPaise, item?.lineTotal);
              const durMin = parseDurationTextToMinutes(item?.duration);
              return {
                  ...item,
                  unitPricePaise: unitPaise,
                  lineTotalPaise: linePaise,
                  durationMinutes: durMin,
              };
          })
        : [];

    return {
        ...obj,
        items,
        serviceId,
        invoiceIssued,
        invoiceNumber: invoiceIssued ? String(obj.invoiceNumber || '') : '',
        invoiceId: invoiceIssued ? obj.invoiceId || null : null,
        isArchived: Boolean(obj.isArchived),
        archivedAt: obj.archivedAt || null,
        archiveReason: String(obj.archiveReason || ''),
        recordType: obj.recordType || 'LIVE',
        duration: {
            estimatedMinutes,
            actualMinutes,
            exactElapsedMs: actualDuration ? actualDuration.exactElapsedMs : null,
            exactElapsedSeconds: actualDuration ? actualDuration.exactElapsedSeconds : null,
            rawElapsedMinutes: actualDuration ? actualDuration.rawElapsedMinutes : null,
            actualStartedAt,
            actualCompletedAt,
        },
        paymentSummary: {
            subtotalPaise,
            discountPaise,
            platformFeePaise,
            taxPaise,
            totalPaise,
            amountPaidPaise,
            outstandingPaise,
            refundedPaise,
            feeBreakdown: customerFeeBreakdown,
            method: obj.paymentMode || obj.paymentMethod || '',
            status: paymentStatus,
            reference: obj.paymentReference || obj.utrNumber || '',
            upiVpa: String(obj.upiVpa || ''),
            utrNumber: String(obj.utrNumber || ''),
            utrStatus: String(obj.utrStatus || ''),
            utrSubmittedAt: obj.utrSubmittedAt || null,
            utrRejectionReason: String(obj.utrRejectionReason || ''),
            isDemoPayment: Boolean(obj.isDemoPayment),
            demoPaymentStatus: String(obj.demoPaymentStatus || ''),
            demoPaymentReceiptId: String(obj.demoPaymentReceiptId || ''),
        },
        statusHistory: Array.isArray(obj.statusHistory) ? obj.statusHistory : [],
    };
};
