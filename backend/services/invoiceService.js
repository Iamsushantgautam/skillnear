import Counter from '../models/Counter.js';
import Invoice from '../models/Invoice.js';
import Service from '../models/Service.js';
import { resolveItemLeafName, resolveItemCategory } from '../utils/itemName.js';
import Booking from '../models/Booking.js';
import {
    formatSequentialInvoiceNumber,
    ensureBookingIdsBackfilled,
} from '../utils/bookingIds.js';
import { getIstYear } from '../utils/istTime.js';
import {
    getEstimatedDurationMinutes,
    getActualDurationMinutes,
    parseDurationTextToMinutes,
    formatDurationMinutes,
    toSafePaise,
    extractCustomerFeeBreakdown,
} from '../utils/bookingSerializer.js';

export const isBookingEligibleForInvoice = (booking) => {
    if (!booking) return false;
    if (booking.isDemoPayment === true || booking.recordType === 'TEST') return false;
    const status = String(booking.status || '').toLowerCase();
    const payStatus = String(booking.paymentStatus || '').toLowerCase();
    return ['completed', 'delivered'].includes(status) && payStatus === 'paid';
};

export const allocateSequentialInvoiceNumber = async (
    CounterModel = Counter,
    year = getIstYear()
) => {
    const key = `invoice-${year}`;
    const doc = await CounterModel.findOneAndUpdate(
        { _id: key },
        { $inc: { seq: 1 } },
        { upsert: true, new: true }
    );
    return formatSequentialInvoiceNumber(year, doc?.seq || 1);
};

const formatAddress = (addr) => {
    if (!addr) return '';
    if (typeof addr === 'string') return addr.trim();
    return [addr.street, addr.locality, addr.city, addr.state, addr.pincode || addr.zipCode]
        .filter(Boolean)
        .join(', ');
};

const formatPaymentMethodLabel = (booking) => {
    if (booking?.paymentMode) return String(booking.paymentMode);
    if (booking?.paymentMethod === 'cash_on_delivery') return 'Cash';
    if (booking?.paymentMethod === 'online') return 'Online';
    return String(booking?.paymentMethod || 'Pending');
};

export const buildInvoiceSnapshotFromBooking = (
    booking,
    invoiceNumber,
    serviceDocsById = new Map()
) => {
    const plain = typeof booking.toObject === 'function' ? booking.toObject() : booking;
    const categoryObj =
        plain.service?.categoryId && typeof plain.service.categoryId === 'object'
            ? plain.service.categoryId
            : null;
    const categoryName =
        categoryObj?.name || plain.service?.category || plain.serviceTitleSnapshot || 'Service booking';

    const subtotalPaise = toSafePaise(plain.subtotalPaise, plain.subtotal);
    const discountPaise = toSafePaise(plain.discountPaise, 0);
    const platformFeePaise = toSafePaise(plain.platformFeePaise, 0);
    const taxPaise = toSafePaise(plain.taxPaise, plain.tax);
    const totalDuePaise = toSafePaise(plain.totalPricePaise, plain.totalPrice);
    const refundedPaise = toSafePaise(plain.refundedPaise, 0);
    const payStatus = String(plain.paymentStatus || 'pending').toLowerCase();
    const amountPaidPaise =
        plain.amountPaidPaise !== undefined &&
        plain.amountPaidPaise !== null &&
        Number(plain.amountPaidPaise) >= 0 &&
        (Number(plain.amountPaidPaise) > 0 || payStatus !== 'paid')
            ? Math.round(Number(plain.amountPaidPaise))
            : payStatus === 'paid'
            ? totalDuePaise
            : 0;
    const outstandingPaise = Math.max(0, totalDuePaise - amountPaidPaise);

    const estMin = getEstimatedDurationMinutes(plain);
    const actMin = getActualDurationMinutes(plain);
    const startedAt = plain.serviceOtpVerifiedAt || plain.startedAt || null;
    const completedAt = plain.completedAt || null;
    const addressText = formatAddress(plain.address);
    const rawItems = Array.isArray(plain.items) ? plain.items : [];
    const fallbackImage = String(
        plain.service?.secondaryImage ||
            plain.service?.images?.[1]?.url ||
            plain.service?.images?.[1] ||
            plain.service?.images?.[0]?.url ||
            plain.service?.images?.[0] ||
            ''
    ).trim();

    const items =
        rawItems.length > 0
            ? rawItems.map((item) => {
                  const durMin =
                      plain.bookingMode === 'HOURLY_PROVIDER' && Number(plain.durationMinutes) > 0
                          ? Math.round(Number(plain.durationMinutes))
                          : parseDurationTextToMinutes(item?.duration);
                  const resolvedLeaf = resolveSnapshotItemLeafName(
                      item,
                      null,
                      serviceDocsById,
                      categoryName
                  );
                  const srvRef = item?.serviceGroupId || item?.service;
                  const srvGroupId =
                      srvRef && typeof srvRef === 'object' ? String(srvRef._id || '') : String(srvRef || '');
                  return {
                      serviceItemId: String(item?.serviceItemId || ''),
                      serviceGroupId: srvGroupId,
                      subServiceId: String(item?.subServiceId || ''),
                      variantId: String(item?.variantId || ''),
                      category: resolveItemCategory(item, plain, categoryName),
                      serviceImage: String(
                          item?.secondaryImage || item?.image || item?.serviceImage || ''
                      ).trim(),
                      leafName: resolvedLeaf,
                      title: resolvedLeaf,
                      variant: '',
                      quantity: Math.max(1, Number(item?.quantity || 1)),
                      unitRatePaise: toSafePaise(item?.unitPricePaise, item?.unitPrice),
                      durationMinutes: durMin,
                      durationLabel: durMin ? formatDurationMinutes(durMin) : '',
                      amountPaise: toSafePaise(item?.lineTotalPaise, item?.lineTotal),
                      professionSnapshot: Array.isArray(item?.eligibleProfessionSnapshots)
                          ? item.eligibleProfessionSnapshots.map((p) => ({
                                professionId: String(p?.professionId || ''),
                                name: String(p?.name || ''),
                                slug: String(p?.slug || ''),
                            }))
                          : [],
                  };
              })
            : [
                  {
                      serviceItemId: String(plain.serviceOrderId || ''),
                      serviceGroupId: plain.service?._id ? String(plain.service._id) : '',
                      subServiceId: '',
                      variantId: '',
                      category: categoryName,
                      serviceImage: fallbackImage,
                      leafName: String(
                          plain.variantTitleSnapshot ||
                              plain.service?.title ||
                              plain.serviceTitleSnapshot ||
                              categoryName
                      ).trim(),
                      title: String(plain.service?.title || plain.serviceTitleSnapshot || categoryName),
                      variant: String(plain.variantTitleSnapshot || ''),
                      quantity: 1,
                      unitRatePaise:
                          plain.bookingMode === 'HOURLY_PROVIDER' && Number(plain.hourlyRateInPaise) > 0
                              ? Math.round(Number(plain.hourlyRateInPaise))
                              : subtotalPaise || totalDuePaise,
                      durationMinutes: estMin,
                      durationLabel: estMin ? formatDurationMinutes(estMin) : '',
                      amountPaise: subtotalPaise || totalDuePaise,
                  },
              ];

    return {
        invoiceNumber,
        bookingId: plain._id,
        serviceId: String(plain.serviceOrderId || ''),
        customerId: plain.user?._id || plain.user || plain.customerId,
        providerId: plain.provider?._id || plain.provider || null,
        issuedAt: plain.invoiceIssuedAt || plain.completedAt || new Date(),
        status: refundedPaise > 0 ? 'ADJUSTED' : 'ISSUED',
        currency: plain.currency || 'INR',
        issuer: {
            businessName: process.env.BILLING_BUSINESS_NAME || 'SkillNear',
            supportEmail: process.env.BILLING_SUPPORT_EMAIL || 'support@skillnear.in',
            address: process.env.BILLING_BUSINESS_ADDRESS || 'Lucknow, Uttar Pradesh, India',
            gstin: process.env.BILLING_GSTIN || '',
        },
        customerSnapshot: {
            name: String(plain.customerName || plain.user?.fullName || plain.user?.name || 'Customer'),
            email: String(plain.user?.email || ''),
            address: addressText,
        },
        providerSnapshot: {
            name: String(plain.provider?.fullName || plain.provider?.name || 'SkillNear Partner'),
            professionName: String(plain.assignedProfessionSnapshot?.name || ''),
            professionSlug: String(plain.assignedProfessionSnapshot?.slug || ''),
        },
        categoryName,
        bookingMode: plain.bookingMode === 'HOURLY_PROVIDER' ? 'HOURLY_PROVIDER' : 'FIXED_PRICE',
        serviceDate: plain.date || plain.createdAt || null,
        timeSlot: String(plain.timeSlot || ''),
        serviceLocation: addressText,
        serviceStartedAt: startedAt,
        serviceCompletedAt: completedAt,
        estimatedDurationMinutes: estMin,
        actualDurationMinutes: actMin,
        items,
        subtotalPaise,
        discountPaise,
        platformFeePaise,
        taxPaise,
        taxRate: Number(plain.taxRate || 0),
        feeBreakdown: extractCustomerFeeBreakdown(plain).map((f) => ({
            ruleKey: f.ruleKey,
            label: f.label,
            type: f.type,
            taxInclusion: f.taxInclusion,
            amountPaise: f.amountPaise,
        })),
        totalDuePaise,
        amountPaidPaise,
        outstandingPaise,
        refundedPaise,
        paymentMethod: formatPaymentMethodLabel(plain),
        paymentStatus: payStatus,
        paymentReference: String(plain.paymentReference || ''),
        gatewayOrderId: String(plain.paymentGatewayOrderId || ''),
        gatewayPaymentId: String(plain.paymentGatewayPaymentId || ''),
        gatewayRefundId: String(plain.deletionRefundId || ''),
        hiddenFromActive: Boolean(plain.isDeleted),
        billingNotes: 'Computer-generated invoice. No signature required.',
    };
};

const lookupCatalogLeafInfo = (refItem, serviceDocsById) => {
    const empty = { leafTitle: '', parentTitle: '', isParentNode: false };
    if (!refItem || !(serviceDocsById instanceof Map)) return empty;
    const rawSrv = refItem.serviceGroupId || refItem.service;
    const srvId =
        rawSrv && typeof rawSrv === 'object' ? String(rawSrv._id || '') : String(rawSrv || '');
    const srv = srvId ? serviceDocsById.get(srvId) : null;
    if (!srv) return empty;

    const subId = String(refItem.subServiceId || '').trim();
    const varId = String(refItem.variantId || '').trim();
    const varIdLower = varId.toLowerCase();
    const hasSpecificVar = Boolean(varId && varIdLower !== 'base' && varIdLower !== 'standard');
    const subServices = Array.isArray(srv.subServices) ? srv.subServices : [];

    if (subId && subServices.length > 0) {
        const sub = subServices.find(
            (s) =>
                (s._id && String(s._id) === subId) ||
                String(s.slug || '').toLowerCase() === subId.toLowerCase()
        );
        if (sub) {
            const nestedVars = Array.isArray(sub.variants) ? sub.variants : [];
            if (hasSpecificVar && nestedVars.length > 0) {
                const matchVar = nestedVars.find(
                    (v) =>
                        (v._id && String(v._id) === varId) ||
                        String(v.slug || '').toLowerCase() === varIdLower ||
                        String(v.title || v.name || '').trim().toLowerCase() === varIdLower
                );
                if (matchVar) {
                    return {
                        leafTitle: String(matchVar.title || matchVar.name || '').trim(),
                        parentTitle: String(sub.title || '').trim(),
                        isParentNode: true,
                    };
                }
            }
            if (sub.title) {
                return {
                    leafTitle: String(sub.title).trim(),
                    parentTitle: String(srv.title || '').trim(),
                    isParentNode: nestedVars.length > 0,
                };
            }
        }
    }

    // Fallback: unambiguous exact variantId lookup across nested subServices when subServiceId was omitted
    if (hasSpecificVar && subServices.length > 0) {
        const matches = [];
        for (const sub of subServices) {
            for (const v of Array.isArray(sub.variants) ? sub.variants : []) {
                if (
                    (v._id && String(v._id) === varId) ||
                    String(v.slug || '').toLowerCase() === varIdLower ||
                    String(v.title || v.name || '').trim().toLowerCase() === varIdLower
                ) {
                    matches.push({
                        leafTitle: String(v.title || v.name || '').trim(),
                        parentTitle: String(sub.title || '').trim(),
                        isParentNode: true,
                    });
                }
            }
        }
        if (matches.length === 1) return matches[0];
    }

    const topVars = Array.isArray(srv.variants) ? srv.variants : [];
    if (hasSpecificVar && topVars.length > 0) {
        const matchVar = topVars.find(
            (v) =>
                (v._id && String(v._id) === varId) ||
                String(v.slug || '').toLowerCase() === varIdLower ||
                String(v.title || v.name || '').trim().toLowerCase() === varIdLower
        );
        if (matchVar) {
            return {
                leafTitle: String(matchVar.title || matchVar.name || '').trim(),
                parentTitle: String(srv.title || '').trim(),
                isParentNode: true,
            };
        }
    }

    return empty;
};

const resolveSnapshotItemLeafName = (
    matchedBookingItem,
    invoiceItem,
    serviceDocsById,
    fallback = 'Service'
) => {
    const primaryRef = matchedBookingItem || invoiceItem;
    const catalogInfo =
        lookupCatalogLeafInfo(primaryRef, serviceDocsById).leafTitle
            ? lookupCatalogLeafInfo(primaryRef, serviceDocsById)
            : lookupCatalogLeafInfo(invoiceItem, serviceDocsById);

    const candidateFromBooking = matchedBookingItem
        ? resolveItemLeafName(matchedBookingItem, '')
        : '';
    const srvTitleLower = String(matchedBookingItem?.serviceTitle || '').trim().toLowerCase();
    const subTitleLower = String(matchedBookingItem?.subServiceTitle || '').trim().toLowerCase();
    const varIdLower = String(matchedBookingItem?.variantId || invoiceItem?.variantId || '')
        .trim()
        .toLowerCase();
    const hasSpecificVar = Boolean(varIdLower && varIdLower !== 'base' && varIdLower !== 'standard');
    const candLower = candidateFromBooking.toLowerCase();

    const looksLikeParentOnly =
        !candidateFromBooking ||
        (srvTitleLower && candLower === srvTitleLower) ||
        (hasSpecificVar && subTitleLower && candLower === subTitleLower) ||
        (catalogInfo.isParentNode &&
            catalogInfo.parentTitle &&
            candLower === catalogInfo.parentTitle.toLowerCase());

    const storedLeaf = String(invoiceItem?.leafName || '').trim();
    const storedVariant = String(invoiceItem?.variant || '').trim();
    const storedTitle = String(invoiceItem?.title || '').trim();

    return (
        (!looksLikeParentOnly ? candidateFromBooking : '') ||
        catalogInfo.leafTitle ||
        storedLeaf ||
        storedVariant ||
        candidateFromBooking ||
        storedTitle ||
        fallback
    );
};

/**
 * Non-destructively enriches an invoice plain object with display-only category,
 * thumbnail, and exact leaf-service name metadata resolved from the booking snapshot
 * (and, for older bookings whose snapshot recorded only the parent serviceTitle or
 * subServiceTitle, from the exact referenced Service subService/variant node).
 * Never mutates the stored Invoice record or alters prices, quantities, fees, or totals.
 */
export const enrichInvoiceForDisplay = (
    invoiceDoc,
    bookingDoc = null,
    serviceDocsById = new Map()
) => {
    if (!invoiceDoc) return null;
    const inv = typeof invoiceDoc.toObject === 'function' ? invoiceDoc.toObject() : { ...invoiceDoc };
    const booking =
        bookingDoc && typeof bookingDoc.toObject === 'function'
            ? bookingDoc.toObject()
            : bookingDoc || null;

    const categoryObj =
        booking?.service?.categoryId && typeof booking.service.categoryId === 'object'
            ? booking.service.categoryId
            : null;
    const fallbackCategory = String(
        inv.categoryName ||
            categoryObj?.name ||
            booking?.service?.category ||
            booking?.serviceTitleSnapshot ||
            ''
    ).trim();
    const fallbackImage = '';

    const invoiceItems = Array.isArray(inv.items) ? inv.items : [];
    const bookingItems = Array.isArray(booking?.items) ? booking.items : [];
    const byServiceItemId = new Map();
    for (const bi of bookingItems) {
        const sid = String(bi?.serviceItemId || '').trim().toUpperCase();
        if (sid) byServiceItemId.set(sid, bi);
    }

    const enrichedItems = invoiceItems.map((it, idx) => {
        const sid = String(it?.serviceItemId || '').trim().toUpperCase();
        const matchedBookingItem =
            (sid && byServiceItemId.get(sid)) ||
            (bookingItems.length === invoiceItems.length ? bookingItems[idx] : null);

        const resolvedLeaf = resolveSnapshotItemLeafName(
            matchedBookingItem,
            it,
            serviceDocsById,
            fallbackCategory || 'Service'
        );

        const resolvedCategory = String(
            it?.category || resolveItemCategory(matchedBookingItem, booking, fallbackCategory)
        ).trim();
        const resolvedImage = String(
            matchedBookingItem?.secondaryImage ||
                matchedBookingItem?.image ||
                it?.secondaryImage ||
                it?.image ||
                it?.serviceImage ||
                fallbackImage
        ).trim();

        return {
            ...it,
            category: resolvedCategory,
            serviceImage: resolvedImage,
            leafName: resolvedLeaf,
            title: resolvedLeaf,
        };
    });

    const enrichedFeeBreakdown =
        Array.isArray(inv.feeBreakdown) && inv.feeBreakdown.length > 0
            ? inv.feeBreakdown
            : booking
            ? extractCustomerFeeBreakdown(booking).map((f) => ({
                  ruleKey: f.ruleKey,
                  label: f.label,
                  type: f.type,
                  taxInclusion: f.taxInclusion,
                  amountPaise: f.amountPaise,
              }))
            : [];

    return {
        ...inv,
        categoryName: inv.categoryName || fallbackCategory,
        items: enrichedItems,
        feeBreakdown: enrichedFeeBreakdown,
    };
};

/**
 * Idempotently issues one immutable primary Invoice per eligible booking.
 * Repeated calls return the existing Invoice record without regenerating IDs or totals.
 */
export const issueInvoiceForBooking = async (
    bookingOrId,
    models = { BookingModel: Booking, InvoiceModel: Invoice, CounterModel: Counter, ServiceModel: Service }
) => {
    const {
        BookingModel = Booking,
        InvoiceModel = Invoice,
        CounterModel = Counter,
        ServiceModel = BookingModel === Booking ? Service : null,
    } = models;

    let booking =
        typeof bookingOrId === 'object' && bookingOrId?._id
            ? bookingOrId
            : await BookingModel.findById(bookingOrId)
                  .populate('user', 'name fullName email')
                  .populate('provider', 'name fullName')
                  .populate({
                      path: 'service',
                      select: 'title category categoryId',
                      populate: { path: 'categoryId', select: 'name' },
                  });

    if (!booking) return null;

    // Ensure unique Service ID exists first (never overwrites existing ID)
    await ensureBookingIdsBackfilled(booking, BookingModel);

    // Return existing issued invoice (idempotent)
    const existing = await InvoiceModel.findOne({ bookingId: booking._id });
    if (existing) {
        if (!booking.invoiceIssued || !booking.invoiceId || booking.invoiceNumber !== existing.invoiceNumber) {
            await BookingModel.updateOne(
                { _id: booking._id },
                {
                    $set: {
                        invoiceId: existing._id,
                        invoiceNumber: existing.invoiceNumber,
                        invoiceIssued: true,
                        invoiceIssuedAt: existing.issuedAt,
                    },
                }
            );
        }
        return existing;
    }

    if (!isBookingEligibleForInvoice(booking)) {
        return null;
    }

    // Populate display names if caller passed an unpopulated booking doc
    if (booking.populate && (!booking.user?.name && !booking.customerName)) {
        await booking.populate('user', 'name fullName email');
    }
    if (booking.populate && !booking.provider?.name) {
        await booking.populate('provider', 'name fullName');
    }
    if (booking.populate && booking.service && typeof booking.service !== 'object') {
        await booking.populate({
            path: 'service',
            select: 'title category categoryId',
            populate: { path: 'categoryId', select: 'name' },
        });
    }

    // Preserve any pre-existing historical invoiceNumber; otherwise allocate sequential INV-YYYY-000001
    let invoiceNumber = String(booking.invoiceNumber || '').trim().toUpperCase();
    if (!invoiceNumber) {
        const year = getIstYear(booking.completedAt || booking.createdAt || Date.now());
        invoiceNumber = await allocateSequentialInvoiceNumber(CounterModel, year);
    }

    let serviceDocsById = new Map();
    const srvIds = Array.from(
        new Set(
            [
                booking?.service?._id || booking?.service,
                ...(Array.isArray(booking?.items)
                    ? booking.items.flatMap((it) => [it?.serviceGroupId, it?.service?._id || it?.service])
                    : []),
            ]
                .map((id) => String(id || '').trim())
                .filter((id) => /^[a-f0-9]{24}$/i.test(id))
        )
    );
    if (srvIds.length > 0 && ServiceModel && typeof ServiceModel.find === 'function') {
        const docs = await ServiceModel.find({ _id: { $in: srvIds } })
            .select('_id title subServices variants')
            .lean()
            .catch(() => []);
        serviceDocsById = new Map(docs.map((d) => [String(d._id), d]));
    }

    const snapshot = buildInvoiceSnapshotFromBooking(booking, invoiceNumber, serviceDocsById);

    try {
        const created = await InvoiceModel.create(snapshot);
        await BookingModel.updateOne(
            { _id: booking._id },
            {
                $set: {
                    invoiceId: created._id,
                    invoiceNumber: created.invoiceNumber,
                    invoiceIssued: true,
                    invoiceIssuedAt: created.issuedAt,
                },
            }
        );
        return created;
    } catch (err) {
        // Concurrent issuance race: return the winning invoice record cleanly
        if (err?.code === 11000) {
            const winner = await InvoiceModel.findOne({ bookingId: booking._id });
            if (winner) return winner;
            // Rare legacy invoiceNumber collision: allocate a fresh sequential number once
            const year = getIstYear();
            const freshNo = await allocateSequentialInvoiceNumber(CounterModel, year);
            const retried = await InvoiceModel.create({ ...snapshot, invoiceNumber: freshNo });
            await BookingModel.updateOne(
                { _id: booking._id },
                {
                    $set: {
                        invoiceId: retried._id,
                        invoiceNumber: retried.invoiceNumber,
                        invoiceIssued: true,
                        invoiceIssuedAt: retried.issuedAt,
                    },
                }
            );
            return retried;
        }
        throw err;
    }
};
