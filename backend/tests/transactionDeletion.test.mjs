import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';

import ProviderSettlement from '../models/ProviderSettlement.js';
import Withdrawal from '../models/Withdrawal.js';
import ProviderLedgerEntry from '../models/ProviderLedgerEntry.js';
import BillingSettings from '../models/BillingSettings.js';
import BillingAuditLog from '../models/BillingAuditLog.js';
import Booking from '../models/Booking.js';
import Notification from '../models/Notification.js';
import PushSubscription from '../models/PushSubscription.js';
import { setRazorpayClientOverride } from '../services/paymentGatewayService.js';
import {
    getProviderFinancialSummary,
    reconcileProviderFinanceLedger,
} from '../services/settlementLedgerService.js';
import {
    previewTransactionDeletion,
    deleteNonBookingTransaction,
} from '../services/transactionDeletionService.js';

const makeId = () => new mongoose.Types.ObjectId();

const matchFilter = (doc, filter = {}) => {
    if (!filter || Object.keys(filter).length === 0) return true;
    for (const [k, v] of Object.entries(filter)) {
        if (k === '$and') {
            if (!v.every((c) => matchFilter(doc, c))) return false;
            continue;
        }
        if (k === '$or') {
            if (!v.some((c) => matchFilter(doc, c))) return false;
            continue;
        }
        const dv = k.split('.').reduce((acc, p) => (acc == null ? undefined : acc[p]), doc);
        if (v && typeof v === 'object' && !(v instanceof mongoose.Types.ObjectId) && !(v instanceof Date)) {
            if ('$exists' in v && Boolean(v.$exists) !== (dv !== undefined)) return false;
            if ('$ne' in v) {
                if (v.$ne === null) {
                    if (dv === null || dv === undefined) return false;
                } else if (String(dv) === String(v.$ne)) return false;
            }
            if ('$in' in v) {
                const set = v.$in.map((x) => String(x));
                if (!set.includes(String(dv))) return false;
            }
            continue;
        }
        if (v === null) {
            if (dv !== null && dv !== undefined) return false;
        } else if (String(dv) !== String(v)) {
            return false;
        }
    }
    return true;
};

const wrapChain = (result) => {
    const clone = (val) => {
        if (Array.isArray(val)) return val.map((x) => (x && typeof x === 'object' ? { ...x } : x));
        return val && typeof val === 'object' ? { ...val } : val;
    };
    const obj = {
        _res: result,
        select() { return obj; },
        sort() { return obj; },
        skip() { return obj; },
        limit() { return obj; },
        session() { return obj; },
        populate() { return obj; },
        lean() { return Promise.resolve(clone(obj._res)); },
        then(res, rej) { return Promise.resolve(obj._res).then(res, rej); },
        catch(rej) { return Promise.resolve(obj._res).catch(rej); },
    };
    return obj;
};

const withStore = async (fn) => {
    const stores = {
        settlements: [],
        withdrawals: [],
        ledger: [],
        bookings: [],
        audits: [],
    };
    const origs = new Map();
    const patch = (model, name, impl) => {
        const key = `${model.modelName}.${name}`;
        if (!origs.has(key)) origs.set(key, [model, name, model[name]]);
        model[name] = impl;
    };
    try {
        patch(BillingSettings, 'findById', () => wrapChain({
            _id: 'global',
            settlementRestrictionEnabled: false,
            maxOutstandingDuePaise: 100000,
            warningThresholdPaise: 70000,
            allowPartialSettlement: true,
            minPartialSettlementPaise: 10000,
        }));
        patch(BillingAuditLog, 'create', async (doc) => {
            const row = { _id: makeId(), ...doc, createdAt: new Date() };
            stores.audits.push(row);
            return row;
        });
        patch(Notification, 'findOne', () => wrapChain(null));
        patch(Notification, 'create', async (d) => ({ _id: makeId(), ...d }));
        patch(Notification, 'updateOne', async () => ({ matchedCount: 0, modifiedCount: 0 }));
        patch(Notification, 'countDocuments', async () => 0);
        patch(PushSubscription, 'find', () => wrapChain([]));

        patch(Booking, 'find', (f) => wrapChain(stores.bookings.filter((b) => matchFilter(b, f))));
        patch(Booking, 'findById', (id) => wrapChain(stores.bookings.find((b) => String(b._id) === String(id)) || null));

        patch(ProviderSettlement, 'findById', (id) => wrapChain(stores.settlements.find((s) => String(s._id) === String(id)) || null));
        patch(ProviderSettlement, 'find', (f) => wrapChain(stores.settlements.filter((s) => matchFilter(s, f))));
        patch(ProviderSettlement, 'updateOne', async (f, u) => {
            const doc = stores.settlements.find((s) => matchFilter(s, f));
            if (!doc) return { matchedCount: 0, modifiedCount: 0 };
            if (u.$set) Object.assign(doc, u.$set);
            return { matchedCount: 1, modifiedCount: 1 };
        });

        patch(Withdrawal, 'findById', (id) => wrapChain(stores.withdrawals.find((w) => String(w._id) === String(id)) || null));
        patch(Withdrawal, 'find', (f) => wrapChain(stores.withdrawals.filter((w) => matchFilter(w, f))));
        patch(Withdrawal, 'updateOne', async (f, u) => {
            const doc = stores.withdrawals.find((w) => matchFilter(w, f));
            if (!doc) return { matchedCount: 0, modifiedCount: 0 };
            if (u.$set) Object.assign(doc, u.$set);
            return { matchedCount: 1, modifiedCount: 1 };
        });

        patch(ProviderLedgerEntry, 'findById', (id) => wrapChain(stores.ledger.find((e) => String(e._id) === String(id)) || null));
        patch(ProviderLedgerEntry, 'findOne', (f) => wrapChain(stores.ledger.find((e) => matchFilter(e, f)) || null));
        patch(ProviderLedgerEntry, 'find', (f) => wrapChain(stores.ledger.filter((e) => matchFilter(e, f))));
        patch(ProviderLedgerEntry, 'updateOne', async (f, u) => {
            const doc = stores.ledger.find((e) => matchFilter(e, f));
            if (!doc) return { matchedCount: 0, modifiedCount: 0 };
            if (u.$set) Object.assign(doc, u.$set);
            return { matchedCount: 1, modifiedCount: 1 };
        });
        patch(ProviderLedgerEntry, 'updateMany', async (f, u) => {
            let n = 0;
            for (const doc of stores.ledger) {
                if (matchFilter(doc, f)) {
                    if (u.$set) Object.assign(doc, u.$set);
                    n += 1;
                }
            }
            return { modifiedCount: n };
        });
        patch(ProviderLedgerEntry, 'create', async (docOrArr) => {
            const isArr = Array.isArray(docOrArr);
            const docs = isArr ? docOrArr : [docOrArr];
            const out = [];
            for (const d of docs) {
                if (stores.ledger.some((e) => e.eventId === d.eventId)) {
                    const err = new Error('Duplicate eventId');
                    err.code = 11000;
                    throw err;
                }
                const row = { _id: makeId(), hiddenFromActive: false, ledgerMode: 'LIVE', createdAt: new Date(), ...d };
                stores.ledger.push(row);
                out.push(row);
            }
            return isArr ? out : out[0];
        });

        await fn(stores);
    } finally {
        setRazorpayClientOverride(null);
        for (const [, [model, name, orig]] of origs) model[name] = orig;
    }
};

describe('Admin non-booking transaction deletion & linked financial cleanup', () => {
    test('pending and failed settlements are soft-deleted without touching balances or bookings', async () => {
        await withStore(async (stores) => {
            const adminId = makeId();
            const providerId = makeId();
            const bookingId = makeId();
            stores.bookings.push({ _id: bookingId, provider: providerId, status: 'completed', paymentStatus: 'paid', totalPricePaise: 50000 });
            const stlPending = { _id: makeId(), settlementNumber: 'STL-PEND-1', providerId, ledgerMode: 'LIVE', amountPaise: 10000, status: 'PENDING', gateway: 'RAZORPAY', isDeleted: false };
            const stlFailed = { _id: makeId(), settlementNumber: 'STL-FAIL-1', providerId, ledgerMode: 'LIVE', amountPaise: 10000, status: 'FAILED', gateway: 'RAZORPAY', isDeleted: false };
            stores.settlements.push(stlPending, stlFailed);

            const r1 = await deleteNonBookingTransaction({ sourceType: 'SETTLEMENT', id: stlPending._id, actorId: adminId, reason: 'Abandoned checkout' });
            const r2 = await deleteNonBookingTransaction({ sourceType: 'SETTLEMENT', id: stlFailed._id, actorId: adminId, reason: 'Failed attempt' });
            assert.equal(r1.deleted, true);
            assert.equal(r1.reversalsCreated, 0);
            assert.equal(r2.deleted, true);
            assert.equal(stlPending.isDeleted, true);
            assert.equal(stlFailed.isDeleted, true);
            assert.equal(stores.bookings.length, 1, 'Bookings must never be touched');
            assert.equal(stores.audits.length, 2);
        });
    });

    test('completed PAID settlement requires authorization, reverses duplicate excess credits cleanly, is idempotent, and reconciliation never recreates it', async () => {
        await withStore(async (stores) => {
            const adminId = makeId();
            const providerId = makeId();

            // Provider accrued ₹98.97 dues, paid 2 duplicate settlements of ₹98.97 each (excess ₹98.97)
            stores.ledger.push({ _id: makeId(), eventId: 'b1:due', ledgerMode: 'LIVE', providerId, entryType: 'COMPANY_DUE_ACCRUED', bucket: 'COMPANY_DUES', direction: 'DEBIT', amountPaise: 9897 });
            const s1 = { _id: makeId(), settlementNumber: 'STL-1', providerId, ledgerMode: 'LIVE', amountPaise: 9897, status: 'PAID', gateway: 'SANDBOX_SIGNED', isDeleted: false };
            const s2 = { _id: makeId(), settlementNumber: 'STL-2', providerId, ledgerMode: 'LIVE', amountPaise: 9897, status: 'PAID', gateway: 'SANDBOX_SIGNED', isDeleted: false };
            stores.settlements.push(s1, s2);
            for (const s of [s1, s2]) {
                stores.ledger.push(
                    { _id: makeId(), eventId: `settlement:${s._id}:paid`, ledgerMode: 'LIVE', providerId, settlementId: s._id, entryType: 'SETTLEMENT_PAYMENT_VERIFIED', bucket: 'COMPANY_DUES', direction: 'CREDIT', amountPaise: 9897 },
                    { _id: makeId(), eventId: `settlement:${s._id}:paid_bucket`, ledgerMode: 'LIVE', providerId, settlementId: s._id, entryType: 'SETTLEMENT_PAYMENT_VERIFIED', bucket: 'SETTLEMENT_PAID', direction: 'CREDIT', amountPaise: 9897 }
                );
            }

            // Missing confirmation MUST reject with 409
            await assert.rejects(
                () => deleteNonBookingTransaction({ sourceType: 'SETTLEMENT', id: s2._id, actorId: adminId, reason: 'Duplicate legacy settlement' }),
                (err) => err.code === 'SETTLEMENT_REVERSAL_CONFIRMATION_REQUIRED' && err.statusCode === 409
            );

            const before = await getProviderFinancialSummary(providerId, { ledgerMode: 'LIVE' });
            assert.equal(before.excessSettlementCreditsPaise, 9897);
            assert.equal(before.companyAmountReceivedPaise, 19794);

            // Execute reversal + duplicate replay
            const del1 = await deleteNonBookingTransaction({
                sourceType: 'SETTLEMENT',
                id: s2._id,
                actorId: adminId,
                confirmationMode: 'AUTHORIZED_CORRECTION',
                reason: 'Remove duplicate legacy sandbox settlement',
            });
            const del2 = await deleteNonBookingTransaction({
                sourceType: 'SETTLEMENT',
                id: s2._id,
                actorId: adminId,
                confirmationMode: 'AUTHORIZED_CORRECTION',
                reason: 'Retry duplicate delete',
            });
            assert.equal(del1.reversalsCreated, 2);
            assert.equal(del2.alreadyDeleted, true);
            assert.equal(del2.reversalsCreated, 0);

            const after = await getProviderFinancialSummary(providerId, { ledgerMode: 'LIVE' });
            assert.equal(after.excessSettlementCreditsPaise, 0);
            assert.equal(after.outstandingDuePaise, 0);
            assert.equal(after.companyAmountReceivedPaise, 9897);

            // Original s2 ledger rows must be hiddenFromActive
            assert.ok(stores.ledger.filter((e) => String(e.settlementId) === String(s2._id)).every((e) => e.hiddenFromActive === true));
            // Reconciliation must NOT recreate entries for deleted s2
            const rec = await reconcileProviderFinanceLedger(providerId, { ledgerMode: 'LIVE' });
            assert.equal(rec.settlementsReconciled, 0);
        });
    });

    test('Razorpay PAID settlement with initiateRefund handles pending/failed safely and reverses on processed refund', async () => {
        await withStore(async (stores) => {
            const adminId = makeId();
            const providerId = makeId();
            const s = { _id: makeId(), settlementNumber: 'STL-RZP-1', providerId, ledgerMode: 'LIVE', amountPaise: 20000, status: 'PAID', gateway: 'RAZORPAY', gatewayPaymentId: 'pay_rzp_1', isDeleted: false };
            stores.settlements.push(s);
            stores.ledger.push(
                { _id: makeId(), eventId: 'b:due', ledgerMode: 'LIVE', providerId, entryType: 'COMPANY_DUE_ACCRUED', bucket: 'COMPANY_DUES', direction: 'DEBIT', amountPaise: 20000 },
                { _id: makeId(), eventId: `settlement:${s._id}:paid`, ledgerMode: 'LIVE', providerId, settlementId: s._id, entryType: 'SETTLEMENT_PAYMENT_VERIFIED', bucket: 'COMPANY_DUES', direction: 'CREDIT', amountPaise: 20000 },
                { _id: makeId(), eventId: `settlement:${s._id}:paid_bucket`, ledgerMode: 'LIVE', providerId, settlementId: s._id, entryType: 'SETTLEMENT_PAYMENT_VERIFIED', bucket: 'SETTLEMENT_PAID', direction: 'CREDIT', amountPaise: 20000 }
            );

            // Pending refund MUST abort reversal with 202
            setRazorpayClientOverride({
                payments: {
                    fetchMultipleRefund: async () => ({ items: [] }),
                    refund: async () => ({ id: 'rfnd_pend', status: 'pending', amount: 20000 }),
                },
            });
            await assert.rejects(
                () => deleteNonBookingTransaction({ sourceType: 'SETTLEMENT', id: s._id, actorId: adminId, confirmationMode: 'VERIFIED_REFUND', initiateRefund: true, reason: 'Duplicate Razorpay payment' }),
                (err) => err.code === 'REFUND_PENDING' && err.statusCode === 202
            );
            assert.equal(s.isDeleted, false);

            // Processed refund reverses atomically
            setRazorpayClientOverride({
                payments: {
                    fetchMultipleRefund: async () => ({ items: [{ id: 'rfnd_ok', status: 'processed', amount: 20000 }] }),
                    refund: async () => { throw new Error('Should not refund twice'); },
                },
            });
            const ok = await deleteNonBookingTransaction({ sourceType: 'SETTLEMENT', id: s._id, actorId: adminId, confirmationMode: 'VERIFIED_REFUND', initiateRefund: true, reason: 'Verified processed Razorpay refund' });
            assert.equal(ok.gatewayRefundId, 'rfnd_ok');
            assert.equal(ok.summary.outstandingDuePaise, 20000);
            assert.equal(ok.summary.companyAmountReceivedPaise, 0);
        });
    });

    test('withdrawals: pending releases reserve once, paid rejects without authorization, VERIFIED_RECOVERY restores balance, AUTHORIZED_CORRECTION without recovery does not fabricate funds', async () => {
        await withStore(async (stores) => {
            const adminId = makeId();
            const p1 = makeId();
            const p2 = makeId();

            // Provider 1: ₹500 online balance -> ₹200 pending withdrawal -> delete releases ₹200 back
            stores.ledger.push({ _id: makeId(), eventId: 'p1:onl', ledgerMode: 'LIVE', providerId: p1, entryType: 'ONLINE_PAYOUT_CREDITED', bucket: 'ONLINE_PAYOUT', direction: 'CREDIT', amountPaise: 50000 });
            const wPend = { _id: makeId(), user: p1, providerId: p1, ledgerMode: 'LIVE', amount: 200, amountPaise: 20000, status: 'pending', method: 'UPI', details: 'p1@upi', isDeleted: false };
            stores.withdrawals.push(wPend);
            stores.ledger.push({ _id: makeId(), eventId: `withdrawal:${wPend._id}:reserved`, ledgerMode: 'LIVE', providerId: p1, withdrawalId: wPend._id, entryType: 'WITHDRAWAL_RESERVED', bucket: 'ONLINE_PAYOUT', direction: 'DEBIT', amountPaise: 20000 });

            assert.equal((await getProviderFinancialSummary(p1, { ledgerMode: 'LIVE' })).availableOnlineWithdrawalPaise, 30000);
            await deleteNonBookingTransaction({ sourceType: 'WITHDRAWAL', id: wPend._id, actorId: adminId, reason: 'Provider requested cancellation' });
            await deleteNonBookingTransaction({ sourceType: 'WITHDRAWAL', id: wPend._id, actorId: adminId, reason: 'Replay' });
            const p1After = await getProviderFinancialSummary(p1, { ledgerMode: 'LIVE' });
            assert.equal(p1After.availableOnlineWithdrawalPaise, 50000);
            assert.equal(p1After.withdrawnReservedPaise, 0);
            assert.equal(wPend.isDeleted, true);

            // Provider 2: ₹600 online balance -> ₹300 PAID withdrawal (recovery) & ₹200 PAID withdrawal (non-recovered correction)
            stores.ledger.push({ _id: makeId(), eventId: 'p2:onl', ledgerMode: 'LIVE', providerId: p2, entryType: 'ONLINE_PAYOUT_CREDITED', bucket: 'ONLINE_PAYOUT', direction: 'CREDIT', amountPaise: 60000 });
            const wPaidRec = { _id: makeId(), user: p2, providerId: p2, ledgerMode: 'LIVE', amount: 300, amountPaise: 30000, status: 'paid', method: 'UPI', details: 'p2@upi', transactionReference: 'UTR1', isDeleted: false };
            const wPaidNoRec = { _id: makeId(), user: p2, providerId: p2, ledgerMode: 'LIVE', amount: 200, amountPaise: 20000, status: 'paid', method: 'UPI', details: 'p2@upi', transactionReference: 'UTR2', isDeleted: false };
            stores.withdrawals.push(wPaidRec, wPaidNoRec);
            for (const w of [wPaidRec, wPaidNoRec]) {
                stores.ledger.push(
                    { _id: makeId(), eventId: `withdrawal:${w._id}:reserved`, ledgerMode: 'LIVE', providerId: p2, withdrawalId: w._id, entryType: 'WITHDRAWAL_RESERVED', bucket: 'ONLINE_PAYOUT', direction: 'DEBIT', amountPaise: w.amountPaise },
                    { _id: makeId(), eventId: `withdrawal:${w._id}:paid`, ledgerMode: 'LIVE', providerId: p2, withdrawalId: w._id, entryType: 'WITHDRAWAL_PAID', bucket: 'WITHDRAWALS_PAID', direction: 'CREDIT', amountPaise: w.amountPaise }
                );
            }

            // Missing confirmation rejects
            await assert.rejects(
                () => deleteNonBookingTransaction({ sourceType: 'WITHDRAWAL', id: wPaidRec._id, actorId: adminId, reason: 'Try unconfirmed remove' }),
                (err) => err.code === 'WITHDRAWAL_PAID_REVERSAL_REQUIRED' && err.statusCode === 409
            );

            // VERIFIED_RECOVERY returns ₹300 and decrements paid by ₹300
            const recRes = await deleteNonBookingTransaction({
                sourceType: 'WITHDRAWAL',
                id: wPaidRec._id,
                actorId: adminId,
                confirmationMode: 'VERIFIED_RECOVERY',
                externalReference: 'BNK-BOUNCE-99',
                reason: 'Bank transfer bounced back verified',
            });
            assert.equal(recRes.summary.availableOnlineWithdrawalPaise, 40000); // 600 - 300 - 200 + 300
            assert.equal(recRes.summary.withdrawnPaidPaise, 20000);
            assert.equal(recRes.summary.withdrawnReservedPaise, 0);

            // AUTHORIZED_CORRECTION with returnToBalance: false MUST NOT return ₹200 or show it as reserved
            const corrRes = await deleteNonBookingTransaction({
                sourceType: 'WITHDRAWAL',
                id: wPaidNoRec._id,
                actorId: adminId,
                confirmationMode: 'AUTHORIZED_CORRECTION',
                returnToBalance: false,
                reason: 'Removed from active paid report after write-off',
            });
            assert.equal(corrRes.summary.availableOnlineWithdrawalPaise, 40000, 'Must never pretend non-recovered funds returned');
            assert.equal(corrRes.summary.withdrawnPaidPaise, 0);
            assert.equal(corrRes.summary.withdrawnReservedPaise, 0);

            const rec = await reconcileProviderFinanceLedger(p2, { ledgerMode: 'LIVE' });
            assert.equal(rec.withdrawalsReconciled, 0);
        });
    });

    test('standalone ledger adjustment reverses cleanly while booking-linked entry is strictly rejected', async () => {
        await withStore(async (stores) => {
            const adminId = makeId();
            const providerId = makeId();
            const bookingId = makeId();

            const bookingEntry = {
                _id: makeId(),
                eventId: 'b1:net',
                ledgerMode: 'LIVE',
                providerId,
                bookingId,
                entryType: 'PROVIDER_NET_EARNING_CREDITED',
                bucket: 'NET_EARNINGS',
                direction: 'CREDIT',
                amountPaise: 50000,
            };
            const standaloneAdj = {
                _id: makeId(),
                eventId: 'admin-adj:1',
                ledgerMode: 'LIVE',
                providerId,
                bookingId: null,
                settlementId: null,
                withdrawalId: null,
                entryType: 'ADMIN_ADJUSTMENT',
                bucket: 'COMPANY_DUES',
                direction: 'DEBIT',
                amountPaise: 15000,
            };
            stores.ledger.push(bookingEntry, standaloneAdj);

            // Booking entry MUST be rejected
            await assert.rejects(
                () => previewTransactionDeletion({ sourceType: 'LEDGER_ADJUSTMENT', id: bookingEntry._id }),
                (err) => err.code === 'BOOKING_TRANSACTION_FORBIDDEN' && err.statusCode === 409
            );

            // Standalone adjustment reverses cleanly & idempotently
            const r1 = await deleteNonBookingTransaction({
                sourceType: 'LEDGER_ADJUSTMENT',
                id: standaloneAdj._id,
                actorId: adminId,
                confirmationMode: 'AUTHORIZED_CORRECTION',
                reason: 'Wrong manual due entry',
            });
            assert.equal(r1.summary.outstandingDuePaise, 0);
            assert.equal(standaloneAdj.hiddenFromActive, true);
        });
    });
});
