import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import connectDB from '../config/db.js';
import Booking from '../models/Booking.js';
import ProviderLedgerEntry from '../models/ProviderLedgerEntry.js';
import ProviderSettlement from '../models/ProviderSettlement.js';
import Invoice from '../models/Invoice.js';
import BookingMessage from '../models/BookingMessage.js';
import Review from '../models/Review.js';
import Notification from '../models/Notification.js';
import Withdrawal from '../models/Withdrawal.js';
import BillingAuditLog from '../models/BillingAuditLog.js';
import User from '../models/User.js';
import { aggregateLedgerEntries } from '../services/settlementLedgerService.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../.env') });

const toId = (v) => (v ? String(v._id || v) : '');
const inr = (paise) => `₹${(Number(paise || 0) / 100).toFixed(2)}`;
const isHexId = (v) => /^[a-f0-9]{24}$/i.test(String(v || ''));

const runAudit = async () => {
    const conn = await connectDB();
    const db = conn.connection.db;

    const collections = await db.listCollections().toArray();
    const collectionNames = collections.map((c) => c.name).sort();
    console.log('\n=== SKILLNEAR-DB READ-ONLY DATA INTEGRITY & ORPHAN AUDIT ===');
    console.log('Database:', conn.connection.name);
    console.log('Collections:', collectionNames.join(', '));

    const [
        bookings,
        ledgerEntries,
        settlements,
        invoices,
        messages,
        reviews,
        notifications,
        withdrawals,
        auditLogs,
        users,
    ] = await Promise.all([
        Booking.find({}).select('_id serviceOrderId user provider service status paymentMethod paymentMode paymentStatus totalPrice totalPricePaise subtotal subtotalPaise tax taxPaise refundedPaise invoiceId invoiceNumber invoiceIssued ledgerRecordedAt billingSnapshot streamChannelId createdAt completedAt cancelledAt isArchived').lean(),
        ProviderLedgerEntry.find({}).lean(),
        ProviderSettlement.find({}).select('-gatewaySignature').lean(),
        Invoice.find({}).lean(),
        BookingMessage.find({}).select('_id bookingId senderRole createdAt').lean(),
        Review.find({}).select('_id bookingId user provider service rating createdAt').lean(),
        Notification.find({
            $or: [
                { relatedEntityType: 'booking' },
                { link: /\/(bookings|finding|chat|provider-app\/jobs)\/[a-f0-9]{24}/i },
            ],
        }).select('_id recipient type appType relatedEntityType relatedEntityId link createdAt').lean(),
        Withdrawal.find({}).lean(),
        BillingAuditLog.find({}).select('_id action entityType entityId createdAt').lean(),
        User.find({}).select('_id role providerDetails.isApproved').lean(),
    ]);

    const bookingIds = new Set(bookings.map((b) => toId(b._id)));
    const bookingByServiceId = new Map(bookings.map((b) => [String(b.serviceOrderId || ''), b]));
    const userIds = new Set(users.map((u) => toId(u._id)));

    console.log('\n--- Collection Counts ---');
    console.log({
        bookings: bookings.length,
        provider_ledger_entries: ledgerEntries.length,
        provider_settlements: settlements.length,
        invoices: invoices.length,
        bookingMessages: messages.length,
        reviews: reviews.length,
        bookingLinkedNotifications: notifications.length,
        withdrawals: withdrawals.length,
        billing_audit_logs: auditLogs.length,
        users: users.length,
    });

    // Check any unexpected legacy booking/payment/transaction/offer collections
    const known = new Set([
        'bookings', 'provider_ledger_entries', 'provider_settlements', 'invoices',
        'bookingMessages', 'reviews', 'notifications', 'withdrawals',
        'billing_audit_logs', 'billing_rules', 'billing_rule_versions',
        'billing_settings', 'categories', 'counters', 'heroconfigs',
        'homesections', 'providerapplications', 'providerofferings',
        'provideronboardingconfigs', 'pushsubscriptions', 'services', 'users',
    ]);
    const extraCollections = collectionNames.filter((c) => !known.has(c));
    if (extraCollections.length > 0) {
        console.log('Extra/Legacy Collections Found:', extraCollections);
        for (const c of extraCollections) {
            const count = await db.collection(c).countDocuments();
            console.log(`  - ${c}: ${count} docs`);
        }
    }

    // 1. Booking statuses & missing ledger / invoice drift
    const statusCounts = {};
    const payCounts = {};
    for (const b of bookings) {
        statusCounts[b.status] = (statusCounts[b.status] || 0) + 1;
        payCounts[b.paymentStatus] = (payCounts[b.paymentStatus] || 0) + 1;
    }
    console.log('\n--- Active Bookings Breakdown ---');
    console.log('By status:', statusCounts);
    console.log('By paymentStatus:', payCounts);

    const bookingsMissingLedger = bookings.filter(
        (b) => ['completed', 'delivered'].includes(b.status) && b.paymentStatus === 'paid' && !b.ledgerRecordedAt
    );
    const bookingsWithOrphanUser = bookings.filter((b) => !userIds.has(toId(b.user)) || !userIds.has(toId(b.provider)));
    console.log('Completed+paid bookings missing ledgerRecordedAt:', bookingsMissingLedger.length);
    console.log('Bookings referencing missing user/provider:', bookingsWithOrphanUser.length);

    // 2. Orphaned ProviderLedgerEntry rows
    const orphanLedger = ledgerEntries.filter(
        (e) => e.bookingId && !bookingIds.has(toId(e.bookingId))
    );
    const orphanLedgerByBooking = new Map();
    for (const e of orphanLedger) {
        const k = toId(e.bookingId);
        if (!orphanLedgerByBooking.has(k)) orphanLedgerByBooking.set(k, []);
        orphanLedgerByBooking.get(k).push(e);
    }
    console.log('\n--- Orphaned Provider Ledger Entries (bookingId not in bookings) ---');
    console.log(`Total orphan ledger entries: ${orphanLedger.length} across ${orphanLedgerByBooking.size} missing booking ID(s)`);
    for (const [bId, entries] of orphanLedgerByBooking.entries()) {
        const agg = aggregateLedgerEntries(entries);
        console.log(`  Missing bookingId=${bId} | serviceId=${entries[0]?.serviceId || 'N/A'} | providerId=${toId(entries[0]?.providerId)} | entries=${entries.length}`);
        console.log(`    Impact -> cash=${inr(agg.cashCollectedPaise)}, netEarnings=${inr(agg.netEarningsPaise)}, duesAccrued=${inr(agg.companyDuesAccruedPaise)}, onlinePayout=${inr(agg.onlinePayoutEarnedPaise)}, settlementPaid=${inr(agg.settlementsPaidPaise)}`);
        for (const e of entries) {
            console.log(`    - [${e.createdAt?.toISOString?.() || ''}] ${e.entryType} | ${e.bucket} ${e.direction} ${inr(e.amountPaise)} | ref=${e.transactionRef || '-'} | notes="${e.notes || ''}"`);
        }
    }

    // 3. Orphaned Invoices
    const orphanInvoices = invoices.filter((inv) => !bookingIds.has(toId(inv.bookingId)));
    const mismatchedInvoices = invoices.filter((inv) => {
        if (!bookingIds.has(toId(inv.bookingId))) return false;
        const b = bookings.find((x) => toId(x._id) === toId(inv.bookingId));
        return !b?.invoiceIssued || toId(b?.invoiceId) !== toId(inv._id);
    });
    console.log('\n--- Invoices Audit ---');
    console.log(`Orphan invoices (missing booking): ${orphanInvoices.length}`);
    for (const inv of orphanInvoices) {
        console.log(`  - invoiceNumber=${inv.invoiceNumber} | missing bookingId=${toId(inv.bookingId)} | serviceId=${inv.serviceId} | total=${inr(inv.totalDuePaise)} | paid=${inr(inv.amountPaidPaise)} | status=${inv.status} | paymentStatus=${inv.paymentStatus} | method=${inv.paymentMethod} | ref=${inv.paymentReference || '-'}`);
    }
    console.log(`Bookings with invoiceId link drift: ${mismatchedInvoices.length}`);

    // 4. Orphaned BookingMessages
    const orphanMessages = messages.filter((m) => !bookingIds.has(toId(m.bookingId)));
    const orphanMsgBookings = [...new Set(orphanMessages.map((m) => toId(m.bookingId)))];
    console.log('\n--- BookingMessages Audit ---');
    console.log(`Orphan messages: ${orphanMessages.length} across ${orphanMsgBookings.length} missing booking(s):`, orphanMsgBookings);

    // 5. Orphaned Reviews
    const orphanReviews = reviews.filter((r) => r.bookingId && !bookingIds.has(toId(r.bookingId)));
    console.log('\n--- Reviews Audit ---');
    console.log(`Orphan reviews (missing bookingId): ${orphanReviews.length}`);
    for (const r of orphanReviews) {
        console.log(`  - reviewId=${toId(r._id)} | missing bookingId=${toId(r.bookingId)} | rating=${r.rating} | provider=${toId(r.provider)}`);
    }

    // 6. Orphaned Notifications
    const orphanNotifications = notifications.filter((n) => {
        if (n.relatedEntityType === 'booking' && n.relatedEntityId && isHexId(n.relatedEntityId)) {
            return !bookingIds.has(String(n.relatedEntityId));
        }
        const m = String(n.link || '').match(/\/(?:bookings|finding|chat|provider-app\/jobs)\/([a-f0-9]{24})/i);
        if (m && !bookingIds.has(m[1])) return true;
        return false;
    });
    console.log('\n--- Notifications Audit ---');
    console.log(`Orphan booking-linked notifications: ${orphanNotifications.length}`);

    // 7. Provider-by-Provider Ledger vs Active Bookings Reconciliation
    const providerIds = new Set([
        ...bookings.map((b) => toId(b.provider)),
        ...ledgerEntries.map((e) => toId(e.providerId)),
        ...settlements.map((s) => toId(s.providerId)),
        ...withdrawals.map((w) => toId(w.user || w.providerId)),
    ].filter(Boolean));

    console.log('\n--- Provider Financial Reconciliation (Current Ledger vs Without Orphans) ---');
    for (const pid of providerIds) {
        const pEntries = ledgerEntries.filter((e) => toId(e.providerId) === pid);
        const pCleanEntries = pEntries.filter((e) => !e.bookingId || bookingIds.has(toId(e.bookingId)));
        const pOrphanCount = pEntries.length - pCleanEntries.length;
        const pSett = settlements.filter((s) => toId(s.providerId) === pid);
        const pWd = withdrawals.filter((w) => toId(w.user || w.providerId) === pid);

        const curr = aggregateLedgerEntries(pEntries);
        const clean = aggregateLedgerEntries(pCleanEntries);

        const hasDelta =
            curr.cashCollectedPaise !== clean.cashCollectedPaise ||
            curr.netEarningsPaise !== clean.netEarningsPaise ||
            curr.outstandingDuePaise !== clean.outstandingDuePaise ||
            curr.availableOnlineWithdrawalPaise !== clean.availableOnlineWithdrawalPaise;

        if (pEntries.length > 0 || pSett.length > 0 || pWd.length > 0 || hasDelta) {
            console.log(`  Provider ${pid} | ledgerEntries=${pEntries.length} (orphans=${pOrphanCount}) | settlements=${pSett.length} | withdrawals=${pWd.length}`);
            console.log(`    CURRENT : cash=${inr(curr.cashCollectedPaise)}, net=${inr(curr.netEarningsPaise)}, dues=${inr(curr.outstandingDuePaise)}, settled=${inr(curr.settlementsPaidPaise)}, onlineAvail=${inr(curr.availableOnlineWithdrawalPaise)}`);
            if (hasDelta) {
                console.log(`    CLEANED : cash=${inr(clean.cashCollectedPaise)}, net=${inr(clean.netEarningsPaise)}, dues=${inr(clean.outstandingDuePaise)}, settled=${inr(clean.settlementsPaidPaise)}, onlineAvail=${inr(clean.availableOnlineWithdrawalPaise)}`);
                console.log(`    DELTA   : cash=${inr(curr.cashCollectedPaise - clean.cashCollectedPaise)}, net=${inr(curr.netEarningsPaise - clean.netEarningsPaise)}, dues=${inr(curr.outstandingDuePaise - clean.outstandingDuePaise)}`);
            }
        }
    }

    // 8. Settlements & Withdrawals detail summary
    if (settlements.length > 0) {
        console.log('\n--- Provider Settlements ---');
        for (const s of settlements) {
            console.log(`  ${s.settlementNumber} | provider=${toId(s.providerId)} | ${inr(s.amountPaise)} | status=${s.status} | gateway=${s.gateway} | before=${inr(s.outstandingBeforePaise)} | after=${s.outstandingAfterPaise === null ? 'null' : inr(s.outstandingAfterPaise)}`);
        }
    }
    if (withdrawals.length > 0) {
        console.log('\n--- Withdrawals ---');
        for (const w of withdrawals) {
            console.log(`  ${toId(w._id)} | provider=${toId(w.user || w.providerId)} | ₹${w.amount} | status=${w.status} | method=${w.method}`);
        }
    }

    // 9. List all bookings briefly (no PII)
    console.log('\n--- All Existing Bookings in SkillNear-DB ---');
    for (const b of bookings) {
        console.log(`  ${toId(b._id)} | svcId=${b.serviceOrderId} | status=${b.status} | pay=${b.paymentMethod}/${b.paymentMode || '-'}/${b.paymentStatus} | total=${inr(b.totalPricePaise || Math.round((b.totalPrice || 0) * 100))} | inv=${b.invoiceNumber || '-'} | ledger=${b.ledgerRecordedAt ? 'YES' : 'NO'} | stream=${b.streamChannelId || '-'}`);
    }

    // 10. Check dangling serviceId matches in ledger
    const orphanByServiceId = ledgerEntries.filter(
        (e) => !e.bookingId && e.serviceId && !bookingByServiceId.has(String(e.serviceId))
    );
    if (orphanByServiceId.length > 0) {
        console.log(`\nLedger entries with null bookingId but unknown serviceId: ${orphanByServiceId.length}`);
    }

    console.log('\n=== AUDIT COMPLETE (ZERO MUTATIONS MADE) ===\n');
    await mongoose.disconnect();
};

runAudit().catch(async (err) => {
    console.error('Audit failed:', err.message);
    await mongoose.disconnect().catch(() => {});
    process.exit(1);
});
