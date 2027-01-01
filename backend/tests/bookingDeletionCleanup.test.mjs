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
import { setRazorpayClientOverride } from '../services/paymentGatewayService.js';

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

        if (
            cond &&
            typeof cond === 'object' &&
            !(cond instanceof mongoose.Types.ObjectId) &&
            !(cond instanceof Date) &&
            !Array.isArray(cond)
        ) {
            if ('$exists' in cond) {
                const exists = val !== undefined;
                if (Boolean(cond.$exists) !== exists) return false;
            }
            if ('$in' in cond) {
                const strVal = val instanceof mongoose.Types.ObjectId ? String(val) : val;
                if (!cond.$in.some((c) => (c instanceof mongoose.Types.ObjectId ? String(c) : c) === strVal)) {
                    return false;
                }
            }
            if ('$nin' in cond) {
                const normVal = val === undefined ? null : val instanceof mongoose.Types.ObjectId ? String(val) : val;
                if (cond.$nin.some((c) => (c === undefined ? null : c instanceof mongoose.Types.ObjectId ? String(c) : c) === normVal)) {
                    return false;
                }
            }
            if ('$ne' in cond) {
                if (cond.$ne === null) {
                    if (val === null || val === undefined) return false;
                } else if (cond.$ne === true) {
                    if (val === true) return false;
                } else if (String(val ?? '') === String(cond.$ne)) {
                    return false;
                }
            }
            continue;
        }
        if (cond instanceof RegExp) {
            if (!cond.test(String(val ?? ''))) return false;
            continue;
        }
        if (cond === null) {
            if (val !== null && val !== undefined) return false;
        } else if (String(val ?? '') !== String(cond)) {
            return false;
        }
    }
    return true;
};

const applyUpdate = (doc, update = {}) => {
    if (update.$set) {
        for (const [k, v] of Object.entries(update.$set)) {
            const parts = k.split('.');
            let cur = doc;
            for (let i = 0; i < parts.length - 1; i++) {
                if (!cur[parts[i]] || typeof cur[parts[i]] !== 'object') cur[parts[i]] = {};
                cur = cur[parts[i]];
            }
            cur[parts[parts.length - 1]] = v;
        }
    }
    if (update.$inc) {
        for (const [k, v] of Object.entries(update.$inc)) {
            doc[k] = Number(doc[k] || 0) + Number(v);
        }
    }
    if (update.$push) {
        for (const [k, v] of Object.entries(update.$push)) {
            if (!Array.isArray(doc[k])) doc[k] = [];
            doc[k].push(v);
        }
    }
};

const wrapQuery = (getValue) => {
    const q = {
        select() { return q; },
        sort() { return q; },
        limit() { return q; },
        session() { return q; },
        lean() {
            const res = getValue();
            return Promise.resolve(Array.isArray(res) ? res.map((x) => ({ ...x })) : res ? { ...res } : res);
        },
        then(resolve, reject) {
            return Promise.resolve(getValue()).then(resolve, reject);
        },
    };
    return q;
};

const attachSave = (store, doc) => {
    if (!doc || typeof doc !== 'object') return doc;
    doc.toObject = () => ({ ...doc, toObject: undefined, save: undefined });
    doc.save = async () => {
        const idx = store.findIndex((x) => String(x._id) === String(doc._id));
        const clean = { ...doc };
        delete clean.toObject;
        delete clean.save;
        if (idx >= 0) store[idx] = clean;
        else store.push(clean);
        return doc;
    };
    return doc;
};

const createInMemoryHarness = () => {
    const stores = {
        bookings: [],
        ledger: [],
        settlements: [],
        withdrawals: [],
        invoices: [],
        messages: [],
        reviews: [],
        notifications: [],
        traces: [],
        audits: [],
        users: [],
    };
    const origs = [];
    const patch = (obj, method, fn) => {
        origs.push([obj, method, obj[method]]);
        obj[method] = fn;
    };

    const installCollection = (Model, store, { uniqueField = null } = {}) => {
        patch(Model, 'find', (filter = {}) =>
            wrapQuery(() => store.filter((d) => matchesFilter(d, filter)).map((d) => attachSave(store, { ...d })))
        );
        patch(Model, 'findOne', (filter = {}) =>
            wrapQuery(() => {
                const found = store.find((d) => matchesFilter(d, filter));
                return found ? attachSave(store, { ...found }) : null;
            })
        );
        patch(Model, 'findById', (id) =>
            wrapQuery(() => {
                const found = store.find((d) => String(d._id) === String(id));
                return found ? attachSave(store, { ...found }) : null;
            })
        );
        patch(Model, 'create', async (docOrArr) => {
            const list = Array.isArray(docOrArr) ? docOrArr : [docOrArr];
            const inserted = [];
            for (const raw of list) {
                if (uniqueField && store.some((d) => d[uniqueField] === raw[uniqueField])) {
                    const err = new Error(`Duplicate key on ${uniqueField}`);
                    err.code = 11000;
                    throw err;
                }
                const created = {
                    _id: raw._id || makeId(),
                    hiddenFromActive: false,
                    createdAt: raw.createdAt || new Date(),
                    ...raw,
                };
                store.push(created);
                inserted.push(attachSave(store, { ...created }));
            }
            return Array.isArray(docOrArr) ? inserted : inserted[0];
        });
        patch(Model, 'updateOne', (filter, update) =>
            wrapQuery(() => {
                const found = store.find((d) => matchesFilter(d, filter));
                if (found) applyUpdate(found, update);
                return { matchedCount: found ? 1 : 0, modifiedCount: found ? 1 : 0 };
            })
        );
        patch(Model, 'updateMany', (filter, update) =>
            wrapQuery(() => {
                let count = 0;
                for (const d of store) {
                    if (matchesFilter(d, filter)) {
                        applyUpdate(d, update);
                        count += 1;
                    }
                }
                return { matchedCount: count, modifiedCount: count };
            })
        );
        patch(Model, 'deleteMany', (filter = {}) =>
            wrapQuery(() => {
                const before = store.length;
                for (let i = store.length - 1; i >= 0; i--) {
                    if (matchesFilter(store[i], filter)) store.splice(i, 1);
                }
                return { deletedCount: before - store.length };
            })
        );
        patch(Model, 'countDocuments', (filter = {}) =>
            wrapQuery(() => store.filter((d) => matchesFilter(d, filter)).length)
        );
    };

    installCollection(Booking, stores.bookings);
    installCollection(ProviderLedgerEntry, stores.ledger, { uniqueField: 'eventId' });
    installCollection(ProviderSettlement, stores.settlements);
    installCollection(Withdrawal, stores.withdrawals);
    installCollection(Invoice, stores.invoices);
    installCollection(BookingMessage, stores.messages);
    installCollection(Review, stores.reviews);
    installCollection(Notification, stores.notifications);
    installCollection(BookingMatchTrace, stores.traces);
    installCollection(BillingAuditLog, stores.audits);
    installCollection(User, stores.users);

    patch(BillingSettings, 'findById', () => wrapQuery(() => null));

    const prevModels = mongoose.models.Invoice;
    mongoose.models.Invoice = Invoice;

    return {
        stores,
        restore: () => {
            for (const [obj, method, orig] of origs.reverse()) {
                obj[method] = orig;
            }
            mongoose.models.Invoice = prevModels;
            setRazorpayClientOverride(null);
        },
    };
};

describe('SkillNear booking-transaction linkage & shared deletion cleanup', () => {
    let h;
    let adminId;
    let providerId;
    let customerId;
    let prevKeyId;
    let prevKeySecret;

    beforeEach(() => {
        h = createInMemoryHarness();
        adminId = makeId();
        providerId = makeId();
        customerId = makeId();
        prevKeyId = process.env.RAZORPAY_KEY_ID;
        prevKeySecret = process.env.RAZORPAY_KEY_SECRET;
        process.env.RAZORPAY_KEY_ID = 'rzp_test_unit_key';
        process.env.RAZORPAY_KEY_SECRET = 'rzp_test_unit_secret';
        h.stores.users.push({ _id: adminId, role: 'admin', name: 'Admin' });
        h.stores.users.push({ _id: providerId, role: 'provider', name: 'Provider One' });
    });

    afterEach(() => {
        h.restore();
        if (prevKeyId === undefined) delete process.env.RAZORPAY_KEY_ID;
        else process.env.RAZORPAY_KEY_ID = prevKeyId;
        if (prevKeySecret === undefined) delete process.env.RAZORPAY_KEY_SECRET;
        else process.env.RAZORPAY_KEY_SECRET = prevKeySecret;
    });

    it('deletes an unpaid booking, closes pending QR, removes exclusive docs, and records audit log', async () => {
        const closedQrs = [];
        setRazorpayClientOverride({
            qrCode: {
                close: async (id) => {
                    closedQrs.push(id);
                    return { id, status: 'closed' };
                },
            },
        });

        const bookingId = makeId();
        h.stores.bookings.push({
            _id: bookingId,
            serviceOrderId: 'SN-UNPAID-1',
            user: customerId,
            provider: providerId,
            status: 'pending',
            paymentStatus: 'pending',
            paymentMode: 'Pending',
            paymentQrOrderId: 'qr_pending_1',
            paymentQrStatus: 'pending',
            totalPricePaise: 50000,
            isDeleted: false,
            isArchived: false,
            deletionStatus: 'NONE',
            statusHistory: [],
        });
        h.stores.messages.push({ _id: makeId(), bookingId, text: 'Hello' });
        h.stores.reviews.push({ _id: makeId(), bookingId, rating: 5 });
        h.stores.notifications.push({ _id: makeId(), relatedEntityType: 'booking', relatedEntityId: String(bookingId) });
        h.stores.traces.push({ _id: makeId(), bookingId });

        const res = await deleteBookingWithFinancialCleanup({
            bookingId,
            actorId: adminId,
            actorRole: 'admin',
            reason: 'Customer requested removal',
        });

        assert.equal(res.statusCode, 200);
        assert.equal(res.completed, true);
        assert.equal(res.deletionStatus, 'COMPLETED');
        assert.deepEqual(closedQrs, ['qr_pending_1']);
        assert.equal(h.stores.messages.length, 0);
        assert.equal(h.stores.reviews.length, 0);
        assert.equal(h.stores.notifications.length, 0);
        assert.equal(h.stores.traces.length, 0);
        assert.equal(h.stores.audits.length, 1);
        assert.equal(h.stores.audits[0].action, 'BOOKING_DELETED_WITH_CLEANUP');
        assert.equal(h.stores.bookings.filter((b) => matchesFilter(b, ACTIVE_BOOKING_FILTER)).length, 0);
    });

    it('refunds Booking A via Razorpay, hides A from active history, zeroes only A totals, and keeps Booking B intact', async () => {
        const refundCalls = [];
        setRazorpayClientOverride({
            payments: {
                fetchMultipleRefund: async () => ({ items: [] }),
                fetch: async (id) => ({ id, status: 'captured', amount: 100000, currency: 'INR' }),
                refund: async (payId, body) => {
                    refundCalls.push({ payId, body });
                    return { id: 'rfnd_A_1', payment_id: payId, amount: body.amount, status: 'processed', currency: 'INR' };
                },
            },
        });

        const bookingA = makeId();
        const bookingB = makeId();
        h.stores.bookings.push(
            {
                _id: bookingA,
                serviceOrderId: 'SN-A',
                user: customerId,
                provider: providerId,
                status: 'completed',
                paymentStatus: 'paid',
                paymentMode: 'Online',
                paymentGateway: 'RAZORPAY',
                paymentGatewayOrderId: 'order_A',
                paymentGatewayPaymentId: 'pay_A',
                paymentGatewayAmountPaise: 100000,
                amountPaidPaise: 100000,
                totalPricePaise: 100000,
                recordType: 'LIVE',
                isDemoPayment: false,
                statusHistory: [],
            },
            {
                _id: bookingB,
                serviceOrderId: 'SN-B',
                user: customerId,
                provider: providerId,
                status: 'completed',
                paymentStatus: 'paid',
                paymentMode: 'Online',
                paymentGateway: 'RAZORPAY',
                paymentGatewayOrderId: 'order_B',
                paymentGatewayPaymentId: 'pay_B',
                paymentGatewayAmountPaise: 60000,
                amountPaidPaise: 60000,
                totalPricePaise: 60000,
                recordType: 'LIVE',
                isDemoPayment: false,
                statusHistory: [],
            }
        );

        h.stores.invoices.push(
            { _id: makeId(), bookingId: bookingA, invoiceNumber: 'INV-A', status: 'ISSUED', totalDuePaise: 100000, hiddenFromActive: false, adjustments: [] },
            { _id: makeId(), bookingId: bookingB, invoiceNumber: 'INV-B', status: 'ISSUED', totalDuePaise: 60000, hiddenFromActive: false, adjustments: [] }
        );

        h.stores.ledger.push(
            { _id: makeId(), eventId: `booking:${bookingA}:net_earnings`, ledgerMode: 'LIVE', providerId, bookingId: bookingA, serviceId: 'SN-A', gatewayOrderId: 'order_A', gatewayPaymentId: 'pay_A', entryType: 'PROVIDER_NET_EARNING_CREDITED', bucket: 'NET_EARNINGS', direction: 'CREDIT', amountPaise: 80000, hiddenFromActive: false },
            { _id: makeId(), eventId: `booking:${bookingA}:online_due_offset`, ledgerMode: 'LIVE', providerId, bookingId: bookingA, serviceId: 'SN-A', gatewayOrderId: 'order_A', gatewayPaymentId: 'pay_A', entryType: 'COMPANY_DUE_OFFSET_ONLINE', bucket: 'SETTLEMENT_PAID', direction: 'CREDIT', amountPaise: 20000, hiddenFromActive: false, metadata: { kind: 'CURRENT_ONLINE_CHARGE' } },
            { _id: makeId(), eventId: `booking:${bookingA}:online_payout`, ledgerMode: 'LIVE', providerId, bookingId: bookingA, serviceId: 'SN-A', gatewayOrderId: 'order_A', gatewayPaymentId: 'pay_A', entryType: 'ONLINE_PAYOUT_CREDITED', bucket: 'ONLINE_PAYOUT', direction: 'CREDIT', amountPaise: 80000, hiddenFromActive: false },
            { _id: makeId(), eventId: `booking:${bookingB}:net_earnings`, ledgerMode: 'LIVE', providerId, bookingId: bookingB, serviceId: 'SN-B', gatewayOrderId: 'order_B', gatewayPaymentId: 'pay_B', entryType: 'PROVIDER_NET_EARNING_CREDITED', bucket: 'NET_EARNINGS', direction: 'CREDIT', amountPaise: 48000, hiddenFromActive: false },
            { _id: makeId(), eventId: `booking:${bookingB}:online_due_offset`, ledgerMode: 'LIVE', providerId, bookingId: bookingB, serviceId: 'SN-B', gatewayOrderId: 'order_B', gatewayPaymentId: 'pay_B', entryType: 'COMPANY_DUE_OFFSET_ONLINE', bucket: 'SETTLEMENT_PAID', direction: 'CREDIT', amountPaise: 12000, hiddenFromActive: false, metadata: { kind: 'CURRENT_ONLINE_CHARGE' } },
            { _id: makeId(), eventId: `booking:${bookingB}:online_payout`, ledgerMode: 'LIVE', providerId, bookingId: bookingB, serviceId: 'SN-B', gatewayOrderId: 'order_B', gatewayPaymentId: 'pay_B', entryType: 'ONLINE_PAYOUT_CREDITED', bucket: 'ONLINE_PAYOUT', direction: 'CREDIT', amountPaise: 48000, hiddenFromActive: false }
        );

        // Concurrent deletion attempts must issue EXACTLY ONE refund and ONE reversal set
        const [r1, r2] = await Promise.all([
            deleteBookingWithFinancialCleanup({ bookingId: bookingA, actorId: adminId, actorRole: 'admin', reason: 'Duplicate booking' }),
            deleteBookingWithFinancialCleanup({ bookingId: bookingA, actorId: adminId, actorRole: 'admin', reason: 'Duplicate booking retry' }),
        ]);

        assert.equal(refundCalls.length, 1);
        assert.equal(r1.statusCode, 200);
        assert.equal(r2.alreadyDeleted, true);
        assert.equal(r1.refundId, 'rfnd_A_1');

        const summary = await getProviderFinancialSummary(providerId, { ledgerMode: 'LIVE' });
        assert.equal(summary.netEarningsPaise, 48000);
        assert.equal(summary.settlementsPaidPaise, 12000);
        assert.equal(summary.onlineChargesRetainedPaise, 12000);
        assert.equal(summary.availableOnlineWithdrawalPaise, 48000);
        assert.equal(summary.recoverableBalancePaise, 0);

        const hist = await getProviderFinanceHistoryFromLedger(providerId, { ledgerMode: 'LIVE' });
        assert.equal(hist.items.length, 1);
        assert.equal(hist.items[0].serviceId, 'SN-B');

        const invA = h.stores.invoices.find((i) => i.invoiceNumber === 'INV-A');
        const invB = h.stores.invoices.find((i) => i.invoiceNumber === 'INV-B');
        assert.equal(invA.status, 'VOID');
        assert.equal(invA.hiddenFromActive, true);
        assert.equal(invA.gatewayRefundId, 'rfnd_A_1');
        assert.equal(invB.status, 'ISSUED');
        assert.equal(invB.hiddenFromActive, false);
    });

    it('never refunds twice when booking is already refunded at Razorpay', async () => {
        let refundInvoked = false;
        setRazorpayClientOverride({
            payments: {
                fetchMultipleRefund: async () => ({
                    items: [{ id: 'rfnd_existing', amount: 50000, status: 'processed' }],
                }),
                fetch: async () => { throw new Error('Should not refetch when processed refund already covers amount'); },
                refund: async () => { refundInvoked = true; throw new Error('Must not refund twice'); },
            },
        });

        const bookingId = makeId();
        h.stores.bookings.push({
            _id: bookingId,
            serviceOrderId: 'SN-REFUNDED',
            user: customerId,
            provider: providerId,
            status: 'completed',
            paymentStatus: 'paid',
            paymentMode: 'Online',
            paymentGateway: 'RAZORPAY',
            paymentGatewayPaymentId: 'pay_already_ref',
            paymentGatewayAmountPaise: 50000,
            totalPricePaise: 50000,
            recordType: 'LIVE',
            statusHistory: [],
        });

        const res = await deleteBookingWithFinancialCleanup({
            bookingId,
            actorId: adminId,
            actorRole: 'admin',
            reason: 'Already refunded booking cleanup',
        });

        assert.equal(refundInvoked, false);
        assert.equal(res.refundId, 'rfnd_existing');
        assert.equal(res.deletionStatus, 'COMPLETED');
    });

    it('handles pending and failed refunds safely without prematurely reversing or deleting', async () => {
        let state = 'pending';
        setRazorpayClientOverride({
            payments: {
                fetchMultipleRefund: async () =>
                    state === 'pending'
                        ? { items: [] }
                        : state === 'retry_pending'
                        ? { items: [{ id: 'rfnd_pend_1', amount: 70000, status: 'pending' }] }
                        : { items: [{ id: 'rfnd_pend_1', amount: 70000, status: 'processed' }] },
                fetch: async (id) => ({ id, status: 'captured', amount: 70000, currency: 'INR' }),
                refund: async (payId) => ({
                    id: 'rfnd_pend_1',
                    payment_id: payId,
                    amount: 70000,
                    status: 'pending',
                    currency: 'INR',
                }),
            },
        });

        const bookingId = makeId();
        h.stores.bookings.push({
            _id: bookingId,
            serviceOrderId: 'SN-PEND-REF',
            user: customerId,
            provider: providerId,
            status: 'completed',
            paymentStatus: 'paid',
            paymentMode: 'Online',
            paymentGateway: 'RAZORPAY',
            paymentGatewayPaymentId: 'pay_pend_1',
            paymentGatewayAmountPaise: 70000,
            totalPricePaise: 70000,
            recordType: 'LIVE',
            statusHistory: [],
        });
        h.stores.ledger.push({
            _id: makeId(),
            eventId: `booking:${bookingId}:net_earnings`,
            ledgerMode: 'LIVE',
            providerId,
            bookingId,
            entryType: 'PROVIDER_NET_EARNING_CREDITED',
            bucket: 'NET_EARNINGS',
            direction: 'CREDIT',
            amountPaise: 56000,
            hiddenFromActive: false,
        });

        const first = await deleteBookingWithFinancialCleanup({ bookingId, actorId: adminId, actorRole: 'admin', reason: 'Pending refund test' });
        assert.equal(first.statusCode, 202);
        assert.equal(first.deletionStatus, 'REFUND_PENDING');
        assert.equal(h.stores.bookings[0].isDeleted, undefined);
        assert.equal((await getProviderFinancialSummary(providerId)).netEarningsPaise, 56000);

        state = 'retry_pending';
        const second = await deleteBookingWithFinancialCleanup({ bookingId, actorId: adminId, actorRole: 'admin', reason: 'Retry while pending' });
        assert.equal(second.statusCode, 202);
        assert.equal(second.deletionStatus, 'REFUND_PENDING');

        state = 'processed';
        const third = await deleteBookingWithFinancialCleanup({ bookingId, actorId: adminId, actorRole: 'admin', reason: 'Retry once processed' });
        assert.equal(third.statusCode, 200);
        assert.equal(third.deletionStatus, 'COMPLETED');
        assert.equal((await getProviderFinancialSummary(providerId)).netEarningsPaise, 0);

        // Failed refund leaves booking NOT deleted
        const failBooking = makeId();
        h.stores.bookings.push({
            _id: failBooking,
            serviceOrderId: 'SN-FAIL-REF',
            user: customerId,
            provider: providerId,
            status: 'completed',
            paymentStatus: 'paid',
            paymentMode: 'Online',
            paymentGateway: 'RAZORPAY',
            paymentGatewayPaymentId: 'pay_fail_1',
            paymentGatewayAmountPaise: 40000,
            totalPricePaise: 40000,
            recordType: 'LIVE',
            statusHistory: [],
        });
        setRazorpayClientOverride({
            payments: {
                fetchMultipleRefund: async () => ({ items: [] }),
                fetch: async (id) => ({ id, status: 'captured', amount: 40000, currency: 'INR' }),
                refund: async () => ({ id: 'rfnd_fail', amount: 40000, status: 'failed', currency: 'INR' }),
            },
        });
        await assert.rejects(
            () => deleteBookingWithFinancialCleanup({ bookingId: failBooking, actorId: adminId, actorRole: 'admin', reason: 'Fail test' }),
            (err) => err.statusCode === 502 && err.code === 'REFUND_FAILED'
        );
        const failDoc = h.stores.bookings.find((b) => String(b._id) === String(failBooking));
        assert.equal(failDoc.deletionStatus, 'REFUND_FAILED');
        assert.notEqual(failDoc.isDeleted, true);
    });

    it('preserves multi-booking shared settlement and restores prior dues offset when deleting Booking A', async () => {
        setRazorpayClientOverride({
            payments: {
                fetchMultipleRefund: async () => ({ items: [] }),
                fetch: async (id) => ({ id, status: 'captured', amount: 100000, currency: 'INR' }),
                refund: async (payId, body) => ({ id: 'rfnd_offset', payment_id: payId, amount: body.amount, status: 'processed', currency: 'INR' }),
            },
        });

        const bookingB = makeId(); // Cash booking with ₹300 due
        const bookingA = makeId(); // Online booking net ₹800, offset ₹300 of B's due, payout ₹500
        const sharedSettlementId = makeId();

        h.stores.settlements.push({ _id: sharedSettlementId, settlementNumber: 'STL-SHARED', providerId, status: 'PAID', amountPaise: 50000 });
        h.stores.bookings.push(
            { _id: bookingB, serviceOrderId: 'SN-CASH-B', user: customerId, provider: providerId, status: 'completed', paymentStatus: 'paid', paymentMode: 'Cash', totalPricePaise: 150000, recordType: 'LIVE', statusHistory: [] },
            { _id: bookingA, serviceOrderId: 'SN-ONLINE-A', user: customerId, provider: providerId, status: 'completed', paymentStatus: 'paid', paymentMode: 'Online', paymentGateway: 'RAZORPAY', paymentGatewayPaymentId: 'pay_offset_A', paymentGatewayAmountPaise: 100000, totalPricePaise: 100000, recordType: 'LIVE', statusHistory: [] }
        );

        h.stores.ledger.push(
            { _id: makeId(), eventId: `booking:${bookingB}:company_due`, ledgerMode: 'LIVE', providerId, bookingId: bookingB, settlementId: sharedSettlementId, entryType: 'COMPANY_DUE_ACCRUED', bucket: 'COMPANY_DUES', direction: 'DEBIT', amountPaise: 30000, breakdown: [{ ruleKey: 'commission', ruleName: 'Commission', amountPaise: 30000 }], hiddenFromActive: false },
            { _id: makeId(), eventId: `booking:${bookingA}:net_earnings`, ledgerMode: 'LIVE', providerId, bookingId: bookingA, entryType: 'PROVIDER_NET_EARNING_CREDITED', bucket: 'NET_EARNINGS', direction: 'CREDIT', amountPaise: 80000, hiddenFromActive: false },
            { _id: makeId(), eventId: `booking:${bookingA}:online_due_offset`, ledgerMode: 'LIVE', providerId, bookingId: bookingA, entryType: 'COMPANY_DUE_OFFSET_ONLINE', bucket: 'SETTLEMENT_PAID', direction: 'CREDIT', amountPaise: 20000, metadata: { kind: 'CURRENT_ONLINE_CHARGE' }, hiddenFromActive: false },
            { _id: makeId(), eventId: `booking:${bookingA}:prior_due_offset_dues`, ledgerMode: 'LIVE', providerId, bookingId: bookingA, entryType: 'COMPANY_DUE_OFFSET_ONLINE', bucket: 'COMPANY_DUES', direction: 'CREDIT', amountPaise: 30000, metadata: { kind: 'PRIOR_DUE_OFFSET' }, hiddenFromActive: false },
            { _id: makeId(), eventId: `booking:${bookingA}:prior_due_offset_paid`, ledgerMode: 'LIVE', providerId, bookingId: bookingA, entryType: 'COMPANY_DUE_OFFSET_ONLINE', bucket: 'SETTLEMENT_PAID', direction: 'CREDIT', amountPaise: 30000, metadata: { kind: 'PRIOR_DUE_OFFSET' }, hiddenFromActive: false },
            { _id: makeId(), eventId: `booking:${bookingA}:online_payout`, ledgerMode: 'LIVE', providerId, bookingId: bookingA, settlementId: sharedSettlementId, entryType: 'ONLINE_PAYOUT_CREDITED', bucket: 'ONLINE_PAYOUT', direction: 'CREDIT', amountPaise: 50000, hiddenFromActive: false }
        );

        await deleteBookingWithFinancialCleanup({ bookingId: bookingA, actorId: adminId, actorRole: 'admin', reason: 'Delete online offset booking' });

        // Shared settlement MUST remain untouched
        assert.equal(h.stores.settlements.length, 1);
        assert.equal(String(h.stores.settlements[0]._id), String(sharedSettlementId));

        // Booking B's ₹300 due MUST be fully restored and A's retained/offset charges zeroed
        const summary = await getProviderFinancialSummary(providerId, { ledgerMode: 'LIVE' });
        assert.equal(summary.outstandingDuePaise, 30000);
        assert.equal(summary.netEarningsPaise, 0);
        assert.equal(summary.settlementsPaidPaise, 0);
        assert.equal(summary.onlineChargesRetainedPaise, 0);
        assert.equal(summary.priorDuesRecoveredOnlinePaise, 0);
        assert.equal(summary.availableOnlineWithdrawalPaise, 0);
    });

    it('records exact recoverableBalancePaise without deleting completed withdrawals when earnings were already withdrawn', async () => {
        setRazorpayClientOverride({
            payments: {
                fetchMultipleRefund: async () => ({ items: [] }),
                fetch: async (id) => ({ id, status: 'captured', amount: 60000, currency: 'INR' }),
                refund: async (payId, body) => ({ id: 'rfnd_wd', payment_id: payId, amount: body.amount, status: 'processed', currency: 'INR' }),
            },
        });

        const bookingA = makeId();
        const wdId = makeId();
        h.stores.bookings.push({ _id: bookingA, serviceOrderId: 'SN-WD-A', user: customerId, provider: providerId, status: 'completed', paymentStatus: 'paid', paymentMode: 'Online', paymentGateway: 'RAZORPAY', paymentGatewayPaymentId: 'pay_wd_A', paymentGatewayAmountPaise: 60000, totalPricePaise: 60000, recordType: 'LIVE', statusHistory: [] });
        h.stores.withdrawals.push({ _id: wdId, providerId, user: providerId, ledgerMode: 'LIVE', status: 'paid', amountPaise: 50000 });
        h.stores.ledger.push(
            { _id: makeId(), eventId: `booking:${bookingA}:online_payout`, ledgerMode: 'LIVE', providerId, bookingId: bookingA, entryType: 'ONLINE_PAYOUT_CREDITED', bucket: 'ONLINE_PAYOUT', direction: 'CREDIT', amountPaise: 50000, hiddenFromActive: false },
            { _id: makeId(), eventId: `withdrawal:${wdId}:reserved`, ledgerMode: 'LIVE', providerId, bookingId: null, withdrawalId: wdId, entryType: 'WITHDRAWAL_RESERVED', bucket: 'ONLINE_PAYOUT', direction: 'DEBIT', amountPaise: 50000, hiddenFromActive: false },
            { _id: makeId(), eventId: `withdrawal:${wdId}:paid`, ledgerMode: 'LIVE', providerId, bookingId: null, withdrawalId: wdId, entryType: 'WITHDRAWAL_PAID', bucket: 'WITHDRAWALS_PAID', direction: 'CREDIT', amountPaise: 50000, hiddenFromActive: false }
        );

        await deleteBookingWithFinancialCleanup({ bookingId: bookingA, actorId: adminId, actorRole: 'admin', reason: 'Post-withdrawal deletion' });

        assert.equal(h.stores.withdrawals[0].status, 'paid');
        const summary = await getProviderFinancialSummary(providerId, { ledgerMode: 'LIVE' });
        assert.equal(summary.availableOnlineWithdrawalPaise, 0);
        assert.equal(summary.withdrawnPaidPaise, 50000);
        assert.equal(summary.recoverableBalancePaise, 50000);
    });

    it('isolates Razorpay TEST deletion from LIVE financial totals using the exact same function', async () => {
        setRazorpayClientOverride({
            payments: {
                fetchMultipleRefund: async () => ({ items: [] }),
                fetch: async (id) => ({ id, status: 'captured', amount: 50000, currency: 'INR' }),
                refund: async (payId, body) => ({ id: 'rfnd_test_1', payment_id: payId, amount: body.amount, status: 'processed', currency: 'INR' }),
            },
        });

        const liveBooking = makeId();
        const testBooking = makeId();
        h.stores.bookings.push(
            { _id: liveBooking, serviceOrderId: 'SN-LIVE', user: customerId, provider: providerId, status: 'completed', paymentStatus: 'paid', paymentMode: 'Online', recordType: 'LIVE', isDemoPayment: false, statusHistory: [] },
            { _id: testBooking, serviceOrderId: 'SN-TEST', user: customerId, provider: providerId, status: 'completed', paymentStatus: 'pending', demoPaymentStatus: 'paid', paymentMode: 'Online', paymentGateway: 'RAZORPAY', paymentGatewayPaymentId: 'pay_test_1', paymentGatewayAmountPaise: 50000, recordType: 'TEST', isDemoPayment: true, statusHistory: [] }
        );
        h.stores.ledger.push(
            { _id: makeId(), eventId: `booking:${liveBooking}:net_earnings`, ledgerMode: 'LIVE', providerId, bookingId: liveBooking, entryType: 'PROVIDER_NET_EARNING_CREDITED', bucket: 'NET_EARNINGS', direction: 'CREDIT', amountPaise: 90000, hiddenFromActive: false },
            { _id: makeId(), eventId: `test:booking:${testBooking}:net_earnings`, ledgerMode: 'TEST', providerId, bookingId: testBooking, entryType: 'PROVIDER_NET_EARNING_CREDITED', bucket: 'NET_EARNINGS', direction: 'CREDIT', amountPaise: 40000, hiddenFromActive: false }
        );

        const res = await deleteBookingWithFinancialCleanup({ bookingId: testBooking, actorId: adminId, actorRole: 'admin', reason: 'Delete test booking' });
        assert.equal(res.ledgerMode, 'TEST');
        assert.equal((await getProviderFinancialSummary(providerId, { ledgerMode: 'TEST' })).netEarningsPaise, 0);
        assert.equal((await getProviderFinancialSummary(providerId, { ledgerMode: 'LIVE' })).netEarningsPaise, 90000);
    });

    it('reconciles orphaned entries strictly by unique verified gateway ID and never guesses ambiguous matches', async () => {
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
        const orphanNoRef = makeId();
        h.stores.ledger.push(
            { _id: orphanUnique, bookingId: null, settlementId: null, withdrawalId: null, gatewayPaymentId: 'pay_unique', amountPaise: 50000, hiddenFromActive: false },
            { _id: orphanAmbiguous, bookingId: null, settlementId: null, withdrawalId: null, gatewayOrderId: 'order_dup', amountPaise: 50000, hiddenFromActive: false },
            { _id: orphanNoRef, bookingId: null, settlementId: null, withdrawalId: null, gatewayPaymentId: '', gatewayOrderId: '', amountPaise: 50000, hiddenFromActive: false }
        );
        h.stores.invoices.push({ _id: makeId(), bookingId: b1, status: 'ISSUED', hiddenFromActive: false });

        const stats = await reconcileOrphanedBookingTransactions();
        assert.equal(stats.backfilledCount, 1);
        assert.equal(stats.ambiguousSkipped, 1);
        assert.equal(stats.hiddenRepaired, 1);

        const fixed = h.stores.ledger.find((e) => String(e._id) === String(orphanUnique));
        assert.equal(String(fixed.bookingId), String(b1));
        assert.equal(fixed.hiddenFromActive, true);
        assert.equal(h.stores.ledger.find((e) => String(e._id) === String(orphanAmbiguous)).bookingId, null);
        assert.equal(h.stores.ledger.find((e) => String(e._id) === String(orphanNoRef)).bookingId, null);
        assert.equal(h.stores.invoices[0].hiddenFromActive, true);
        assert.equal(h.stores.invoices[0].status, 'VOID');
    });
});
