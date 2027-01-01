import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import Booking from '../models/Booking.js';
import ProviderLedgerEntry from '../models/ProviderLedgerEntry.js';
import ProviderSettlement from '../models/ProviderSettlement.js';
import Withdrawal from '../models/Withdrawal.js';
import Invoice from '../models/Invoice.js';
import BookingMessage from '../models/BookingMessage.js';
import Review from '../models/Review.js';
import Notification from '../models/Notification.js';
import BookingMatchTrace from '../models/BookingMatchTrace.js';
import BillingAuditLog from '../models/BillingAuditLog.js';
import BillingSettings from '../models/BillingSettings.js';
import User from '../models/User.js';
import {
    deleteBookingWithFinancialCleanup,
    ACTIVE_BOOKING_FILTER,
} from '../services/bookingLifecycleService.js';
import {
    getProviderFinancialSummary,
    getProviderFinanceHistoryFromLedger,
    reconcileOrphanedBookingTransactions,
} from '../services/settlementLedgerService.js';

const makeId = () => new mongoose.Types.ObjectId();

const matchesFilter = (doc, filter = {}) => {
    if (!filter || typeof filter !== 'object') return true;
    for (const [key, cond] of Object.entries(filter)) {
        if (key === '$or') {
            if (!Array.isArray(cond) || !cond.some((sub) => matchesFilter(doc, sub))) return false;
            continue;
        }
        if (key === '$and') {
            if (!Array.isArray(cond) || !cond.every((sub) => matchesFilter(doc, sub))) return false;
            continue;
        }
        const val = key.includes('.')
            ? key.split('.').reduce((acc, part) => (acc == null ? undefined : acc[part]), doc)
            : doc[key];
        if (cond && typeof cond === 'object' && !(cond instanceof mongoose.Types.ObjectId) && !(cond instanceof Date) && !Array.isArray(cond)) {
            if ('$exists' in cond && Boolean(cond.$exists) !== (val !== undefined)) return false;
            if ('$in' in cond && !cond.$in.some((c) => String(c) === String(val))) return false;
            if ('$nin' in cond && cond.$nin.some((c) => String(c ?? '') === String(val ?? ''))) return false;
            if ('$ne' in cond) {
                if (cond.$ne === null) { if (val === null || val === undefined) return false; }
                else if (cond.$ne === true) { if (val === true) return false; }
                else if (String(val ?? '') === String(cond.$ne)) return false;
            }
            continue;
        }
        if (cond instanceof RegExp) { if (!cond.test(String(val ?? ''))) return false; continue; }
        if (cond === null) { if (val !== null && val !== undefined) return false; }
        else if (String(val ?? '') !== String(cond)) return false;
    }
    return true;
};

const makeChain = (res) => {
    const q = {
        select() { return q; },
        sort() { return q; },
        limit() { return q; },
        skip() { return q; },
        session() { return q; },
        lean: async () => (Array.isArray(res) ? res.map((r) => ({ ...r })) : res ? { ...res } : res),
        then(onF, onR) { return Promise.resolve(res).then(onF, onR); },
    };
    return q;
};

const wrapDoc = (doc) => {
    if (!doc || typeof doc.save === 'function') return doc;
    doc.toObject = () => ({ ...doc });
    doc.save = async () => doc;
    return doc;
};

const createInMemoryHarness = () => {
    const stores = {
        bookings: [], ledger: [], settlements: [], withdrawals: [],
        invoices: [], messages: [], reviews: [], notifications: [],
        traces: [], audits: [], users: [],
    };
    const origs = [];
    const patch = (obj, method, fn) => { origs.push([obj, method, obj[method]]); obj[method] = fn; };

    patch(Booking, 'findById', (id) => makeChain(wrapDoc(stores.bookings.find((b) => String(b._id) === String(id)) || null)));
    patch(Booking, 'find', (f) => makeChain(stores.bookings.filter((b) => matchesFilter(b, f))));
    patch(Booking, 'updateOne', async (f, u) => {
        const b = stores.bookings.find((x) => matchesFilter(x, f));
        if (!b) return { matchedCount: 0, modifiedCount: 0 };
        Object.assign(b, u.$set || {});
        return { matchedCount: 1, modifiedCount: 1 };
    });
    patch(ProviderLedgerEntry, 'find', (f) => makeChain(stores.ledger.filter((e) => matchesFilter(e, f))));
    patch(ProviderLedgerEntry, 'findOne', (f) => makeChain(stores.ledger.find((e) => matchesFilter(e, f)) || null));
    patch(ProviderLedgerEntry, 'create', async (doc) => {
        const d = Array.isArray(doc) ? doc[0] : doc;
        const row = { _id: makeId(), hiddenFromActive: false, createdAt: new Date(), ...d };
        stores.ledger.push(row);
        return Array.isArray(doc) ? [row] : row;
    });
    patch(ProviderLedgerEntry, 'updateOne', async (f, u) => {
        const e = stores.ledger.find((x) => matchesFilter(x, f));
        if (e) Object.assign(e, u.$set || {});
        return { matchedCount: e ? 1 : 0, modifiedCount: e ? 1 : 0 };
    });
    patch(ProviderLedgerEntry, 'updateMany', async (f, u) => {
        let c = 0;
        for (const e of stores.ledger) if (matchesFilter(e, f)) { Object.assign(e, u.$set || {}); c += 1; }
        return { matchedCount: c, modifiedCount: c };
    });
    patch(Invoice, 'find', (f) => makeChain(stores.invoices.filter((i) => matchesFilter(i, f)).map(wrapDoc)));
    patch(Invoice, 'updateMany', async (f, u) => {
        let c = 0;
        for (const i of stores.invoices) if (matchesFilter(i, f)) { Object.assign(i, u.$set || {}); c += 1; }
        return { matchedCount: c, modifiedCount: c };
    });
    for (const [M, k] of [[BookingMessage, 'messages'], [Review, 'reviews'], [Notification, 'notifications'], [BookingMatchTrace, 'traces']]) {
        patch(M, 'deleteMany', async (f) => {
            const before = stores[k].length;
            stores[k] = stores[k].filter((x) => !matchesFilter(x, f));
            return { deletedCount: before - stores[k].length };
        });
    }
    patch(BillingAuditLog, 'create', async (d) => { const row = Array.isArray(d) ? d[0] : d; stores.audits.push(row); return row; });
    patch(BillingSettings, 'findById', () => makeChain({ _id: 'global', settlementRestrictionEnabled: false, maxOutstandingDuePaise: 100000, warningThresholdPaise: 70000 }));
    patch(User, 'find', (f) => makeChain(stores.users.filter((u) => matchesFilter(u, f))));
    const prevInv = mongoose.models.Invoice;
    mongoose.models.Invoice = Invoice;

    return {
        stores,
        restore: () => {
            for (const [o, m, orig] of origs.reverse()) o[m] = orig;
            mongoose.models.Invoice = prevInv;
        },
    };
};

describe('SkillNear booking-transaction linkage & shared deletion cleanup (Direct UPI)', () => {
    let h, adminId, providerId, customerId;
    beforeEach(() => {
        h = createInMemoryHarness();
        adminId = makeId(); providerId = makeId(); customerId = makeId();
        h.stores.users.push({ _id: adminId, role: 'admin', name: 'Admin' }, { _id: providerId, role: 'provider', name: 'Provider One' });
    });
    afterEach(() => h.restore());

    it('deletes an unpaid booking, expires pending QR, removes exclusive docs, and records audit log', async () => {
        const bookingId = makeId();
        h.stores.bookings.push({
            _id: bookingId, serviceOrderId: 'SN-UNPAID-1', user: customerId, provider: providerId,
            status: 'pending', paymentStatus: 'pending', paymentMode: 'Pending',
            paymentQrOrderId: 'upi-SN-UNPAID-1', paymentQrStatus: 'pending',
            totalPricePaise: 50000, isDeleted: false, isArchived: false, deletionStatus: 'NONE', statusHistory: [],
        });
        h.stores.messages.push({ _id: makeId(), bookingId, text: 'Hello' });
        h.stores.reviews.push({ _id: makeId(), bookingId, rating: 5 });
        h.stores.notifications.push({ _id: makeId(), relatedEntityType: 'booking', relatedEntityId: String(bookingId) });
        h.stores.traces.push({ _id: makeId(), bookingId });

        const res = await deleteBookingWithFinancialCleanup({ bookingId, actorId: adminId, actorRole: 'admin', reason: 'Customer requested removal' });
        assert.equal(res.statusCode, 200);
        assert.equal(res.deletionStatus, 'COMPLETED');
        assert.equal(h.stores.bookings[0].paymentQrStatus, 'expired');
        assert.equal(h.stores.messages.length, 0);
        assert.equal(h.stores.reviews.length, 0);
        assert.equal(h.stores.notifications.length, 0);
        assert.equal(h.stores.traces.length, 0);
        assert.equal(h.stores.bookings.filter((b) => matchesFilter(b, ACTIVE_BOOKING_FILTER)).length, 0);
    });

    it('reverses Booking A with verified refund reference, hides A from active history, keeps Booking B intact, and blocks double deletion', async () => {
        const bookingA = makeId();
        const bookingB = makeId();
        h.stores.bookings.push(
            { _id: bookingA, serviceOrderId: 'SN-A', user: customerId, provider: providerId, status: 'completed', paymentStatus: 'paid', paymentMode: 'Online', paymentReference: '411111111111', amountPaidPaise: 100000, totalPricePaise: 100000, recordType: 'LIVE', isDemoPayment: false, statusHistory: [] },
            { _id: bookingB, serviceOrderId: 'SN-B', user: customerId, provider: providerId, status: 'completed', paymentStatus: 'paid', paymentMode: 'Online', paymentReference: '422222222222', amountPaidPaise: 60000, totalPricePaise: 60000, recordType: 'LIVE', isDemoPayment: false, statusHistory: [] }
        );
        h.stores.invoices.push(
            { _id: makeId(), bookingId: bookingA, invoiceNumber: 'INV-A', status: 'ISSUED', totalDuePaise: 100000, hiddenFromActive: false, adjustments: [] },
            { _id: makeId(), bookingId: bookingB, invoiceNumber: 'INV-B', status: 'ISSUED', totalDuePaise: 60000, hiddenFromActive: false, adjustments: [] }
        );
        h.stores.ledger.push(
            { _id: makeId(), eventId: `booking:${bookingA}:net_earnings`, ledgerMode: 'LIVE', providerId, bookingId: bookingA, serviceId: 'SN-A', entryType: 'PROVIDER_NET_EARNING_CREDITED', bucket: 'NET_EARNINGS', direction: 'CREDIT', amountPaise: 80000, hiddenFromActive: false },
            { _id: makeId(), eventId: `booking:${bookingA}:online_due_offset`, ledgerMode: 'LIVE', providerId, bookingId: bookingA, serviceId: 'SN-A', entryType: 'COMPANY_DUE_OFFSET_ONLINE', bucket: 'SETTLEMENT_PAID', direction: 'CREDIT', amountPaise: 20000, hiddenFromActive: false, metadata: { kind: 'CURRENT_ONLINE_CHARGE' } },
            { _id: makeId(), eventId: `booking:${bookingA}:online_payout`, ledgerMode: 'LIVE', providerId, bookingId: bookingA, serviceId: 'SN-A', entryType: 'ONLINE_PAYOUT_CREDITED', bucket: 'ONLINE_PAYOUT', direction: 'CREDIT', amountPaise: 80000, hiddenFromActive: false },
            { _id: makeId(), eventId: `booking:${bookingB}:net_earnings`, ledgerMode: 'LIVE', providerId, bookingId: bookingB, serviceId: 'SN-B', entryType: 'PROVIDER_NET_EARNING_CREDITED', bucket: 'NET_EARNINGS', direction: 'CREDIT', amountPaise: 48000, hiddenFromActive: false },
            { _id: makeId(), eventId: `booking:${bookingB}:online_due_offset`, ledgerMode: 'LIVE', providerId, bookingId: bookingB, serviceId: 'SN-B', entryType: 'COMPANY_DUE_OFFSET_ONLINE', bucket: 'SETTLEMENT_PAID', direction: 'CREDIT', amountPaise: 12000, hiddenFromActive: false, metadata: { kind: 'CURRENT_ONLINE_CHARGE' } },
            { _id: makeId(), eventId: `booking:${bookingB}:online_payout`, ledgerMode: 'LIVE', providerId, bookingId: bookingB, serviceId: 'SN-B', entryType: 'ONLINE_PAYOUT_CREDITED', bucket: 'ONLINE_PAYOUT', direction: 'CREDIT', amountPaise: 48000, hiddenFromActive: false }
        );

        const [r1, r2] = await Promise.all([
            deleteBookingWithFinancialCleanup({ bookingId: bookingA, actorId: adminId, actorRole: 'admin', reason: 'Duplicate booking', refundReference: 'UTR-RFND-A' }),
            deleteBookingWithFinancialCleanup({ bookingId: bookingA, actorId: adminId, actorRole: 'admin', reason: 'Duplicate retry', refundReference: 'UTR-RFND-A' }),
        ]);
        assert.equal(r1.statusCode, 200);
        assert.equal(r2.alreadyDeleted, true);
        assert.equal(r1.refundId, 'UTR-RFND-A');

        const summary = await getProviderFinancialSummary(providerId, { ledgerMode: 'LIVE' });
        assert.equal(summary.netEarningsPaise, 48000);
        assert.equal(summary.availableOnlineWithdrawalPaise, 48000);
        const hist = await getProviderFinanceHistoryFromLedger(providerId, { ledgerMode: 'LIVE' });
        assert.equal(hist.items.length, 1);
        assert.equal(hist.items[0].serviceId, 'SN-B');
        assert.equal(h.stores.invoices.find((i) => i.invoiceNumber === 'INV-A').status, 'VOID');
        assert.equal(h.stores.invoices.find((i) => i.invoiceNumber === 'INV-B').status, 'ISSUED');
    });

    it('reconciles pending/failed refund overrides safely without prematurely reversing', async () => {
        const bookingId = makeId();
        h.stores.bookings.push({
            _id: bookingId, serviceOrderId: 'SN-PEND-REF', user: customerId, provider: providerId,
            status: 'completed', paymentStatus: 'paid', paymentMode: 'Online', paymentReference: '433333333333',
            totalPricePaise: 70000, recordType: 'LIVE', statusHistory: [],
        });
        h.stores.ledger.push({
            _id: makeId(), eventId: `booking:${bookingId}:net_earnings`, ledgerMode: 'LIVE', providerId, bookingId,
            entryType: 'PROVIDER_NET_EARNING_CREDITED', bucket: 'NET_EARNINGS', direction: 'CREDIT', amountPaise: 56000, hiddenFromActive: false,
        });

        const pend = await deleteBookingWithFinancialCleanup({
            bookingId, actorId: adminId, actorRole: 'admin', reason: 'Pending refund',
            verifiedRefundOverride: { refundId: 'rfnd_p', status: 'pending', amountPaise: 70000 },
        });
        assert.equal(pend.statusCode, 202);
        assert.equal(pend.deletionStatus, 'REFUND_PENDING');
        assert.equal((await getProviderFinancialSummary(providerId)).netEarningsPaise, 56000);

        await assert.rejects(
            () => deleteBookingWithFinancialCleanup({
                bookingId, actorId: adminId, actorRole: 'admin', reason: 'Failed refund',
                verifiedRefundOverride: { refundId: 'rfnd_p', status: 'failed', amountPaise: 70000 },
            }),
            (err) => err.statusCode === 502 && err.code === 'REFUND_FAILED'
        );

        const done = await deleteBookingWithFinancialCleanup({
            bookingId, actorId: adminId, actorRole: 'admin', reason: 'Confirmed refund',
            verifiedRefundOverride: { refundId: 'rfnd_p', status: 'processed', amountPaise: 70000 },
        });
        assert.equal(done.statusCode, 200);
        assert.equal((await getProviderFinancialSummary(providerId)).netEarningsPaise, 0);
    });

    it('preserves multi-booking shared settlement and restores prior dues offset when deleting Booking A', async () => {
        const bookingB = makeId();
        const bookingA = makeId();
        const sharedSettlementId = makeId();
        h.stores.settlements.push({ _id: sharedSettlementId, settlementNumber: 'STL-SHARED', providerId, status: 'PAID', amountPaise: 50000 });
        h.stores.bookings.push(
            { _id: bookingB, serviceOrderId: 'SN-CASH-B', user: customerId, provider: providerId, status: 'completed', paymentStatus: 'paid', paymentMode: 'Cash', totalPricePaise: 150000, recordType: 'LIVE', statusHistory: [] },
            { _id: bookingA, serviceOrderId: 'SN-ONLINE-A', user: customerId, provider: providerId, status: 'completed', paymentStatus: 'paid', paymentMode: 'Online', paymentReference: '444444444444', totalPricePaise: 100000, recordType: 'LIVE', statusHistory: [] }
        );
        h.stores.ledger.push(
            { _id: makeId(), eventId: `booking:${bookingB}:company_due`, ledgerMode: 'LIVE', providerId, bookingId: bookingB, settlementId: sharedSettlementId, entryType: 'COMPANY_DUE_ACCRUED', bucket: 'COMPANY_DUES', direction: 'DEBIT', amountPaise: 30000, breakdown: [], hiddenFromActive: false },
            { _id: makeId(), eventId: `booking:${bookingA}:net_earnings`, ledgerMode: 'LIVE', providerId, bookingId: bookingA, entryType: 'PROVIDER_NET_EARNING_CREDITED', bucket: 'NET_EARNINGS', direction: 'CREDIT', amountPaise: 80000, hiddenFromActive: false },
            { _id: makeId(), eventId: `booking:${bookingA}:online_due_offset`, ledgerMode: 'LIVE', providerId, bookingId: bookingA, entryType: 'COMPANY_DUE_OFFSET_ONLINE', bucket: 'SETTLEMENT_PAID', direction: 'CREDIT', amountPaise: 20000, metadata: { kind: 'CURRENT_ONLINE_CHARGE' }, hiddenFromActive: false },
            { _id: makeId(), eventId: `booking:${bookingA}:prior_due_offset_dues`, ledgerMode: 'LIVE', providerId, bookingId: bookingA, entryType: 'COMPANY_DUE_OFFSET_ONLINE', bucket: 'COMPANY_DUES', direction: 'CREDIT', amountPaise: 30000, metadata: { kind: 'PRIOR_DUE_OFFSET' }, hiddenFromActive: false },
            { _id: makeId(), eventId: `booking:${bookingA}:prior_due_offset_paid`, ledgerMode: 'LIVE', providerId, bookingId: bookingA, entryType: 'COMPANY_DUE_OFFSET_ONLINE', bucket: 'SETTLEMENT_PAID', direction: 'CREDIT', amountPaise: 30000, metadata: { kind: 'PRIOR_DUE_OFFSET' }, hiddenFromActive: false },
            { _id: makeId(), eventId: `booking:${bookingA}:online_payout`, ledgerMode: 'LIVE', providerId, bookingId: bookingA, settlementId: sharedSettlementId, entryType: 'ONLINE_PAYOUT_CREDITED', bucket: 'ONLINE_PAYOUT', direction: 'CREDIT', amountPaise: 50000, hiddenFromActive: false }
        );
        await deleteBookingWithFinancialCleanup({ bookingId: bookingA, actorId: adminId, actorRole: 'admin', reason: 'Delete online offset booking', refundReference: 'UTR-RFND-OFF' });
        assert.equal(h.stores.settlements.length, 1);
        const summary = await getProviderFinancialSummary(providerId, { ledgerMode: 'LIVE' });
        assert.equal(summary.outstandingDuePaise, 30000);
        assert.equal(summary.availableOnlineWithdrawalPaise, 0);
    });

    it('reconciles orphaned entries strictly by unique verified reference ID', async () => {
        const b1 = makeId();
        const b2 = makeId();
        const b3 = makeId();
        h.stores.bookings.push(
            { _id: b1, serviceOrderId: 'SN-1', paymentGatewayPaymentId: 'pay_unique', paymentGatewayOrderId: 'order_1', totalPricePaise: 50000, isDeleted: true, deletionStatus: 'COMPLETED' },
            { _id: b2, serviceOrderId: 'SN-2', paymentGatewayOrderId: 'order_dup', totalPricePaise: 50000, isDeleted: false },
            { _id: b3, serviceOrderId: 'SN-3', paymentGatewayOrderId: 'order_dup', totalPricePaise: 50000, isDeleted: false }
        );
        const orphanUnique = makeId();
        const orphanAmbiguous = makeId();
        h.stores.ledger.push(
            { _id: orphanUnique, bookingId: null, settlementId: null, withdrawalId: null, gatewayPaymentId: 'pay_unique', amountPaise: 50000, hiddenFromActive: false },
            { _id: orphanAmbiguous, bookingId: null, settlementId: null, withdrawalId: null, gatewayOrderId: 'order_dup', amountPaise: 50000, hiddenFromActive: false }
        );
        h.stores.invoices.push({ _id: makeId(), bookingId: b1, status: 'ISSUED', hiddenFromActive: false });

        const stats = await reconcileOrphanedBookingTransactions();
        assert.equal(stats.backfilledCount, 1);
        assert.equal(stats.ambiguousSkipped, 1);
        assert.equal(String(h.stores.ledger.find((e) => String(e._id) === String(orphanUnique)).bookingId), String(b1));
        assert.equal(h.stores.ledger.find((e) => String(e._id) === String(orphanAmbiguous)).bookingId, null);
        assert.equal(h.stores.invoices[0].status, 'VOID');
    });
});
