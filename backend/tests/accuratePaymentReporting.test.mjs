import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';

import Booking from '../models/Booking.js';
import BillingSettings from '../models/BillingSettings.js';
import ProviderLedgerEntry from '../models/ProviderLedgerEntry.js';
import ProviderSettlement from '../models/ProviderSettlement.js';
import Withdrawal from '../models/Withdrawal.js';
import User from '../models/User.js';
import Counter from '../models/Counter.js';
import BillingAuditLog from '../models/BillingAuditLog.js';
import Notification from '../models/Notification.js';
import PushSubscription from '../models/PushSubscription.js';
import { calculateBillingQuote } from '../services/billingEngineService.js';
import {
    aggregateLedgerEntries,
    aggregatePlatformFinanceOverview,
    decomposeBookingBillingBreakdown,
    getProviderFinancialSummary,
    getProviderFinanceHistoryFromLedger,
    getProviderVerifiedBookingHistory,
    getProviderCompletedBookingHistory,
    recordBookingCompletionLedger,
    recordRefundLedgerAdjustment,
    reconcileProviderFinanceLedger,
    createAtomicWithdrawal,
    transitionWithdrawalStatus,
    resolveServerLedgerMode,
} from '../services/settlementLedgerService.js';
import { createWithdrawalRequest } from '../controllers/withdrawalController.js';

const makeId = () => new mongoose.Types.ObjectId();

const matchFilter = (doc, filter = {}) => {
    if (!filter || Object.keys(filter).length === 0) return true;
    for (const [key, val] of Object.entries(filter)) {
        if (key === '$and') {
            if (!val.every((c) => matchFilter(doc, c))) return false;
            continue;
        }
        if (key === '$or') {
            if (!val.some((c) => matchFilter(doc, c))) return false;
            continue;
        }
        const docVal = key.split('.').reduce((acc, p) => (acc == null ? undefined : acc[p]), doc);
        if (val && typeof val === 'object' && !(val instanceof mongoose.Types.ObjectId) && !(val instanceof Date)) {
            if ('$exists' in val) {
                const exists = docVal !== undefined;
                if (Boolean(val.$exists) !== exists) return false;
            }
            if ('$in' in val) {
                const arr = val.$in.map((x) => String(x));
                if (Array.isArray(docVal)) {
                    if (!docVal.some((x) => arr.includes(String(x)))) return false;
                } else if (!arr.includes(String(docVal))) return false;
            }
            if ('$ne' in val) {
                if (val.$ne === null) {
                    if (docVal === null || docVal === undefined) return false;
                } else if (String(docVal) === String(val.$ne)) return false;
            }
            if ('$gt' in val && !(Number(docVal) > Number(val.$gt))) return false;
            if ('$gte' in val) {
                const dv = docVal instanceof Date ? docVal.getTime() : Number(docVal);
                const tv = val.$gte instanceof Date ? val.$gte.getTime() : Number(val.$gte);
                if (!(dv >= tv)) return false;
            }
            if ('$lte' in val) {
                const dv = docVal instanceof Date ? docVal.getTime() : Number(docVal);
                const tv = val.$lte instanceof Date ? val.$lte.getTime() : Number(val.$lte);
                if (!(dv <= tv)) return false;
            }
            continue;
        }
        if (val === null) {
            if (docVal !== null && docVal !== undefined) return false;
        } else if (String(docVal) !== String(val)) {
            return false;
        }
    }
    return true;
};

const wrapChain = (result) => {
    const clone = (val) => {
        if (Array.isArray(val)) return val.map((item) => (item && typeof item === 'object' ? { ...item } : item));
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
        then(onFulfilled, onRejected) { return Promise.resolve(obj._res).then(onFulfilled, onRejected); },
        catch(onRejected) { return Promise.resolve(obj._res).catch(onRejected); },
    };
    return obj;
};

const withInMemoryDb = async (fn) => {
    const stores = {
        bookings: [],
        ledger: [],
        settlements: [],
        withdrawals: [],
        users: [],
        counters: new Map(),
        audits: [],
    };
    const originals = new Map();
    const patch = (model, name, impl) => {
        const key = `${model.modelName}.${name}`;
        if (!originals.has(key)) originals.set(key, [model, name, model[name]]);
        model[name] = impl;
    };
    const restoreAll = () => {
        for (const [, [model, name, orig]] of originals) {
            model[name] = orig;
        }
    };

    try {
        patch(BillingSettings, 'findById', () =>
            wrapChain({
                _id: 'global',
                settlementRestrictionEnabled: true,
                maxOutstandingDuePaise: 100000,
                warningThresholdPaise: 70000,
                allowPartialSettlement: true,
                minPartialSettlementPaise: 10000,
                defaultCustomerTaxBps: 1000,
                defaultProviderCommissionBps: 2000,
                currency: 'INR',
            })
        );
        patch(BillingAuditLog, 'create', async (doc) => {
            const row = { _id: makeId(), ...doc, createdAt: new Date() };
            stores.audits.push(row);
            return row;
        });
        patch(Notification, 'findOne', () => wrapChain(null));
        patch(Notification, 'create', async (doc) => ({ _id: makeId(), ...doc }));
        patch(Notification, 'updateOne', async () => ({ matchedCount: 0, modifiedCount: 0 }));
        patch(Notification, 'countDocuments', async () => 0);
        patch(PushSubscription, 'find', () => wrapChain([]));
        patch(Counter, 'findOneAndUpdate', async (filter, update) => {
            const next = (stores.counters.get(filter._id) || 0) + (update?.$inc?.seq || 1);
            stores.counters.set(filter._id, next);
            return { _id: filter._id, seq: next };
        });
        patch(User, 'findById', (id) =>
            wrapChain(stores.users.find((u) => String(u._id) === String(id)) || null)
        );
        patch(User, 'find', (filter) =>
            wrapChain(stores.users.filter((u) => matchFilter(u, filter)))
        );

        patch(Booking, 'findById', (id) =>
            wrapChain(stores.bookings.find((b) => String(b._id) === String(id)) || null)
        );
        patch(Booking, 'find', (filter) =>
            wrapChain(stores.bookings.filter((b) => matchFilter(b, filter)))
        );
        patch(Booking, 'updateOne', async (filter, update) => {
            const b = stores.bookings.find((x) => matchFilter(x, filter));
            if (!b) return { matchedCount: 0, modifiedCount: 0 };
            if (update.$set) {
                for (const [k, v] of Object.entries(update.$set)) {
                    const parts = k.split('.');
                    let t = b;
                    for (let i = 0; i < parts.length - 1; i += 1) {
                        t[parts[i]] = t[parts[i]] && typeof t[parts[i]] === 'object' ? { ...t[parts[i]] } : {};
                        t = t[parts[i]];
                    }
                    t[parts[parts.length - 1]] = v;
                }
            }
            if (update.$inc) {
                for (const [k, v] of Object.entries(update.$inc)) {
                    b[k] = Number(b[k] || 0) + Number(v);
                }
            }
            return { matchedCount: 1, modifiedCount: 1 };
        });

        patch(ProviderLedgerEntry, 'find', (filter) =>
            wrapChain(stores.ledger.filter((e) => matchFilter(e, filter)))
        );
        patch(ProviderLedgerEntry, 'findOne', (filter) =>
            wrapChain(stores.ledger.find((e) => matchFilter(e, filter)) || null)
        );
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
                const row = {
                    _id: makeId(),
                    ledgerMode: 'LIVE',
                    hiddenFromActive: false,
                    createdAt: d.createdAt || new Date(),
                    ...d,
                };
                stores.ledger.push(row);
                out.push(row);
            }
            return isArr ? out : out[0];
        });

        patch(ProviderSettlement, 'find', (filter) =>
            wrapChain(stores.settlements.filter((s) => matchFilter(s, filter)))
        );
        patch(ProviderSettlement, 'findOne', (filter) =>
            wrapChain(stores.settlements.find((s) => matchFilter(s, filter)) || null)
        );
        patch(ProviderSettlement, 'updateMany', async (filter, update) => {
            let count = 0;
            for (const s of stores.settlements) {
                if (matchFilter(s, filter)) {
                    if (update.$set) Object.assign(s, update.$set);
                    count += 1;
                }
            }
            return { modifiedCount: count };
        });

        patch(Withdrawal, 'find', (filter) =>
            wrapChain(stores.withdrawals.filter((w) => matchFilter(w, filter)))
        );
        patch(Withdrawal, 'findById', (id) =>
            wrapChain(stores.withdrawals.find((w) => String(w._id) === String(id)) || null)
        );
        patch(Withdrawal, 'findOne', (filter) =>
            wrapChain(stores.withdrawals.find((w) => matchFilter(w, filter)) || null)
        );
        patch(Withdrawal, 'create', async (docOrArr) => {
            const isArr = Array.isArray(docOrArr);
            const docs = isArr ? docOrArr : [docOrArr];
            const out = [];
            for (const d of docs) {
                if (d.idempotencyKey && stores.withdrawals.some((w) => String(w.user) === String(d.user) && w.idempotencyKey === d.idempotencyKey)) {
                    const err = new Error('Duplicate idempotencyKey');
                    err.code = 11000;
                    throw err;
                }
                const row = { _id: makeId(), createdAt: new Date(), ...d };
                stores.withdrawals.push(row);
                out.push(row);
            }
            return isArr ? out : out[0];
        });
        patch(Withdrawal, 'findOneAndUpdate', (filter, update) => {
            const w = stores.withdrawals.find((x) => matchFilter(x, filter));
            if (!w) return wrapChain(null);
            if (update.$set) Object.assign(w, update.$set);
            return wrapChain(w);
        });

        await fn(stores);
    } finally {
        restoreAll();
    }
};

describe('Accurate payment, company earnings, reconciliation, and settlement reporting', () => {
    test('₹1,113 online collection reconciles ₹708 net + ₹374.34 company charges + ₹30.66 other charges without losing paise or creating duplicate dues', async () => {
        // Real rule set producing ₹1,113.00 total from ₹885.00 service subtotal via calculateBillingQuote (zero hardcoding in services)
        const rules = [
            {
                ruleKey: 'default-provider-commission',
                version: 1,
                name: 'Platform Commission (20%)',
                type: 'COMMISSION',
                valueType: 'PERCENTAGE',
                rateBps: 2000,
                calculationBase: 'ITEM_SUBTOTAL',
                taxInclusion: 'EXCLUSIVE',
                payer: 'PROVIDER',
                recipient: 'COMPANY',
                remittedBy: 'COMPANY',
                priority: 200,
                status: 'PUBLISHED',
                scope: { level: 'GLOBAL' },
            },
            {
                ruleKey: 'gst-tax-component',
                version: 1,
                name: 'GST / Remitted Tax',
                type: 'GST',
                valueType: 'FIXED_PAISE',
                fixedPaise: 19734, // ₹197.34 -> 17700 + 19734 = 37434 paise (₹374.34)
                calculationBase: 'TAXABLE_SUBTOTAL',
                taxInclusion: 'EXCLUSIVE',
                payer: 'CUSTOMER',
                recipient: 'TAX_AUTHORITY',
                remittedBy: 'COMPANY',
                priority: 50,
                status: 'PUBLISHED',
                scope: { level: 'GLOBAL' },
            },
            {
                ruleKey: 'convenience-fee',
                version: 1,
                name: 'Customer Convenience Fee',
                type: 'PLATFORM_FEE',
                valueType: 'FIXED_PAISE',
                fixedPaise: 3066, // ₹30.66 -> 88500 + 19734 + 3066 = 111300 paise (₹1,113.00)
                calculationBase: 'TAXABLE_SUBTOTAL',
                taxInclusion: 'EXCLUSIVE',
                payer: 'CUSTOMER',
                recipient: 'COMPANY',
                remittedBy: 'COMPANY',
                priority: 60,
                status: 'PUBLISHED',
                scope: { level: 'GLOBAL' },
            },
        ];

        const quote = calculateBillingQuote(
            {
                catalogSubtotalPaise: 88500,
                discountPaise: 0,
                paymentMethod: 'online',
                bookingMode: 'FIXED_PRICE',
            },
            rules
        );

        assert.equal(quote.customerTotalPaise, 111300);
        assert.equal(quote.providerNetEarningsPaise, 70800);
        assert.equal(quote.companyGrossSettlementDuePaise, 37434);
        assert.equal(quote.providerOwesCompanyPaise, 0);

        const decomp = decomposeBookingBillingBreakdown(quote);
        assert.equal(decomp.grossPaise, 111300);
        assert.equal(decomp.netEarningsPaise, 70800);
        assert.equal(decomp.companyChargesPaise, 37434);
        assert.equal(decomp.commissionAndFeesPaise, 17700);
        assert.equal(decomp.taxesInCompanyDuePaise, 19734);
        assert.equal(decomp.otherChargesOutsideDuePaise, 3066);
        assert.equal(decomp.roundingOrUnclassifiedPaise, 0);
        assert.equal(decomp.reconciliationBalanced, true);
        assert.equal(
            decomp.netEarningsPaise + decomp.companyChargesPaise + decomp.otherChargesOutsideDuePaise + decomp.taxesOutsideDuePaise + decomp.roundingOrUnclassifiedPaise,
            decomp.grossPaise
        );

        await withInMemoryDb(async (stores) => {
            const providerId = makeId();
            const booking = {
                _id: makeId(),
                serviceOrderId: 'SN-1113-ONLINE',
                provider: providerId,
                status: 'completed',
                paymentMode: 'Online',
                paymentMethod: 'upi',
                paymentStatus: 'paid',
                isDemoPayment: false,
                recordType: 'LIVE',
                totalPrice: 1113,
                totalPricePaise: 111300,
                billingSnapshot: quote,
                paymentGatewayOrderId: 'order_1113',
                paymentGatewayPaymentId: 'pay_1113',
                paymentReference: 'pay_1113',
            };
            stores.bookings.push(booking);

            // Execute twice (simulate duplicate webhook/callback replay)
            await recordBookingCompletionLedger(booking, providerId, { ledgerMode: 'LIVE' });
            await recordBookingCompletionLedger(booking, providerId, { ledgerMode: 'LIVE' });

            // Exactly 1 entry per event type (zero duplicates)
            assert.equal(
                stores.ledger.filter((e) => e.entryType === 'BOOKING_ONLINE_COLLECTED').length,
                1
            );
            assert.equal(
                stores.ledger.filter((e) => e.entryType === 'COMPANY_DUE_ACCRUED').length,
                0,
                'Online booking must NEVER create a COMPANY_DUE_ACCRUED debit'
            );

            const sum = await getProviderFinancialSummary(providerId, { ledgerMode: 'LIVE' });
            assert.equal(sum.cashCollectedPaise, 0);
            assert.equal(sum.onlineCollectedPaise, 111300);
            assert.equal(sum.totalCollectedPaise, 111300);
            assert.equal(sum.netEarningsPaise, 70800);
            assert.equal(sum.companyChargesEarnedPaise, 37434);
            assert.equal(sum.companyCommissionAndFeesEarnedPaise, 17700);
            assert.equal(sum.taxesInCompanyChargesPaise, 19734);
            assert.equal(sum.otherChargesOutsideCompanyDuePaise, 3066);
            assert.equal(sum.roundingOrUnclassifiedPaise, 0);
            assert.equal(sum.companyAmountReceivedPaise, 37434);
            assert.equal(sum.onlineChargesRetainedPaise, 37434);
            assert.equal(sum.outstandingDuePaise, 0);
            assert.equal(sum.availableOnlineWithdrawalPaise, 70800);

            const hist = await getProviderFinanceHistoryFromLedger(providerId, { ledgerMode: 'LIVE' });
            assert.equal(hist.items.length, 1);
            assert.equal(hist.items[0].onlineCollectedPaise, 111300);
            assert.equal(hist.items[0].netEarningsPaise, 70800);
            assert.equal(hist.items[0].companyChargesRetainedPaise, 37434);
            assert.equal(hist.items[0].companyCommissionAndFeesPaise, 17700);
            assert.equal(hist.items[0].taxesPaise, 19734);
            assert.equal(hist.items[0].otherChargesPaise, 3066);
            assert.equal(hist.items[0].reconciliationBalanced, true);
        });
    });

    test('mixed cash + online offsets + settlements + refunds + multi-provider row sum === admin overview', async () => {
        await withInMemoryDb(async (stores) => {
            const p1 = makeId();
            const p2 = makeId();

            // Provider 1: Cash ₹1,000 (₹300 due, ₹700 net) -> Online ₹1,000 (₹200 charges, ₹800 net -> offsets ₹300 prior due, ₹500 payout)
            const b1 = {
                _id: makeId(),
                serviceOrderId: 'CASH-1',
                provider: p1,
                status: 'completed',
                paymentMode: 'Cash',
                paymentMethod: 'cash_on_delivery',
                paymentStatus: 'paid',
                recordType: 'LIVE',
                totalPricePaise: 100000,
                billingSnapshot: {
                    customerTotalPaise: 100000,
                    providerNetEarningsPaise: 70000,
                    companyGrossSettlementDuePaise: 30000,
                    providerDeductionBreakdown: [
                        { ruleKey: 'comm', ruleName: 'Commission', type: 'COMMISSION', amountPaise: 20000, payer: 'PROVIDER', recipient: 'COMPANY', remittedBy: 'COMPANY' },
                        { ruleKey: 'gst', ruleName: 'GST', type: 'GST', amountPaise: 10000, payer: 'CUSTOMER', recipient: 'TAX_AUTHORITY', remittedBy: 'COMPANY' },
                    ],
                },
            };
            const b2 = {
                _id: makeId(),
                serviceOrderId: 'ONL-1',
                provider: p1,
                status: 'completed',
                paymentMode: 'Online',
                paymentMethod: 'upi',
                paymentStatus: 'paid',
                recordType: 'LIVE',
                totalPricePaise: 100000,
                billingSnapshot: {
                    customerTotalPaise: 100000,
                    providerNetEarningsPaise: 80000,
                    companyGrossSettlementDuePaise: 20000,
                    providerDeductionBreakdown: [
                        { ruleKey: 'comm', ruleName: 'Commission', type: 'COMMISSION', amountPaise: 20000, payer: 'PROVIDER', recipient: 'COMPANY', remittedBy: 'COMPANY' },
                    ],
                },
            };

            // Provider 2: Cash ₹600 (₹180 due, ₹420 net) -> Partial direct settlement ₹100 (MUST NOT count as customer collection)
            const b3 = {
                _id: makeId(),
                serviceOrderId: 'CASH-2',
                provider: p2,
                status: 'completed',
                paymentMode: 'Cash',
                paymentMethod: 'cash_on_delivery',
                paymentStatus: 'paid',
                recordType: 'LIVE',
                totalPricePaise: 60000,
                billingSnapshot: {
                    customerTotalPaise: 60000,
                    providerNetEarningsPaise: 42000,
                    companyGrossSettlementDuePaise: 18000,
                    providerDeductionBreakdown: [
                        { ruleKey: 'comm', ruleName: 'Commission', type: 'COMMISSION', amountPaise: 18000, payer: 'PROVIDER', recipient: 'COMPANY', remittedBy: 'COMPANY' },
                    ],
                },
            };
            stores.bookings.push(b1, b2, b3);

            await recordBookingCompletionLedger(b1, p1, { ledgerMode: 'LIVE' });
            await recordBookingCompletionLedger(b2, p1, { ledgerMode: 'LIVE' });
            await recordBookingCompletionLedger(b3, p2, { ledgerMode: 'LIVE' });

            // Add verified partial direct settlement of ₹100 for Provider 2
            stores.ledger.push(
                {
                    _id: makeId(),
                    eventId: 'settlement:s1:paid',
                    ledgerMode: 'LIVE',
                    providerId: p2,
                    entryType: 'SETTLEMENT_PAYMENT_VERIFIED',
                    bucket: 'COMPANY_DUES',
                    direction: 'CREDIT',
                    amountPaise: 10000,
                    createdAt: new Date(),
                },
                {
                    _id: makeId(),
                    eventId: 'settlement:s1:paid_bucket',
                    ledgerMode: 'LIVE',
                    providerId: p2,
                    entryType: 'SETTLEMENT_PAYMENT_VERIFIED',
                    bucket: 'SETTLEMENT_PAID',
                    direction: 'CREDIT',
                    amountPaise: 10000,
                    createdAt: new Date(),
                }
            );

            // Refund ₹50 on Provider 1 online booking & withdraw ₹200
            await recordRefundLedgerAdjustment({
                booking: b2,
                refundAmountPaise: 5000,
                reason: 'Partial customer goodwill refund',
                actorId: makeId(),
                gatewayRefundId: 'rfnd_1',
            });
            const wd = (await createAtomicWithdrawal({
                providerId: p1,
                amount: 200,
                requestedPaise: 20000,
                method: 'UPI',
                details: 'p1@upi',
                idempotencyKey: 'wd-p1-1',
                ledgerMode: 'LIVE',
            })).withdrawal;
            await transitionWithdrawalStatus({
                withdrawalId: wd._id,
                nextStatus: 'approved',
                actorId: makeId(),
            });
            await transitionWithdrawalStatus({
                withdrawalId: wd._id,
                nextStatus: 'paid',
                transactionReference: 'UTR999',
                actorId: makeId(),
            });

            const s1 = await getProviderFinancialSummary(p1, { ledgerMode: 'LIVE' });
            const s2 = await getProviderFinancialSummary(p2, { ledgerMode: 'LIVE' });

            // Settlement payment on p2 MUST NOT count as customer collection
            assert.equal(s2.cashCollectedPaise, 60000);
            assert.equal(s2.onlineCollectedPaise, 0);
            assert.equal(s2.totalCollectedPaise, 60000);
            assert.equal(s2.directSettlementsPaidPaise, 10000);
            assert.equal(s2.companyAmountReceivedPaise, 10000);
            assert.equal(s2.outstandingDuePaise, 8000);

            // Verify p1 post-refund & post-withdrawal
            assert.equal(s1.availableOnlineWithdrawalPaise, 50000 - 5000 - 20000); // ₹250
            assert.equal(s1.withdrawnPaidPaise, 20000);
            assert.equal(s1.refundAdjustmentsPaise, 5000);

            // Admin Overview MUST equal exact sum of all provider rows across ALL 8 metrics
            const ov = aggregatePlatformFinanceOverview([s1, s2]);
            assert.equal(ov.totalCashCollectedPaise, s1.cashCollectedPaise + s2.cashCollectedPaise);
            assert.equal(ov.totalCashCollectedPaise, 160000);
            assert.equal(ov.totalOnlineCollectedPaise, s1.onlineCollectedPaise + s2.onlineCollectedPaise);
            assert.equal(ov.totalOnlineCollectedPaise, 100000);
            assert.equal(ov.totalCollectionPaise, 260000);
            assert.equal(ov.totalCompanyEarningsPaise, s1.companyChargesEarnedPaise + s2.companyChargesEarnedPaise);
            assert.equal(ov.totalCompanyEarningsPaise, 30000 + 20000 + 18000);
            assert.equal(ov.companyAmountReceivedPaise, s1.companyAmountReceivedPaise + s2.companyAmountReceivedPaise);
            assert.equal(ov.companyAmountReceivedPaise, 50000 + 10000);
            assert.equal(ov.totalOutstandingDuesPaise, s1.outstandingDuePaise + s2.outstandingDuePaise);
            assert.equal(ov.totalOutstandingDuesPaise, 8000);
            assert.equal(ov.totalProviderNetEarningsPaise, s1.netEarningsPaise + s2.netEarningsPaise);
            assert.equal(ov.totalProviderNetEarningsPaise, 70000 + 80000 + 42000);
            assert.equal(ov.availableProviderPayoutsPaise, s1.availableOnlineWithdrawalPaise + s2.availableOnlineWithdrawalPaise);
            assert.equal(ov.availableProviderPayoutsPaise, 25000);
        });
    });

    test('non-destructive reconciliation backfills missing BOOKING_ONLINE_COLLECTED on legacy online booking without re-running prior due offset', async () => {
        await withInMemoryDb(async (stores) => {
            const p1 = makeId();
            const booking = {
                _id: makeId(),
                serviceOrderId: 'LEGACY-ONL-1',
                provider: p1,
                status: 'completed',
                paymentMode: 'Online',
                paymentMethod: 'upi',
                paymentStatus: 'pending',
                isDemoPayment: true,
                demoPaymentStatus: 'paid',
                recordType: 'TEST',
                totalPricePaise: 114720,
                testLedgerRecordedAt: new Date(),
                testLedgerAllocation: {
                    ledgerMode: 'TEST',
                    isCash: false,
                    grossPaise: 114720,
                    companyChargesPaise: 38240,
                    netEarningsPaise: 76480,
                    priorDueBeforePaise: 0,
                    priorDueOffsetPaise: 0,
                    onlinePayoutCreditedPaise: 76480,
                    companyPaidPaise: 38240,
                },
                billingSnapshot: {
                    customerTotalPaise: 114720,
                    providerNetEarningsPaise: 76480,
                    companyGrossSettlementDuePaise: 38240,
                    providerDeductionBreakdown: [
                        { ruleKey: 'comm', ruleName: 'Commission', type: 'COMMISSION', amountPaise: 19120, payer: 'PROVIDER', recipient: 'COMPANY', remittedBy: 'COMPANY' },
                        { ruleKey: 'tax', ruleName: 'Tax', type: 'TAX', amountPaise: 9560, payer: 'CUSTOMER', recipient: 'COMPANY', remittedBy: 'COMPANY' },
                        { ruleKey: 'gst', ruleName: 'GST', type: 'GST', amountPaise: 9560, payer: 'CUSTOMER', recipient: 'COMPANY', remittedBy: 'COMPANY' },
                    ],
                },
                demoPaymentReceiptId: 'SIM-abc-123',
                paymentConfirmationSource: 'SIMULATED_DEV_QR_COLLECTED',
            };
            stores.bookings.push(booking);
            stores.ledger.push(
                { _id: makeId(), eventId: `test:booking:${booking._id}:net_earnings`, ledgerMode: 'TEST', providerId: p1, bookingId: booking._id, entryType: 'PROVIDER_NET_EARNING_CREDITED', bucket: 'NET_EARNINGS', direction: 'CREDIT', amountPaise: 76480, metadata: { source: 'DEMO_SIMULATED' } },
                { _id: makeId(), eventId: `test:booking:${booking._id}:online_due_offset`, ledgerMode: 'TEST', providerId: p1, bookingId: booking._id, entryType: 'COMPANY_DUE_OFFSET_ONLINE', bucket: 'SETTLEMENT_PAID', direction: 'CREDIT', amountPaise: 38240, breakdown: booking.billingSnapshot.providerDeductionBreakdown, metadata: { source: 'DEMO_SIMULATED', kind: 'CURRENT_ONLINE_CHARGE' } },
                { _id: makeId(), eventId: `test:booking:${booking._id}:online_payout`, ledgerMode: 'TEST', providerId: p1, bookingId: booking._id, entryType: 'ONLINE_PAYOUT_CREDITED', bucket: 'ONLINE_PAYOUT', direction: 'CREDIT', amountPaise: 76480, transactionRef: 'SIM-abc-123', metadata: { source: 'DEMO_SIMULATED' } }
            );

            const rec1 = await reconcileProviderFinanceLedger(p1, { ledgerMode: 'TEST' });
            const rec2 = await reconcileProviderFinanceLedger(p1, { ledgerMode: 'TEST' });
            assert.equal(rec1.onlineCollectionsBackfilled, 1);
            assert.equal(rec2.onlineCollectionsBackfilled, 0);

            const testSum = await getProviderFinancialSummary(p1, { ledgerMode: 'TEST' });
            const liveSum = await getProviderFinancialSummary(p1, { ledgerMode: 'LIVE' });
            assert.equal(testSum.onlineCollectedPaise, 114720);
            assert.equal(testSum.companyCommissionAndFeesEarnedPaise, 19120);
            assert.equal(testSum.taxesInCompanyChargesPaise, 19120);
            assert.equal(testSum.hasSimulatedCredits, true);
            assert.equal(liveSum.onlineCollectedPaise, 0, 'Simulated TEST entries must never leak into LIVE totals');
            assert.equal(liveSum.availableOnlineWithdrawalPaise, 0);
        });
    });

    test('provider excess settlement credits anomaly is flagged cleanly without altering historical ledger', () => {
        const sum = aggregateLedgerEntries([
            { eventId: 'b1:due', bucket: 'COMPANY_DUES', entryType: 'COMPANY_DUE_ACCRUED', direction: 'DEBIT', amountPaise: 9897, breakdown: [{ ruleKey: 'r1', type: 'COMMISSION', amountPaise: 9897 }] },
            { eventId: 's1:paid', bucket: 'COMPANY_DUES', entryType: 'SETTLEMENT_PAYMENT_VERIFIED', direction: 'CREDIT', amountPaise: 9897 },
            { eventId: 's2:paid', bucket: 'COMPANY_DUES', entryType: 'SETTLEMENT_PAYMENT_VERIFIED', direction: 'CREDIT', amountPaise: 9897 },
            { eventId: 's3:paid', bucket: 'COMPANY_DUES', entryType: 'SETTLEMENT_PAYMENT_VERIFIED', direction: 'CREDIT', amountPaise: 9897 },
            { eventId: 's1:pb', bucket: 'SETTLEMENT_PAID', entryType: 'SETTLEMENT_PAYMENT_VERIFIED', direction: 'CREDIT', amountPaise: 9897 },
            { eventId: 's2:pb', bucket: 'SETTLEMENT_PAID', entryType: 'SETTLEMENT_PAYMENT_VERIFIED', direction: 'CREDIT', amountPaise: 9897 },
            { eventId: 's3:pb', bucket: 'SETTLEMENT_PAID', entryType: 'SETTLEMENT_PAYMENT_VERIFIED', direction: 'CREDIT', amountPaise: 9897 },
        ]);
        assert.equal(sum.outstandingDuePaise, 0);
        assert.equal(sum.excessSettlementCreditsPaise, 9897 * 2);
        assert.equal(sum.companyChargesEarnedPaise, 9897);
    });

    test('booking deletion reversal cancels ONLINE_COLLECTED cleanly', () => {
        const sum = aggregateLedgerEntries([
            { eventId: 'b1:oc', bucket: 'ONLINE_COLLECTED', entryType: 'BOOKING_ONLINE_COLLECTED', direction: 'CREDIT', amountPaise: 100000, metadata: { otherChargesOutsideDuePaise: 3000 } },
            { eventId: 'rev:b1:oc', bucket: 'ONLINE_COLLECTED', entryType: 'ADMIN_ADJUSTMENT', direction: 'DEBIT', amountPaise: 100000, metadata: { bookingDeleteReversalOf: 'b1:oc', otherChargesOutsideDuePaise: 3000 } },
        ]);
        assert.equal(sum.onlineCollectedPaise, 0);
        assert.equal(sum.totalCollectedPaise, 0);
        assert.equal(sum.otherChargesOutsideCompanyDuePaise, 0);
    });

    test('withdrawal request strictly uses LIVE funds even if client sends mode TEST', async () => {
        assert.equal(resolveServerLedgerMode(), 'LIVE');
        await withInMemoryDb(async (stores) => {
            const providerId = makeId();
            stores.ledger.push({
                _id: makeId(),
                eventId: 'test:b:1:op',
                ledgerMode: 'TEST',
                providerId,
                entryType: 'ONLINE_PAYOUT_CREDITED',
                bucket: 'ONLINE_PAYOUT',
                direction: 'CREDIT',
                amountPaise: 50000,
                transactionRef: 'SIM-999',
                metadata: { source: 'DEMO_SIMULATED' },
            });

            let statusCode = 200;
            let body = null;
            const req = {
                user: { _id: providerId },
                body: { amount: 100, method: 'UPI', details: 'p@upi', mode: 'TEST' },
                query: { mode: 'TEST' },
            };
            const res = {
                status(c) { statusCode = c; return res; },
                json(b) { body = b; return res; },
            };
            await createWithdrawalRequest(req, res);
            assert.equal(statusCode, 400);
            assert.equal(body.code, 'INSUFFICIENT_BALANCE');
            assert.equal((await getProviderFinancialSummary(providerId, { ledgerMode: 'LIVE' })).availableOnlineWithdrawalPaise, 0);
            assert.equal(stores.withdrawals.length, 0);
        });
    });
});

test('verified provider history includes real cash and excludes simulated entries even in TEST mode', async () => {
    await withInMemoryDb(async (stores) => {
        const providerId = makeId();
        const liveBooking = makeId();
        const testBooking = makeId();
        const otherProvider = makeId();
        const date = new Date();
        stores.ledger.push(
            { providerId, bookingId: liveBooking, serviceId: 'CASH-224', ledgerMode: 'LIVE', entryType: 'BOOKING_CASH_COLLECTED', bucket: 'CASH_COLLECTED', direction: 'CREDIT', amountPaise: 29880, createdAt: date },
            { providerId, bookingId: liveBooking, serviceId: 'CASH-224', ledgerMode: 'LIVE', entryType: 'PROVIDER_NET_EARNING_CREDITED', bucket: 'NET_EARNINGS', direction: 'CREDIT', amountPaise: 22410, createdAt: date },
            { providerId, bookingId: liveBooking, serviceId: 'CASH-224', ledgerMode: 'LIVE', entryType: 'COMPANY_DUE_ACCRUED', bucket: 'COMPANY_DUES', direction: 'DEBIT', amountPaise: 7470, createdAt: date },
            { providerId, bookingId: testBooking, serviceId: 'SIM-ONLINE', ledgerMode: 'TEST', entryType: 'BOOKING_ONLINE_COLLECTED', bucket: 'ONLINE_COLLECTED', direction: 'CREDIT', amountPaise: 355080, createdAt: date },
            { otherProvider, providerId: otherProvider, bookingId: makeId(), ledgerMode: 'LIVE', entryType: 'BOOKING_CASH_COLLECTED', bucket: 'CASH_COLLECTED', direction: 'CREDIT', amountPaise: 99900, createdAt: date }
        );
        const history = await getProviderVerifiedBookingHistory(providerId, { ledgerMode: 'TEST' });
        assert.equal(history.items.length, 1);
        assert.equal(history.items[0].serviceId, 'CASH-224');
        assert.equal(history.items[0].paymentMethod, 'Cash');
        assert.equal(history.items[0].collectedPaise, 29880);
        assert.equal(history.items[0].netEarningsPaise, 22410);
        assert.equal(history.items[0].companyDuePaise, 7470);
        const activeOnly = await getProviderCompletedBookingHistory(providerId);
        assert.equal(activeOnly.pagination.total, 1);
        assert.equal(activeOnly.totalOnlineBookingValuePaise, 0);
        assert.equal(activeOnly.items[0].serviceId, 'CASH-224');
        assert.equal(activeOnly.items[0].collectedPaise, 29880);
        const live = await getProviderFinancialSummary(providerId, { ledgerMode: 'LIVE' });
        const sandbox = await getProviderFinancialSummary(providerId, { ledgerMode: 'TEST' });
        assert.equal(live.cashCollectedPaise, 29880);
        assert.equal(live.availableOnlineWithdrawalPaise, 0);
        assert.equal(sandbox.cashCollectedPaise, 0);
        assert.equal(sandbox.onlineCollectedPaise, 355080);
    });
});