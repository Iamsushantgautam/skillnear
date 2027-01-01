import Booking from '../models/Booking.js';
import BookingMatchTrace from '../models/BookingMatchTrace.js';
import SearchTimeoutConfig from '../models/SearchTimeoutConfig.js';
import { dispatchNotification } from './pushNotificationService.js';
import { revokeBookingChatAccess } from './streamChatService.js';
import {
    finalizeTraceClosed,
    markOffersSent,
    emitAdminMatchUpdate,
} from './matchMonitorService.js';
import {
    findEligibleProvidersWithDiagnostics,
    hydrateServicesForItems,
} from './providerMatchingService.js';
import {
    cleanupStaleBookingRequestNotifications,
    emitProviderBadgeCounts,
} from './offerExpiryService.js';

export const DEFAULT_SEARCH_TIMEOUT_CONFIG = Object.freeze({
    defaultSearchDurationSeconds: 180,
    extensionDurationSeconds: 120,
    maxExtensions: 2,
    customerDecisionTimeoutSeconds: 60,
});

export const SEARCH_CONFIG_LIMITS = Object.freeze({
    defaultSearchDurationSeconds: Object.freeze({ min: 30, max: 3600 }),
    extensionDurationSeconds: Object.freeze({ min: 30, max: 1800 }),
    maxExtensions: Object.freeze({ min: 0, max: 10 }),
    customerDecisionTimeoutSeconds: Object.freeze({ min: 15, max: 600 }),
});

const CONFIG_CACHE_TTL_MS = 15 * 1000;
let cachedConfig = null;
let cachedConfigAt = 0;
let isTimeoutSweepRunning = false;

export const invalidateSearchTimeoutConfigCache = () => {
    cachedConfig = null;
    cachedConfigAt = 0;
};

/**
 * Validates and normalizes admin-supplied search timeout settings.
 */
export function sanitizeSearchTimeoutConfig(input = {}, base = DEFAULT_SEARCH_TIMEOUT_CONFIG) {
    const errors = {};
    const next = {
        defaultSearchDurationSeconds: Number(base.defaultSearchDurationSeconds),
        extensionDurationSeconds: Number(base.extensionDurationSeconds),
        maxExtensions: Number(base.maxExtensions),
        customerDecisionTimeoutSeconds: Number(base.customerDecisionTimeoutSeconds),
    };

    for (const [field, bounds] of Object.entries(SEARCH_CONFIG_LIMITS)) {
        if (input[field] === undefined || input[field] === null || input[field] === '') continue;
        const num = Number(input[field]);
        if (!Number.isFinite(num) || !Number.isInteger(num)) {
            errors[field] = `Must be a whole number between ${bounds.min} and ${bounds.max}.`;
            continue;
        }
        if (num < bounds.min || num > bounds.max) {
            errors[field] = `Must be between ${bounds.min} and ${bounds.max}.`;
            continue;
        }
        next[field] = num;
    }

    return {
        ok: Object.keys(errors).length === 0,
        value: next,
        errors,
    };
}

/**
 * Reads the global search timeout configuration (cached briefly in memory).
 */
export async function getSearchTimeoutConfig({ forceFresh = false } = {}) {
    const now = Date.now();
    if (!forceFresh && cachedConfig && now - cachedConfigAt < CONFIG_CACHE_TTL_MS) {
        return cachedConfig;
    }

    try {
        const doc = await SearchTimeoutConfig.findById('global').lean();
        if (doc) {
            const { value } = sanitizeSearchTimeoutConfig(doc, DEFAULT_SEARCH_TIMEOUT_CONFIG);
            cachedConfig = {
                ...value,
                updatedAt: doc.updatedAt ? new Date(doc.updatedAt).toISOString() : null,
            };
        } else {
            cachedConfig = { ...DEFAULT_SEARCH_TIMEOUT_CONFIG, updatedAt: null };
        }
    } catch {
        cachedConfig = { ...DEFAULT_SEARCH_TIMEOUT_CONFIG, updatedAt: null };
    }
    cachedConfigAt = now;
    return cachedConfig;
}

/**
 * Persists global admin search timeout configuration and invalidates cache.
 */
export async function updateSearchTimeoutConfig(input = {}, adminUserId = null) {
    const current = await getSearchTimeoutConfig({ forceFresh: true });
    const parsed = sanitizeSearchTimeoutConfig(input, current);
    if (!parsed.ok) return parsed;

    const updated = await SearchTimeoutConfig.findOneAndUpdate(
        { _id: 'global' },
        {
            $set: {
                ...parsed.value,
                ...(adminUserId ? { updatedBy: adminUserId } : {}),
            },
        },
        { upsert: true, new: true }
    ).lean();

    invalidateSearchTimeoutConfigCache();
    cachedConfig = {
        ...parsed.value,
        updatedAt: updated?.updatedAt ? new Date(updated.updatedAt).toISOString() : new Date().toISOString(),
    };
    cachedConfigAt = Date.now();

    return { ok: true, value: cachedConfig, errors: {} };
}

/**
 * Generates initial search timer fields persisted on a new fixed-price booking.
 */
export function buildInitialSearchFields(config = DEFAULT_SEARCH_TIMEOUT_CONFIG, now = new Date()) {
    const durationSec = Number(
        config?.defaultSearchDurationSeconds ?? DEFAULT_SEARCH_TIMEOUT_CONFIG.defaultSearchDurationSeconds
    );
    const extSec = Number(
        config?.extensionDurationSeconds ?? DEFAULT_SEARCH_TIMEOUT_CONFIG.extensionDurationSeconds
    );
    const maxExt = Number(
        config?.maxExtensions ?? DEFAULT_SEARCH_TIMEOUT_CONFIG.maxExtensions
    );
    const decisionSec = Number(
        config?.customerDecisionTimeoutSeconds ?? DEFAULT_SEARCH_TIMEOUT_CONFIG.customerDecisionTimeoutSeconds
    );

    return {
        searchPhase: 'SEARCHING',
        searchDurationSeconds: durationSec,
        searchExtensionDurationSeconds: extSec,
        searchExtensionsUsed: 0,
        searchMaxExtensions: maxExt,
        searchDecisionTimeoutSeconds: decisionSec,
        searchExpiresAt: new Date(now.getTime() + durationSec * 1000),
        searchDecisionExpiresAt: null,
        searchPausedAt: null,
        expiredAt: null,
    };
}

/**
 * Reads effective per-booking search timeout values with fallback to global defaults.
 */
export function getBookingSearchMeta(booking, fallbackConfig = DEFAULT_SEARCH_TIMEOUT_CONFIG) {
    const extensionsUsed = Math.max(0, Number(booking?.searchExtensionsUsed ?? 0));
    const maxExtensions = Math.max(
        0,
        Number(
            booking?.searchMaxExtensions ??
                fallbackConfig?.maxExtensions ??
                DEFAULT_SEARCH_TIMEOUT_CONFIG.maxExtensions
        )
    );
    const extensionDurationSeconds = Math.max(
        30,
        Number(
            booking?.searchExtensionDurationSeconds ??
                fallbackConfig?.extensionDurationSeconds ??
                DEFAULT_SEARCH_TIMEOUT_CONFIG.extensionDurationSeconds
        )
    );
    const decisionTimeoutSeconds = Math.max(
        15,
        Number(
            booking?.searchDecisionTimeoutSeconds ??
                fallbackConfig?.customerDecisionTimeoutSeconds ??
                DEFAULT_SEARCH_TIMEOUT_CONFIG.customerDecisionTimeoutSeconds
        )
    );
    const extensionsRemaining = Math.max(0, maxExtensions - extensionsUsed);

    return {
        extensionsUsed,
        maxExtensions,
        extensionsRemaining,
        extensionDurationSeconds,
        decisionTimeoutSeconds,
        canExtend: extensionsRemaining > 0,
    };
}

async function syncTracePaused(bookingId, decisionDeadline, note, io) {
    try {
        const trace = await BookingMatchTrace.findOne({ bookingId });
        if (!trace || trace.matchStatus !== 'SEARCHING') return;
        trace.expiresAt = decisionDeadline;
        const events = Array.isArray(trace.events) ? trace.events : [];
        events.push({
            eventId: `evt_${Date.now()}_pause`,
            type: 'SEARCH_PAUSED',
            providerId: '',
            at: new Date(),
            note: String(note || 'Search paused awaiting customer extension decision').slice(0, 240),
        });
        trace.events = events.slice(-100);
        await trace.save();
        emitAdminMatchUpdate(io, trace);
    } catch {
        /* non-fatal audit sync */
    }
}

/**
 * Atomically cancels a pending unpaid/uninvoiced booking with NO_PROVIDER_FOUND
 * while preserving the booking document & history in MongoDB under Cancelled bookings.
 */
export async function autoCancelNoProviderBooking({
    bookingId,
    io = null,
    now = new Date(),
    reasonNote = 'No eligible provider accepted within the search window.',
    reasonCode = 'NO_PROVIDER_FOUND',
    previousProviderIds = [],
} = {}) {
    const claimFilter = {
        _id: bookingId,
        status: 'pending',
        isArchived: { $ne: true },
        paymentStatus: { $ne: 'paid' },
        invoiceIssued: { $ne: true },
        ledgerRecordedAt: null,
    };

    const updated = await Booking.findOneAndUpdate(
        claimFilter,
        {
            $set: {
                status: 'cancelled',
                activeSlotKey: null,
                searchPhase: 'CLOSED',
                cancelledAt: now,
                expiredAt: now,
                searchDecisionExpiresAt: null,
                searchPausedAt: null,
                notifiedProviders: [],
                cancellationReason: reasonCode,
                rejectionReason: reasonNote,
                serviceOtpHash: undefined,
                serviceOtpEncrypted: undefined,
                serviceOtpExpiry: undefined,
            },
            $push: {
                statusHistory: {
                    status: 'cancelled',
                    at: now,
                    note: reasonNote,
                },
            },
        },
        { new: true }
    );

    if (!updated) return null; // Already accepted, cancelled, paid, or handled by another worker

    await revokeBookingChatAccess(updated._id, { cancelled: true }).catch(() => {});

    await finalizeTraceClosed({
        bookingId: updated._id,
        status: 'EXPIRED',
        note: reasonNote,
        io,
    });

    const notifCleanup = await cleanupStaleBookingRequestNotifications({
        bookingId: updated._id,
        io: null,
    });

    const affectedProviders = [...new Set(previousProviderIds.map(String).filter(Boolean))];
    if (io) {
        const cancelPayload = {
            _id: String(updated._id),
            bookingId: String(updated._id),
            serviceOrderId: String(updated.serviceOrderId || ''),
            status: 'cancelled',
            searchPhase: 'CLOSED',
            cancellationReason: reasonCode,
            rejectionReason: reasonNote,
            cancelledAt: now.toISOString(),
            matchState: 'CANCELLED',
            serverTime: now.toISOString(),
        };

        for (const pid of affectedProviders) {
            io.to(pid).emit('bookingExpired', cancelPayload);
            io.to(pid).emit('bookingCancelled', cancelPayload);
            io.to(pid).emit('bookingUpdate', { type: 'offer_expired', bookingId: String(updated._id) });
        }

        if (updated.user) {
            const custRoom = String(updated.user);
            io.to(custRoom).emit('bookingCancelled', cancelPayload);
            io.to(custRoom).emit('bookingUpdate', cancelPayload);
            io.to(custRoom).emit('orderChatClosed', {
                bookingId: String(updated._id),
                status: 'cancelled',
            });
        }
    }

    if (updated.user) {
        await dispatchNotification({
            io,
            recipientId: updated.user,
            appType: 'CUSTOMER',
            type: 'booking_rejected',
            title: 'Booking cancelled — no provider found',
            message: 'No eligible nearby provider accepted in time. Your booking is saved under Cancelled bookings.',
            pushTitle: 'No provider found',
            pushBody: 'Your booking was cancelled automatically. Tap to book again.',
            link: `/finding/${updated._id}`,
            tag: `booking-${updated._id}`,
            eventId: `booking-autonoprovider-${updated._id}`,
            relatedEntityId: String(updated._id),
            relatedEntityType: 'booking',
        }).catch(() => {});
    }

    return {
        booking: updated,
        deletedNotifications: notifCleanup.deletedCount,
        affectedProviders,
    };
}

/**
 * Atomically pauses a timed-out SEARCHING fixed-price booking into AWAITING_EXTENSION_DECISION
 * so the customer can choose Extend Search or Cancel Booking before auto-cancellation.
 */
export async function pauseBookingSearchForDecision({
    candidate,
    io = null,
    now = new Date(),
    fallbackConfig = DEFAULT_SEARCH_TIMEOUT_CONFIG,
} = {}) {
    const meta = getBookingSearchMeta(candidate, fallbackConfig);
    const decisionDeadline = new Date(now.getTime() + meta.decisionTimeoutSeconds * 1000);
    const prevProviders = Array.isArray(candidate.notifiedProviders)
        ? candidate.notifiedProviders.map(String).filter(Boolean)
        : [];

    const claimFilter = {
        _id: candidate._id,
        status: 'pending',
        searchPhase: 'SEARCHING',
        isArchived: { $ne: true },
        paymentStatus: { $ne: 'paid' },
        invoiceIssued: { $ne: true },
        ledgerRecordedAt: null,
        searchExpiresAt: { $ne: null, $lte: now },
    };

    const updated = await Booking.findOneAndUpdate(
        claimFilter,
        {
            $set: {
                searchPhase: 'AWAITING_EXTENSION_DECISION',
                searchPausedAt: now,
                searchDecisionExpiresAt: decisionDeadline,
                expiredAt: now,
                notifiedProviders: [],
            },
            $push: {
                statusHistory: {
                    status: 'pending',
                    at: now,
                    note: 'Search paused — awaiting customer decision to extend or cancel',
                },
            },
        },
        { new: true }
    );

    if (!updated) return null; // Concurrent accept, cancel, or sweep won the race

    await syncTracePaused(
        updated._id,
        decisionDeadline,
        `Search deadline elapsed; awaiting customer response until ${decisionDeadline.toISOString()}`,
        io
    );

    const notifCleanup = await cleanupStaleBookingRequestNotifications({
        bookingId: updated._id,
        io: null,
    });

    if (io) {
        const pausedPayload = {
            _id: String(updated._id),
            bookingId: String(updated._id),
            serviceOrderId: String(updated.serviceOrderId || ''),
            status: 'pending',
            searchPhase: 'AWAITING_EXTENSION_DECISION',
            matchState: 'AWAITING_EXTENSION_DECISION',
            searchPausedAt: now.toISOString(),
            searchDecisionExpiresAt: decisionDeadline.toISOString(),
            searchExpiresAt: updated.searchExpiresAt
                ? new Date(updated.searchExpiresAt).toISOString()
                : null,
            searchExtensionsUsed: meta.extensionsUsed,
            searchMaxExtensions: meta.maxExtensions,
            searchExtensionDurationSeconds: meta.extensionDurationSeconds,
            searchDecisionTimeoutSeconds: meta.decisionTimeoutSeconds,
            serverTime: now.toISOString(),
        };

        for (const pid of prevProviders) {
            io.to(pid).emit('bookingExpired', pausedPayload);
            io.to(pid).emit('bookingUpdate', {
                type: 'offer_expired',
                bookingId: String(updated._id),
            });
        }

        if (updated.user) {
            io.to(String(updated.user)).emit('bookingSearchPaused', pausedPayload);
            io.to(String(updated.user)).emit('bookingUpdate', pausedPayload);
        }
    }

    if (updated.user) {
        await dispatchNotification({
            io,
            recipientId: updated.user,
            appType: 'CUSTOMER',
            type: 'booking_update',
            title: 'No provider found yet',
            message: 'Would you like to extend your search or cancel your booking?',
            pushTitle: 'No provider found yet',
            pushBody: 'Tap to extend your search or cancel your booking.',
            link: `/finding/${updated._id}`,
            tag: `booking-${updated._id}`,
            eventId: `booking-paused-${updated._id}-x${meta.extensionsUsed}`,
            relatedEntityId: String(updated._id),
            relatedEntityType: 'booking',
        }).catch(() => {});
    }

    return {
        booking: updated,
        deletedNotifications: notifCleanup.deletedCount,
        affectedProviders: prevProviders,
    };
}

/**
 * Processes elapsed fixed-price search deadlines & customer extension-decision timeouts.
 * Safe across multiple server restarts, duplicate invocations, and concurrent provider accepts.
 */
export async function processSearchTimeouts({
    io = null,
    now = new Date(),
    batchSize = 100,
    singleBookingId = null,
} = {}) {
    if (isTimeoutSweepRunning && !singleBookingId) {
        return { skipped: true, pausedCount: 0, autoCancelledCount: 0, deletedNotifications: 0 };
    }
    if (!singleBookingId) isTimeoutSweepRunning = true;

    let pausedCount = 0;
    let autoCancelledCount = 0;
    let deletedNotifications = 0;
    const allAffectedProviders = new Set();

    try {
        const config = await getSearchTimeoutConfig();

        // Phase 1: SEARCHING bookings whose searchExpiresAt has passed
        const searchExpiredQuery = {
            status: 'pending',
            bookingMode: { $ne: 'HOURLY_PROVIDER' },
            searchPhase: 'SEARCHING',
            isArchived: { $ne: true },
            paymentStatus: { $ne: 'paid' },
            invoiceIssued: { $ne: true },
            ledgerRecordedAt: null,
            searchExpiresAt: { $ne: null, $lte: now },
        };
        if (singleBookingId) searchExpiredQuery._id = singleBookingId;

        const expiredSearching = await Booking.find(searchExpiredQuery)
            .select(
                '_id serviceOrderId user notifiedProviders searchExpiresAt searchPhase searchExtensionsUsed searchMaxExtensions searchExtensionDurationSeconds searchDecisionTimeoutSeconds'
            )
            .sort({ searchExpiresAt: 1 })
            .limit(batchSize)
            .lean();

        for (const candidate of expiredSearching) {
            const meta = getBookingSearchMeta(candidate, config);
            if (meta.canExtend) {
                const res = await pauseBookingSearchForDecision({
                    candidate,
                    io,
                    now,
                    fallbackConfig: config,
                });
                if (res) {
                    pausedCount += 1;
                    deletedNotifications += res.deletedNotifications;
                    res.affectedProviders.forEach((id) => allAffectedProviders.add(id));
                }
            } else {
                const res = await autoCancelNoProviderBooking({
                    bookingId: candidate._id,
                    io,
                    now,
                    reasonNote: 'Final search deadline reached without provider acceptance.',
                    reasonCode: 'NO_PROVIDER_FOUND',
                    previousProviderIds: candidate.notifiedProviders || [],
                });
                if (res) {
                    autoCancelledCount += 1;
                    deletedNotifications += res.deletedNotifications;
                    res.affectedProviders.forEach((id) => allAffectedProviders.add(id));
                }
            }
        }

        // Phase 2: AWAITING_EXTENSION_DECISION bookings whose customerDecisionExpiresAt has passed
        const decisionExpiredQuery = {
            status: 'pending',
            bookingMode: { $ne: 'HOURLY_PROVIDER' },
            searchPhase: 'AWAITING_EXTENSION_DECISION',
            isArchived: { $ne: true },
            paymentStatus: { $ne: 'paid' },
            invoiceIssued: { $ne: true },
            ledgerRecordedAt: null,
            searchDecisionExpiresAt: { $ne: null, $lte: now },
        };
        if (singleBookingId) decisionExpiredQuery._id = singleBookingId;

        const expiredDecisions = await Booking.find(decisionExpiredQuery)
            .select('_id serviceOrderId user notifiedProviders')
            .sort({ searchDecisionExpiresAt: 1 })
            .limit(batchSize)
            .lean();

        for (const candidate of expiredDecisions) {
            const res = await autoCancelNoProviderBooking({
                bookingId: candidate._id,
                io,
                now,
                reasonNote: 'Search cancelled automatically after no response to extension prompt.',
                reasonCode: 'NO_PROVIDER_FOUND',
                previousProviderIds: candidate.notifiedProviders || [],
            });
            if (res) {
                autoCancelledCount += 1;
                deletedNotifications += res.deletedNotifications;
                res.affectedProviders.forEach((id) => allAffectedProviders.add(id));
            }
        }

        if (allAffectedProviders.size > 0) {
            await emitProviderBadgeCounts(io, Array.from(allAffectedProviders));
        }

        return {
            skipped: false,
            pausedCount,
            autoCancelledCount,
            deletedNotifications,
        };
    } catch (err) {
        console.error('[SearchTimeout] Sweep failed:', err.message);
        return {
            skipped: false,
            pausedCount,
            autoCancelledCount,
            deletedNotifications,
            error: err.message,
        };
    } finally {
        if (!singleBookingId) isTimeoutSweepRunning = false;
    }
}

/**
 * Re-checks active extended searches (`searchPhase: 'SEARCHING'`, `searchExtensionsUsed > 0`,
 * unexpired `searchExpiresAt`) for newly eligible and available providers without
 * bypassing eligibility rules or re-notifying providers already notified/declined in this round.
 */
export async function dispatchNewlyEligibleProvidersForActiveExtensions({
    io = null,
    now = new Date(),
    batchSize = 50,
    singleBookingId = null,
} = {}) {
    let checkedBookings = 0;
    let newlyNotifiedCount = 0;

    try {
        const query = {
            status: 'pending',
            bookingMode: { $ne: 'HOURLY_PROVIDER' },
            searchPhase: 'SEARCHING',
            searchExtensionsUsed: { $gt: 0 },
            isArchived: { $ne: true },
            searchExpiresAt: { $ne: null, $gt: now },
        };
        if (singleBookingId) query._id = singleBookingId;

        const activeExtended = await Booking.find(query)
            .select(
                '_id serviceOrderId user service items address bookingMode notifiedProviders declinedProviders searchExpiresAt searchExtensionsUsed searchMaxExtensions'
            )
            .sort({ searchExpiresAt: 1 })
            .limit(batchSize)
            .lean();

        for (const booking of activeExtended) {
            checkedBookings += 1;
            const items = Array.isArray(booking.items) ? booking.items : [];
            if (items.length === 0) continue;

            const alreadyNotifiedSet = new Set(
                Array.isArray(booking.notifiedProviders) ? booking.notifiedProviders.map(String) : []
            );
            const declinedSet = new Set(
                Array.isArray(booking.declinedProviders) ? booking.declinedProviders.map(String) : []
            );

            const servicesById = await hydrateServicesForItems(items, new Map());
            const matchResult = await findEligibleProvidersWithDiagnostics({
                address: booking.address,
                customerId: booking.user,
                requestedItems: items,
                servicesById,
                bookingMode: booking.bookingMode || 'FIXED_PRICE',
                radiusKm: 25,
            });

            const newlyEligibleIds = (matchResult.providerIds || []).filter((pid) => {
                const key = String(pid);
                return key && !alreadyNotifiedSet.has(key) && !declinedSet.has(key);
            });
            if (newlyEligibleIds.length === 0) continue;

            // Atomically attach newly discovered providers only if still pending, SEARCHING & unexpired
            const updated = await Booking.findOneAndUpdate(
                {
                    _id: booking._id,
                    status: 'pending',
                    searchPhase: 'SEARCHING',
                    searchExpiresAt: { $ne: null, $gt: now },
                },
                {
                    $addToSet: {
                        notifiedProviders: { $each: newlyEligibleIds },
                    },
                },
                { new: true }
            ).lean();
            if (!updated) continue;

            const extRound = Math.max(1, Number(booking.searchExtensionsUsed || 1));
            const areaLabel = booking.address?.locality || booking.address?.city || 'your area';
            const serviceTitle = String(items[0]?.serviceTitle || 'Service').trim();
            const newlyIdsStr = newlyEligibleIds.map(String);

            for (const targetId of newlyIdsStr) {
                await dispatchNotification({
                    io,
                    recipientId: targetId,
                    senderId: booking.user,
                    appType: 'PROVIDER',
                    type: 'booking_request',
                    title: 'New service request',
                    message: `Service available near ${areaLabel}. Tap to view and respond.`,
                    pushTitle: 'New service request',
                    pushBody: `${serviceTitle} available near ${areaLabel}. Tap to view.`,
                    link: `/provider-app/jobs/${booking._id}`,
                    tag: `req-${booking._id}`,
                    eventId: `booking-ext-${booking._id}-x${extRound}-${targetId}`,
                    relatedEntityId: String(booking._id),
                    relatedEntityType: 'booking',
                    meta: { expiresAt: booking.searchExpiresAt },
                }).catch(() => {});

                if (io) {
                    io.to(targetId).emit('bookingUpdate', {
                        type: 'new_booking',
                        bookingId: String(booking._id),
                    });
                }
                newlyNotifiedCount += 1;
            }

            await markOffersSent({
                bookingId: booking._id,
                providerIds: newlyEligibleIds,
                eventId: `ext-rescan-${booking._id}-x${extRound}-${newlyIdsStr.slice().sort().join(',')}`,
                io,
            }).catch(() => {});
        }

        return { checkedBookings, newlyNotifiedCount };
    } catch (err) {
        console.error('[SearchTimeout] Extension rescan failed:', err.message);
        return { checkedBookings, newlyNotifiedCount, error: err.message };
    }
}
