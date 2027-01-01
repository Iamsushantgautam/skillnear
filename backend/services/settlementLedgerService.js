import mongoose from 'mongoose';
import BillingSettings from '../models/BillingSettings.js';
import Counter from '../models/Counter.js';
import FinanceLock from '../models/FinanceLock.js';
import ProviderLedgerEntry from '../models/ProviderLedgerEntry.js';
import ProviderSettlement from '../models/ProviderSettlement.js';
import Booking from '../models/Booking.js';
import Withdrawal from '../models/Withdrawal.js';
import User from '../models/User.js';
import {
    calculateBillingQuote,
    getPublishedBillingRules,
    invalidateBillingRulesCache,
    recordBillingAudit,
} from './billingEngineService.js';
import {
    assertUtrIsGloballyUnique,
    buildUpiQrPayload,
    normalizeUtr,
    requireUpiConfig,
} from './upiPaymentService.js';
import { dispatchNotification } from './pushNotificationService.js';
import { getIstYear, istLocalToUtcDate } from '../utils/istTime.js';

export const SETTLEMENT_ORDER_TTL_MS = 30 * 60 * 1000;

let cachedSettings = null;
let settingsCacheAt = 0;
const SETTINGS_TTL_MS = 60 * 1000;

// In-process async mutex keyed by `${providerId}:${ledgerMode}` for safe serialization
// on standalone MongoDB / mocked unit test runs where replica-set transactions are absent.
const lockQueues = new Map();

const withInProcessLock = async (lockKey, fn) => {
    const prev = lockQueues.get(lockKey) || Promise.resolve();
    let release;
    const current = new Promise((resolve) => {
        release = resolve;
    });
    const tail = prev.catch(() => {}).then(() => current);
    lockQueues.set(lockKey, tail);
    await prev.catch(() => {});
    try {
        return await fn();
    } finally {
        release();
        if (lockQueues.get(lockKey) === tail) {
            lockQueues.delete(lockKey);
        }
    }
};

const isTransactionUnsupportedError = (err) =>
    err?.code === 20 ||
    err?.codeName === 'IllegalOperation' ||
    /replica set|Transaction numbers are only allowed|does not support transactions/i.test(
        String(err?.message || '')
    );

const applySession = (query, session) =>
    session && query && typeof query.session === 'function' ? query.session(session) : query;

/**
 * Serializes all balance-affecting mutations per `(providerId, ledgerMode)`.
 * Uses a MongoDB multi-document transaction with a `FinanceLock` document when
 * connected to a replica set, falling back safely to an in-process mutex otherwise.
 */
export const runInFinanceTransaction = async (lockKey, workFn) =>
    withInProcessLock(lockKey, async () => {
        const canUseSession =
            mongoose.connection?.readyState === 1 && typeof mongoose.startSession === 'function';
        if (!canUseSession) {
            return workFn(null);
        }

        let session;
        try {
            session = await mongoose.startSession();
        } catch {
            return workFn(null);
        }

        let fallbackNeeded = false;
        let result;
        try {
            await session.withTransaction(async () => {
                await FinanceLock.findOneAndUpdate(
                    { _id: lockKey },
                    { $inc: { seq: 1 }, $set: { updatedAt: new Date() } },
                    { upsert: true, new: true, session }
                );
                result = await workFn(session);
            });
        } catch (err) {
            if (isTransactionUnsupportedError(err)) {
                fallbackNeeded = true;
            } else {
                throw err;
            }
        } finally {
            await session.endSession().catch(() => {});
        }

        if (fallbackNeeded) {
            return workFn(null);
        }
        return result;
    });

export const normalizeLedgerMode = (mode) =>
    String(mode || 'LIVE').trim().toUpperCase() === 'TEST' ? 'TEST' : 'LIVE';

/**
 * Authoritative ledger mode is strictly LIVE for all active finances.
 * Historical TEST records remain preserved in the database for audit history only.
 */
export const resolveServerLedgerMode = () => 'LIVE';

export const buildLedgerDateFilter = ({ startDate = '', endDate = '' } = {}) => {
    const range = {};
    const rawStart = String(startDate || '').trim();
    const rawEnd = String(endDate || '').trim();
    if (rawStart) {
        const d = /^\d{4}-\d{2}-\d{2}$/.test(rawStart)
            ? istLocalToUtcDate(rawStart, 0, 0, 0, 0)
            : new Date(rawStart);
        if (d && !Number.isNaN(d.getTime())) range.$gte = d;
    }
    if (rawEnd) {
        const d = /^\d{4}-\d{2}-\d{2}$/.test(rawEnd)
            ? istLocalToUtcDate(rawEnd, 23, 59, 59, 999)
            : new Date(rawEnd);
        if (d && !Number.isNaN(d.getTime())) range.$lte = d;
    }
    return Object.keys(range).length > 0 ? { createdAt: range } : {};
};

const isTaxRuleType = (t) => {
    const u = String(t || '').trim().toUpperCase();
    return u === 'GST' || u === 'TAX';
};

/**
 * Pure decomposition of a booking's authoritative billingSnapshot so every single paisa
 * of the customer payment is accounted for without inventing or dropping money,
 * and taxes / other charges are kept strictly separate from company commission/fees.
 *
 * Invariant:
 *   grossPaise === netEarningsPaise
 *                + companyChargesPaise
 *                + taxesOutsideDuePaise
 *                + otherChargesOutsideDuePaise
 *                + roundingOrUnclassifiedPaise
 */
export const decomposeBookingBillingBreakdown = (
    snapshot = {},
    { grossPaise = 0, netEarningsPaise = 0, companyChargesPaise = 0 } = {}
) => {
    const safeGross = Math.max(0, Math.round(Number(grossPaise || snapshot?.customerTotalPaise || 0)));
    const safeNet = Math.max(0, Math.round(Number(netEarningsPaise || snapshot?.providerNetEarningsPaise || 0)));
    const safeCompanyCharges = Math.max(
        0,
        Math.round(Number(companyChargesPaise || snapshot?.companyGrossSettlementDuePaise || 0))
    );

    const provBreakdown = Array.isArray(snapshot?.providerDeductionBreakdown)
        ? snapshot.providerDeductionBreakdown
        : [];
    const appliedRules = Array.isArray(snapshot?.appliedRules) ? snapshot.appliedRules : [];
    const custFeesBreakdown = Array.isArray(snapshot?.customerFeeBreakdown)
        ? snapshot.customerFeeBreakdown
        : [];

    const includedRuleKeys = new Set(
        provBreakdown.map((b) => String(b?.ruleKey || '').trim()).filter(Boolean)
    );

    let commissionAndFeesPaise = 0;
    let taxesInCompanyDuePaise = 0;
    let unclassifiedCompanyChargesPaise = 0;

    if (provBreakdown.length > 0) {
        for (const item of provBreakdown) {
            const amt = Math.max(0, Math.round(Number(item?.amountPaise || 0)));
            if (isTaxRuleType(item?.type)) {
                taxesInCompanyDuePaise += amt;
            } else {
                commissionAndFeesPaise += amt;
            }
        }
        const sumBreakdown = commissionAndFeesPaise + taxesInCompanyDuePaise;
        if (sumBreakdown < safeCompanyCharges) {
            unclassifiedCompanyChargesPaise = safeCompanyCharges - sumBreakdown;
        }
    } else if (safeCompanyCharges > 0) {
        unclassifiedCompanyChargesPaise = safeCompanyCharges;
    }

    let taxesOutsideDuePaise = 0;
    let otherChargesOutsideDuePaise = 0;

    if (appliedRules.length > 0) {
        for (const rule of appliedRules) {
            const amt = Math.max(0, Math.round(Number(rule?.amountPaise || 0)));
            if (amt <= 0) continue;
            const rk = String(rule?.ruleKey || '').trim();
            if (includedRuleKeys.has(rk)) continue;
            if (rule?.payer === 'CUSTOMER') {
                if (rule?.taxInclusion === 'INCLUSIVE') continue;
                if (isTaxRuleType(rule?.type)) {
                    if (rule?.remittedBy !== 'COMPANY') taxesOutsideDuePaise += amt;
                } else {
                    otherChargesOutsideDuePaise += amt;
                }
            } else if (rule?.payer === 'PROVIDER') {
                if (rule?.recipient !== 'COMPANY' && rule?.remittedBy !== 'COMPANY') {
                    if (isTaxRuleType(rule?.type)) taxesOutsideDuePaise += amt;
                    else otherChargesOutsideDuePaise += amt;
                }
            }
        }
    } else if (custFeesBreakdown.length > 0) {
        for (const fee of custFeesBreakdown) {
            const amt = Math.max(0, Math.round(Number(fee?.amountPaise || 0)));
            if (amt <= 0) continue;
            const rk = String(fee?.ruleKey || '').trim();
            if (includedRuleKeys.has(rk) || fee?.taxInclusion === 'INCLUSIVE') continue;
            if (isTaxRuleType(fee?.type)) taxesOutsideDuePaise += amt;
            else otherChargesOutsideDuePaise += amt;
        }
    }

    let reconciledDeltaPaise = safeGross - safeNet - safeCompanyCharges;
    let residualPaise =
        reconciledDeltaPaise - taxesOutsideDuePaise - otherChargesOutsideDuePaise;

    // Fallback classification from snapshot aggregate fields when legacy snapshots lack appliedRules
    if (residualPaise > 0 && appliedRules.length === 0 && custFeesBreakdown.length === 0) {
        const snapFees = Math.max(0, Math.round(Number(snapshot?.customerFeesPaise || 0)));
        const snapExclTax = Math.max(
            0,
            Math.round(Number(snapshot?.customerExclusiveTaxPaise || 0))
        );
        const unaccountedTax = Math.max(0, snapExclTax - taxesInCompanyDuePaise);
        const takeFee = Math.min(residualPaise, snapFees);
        otherChargesOutsideDuePaise += takeFee;
        residualPaise -= takeFee;
        const takeTax = Math.min(residualPaise, unaccountedTax);
        taxesOutsideDuePaise += takeTax;
        residualPaise -= takeTax;
    }

    const roundingOrUnclassifiedPaise = residualPaise;

    return {
        grossPaise: safeGross,
        netEarningsPaise: safeNet,
        companyChargesPaise: safeCompanyCharges,
        commissionAndFeesPaise,
        taxesInCompanyDuePaise,
        unclassifiedCompanyChargesPaise,
        taxesOutsideDuePaise,
        otherChargesOutsideDuePaise,
        roundingOrUnclassifiedPaise,
        totalTaxesPaise: taxesInCompanyDuePaise + taxesOutsideDuePaise,
        reconciledDeltaPaise,
        reconciliationBalanced: roundingOrUnclassifiedPaise === 0,
    };
};

export const ledgerModeFilter = (mode = 'LIVE') =>
    normalizeLedgerMode(mode) === 'TEST'
        ? { ledgerMode: 'TEST' }
        : { $or: [{ ledgerMode: 'LIVE' }, { ledgerMode: { $exists: false } }] };

const eventIdPrefix = (mode = 'LIVE') => (normalizeLedgerMode(mode) === 'TEST' ? 'test:' : '');

export const invalidateBillingSettingsCache = () => {
    cachedSettings = null;
    settingsCacheAt = 0;
};

export const invalidateAllBillingCaches = () => {
    invalidateBillingRulesCache();
    invalidateBillingSettingsCache();
};

export const getBillingSettings = async ({ forceRefresh = false } = {}) => {
    const now = Date.now();
    if (!forceRefresh && cachedSettings && now - settingsCacheAt < SETTINGS_TTL_MS) {
        return cachedSettings;
    }
    const doc = await BillingSettings.findById('global').lean();
    const resolved = doc || {
        _id: 'global',
        version: 1,
        settlementRestrictionEnabled: false,
        maxOutstandingDuePaise: 100000, // Rs. 1,000
        warningThresholdPaise: 70000, // Rs. 700
        allowPartialSettlement: true,
        minPartialSettlementPaise: 10000, // Rs. 100
        defaultCustomerTaxBps: null,
        defaultProviderCommissionBps: null,
        currency: 'INR',
    };
    cachedSettings = resolved;
    settingsCacheAt = now;
    return resolved;
};

const allocateSequence = async (prefix, year = getIstYear()) => {
    const doc = await Counter.findOneAndUpdate(
        { _id: `${prefix.toLowerCase()}-${year}` },
        { $inc: { seq: 1 } },
        { upsert: true, new: true }
    );
    return `${prefix}-${year}-${String(doc?.seq || 1).padStart(6, '0')}`;
};

const toObjectId = (id) =>
    id instanceof mongoose.Types.ObjectId ? id : new mongoose.Types.ObjectId(String(id));

const insertLedgerEntryIdempotent = async (payload, session = null) => {
    // A duplicate insert aborts a MongoDB transaction even when caught. Check
    // immutable event identity before writing so existing reservations are reused.
    const existing = await applySession(ProviderLedgerEntry.findOne({ eventId: payload.eventId }), session);
    if (existing) return existing;
    try {
        if (session) {
            const [doc] = await ProviderLedgerEntry.create([payload], { session });
            return doc;
        }
        return await ProviderLedgerEntry.create(payload);
    } catch (err) {
        if (err?.code === 11000 && !session) {
            const q = ProviderLedgerEntry.findOne({ eventId: payload.eventId });
            return applySession(q, session);
        }
        throw err;
    }
};

/**
 * Pure aggregator so admin overview, provider dashboard, and unit tests share
 * ONE centralized double-entry bucket calculation without MongoDB.
 */
export const aggregateLedgerEntries = (entries = [], settings = null, { ledgerMode = 'LIVE' } = {}) => {
    let cashCollectedPaise = 0;
    let onlineCollectedPaise = 0;
    let netEarningsPaise = 0;
    let companyDuesDebitPaise = 0;
    let companyDuesCreditPaise = 0;
    let cashCompanyChargesEarnedPaise = 0;
    let companyCommissionAndFeesEarnedPaise = 0;
    let taxesInCompanyChargesPaise = 0;
    let unclassifiedCompanyChargesPaise = 0;
    let taxesOutsideCompanyDuePaise = 0;
    let otherChargesOutsideCompanyDuePaise = 0;
    let roundingOrUnclassifiedPaise = 0;
    let settlementsPaidPaise = 0;
    let onlineChargesRetainedPaise = 0;
    let priorDuesRecoveredOnlinePaise = 0;
    let directSettlementsPaidPaise = 0;
    let onlinePayoutCreditPaise = 0;
    let onlinePayoutDebitPaise = 0;
    let withdrawnReservedDebitPaise = 0;
    let withdrawnReversedCreditPaise = 0;
    let withdrawnPaidPaise = 0;
    let paidWithdrawalWriteOffPaise = 0;
    let refundAdjustmentsPaise = 0;
    let simulatedCreditsPaise = 0;
    const dueByRuleMap = new Map();

    const applyBreakdownSplit = (breakdown = [], sign = 1, fallbackAmountPaise = 0) => {
        const list = Array.isArray(breakdown) ? breakdown : [];
        if (list.length > 0) {
            let sum = 0;
            for (const b of list) {
                const ba = Math.max(0, Math.round(Number(b?.amountPaise || 0)));
                sum += ba;
                if (isTaxRuleType(b?.type)) taxesInCompanyChargesPaise += sign * ba;
                else companyCommissionAndFeesEarnedPaise += sign * ba;
            }
            if (fallbackAmountPaise > sum) {
                unclassifiedCompanyChargesPaise += sign * (fallbackAmountPaise - sum);
            }
        } else if (fallbackAmountPaise > 0) {
            unclassifiedCompanyChargesPaise += sign * fallbackAmountPaise;
        }
    };

    for (const e of entries) {
        const amt = Math.max(0, Math.round(Number(e.amountPaise || 0)));
        const eid = String(e.eventId || '');
        const kind = String(e.metadata?.kind || '');
        const revEntryType = String(e.metadata?.reversedEntryType || '');
        const revKind = String(e.metadata?.reversedKind || '');
        const revEventId = String(e.metadata?.reversedEventId || '');
        const isReversal = Boolean(
            e.metadata?.bookingDeleteReversalOf ||
                e.metadata?.archiveReversalOf ||
                e.metadata?.txDeleteReversalOf
        );
        const isSimulated =
            String(e.metadata?.source || '').toUpperCase() === 'DEMO_SIMULATED' ||
            String(e.transactionRef || '').startsWith('SIM-');

        if (e.entryType === 'REFUND_ADJUSTMENT') {
            refundAdjustmentsPaise += amt;
        }

        if (e.bucket === 'CASH_COLLECTED') {
            cashCollectedPaise += e.direction === 'CREDIT' ? amt : -amt;
        } else if (e.bucket === 'ONLINE_COLLECTED') {
            const sign = e.direction === 'CREDIT' ? 1 : -1;
            onlineCollectedPaise += sign * amt;
            if (e.metadata) {
                taxesOutsideCompanyDuePaise += sign * Math.max(0, Math.round(Number(e.metadata.taxesOutsideDuePaise || 0)));
                otherChargesOutsideCompanyDuePaise += sign * Math.max(0, Math.round(Number(e.metadata.otherChargesOutsideDuePaise || 0)));
                roundingOrUnclassifiedPaise += sign * Math.round(Number(e.metadata.roundingOrUnclassifiedPaise || 0));
            }
        } else if (e.bucket === 'NET_EARNINGS') {
            netEarningsPaise += e.direction === 'CREDIT' ? amt : -amt;
        } else if (e.bucket === 'COMPANY_DUES') {
            if (e.direction === 'DEBIT') {
                companyDuesDebitPaise += amt;
                if (!isReversal && e.entryType === 'COMPANY_DUE_ACCRUED') {
                    cashCompanyChargesEarnedPaise += amt;
                    applyBreakdownSplit(e.breakdown, 1, amt);
                }
                if (!isReversal) {
                    for (const b of Array.isArray(e.breakdown) ? e.breakdown : []) {
                        const key = String(b.ruleKey || b.type || 'charge');
                        const prev = dueByRuleMap.get(key) || {
                            ruleKey: key,
                            ruleName: b.ruleName || key,
                            type: b.type || 'CUSTOM_FEE',
                            amountPaise: 0,
                            remittedBy: b.remittedBy || 'COMPANY',
                        };
                        prev.amountPaise += Math.max(0, Math.round(Number(b.amountPaise || 0)));
                        dueByRuleMap.set(key, prev);
                    }
                }
            } else {
                companyDuesCreditPaise += amt;
                if (isReversal && revEntryType === 'COMPANY_DUE_ACCRUED') {
                    cashCompanyChargesEarnedPaise -= amt;
                    applyBreakdownSplit(e.breakdown, -1, amt);
                }
                if (isReversal) {
                    for (const b of Array.isArray(e.breakdown) ? e.breakdown : []) {
                        const key = String(b.ruleKey || b.type || 'charge');
                        const prev = dueByRuleMap.get(key);
                        if (prev) {
                            prev.amountPaise = Math.max(
                                0,
                                prev.amountPaise - Math.max(0, Math.round(Number(b.amountPaise || 0)))
                            );
                        }
                    }
                }
            }
        } else if (e.bucket === 'SETTLEMENT_PAID') {
            const signed = e.direction === 'CREDIT' ? amt : -amt;
            settlementsPaidPaise += signed;
            if (e.entryType === 'COMPANY_DUE_OFFSET_ONLINE' || revEntryType === 'COMPANY_DUE_OFFSET_ONLINE') {
                if (
                    kind === 'PRIOR_DUE_OFFSET' ||
                    eid.includes(':prior_due_offset_paid') ||
                    revKind === 'PRIOR_DUE_OFFSET' ||
                    revEventId.includes(':prior_due_offset_paid')
                ) {
                    priorDuesRecoveredOnlinePaise += signed;
                } else {
                    onlineChargesRetainedPaise += signed;
                    applyBreakdownSplit(e.breakdown, e.direction === 'CREDIT' ? 1 : -1, amt);
                }
            } else if (
                e.entryType === 'SETTLEMENT_PAYMENT_VERIFIED' ||
                revEntryType === 'SETTLEMENT_PAYMENT_VERIFIED'
            ) {
                directSettlementsPaidPaise += signed;
            }
        } else if (e.bucket === 'ONLINE_PAYOUT') {
            if (e.direction === 'CREDIT') {
                onlinePayoutCreditPaise += amt;
                if (isSimulated) simulatedCreditsPaise += amt;
                if (e.entryType === 'WITHDRAWAL_REVERSED') {
                    withdrawnReversedCreditPaise += amt;
                }
            } else {
                onlinePayoutDebitPaise += amt;
                if (isSimulated) simulatedCreditsPaise = Math.max(0, simulatedCreditsPaise - amt);
                if (e.entryType === 'WITHDRAWAL_RESERVED') {
                    withdrawnReservedDebitPaise += amt;
                }
            }
        } else if (e.bucket === 'WITHDRAWALS_PAID') {
            withdrawnPaidPaise += e.direction === 'CREDIT' ? amt : -amt;
            if (
                e.direction === 'DEBIT' &&
                e.metadata?.txDeleteReversalOf &&
                e.metadata?.sourceType === 'WITHDRAWAL' &&
                e.metadata?.confirmationMode === 'AUTHORIZED_CORRECTION'
            ) {
                paidWithdrawalWriteOffPaise += amt;
            }
        }
    }

    const safeCashCollectedPaise = Math.max(0, cashCollectedPaise);
    const safeOnlineCollectedPaise = Math.max(0, onlineCollectedPaise);
    const totalCollectedPaise = safeCashCollectedPaise + safeOnlineCollectedPaise;
    const safeOnlineChargesRetainedPaise = Math.max(0, onlineChargesRetainedPaise);
    const safePriorDuesRecoveredOnlinePaise = Math.max(0, priorDuesRecoveredOnlinePaise);
    const safeDirectSettlementsPaidPaise = Math.max(0, directSettlementsPaidPaise);
    const companyChargesEarnedPaise = Math.max(
        0,
        cashCompanyChargesEarnedPaise + safeOnlineChargesRetainedPaise
    );
    const companyAmountReceivedPaise = Math.max(0, settlementsPaidPaise);
    const outstandingDuePaise = Math.max(0, companyDuesDebitPaise - companyDuesCreditPaise);
    const excessSettlementCreditsPaise = Math.max(0, companyDuesCreditPaise - companyDuesDebitPaise);
    const availableOnlineWithdrawalPaise = Math.max(0, onlinePayoutCreditPaise - onlinePayoutDebitPaise);
    const recoverableBalancePaise = Math.max(0, onlinePayoutDebitPaise - onlinePayoutCreditPaise);
    const safeWithdrawnPaidPaise = Math.max(0, withdrawnPaidPaise);
    const withdrawnReservedPaise = Math.max(
        0,
        withdrawnReservedDebitPaise - withdrawnReversedCreditPaise - safeWithdrawnPaidPaise - paidWithdrawalWriteOffPaise
    );

    const effectiveSettings = settings || {
        settlementRestrictionEnabled: false,
        maxOutstandingDuePaise: 100000,
        warningThresholdPaise: 70000,
        allowPartialSettlement: true,
        minPartialSettlementPaise: 10000,
    };

    const enabled = Boolean(effectiveSettings.settlementRestrictionEnabled);
    const maxLimitPaise = Math.max(0, Math.round(Number(effectiveSettings.maxOutstandingDuePaise || 0)));
    const warningThresholdPaise = Math.max(0, Math.round(Number(effectiveSettings.warningThresholdPaise || 0)));
    const isBlocked = enabled && outstandingDuePaise >= maxLimitPaise;
    const isWarning = enabled && !isBlocked && warningThresholdPaise > 0 && outstandingDuePaise >= warningThresholdPaise;

    return {
        ledgerMode: normalizeLedgerMode(ledgerMode),
        cashCollectedPaise: safeCashCollectedPaise,
        onlineCollectedPaise: safeOnlineCollectedPaise,
        totalCollectedPaise,
        netEarningsPaise: Math.max(0, netEarningsPaise),
        companyChargesEarnedPaise,
        companyCommissionAndFeesEarnedPaise: Math.max(0, companyCommissionAndFeesEarnedPaise),
        taxesInCompanyChargesPaise: Math.max(0, taxesInCompanyChargesPaise),
        unclassifiedCompanyChargesPaise: Math.max(0, unclassifiedCompanyChargesPaise),
        taxesOutsideCompanyDuePaise: Math.max(0, taxesOutsideCompanyDuePaise),
        otherChargesOutsideCompanyDuePaise: Math.max(0, otherChargesOutsideCompanyDuePaise),
        roundingOrUnclassifiedPaise,
        companyDuesAccruedPaise: companyDuesDebitPaise,
        companyDuesSettledPaise: companyDuesCreditPaise,
        excessSettlementCreditsPaise,
        settlementsPaidPaise: companyAmountReceivedPaise,
        companyAmountReceivedPaise,
        onlineChargesRetainedPaise: safeOnlineChargesRetainedPaise,
        priorDuesRecoveredOnlinePaise: safePriorDuesRecoveredOnlinePaise,
        directSettlementsPaidPaise: safeDirectSettlementsPaidPaise,
        outstandingDuePaise,
        onlinePayoutEarnedPaise: onlinePayoutCreditPaise,
        onlinePayoutDebitedPaise: onlinePayoutDebitPaise,
        withdrawnReservedPaise,
        withdrawnPaidPaise: safeWithdrawnPaidPaise,
        availableOnlineWithdrawalPaise,
        recoverableBalancePaise,
        refundAdjustmentsPaise,
        hasSimulatedCredits: simulatedCreditsPaise > 0,
        simulatedCreditsPaise,
        dueBreakdown: [...dueByRuleMap.values()].filter((d) => d.amountPaise > 0),
        restriction: {
            enabled,
            maxLimitPaise,
            warningThresholdPaise,
            isBlocked,
            isWarning,
            remainingBeforeLimitPaise: Math.max(0, maxLimitPaise - outstandingDuePaise),
            allowPartialSettlement: Boolean(effectiveSettings.allowPartialSettlement),
            minPartialSettlementPaise: Math.max(100, Number(effectiveSettings.minPartialSettlementPaise || 10000)),
        },
        // Friendly rupee convenience fields
        cashCollected: safeCashCollectedPaise / 100,
        onlineCollected: safeOnlineCollectedPaise / 100,
        totalCollected: totalCollectedPaise / 100,
        netEarnings: Math.max(0, netEarningsPaise) / 100,
        companyChargesEarned: companyChargesEarnedPaise / 100,
        companyCommissionAndFeesEarned: Math.max(0, companyCommissionAndFeesEarnedPaise) / 100,
        taxesInCompanyCharges: Math.max(0, taxesInCompanyChargesPaise) / 100,
        taxesOutsideCompanyDue: Math.max(0, taxesOutsideCompanyDuePaise) / 100,
        otherChargesOutsideCompanyDue: Math.max(0, otherChargesOutsideCompanyDuePaise) / 100,
        roundingOrUnclassified: roundingOrUnclassifiedPaise / 100,
        excessSettlementCredits: excessSettlementCreditsPaise / 100,
        companyAmountReceived: companyAmountReceivedPaise / 100,
        outstandingDue: outstandingDuePaise / 100,
        settlementsPaid: companyAmountReceivedPaise / 100,
        availableOnlineWithdrawal: availableOnlineWithdrawalPaise / 100,
        recoverableBalance: recoverableBalancePaise / 100,
        withdrawnReserved: withdrawnReservedPaise / 100,
        withdrawnPaid: safeWithdrawnPaidPaise / 100,
        refundAdjustments: refundAdjustmentsPaise / 100,
    };
};

/**
 * Single authoritative platform overview aggregator summing provider settlement rows
 * so Admin Overview === sum of all Provider Settlement rows to the exact paisa.
 */
export const aggregatePlatformFinanceOverview = (providerRows = []) => {
    const rows = Array.isArray(providerRows) ? providerRows : [];
    const totals = {
        providerCount: rows.length,
        totalCashCollectedPaise: 0,
        totalOnlineCollectedPaise: 0,
        totalCollectionPaise: 0,
        totalCompanyEarningsPaise: 0,
        companyAmountReceivedPaise: 0,
        onlineChargesRetainedPaise: 0,
        directSettlementsPaidPaise: 0,
        priorDuesRecoveredOnlinePaise: 0,
        totalOutstandingDuesPaise: 0,
        totalProviderNetEarningsPaise: 0,
        availableProviderPayoutsPaise: 0,
        totalWithdrawnReservedPaise: 0,
        totalWithdrawnPaidPaise: 0,
        totalRecoverableBalancePaise: 0,
        totalCommissionAndFeesPaise: 0,
        totalTaxesInCompanyChargesPaise: 0,
        totalTaxesOutsideCompanyDuePaise: 0,
        totalOtherChargesOutsideCompanyDuePaise: 0,
        totalRoundingOrUnclassifiedPaise: 0,
        totalExcessSettlementCreditsPaise: 0,
        totalRefundAdjustmentsPaise: 0,
    };

    for (const r of rows) {
        totals.totalCashCollectedPaise += Math.max(0, Math.round(Number(r.cashCollectedPaise || 0)));
        totals.totalOnlineCollectedPaise += Math.max(0, Math.round(Number(r.onlineCollectedPaise || 0)));
        totals.totalCompanyEarningsPaise += Math.max(0, Math.round(Number(r.companyChargesEarnedPaise || 0)));
        totals.companyAmountReceivedPaise += Math.max(0, Math.round(Number(r.companyAmountReceivedPaise ?? r.settlementsPaidPaise ?? 0)));
        totals.onlineChargesRetainedPaise += Math.max(0, Math.round(Number(r.onlineChargesRetainedPaise || 0)));
        totals.directSettlementsPaidPaise += Math.max(0, Math.round(Number(r.directSettlementsPaidPaise || 0)));
        totals.priorDuesRecoveredOnlinePaise += Math.max(0, Math.round(Number(r.priorDuesRecoveredOnlinePaise || 0)));
        totals.totalOutstandingDuesPaise += Math.max(0, Math.round(Number(r.outstandingDuePaise || 0)));
        totals.totalProviderNetEarningsPaise += Math.max(0, Math.round(Number(r.netEarningsPaise || 0)));
        totals.availableProviderPayoutsPaise += Math.max(0, Math.round(Number(r.availableOnlineWithdrawalPaise || 0)));
        totals.totalWithdrawnReservedPaise += Math.max(0, Math.round(Number(r.withdrawnReservedPaise || 0)));
        totals.totalWithdrawnPaidPaise += Math.max(0, Math.round(Number(r.withdrawnPaidPaise || 0)));
        totals.totalRecoverableBalancePaise += Math.max(0, Math.round(Number(r.recoverableBalancePaise || 0)));
        totals.totalCommissionAndFeesPaise += Math.max(0, Math.round(Number(r.companyCommissionAndFeesEarnedPaise || 0)));
        totals.totalTaxesInCompanyChargesPaise += Math.max(0, Math.round(Number(r.taxesInCompanyChargesPaise || 0)));
        totals.totalTaxesOutsideCompanyDuePaise += Math.max(0, Math.round(Number(r.taxesOutsideCompanyDuePaise || 0)));
        totals.totalOtherChargesOutsideCompanyDuePaise += Math.max(0, Math.round(Number(r.otherChargesOutsideCompanyDuePaise || 0)));
        totals.totalRoundingOrUnclassifiedPaise += Math.round(Number(r.roundingOrUnclassifiedPaise || 0));
        totals.totalExcessSettlementCreditsPaise += Math.max(0, Math.round(Number(r.excessSettlementCreditsPaise || 0)));
        totals.totalRefundAdjustmentsPaise += Math.max(0, Math.round(Number(r.refundAdjustmentsPaise || 0)));
    }
    totals.totalCollectionPaise = totals.totalCashCollectedPaise + totals.totalOnlineCollectedPaise;
    return totals;
};

export const getProviderFinancialSummary = async (
    providerId,
    { settingsOverride = null, ledgerMode = 'LIVE', session = null, startDate = '', endDate = '', includeHidden = true } = {}
) => {
    const mode = normalizeLedgerMode(ledgerMode);
    const dateFilter = buildLedgerDateFilter({ startDate, endDate });
    const hasDateFilter = Object.keys(dateFilter).length > 0;
    const filter = {
        providerId: toObjectId(providerId),
        ...ledgerModeFilter(mode),
        ...dateFilter,
        ...(!includeHidden || hasDateFilter ? { hiddenFromActive: { $ne: true } } : {}),
    };
    const q = ProviderLedgerEntry.find(filter)
        .select('eventId entryType bucket direction amountPaise breakdown metadata transactionRef createdAt');
    const [entries, settings] = await Promise.all([
        applySession(q, session).lean(),
        settingsOverride ? Promise.resolve(settingsOverride) : getBillingSettings({ forceRefresh: true }),
    ]);

    return aggregateLedgerEntries(entries, settings, { ledgerMode: mode });
};

export const hasTestFinanceActivity = async (providerId) => {
    const pid = toObjectId(providerId);
    const [ledgerCount, settlementCount, wdCount, demoBookingCount] = await Promise.all([
        ProviderLedgerEntry.countDocuments({ providerId: pid, ledgerMode: 'TEST' }),
        ProviderSettlement.countDocuments({ providerId: pid, ledgerMode: 'TEST' }),
        Withdrawal.countDocuments({ $or: [{ user: pid }, { providerId: pid }], ledgerMode: 'TEST' }),
        Booking.countDocuments({
            provider: pid,
            status: { $in: ['completed', 'delivered'] },
            $or: [{ isDemoPayment: true }, { recordType: 'TEST' }],
            demoPaymentStatus: 'paid',
        }),
    ]);
    return ledgerCount + settlementCount + wdCount + demoBookingCount > 0;
};

/**
 * Authoritative booking-wise financial history sourced from immutable ProviderLedgerEntry rows.
 * Enriches display metadata (serviceOrderId, date, paymentMethod) from Booking without
 * recalculating or fabricating financial amounts.
 */
export const getProviderFinanceHistoryFromLedger = async (
    providerId,
    { ledgerMode = 'LIVE', page = 1, limit = 30, skip = 0, startDate = '', endDate = '', paymentMethod = 'ALL' } = {}
) => {
    const mode = normalizeLedgerMode(ledgerMode);
    const pid = toObjectId(providerId);
    const dateFilter = buildLedgerDateFilter({ startDate, endDate });
    const entries = await ProviderLedgerEntry.find({
        providerId: pid,
        bookingId: { $ne: null },
        hiddenFromActive: { $ne: true },
        ...ledgerModeFilter(mode),
        ...dateFilter,
    })
        .select('bookingId serviceId entryType bucket direction amountPaise transactionRef gatewayOrderId gatewayPaymentId createdAt metadata eventId breakdown')
        .sort({ createdAt: -1 })
        .lean();

    const byBooking = new Map();
    for (const e of entries) {
        const bid = String(e.bookingId);
        let row = byBooking.get(bid);
        if (!row) {
            row = {
                _id: bid,
                serviceId: String(e.serviceId || ''),
                ledgerMode: mode,
                date: e.createdAt,
                paymentMethod: 'Online',
                paymentStatus: 'paid',
                collectedPaise: 0,
                cashCollectedPaise: 0,
                onlineCollectedPaise: 0,
                netEarningsPaise: 0,
                companyDuePaise: 0,
                companyChargesRetainedPaise: 0,
                companyCommissionAndFeesPaise: 0,
                taxesPaise: 0,
                otherChargesPaise: 0,
                roundingOrUnclassifiedPaise: 0,
                priorDuesRecoveredPaise: 0,
                onlinePayoutCreditedPaise: 0,
                settlementStatus: 'RETAINED_ONLINE',
                transactionRef: String(e.transactionRef || ''),
                gatewayOrderId: String(e.gatewayOrderId || ''),
                gatewayPaymentId: String(e.gatewayPaymentId || ''),
                source: String(e.metadata?.source || (mode === 'TEST' ? 'DEMO_SIMULATED' : 'LIVE_VERIFIED')),
                reconciliationBalanced: true,
                _sawCash: false,
                _sawOnlineCollected: false,
            };
            byBooking.set(bid, row);
        }
        const amt = Math.max(0, Math.round(Number(e.amountPaise || 0)));
        const isReversal = Boolean(
            e.metadata?.bookingDeleteReversalOf ||
                e.metadata?.archiveReversalOf ||
                e.metadata?.txDeleteReversalOf
        );
        const sign = e.direction === 'CREDIT' ? 1 : -1;
        if (e.createdAt && new Date(e.createdAt).getTime() > new Date(row.date).getTime()) {
            row.date = e.createdAt;
        }
        if (!row.transactionRef && e.transactionRef) row.transactionRef = String(e.transactionRef);
        if (!row.gatewayOrderId && e.gatewayOrderId) row.gatewayOrderId = String(e.gatewayOrderId);
        if (!row.gatewayPaymentId && e.gatewayPaymentId) row.gatewayPaymentId = String(e.gatewayPaymentId);

        if (e.entryType === 'BOOKING_CASH_COLLECTED' && e.direction === 'CREDIT') {
            row._sawCash = true;
            row.paymentMethod = 'Cash';
            row.cashCollectedPaise += amt;
            row.collectedPaise += amt;
            row.settlementStatus = 'DUE_PENDING';
        } else if (e.entryType === 'BOOKING_ONLINE_COLLECTED' && e.direction === 'CREDIT') {
            row._sawOnlineCollected = true;
            row.paymentMethod = 'Online';
            row.onlineCollectedPaise += amt;
            row.collectedPaise += amt;
            if (e.metadata) {
                row.taxesPaise += Math.max(0, Math.round(Number(e.metadata.taxesOutsideDuePaise || 0)));
                row.otherChargesPaise += Math.max(0, Math.round(Number(e.metadata.otherChargesOutsideDuePaise || 0)));
                row.roundingOrUnclassifiedPaise += Math.round(Number(e.metadata.roundingOrUnclassifiedPaise || 0));
                if (e.metadata.reconciliationBalanced === false) row.reconciliationBalanced = false;
            }
        } else if (e.entryType === 'PROVIDER_NET_EARNING_CREDITED' && e.direction === 'CREDIT') {
            row.netEarningsPaise += amt;
        } else if (e.entryType === 'COMPANY_DUE_ACCRUED' && e.direction === 'DEBIT') {
            row._sawCash = true;
            row.paymentMethod = 'Cash';
            row.companyDuePaise += amt;
            row.settlementStatus = 'DUE_PENDING';
            for (const b of Array.isArray(e.breakdown) ? e.breakdown : []) {
                const ba = Math.max(0, Math.round(Number(b?.amountPaise || 0)));
                if (isTaxRuleType(b?.type)) row.taxesPaise += ba;
                else row.companyCommissionAndFeesPaise += ba;
            }
        } else if (e.entryType === 'COMPANY_DUE_OFFSET_ONLINE') {
            const isPrior =
                e.metadata?.kind === 'PRIOR_DUE_OFFSET' ||
                String(e.eventId || '').includes(':prior_due_offset_');
            if (isPrior) {
                if (e.bucket === 'COMPANY_DUES' && e.direction === 'CREDIT') {
                    row.priorDuesRecoveredPaise += amt;
                }
            } else if (e.bucket === 'SETTLEMENT_PAID' && e.direction === 'CREDIT') {
                row.companyChargesRetainedPaise += amt;
                for (const b of Array.isArray(e.breakdown) ? e.breakdown : []) {
                    const ba = Math.max(0, Math.round(Number(b?.amountPaise || 0)));
                    if (isTaxRuleType(b?.type)) row.taxesPaise += ba;
                    else row.companyCommissionAndFeesPaise += ba;
                }
            }
        } else if (e.entryType === 'ONLINE_PAYOUT_CREDITED' && e.direction === 'CREDIT') {
            row.onlinePayoutCreditedPaise += amt;
        } else if (isReversal && e.bucket === 'ONLINE_COLLECTED') {
            row.onlineCollectedPaise = Math.max(0, row.onlineCollectedPaise + sign * amt);
        }
    }

    const allIds = [...byBooking.keys()];
    const bookingDocs =
        allIds.length > 0
            ? await Booking.find({ _id: { $in: allIds } })
                  .select('_id serviceOrderId completedAt date createdAt paymentMode paymentMethod paymentStatus demoPaymentStatus isDemoPayment totalPrice totalPricePaise billingSnapshot ledgerAllocation testLedgerAllocation paymentConfirmationSource')
                  .lean()
            : [];
    const bookingMap = new Map(bookingDocs.map((b) => [String(b._id), b]));

    const enriched = [...byBooking.values()].map((row) => {
        const b = bookingMap.get(row._id);
        const alloc = mode === 'TEST' ? b?.testLedgerAllocation : b?.ledgerAllocation;
        if (b) {
            row.serviceId = row.serviceId || String(b.serviceOrderId || '');
            row.date = b.completedAt || b.date || b.createdAt || row.date;
            if (!row._sawCash && !row._sawOnlineCollected) {
                const bIsCash =
                    b.paymentMode === 'Cash' ||
                    (b.paymentMode !== 'Online' && b.paymentMethod === 'cash_on_delivery');
                row.paymentMethod = bIsCash ? 'Cash' : 'Online';
            }
            if (row.collectedPaise <= 0) {
                row.collectedPaise = Math.max(
                    0,
                    Math.round(
                        Number(
                            alloc?.grossPaise ||
                                b.billingSnapshot?.customerTotalPaise ||
                                b.totalPricePaise ||
                                Number(b.totalPrice || 0) * 100
                        )
                    )
                );
                if (row.paymentMethod === 'Online' && !row._sawOnlineCollected) {
                    row.onlineCollectedPaise = row.collectedPaise;
                }
            }
            if (!row._sawOnlineCollected && row.paymentMethod === 'Online' && b.billingSnapshot) {
                const decomp = decomposeBookingBillingBreakdown(b.billingSnapshot, {
                    grossPaise: row.collectedPaise,
                    netEarningsPaise: row.netEarningsPaise,
                    companyChargesPaise: row.companyChargesRetainedPaise,
                });
                row.otherChargesPaise = decomp.otherChargesOutsideDuePaise;
                row.taxesPaise = decomp.totalTaxesPaise;
                row.roundingOrUnclassifiedPaise = decomp.roundingOrUnclassifiedPaise;
                row.reconciliationBalanced = decomp.reconciliationBalanced;
            }
            row.paymentStatus =
                mode === 'TEST'
                    ? b.demoPaymentStatus || 'paid'
                    : b.paymentStatus || 'paid';
            row.isDemoPayment = Boolean(b.isDemoPayment || mode === 'TEST');
            if (b.paymentConfirmationSource === 'SIMULATED_DEV_QR_COLLECTED') {
                row.source = 'DEMO_SIMULATED';
            }
        }
        delete row._sawCash;
        delete row._sawOnlineCollected;
        return row;
    });

    const methodFilter = String(paymentMethod || 'ALL').trim().toUpperCase();
    const filtered =
        methodFilter === 'CASH'
            ? enriched.filter((r) => r.paymentMethod === 'Cash')
            : methodFilter === 'ONLINE'
            ? enriched.filter((r) => r.paymentMethod === 'Online')
            : enriched;

    filtered.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
    const total = filtered.length;
    const items = filtered.slice(skip, skip + limit);

    return {
        items,
        pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
    };
};

// Customer-facing/provider booking history contains verified real payments only.
// Gateway test mode remains available for isolated test settlement and payout operations.
export const getProviderVerifiedBookingHistory = (providerId, options = {}) =>
    getProviderFinanceHistoryFromLedger(providerId, { ...options, ledgerMode: 'LIVE' });

// Provider active booking history contains genuine LIVE completed bookings only.
// Historical TEST/simulated records remain preserved in MongoDB for audit history only.
export const getProviderCompletedBookingHistory = async (
    providerId, { page = 1, limit = 30, skip = 0, ...filters } = {}
) => {
    const live = await getProviderFinanceHistoryFromLedger(providerId, {
        ...filters,
        page: 1,
        skip: 0,
        limit: Number.MAX_SAFE_INTEGER,
        ledgerMode: 'LIVE',
    });
    const sorted = [...live.items].sort((a, b) =>
        new Date(b.date).getTime() - new Date(a.date).getTime() || String(a._id).localeCompare(String(b._id))
    );
    const total = sorted.length;
    const totalOnline = sorted
        .filter((row) => row.paymentMethod === 'Online')
        .reduce((sum, row) => sum + Number(row.collectedPaise || 0), 0);
    const totalNet = sorted.reduce((sum, row) => sum + Number(row.netEarningsPaise || 0), 0);
    return {
        items: sorted.slice(skip, skip + limit),
        totalOnlineBookingValuePaise: totalOnline,
        totalJobNetEarningsPaise: totalNet,
        verifiedJobNetEarningsPaise: totalNet,
        pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
    };
};

/**
 * Full auditable statement for a single provider (Admin View Statement drawer/modal).
 * Links every booking payment, earning credit, company charge, dues offset, settlement,
 * and withdrawal to provider, booking ID, and immutable transaction reference.
 */
export const getProviderStatementDetails = async (
    providerId,
    {
        ledgerMode = 'LIVE',
        startDate = '',
        endDate = '',
        paymentMethod = 'ALL',
        entryType = '',
        includeDeleted = false,
    } = {}
) => {
    const mode = normalizeLedgerMode(ledgerMode);
    const pid = toObjectId(providerId);
    const dateFilter = buildLedgerDateFilter({ startDate, endDate });
    const entryQuery = {
        providerId: pid,
        ...ledgerModeFilter(mode),
        ...dateFilter,
        ...(includeDeleted ? {} : { hiddenFromActive: { $ne: true } }),
    };
    if (entryType) entryQuery.entryType = String(entryType).trim().toUpperCase();

    const [provider, settings, summary, history, settlements, withdrawals, entries] = await Promise.all([
        User.findById(pid)
            .select('_id name fullName email phone providerDetails.isApproved')
            .lean(),
        getBillingSettings({ forceRefresh: true }),
        getProviderFinancialSummary(pid, { ledgerMode: mode, startDate, endDate, includeHidden: includeDeleted }),
        getProviderFinanceHistoryFromLedger(pid, {
            ledgerMode: mode,
            page: 1,
            limit: 200,
            skip: 0,
            startDate,
            endDate,
            paymentMethod,
        }),
        ProviderSettlement.find({
            providerId: pid,
            ...ledgerModeFilter(mode),
            ...(includeDeleted ? {} : { isDeleted: { $ne: true } }),
            ...(Object.keys(dateFilter).length > 0 ? dateFilter : {}),
        })
            .select('-gatewaySignature')
            .sort({ createdAt: -1 })
            .limit(100)
            .lean(),
        Withdrawal.find({
            $or: [{ user: pid }, { providerId: pid }],
            ...ledgerModeFilter(mode),
            ...(includeDeleted ? {} : { isDeleted: { $ne: true } }),
            ...(Object.keys(dateFilter).length > 0 ? dateFilter : {}),
        })
            .sort({ createdAt: -1 })
            .limit(100)
            .lean(),
        ProviderLedgerEntry.find(entryQuery)
            .sort({ createdAt: -1 })
            .limit(300)
            .lean(),
    ]);

    const bookingIds = [...new Set(entries.filter((e) => e.bookingId).map((e) => String(e.bookingId)))];
    const bookingDocs =
        bookingIds.length > 0
            ? await Booking.find({ _id: { $in: bookingIds } })
                  .select('_id serviceOrderId paymentMode paymentMethod paymentStatus demoPaymentStatus isDemoPayment isDeleted paymentConfirmationSource')
                  .lean()
            : [];
    const bookingMap = new Map(bookingDocs.map((b) => [String(b._id), b]));

    const settlementMap = new Map(settlements.map((s) => [String(s._id), s]));
    const withdrawalMap = new Map(withdrawals.map((w) => [String(w._id), w]));

    const anomalies = [];
    if (summary.excessSettlementCreditsPaise > 0) {
        anomalies.push({
            code: 'EXCESS_SETTLEMENT_CREDITS',
            severity: 'warning',
            amountPaise: summary.excessSettlementCreditsPaise,
            message: `Settlement credits exceed accrued dues by ₹${(summary.excessSettlementCreditsPaise / 100).toFixed(2)}. Review linked settlement orders for historical duplicates.`,
        });
    }

    const orphanedBookingIds = new Set();
    const onlineBookingIdsSeen = new Set();
    const onlineBookingWithCollectionEntry = new Set();

    const rawTransactions = entries.map((e) => {
        const bid = e.bookingId ? String(e.bookingId) : null;
        const b = bid ? bookingMap.get(bid) : null;
        if (bid && !b) orphanedBookingIds.add(bid);
        if (e.entryType === 'BOOKING_ONLINE_COLLECTED' && bid) onlineBookingWithCollectionEntry.add(bid);
        if (e.entryType === 'COMPANY_DUE_OFFSET_ONLINE' && bid) onlineBookingIdsSeen.add(bid);

        const s = e.settlementId ? settlementMap.get(String(e.settlementId)) : null;
        const w = e.withdrawalId ? withdrawalMap.get(String(e.withdrawalId)) : null;

        let method = 'Online';
        if (e.entryType === 'BOOKING_CASH_COLLECTED' || e.entryType === 'COMPANY_DUE_ACCRUED') {
            method = 'Cash';
        } else if (e.entryType === 'SETTLEMENT_PAYMENT_VERIFIED') {
            method =
                s?.gateway === 'SANDBOX_SIGNED'
                    ? 'Legacy Sandbox (Historical)'
                    : s?.gateway === 'RAZORPAY'
                    ? 'Legacy Razorpay (Historical)'
                    : 'Direct UPI Settlement';
        } else if (['WITHDRAWAL_RESERVED', 'WITHDRAWAL_PAID', 'WITHDRAWAL_REVERSED'].includes(e.entryType)) {
            method = w?.method || 'Payout';
        } else if (b) {
            method = b.paymentMode === 'Cash' || (b.paymentMode !== 'Online' && b.paymentMethod === 'cash_on_delivery') ? 'Cash' : 'Online';
        }

        let status = 'CONFIRMED';
        if (
            e.metadata?.bookingDeleteReversalOf ||
            e.metadata?.archiveReversalOf ||
            e.metadata?.txDeleteReversalOf
        ) {
            status = 'REVERSED';
        } else if (s) {
            status = s.status;
        } else if (w) {
            status = String(w.status || 'PENDING').toUpperCase();
        } else if (e.entryType === 'WITHDRAWAL_RESERVED') {
            status = 'RESERVED';
        }

        const isSimulated =
            String(e.metadata?.source || '').toUpperCase() === 'DEMO_SIMULATED' ||
            String(e.transactionRef || '').startsWith('SIM-') ||
            Boolean(b?.isDemoPayment || mode === 'TEST');

        return {
            _id: String(e._id),
            eventId: e.eventId,
            ledgerMode: e.ledgerMode || mode,
            providerId: String(e.providerId),
            bookingId: bid,
            serviceId: e.serviceId || b?.serviceOrderId || '',
            settlementId: e.settlementId ? String(e.settlementId) : null,
            settlementNumber: s?.settlementNumber || '',
            withdrawalId: e.withdrawalId ? String(e.withdrawalId) : null,
            transactionRef: e.transactionRef || e.gatewayPaymentId || s?.gatewayPaymentId || w?.transactionReference || '',
            gatewayOrderId: e.gatewayOrderId || s?.gatewayOrderId || '',
            gatewayPaymentId: e.gatewayPaymentId || s?.gatewayPaymentId || '',
            gatewayRefundId: e.gatewayRefundId || '',
            entryType: e.entryType,
            bucket: e.bucket,
            direction: e.direction,
            amountPaise: e.amountPaise,
            method,
            status,
            timestamp: e.createdAt,
            source: e.metadata?.source || (isSimulated ? 'DEMO_SIMULATED' : 'LIVE_VERIFIED'),
            isReversal: Boolean(
                e.metadata?.bookingDeleteReversalOf ||
                    e.metadata?.archiveReversalOf ||
                    e.metadata?.txDeleteReversalOf
            ),
            notes: e.notes || '',
            breakdown: Array.isArray(e.breakdown) ? e.breakdown : [],
            metadata: e.metadata || null,
        };
    });

    const missingOnlineCollectionIds = [...onlineBookingIdsSeen].filter((id) => !onlineBookingWithCollectionEntry.has(id));
    if (missingOnlineCollectionIds.length > 0) {
        anomalies.push({
            code: 'MISSING_ONLINE_COLLECTION_ENTRY',
            severity: 'info',
            count: missingOnlineCollectionIds.length,
            message: `${missingOnlineCollectionIds.length} online booking(s) predate the BOOKING_ONLINE_COLLECTED ledger entry. Run Reconcile Ledger to backfill safely.`,
        });
    }
    if (orphanedBookingIds.size > 0) {
        anomalies.push({
            code: 'ORPHANED_BOOKING_REFERENCE',
            severity: 'warning',
            count: orphanedBookingIds.size,
            message: `${orphanedBookingIds.size} legacy booking ID(s) referenced in ledger no longer exist in bookings (historical data preserved).`,
        });
    }

    const methodFilter = String(paymentMethod || 'ALL').trim().toUpperCase();
    const transactions =
        methodFilter === 'CASH'
            ? rawTransactions.filter((t) => t.method === 'Cash')
            : methodFilter === 'ONLINE'
            ? rawTransactions.filter((t) => t.method === 'Online')
            : methodFilter === 'SETTLEMENT'
            ? rawTransactions.filter((t) => t.entryType === 'SETTLEMENT_PAYMENT_VERIFIED')
            : methodFilter === 'WITHDRAWAL'
            ? rawTransactions.filter((t) => ['WITHDRAWAL_RESERVED', 'WITHDRAWAL_PAID', 'WITHDRAWAL_REVERSED'].includes(t.entryType))
            : rawTransactions;

    return {
        ledgerMode: mode,
        provider: provider
            ? {
                  _id: String(provider._id),
                  name: provider.fullName || provider.name || 'Provider',
                  email: provider.email || '',
                  phone: provider.phone || '',
                  isApproved: Boolean(provider.providerDetails?.isApproved),
              }
            : null,
        summary,
        bookings: history.items,
        settlements,
        withdrawals,
        transactions,
        anomalies,
        settings: {
            settlementRestrictionEnabled: Boolean(settings.settlementRestrictionEnabled),
            maxOutstandingDuePaise: settings.maxOutstandingDuePaise,
            warningThresholdPaise: settings.warningThresholdPaise,
        },
    };
};

const computeAuthoritativeBookingAmounts = async (bookingDoc, isCash) => {
    let snapshot = bookingDoc.billingSnapshot;
    if (!snapshot || !Number.isFinite(Number(snapshot.providerNetEarningsPaise))) {
        const rules = await getPublishedBillingRules();
        const subtotalPaise =
            Number.isFinite(Number(bookingDoc.subtotalPaise)) && Number(bookingDoc.subtotalPaise) > 0
                ? Math.round(Number(bookingDoc.subtotalPaise))
                : Math.round(Number(bookingDoc.subtotal || 0) * 100);
        const discountPaise = Math.max(0, Math.round(Number(bookingDoc.discountPaise || 0)));
        snapshot = calculateBillingQuote(
            {
                catalogSubtotalPaise: subtotalPaise || Math.round(Number(bookingDoc.totalPrice || 0) * 100),
                discountPaise,
                paymentMethod: isCash ? 'cash_on_delivery' : 'online',
                bookingMode: bookingDoc.bookingMode || 'FIXED_PRICE',
                context: {
                    categoryId: bookingDoc.items?.[0]?.categoryId || '',
                    serviceId: String(bookingDoc.service?._id || bookingDoc.service || ''),
                    city: bookingDoc.address?.city || '',
                    pincode: bookingDoc.address?.pincode || bookingDoc.address?.zipCode || '',
                },
            },
            rules
        );
    }

    const grossPaise = Math.max(
        0,
        Math.round(
            Number(
                snapshot.customerTotalPaise ||
                    bookingDoc.totalPricePaise ||
                    Number(bookingDoc.totalPrice || 0) * 100
            )
        )
    );
    const netEarningsPaise = Math.max(0, Math.round(Number(snapshot.providerNetEarningsPaise || 0)));
    const companyChargesPaise = Math.max(0, Math.round(Number(snapshot.companyGrossSettlementDuePaise || 0)));
    const breakdown = Array.isArray(snapshot.providerDeductionBreakdown)
        ? snapshot.providerDeductionBreakdown
        : [];
    const billingBreakdown = decomposeBookingBillingBreakdown(snapshot, {
        grossPaise,
        netEarningsPaise,
        companyChargesPaise,
    });

    return { grossPaise, netEarningsPaise, companyChargesPaise, breakdown, billingBreakdown };
};

const cancelOversizedActiveSettlements = async ({ providerId, ledgerMode, outstandingPaise, session = null }) => {
    const now = new Date();
        const filter = {
            providerId: toObjectId(providerId),
            ...ledgerModeFilter(ledgerMode),
            isDeleted: { $ne: true },
            status: { $in: ['CREATED', 'PENDING'] },
        amountPaise: { $gt: Math.max(0, outstandingPaise) },
        $or: [{ gatewayPaymentId: { $exists: false } }, { gatewayPaymentId: null }, { gatewayPaymentId: '' }],
    };
    await applySession(
        ProviderSettlement.updateMany(filter, {
            $set: {
                status: 'CANCELLED',
                cancelledAt: now,
                failureReason: 'Outstanding dues decreased after verified payment or online earning offset.',
            },
        }),
        session
    );
};

/**
 * Computes & writes immutable booking completion ledger entries exactly once (idempotent via unique eventId).
 * - LIVE bookings write strictly to `ledgerMode: 'LIVE'`.
 * - Verified demo/simulated bookings (`isDemoPayment: true, demoPaymentStatus: 'paid', recordType: 'TEST'`)
 *   write strictly to `ledgerMode: 'TEST'` (never touching live balances or real paymentStatus).
 * - For online bookings:
 *   - Full `netEarningsPaise` -> `NET_EARNINGS` CREDIT
 *   - Current company charges retained -> `SETTLEMENT_PAID` CREDIT
 *   - Prior outstanding dues automatically recovered from `netEarningsPaise`:
 *       `priorDueOffsetPaise = min(priorOutstandingDuePaise, netEarningsPaise)`
 *       -> `COMPANY_DUES` CREDIT `priorDueOffsetPaise`
 *       -> `SETTLEMENT_PAID` CREDIT `priorDueOffsetPaise`
 *   - Remaining `onlinePayoutCreditedPaise = netEarningsPaise - priorDueOffsetPaise`
 *       -> `ONLINE_PAYOUT` CREDIT (only if > 0)
 */
export const recordBookingCompletionLedger = async (
    bookingDoc,
    actorId = null,
    { ledgerMode: requestedMode, session: outerSession = null } = {}
) => {
    if (!bookingDoc || !bookingDoc._id || !bookingDoc.provider) return null;

    const isDemo = bookingDoc.isDemoPayment === true || bookingDoc.recordType === 'TEST';
    const ledgerMode = requestedMode
        ? normalizeLedgerMode(requestedMode)
        : isDemo
        ? 'TEST'
        : 'LIVE';

    const status = String(bookingDoc.status || '').toLowerCase();
    if (!['completed', 'delivered'].includes(status)) return null;

    if (ledgerMode === 'TEST') {
        if (!isDemo || String(bookingDoc.demoPaymentStatus || '').toLowerCase() !== 'paid') {
            return null;
        }
    } else {
        if (isDemo || String(bookingDoc.paymentStatus || '').toLowerCase() !== 'paid') {
            return null;
        }
    }

    const providerId = bookingDoc.provider?._id || bookingDoc.provider;
    const bookingId = bookingDoc._id;
    const prefix = eventIdPrefix(ledgerMode);
    const allocField = ledgerMode === 'TEST' ? 'testLedgerAllocation' : 'ledgerAllocation';
    const recordedField = ledgerMode === 'TEST' ? 'testLedgerRecordedAt' : 'ledgerRecordedAt';

    const execute = async (session) => {
        const fresh = (await applySession(Booking.findById(bookingId), session).lean?.()) || bookingDoc;
        if (fresh.isDeleted || fresh.isArchived || ['COMPLETED', 'REFUND_PENDING'].includes(fresh.deletionStatus)) {
            return null;
        }
        const freshStatus = String(fresh.status || status).toLowerCase();
        if (!['completed', 'delivered'].includes(freshStatus)) return null;

        const isCash =
            fresh.paymentMode === 'Cash' ||
            (fresh.paymentMode !== 'Online' && fresh.paymentMethod === 'cash_on_delivery');
        const serviceId = String(fresh.serviceOrderId || bookingDoc.serviceOrderId || '').trim();
        const gatewayOrderId = String(fresh.paymentGatewayOrderId || bookingDoc.paymentGatewayOrderId || '').trim();
        const gatewayPaymentId = String(
            fresh.paymentGatewayPaymentId ||
                fresh.demoPaymentReceiptId ||
                bookingDoc.paymentGatewayPaymentId ||
                bookingDoc.demoPaymentReceiptId ||
                ''
        ).trim();
        const txRef = String(
            fresh.demoPaymentReceiptId ||
                fresh.paymentReference ||
                fresh.paymentGatewayPaymentId ||
                fresh.invoiceNumber ||
                serviceId ||
                ''
        );

        const existingForBooking = await applySession(
            ProviderLedgerEntry.find({
                bookingId: toObjectId(bookingId),
                ...ledgerModeFilter(ledgerMode),
            }).select('eventId entryType bucket direction amountPaise'),
            session
        ).lean();
        const existingEventIds = new Set(existingForBooking.map((e) => e.eventId));

        const { grossPaise, netEarningsPaise, companyChargesPaise, breakdown, billingBreakdown } =
            await computeAuthoritativeBookingAmounts(fresh, isCash);

        // Legacy protection: if entries were already written without an allocation snapshot,
        // NEVER recompute a second prior-due offset or modify historical ledger entries.
        // Only backfill the missing idempotent BOOKING_ONLINE_COLLECTED entry if absent.
        let allocation = fresh[allocField] || null;
        if (!allocation && existingForBooking.length > 0 && !isCash) {
            const hasPayoutOrOffset = existingEventIds.has(`${prefix}booking:${bookingId}:online_payout`) ||
                existingEventIds.has(`${prefix}booking:${bookingId}:prior_due_offset_dues`);
            if (hasPayoutOrOffset) {
                const onlineCollEventId = `${prefix}booking:${bookingId}:online_collected`;
                if (!existingEventIds.has(onlineCollEventId) && grossPaise > 0) {
                    await insertLedgerEntryIdempotent(
                        {
                            eventId: onlineCollEventId,
                            ledgerMode,
                            providerId,
                            bookingId,
                            serviceId,
                            transactionRef: txRef,
                            gatewayOrderId,
                            gatewayPaymentId,
                            entryType: 'BOOKING_ONLINE_COLLECTED',
                            bucket: 'ONLINE_COLLECTED',
                            direction: 'CREDIT',
                            amountPaise: grossPaise,
                            breakdown,
                            notes: `Backfilled online customer payment collected${ledgerMode === 'TEST' ? ' (Test Mode)' : ''}`,
                            createdBy: actorId,
                            metadata: {
                                ledgerMode,
                                source: ledgerMode === 'TEST' ? 'DEMO_SIMULATED' : 'LIVE_VERIFIED',
                                paymentMethod: 'Online',
                                backfilled: true,
                                ...billingBreakdown,
                            },
                        },
                        session
                    );
                }
                await applySession(
                    Booking.updateOne(
                        { _id: bookingId },
                        { $set: { [recordedField]: fresh[recordedField] || new Date() } }
                    ),
                    session
                );
                return existingForBooking;
            }
        }

        if (!allocation) {
            if (isCash) {
                // Cash dues can be recovered from already available online funds in this same ledger.
                const priorEntries = await applySession(
                    ProviderLedgerEntry.find({
                        providerId: toObjectId(providerId),
                        ...ledgerModeFilter(ledgerMode),
                    }).select('eventId entryType bucket direction amountPaise breakdown metadata'),
                    session
                ).lean();
                const priorSummary = aggregateLedgerEntries(priorEntries, null, { ledgerMode });
                const cashDueBeforeOffsetPaise = Math.max(0, priorSummary.companyDuesAccruedPaise + companyChargesPaise - priorSummary.companyDuesSettledPaise);
                // Never retroactively offset an existing cash booking with historical entries.
                const cashWalletOffsetPaise = existingForBooking.length === 0
                    ? Math.min(cashDueBeforeOffsetPaise, priorSummary.availableOnlineWithdrawalPaise)
                    : 0;
                allocation = {
                    ledgerMode,
                    isCash: true,
                    grossPaise,
                    companyChargesPaise,
                    netEarningsPaise,
                    priorDueBeforePaise: 0,
                    priorDueOffsetPaise: 0,
                    onlinePayoutCreditedPaise: 0,
                    cashDueBeforeOffsetPaise,
                    cashWalletOffsetPaise,
                    companyPaidPaise: cashWalletOffsetPaise,
                    allocatedAt: new Date().toISOString(),
                };
            } else {
                const priorEntries = await applySession(
                    ProviderLedgerEntry.find({
                        providerId: toObjectId(providerId),
                        ...ledgerModeFilter(ledgerMode),
                    }).select('eventId entryType bucket direction amountPaise breakdown metadata'),
                    session
                ).lean();
                const priorSummary = aggregateLedgerEntries(priorEntries, null, { ledgerMode });
                const priorDueBeforePaise = priorSummary.outstandingDuePaise;
                const priorDueOffsetPaise = Math.min(priorDueBeforePaise, netEarningsPaise);
                const onlinePayoutCreditedPaise = Math.max(0, netEarningsPaise - priorDueOffsetPaise);
                allocation = {
                    ledgerMode,
                    isCash: false,
                    grossPaise,
                    companyChargesPaise,
                    netEarningsPaise,
                    priorDueBeforePaise,
                    priorDueOffsetPaise,
                    onlinePayoutCreditedPaise,
                    companyPaidPaise: companyChargesPaise + priorDueOffsetPaise,
                    allocatedAt: new Date().toISOString(),
                };
            }

            // Persist deterministic allocation BEFORE writing entries so crash recovery uses identical math.
            await applySession(
                Booking.updateOne(
                    { _id: bookingId },
                    { $set: { [allocField]: allocation } }
                ),
                session
            );
        }

        const created = [];
        const baseMeta = { ledgerMode, source: ledgerMode === 'TEST' ? 'DEMO_SIMULATED' : 'LIVE_VERIFIED' };

        if (allocation.netEarningsPaise > 0) {
            created.push(
                await insertLedgerEntryIdempotent(
                    {
                        eventId: `${prefix}booking:${bookingId}:net_earnings`,
                        ledgerMode,
                        providerId,
                        bookingId,
                        serviceId,
                        transactionRef: txRef,
                        gatewayOrderId,
                        gatewayPaymentId,
                        entryType: 'PROVIDER_NET_EARNING_CREDITED',
                        bucket: 'NET_EARNINGS',
                        direction: 'CREDIT',
                        amountPaise: allocation.netEarningsPaise,
                        breakdown,
                        notes: `${allocation.isCash ? 'Cash' : 'Online'} booking net earnings${ledgerMode === 'TEST' ? ' (Test Mode)' : ''}`,
                        createdBy: actorId,
                        metadata: baseMeta,
                    },
                    session
                )
            );
        }

        if (allocation.isCash) {
            if (allocation.grossPaise > 0) {
                created.push(
                    await insertLedgerEntryIdempotent(
                        {
                            eventId: `${prefix}booking:${bookingId}:cash_collected`,
                            ledgerMode,
                            providerId,
                            bookingId,
                            serviceId,
                            transactionRef: txRef,
                            gatewayOrderId,
                            gatewayPaymentId,
                            entryType: 'BOOKING_CASH_COLLECTED',
                            bucket: 'CASH_COLLECTED',
                            direction: 'CREDIT',
                            amountPaise: allocation.grossPaise,
                            notes: `Confirmed cash collected from customer${ledgerMode === 'TEST' ? ' (Test Mode)' : ''}`,
                            createdBy: actorId,
                            metadata: baseMeta,
                        },
                        session
                    )
                );
            }
            if (allocation.companyChargesPaise > 0) {
                created.push(
                    await insertLedgerEntryIdempotent(
                        {
                            eventId: `${prefix}booking:${bookingId}:company_due`,
                            ledgerMode,
                            providerId,
                            bookingId,
                            serviceId,
                            transactionRef: txRef,
                            gatewayOrderId,
                            gatewayPaymentId,
                            entryType: 'COMPANY_DUE_ACCRUED',
                            bucket: 'COMPANY_DUES',
                            direction: 'DEBIT',
                            amountPaise: allocation.companyChargesPaise,
                            breakdown,
                            notes: `Company settlement due on cash booking${ledgerMode === 'TEST' ? ' (Test Mode)' : ''}`,
                            createdBy: actorId,
                            metadata: baseMeta,
                        },
                        session
                    )
                );
            }
            // Atomic, idempotent three-sided adjustment: reduce wallet, clear dues, record payment.
            const walletOffset = Math.max(0, Number(allocation.cashWalletOffsetPaise || 0));
            if (walletOffset > 0) {
                for (const [suffix, bucket, direction] of [
                    ['prior_due_offset_wallet', 'ONLINE_PAYOUT', 'DEBIT'],
                    ['prior_due_offset_dues', 'COMPANY_DUES', 'CREDIT'],
                    ['prior_due_offset_paid', 'SETTLEMENT_PAID', 'CREDIT'],
                ]) {
                    created.push(await insertLedgerEntryIdempotent({
                        eventId: `${prefix}booking:${bookingId}:${suffix}`,
                        ledgerMode, providerId, bookingId, serviceId, transactionRef: txRef,
                        entryType: 'COMPANY_DUE_OFFSET_ONLINE', bucket, direction,
                        amountPaise: walletOffset, createdBy: actorId,
                        notes: 'Cash dues recovered from existing online payout balance',
                        metadata: { ...baseMeta, kind: 'PRIOR_DUE_OFFSET', fundingSource: 'AVAILABLE_ONLINE_PAYOUT' },
                    }, session));
                }
                await cancelOversizedActiveSettlements({
                    providerId, ledgerMode,
                    outstandingPaise: Math.max(0, allocation.cashDueBeforeOffsetPaise - walletOffset),
                    session,
                });
            }
        } else {
            // Online payment: record full customer payment ONCE, retain current charges, recover prior dues,
            // and credit only the remainder to withdrawable online payout balance.
            // NEVER add current online booking charges to COMPANY_DUES.
            if (allocation.grossPaise > 0) {
                created.push(
                    await insertLedgerEntryIdempotent(
                        {
                            eventId: `${prefix}booking:${bookingId}:online_collected`,
                            ledgerMode,
                            providerId,
                            bookingId,
                            serviceId,
                            transactionRef: txRef,
                            gatewayOrderId,
                            gatewayPaymentId,
                            entryType: 'BOOKING_ONLINE_COLLECTED',
                            bucket: 'ONLINE_COLLECTED',
                            direction: 'CREDIT',
                            amountPaise: allocation.grossPaise,
                            breakdown,
                            notes: `Confirmed online customer payment collected into SkillNear account${ledgerMode === 'TEST' ? ' (Test Mode)' : ''}`,
                            createdBy: actorId,
                            metadata: {
                                ...baseMeta,
                                paymentMethod: 'Online',
                                ...billingBreakdown,
                            },
                        },
                        session
                    )
                );
            }
            if (allocation.companyChargesPaise > 0) {
                created.push(
                    await insertLedgerEntryIdempotent(
                        {
                            eventId: `${prefix}booking:${bookingId}:online_due_offset`,
                            ledgerMode,
                            providerId,
                            bookingId,
                            serviceId,
                            transactionRef: txRef,
                            gatewayOrderId,
                            gatewayPaymentId,
                            entryType: 'COMPANY_DUE_OFFSET_ONLINE',
                            bucket: 'SETTLEMENT_PAID',
                            direction: 'CREDIT',
                            amountPaise: allocation.companyChargesPaise,
                            breakdown,
                            notes: `Charges retained directly from online booking payment${ledgerMode === 'TEST' ? ' (Test Mode)' : ''}`,
                            createdBy: actorId,
                            metadata: { ...baseMeta, kind: 'CURRENT_ONLINE_CHARGE' },
                        },
                        session
                    )
                );
            }
            if (allocation.priorDueOffsetPaise > 0) {
                created.push(
                    await insertLedgerEntryIdempotent(
                        {
                            eventId: `${prefix}booking:${bookingId}:prior_due_offset_dues`,
                            ledgerMode,
                            providerId,
                            bookingId,
                            serviceId,
                            transactionRef: txRef,
                            gatewayOrderId,
                            gatewayPaymentId,
                            entryType: 'COMPANY_DUE_OFFSET_ONLINE',
                            bucket: 'COMPANY_DUES',
                            direction: 'CREDIT',
                            amountPaise: allocation.priorDueOffsetPaise,
                            notes: `Previous outstanding dues recovered from online booking earnings${ledgerMode === 'TEST' ? ' (Test Mode)' : ''}`,
                            createdBy: actorId,
                            metadata: { ...baseMeta, kind: 'PRIOR_DUE_OFFSET' },
                        },
                        session
                    )
                );
                created.push(
                    await insertLedgerEntryIdempotent(
                        {
                            eventId: `${prefix}booking:${bookingId}:prior_due_offset_paid`,
                            ledgerMode,
                            providerId,
                            bookingId,
                            serviceId,
                            transactionRef: txRef,
                            gatewayOrderId,
                            gatewayPaymentId,
                            entryType: 'COMPANY_DUE_OFFSET_ONLINE',
                            bucket: 'SETTLEMENT_PAID',
                            direction: 'CREDIT',
                            amountPaise: allocation.priorDueOffsetPaise,
                            notes: `Previous outstanding dues recovered from online booking earnings${ledgerMode === 'TEST' ? ' (Test Mode)' : ''}`,
                            createdBy: actorId,
                            metadata: { ...baseMeta, kind: 'PRIOR_DUE_OFFSET' },
                        },
                        session
                    )
                );
            }
            if (allocation.onlinePayoutCreditedPaise > 0) {
                created.push(
                    await insertLedgerEntryIdempotent(
                        {
                            eventId: `${prefix}booking:${bookingId}:online_payout`,
                            ledgerMode,
                            providerId,
                            bookingId,
                            serviceId,
                            transactionRef: txRef,
                            gatewayOrderId,
                            gatewayPaymentId,
                            entryType: 'ONLINE_PAYOUT_CREDITED',
                            bucket: 'ONLINE_PAYOUT',
                            direction: 'CREDIT',
                            amountPaise: allocation.onlinePayoutCreditedPaise,
                            notes: allocation.priorDueOffsetPaise > 0
                                ? `Withdrawable balance after current charges & ₹${(allocation.priorDueOffsetPaise / 100).toFixed(2)} prior dues offset${ledgerMode === 'TEST' ? ' (Test Mode)' : ''}`
                                : `Withdrawable net earnings after platform-retained charges${ledgerMode === 'TEST' ? ' (Test Mode)' : ''}`,
                            createdBy: actorId,
                            metadata: { ...baseMeta, priorDueOffsetPaise: allocation.priorDueOffsetPaise },
                        },
                        session
                    )
                );
            }

            // Ensure stale active settlement orders never exceed reduced outstanding dues
            if (allocation.priorDueOffsetPaise > 0) {
                const newOutstanding = Math.max(0, allocation.priorDueBeforePaise - allocation.priorDueOffsetPaise);
                await cancelOversizedActiveSettlements({
                    providerId,
                    ledgerMode,
                    outstandingPaise: newOutstanding,
                    session,
                });
            }
        }

        const bookingUpdateSet = { [recordedField]: new Date() };
        if (ledgerMode === 'LIVE') {
            bookingUpdateSet['billingSnapshot.settlementStatus'] = allocation.isCash
                ? 'DUE_PENDING'
                : 'RETAINED_ONLINE';
        }
        await applySession(Booking.updateOne({ _id: bookingId }, { $set: bookingUpdateSet }), session);

        return created;
    };

    if (outerSession) {
        return execute(outerSession);
    }
    return runInFinanceTransaction(`finance:${providerId}:${ledgerMode}`, execute);
};

/**
 * Records auditable refund ledger adjustments without overwriting historical entries.
 */
export const recordRefundLedgerAdjustment = async ({
    booking,
    refundAmountPaise,
    reason,
    actorId,
    gatewayRefundId = '',
    gatewayPaymentId = '',
    eventIdOverride = '',
    hiddenFromActive = false,
}) => {
    const amount = Math.round(Number(refundAmountPaise));
    if (!booking?._id || !booking?.provider || !Number.isFinite(amount) || amount <= 0) {
        throw new Error('Invalid refund parameters.');
    }
    const ledgerMode = booking.isDemoPayment === true || booking.recordType === 'TEST' ? 'TEST' : 'LIVE';
    const prefix = eventIdPrefix(ledgerMode);
    const providerId = booking.provider?._id || booking.provider;
    const isCash =
        booking.paymentMode === 'Cash' ||
        (booking.paymentMode !== 'Online' && booking.paymentMethod === 'cash_on_delivery');
    const refundEventSuffix = `${Date.now()}-${amount}`;
    const resolvedGatewayOrderId = String(booking.paymentGatewayOrderId || '').trim();
    const resolvedGatewayPaymentId = String(
        gatewayPaymentId || booking.paymentGatewayPaymentId || booking.demoPaymentReceiptId || ''
    ).trim();
    const resolvedGatewayRefundId = String(gatewayRefundId || '').trim();

    const entries = await runInFinanceTransaction(`finance:${providerId}:${ledgerMode}`, async (session) => {
        const list = [];
        if (isCash) {
            list.push(
                await insertLedgerEntryIdempotent(
                    {
                        eventId: eventIdOverride || `${prefix}booking:${booking._id}:refund_due_credit:${refundEventSuffix}`,
                        ledgerMode,
                        providerId,
                        bookingId: booking._id,
                        serviceId: String(booking.serviceOrderId || ''),
                        transactionRef: resolvedGatewayRefundId || resolvedGatewayPaymentId || String(booking.paymentReference || ''),
                        gatewayOrderId: resolvedGatewayOrderId,
                        gatewayPaymentId: resolvedGatewayPaymentId,
                        gatewayRefundId: resolvedGatewayRefundId,
                        hiddenFromActive: Boolean(hiddenFromActive),
                        entryType: 'REFUND_ADJUSTMENT',
                        bucket: 'COMPANY_DUES',
                        direction: 'CREDIT',
                        amountPaise: amount,
                        notes: reason || 'Refund adjustment against cash booking dues',
                        createdBy: actorId,
                    },
                    session
                )
            );
        } else {
            list.push(
                await insertLedgerEntryIdempotent(
                    {
                        eventId: eventIdOverride || `${prefix}booking:${booking._id}:refund_online_debit:${refundEventSuffix}`,
                        ledgerMode,
                        providerId,
                        bookingId: booking._id,
                        serviceId: String(booking.serviceOrderId || ''),
                        transactionRef: resolvedGatewayRefundId || resolvedGatewayPaymentId || String(booking.paymentReference || ''),
                        gatewayOrderId: resolvedGatewayOrderId,
                        gatewayPaymentId: resolvedGatewayPaymentId,
                        gatewayRefundId: resolvedGatewayRefundId,
                        hiddenFromActive: Boolean(hiddenFromActive),
                        entryType: 'REFUND_ADJUSTMENT',
                        bucket: 'ONLINE_PAYOUT',
                        direction: 'DEBIT',
                        amountPaise: amount,
                        notes: reason || 'Refund reversal on online booking payout',
                        createdBy: actorId,
                    },
                    session
                )
            );
        }

        if (ledgerMode === 'LIVE') {
            await applySession(
                Booking.updateOne(
                    { _id: booking._id },
                    {
                        $inc: { refundedPaise: amount },
                        $set: { paymentStatus: 'refunded' },
                    }
                ),
                session
            );
        }
        return list;
    });

    await recordBillingAudit({
        action: 'BOOKING_REFUND_RECORDED',
        entityType: 'REFUND',
        entityId: String(booking._id),
        actorId,
        actorRole: 'admin',
        reason,
        after: { refundAmountPaise: amount, isCash, ledgerMode, gatewayRefundId: resolvedGatewayRefundId },
    });

    return entries;
};

/**
 * Server-side acceptance gate enforced across ALL new-booking acceptance & assignment APIs.
 * Always evaluated strictly against LIVE dues (TEST mode never blocks real jobs).
 */
export const assertProviderCanAcceptNewBooking = async (providerId) => {
    const summary = await getProviderFinancialSummary(providerId, { ledgerMode: 'LIVE' });
    if (summary.restriction.isBlocked) {
        return {
            allowed: false,
            statusCode: 402,
            code: 'SETTLEMENT_REQUIRED',
            message: 'New bookings temporarily paused. Clear your required dues to start accepting new services again.',
            outstandingDuePaise: summary.outstandingDuePaise,
            maxOutstandingDuePaise: summary.restriction.maxLimitPaise,
            outstandingDue: summary.outstandingDuePaise / 100,
            limit: summary.restriction.maxLimitPaise / 100,
            redirectTo: '/payments?section=settlement',
        };
    }
    return { allowed: true, summary };
};

const buildOrderPayloadFromSettlement = (settlement) => ({
    gateway: settlement.gateway || 'DIRECT_UPI',
    gatewayOrderId: settlement.gatewayOrderId || settlement.settlementNumber,
    upiVpa: settlement.upiVpa || '',
    imageUrl: settlement.upiQrImageUrl || '',
    utrNumber: settlement.utrNumber || '',
    utrStatus: settlement.utrStatus || '',
    amountPaise: settlement.amountPaise,
    currency: settlement.currency || 'INR',
    ledgerMode: settlement.ledgerMode || 'LIVE',
    expiresAt: settlement.expiresAt || null,
});

const expireOverdueSettlementOrders = async ({ providerId, ledgerMode, session = null }) => {
    const now = new Date();
    await applySession(
        ProviderSettlement.updateMany(
            {
                providerId: toObjectId(providerId),
                ...ledgerModeFilter(ledgerMode),
                status: { $in: ['CREATED', 'PENDING'] },
                expiresAt: { $ne: null, $lte: now },
            },
            {
                $set: {
                    status: 'EXPIRED',
                    expiredAt: now,
                    failureReason: 'Order expired before payment verification.',
                },
            }
        ),
        session
    );
};

/**
 * Creates or reuses an active Direct UPI settlement QR request for outstanding LIVE dues.
 * Fails closed with 503 UPI_NOT_CONFIGURED when `UPI_MERCHANT_VPA` is missing/invalid.
 * Never reduces dues on creation; never allows overpayments.
 */
export const createSettlementOrder = async ({
    providerId,
    amountPaise,
    idempotencyKey = '',
}) => {
    const mode = 'LIVE';
    requireUpiConfig();

    await reconcileProviderFinanceLedger(providerId, { ledgerMode: mode });

    return runInFinanceTransaction(`finance:${providerId}:${mode}`, async (session) => {
        const now = new Date();
        await expireOverdueSettlementOrders({ providerId, ledgerMode: mode, session });

        const summary = await getProviderFinancialSummary(providerId, { ledgerMode: mode, session });
        const outstanding = summary.outstandingDuePaise;

        if (outstanding <= 0) {
            await cancelOversizedActiveSettlements({
                providerId,
                ledgerMode: mode,
                outstandingPaise: 0,
                session,
            });
            const err = new Error('You have no outstanding dues to settle.');
            err.statusCode = 400;
            err.code = 'NO_OUTSTANDING_DUES';
            throw err;
        }

        await cancelOversizedActiveSettlements({
            providerId,
            ledgerMode: mode,
            outstandingPaise: outstanding,
            session,
        });

        const cleanKey = String(idempotencyKey || '').trim().slice(0, 128);
        if (cleanKey) {
            const byKey = await applySession(
                ProviderSettlement.findOne({
                    providerId: toObjectId(providerId),
                    ...ledgerModeFilter(mode),
                    idempotencyKey: cleanKey,
                }),
                session
            );
            if (byKey) {
                const isActive = ['CREATED', 'PENDING'].includes(byKey.status);
                const notExpired = !byKey.expiresAt || new Date(byKey.expiresAt).getTime() > now.getTime();
                if (isActive && notExpired && byKey.amountPaise <= outstanding) {
                    return {
                        settlement: byKey,
                        order: buildOrderPayloadFromSettlement(byKey),
                        summary,
                        reused: true,
                    };
                }
                if (byKey.status === 'PAID') {
                    return { settlement: byKey, order: null, summary, reused: true };
                }
            }
        }

        const requestedPaise =
            amountPaise === undefined || amountPaise === null || amountPaise === ''
                ? outstanding
                : Math.round(Number(amountPaise));

        if (!Number.isFinite(requestedPaise) || requestedPaise < 100) {
            const err = new Error('Settlement amount must be at least ₹1.00.');
            err.statusCode = 400;
            err.code = 'INVALID_AMOUNT';
            throw err;
        }
        if (requestedPaise > outstanding) {
            const err = new Error(
                `Settlement amount cannot exceed your outstanding dues of ₹${(outstanding / 100).toFixed(2)}.`
            );
            err.statusCode = 400;
            err.code = 'OVERPAYMENT_NOT_ALLOWED';
            throw err;
        }

        const isPartial = requestedPaise < outstanding;
        if (isPartial) {
            if (!summary.restriction.allowPartialSettlement) {
                const err = new Error('Partial settlements are disabled. Please pay the full outstanding due amount.');
                err.statusCode = 400;
                err.code = 'PARTIAL_NOT_ALLOWED';
                throw err;
            }
            if (requestedPaise < summary.restriction.minPartialSettlementPaise) {
                const err = new Error(
                    `Minimum partial settlement is ₹${(summary.restriction.minPartialSettlementPaise / 100).toFixed(2)}.`
                );
                err.statusCode = 400;
                err.code = 'BELOW_MIN_PARTIAL';
                throw err;
            }
        }

        // Reuse existing active unexpired order for the exact same reserved amount
        const activeOrders = await applySession(
            ProviderSettlement.find({
                providerId: toObjectId(providerId),
                ...ledgerModeFilter(mode),
                status: { $in: ['CREATED', 'PENDING'] },
            }).sort({ createdAt: -1 }),
            session
        ).lean();

        const sameAmountActive = activeOrders.find(
            (o) =>
                Number(o.amountPaise) === requestedPaise &&
                (!o.expiresAt || new Date(o.expiresAt).getTime() > now.getTime())
        );
        if (sameAmountActive) {
            return {
                settlement: sameAmountActive,
                order: buildOrderPayloadFromSettlement(sameAmountActive),
                summary,
                reused: true,
            };
        }

        const otherReservedPaise = activeOrders.reduce((acc, o) => acc + Math.max(0, Number(o.amountPaise || 0)), 0);
        if (otherReservedPaise + requestedPaise > outstanding) {
            const err = new Error(
                `An active settlement order of ₹${(activeOrders[0].amountPaise / 100).toFixed(2)} is already open. Resume or cancel it before creating a new amount.`
            );
            err.statusCode = 409;
            err.code = 'ACTIVE_SETTLEMENT_EXISTS';
            err.activeSettlement = activeOrders[0];
            throw err;
        }

        const settlementNumber = await allocateSequence('STL');
        const qr = await buildUpiQrPayload({
            amountPaise: requestedPaise,
            reference: settlementNumber,
            note: `SkillNear Dues ${settlementNumber}`,
            ttlSeconds: Math.floor(SETTLEMENT_ORDER_TTL_MS / 1000),
        });

        const docPayload = {
            settlementNumber,
            providerId: toObjectId(providerId),
            ledgerMode: mode,
            amountPaise: requestedPaise,
            currency: 'INR',
            outstandingBeforePaise: outstanding,
            settlementType: isPartial ? 'PARTIAL' : 'FULL',
            status: 'CREATED',
            gateway: 'DIRECT_UPI',
            gatewayOrderId: settlementNumber,
            upiVpa: qr.upiVpa,
            upiQrImageUrl: qr.imageUrl,
            expiresAt: qr.expiresAt,
            ...(cleanKey ? { idempotencyKey: cleanKey } : {}),
        };

        try {
            const settlement = session
                ? (await ProviderSettlement.create([docPayload], { session }))[0]
                : await ProviderSettlement.create(docPayload);
            return {
                settlement,
                order: buildOrderPayloadFromSettlement(settlement),
                summary,
                reused: false,
            };
        } catch (err) {
            if (err?.code === 11000) {
                const winner = await applySession(
                    ProviderSettlement.findOne({
                        providerId: toObjectId(providerId),
                        ...ledgerModeFilter(mode),
                        status: { $in: ['CREATED', 'PENDING'] },
                        amountPaise: requestedPaise,
                    }),
                    session
                );
                if (winner) {
                    return {
                        settlement: winner,
                        order: buildOrderPayloadFromSettlement(winner),
                        summary,
                        reused: true,
                    };
                }
            }
            throw err;
        }
    });
};

export const cancelSettlementOrder = async ({ providerId = null, settlementId, isAdmin = false }) => {
    const settlement = await ProviderSettlement.findById(settlementId);
    if (!settlement) {
        const err = new Error('Settlement order not found.');
        err.statusCode = 404;
        err.code = 'SETTLEMENT_NOT_FOUND';
        throw err;
    }
    if (!isAdmin && String(settlement.providerId) !== String(providerId)) {
        const err = new Error('Not authorized to cancel this settlement order.');
        err.statusCode = 403;
        err.code = 'FORBIDDEN_ACTION';
        throw err;
    }
    if (settlement.status === 'PAID') {
        const err = new Error('Paid settlement orders cannot be cancelled.');
        err.statusCode = 409;
        err.code = 'ALREADY_PAID';
        throw err;
    }
    if (settlement.status === 'CANCELLED') {
        return { settlement, alreadyCancelled: true };
    }
    if (settlement.gatewayPaymentId) {
        const err = new Error('Settlement payment reference already exists and cannot be cancelled.');
        err.statusCode = 409;
        err.code = 'PAYMENT_IN_PROGRESS';
        throw err;
    }

    const updated = await ProviderSettlement.findOneAndUpdate(
        {
            _id: settlement._id,
            status: { $in: ['CREATED', 'PENDING'] },
            $or: [{ gatewayPaymentId: { $exists: false } }, { gatewayPaymentId: null }, { gatewayPaymentId: '' }],
        },
        {
            $set: {
                status: 'CANCELLED',
                cancelledAt: new Date(),
                failureReason: 'Cancelled by user before payment completion.',
            },
        },
        { new: true }
    );
    if (!updated) {
        const latest = await ProviderSettlement.findById(settlement._id);
        return { settlement: latest, alreadyCancelled: latest?.status === 'CANCELLED' };
    }
    return { settlement: updated, alreadyCancelled: false };
};

export const markSettlementFailedOrExpired = async ({ settlementId, status = 'FAILED', reason = '' }) => {
    const target = status === 'EXPIRED' ? 'EXPIRED' : 'FAILED';
    const now = new Date();
    const setFields = {
        status: target,
        failureReason: String(reason || (target === 'EXPIRED' ? 'Order expired' : 'Payment failed')).slice(0, 300),
    };
    if (target === 'EXPIRED') setFields.expiredAt = now;
    const updated = await ProviderSettlement.findOneAndUpdate(
        { _id: settlementId, status: { $in: ['CREATED', 'PENDING'] } },
        { $set: setFields },
        { new: true }
    );
    return updated || (await ProviderSettlement.findById(settlementId));
};

const writeSettlementPaidLedgerEntries = async ({ settlement, receiptNumber, dueCreditPaise, actorId, session = null }) => {
    const mode = normalizeLedgerMode(settlement.ledgerMode);
    if (mode === 'LIVE' && settlement.gateway === 'SANDBOX_SIGNED') {
        throw new Error('Legacy sandbox settlement cannot credit the live ledger.');
    }
    const prefix = eventIdPrefix(mode);
    const txRef = settlement.gatewayPaymentId || settlement.settlementNumber;

    if (dueCreditPaise > 0) {
        await insertLedgerEntryIdempotent(
            {
                eventId: `${prefix}settlement:${settlement._id}:paid`,
                ledgerMode: mode,
                providerId: settlement.providerId,
                settlementId: settlement._id,
                transactionRef: txRef,
                entryType: 'SETTLEMENT_PAYMENT_VERIFIED',
                bucket: 'COMPANY_DUES',
                direction: 'CREDIT',
                amountPaise: dueCreditPaise,
                notes: `Verified settlement payment (${settlement.settlementNumber})${mode === 'TEST' ? ' (Test Mode)' : ''}`,
                createdBy: actorId || settlement.providerId,
                metadata: { ledgerMode: mode },
            },
            session
        );
    }

    await insertLedgerEntryIdempotent(
        {
            eventId: `${prefix}settlement:${settlement._id}:paid_bucket`,
            ledgerMode: mode,
            providerId: settlement.providerId,
            settlementId: settlement._id,
            transactionRef: txRef,
            entryType: 'SETTLEMENT_PAYMENT_VERIFIED',
            bucket: 'SETTLEMENT_PAID',
            direction: 'CREDIT',
            amountPaise: settlement.amountPaise,
            notes: `Receipt ${receiptNumber}${mode === 'TEST' ? ' (Test Mode)' : ''}`,
            createdBy: actorId || settlement.providerId,
            metadata: { ledgerMode: mode },
        },
        session
    );
};

/**
 * Submits a provider's Direct UPI transfer UTR for an open settlement order.
 * Keeps dues unchanged and status strictly PENDING until an admin verifies the bank receipt.
 */
export const submitSettlementUtr = async ({
    providerId,
    settlementId,
    utrNumber,
    actorId = null,
    io = null,
}) => {
    const cleanUtr = normalizeUtr(utrNumber);

    const out = await runInFinanceTransaction(`utr:${cleanUtr}`, async (session) => {
        const settlement = await applySession(ProviderSettlement.findById(settlementId), session);
        if (!settlement || settlement.isDeleted) {
            const err = new Error('Settlement order not found.');
            err.statusCode = 404;
            err.code = 'SETTLEMENT_NOT_FOUND';
            throw err;
        }
        if (String(settlement.providerId) !== String(providerId)) {
            const err = new Error('Not authorized to update this settlement order.');
            err.statusCode = 403;
            err.code = 'FORBIDDEN_ACTION';
            throw err;
        }
        if (settlement.status === 'PAID') {
            const err = new Error('This settlement order has already been verified and marked Paid.');
            err.statusCode = 409;
            err.code = 'ALREADY_PAID';
            throw err;
        }
        if (['CANCELLED', 'EXPIRED'].includes(settlement.status)) {
            const err = new Error(`Settlement order is ${settlement.status.toLowerCase()}. Create a new UPI QR request.`);
            err.statusCode = 409;
            err.code = `SETTLEMENT_${settlement.status}`;
            throw err;
        }
        if (settlement.utrNumber === cleanUtr && settlement.utrStatus === 'PENDING_VERIFICATION') {
            return { settlement, alreadySubmitted: true };
        }

        await assertUtrIsGloballyUnique(cleanUtr, {
            excludeSettlementId: settlement._id,
            session,
        });

        const now = new Date();
        settlement.status = 'PENDING';
        settlement.utrNumber = cleanUtr;
        settlement.utrStatus = 'PENDING_VERIFICATION';
        settlement.utrSubmittedAt = now;
        settlement.utrSubmittedBy = actorId || providerId;
        settlement.utrRejectionReason = '';
        settlement.utrHistory = [
            ...(Array.isArray(settlement.utrHistory) ? settlement.utrHistory : []),
            {
                utrNumber: cleanUtr,
                status: 'PENDING_VERIFICATION',
                submittedAt: now,
                submittedBy: actorId || providerId,
            },
        ];

        try {
            if (session) {
                await settlement.save({ session });
            } else {
                await settlement.save();
            }
        } catch (err) {
            if (err?.code === 11000) {
                const dupErr = new Error(
                    'This UTR / transaction reference has already been submitted or verified for another payment.'
                );
                dupErr.statusCode = 409;
                dupErr.code = 'DUPLICATE_UTR';
                throw dupErr;
            }
            throw err;
        }
        return { settlement, alreadySubmitted: false };
    });

    if (io && !out.alreadySubmitted) {
        io.to(String(providerId)).emit('settlementUpdated', {
            providerId: String(providerId),
            ledgerMode: 'LIVE',
            settlementId: String(out.settlement._id),
            utrStatus: 'PENDING_VERIFICATION',
        });
    }

    return out;
};

/**
 * Admin rejects a provider settlement UTR so the provider can submit a corrected reference.
 */
export const adminRejectSettlementUtr = async ({
    settlementId,
    actorId,
    reason = '',
    io = null,
}) => {
    const cleanReason = String(reason || '').trim().slice(0, 300);
    if (cleanReason.length < 5) {
        const err = new Error('Provide a rejection reason (minimum 5 characters).');
        err.statusCode = 400;
        err.code = 'REASON_REQUIRED';
        throw err;
    }

    const settlement = await ProviderSettlement.findById(settlementId);
    if (!settlement || settlement.isDeleted) {
        const err = new Error('Settlement order not found.');
        err.statusCode = 404;
        err.code = 'SETTLEMENT_NOT_FOUND';
        throw err;
    }
    if (settlement.status === 'PAID') {
        const err = new Error('Paid settlements cannot be rejected.');
        err.statusCode = 409;
        err.code = 'ALREADY_PAID';
        throw err;
    }

    const now = new Date();
    const rejectedUtr = settlement.utrNumber || '';
    const history = Array.isArray(settlement.utrHistory)
        ? settlement.utrHistory.map((h) => ({ ...(h.toObject ? h.toObject() : h) }))
        : [];
    const lastIdx = [...history].reverse().findIndex((h) => h.utrNumber === rejectedUtr && h.status === 'PENDING_VERIFICATION');
    if (lastIdx >= 0) {
        const idx = history.length - 1 - lastIdx;
        history[idx].status = 'REJECTED';
        history[idx].reviewedAt = now;
        history[idx].reviewedBy = actorId || null;
        history[idx].reason = cleanReason;
    }

    settlement.status = 'CREATED';
    settlement.utrHistory = history;
    settlement.utrNumber = '';
    settlement.utrStatus = 'REJECTED';
    settlement.utrRejectionReason = cleanReason;
    settlement.failureReason = cleanReason;
    await settlement.save();

    await recordBillingAudit({
        action: 'SETTLEMENT_UTR_REJECTED',
        entityType: 'PROVIDER_SETTLEMENT',
        entityId: String(settlement._id),
        actorId,
        actorRole: 'admin',
        reason: cleanReason,
        metadata: { rejectedUtr, settlementNumber: settlement.settlementNumber },
    });

    if (io) {
        io.to(String(settlement.providerId)).emit('settlementUpdated', {
            providerId: String(settlement.providerId),
            ledgerMode: 'LIVE',
            settlementId: String(settlement._id),
            utrStatus: 'REJECTED',
        });
    }

    return { rejected: true, rejectedUtr, settlement };
};

/**
 * Admin verifies a settlement payment (actual bank receipt confirmed via Direct UPI UTR)
 * and atomically marks it PAID exactly once.
 * Duplicate verification calls are idempotent and never double-credit the ledger.
 */
export const verifyAndFinalizeSettlement = async ({
    settlementId = null,
    gatewayOrderId = '',
    gatewayPaymentId = '',
    expectedAmountPaise = null,
    expectedCurrency = '',
    actorId = null,
    io = null,
}) => {
    const query = settlementId
        ? { _id: settlementId }
        : { gatewayOrderId: String(gatewayOrderId || '').trim() };

    const existing = await ProviderSettlement.findOne(query);
    if (!existing || existing.isDeleted) {
        const err = new Error('Settlement order not found.');
        err.statusCode = 404;
        err.code = 'SETTLEMENT_NOT_FOUND';
        throw err;
    }

    const mode = normalizeLedgerMode(existing.ledgerMode);
    if (mode !== 'LIVE' || existing.gateway === 'SANDBOX_SIGNED') {
        const err = new Error('Historical test/sandbox settlements cannot be verified as live funds.');
        err.statusCode = 410;
        err.code = 'HISTORICAL_TEST_SETTLEMENT';
        throw err;
    }

    if (
        expectedAmountPaise !== null &&
        expectedAmountPaise !== undefined &&
        Math.round(Number(expectedAmountPaise)) !== Number(existing.amountPaise)
    ) {
        const err = new Error('Verified bank receipt amount does not match settlement order amount.');
        err.statusCode = 400;
        err.code = 'PAYMENT_MISMATCH';
        throw err;
    }
    if (
        expectedCurrency &&
        String(expectedCurrency).trim().toUpperCase() !== String(existing.currency || 'INR').trim().toUpperCase()
    ) {
        const err = new Error('Payment currency mismatch.');
        err.statusCode = 400;
        err.code = 'PAYMENT_MISMATCH';
        throw err;
    }

    const cleanUtr = normalizeUtr(gatewayPaymentId || existing.utrNumber);
    if (existing.status !== 'PAID') {
        await assertUtrIsGloballyUnique(cleanUtr, { excludeSettlementId: existing._id });
    }

    const skipSignatureCheck = true; // Direct UPI settlements are strictly verified by authorized admin bank check

    const txResult = await runInFinanceTransaction(`finance:${existing.providerId}:${mode}`, async (session) => {
        const latest = await applySession(ProviderSettlement.findById(existing._id), session);
        if (!latest) {
            const err = new Error('Settlement order not found.');
            err.statusCode = 404;
            err.code = 'SETTLEMENT_NOT_FOUND';
            throw err;
        }

        if (latest.status === 'PAID') {
            // Crash-recovery guarantee: ensure PAID settlement always has its ledger entries.
            const prefix = eventIdPrefix(mode);
            const summaryBefore = await getProviderFinancialSummary(latest.providerId, { ledgerMode: mode, session });
            const hasPaidEntry = await applySession(
                ProviderLedgerEntry.findOne({ eventId: `${prefix}settlement:${latest._id}:paid_bucket` }),
                session
            ).lean?.();
            if (!hasPaidEntry) {
                const dueCreditPaise = Math.min(latest.amountPaise, summaryBefore.outstandingDuePaise || latest.amountPaise);
                await writeSettlementPaidLedgerEntries({
                    settlement: latest,
                    receiptNumber: latest.receiptNumber || latest.settlementNumber,
                    dueCreditPaise,
                    actorId,
                    session,
                });
            }
            const summary = await getProviderFinancialSummary(latest.providerId, { ledgerMode: mode, session });
            return { settlement: latest, summary, alreadyPaid: true, overpaymentPaise: 0 };
        }

        if (['CANCELLED', 'EXPIRED'].includes(latest.status) && !skipSignatureCheck) {
            const err = new Error(`Settlement order is ${latest.status.toLowerCase()} and cannot be paid.`);
            err.statusCode = 409;
            err.code = `SETTLEMENT_${latest.status}`;
            throw err;
        }

        const summaryBefore = await getProviderFinancialSummary(latest.providerId, { ledgerMode: mode, session });
        const currentOutstanding = summaryBefore.outstandingDuePaise;

        if (latest.amountPaise > currentOutstanding && !skipSignatureCheck) {
            await applySession(
                ProviderSettlement.updateOne(
                    { _id: latest._id, status: { $in: ['CREATED', 'PENDING', 'FAILED'] } },
                    {
                        $set: {
                            status: 'CANCELLED',
                            cancelledAt: new Date(),
                            failureReason: 'Order amount exceeds remaining outstanding dues.',
                        },
                    }
                ),
                session
            );
            const err = new Error(
                `This order (₹${(latest.amountPaise / 100).toFixed(2)}) exceeds your current remaining dues of ₹${(currentOutstanding / 100).toFixed(2)}.`
            );
            err.statusCode = 409;
            err.code = 'SETTLEMENT_EXCEEDS_OUTSTANDING';
            throw err;
        }

        const dueCreditPaise = Math.min(latest.amountPaise, currentOutstanding);
        const overpaymentPaise = Math.max(0, latest.amountPaise - dueCreditPaise);

        const now = new Date();
        const receiptNumber =
            latest.receiptNumber || (await allocateSequence(mode === 'TEST' ? 'TRCP' : 'RCP'));

        const allowedFrom = skipSignatureCheck
            ? ['CREATED', 'PENDING', 'FAILED', 'EXPIRED', 'CANCELLED']
            : ['CREATED', 'PENDING', 'FAILED'];

        const updatedHistory = Array.isArray(latest.utrHistory)
            ? latest.utrHistory.map((h) => ({ ...(h.toObject ? h.toObject() : h) }))
            : [];
        const matchIdx = [...updatedHistory].reverse().findIndex((h) => h.utrNumber === cleanUtr);
        if (matchIdx >= 0) {
            const idx = updatedHistory.length - 1 - matchIdx;
            updatedHistory[idx].status = 'VERIFIED';
            updatedHistory[idx].reviewedAt = now;
            updatedHistory[idx].reviewedBy = actorId || latest.providerId;
        }

        const updated = await applySession(
            ProviderSettlement.findOneAndUpdate(
                { _id: latest._id, status: { $in: allowedFrom } },
                {
                    $set: {
                        status: 'PAID',
                        gatewayPaymentId: cleanUtr,
                        utrNumber: cleanUtr,
                        utrStatus: 'VERIFIED',
                        utrRejectionReason: '',
                        utrHistory: updatedHistory,
                        gatewaySignature: '',
                        receiptNumber,
                        paidAt: now,
                        verifiedAt: now,
                        verifiedBy: actorId || latest.providerId,
                        failureReason: '',
                    },
                },
                { new: true }
            ),
            session
        );

        if (!updated) {
            const raceWinner = await applySession(ProviderSettlement.findById(latest._id), session);
            const summary = await getProviderFinancialSummary(latest.providerId, { ledgerMode: mode, session });
            return { settlement: raceWinner, summary, alreadyPaid: true, overpaymentPaise: 0 };
        }

        await writeSettlementPaidLedgerEntries({
            settlement: updated,
            receiptNumber,
            dueCreditPaise,
            actorId,
            session,
        });

        const summary = await getProviderFinancialSummary(updated.providerId, { ledgerMode: mode, session });
        await applySession(
            ProviderSettlement.updateOne(
                { _id: updated._id },
                { $set: { outstandingAfterPaise: summary.outstandingDuePaise } }
            ),
            session
        );
        updated.outstandingAfterPaise = summary.outstandingDuePaise;

        await cancelOversizedActiveSettlements({
            providerId: updated.providerId,
            ledgerMode: mode,
            outstandingPaise: summary.outstandingDuePaise,
            session,
        });

        return { settlement: updated, summary, alreadyPaid: false, overpaymentPaise, receiptNumber };
    });

    if (txResult.alreadyPaid) {
        return {
            settlement: txResult.settlement,
            summary: txResult.summary,
            alreadyPaid: true,
        };
    }

    const { settlement: updated, summary, overpaymentPaise, receiptNumber } = txResult;

    await recordBillingAudit({
        action: overpaymentPaise > 0 ? 'SETTLEMENT_OVERPAYMENT_REVIEW' : 'SETTLEMENT_VERIFIED',
        entityType: 'PROVIDER_SETTLEMENT',
        entityId: String(updated._id),
        actorId: actorId || updated.providerId,
        actorRole: skipSignatureCheck ? 'admin' : 'provider',
        after: {
            ledgerMode: mode,
            settlementNumber: updated.settlementNumber,
            receiptNumber,
            amountPaise: updated.amountPaise,
            overpaymentPaise,
            outstandingAfterPaise: summary.outstandingDuePaise,
        },
    });

    if (io) {
        io.to(String(updated.providerId)).emit('settlementUpdated', {
            providerId: String(updated.providerId),
            ledgerMode: mode,
            outstandingDuePaise: summary.outstandingDuePaise,
            isBlocked: summary.restriction.isBlocked,
            settlementNumber: updated.settlementNumber,
        });
    }

    if (mode === 'LIVE') {
        await dispatchNotification({
            io,
            recipientId: updated.providerId,
            appType: 'PROVIDER',
            type: 'payment_confirmed',
            title: summary.restriction.isBlocked ? 'Settlement received' : 'Bookings restored',
            message: summary.restriction.isBlocked
                ? `Payment of ₹${(updated.amountPaise / 100).toFixed(2)} verified. Remaining dues: ₹${(summary.outstandingDuePaise / 100).toFixed(2)}.`
                : `Payment of ₹${(updated.amountPaise / 100).toFixed(2)} verified. You can accept new bookings again.`,
            pushTitle: 'Settlement payment verified',
            pushBody: summary.restriction.isBlocked
                ? 'Open SkillNear Provider to view your remaining dues.'
                : 'Your settlement is verified and bookings are restored.',
            link: '/provider-app/earnings',
            eventId: `settlement-verified-${updated._id}`,
            relatedEntityId: String(updated._id),
            relatedEntityType: 'settlement',
        });
    }

    return { settlement: updated, summary, alreadyPaid: false };
};

export const recordWithdrawalLedgerEvent = async ({
    withdrawal,
    eventType,
    actorId = null,
    session = null,
}) => {
    const amountPaise =
        Number.isFinite(Number(withdrawal.amountPaise)) && withdrawal.amountPaise > 0
            ? Math.round(Number(withdrawal.amountPaise))
            : Math.round(Number(withdrawal.amount || 0) * 100);
    if (amountPaise <= 0) return null;

    const mode = normalizeLedgerMode(withdrawal.ledgerMode);
    const prefix = eventIdPrefix(mode);
    const providerId = withdrawal.user || withdrawal.providerId;

    if (eventType === 'WITHDRAWAL_RESERVED') {
        return insertLedgerEntryIdempotent(
            {
                eventId: `${prefix}withdrawal:${withdrawal._id}:reserved`,
                ledgerMode: mode,
                providerId,
                withdrawalId: withdrawal._id,
                transactionRef: withdrawal.transactionReference || '',
                entryType: 'WITHDRAWAL_RESERVED',
                bucket: 'ONLINE_PAYOUT',
                direction: 'DEBIT',
                amountPaise,
                notes: `Withdrawal reserved (${withdrawal.method})${mode === 'TEST' ? ' (Test Mode)' : ''}`,
                createdBy: actorId,
                metadata: { ledgerMode: mode },
            },
            session
        );
    }
    if (eventType === 'WITHDRAWAL_PAID') {
        return insertLedgerEntryIdempotent(
            {
                eventId: `${prefix}withdrawal:${withdrawal._id}:paid`,
                ledgerMode: mode,
                providerId,
                withdrawalId: withdrawal._id,
                transactionRef: withdrawal.transactionReference || '',
                entryType: 'WITHDRAWAL_PAID',
                bucket: 'WITHDRAWALS_PAID',
                direction: 'CREDIT',
                amountPaise,
                notes: `Withdrawal payout finalized (${withdrawal.method})${withdrawal.transactionReference ? ` · Ref: ${withdrawal.transactionReference}` : ''}${mode === 'TEST' ? ' (Test Mode)' : ''}`,
                createdBy: actorId,
                metadata: { ledgerMode: mode },
            },
            session
        );
    }
    if (eventType === 'WITHDRAWAL_REVERSED') {
        return insertLedgerEntryIdempotent(
            {
                eventId: `${prefix}withdrawal:${withdrawal._id}:reversed`,
                ledgerMode: mode,
                providerId,
                withdrawalId: withdrawal._id,
                entryType: 'WITHDRAWAL_REVERSED',
                bucket: 'ONLINE_PAYOUT',
                direction: 'CREDIT',
                amountPaise,
                notes: `Rejected/cancelled withdrawal returned to available online balance${mode === 'TEST' ? ' (Test Mode)' : ''}`,
                createdBy: actorId,
                metadata: { ledgerMode: mode },
            },
            session
        );
    }
    return null;
};

/**
 * Atomically validates available online payout balance and reserves the withdrawal
 * inside a single serialized per-(provider, ledgerMode) transaction.
 */
export const createAtomicWithdrawal = async ({
    providerId,
    amount,
    requestedPaise,
    method,
    details,
    idempotencyKey = '',
    io = null,
}) => {
    const mode = 'LIVE';

    await reconcileProviderFinanceLedger(providerId, { ledgerMode: mode });

    const cleanKey = String(idempotencyKey || '').trim().slice(0, 128);

    const out = await runInFinanceTransaction(`finance:${providerId}:${mode}`, async (session) => {
        if (cleanKey) {
            const existing = await applySession(
                Withdrawal.findOne({
                    user: toObjectId(providerId),
                    idempotencyKey: cleanKey,
                }),
                session
            );
            if (existing) {
                await recordWithdrawalLedgerEvent({
                    withdrawal: existing,
                    eventType: 'WITHDRAWAL_RESERVED',
                    actorId: providerId,
                    session,
                });
                const summary = await getProviderFinancialSummary(providerId, { ledgerMode: mode, session });
                return { withdrawal: existing, summary, reused: true };
            }
        }

        const finSummary = await getProviderFinancialSummary(providerId, { ledgerMode: mode, session });
        const availablePaise = finSummary.availableOnlineWithdrawalPaise;

        if (requestedPaise > availablePaise) {
            const err = new Error(
                `Insufficient withdrawable online balance. Available: ₹${(availablePaise / 100).toFixed(2)} (cash collected and lifetime earnings are not withdrawable).`
            );
            err.statusCode = 400;
            err.code = 'INSUFFICIENT_BALANCE';
            err.availableOnlineWithdrawalPaise = availablePaise;
            throw err;
        }

        const payload = {
            user: toObjectId(providerId),
            providerId: toObjectId(providerId),
            ledgerMode: mode,
            amount: Math.round((Number(amount) + Number.EPSILON) * 100) / 100,
            amountPaise: requestedPaise,
            currency: 'INR',
            method,
            payoutMethodReference: method,
            details,
            status: 'pending',
            requestedAt: new Date(),
            ...(cleanKey ? { idempotencyKey: cleanKey } : {}),
        };

        let withdrawal;
        try {
            withdrawal = session
                ? (await Withdrawal.create([payload], { session }))[0]
                : await Withdrawal.create(payload);
        } catch (err) {
            if (err?.code === 11000 && cleanKey) {
                const winner = await applySession(
                    Withdrawal.findOne({ user: toObjectId(providerId), idempotencyKey: cleanKey }),
                    session
                );
                if (winner) {
                    const summary = await getProviderFinancialSummary(providerId, { ledgerMode: mode, session });
                    return { withdrawal: winner, summary, reused: true };
                }
            }
            throw err;
        }

        await recordWithdrawalLedgerEvent({
            withdrawal,
            eventType: 'WITHDRAWAL_RESERVED',
            actorId: providerId,
            session,
        });

        const summary = await getProviderFinancialSummary(providerId, { ledgerMode: mode, session });
        return { withdrawal, summary, reused: false };
    });

    if (!out.reused && io) {
        io.to(String(providerId)).emit('settlementUpdated', {
            providerId: String(providerId),
            ledgerMode: mode,
            availableOnlineWithdrawalPaise: out.summary.availableOnlineWithdrawalPaise,
        });
    }

    return out;
};

const WITHDRAWAL_ALLOWED_FROM = {
    approved: ['pending', 'processing'],
    processing: ['pending'],
    paid: ['approved', 'processing'],
    successful: ['approved', 'processing'],
    rejected: ['pending', 'approved', 'processing'],
    cancelled: ['pending'],
};

const TERMINAL_WITHDRAWAL_STATUSES = new Set(['paid', 'successful', 'rejected', 'cancelled']);

/**
 * Atomically transitions a withdrawal through its strict lifecycle,
 * finalizing paid payouts once or reversing rejected/cancelled reservations once.
 */
export const transitionWithdrawalStatus = async ({
    withdrawalId,
    nextStatus,
    transactionReference = '',
    rejectionReason = '',
    actorId = null,
    actorRole = 'admin',
    providerOwnerId = null,
    io = null,
}) => {
    const cleanNext = String(nextStatus || '').trim().toLowerCase();
    if (!Object.prototype.hasOwnProperty.call(WITHDRAWAL_ALLOWED_FROM, cleanNext)) {
        const err = new Error(`Invalid withdrawal target status "${cleanNext}".`);
        err.statusCode = 400;
        err.code = 'INVALID_STATUS';
        throw err;
    }

    const baseDoc = await Withdrawal.findById(withdrawalId);
    if (!baseDoc) {
        const err = new Error('Withdrawal not found');
        err.statusCode = 404;
        err.code = 'WITHDRAWAL_NOT_FOUND';
        throw err;
    }

    const ownerId = baseDoc.user || baseDoc.providerId;
    if (actorRole !== 'admin' && String(ownerId) !== String(providerOwnerId || actorId)) {
        const err = new Error('Not authorized to modify this withdrawal.');
        err.statusCode = 403;
        err.code = 'FORBIDDEN_ACTION';
        throw err;
    }
    if (actorRole !== 'admin' && cleanNext !== 'cancelled') {
        const err = new Error('Only administrators can approve, process, pay, or reject withdrawals.');
        err.statusCode = 403;
        err.code = 'FORBIDDEN_ACTION';
        throw err;
    }

    const mode = normalizeLedgerMode(baseDoc.ledgerMode);
    const txOut = await runInFinanceTransaction(`finance:${ownerId}:${mode}`, async (session) => {
        const current = await applySession(Withdrawal.findById(withdrawalId), session);
        if (!current) {
            const err = new Error('Withdrawal not found');
            err.statusCode = 404;
            err.code = 'WITHDRAWAL_NOT_FOUND';
            throw err;
        }

        const currStatus = String(current.status || '').toLowerCase();
        const isEquivalentPaid =
            ['paid', 'successful'].includes(currStatus) && ['paid', 'successful'].includes(cleanNext);
        if (currStatus === cleanNext || isEquivalentPaid) {
            // Ensure corresponding terminal ledger entry exists on replay
            if (['paid', 'successful'].includes(currStatus)) {
                await recordWithdrawalLedgerEvent({
                    withdrawal: current,
                    eventType: 'WITHDRAWAL_PAID',
                    actorId,
                    session,
                });
            } else if (['rejected', 'cancelled'].includes(currStatus)) {
                await recordWithdrawalLedgerEvent({
                    withdrawal: current,
                    eventType: 'WITHDRAWAL_REVERSED',
                    actorId,
                    session,
                });
            }
            const summary = await getProviderFinancialSummary(ownerId, { ledgerMode: mode, session });
            return { withdrawal: current, summary, alreadyApplied: true };
        }

        if (TERMINAL_WITHDRAWAL_STATUSES.has(currStatus)) {
            const err = new Error(
                `Withdrawal is already finalized as "${currStatus}" and cannot transition to "${cleanNext}".`
            );
            err.statusCode = 409;
            err.code = 'INVALID_WITHDRAWAL_TRANSITION';
            throw err;
        }

        const allowedFrom = WITHDRAWAL_ALLOWED_FROM[cleanNext];
        if (!allowedFrom.includes(currStatus)) {
            const err = new Error(
                `Cannot transition withdrawal from "${currStatus}" to "${cleanNext}".`
            );
            err.statusCode = 409;
            err.code = 'INVALID_WITHDRAWAL_TRANSITION';
            throw err;
        }

        const now = new Date();
        const setFields = {
            status: cleanNext,
            processedAt: current.processedAt || now,
            processedBy: actorId,
        };
        if (cleanNext === 'cancelled') setFields.cancelledAt = now;
        if (['approved', 'paid', 'successful'].includes(cleanNext) && !current.referenceId) {
            setFields.referenceId = 'WD-' + String(current._id).toUpperCase();
        }
        if (transactionReference) setFields.transactionReference = String(transactionReference).trim();
        if (rejectionReason) setFields.rejectionReason = String(rejectionReason).trim();

        const updated = await applySession(
            Withdrawal.findOneAndUpdate(
                { _id: current._id, status: { $in: allowedFrom } },
                { $set: setFields },
                { new: true }
            ),
            session
        );
        if (!updated) {
            const latest = await applySession(Withdrawal.findById(current._id), session);
            const summary = await getProviderFinancialSummary(ownerId, { ledgerMode: mode, session });
            return { withdrawal: latest, summary, alreadyApplied: true };
        }

        await recordWithdrawalLedgerEvent({
            withdrawal: updated,
            eventType: 'WITHDRAWAL_RESERVED',
            actorId,
            session,
        });

        if (['paid', 'successful'].includes(cleanNext)) {
            await recordWithdrawalLedgerEvent({
                withdrawal: updated,
                eventType: 'WITHDRAWAL_PAID',
                actorId,
                session,
            });
        } else if (['rejected', 'cancelled'].includes(cleanNext)) {
            await recordWithdrawalLedgerEvent({
                withdrawal: updated,
                eventType: 'WITHDRAWAL_REVERSED',
                actorId,
                session,
            });
        }

        const summary = await getProviderFinancialSummary(ownerId, { ledgerMode: mode, session });
        return { withdrawal: updated, summary, alreadyApplied: false };
    });

    if (!txOut.alreadyApplied) {
        await recordBillingAudit({
            action: `WITHDRAWAL_${cleanNext.toUpperCase()}`,
            entityType: 'WITHDRAWAL',
            entityId: String(txOut.withdrawal._id),
            actorId,
            actorRole,
            reason: rejectionReason || transactionReference || '',
            after: {
                ledgerMode: mode,
                status: txOut.withdrawal.status,
                amountPaise: txOut.withdrawal.amountPaise,
                referenceId: txOut.withdrawal.referenceId || '',
                transactionReference: txOut.withdrawal.transactionReference || '',
            },
        });

        if (io) {
            io.to(String(ownerId)).emit('settlementUpdated', {
                providerId: String(ownerId),
                ledgerMode: mode,
                availableOnlineWithdrawalPaise: txOut.summary.availableOnlineWithdrawalPaise,
            });
        }

        if (mode === 'LIVE' && ['approved', 'processing', 'paid', 'successful', 'rejected'].includes(cleanNext)) {
            await dispatchNotification({
                io,
                recipientId: ownerId,
                senderId: actorId,
                appType: 'PROVIDER',
                type: 'withdrawal_status',
                title: `Withdrawal ${cleanNext}`,
                message: `Your withdrawal request of ₹${Number(txOut.withdrawal.amount || 0).toFixed(2)} is now ${cleanNext}.`,
                pushTitle: 'Withdrawal update',
                pushBody: `Your payout request status is now ${cleanNext}. Tap to view earnings.`,
                link: '/provider-app/earnings',
                eventId: `withdrawal-${txOut.withdrawal._id}-${cleanNext}`,
                relatedEntityId: String(txOut.withdrawal._id),
                relatedEntityType: 'withdrawal',
            });
        }
    }

    return txOut;
};

/**
 * Reconciles missing ledger entries for completed verified bookings, PAID settlements,
 * and withdrawals without duplicating existing entries or mutating genuine historical payments.
 */
export const reconcileProviderFinanceLedger = async (
    providerId,
    { ledgerMode = 'ALL' } = {}
) => {
    const pid = toObjectId(providerId);
    const reqMode = String(ledgerMode || 'ALL').toUpperCase();
    const modes = reqMode === 'ALL' ? ['LIVE', 'TEST'] : [normalizeLedgerMode(reqMode)];
    const stats = {
        bookingsReconciled: 0,
        onlineCollectionsBackfilled: 0,
        settlementsReconciled: 0,
        withdrawalsReconciled: 0,
    };

    for (const mode of modes) {
        const prefix = eventIdPrefix(mode);

        // 1. Completed verified bookings missing ledger entries (never deleted/archived bookings)
        const bookingFilter =
            mode === 'TEST'
                ? {
                      provider: pid,
                      isDeleted: { $ne: true },
                      isArchived: { $ne: true },
                      status: { $in: ['completed', 'delivered'] },
                      $or: [{ isDemoPayment: true }, { recordType: 'TEST' }],
                      demoPaymentStatus: 'paid',
                      testLedgerRecordedAt: null,
                  }
                : {
                      provider: pid,
                      isDeleted: { $ne: true },
                      isArchived: { $ne: true },
                      status: { $in: ['completed', 'delivered'] },
                      paymentStatus: 'paid',
                      isDemoPayment: { $ne: true },
                      recordType: { $ne: 'TEST' },
                      ledgerRecordedAt: null,
                  };

        const bookings = await Booking.find(bookingFilter)
            .select('_id serviceOrderId status paymentStatus demoPaymentStatus isDemoPayment recordType paymentMode paymentMethod subtotal subtotalPaise tax taxPaise platformFeePaise totalPrice totalPricePaise discountPaise billingSnapshot bookingMode address items service paymentReference demoPaymentReceiptId paymentGatewayOrderId paymentGatewayPaymentId invoiceNumber ledgerAllocation testLedgerAllocation completedAt createdAt isDeleted isArchived deletionStatus')
            .sort({ completedAt: 1, createdAt: 1 })
            .lean();

        for (const b of bookings) {
            try {
                const res = await recordBookingCompletionLedger(b, null, { ledgerMode: mode });
                if (res) stats.bookingsReconciled += 1;
            } catch (err) {
                console.error(`reconcile booking ${b._id} (${mode}) failed:`, err.message);
            }
        }

        // 1b. Non-destructive backfill: completed verified ONLINE bookings that already recorded
        // ledgerRecordedAt/testLedgerRecordedAt but predate the BOOKING_ONLINE_COLLECTED entry.
        const alreadyRecordedOnlineFilter =
            mode === 'TEST'
                ? {
                      provider: pid,
                      isDeleted: { $ne: true },
                      isArchived: { $ne: true },
                      status: { $in: ['completed', 'delivered'] },
                      $or: [{ isDemoPayment: true }, { recordType: 'TEST' }],
                      demoPaymentStatus: 'paid',
                      testLedgerRecordedAt: { $ne: null },
                      paymentMode: 'Online',
                  }
                : {
                      provider: pid,
                      isDeleted: { $ne: true },
                      isArchived: { $ne: true },
                      status: { $in: ['completed', 'delivered'] },
                      paymentStatus: 'paid',
                      isDemoPayment: { $ne: true },
                      recordType: { $ne: 'TEST' },
                      ledgerRecordedAt: { $ne: null },
                      paymentMode: 'Online',
                  };

        const recordedOnline = await Booking.find(alreadyRecordedOnlineFilter)
            .select('_id serviceOrderId paymentMode paymentMethod totalPrice totalPricePaise subtotal subtotalPaise discountPaise billingSnapshot bookingMode address items service paymentReference demoPaymentReceiptId paymentGatewayOrderId paymentGatewayPaymentId invoiceNumber ledgerAllocation testLedgerAllocation paymentConfirmationSource')
            .lean();

        for (const b of recordedOnline) {
            const eventId = `${prefix}booking:${b._id}:online_collected`;
            const exists = await ProviderLedgerEntry.findOne({ eventId }).select('_id').lean();
            if (exists) continue;
            const alloc = mode === 'TEST' ? b.testLedgerAllocation : b.ledgerAllocation;
            const { grossPaise, netEarningsPaise, companyChargesPaise, breakdown, billingBreakdown } =
                await computeAuthoritativeBookingAmounts(b, false);
            const finalGross = Math.max(0, Math.round(Number(alloc?.grossPaise || grossPaise)));
            if (finalGross <= 0) continue;
            const finalNet = Math.max(0, Math.round(Number(alloc?.netEarningsPaise ?? netEarningsPaise)));
            const finalComp = Math.max(0, Math.round(Number(alloc?.companyChargesPaise ?? companyChargesPaise)));
            const decomp = b.billingSnapshot
                ? decomposeBookingBillingBreakdown(b.billingSnapshot, {
                      grossPaise: finalGross,
                      netEarningsPaise: finalNet,
                      companyChargesPaise: finalComp,
                  })
                : billingBreakdown;
            const txRef = String(
                b.demoPaymentReceiptId ||
                    b.paymentReference ||
                    b.paymentGatewayPaymentId ||
                    b.invoiceNumber ||
                    b.serviceOrderId ||
                    ''
            );
            await insertLedgerEntryIdempotent({
                eventId,
                ledgerMode: mode,
                providerId: pid,
                bookingId: b._id,
                serviceId: String(b.serviceOrderId || ''),
                transactionRef: txRef,
                gatewayOrderId: String(b.paymentGatewayOrderId || ''),
                gatewayPaymentId: String(b.paymentGatewayPaymentId || b.demoPaymentReceiptId || ''),
                entryType: 'BOOKING_ONLINE_COLLECTED',
                bucket: 'ONLINE_COLLECTED',
                direction: 'CREDIT',
                amountPaise: finalGross,
                breakdown,
                notes: `Backfilled online customer payment collected into SkillNear account${mode === 'TEST' ? ' (Test Mode)' : ''}`,
                createdBy: null,
                metadata: {
                    ledgerMode: mode,
                    source:
                        mode === 'TEST' || b.paymentConfirmationSource === 'SIMULATED_DEV_QR_COLLECTED'
                            ? 'DEMO_SIMULATED'
                            : 'LIVE_VERIFIED',
                    paymentMethod: 'Online',
                    backfilled: true,
                    ...decomp,
                },
            });
            stats.onlineCollectionsBackfilled += 1;
        }

        // 2. PAID settlements missing ledger entries (never deleted/reversed settlements)
        const paidSettlements = await ProviderSettlement.find({
            providerId: pid,
            ...ledgerModeFilter(mode),
            ...(mode === 'LIVE' ? { gateway: { $ne: 'SANDBOX_SIGNED' } } : {}),
            isDeleted: { $ne: true },
            status: 'PAID',
        }).lean();

        for (const s of paidSettlements) {
            const hasPaidBucket = await ProviderLedgerEntry.findOne({
                eventId: `${prefix}settlement:${s._id}:paid_bucket`,
            }).lean();
            if (!hasPaidBucket) {
                await runInFinanceTransaction(`finance:${pid}:${mode}`, async (session) => {
                    const summaryBefore = await getProviderFinancialSummary(pid, { ledgerMode: mode, session });
                    const dueCreditPaise = Math.min(s.amountPaise, summaryBefore.outstandingDuePaise || s.amountPaise);
                    await writeSettlementPaidLedgerEntries({
                        settlement: s,
                        receiptNumber: s.receiptNumber || s.settlementNumber,
                        dueCreditPaise,
                        actorId: s.verifiedBy || pid,
                        session,
                    });
                    if (s.outstandingAfterPaise === null || s.outstandingAfterPaise === undefined) {
                        const summaryAfter = await getProviderFinancialSummary(pid, { ledgerMode: mode, session });
                        await applySession(
                            ProviderSettlement.updateOne(
                                { _id: s._id },
                                { $set: { outstandingAfterPaise: summaryAfter.outstandingDuePaise } }
                            ),
                            session
                        );
                    }
                });
                stats.settlementsReconciled += 1;
            }
        }

        // 3. Withdrawals missing reserved/paid/reversed entries (never deleted withdrawals)
        const withdrawals = await Withdrawal.find({
            $or: [{ user: pid }, { providerId: pid }],
            ...ledgerModeFilter(mode),
            isDeleted: { $ne: true },
        }).lean();

        for (const w of withdrawals) {
            const st = String(w.status || '').toLowerCase();
            if (['pending', 'approved', 'processing', 'paid', 'successful', 'rejected', 'cancelled'].includes(st)) {
                const hasRes = await ProviderLedgerEntry.findOne({
                    eventId: `${prefix}withdrawal:${w._id}:reserved`,
                }).lean();
                if (!hasRes) {
                    await recordWithdrawalLedgerEvent({ withdrawal: w, eventType: 'WITHDRAWAL_RESERVED' });
                    stats.withdrawalsReconciled += 1;
                }
            }
            if (['paid', 'successful'].includes(st)) {
                const hasPaid = await ProviderLedgerEntry.findOne({
                    eventId: `${prefix}withdrawal:${w._id}:paid`,
                }).lean();
                if (!hasPaid) {
                    await recordWithdrawalLedgerEvent({ withdrawal: w, eventType: 'WITHDRAWAL_PAID', actorId: w.processedBy });
                    stats.withdrawalsReconciled += 1;
                }
            } else if (['rejected', 'cancelled'].includes(st)) {
                const hasRev = await ProviderLedgerEntry.findOne({
                    eventId: `${prefix}withdrawal:${w._id}:reversed`,
                }).lean();
                if (!hasRev) {
                    await recordWithdrawalLedgerEvent({ withdrawal: w, eventType: 'WITHDRAWAL_REVERSED', actorId: w.processedBy });
                    stats.withdrawalsReconciled += 1;
                }
            }
        }
    }

    return stats;
};

/**
 * Safely reconciles orphaned booking transaction entries strictly via unique verified
 * gateway payment/order IDs (NEVER matches by amount, customer name, or date alone).
 * Also ensures deleted bookings have all linked ledger entries and invoices marked hidden.
 */
export const reconcileOrphanedBookingTransactions = async () => {
    const stats = {
        backfilledCount: 0,
        ambiguousSkipped: 0,
        unmatchedSkipped: 0,
        hiddenRepaired: 0,
    };

    const unlinkedEntries = await ProviderLedgerEntry.find({
        bookingId: null,
        settlementId: null,
        withdrawalId: null,
        $or: [
            { gatewayPaymentId: { $nin: ['', null] } },
            { gatewayOrderId: { $nin: ['', null] } },
        ],
    })
        .select('_id gatewayOrderId gatewayPaymentId serviceId ledgerMode')
        .lean();

    for (const entry of unlinkedEntries) {
        const orClauses = [];
        const gPayId = String(entry.gatewayPaymentId || '').trim();
        const gOrdId = String(entry.gatewayOrderId || '').trim();
        if (gPayId) {
            orClauses.push({ paymentGatewayPaymentId: gPayId });
            orClauses.push({ demoPaymentReceiptId: gPayId });
        }
        if (gOrdId) {
            orClauses.push({ paymentGatewayOrderId: gOrdId });
        }
        if (orClauses.length === 0) {
            stats.unmatchedSkipped += 1;
            continue;
        }
        const matches = await Booking.find({ $or: orClauses })
            .select('_id serviceOrderId isDeleted deletionStatus paymentGatewayOrderId paymentGatewayPaymentId demoPaymentReceiptId')
            .limit(2)
            .lean();
        if (matches.length === 1) {
            const matched = matches[0];
            const isHidden = Boolean(matched.isDeleted && matched.deletionStatus === 'COMPLETED');
            await ProviderLedgerEntry.updateOne(
                { _id: entry._id, bookingId: null },
                {
                    $set: {
                        bookingId: matched._id,
                        serviceId: String(entry.serviceId || matched.serviceOrderId || ''),
                        gatewayOrderId: String(entry.gatewayOrderId || matched.paymentGatewayOrderId || ''),
                        gatewayPaymentId: String(
                            entry.gatewayPaymentId ||
                                matched.paymentGatewayPaymentId ||
                                matched.demoPaymentReceiptId ||
                                ''
                        ),
                        ...(isHidden ? { hiddenFromActive: true } : {}),
                    },
                }
            );
            stats.backfilledCount += 1;
        } else if (matches.length > 1) {
            stats.ambiguousSkipped += 1;
        } else {
            stats.unmatchedSkipped += 1;
        }
    }

    const deletedBookings = await Booking.find({
        isDeleted: true,
        deletionStatus: 'COMPLETED',
    })
        .select('_id')
        .lean();

    if (deletedBookings.length > 0) {
        const delIds = deletedBookings.map((b) => b._id);
        const [ledRes, invRes] = await Promise.all([
            ProviderLedgerEntry.updateMany(
                { bookingId: { $in: delIds }, hiddenFromActive: { $ne: true } },
                { $set: { hiddenFromActive: true } }
            ),
            mongoose.models.Invoice
                ? mongoose.models.Invoice.updateMany(
                      { bookingId: { $in: delIds }, hiddenFromActive: { $ne: true } },
                      { $set: { hiddenFromActive: true, status: 'VOID' } }
                  )
                : Promise.resolve({ modifiedCount: 0 }),
        ]);
        stats.hiddenRepaired = (ledRes?.modifiedCount || 0) + (invRes?.modifiedCount || 0);
    }

    return stats;
};

export const reconcileAllProvidersFinanceLedger = async ({ ledgerMode = 'ALL' } = {}) => {
    const providerDocs = await User.find({ role: 'provider' }).select('_id').lean();
    const totals = {
        providersChecked: providerDocs.length,
        bookingsReconciled: 0,
        onlineCollectionsBackfilled: 0,
        settlementsReconciled: 0,
        withdrawalsReconciled: 0,
    };
    for (const p of providerDocs) {
        const res = await reconcileProviderFinanceLedger(p._id, { ledgerMode });
        totals.bookingsReconciled += res.bookingsReconciled;
        totals.onlineCollectionsBackfilled += res.onlineCollectionsBackfilled || 0;
        totals.settlementsReconciled += res.settlementsReconciled;
        totals.withdrawalsReconciled += res.withdrawalsReconciled;
    }
    const orphanStats = await reconcileOrphanedBookingTransactions();
    return { ...totals, orphans: orphanStats };
};

export const syncExistingWithdrawalsForProvider = (providerId, opts = {}) =>
    reconcileProviderFinanceLedger(providerId, { ledgerMode: opts.ledgerMode || 'LIVE' });

export const getProviderDisplayName = async (providerId) => {
    const u = await User.findById(providerId).select('fullName name').lean();
    return u?.fullName || u?.name || 'SkillNear Partner';
};
