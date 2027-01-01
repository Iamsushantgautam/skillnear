import Booking from '../models/Booking.js';
import Notification from '../models/Notification.js';
import {
    finalizeTraceClosed,
    reconcileExpiredTraces,
} from './matchMonitorService.js';
import { getUnreadCountForApp } from './pushNotificationService.js';
import {
    processSearchTimeouts,
    dispatchNewlyEligibleProvidersForActiveExtensions,
} from './searchTimeoutService.js';

const DEFAULT_INTERVAL_MS = 5 * 1000;
const DEFAULT_BATCH_SIZE = 100;
const HEX_ID_RE = /^[a-f0-9]{24}$/i;

let schedulerTimer = null;
let startupTimer = null;
let isSweepRunning = false;

/**
 * Pure check for whether a booking's offer/search window has elapsed.
 */
export function isOfferExpired(booking, nowMs = Date.now()) {
    if (!booking) return false;
    if (booking.expiredAt && booking.status === 'pending') {
        return true;
    }
    if (!booking.searchExpiresAt) return false;
    const expMs = new Date(booking.searchExpiresAt).getTime();
    return Number.isFinite(expMs) && expMs <= nowMs;
}

/**
 * Builds the MongoDB predicate matching actionable pending offers whose
 * search window has NOT expired yet.
 */
export function buildActiveOfferWindowClause(now = new Date()) {
    return {
        $or: [
            { searchExpiresAt: null },
            { searchExpiresAt: { $exists: false } },
            { searchExpiresAt: { $gt: now } },
        ],
    };
}

/**
 * Emits refreshed provider unread badge counts after offer notifications are deleted.
 */
export async function emitProviderBadgeCounts(io, providerIds = []) {
    if (!io || providerIds.length === 0) return;
    const unique = [...new Set(providerIds.map((id) => String(id)).filter(Boolean))];
    await Promise.all(
        unique.map(async (pid) => {
            try {
                const unreadCount = await getUnreadCountForApp(pid, 'PROVIDER');
                io.to(pid).emit('notificationBadgeUpdate', {
                    appType: 'PROVIDER',
                    unreadCount,
                });
            } catch {
                /* ignore non-fatal badge sync failure */
            }
        })
    );
}

/**
 * Actually DELETES obsolete provider `booking_request` notifications from MongoDB
 * for a given booking (never touches customer notifications, accepted/completed
 * updates, invoices, payments, ledger entries, or admin match audit traces).
 */
export async function cleanupStaleBookingRequestNotifications({
    bookingId,
    providerIds = [],
    io = null,
} = {}) {
    if (!bookingId) return { deletedCount: 0 };
    const idStr = String(bookingId);
    const filter = {
        appType: 'PROVIDER',
        type: 'booking_request',
        relatedEntityType: 'booking',
        relatedEntityId: idStr,
    };
    const targetedIds = Array.isArray(providerIds)
        ? [...new Set(providerIds.map((id) => String(id)).filter(Boolean))]
        : [];
    if (targetedIds.length > 0) {
        filter.recipient = { $in: targetedIds };
    }

    const recipientsToSync =
        targetedIds.length > 0
            ? targetedIds
            : (await Notification.find(filter).select('recipient').lean()).map((n) =>
                  String(n.recipient || '')
              );

    const res = await Notification.deleteMany(filter);
    if ((res?.deletedCount || 0) > 0) {
        await emitProviderBadgeCounts(io, recipientsToSync);
    }
    return { deletedCount: res?.deletedCount || 0 };
}

/**
 * Removes any orphaned or stale `booking_request` provider notifications left behind
 * after server restarts, crashes, deletions, acceptances, or declines.
 * Never deletes notifications for currently active unexpired pending offers.
 */
export async function cleanupOrphanedOfferNotifications({ io = null, now = new Date(), limit = 200 } = {}) {
    const candidates = await Notification.find({
        appType: 'PROVIDER',
        type: 'booking_request',
        relatedEntityType: 'booking',
    })
        .select('_id recipient relatedEntityId')
        .sort({ createdAt: 1 })
        .limit(limit)
        .lean();

    if (candidates.length === 0) return { deletedCount: 0 };

    const bookingIds = [
        ...new Set(
            candidates
                .map((n) => String(n.relatedEntityId || ''))
                .filter((id) => HEX_ID_RE.test(id))
        ),
    ];

    const bookings = bookingIds.length > 0
        ? await Booking.find({ _id: { $in: bookingIds } })
              .select('_id status bookingMode provider notifiedProviders declinedProviders searchExpiresAt expiredAt isArchived')
              .lean()
        : [];
    const byId = new Map(bookings.map((b) => [String(b._id), b]));

    const staleNotifIds = [];
    const affectedProviders = new Set();

    for (const notif of candidates) {
        const bId = String(notif.relatedEntityId || '');
        const recip = String(notif.recipient || '');
        const b = byId.get(bId);

        let isStale = false;
        if (!b || b.isArchived || b.status !== 'pending' || isOfferExpired(b, now.getTime())) {
            isStale = true;
        } else if (b.bookingMode === 'HOURLY_PROVIDER') {
            isStale = String(b.provider || '') !== recip;
        } else {
            const notified = Array.isArray(b.notifiedProviders) ? b.notifiedProviders.map(String) : [];
            const declined = Array.isArray(b.declinedProviders) ? b.declinedProviders.map(String) : [];
            isStale = !notified.includes(recip) || declined.includes(recip);
        }

        if (isStale) {
            staleNotifIds.push(notif._id);
            if (recip) affectedProviders.add(recip);
        }
    }

    if (staleNotifIds.length === 0) return { deletedCount: 0 };

    const res = await Notification.deleteMany({ _id: { $in: staleNotifIds } });
    if ((res?.deletedCount || 0) > 0) {
        await emitProviderBadgeCounts(io, Array.from(affectedProviders));
    }
    return { deletedCount: res?.deletedCount || 0 };
}

/**
 * Atomic, idempotent expiry and real MongoDB cleanup for elapsed pending provider offers.
 *
 * Safeguards:
 * - Never deletes the original customer Booking document.
 * - Never touches accepted/confirmed/in_progress/completed/paid/invoiced/ledger-linked bookings.
 * - Preserves admin BookingMatchTrace summary counters (`totalUniqueOffers`,
 *   `distinctOfferedProviderIds`, `events[]`) while transitioning open offers to `EXPIRED`.
 * - Atomically clears `notifiedProviders` on expired fixed-price bookings so stale live
 *   offers are physically removed from MongoDB and late acceptances are blocked.
 * - For `HOURLY_PROVIDER` bookings with an explicit elapsed `searchExpiresAt`, transitions
 *   status to `cancelled` with an expiry note.
 * - Actually deletes expired `booking_request` Notification records from MongoDB and syncs
 *   every affected provider's request list & unread badge in real time.
 */
export async function expireAndCleanupOffers({
    io = null,
    now = new Date(),
    batchSize = DEFAULT_BATCH_SIZE,
    singleBookingId = null,
} = {}) {
    if (isSweepRunning && !singleBookingId) {
        return { skipped: true, expiredBookings: 0, deletedNotifications: 0, reconciledTraces: 0 };
    }
    if (!singleBookingId) isSweepRunning = true;

    let expiredBookings = 0;
    let deletedNotifications = 0;
    let reconciledTraces = 0;

    try {
        const baseQuery = {
            status: 'pending',
            searchPhase: { $nin: ['SEARCHING', 'AWAITING_EXTENSION_DECISION'] },
            isArchived: { $ne: true },
            paymentStatus: { $ne: 'paid' },
            invoiceIssued: { $ne: true },
            ledgerRecordedAt: null,
            searchExpiresAt: { $ne: null, $lte: now },
            $or: [
                { 'notifiedProviders.0': { $exists: true } },
                { expiredAt: null },
                { expiredAt: { $exists: false } },
            ],
        };
        if (singleBookingId) {
            baseQuery._id = singleBookingId;
        }

        const candidates = await Booking.find(baseQuery)
            .select('_id serviceOrderId user bookingMode provider notifiedProviders searchExpiresAt expiredAt')
            .sort({ searchExpiresAt: 1 })
            .limit(batchSize)
            .lean();

        const affectedProviderIds = new Set();

        for (const candidate of candidates) {
            const isHourly = candidate.bookingMode === 'HOURLY_PROVIDER';
            const prevProviders = new Set(
                [
                    ...(Array.isArray(candidate.notifiedProviders)
                        ? candidate.notifiedProviders.map(String)
                        : []),
                    ...(isHourly && candidate.provider ? [String(candidate.provider)] : []),
                ].filter(Boolean)
            );

            // Atomic claim prevents racing with a concurrent acceptBooking or second server instance
            const claimFilter = {
                _id: candidate._id,
                status: 'pending',
                searchPhase: { $nin: ['SEARCHING', 'AWAITING_EXTENSION_DECISION'] },
                isArchived: { $ne: true },
                paymentStatus: { $ne: 'paid' },
                invoiceIssued: { $ne: true },
                ledgerRecordedAt: null,
                searchExpiresAt: { $ne: null, $lte: now },
                $or: [
                    { 'notifiedProviders.0': { $exists: true } },
                    { expiredAt: null },
                    { expiredAt: { $exists: false } },
                ],
            };

            const updateOps = isHourly
                ? {
                      $set: {
                          status: 'cancelled',
                          activeSlotKey: null,
                          cancelledAt: now,
                          expiredAt: now,
                          notifiedProviders: [],
                          rejectionReason: 'Request expired before provider responded',
                      },
                      $push: {
                          statusHistory: {
                              status: 'cancelled',
                              at: now,
                              note: 'Hourly request expired without provider response',
                          },
                      },
                  }
                : {
                      $set: {
                          expiredAt: now,
                          notifiedProviders: [],
                      },
                      $push: {
                          statusHistory: {
                              status: 'pending',
                              at: now,
                              note: 'Provider offer window expired without acceptance',
                          },
                      },
                  };

            const updated = await Booking.findOneAndUpdate(claimFilter, updateOps, { new: true });
            if (!updated) continue; // Lost race to concurrent accept/cancel/other worker — safe no-op

            expiredBookings += 1;

            // Preserve admin matching audit & counters BEFORE deleting offer notifications
            await finalizeTraceClosed({
                bookingId: updated._id,
                status: 'EXPIRED',
                note: 'Search window elapsed without acceptance',
                io,
            });

            // Actually delete expired actionable offer notifications from MongoDB
            const notifCleanup = await cleanupStaleBookingRequestNotifications({
                bookingId: updated._id,
                io: null, // batch badge emit after loop
            });
            deletedNotifications += notifCleanup.deletedCount;

            for (const pid of prevProviders) {
                affectedProviderIds.add(pid);
                if (io) {
                    io.to(pid).emit('bookingExpired', {
                        _id: String(updated._id),
                        bookingId: String(updated._id),
                        serviceOrderId: String(updated.serviceOrderId || ''),
                        expiredAt: now.toISOString(),
                        matchState: isHourly ? 'CANCELLED' : 'NO_PROVIDER_AVAILABLE',
                    });
                    io.to(pid).emit('bookingUpdate', {
                        type: 'offer_expired',
                        bookingId: String(updated._id),
                    });
                }
            }

            if (io && updated.user) {
                io.to(String(updated.user)).emit('bookingExpired', {
                    _id: String(updated._id),
                    bookingId: String(updated._id),
                    serviceOrderId: String(updated.serviceOrderId || ''),
                    status: updated.status,
                    expiredAt: now.toISOString(),
                    matchState: isHourly ? 'CANCELLED' : 'NO_PROVIDER_AVAILABLE',
                });
                io.to(String(updated.user)).emit('bookingUpdate', {
                    _id: updated._id,
                    status: updated.status,
                    expiredAt: now.toISOString(),
                    matchState: isHourly ? 'CANCELLED' : 'NO_PROVIDER_AVAILABLE',
                });
            }
        }

        // Catch any orphaned/stale `booking_request` notifications (e.g. from crash/restart)
        if (!singleBookingId) {
            const orphanRes = await cleanupOrphanedOfferNotifications({ io, now });
            deletedNotifications += orphanRes.deletedCount;
            reconciledTraces = await reconcileExpiredTraces(io);
        }

        await emitProviderBadgeCounts(io, Array.from(affectedProviderIds));

        return {
            skipped: false,
            expiredBookings,
            deletedNotifications,
            reconciledTraces,
        };
    } catch (err) {
        console.error('[OfferExpiry] Sweep failed:', err.message);
        return {
            skipped: false,
            expiredBookings,
            deletedNotifications,
            reconciledTraces,
            error: err.message,
        };
    } finally {
        if (!singleBookingId) isSweepRunning = false;
    }
}

/**
 * Starts the idempotent background expiry & MongoDB offer cleanup scheduler.
 * Runs a catch-up sweep shortly after boot to recover any missed expiries during downtime.
 */
export function startOfferExpiryScheduler(io = null, { intervalMs = DEFAULT_INTERVAL_MS } = {}) {
    stopOfferExpiryScheduler();

    const runSweep = async () => {
        await processSearchTimeouts({ io }).catch(() => {});
        await dispatchNewlyEligibleProvidersForActiveExtensions({ io }).catch(() => {});
        await expireAndCleanupOffers({ io }).catch(() => {});
    };

    startupTimer = setTimeout(() => {
        runSweep();
    }, 2500);
    if (typeof startupTimer.unref === 'function') startupTimer.unref();

    schedulerTimer = setInterval(() => {
        runSweep();
    }, intervalMs);
    if (typeof schedulerTimer.unref === 'function') schedulerTimer.unref();

    return () => stopOfferExpiryScheduler();
}

export function stopOfferExpiryScheduler() {
    if (startupTimer) {
        clearTimeout(startupTimer);
        startupTimer = null;
    }
    if (schedulerTimer) {
        clearInterval(schedulerTimer);
        schedulerTimer = null;
    }
}
