import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import Booking from '../models/Booking.js';
import Counter from '../models/Counter.js';
import BillingSettings from '../models/BillingSettings.js';
import BillingRule from '../models/BillingRule.js';
import BillingAuditLog from '../models/BillingAuditLog.js';
import ProviderLedgerEntry from '../models/ProviderLedgerEntry.js';
import ProviderSettlement from '../models/ProviderSettlement.js';
import Withdrawal from '../models/Withdrawal.js';
import User from '../models/User.js';
import Notification from '../models/Notification.js';
import {
    aggregateLedgerEntries,
    getProviderFinancialSummary,
    getProviderFinanceHistoryFromLedger,
    recordBookingCompletionLedger,
    createSettlementOrder,
    cancelSettlementOrder,
    markSettlementFailedOrExpired,
    verifyAndFinalizeSettlement,
    createAtomicWithdrawal,
    transitionWithdrawalStatus,
    reconcileProviderFinanceLedger,
} from '../services/settlementLedgerService.js';
import BookingPaymentRecord from '../models/BookingPaymentRecord.js';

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
            if ('$exists' in cond) {
                const exists = val !== undefined;
                if (Boolean(cond.$exists) !== exists) return false;
            }
            if ('$in' in cond) {
                const strVal = val instanceof mongoose.Types.ObjectId ? String(val) : val;
                const found = cond.$in.some((c) => (c instanceof mongoose.Types.ObjectId ? String(c) : c) === strVal);
                if (!found) return false;
            }
            if ('$ne' in cond) {
                if (cond.$ne === null) {
                    if (val === null || val === undefined) return false;
                } else if (String(val ?? '') === String(cond.$ne)) {
                    return false;
                }
            }
            if ('$gt' in cond) {
                const v = val instanceof Date ? val.getTime() : Number(val);
                const c = cond.$gt instanceof Date ? cond.$gt.getTime() : Number(cond.$gt);
                if (!(v > c)) return false;
            }
            if ('$lte' in cond) {
                const v = val instanceof Date ? val.getTime() : Number(val);
                const c = cond.$lte instanceof Date ? cond.$lte.getTime() : Number(cond.$lte);
                if (!(v <= c)) return false;
            }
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
            if (k.includes('.')) {
                const parts = k.split('.');
                let target = doc;
                for (let i = 0; i < parts.length - 1; i++) {
                    if (!target[parts[i]] || typeof target[parts[i]] !== 'object') target[parts[i]] = {};
                    target = target[parts[i]];
                }
                target[parts[parts.length - 1]] = v;
            } else {
                doc[k] = v;
            }
        }
    }
    if (update.$inc) {
        for (const [k, v] of Object.entries(update.$inc)) {
            doc[k] = Number(doc[k] || 0) + Number(v);
        }
    }
};

const makeQuery = (resultOrFn) => {
    const resolve = () => (typeof resultOrFn === 'function' ? resultOrFn() : resultOrFn);
    const q = {
        select() { return q; },
        sort() { return q; },
        skip() { return q; },
        limit() { return q; },
        session() { return q; },
        populate() { return q; },
        lean: async () => {
            const val = resolve();
            if (Array.isArray(val)) return val.map((x) => (x ? { ...x } : x));
            return val ? { ...val } : val;
        },
        then(onFulfilled, onRejected) {
            return Promise.resolve(resolve()).then(onFulfilled, onRejected);
        },
    };
    return q;
};

const createInMemoryFinanceEnv = async (fn, envPatch = {}) => {
    const prevEnv = {};
    for (const [k, v] of Object.entries({
        NODE_ENV: 'development',
        UPI_MERCHANT_VPA: 'skillnear@icici',
        UPI_MERCHANT_NAME: 'SkillNear',
        ...envPatch,
    })) {
        prevEnv[k] = process.env[k];
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
    }

    const db = {
        bookings: [],
        ledger: [],
        settlements: [],
        withdrawals: [],
        audits: [],
        counters: new Map(),
        settings: {
            _id: 'global',
            version: 1,
            settlementRestrictionEnabled: true,
            maxOutstandingDuePaise: 100000,
            warningThresholdPaise: 70000,
            allowPartialSettlement: true,
            minPartialSettlementPaise: 10000,
            defaultCustomerTaxBps: 500,
            defaultProviderCommissionBps: 1000,
            currency: 'INR',
        },
    };

    const orig = {
        bookingFindById: Booking.findById,
        bookingFind: Booking.find,
        bookingUpdateOne: Booking.updateOne,
        bookingCount: Booking.countDocuments,
        ledgerCreate: ProviderLedgerEntry.create,
        ledgerFind: ProviderLedgerEntry.find,
        ledgerFindOne: ProviderLedgerEntry.findOne,
        ledgerCount: ProviderLedgerEntry.countDocuments,
        settlementCreate: ProviderSettlement.create,
        settlementFind: ProviderSettlement.find,
        settlementFindOne: ProviderSettlement.findOne,
        settlementFindById: ProviderSettlement.findById,
        settlementFindOneAndUpdate: ProviderSettlement.findOneAndUpdate,
        settlementUpdateOne: ProviderSettlement.updateOne,
        settlementUpdateMany: ProviderSettlement.updateMany,
        settlementCount: ProviderSettlement.countDocuments,
        wdCreate: Withdrawal.create,
        wdFind: Withdrawal.find,
        wdFindOne: Withdrawal.findOne,
        wdFindById: Withdrawal.findById,
        wdFindOneAndUpdate: Withdrawal.findOneAndUpdate,
        wdCount: Withdrawal.countDocuments,
        counterFindOneAndUpdate: Counter.findOneAndUpdate,
        settingsFindById: BillingSettings.findById,
        ruleFind: BillingRule.find,
        auditCreate: BillingAuditLog.create,
        notifFindOne: Notification.findOne,
        notifCreate: Notification.create,
        notifCount: Notification.countDocuments,
        notifUpdateOne: Notification.updateOne,
        userFindById: User.findById,
    };

    Booking.findById = (id) => makeQuery(() => db.bookings.find((b) => String(b._id) === String(id)) || null);
    Booking.find = (filter) => makeQuery(() => db.bookings.filter((b) => matchesFilter(b, filter)));
    Booking.countDocuments = async (filter) => db.bookings.filter((b) => matchesFilter(b, filter)).length;
    Booking.updateOne = async (filter, update) => {
        const doc = db.bookings.find((b) => matchesFilter(b, filter));
        if (!doc) return { matchedCount: 0, modifiedCount: 0 };
        applyUpdate(doc, update);
        return { matchedCount: 1, modifiedCount: 1 };
    };

    ProviderLedgerEntry.create = async (input) => {
        const isArr = Array.isArray(input);
        const list = isArr ? input : [input];
        const inserted = [];
        for (const item of list) {
            if (db.ledger.some((e) => e.eventId === item.eventId)) {
                const dup = new Error(`E11000 duplicate key error eventId: ${item.eventId}`);
                dup.code = 11000;
                throw dup;
            }
            const doc = { _id: makeId(), createdAt: new Date(), ...item };
            db.ledger.push(doc);
            inserted.push(doc);
        }
        return isArr ? inserted : inserted[0];
    };
    ProviderLedgerEntry.find = (filter) => makeQuery(() => db.ledger.filter((e) => matchesFilter(e, filter)));
    ProviderLedgerEntry.findOne = (filter) => makeQuery(() => db.ledger.find((e) => matchesFilter(e, filter)) || null);
    ProviderLedgerEntry.countDocuments = async (filter) => db.ledger.filter((e) => matchesFilter(e, filter)).length;

    ProviderSettlement.create = async (input) => {
        const isArr = Array.isArray(input);
        const list = isArr ? input : [input];
        const inserted = [];
        for (const item of list) {
            // Enforce active unique index (providerId, ledgerMode, amountPaise) for CREATED/PENDING
            if (['CREATED', 'PENDING'].includes(item.status)) {
                const dupActive = db.settlements.find(
                    (s) =>
                        String(s.providerId) === String(item.providerId) &&
                        (s.ledgerMode || 'LIVE') === (item.ledgerMode || 'LIVE') &&
                        Number(s.amountPaise) === Number(item.amountPaise) &&
                        ['CREATED', 'PENDING'].includes(s.status)
                );
                if (dupActive) {
                    const dup = new Error('E11000 duplicate active settlement');
                    dup.code = 11000;
                    throw dup;
                }
            }
            const doc = { _id: makeId(), createdAt: new Date(), ledgerMode: 'LIVE', ...item };
            db.settlements.push(doc);
            inserted.push(doc);
        }
        return isArr ? inserted : inserted[0];
    };
    ProviderSettlement.find = (filter) => makeQuery(() => db.settlements.filter((s) => matchesFilter(s, filter)));
    ProviderSettlement.findOne = (filter) => makeQuery(() => db.settlements.find((s) => matchesFilter(s, filter)) || null);
    ProviderSettlement.findById = (id) => makeQuery(() => db.settlements.find((s) => String(s._id) === String(id)) || null);
    ProviderSettlement.countDocuments = async (filter) => db.settlements.filter((s) => matchesFilter(s, filter)).length;
    ProviderSettlement.updateOne = async (filter, update) => {
        const doc = db.settlements.find((s) => matchesFilter(s, filter));
        if (!doc) return { matchedCount: 0, modifiedCount: 0 };
        applyUpdate(doc, update);
        return { matchedCount: 1, modifiedCount: 1 };
    };
    ProviderSettlement.updateMany = async (filter, update) => {
        let count = 0;
        for (const doc of db.settlements) {
            if (matchesFilter(doc, filter)) {
                applyUpdate(doc, update);
                count += 1;
            }
        }
        return { matchedCount: count, modifiedCount: count };
    };
    ProviderSettlement.findOneAndUpdate = (filter, update) => {
        const doc = db.settlements.find((s) => matchesFilter(s, filter));
        if (!doc) return makeQuery(null);
        applyUpdate(doc, update);
        return makeQuery(doc);
    };

    Withdrawal.create = async (input) => {
        const isArr = Array.isArray(input);
        const list = isArr ? input : [input];
        const inserted = [];
        for (const item of list) {
            if (item.idempotencyKey) {
                const dup = db.withdrawals.find(
                    (w) => String(w.user) === String(item.user) && w.idempotencyKey === item.idempotencyKey
                );
                if (dup) {
                    const err = new Error('E11000 duplicate withdrawal idempotencyKey');
                    err.code = 11000;
                    throw err;
                }
            }
            const doc = { _id: makeId(), createdAt: new Date(), ledgerMode: 'LIVE', ...item };
            db.withdrawals.push(doc);
            inserted.push(doc);
        }
        return isArr ? inserted : inserted[0];
    };
    Withdrawal.find = (filter) => makeQuery(() => db.withdrawals.filter((w) => matchesFilter(w, filter)));
    Withdrawal.findOne = (filter) => makeQuery(() => db.withdrawals.find((w) => matchesFilter(w, filter)) || null);
    Withdrawal.findById = (id) => makeQuery(() => db.withdrawals.find((w) => String(w._id) === String(id)) || null);
    Withdrawal.countDocuments = async (filter) => db.withdrawals.filter((w) => matchesFilter(w, filter)).length;
    Withdrawal.findOneAndUpdate = (filter, update) => {
        const doc = db.withdrawals.find((w) => matchesFilter(w, filter));
        if (!doc) return makeQuery(null);
        applyUpdate(doc, update);
        return makeQuery(doc);
    };

    Counter.findOneAndUpdate = async (filter, update) => {
        const next = (db.counters.get(filter._id) || 0) + Number(update?.$inc?.seq || 1);
        db.counters.set(filter._id, next);
        return { _id: filter._id, seq: next };
    };
    BillingSettings.findById = () => makeQuery(db.settings);
    BillingRule.find = () => makeQuery([]);
    BillingAuditLog.create = async (doc) => {
        db.audits.push(doc);
        return doc;
    };
    Notification.findOne = () => makeQuery(null);
    Notification.create = async (doc) => ({ _id: makeId(), ...doc, toObject() { return this; } });
    Notification.countDocuments = async () => 0;
    Notification.updateOne = async () => ({ modifiedCount: 1 });
    User.findById = () => makeQuery({ _id: makeId(), name: 'Test Provider', fullName: 'Test Provider' });

    const origRecFindOne = BookingPaymentRecord.findOne;
    const origBookingFindOne = Booking.findOne;
    BookingPaymentRecord.findOne = () => makeQuery(null);
    Booking.findOne = (filter) => makeQuery(db.bookings.find((b) => matchesFilter(b, filter)) || null);
    try {
        await fn(db);
    } finally {
        BookingPaymentRecord.findOne = origRecFindOne;
        Booking.findOne = origBookingFindOne;
        Booking.findById = orig.bookingFindById;
        Booking.find = orig.bookingFind;
        Booking.updateOne = orig.bookingUpdateOne;
        Booking.countDocuments = orig.bookingCount;
        ProviderLedgerEntry.create = orig.ledgerCreate;
        ProviderLedgerEntry.find = orig.ledgerFind;
        ProviderLedgerEntry.findOne = orig.ledgerFindOne;
        ProviderLedgerEntry.countDocuments = orig.ledgerCount;
        ProviderSettlement.create = orig.settlementCreate;
        ProviderSettlement.find = orig.settlementFind;
        ProviderSettlement.findOne = orig.settlementFindOne;
        ProviderSettlement.findById = orig.settlementFindById;
        ProviderSettlement.findOneAndUpdate = orig.settlementFindOneAndUpdate;
        ProviderSettlement.updateOne = orig.settlementUpdateOne;
        ProviderSettlement.updateMany = orig.settlementUpdateMany;
        ProviderSettlement.countDocuments = orig.settlementCount;
        Withdrawal.create = orig.wdCreate;
        Withdrawal.find = orig.wdFind;
        Withdrawal.findOne = orig.wdFindOne;
        Withdrawal.findById = orig.wdFindById;
        Withdrawal.findOneAndUpdate = orig.wdFindOneAndUpdate;
        Withdrawal.countDocuments = orig.wdCount;
        Counter.findOneAndUpdate = orig.counterFindOneAndUpdate;
        BillingSettings.findById = orig.settingsFindById;
        BillingRule.find = orig.ruleFind;
        BillingAuditLog.create = orig.auditCreate;
        Notification.findOne = orig.notifFindOne;
        Notification.create = orig.notifCreate;
        Notification.countDocuments = orig.notifCount;
        Notification.updateOne = orig.notifUpdateOne;
        User.findById = orig.userFindById;
        for (const [k, v] of Object.entries(prevEnv)) {
            if (v === undefined) delete process.env[k];
            else process.env[k] = v;
        }
    }
};

const makeBooking = ({
    providerId,
    isCash = false,
    isDemo = false,
    grossPaise,
    companyChargesPaise,
    netEarningsPaise,
    serviceOrderId = 'SN-TEST',
}) => ({
    _id: makeId(),
    serviceOrderId,
    provider: providerId,
    status: 'completed',
    paymentMode: isCash ? 'Cash' : 'Online',
    paymentMethod: isCash ? 'cash_on_delivery' : 'upi',
    paymentStatus: isDemo ? 'pending' : 'paid',
    isDemoPayment: isDemo,
    recordType: isDemo ? 'TEST' : 'LIVE',
    demoPaymentStatus: isDemo ? 'paid' : '',
    totalPrice: grossPaise / 100,
    totalPricePaise: grossPaise,
    ledgerRecordedAt: null,
    testLedgerRecordedAt: null,
    ledgerAllocation: null,
    testLedgerAllocation: null,
    billingSnapshot: {
        customerTotalPaise: grossPaise,
        companyGrossSettlementDuePaise: companyChargesPaise,
        providerNetEarningsPaise: netEarningsPaise,
        providerDeductionBreakdown: [
            {
                ruleKey: 'default-provider-commission',
                ruleName: 'Platform Commission',
                type: 'COMMISSION',
                amountPaise: companyChargesPaise,
                payer: 'PROVIDER',
                recipient: 'COMPANY',
                remittedBy: 'COMPANY',
            },
        ],
    },
    completedAt: new Date(),
    createdAt: new Date(),
});

describe('SkillNear Provider Earnings & Settlement Acceptance Tests', () => {
    test('exact example: online ₹1000 (₹200 charges, ₹800 net) offsets ₹300 prior dues -> +₹500 paid to SkillNear, ₹0 dues, +₹500 payout; 2nd ₹500 booking adds +₹500 to both', async () => {
        await createInMemoryFinanceEnv(async (db) => {
            const providerId = makeId();

            // Prior cash booking producing ₹300 outstanding dues
            const cashBooking = makeBooking({
                providerId,
                isCash: true,
                grossPaise: 100000,
                companyChargesPaise: 30000,
                netEarningsPaise: 70000,
                serviceOrderId: 'SN-CASH-1',
            });
            db.bookings.push(cashBooking);
            await recordBookingCompletionLedger(cashBooking, providerId);

            const afterCash = await getProviderFinancialSummary(providerId, { ledgerMode: 'LIVE' });
            assert.equal(afterCash.cashCollectedPaise, 100000);
            assert.equal(afterCash.netEarningsPaise, 70000);
            assert.equal(afterCash.outstandingDuePaise, 30000);
            assert.equal(afterCash.settlementsPaidPaise, 0);
            assert.equal(afterCash.availableOnlineWithdrawalPaise, 0);

            // Online booking 1: customer pays ₹1,000, company charges ₹200, net earnings ₹800
            const online1 = makeBooking({
                providerId,
                isCash: false,
                grossPaise: 100000,
                companyChargesPaise: 20000,
                netEarningsPaise: 80000,
                serviceOrderId: 'SN-ONL-1',
            });
            db.bookings.push(online1);
            await recordBookingCompletionLedger(online1, providerId);

            // Replaying same booking completion is strictly idempotent
            await recordBookingCompletionLedger(online1, providerId);

            const afterOnline1 = await getProviderFinancialSummary(providerId, { ledgerMode: 'LIVE' });
            assert.equal(afterOnline1.netEarningsPaise - afterCash.netEarningsPaise, 80000, 'Total Net Earnings must increase by full +₹800');
            assert.equal(afterOnline1.settlementsPaidPaise - afterCash.settlementsPaidPaise, 50000, 'Paid to SkillNear must be +₹500 (₹200 + ₹300)');
            assert.equal(afterOnline1.onlineChargesRetainedPaise, 20000);
            assert.equal(afterOnline1.priorDuesRecoveredOnlinePaise, 30000);
            assert.equal(afterOnline1.outstandingDuePaise, 0, 'Outstanding dues must drop to ₹0');
            assert.equal(afterOnline1.availableOnlineWithdrawalPaise, 50000, 'Available payout must be +₹500');

            // Online booking 2: ₹500 net earnings, ₹0 remaining dues
            const online2 = makeBooking({
                providerId,
                isCash: false,
                grossPaise: 60000,
                companyChargesPaise: 10000,
                netEarningsPaise: 50000,
                serviceOrderId: 'SN-ONL-2',
            });
            db.bookings.push(online2);
            await recordBookingCompletionLedger(online2, providerId);

            const afterOnline2 = await getProviderFinancialSummary(providerId, { ledgerMode: 'LIVE' });
            assert.equal(afterOnline2.netEarningsPaise, 70000 + 80000 + 50000);
            assert.equal(afterOnline2.availableOnlineWithdrawalPaise, 50000 + 50000);
            assert.equal(afterOnline2.settlementsPaidPaise, 50000 + 10000);
            assert.equal(afterOnline2.outstandingDuePaise, 0);

            // Authoritative ledger history reflects exact recorded allocations
            const hist = await getProviderFinanceHistoryFromLedger(providerId, { ledgerMode: 'LIVE' });
            assert.equal(hist.items.length, 3);
            const onl1Hist = hist.items.find((i) => i.serviceId === 'SN-ONL-1');
            assert.equal(onl1Hist.companyChargesRetainedPaise, 20000);
            assert.equal(onl1Hist.priorDuesRecoveredPaise, 30000);
            assert.equal(onl1Hist.onlinePayoutCreditedPaise, 50000);
        });
    });

    test('cash dues consume existing same-ledger online wallet, leaving only unpaid remainder', async () => {
        await createInMemoryFinanceEnv(async (db) => {
            const providerId = makeId();
            const online = makeBooking({ providerId, isCash: false, grossPaise: 100000, companyChargesPaise: 20000, netEarningsPaise: 80000 });
            const cash = makeBooking({ providerId, isCash: true, grossPaise: 100000, companyChargesPaise: 30000, netEarningsPaise: 70000 });
            const cash2 = makeBooking({ providerId, isCash: true, grossPaise: 100000, companyChargesPaise: 60000, netEarningsPaise: 40000 });
            db.bookings.push(online, cash, cash2);
            await recordBookingCompletionLedger(online, providerId);
            await recordBookingCompletionLedger(cash, providerId);
            await recordBookingCompletionLedger(cash, providerId);
            let summary = await getProviderFinancialSummary(providerId, { ledgerMode: 'LIVE' });
            assert.equal(summary.availableOnlineWithdrawalPaise, 50000);
            assert.equal(summary.outstandingDuePaise, 0);
            assert.equal(summary.netEarningsPaise, 150000);
            await recordBookingCompletionLedger(cash2, providerId);
            summary = await getProviderFinancialSummary(providerId, { ledgerMode: 'LIVE' });
            assert.equal(summary.availableOnlineWithdrawalPaise, 0);
            assert.equal(summary.outstandingDuePaise, 10000);
            assert.equal(summary.netEarningsPaise, 190000);
            assert.equal((await getProviderFinancialSummary(providerId, { ledgerMode: 'TEST' })).availableOnlineWithdrawalPaise, 0);
        });
    });

    test('when online net earnings are less than outstanding dues, remainder carries forward and payout credited is ₹0', async () => {
        await createInMemoryFinanceEnv(async (db) => {
            const providerId = makeId();

            const cash = makeBooking({
                providerId,
                isCash: true,
                grossPaise: 100000,
                companyChargesPaise: 30000,
                netEarningsPaise: 70000,
            });
            const smallOnline = makeBooking({
                providerId,
                isCash: false,
                grossPaise: 25000,
                companyChargesPaise: 5000,
                netEarningsPaise: 20000,
            });
            db.bookings.push(cash, smallOnline);
            await recordBookingCompletionLedger(cash, providerId);
            await recordBookingCompletionLedger(smallOnline, providerId);

            const sum = await getProviderFinancialSummary(providerId, { ledgerMode: 'LIVE' });
            assert.equal(sum.netEarningsPaise, 90000);
            assert.equal(sum.settlementsPaidPaise, 25000); // ₹50 current + ₹200 old recovered
            assert.equal(sum.outstandingDuePaise, 10000); // ₹100 carried forward
            assert.equal(sum.availableOnlineWithdrawalPaise, 0);
        });
    });

    test('concurrent online completions serialize prior-due offset so ₹300 dues are recovered only ONCE', async () => {
        await createInMemoryFinanceEnv(async (db) => {
            const providerId = makeId();
            const cash = makeBooking({
                providerId,
                isCash: true,
                grossPaise: 100000,
                companyChargesPaise: 30000,
                netEarningsPaise: 70000,
            });
            db.bookings.push(cash);
            await recordBookingCompletionLedger(cash, providerId);

            const onlA = makeBooking({ providerId, isCash: false, grossPaise: 100000, companyChargesPaise: 20000, netEarningsPaise: 80000 });
            const onlB = makeBooking({ providerId, isCash: false, grossPaise: 100000, companyChargesPaise: 20000, netEarningsPaise: 80000 });
            db.bookings.push(onlA, onlB);

            await Promise.all([
                recordBookingCompletionLedger(onlA, providerId),
                recordBookingCompletionLedger(onlB, providerId),
            ]);

            const sum = await getProviderFinancialSummary(providerId, { ledgerMode: 'LIVE' });
            assert.equal(sum.priorDuesRecoveredOnlinePaise, 30000);
            assert.equal(sum.outstandingDuePaise, 0);
            assert.equal(sum.availableOnlineWithdrawalPaise, 130000); // 800 + 800 - 300
            assert.equal(sum.settlementsPaidPaise, 70000); // 200 + 200 + 300
        });
    });

    test('settlement orders: single active order reuse, no pre-verification due drop, failure/expiry retry, partial & full settlement, duplicate webhook replay', async () => {
        await createInMemoryFinanceEnv(async (db) => {
            const providerId = makeId();
            const cash = makeBooking({
                providerId,
                isCash: true,
                isDemo: false,
                grossPaise: 500000,
                companyChargesPaise: 100000,
                netEarningsPaise: 400000,
            });
            db.bookings.push(cash);
            await recordBookingCompletionLedger(cash, providerId, { ledgerMode: 'LIVE' });

            // Repeated / concurrent Pay clicks reuse the EXACT same active Direct UPI order
            const [r1, r2, r3] = await Promise.all([
                createSettlementOrder({ providerId, amountPaise: 100000, idempotencyKey: 'k1' }),
                createSettlementOrder({ providerId, amountPaise: 100000, idempotencyKey: 'k2' }),
                createSettlementOrder({ providerId, amountPaise: 100000, idempotencyKey: 'k3' }),
            ]);
            assert.equal(String(r1.settlement._id), String(r2.settlement._id));
            assert.equal(String(r2.settlement._id), String(r3.settlement._id));
            assert.equal(db.settlements.length, 1);
            assert.equal(r1.settlement.gateway, 'DIRECT_UPI');

            // Creating order MUST NOT reduce dues
            const beforeVerify = await getProviderFinancialSummary(providerId, { ledgerMode: 'LIVE' });
            assert.equal(beforeVerify.outstandingDuePaise, 100000);

            // Creating conflicting partial order while full order is open -> 409 ACTIVE_SETTLEMENT_EXISTS
            await assert.rejects(
                () => createSettlementOrder({ providerId, amountPaise: 40000 }),
                (err) => err.code === 'ACTIVE_SETTLEMENT_EXISTS' && err.statusCode === 409
            );

            // Cancel active full order -> still ₹1000 due, now allow partial ₹400 order
            await cancelSettlementOrder({ providerId, settlementId: r1.settlement._id });
            const partial1 = await createSettlementOrder({ providerId, amountPaise: 40000 });
            assert.equal(partial1.reused, false);

            // Simulate failure -> dues unchanged, retry allowed
            await markSettlementFailedOrExpired({ settlementId: partial1.settlement._id, status: 'FAILED', reason: 'Bank declined' });
            assert.equal((await getProviderFinancialSummary(providerId, { ledgerMode: 'LIVE' })).outstandingDuePaise, 100000);

            // Simulate expiry -> dues unchanged, retry allowed
            const partial2 = await createSettlementOrder({ providerId, amountPaise: 40000 });
            await markSettlementFailedOrExpired({ settlementId: partial2.settlement._id, status: 'EXPIRED' });
            assert.equal((await getProviderFinancialSummary(providerId, { ledgerMode: 'LIVE' })).outstandingDuePaise, 100000);

            // Valid partial payment ₹400 + duplicate verify replay
            const partial3 = await createSettlementOrder({ providerId, amountPaise: 40000 });
            const payId = '411122223333';
            const [v1, v2] = await Promise.all([
                verifyAndFinalizeSettlement({ settlementId: partial3.settlement._id, gatewayOrderId: partial3.settlement.gatewayOrderId, gatewayPaymentId: payId, expectedAmountPaise: 40000 }),
                verifyAndFinalizeSettlement({ settlementId: partial3.settlement._id, gatewayOrderId: partial3.settlement.gatewayOrderId, gatewayPaymentId: payId, expectedAmountPaise: 40000 }),
            ]);
            assert.equal(v1.settlement.status, 'PAID');
            assert.equal(v2.settlement.status, 'PAID');
            assert.ok(v1.alreadyPaid || v2.alreadyPaid);

            const midSummary = await getProviderFinancialSummary(providerId, { ledgerMode: 'LIVE' });
            assert.equal(midSummary.outstandingDuePaise, 60000);
            assert.equal(midSummary.settlementsPaidPaise, 40000);

            // Overpayment above remaining ₹600 rejected
            await assert.rejects(
                () => createSettlementOrder({ providerId, amountPaise: 70000 }),
                (err) => err.code === 'OVERPAYMENT_NOT_ALLOWED'
            );

            // Full remaining payment ₹600 brings dues to ₹0
            const finalOrder = await createSettlementOrder({ providerId, amountPaise: 60000 });
            await verifyAndFinalizeSettlement({
                settlementId: finalOrder.settlement._id,
                gatewayOrderId: finalOrder.settlement.gatewayOrderId,
                gatewayPaymentId: '444455556666',
                expectedAmountPaise: 60000,
            });

            const done = await getProviderFinancialSummary(providerId, { ledgerMode: 'LIVE' });
            assert.equal(done.outstandingDuePaise, 0);
            assert.equal(done.settlementsPaidPaise, 100000);
        });
    });

    test('withdrawals: online-only balance, atomic reservation against race, duplicate idempotency, strict admin lifecycle, rejection reversal & cancel', async () => {
        await createInMemoryFinanceEnv(async (db) => {
            const providerId = makeId();

            // Cash ₹2000 collected + Online ₹500 net earnings
            const cash = makeBooking({ providerId, isCash: true, grossPaise: 200000, companyChargesPaise: 0, netEarningsPaise: 200000 });
            const online = makeBooking({ providerId, isCash: false, grossPaise: 60000, companyChargesPaise: 10000, netEarningsPaise: 50000 });
            db.bookings.push(cash, online);
            await recordBookingCompletionLedger(cash, providerId);
            await recordBookingCompletionLedger(online, providerId);

            // Cannot withdraw ₹600 even though cash + lifetime earnings = ₹2500
            await assert.rejects(
                () => createAtomicWithdrawal({ providerId, amount: 600, requestedPaise: 60000, method: 'UPI', details: 'p@upi', ledgerMode: 'LIVE' }),
                (err) => err.code === 'INSUFFICIENT_BALANCE' && err.statusCode === 400
            );

            // Concurrent withdrawal race: two ₹500 requests against ₹500 balance -> EXACTLY ONE succeeds
            const raceResults = await Promise.allSettled([
                createAtomicWithdrawal({ providerId, amount: 500, requestedPaise: 50000, method: 'UPI', details: 'p@upi', idempotencyKey: 'wd-a', ledgerMode: 'LIVE' }),
                createAtomicWithdrawal({ providerId, amount: 500, requestedPaise: 50000, method: 'UPI', details: 'p@upi', idempotencyKey: 'wd-b', ledgerMode: 'LIVE' }),
            ]);
            const fulfilled = raceResults.filter((r) => r.status === 'fulfilled');
            const rejected = raceResults.filter((r) => r.status === 'rejected');
            assert.equal(fulfilled.length, 1);
            assert.equal(rejected.length, 1);
            assert.equal(rejected[0].reason.code, 'INSUFFICIENT_BALANCE');

            const w1 = fulfilled[0].value.withdrawal;
            assert.equal((await getProviderFinancialSummary(providerId, { ledgerMode: 'LIVE' })).availableOnlineWithdrawalPaise, 0);
            assert.equal((await getProviderFinancialSummary(providerId, { ledgerMode: 'LIVE' })).withdrawnReservedPaise, 50000);

            // Duplicate idempotencyKey returns existing withdrawal without double-reserving
            const dupRes = await createAtomicWithdrawal({
                providerId,
                amount: 500,
                requestedPaise: 50000,
                method: 'UPI',
                details: 'p@upi',
                idempotencyKey: w1.idempotencyKey,
                ledgerMode: 'LIVE',
            });
            assert.equal(dupRes.reused, true);
            assert.equal(String(dupRes.withdrawal._id), String(w1._id));

            // Admin rejects -> reserved amount returns ONCE; repeated reject is idempotent
            const adminId = makeId();
            await transitionWithdrawalStatus({ withdrawalId: w1._id, nextStatus: 'rejected', rejectionReason: 'Invalid UPI', actorId: adminId });
            await transitionWithdrawalStatus({ withdrawalId: w1._id, nextStatus: 'rejected', rejectionReason: 'Duplicate click', actorId: adminId });
            const afterReject = await getProviderFinancialSummary(providerId, { ledgerMode: 'LIVE' });
            assert.equal(afterReject.availableOnlineWithdrawalPaise, 50000);
            assert.equal(afterReject.withdrawnReservedPaise, 0);
            assert.equal(afterReject.withdrawnPaidPaise, 0);

            // Cannot mark a rejected withdrawal paid
            await assert.rejects(
                () => transitionWithdrawalStatus({ withdrawalId: w1._id, nextStatus: 'paid', actorId: adminId }),
                (err) => err.code === 'INVALID_WITHDRAWAL_TRANSITION' && err.statusCode === 409
            );

            // Provider creates & cancels own pending withdrawal -> returns balance once
            const wCancel = (await createAtomicWithdrawal({ providerId, amount: 200, requestedPaise: 20000, method: 'UPI', details: 'p@upi', ledgerMode: 'LIVE' })).withdrawal;
            assert.equal((await getProviderFinancialSummary(providerId, { ledgerMode: 'LIVE' })).availableOnlineWithdrawalPaise, 30000);
            await transitionWithdrawalStatus({ withdrawalId: wCancel._id, nextStatus: 'cancelled', actorId: providerId, actorRole: 'provider', providerOwnerId: providerId });
            assert.equal((await getProviderFinancialSummary(providerId, { ledgerMode: 'LIVE' })).availableOnlineWithdrawalPaise, 50000);

            // Full paid lifecycle: pending -> processing -> approved -> paid (no double debit!)
            const wPay = (await createAtomicWithdrawal({ providerId, amount: 300, requestedPaise: 30000, method: 'Bank Transfer', details: 'HDFC 1234', ledgerMode: 'LIVE' })).withdrawal;
            const processing = await transitionWithdrawalStatus({ withdrawalId: wPay._id, nextStatus: 'processing', actorId: adminId });
            assert.equal(processing.withdrawal.status, 'processing');
            const approved = await transitionWithdrawalStatus({ withdrawalId: wPay._id, nextStatus: 'approved', actorId: adminId });
            assert.equal(approved.withdrawal.status, 'approved');
            assert.equal(approved.withdrawal.referenceId, 'WD-' + String(wPay._id).toUpperCase());
            assert.equal(approved.summary.withdrawnPaidPaise, 0);
            await assert.rejects(() => transitionWithdrawalStatus({ withdrawalId: wPay._id, nextStatus: 'processing', actorId: adminId }), e => e.code === 'INVALID_WITHDRAWAL_TRANSITION');
            await transitionWithdrawalStatus({ withdrawalId: wPay._id, nextStatus: 'paid', transactionReference: 'UTR123456', actorId: adminId });
            // Duplicate paid call is idempotent
            const paidReplay = await transitionWithdrawalStatus({ withdrawalId: wPay._id, nextStatus: 'paid', transactionReference: 'UTR123456', actorId: adminId });
            assert.equal(paidReplay.alreadyApplied, true);
            assert.equal(paidReplay.withdrawal.referenceId, approved.withdrawal.referenceId);

            const afterPaid = await getProviderFinancialSummary(providerId, { ledgerMode: 'LIVE' });
            assert.equal(afterPaid.availableOnlineWithdrawalPaise, 20000);
            assert.equal(afterPaid.withdrawnReservedPaise, 0);
            assert.equal(afterPaid.withdrawnPaidPaise, 30000);

            // Rejecting a PAID withdrawal must FAIL with 409 (no free money!)
            await assert.rejects(
                () => transitionWithdrawalStatus({ withdrawalId: wPay._id, nextStatus: 'rejected', actorId: adminId }),
                (err) => err.code === 'INVALID_WITHDRAWAL_TRANSITION' && err.statusCode === 409
            );
        });
    });

    test('recovery after interrupted ledger write reconciles missing booking, settlement, and withdrawal entries without duplicating or double-offsetting', async () => {
        await createInMemoryFinanceEnv(async (db) => {
            const providerId = makeId();

            // Prior cash booking with ₹300 due
            const cash = makeBooking({ providerId, isCash: true, grossPaise: 100000, companyChargesPaise: 30000, netEarningsPaise: 70000 });
            db.bookings.push(cash);
            await recordBookingCompletionLedger(cash, providerId);

            // Simulate interrupted online booking write: allocation saved, only net_earnings written, ledgerRecordedAt still null
            const interruptedBooking = makeBooking({
                providerId,
                isCash: false,
                grossPaise: 100000,
                companyChargesPaise: 20000,
                netEarningsPaise: 80000,
            });
            interruptedBooking.ledgerAllocation = {
                ledgerMode: 'LIVE',
                isCash: false,
                grossPaise: 100000,
                companyChargesPaise: 20000,
                netEarningsPaise: 80000,
                priorDueBeforePaise: 30000,
                priorDueOffsetPaise: 30000,
                onlinePayoutCreditedPaise: 50000,
                companyPaidPaise: 50000,
            };
            db.bookings.push(interruptedBooking);
            await ProviderLedgerEntry.create({
                eventId: `booking:${interruptedBooking._id}:net_earnings`,
                ledgerMode: 'LIVE',
                providerId,
                bookingId: interruptedBooking._id,
                entryType: 'PROVIDER_NET_EARNING_CREDITED',
                bucket: 'NET_EARNINGS',
                direction: 'CREDIT',
                amountPaise: 80000,
            });

            // Simulate PAID settlement missing ledger entries
            const orphanPaidSettlement = {
                _id: makeId(),
                settlementNumber: 'STL-2027-999999',
                receiptNumber: 'RCP-2027-999999',
                providerId,
                ledgerMode: 'LIVE',
                amountPaise: 10000,
                status: 'PAID',
                gateway: 'RAZORPAY',
                gatewayOrderId: 'order_orphan_1',
                gatewayPaymentId: 'pay_orphan_1',
                outstandingAfterPaise: null,
            };
            db.settlements.push(orphanPaidSettlement);

            // Simulate paid withdrawal missing ledger entries
            const orphanPaidWd = {
                _id: makeId(),
                user: providerId,
                providerId,
                ledgerMode: 'LIVE',
                amount: 200,
                amountPaise: 20000,
                method: 'UPI',
                details: 'p@upi',
                status: 'paid',
                transactionReference: 'UTR-ORPHAN',
            };
            db.withdrawals.push(orphanPaidWd);

            const stats1 = await reconcileProviderFinanceLedger(providerId, { ledgerMode: 'LIVE' });
            assert.equal(stats1.bookingsReconciled, 1);
            assert.equal(stats1.settlementsReconciled, 1);
            assert.equal(stats1.withdrawalsReconciled, 2); // reserved + paid

            const countAfterFirst = db.ledger.length;
            // Running reconciliation a second time produces ZERO duplicates
            const stats2 = await reconcileProviderFinanceLedger(providerId, { ledgerMode: 'LIVE' });
            assert.equal(stats2.bookingsReconciled, 0);
            assert.equal(stats2.settlementsReconciled, 0);
            assert.equal(stats2.withdrawalsReconciled, 0);
            assert.equal(db.ledger.length, countAfterFirst);

            const sum = await getProviderFinancialSummary(providerId, { ledgerMode: 'LIVE' });
            assert.equal(sum.netEarningsPaise, 150000); // 700 + 800
            assert.equal(sum.priorDuesRecoveredOnlinePaise, 30000);
            assert.equal(sum.onlineChargesRetainedPaise, 20000);
            assert.equal(sum.directSettlementsPaidPaise, 10000);
            assert.equal(sum.settlementsPaidPaise, 60000); // 200 + 300 + 100
            assert.equal(sum.outstandingDuePaise, 0);
            assert.equal(sum.withdrawnPaidPaise, 20000);
            assert.equal(sum.availableOnlineWithdrawalPaise, 30000); // 500 - 200
        });
    });

    test('LIVE mode blocks TEST sandbox settlements and TEST balances never mix with LIVE', async () => {
        await createInMemoryFinanceEnv(async (db) => {
            const providerId = makeId();
            const testBooking = makeBooking({
                providerId,
                isCash: false,
                isDemo: true,
                grossPaise: 100000,
                companyChargesPaise: 15000,
                netEarningsPaise: 85000,
            });
            db.bookings.push(testBooking);
            await recordBookingCompletionLedger(testBooking, providerId, { ledgerMode: 'TEST' });

            const liveSum = await getProviderFinancialSummary(providerId, { ledgerMode: 'LIVE' });
            const testSum = await getProviderFinancialSummary(providerId, { ledgerMode: 'TEST' });
            assert.equal(liveSum.netEarningsPaise, 0);
            assert.equal(liveSum.availableOnlineWithdrawalPaise, 0);
            assert.equal(testSum.netEarningsPaise, 85000);
            assert.equal(testSum.availableOnlineWithdrawalPaise, 85000);

            // Cannot withdraw TEST earnings from LIVE mode
            await assert.rejects(
                () => createAtomicWithdrawal({ providerId, amount: 100, requestedPaise: 10000, method: 'UPI', details: 'p@upi', ledgerMode: 'LIVE' }),
                (err) => err.code === 'INSUFFICIENT_BALANCE'
            );

            // Cannot create LIVE settlement order when UPI_MERCHANT_VPA is missing (fails closed)
            const cash = makeBooking({ providerId, isCash: true, grossPaise: 100000, companyChargesPaise: 10000, netEarningsPaise: 90000 });
            db.bookings.push(cash);
            await recordBookingCompletionLedger(cash, providerId, { ledgerMode: 'LIVE' });
            const prevVpa = process.env.UPI_MERCHANT_VPA;
            delete process.env.UPI_MERCHANT_VPA;
            try {
                await assert.rejects(
                    () => createSettlementOrder({ providerId, amountPaise: 10000 }),
                    (err) => err.code === 'UPI_NOT_CONFIGURED' && err.statusCode === 503
                );
            } finally {
                if (prevVpa !== undefined) process.env.UPI_MERCHANT_VPA = prevVpa;
            }

            // Pure aggregator sanity check
            const agg = aggregateLedgerEntries([
                { bucket: 'ONLINE_PAYOUT', direction: 'CREDIT', amountPaise: 80000, entryType: 'ONLINE_PAYOUT_CREDITED' },
                { bucket: 'ONLINE_PAYOUT', direction: 'DEBIT', amountPaise: 30000, entryType: 'WITHDRAWAL_RESERVED' },
                { bucket: 'WITHDRAWALS_PAID', direction: 'CREDIT', amountPaise: 30000, entryType: 'WITHDRAWAL_PAID' },
            ]);
            assert.equal(agg.availableOnlineWithdrawalPaise, 50000);
            assert.equal(agg.withdrawnReservedPaise, 0);
            assert.equal(agg.withdrawnPaidPaise, 30000);
        });
    });
});
