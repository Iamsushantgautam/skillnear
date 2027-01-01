import crypto from 'node:crypto';
import BookingMatchTrace from '../models/BookingMatchTrace.js';
import { resolveItemLeafName } from '../utils/itemName.js';
import User from '../models/User.js';
import { isValidLatLng } from '../utils/bookingEligibility.js';

export const ADMIN_MATCH_MONITOR_ROOM = 'admin:match-monitor';

const MAX_AUDIT_EVENTS = 100;
const adminSseClients = new Set();

const makeEventId = () => `evt_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;

const pushAuditEvent = (trace, type, providerId = '', note = '') => {
    const list = Array.isArray(trace.events) ? trace.events : [];
    list.push({
        eventId: makeEventId(),
        type,
        providerId: String(providerId || ''),
        at: new Date(),
        note: String(note || '').slice(0, 240),
    });
    if (list.length > MAX_AUDIT_EVENTS) {
        trace.events = list.slice(list.length - MAX_AUDIT_EVENTS);
    } else {
        trace.events = list;
    }
    return list[list.length - 1];
};

const toPlain = (doc) => (doc && typeof doc.toObject === 'function' ? doc.toObject() : doc ? { ...doc } : null);

/**
 * Registers an authenticated admin SSE response stream.
 * Never call without `protect` + `admin` middleware verification.
 */
export const registerAdminSseClient = (res) => {
    adminSseClients.add(res);
    return () => {
        adminSseClients.delete(res);
    };
};

const writeSseEvent = (res, eventName, data) => {
    try {
        res.write(`event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`);
    } catch {
        adminSseClients.delete(res);
    }
};

/**
 * Serializes a BookingMatchTrace for authorized admin monitor APIs & events.
 * IMPORTANT: When `matchStatus === 'ACCEPTED'` and `!includeDiagnostics`, the full
 * `offers[]` array and `excludedCandidates[]` are intentionally stripped so the
 * completed normal UI displays ONLY the accepted provider summary and unique count.
 */
export const serializeTraceForAdmin = (traceDoc, { includeDiagnostics = false } = {}) => {
    const trace = toPlain(traceDoc);
    if (!trace) return null;

    const offers = Array.isArray(trace.offers) ? trace.offers : [];
    const excluded = Array.isArray(trace.excludedCandidates) ? trace.excludedCandidates : [];
    const uniqueIds = Array.isArray(trace.distinctOfferedProviderIds)
        ? trace.distinctOfferedProviderIds
        : [];
    const uniqueCount = Math.max(Number(trace.totalUniqueOffers || 0), uniqueIds.length);
    const isAccepted = trace.matchStatus === 'ACCEPTED';

    const base = {
        _id: String(trace._id || ''),
        bookingId: trace.bookingId ? String(trace.bookingId) : '',
        serviceOrderId: String(trace.serviceOrderId || ''),
        customerId: trace.customerId ? String(trace.customerId) : '',
        customerLabel: String(trace.customerLabel || 'Customer'),
        categoryName: String(trace.categoryName || 'Service'),
        itemsSummary: Array.isArray(trace.itemsSummary) ? trace.itemsSummary : [],
        bookingMode: String(trace.bookingMode || 'FIXED_PRICE'),
        locality: String(trace.locality || ''),
        city: String(trace.city || 'Lucknow'),
        pincode: String(trace.pincode || ''),
        customerLocation: trace.customerLocation || { lat: null, lng: null, source: 'UNAVAILABLE' },
        searchRadiusKm: Number(trace.searchRadiusKm || 15),
        retryCount: Number(trace.retryCount || 0),
        matchStatus: String(trace.matchStatus || 'SEARCHING'),
        startedAt: trace.startedAt ? new Date(trace.startedAt).toISOString() : null,
        expiresAt: trace.expiresAt ? new Date(trace.expiresAt).toISOString() : null,
        acceptedAt: trace.acceptedAt ? new Date(trace.acceptedAt).toISOString() : null,
        closedAt: trace.closedAt ? new Date(trace.closedAt).toISOString() : null,
        updatedAt: trace.updatedAt ? new Date(trace.updatedAt).toISOString() : null,
        totalUniqueOffers: uniqueCount,
        excludedCount: excluded.length,
        hasVirtualDemoCoords: offers.some((o) => o.coordinateSource === 'DEMO_VIRTUAL'),
        acceptedSummary: trace.acceptedSummary
            ? {
                  providerId: String(trace.acceptedSummary.providerId || ''),
                  providerName: String(trace.acceptedSummary.providerName || ''),
                  distanceKm:
                      trace.acceptedSummary.distanceKm !== null &&
                      trace.acceptedSummary.distanceKm !== undefined
                          ? Number(trace.acceptedSummary.distanceKm)
                          : null,
                  acceptedAt: trace.acceptedSummary.acceptedAt
                      ? new Date(trace.acceptedSummary.acceptedAt).toISOString()
                      : null,
                  uniqueProvidersOffered: Number(
                      trace.acceptedSummary.uniqueProvidersOffered ?? uniqueCount
                  ),
                  searchRadiusKm: Number(
                      trace.acceptedSummary.searchRadiusKm ?? trace.searchRadiusKm ?? 15
                  ),
              }
            : null,
    };

    if (!isAccepted || includeDiagnostics) {
        base.offers = offers.map((o) => ({
            providerId: String(o.providerId || ''),
            providerName: String(o.providerName || 'Provider'),
            categoryName: String(o.categoryName || ''),
            locality: String(o.locality || ''),
            pincode: String(o.pincode || ''),
            distanceKm:
                o.distanceKm !== null && o.distanceKm !== undefined ? Number(o.distanceKm) : null,
            coordinates: o.coordinates || { lat: null, lng: null },
            coordinateSource: String(o.coordinateSource || 'UNAVAILABLE'),
            status: String(o.status || 'ELIGIBLE'),
            offerCreatedAt: o.offerCreatedAt ? new Date(o.offerCreatedAt).toISOString() : null,
            sentAt: o.sentAt ? new Date(o.sentAt).toISOString() : null,
            acknowledgedAt: o.acknowledgedAt ? new Date(o.acknowledgedAt).toISOString() : null,
            declinedAt: o.declinedAt ? new Date(o.declinedAt).toISOString() : null,
            acceptedAt: o.acceptedAt ? new Date(o.acceptedAt).toISOString() : null,
            closedAt: o.closedAt ? new Date(o.closedAt).toISOString() : null,
            attempts: Number(o.attempts || 1),
        }));
    }

    if (includeDiagnostics) {
        base.excludedCandidates = excluded;
        base.events = Array.isArray(trace.events)
            ? trace.events.map((e) => ({
                  eventId: e.eventId,
                  type: e.type,
                  providerId: e.providerId || '',
                  at: e.at ? new Date(e.at).toISOString() : null,
                  note: e.note || '',
              }))
            : [];
    }

    return base;
};

/**
 * Publishes an admin-only match monitor update to BOTH:
 * 1) JWT-verified Socket.IO admin room (`admin:match-monitor`)
 * 2) Authenticated admin SSE streams (`adminSseClients`)
 * Never broadcasts globally.
 */
export const emitAdminMatchUpdate = (io, traceDoc) => {
    const payload = serializeTraceForAdmin(traceDoc, { includeDiagnostics: false });
    if (!payload) return null;
    if (io) {
        io.to(ADMIN_MATCH_MONITOR_ROOM).emit('matchMonitorUpdate', payload);
    }
    for (const res of adminSseClients) {
        writeSseEvent(res, 'matchMonitorUpdate', payload);
    }
    return payload;
};

/**
 * Pure merge helper used by upsertBookingMatchTrace and unit tests.
 * Deduplicates offers by `providerId` so retries/reconnects never inflate `totalUniqueOffers`.
 */
export const mergeOffersForTrace = ({
    existingOffers = [],
    existingDistinctIds = [],
    matchedProviders = [],
    notifiedProviderIds = [],
    now = new Date(),
}) => {
    const offerMap = new Map();
    for (const o of existingOffers) {
        const plain = toPlain(o);
        if (plain?.providerId) {
            offerMap.set(String(plain.providerId), plain);
        }
    }

    const distinctSet = new Set(existingDistinctIds.map((id) => String(id)));
    const notifiedSet = new Set(notifiedProviderIds.map((id) => String(id)));

    const matchedById = new Map();
    for (const mp of matchedProviders) {
        if (mp?.providerId) matchedById.set(String(mp.providerId), mp);
    }

    for (const pid of new Set([...matchedById.keys(), ...notifiedSet])) {
        const mp = matchedById.get(pid);
        const isOffered = notifiedSet.has(pid);
        const prev = offerMap.get(pid);

        if (prev) {
            // Preserve prior RECEIVED/DECLINED/ACCEPTED status unless re-offering an expired/closed entry
            const nextStatus =
                isOffered && ['ELIGIBLE', 'EXPIRED', 'CLOSED'].includes(prev.status)
                    ? 'OFFER_CREATED'
                    : prev.status;
            offerMap.set(pid, {
                ...prev,
                providerName: mp?.providerName || prev.providerName || 'Provider',
                categoryName: mp?.categoryName || prev.categoryName || '',
                locality: mp?.locality || prev.locality || '',
                pincode: mp?.pincode || prev.pincode || '',
                distanceKm:
                    mp?.distanceKm !== undefined && mp?.distanceKm !== null
                        ? mp.distanceKm
                        : prev.distanceKm,
                coordinates:
                    mp?.coordinates && isValidLatLng(mp.coordinates.lat, mp.coordinates.lng)
                        ? mp.coordinates
                        : prev.coordinates || { lat: null, lng: null },
                coordinateSource: mp?.coordinateSource || prev.coordinateSource || 'UNAVAILABLE',
                status: nextStatus,
                offerCreatedAt: isOffered ? prev.offerCreatedAt || now : prev.offerCreatedAt,
                attempts: isOffered ? Number(prev.attempts || 1) + 1 : Number(prev.attempts || 1),
            });
        } else {
            offerMap.set(pid, {
                providerId: pid,
                providerName: mp?.providerName || 'Provider',
                categoryName: mp?.categoryName || '',
                locality: mp?.locality || '',
                pincode: mp?.pincode || '',
                distanceKm: mp?.distanceKm ?? null,
                coordinates:
                    mp?.coordinates && isValidLatLng(mp.coordinates.lat, mp.coordinates.lng)
                        ? mp.coordinates
                        : { lat: null, lng: null },
                coordinateSource: mp?.coordinateSource || 'UNAVAILABLE',
                status: isOffered ? 'OFFER_CREATED' : 'ELIGIBLE',
                offerCreatedAt: isOffered ? now : null,
                sentAt: null,
                acknowledgedAt: null,
                declinedAt: null,
                acceptedAt: null,
                closedAt: null,
                attempts: 1,
                lastEventId: '',
            });
        }

        if (isOffered) {
            distinctSet.add(pid);
        }
    }

    const distinctOfferedProviderIds = Array.from(distinctSet);
    return {
        offers: Array.from(offerMap.values()),
        distinctOfferedProviderIds,
        totalUniqueOffers: distinctOfferedProviderIds.length,
    };
};

/**
 * Creates or updates a BookingMatchTrace on booking creation or retry.
 */
export const upsertBookingMatchTrace = async ({
    booking = null,
    customerId = null,
    customerLabel = 'Customer',
    categoryName = 'Service',
    items = [],
    address = {},
    bookingMode = 'FIXED_PRICE',
    matchResult = {},
    notifiedProviderIds = [],
    radiusKm = 15,
    isRetry = false,
    io = null,
}) => {
    try {
        const now = new Date();
        const hasCoords = isValidLatLng(address?.lat, address?.lng);
        const customerLocation = hasCoords
            ? { lat: Number(address.lat), lng: Number(address.lng), source: 'SELECTED_ADDRESS' }
            : { lat: null, lng: null, source: 'UNAVAILABLE' };

        const itemsSummary = (Array.isArray(items) ? items : []).map((item) => ({
            title: resolveItemLeafName(item, String(item?.serviceTitle || item?.title || 'Service').trim()),
            variantName: '',
            quantity: Math.max(1, Number(item?.quantity || 1)),
        }));

        const offeredIds = (Array.isArray(notifiedProviderIds) ? notifiedProviderIds : []).map(String);
        const nextMatchStatus = offeredIds.length > 0 ? 'SEARCHING' : 'NO_PROVIDER_AVAILABLE';

        const bookingObjId = booking?._id || null;
        let trace = bookingObjId
            ? await BookingMatchTrace.findOne({ bookingId: bookingObjId })
            : null;

        const merged = mergeOffersForTrace({
            existingOffers: trace?.offers || [],
            existingDistinctIds: trace?.distinctOfferedProviderIds || [],
            matchedProviders: matchResult?.matchedProviders || [],
            notifiedProviderIds: offeredIds,
            now,
        });

        const excludedCandidates = Array.isArray(matchResult?.excludedCandidates)
            ? matchResult.excludedCandidates.slice(0, 100)
            : [];

        if (!trace) {
            trace = new BookingMatchTrace({
                bookingId: bookingObjId,
                serviceOrderId: String(booking?.serviceOrderId || ''),
                customerId: customerId || booking?.user || null,
                customerLabel: String(customerLabel || 'Customer').trim() || 'Customer',
                categoryName: String(categoryName || 'Service').trim() || 'Service',
                itemsSummary,
                bookingMode: String(bookingMode || 'FIXED_PRICE'),
                locality: String(address?.locality || '').trim(),
                city: String(address?.city || 'Lucknow').trim() || 'Lucknow',
                pincode: String(address?.pincode || address?.zipCode || '').trim(),
                customerLocation,
                searchRadiusKm: Number(radiusKm || 15),
                retryCount: 0,
                matchStatus: nextMatchStatus,
                startedAt: booking?.createdAt ? new Date(booking.createdAt) : now,
                expiresAt: booking?.searchExpiresAt ? new Date(booking.searchExpiresAt) : null,
                closedAt: nextMatchStatus === 'NO_PROVIDER_AVAILABLE' ? now : null,
                distinctOfferedProviderIds: merged.distinctOfferedProviderIds,
                totalUniqueOffers: merged.totalUniqueOffers,
                offers: merged.offers,
                excludedCandidates,
            });
            pushAuditEvent(
                trace,
                nextMatchStatus === 'SEARCHING' ? 'SEARCH_STARTED' : 'NO_PROVIDER_AVAILABLE',
                '',
                `Matched ${merged.totalUniqueOffers} unique provider(s) within ${radiusKm} km`
            );
        } else {
            trace.serviceOrderId = String(booking?.serviceOrderId || trace.serviceOrderId || '');
            trace.searchRadiusKm = Number(radiusKm || trace.searchRadiusKm || 15);
            trace.retryCount = isRetry ? Number(trace.retryCount || 0) + 1 : Number(trace.retryCount || 0);
            trace.matchStatus = nextMatchStatus;
            trace.expiresAt = booking?.searchExpiresAt ? new Date(booking.searchExpiresAt) : trace.expiresAt;
            trace.closedAt = nextMatchStatus === 'NO_PROVIDER_AVAILABLE' ? now : null;
            trace.distinctOfferedProviderIds = merged.distinctOfferedProviderIds;
            trace.totalUniqueOffers = merged.totalUniqueOffers;
            trace.offers = merged.offers;
            trace.excludedCandidates = excludedCandidates;
            pushAuditEvent(
                trace,
                isRetry ? 'SEARCH_RETRIED' : 'SEARCH_UPDATED',
                '',
                `${offeredIds.length} provider(s) evaluated (${merged.totalUniqueOffers} unique total) within ${radiusKm} km`
            );
        }

        // Only persist traces tied to an actual booking (no orphan null-booking rows piling up unless desired)
        if (bookingObjId) {
            await trace.save();
        }
        emitAdminMatchUpdate(io, trace);
        return trace;
    } catch (err) {
        console.error('upsertBookingMatchTrace error:', err.message);
        return null;
    }
};

/**
 * Marks targeted offers as SENT once server emit/push dispatch completes.
 * NEVER sets RECEIVED — receipt requires an authenticated provider client acknowledgment.
 */
export const markOffersSent = async ({ bookingId, providerIds = [], eventId = '', io = null }) => {
    try {
        if (!bookingId || !Array.isArray(providerIds) || providerIds.length === 0) return null;
        const trace = await BookingMatchTrace.findOne({ bookingId });
        if (!trace) return null;

        const now = new Date();
        const idSet = new Set(providerIds.map(String));
        let changed = false;

        for (const offer of trace.offers) {
            if (!idSet.has(String(offer.providerId))) continue;
            if (offer.status === 'OFFER_CREATED' || offer.status === 'ELIGIBLE') {
                offer.status = 'SENT';
                offer.sentAt = offer.sentAt || now;
                if (eventId) offer.lastEventId = String(eventId);
                changed = true;
            }
        }

        if (changed) {
            pushAuditEvent(trace, 'OFFERS_SENT', '', `Dispatched to ${idSet.size} provider room(s)`);
            await trace.save();
            emitAdminMatchUpdate(io, trace);
        }
        return trace;
    } catch (err) {
        console.error('markOffersSent error:', err.message);
        return null;
    }
};

/**
 * Records genuine receipt acknowledgment ONLY when an authenticated eligible provider
 * client confirms it received the pending request. Idempotent across reconnects.
 */
export const acknowledgeOfferReceipt = async ({
    bookingId,
    providerId,
    eventId = '',
    io = null,
}) => {
    if (!bookingId || !providerId) return { acknowledged: false, reason: 'MISSING_INPUT' };
    try {
        const trace = await BookingMatchTrace.findOne({ bookingId });
        if (!trace) return { acknowledged: false, reason: 'TRACE_NOT_FOUND' };
        if (trace.matchStatus !== 'SEARCHING') {
            return { acknowledged: false, reason: 'NOT_SEARCHING', matchStatus: trace.matchStatus };
        }

        const pid = String(providerId);
        const offer = trace.offers.find((o) => String(o.providerId) === pid);
        if (!offer) return { acknowledged: false, reason: 'OFFER_NOT_FOUND' };

        if (offer.status === 'RECEIVED') {
            return { acknowledged: true, alreadyAcknowledged: true, trace };
        }
        if (!['ELIGIBLE', 'OFFER_CREATED', 'SENT'].includes(offer.status)) {
            return { acknowledged: false, reason: `STATUS_${offer.status}` };
        }

        const now = new Date();
        offer.status = 'RECEIVED';
        offer.acknowledgedAt = offer.acknowledgedAt || now;
        if (!offer.sentAt) offer.sentAt = now;
        if (eventId) offer.lastEventId = String(eventId);
        pushAuditEvent(trace, 'PROVIDER_ACKNOWLEDGED', pid, 'Provider client acknowledged receipt');
        await trace.save();
        emitAdminMatchUpdate(io, trace);
        return { acknowledged: true, alreadyAcknowledged: false, trace };
    } catch (err) {
        console.error('acknowledgeOfferReceipt error:', err.message);
        return { acknowledged: false, reason: 'ERROR' };
    }
};

export const markOfferDeclined = async ({
    bookingId,
    providerId,
    remainingOffers = null,
    io = null,
}) => {
    try {
        if (!bookingId || !providerId) return null;
        const trace = await BookingMatchTrace.findOne({ bookingId });
        if (!trace) return null;

        const now = new Date();
        const pid = String(providerId);
        const offer = trace.offers.find((o) => String(o.providerId) === pid);
        if (offer && offer.status !== 'ACCEPTED' && offer.status !== 'DECLINED') {
            offer.status = 'DECLINED';
            offer.declinedAt = now;
        }
        if (remainingOffers === 0 && trace.matchStatus === 'SEARCHING') {
            trace.matchStatus = 'NO_PROVIDER_AVAILABLE';
            trace.closedAt = now;
        }
        pushAuditEvent(trace, 'PROVIDER_DECLINED', pid, 'Provider declined request');
        await trace.save();
        emitAdminMatchUpdate(io, trace);
        return trace;
    } catch (err) {
        console.error('markOfferDeclined error:', err.message);
        return null;
    }
};

/**
 * Transitions the trace to ACCEPTED, closes all remaining open offers,
 * and persists the immutable compact acceptedSummary (distance snapshot + unique count).
 */
export const finalizeTraceAccepted = async ({
    bookingId,
    providerId,
    providerName = 'Provider',
    acceptedAt = new Date(),
    io = null,
}) => {
    try {
        if (!bookingId || !providerId) return null;
        const trace = await BookingMatchTrace.findOne({ bookingId });
        if (!trace) return null;

        const pid = String(providerId);
        let winnerOffer = trace.offers.find((o) => String(o.providerId) === pid);
        if (!winnerOffer) {
            trace.offers.push({
                providerId: pid,
                providerName: String(providerName || 'Provider'),
                status: 'ACCEPTED',
                acceptedAt,
                offerCreatedAt: acceptedAt,
                attempts: 1,
            });
            winnerOffer = trace.offers[trace.offers.length - 1];
            if (!trace.distinctOfferedProviderIds.includes(pid)) {
                trace.distinctOfferedProviderIds.push(pid);
            }
        } else {
            winnerOffer.status = 'ACCEPTED';
            winnerOffer.acceptedAt = acceptedAt;
            if (providerName) winnerOffer.providerName = String(providerName);
        }

        for (const o of trace.offers) {
            if (String(o.providerId) === pid) continue;
            if (['ELIGIBLE', 'OFFER_CREATED', 'SENT', 'RECEIVED'].includes(o.status)) {
                o.status = 'CLOSED';
                o.closedAt = acceptedAt;
            }
        }

        trace.totalUniqueOffers = Math.max(
            Number(trace.totalUniqueOffers || 0),
            trace.distinctOfferedProviderIds.length
        );
        trace.matchStatus = 'ACCEPTED';
        trace.acceptedAt = acceptedAt;
        trace.closedAt = acceptedAt;
        trace.acceptedSummary = {
            providerId: pid,
            providerName: String(winnerOffer.providerName || providerName || 'Provider'),
            distanceKm:
                winnerOffer.distanceKm !== undefined && winnerOffer.distanceKm !== null
                    ? Number(winnerOffer.distanceKm)
                    : null,
            acceptedAt,
            uniqueProvidersOffered: trace.totalUniqueOffers,
            searchRadiusKm: Number(trace.searchRadiusKm || 15),
        };

        pushAuditEvent(trace, 'PROVIDER_ACCEPTED', pid, 'Booking atomically assigned');
        await trace.save();
        emitAdminMatchUpdate(io, trace);
        return trace;
    } catch (err) {
        console.error('finalizeTraceAccepted error:', err.message);
        return null;
    }
};

export const finalizeTraceClosed = async ({
    bookingId,
    status = 'CANCELLED',
    note = '',
    io = null,
}) => {
    try {
        if (!bookingId) return null;
        const allowed = new Set(['CANCELLED', 'EXPIRED', 'NO_PROVIDER_AVAILABLE']);
        const finalStatus = allowed.has(status) ? status : 'CANCELLED';
        const trace = await BookingMatchTrace.findOne({ bookingId });
        if (!trace || trace.matchStatus === 'ACCEPTED') return trace;

        const now = new Date();
        trace.matchStatus = finalStatus;
        trace.closedAt = now;
        for (const o of trace.offers) {
            if (['ELIGIBLE', 'OFFER_CREATED', 'SENT', 'RECEIVED'].includes(o.status)) {
                o.status = finalStatus === 'EXPIRED' ? 'EXPIRED' : 'CLOSED';
                o.closedAt = now;
            }
        }
        pushAuditEvent(trace, finalStatus, '', note || `Trace marked ${finalStatus}`);
        await trace.save();
        emitAdminMatchUpdate(io, trace);
        return trace;
    } catch (err) {
        console.error('finalizeTraceClosed error:', err.message);
        return null;
    }
};

export const reconcileExpiredTraces = async (io = null) => {
    const now = new Date();
    const expired = await BookingMatchTrace.find({
        matchStatus: 'SEARCHING',
        expiresAt: { $ne: null, $lte: now },
    });
    for (const trace of expired) {
        trace.matchStatus = 'EXPIRED';
        trace.closedAt = now;
        for (const o of trace.offers) {
            if (['ELIGIBLE', 'OFFER_CREATED', 'SENT', 'RECEIVED'].includes(o.status)) {
                o.status = 'EXPIRED';
                o.closedAt = now;
            }
        }
        pushAuditEvent(trace, 'EXPIRED', '', 'Search window elapsed without acceptance');
        await trace.save();
        emitAdminMatchUpdate(io, trace);
    }
    return expired.length;
};

/**
 * Helper to fetch Customer display label safely (name/account identifier).
 */
export const getCustomerMonitorLabel = async (userId, fallbackName = '') => {
    if (fallbackName && String(fallbackName).trim()) return String(fallbackName).trim();
    if (!userId) return 'Customer';
    try {
        const u = await User.findById(userId).select('name fullName username').lean();
        return String(u?.fullName || u?.name || u?.username || 'Customer').trim();
    } catch {
        return 'Customer';
    }
};
