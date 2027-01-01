import mongoose from 'mongoose';
import BillingRule from '../models/BillingRule.js';
import BillingRuleVersion from '../models/BillingRuleVersion.js';
import BillingSettings from '../models/BillingSettings.js';
import BillingAuditLog from '../models/BillingAuditLog.js';
import ProviderLedgerEntry from '../models/ProviderLedgerEntry.js';
import ProviderSettlement from '../models/ProviderSettlement.js';
import Booking from '../models/Booking.js';
import User from '../models/User.js';
import Invoice from '../models/Invoice.js';
import BookingPaymentRecord from '../models/BookingPaymentRecord.js';
import Withdrawal from '../models/Withdrawal.js';
import {
    calculateBillingQuote,
    formatRateLabelPct,
    isValidRateBps,
    getPublishedBillingRules,
    invalidateBillingRulesCache,
    validateBillingRuleInput,
    recordBillingRuleVersion,
    recordBillingAudit,
    seedDefaultBillingRulesIfEmpty,
} from '../services/billingEngineService.js';
import {
    getBillingSettings,
    invalidateBillingSettingsCache,
    normalizeLedgerMode,
    resolveServerLedgerMode,
    buildLedgerDateFilter,
    decomposeBookingBillingBreakdown,
    ledgerModeFilter,
    hasTestFinanceActivity,
    getProviderFinancialSummary,
    aggregatePlatformFinanceOverview,
    getProviderFinanceHistoryFromLedger,
    getProviderCompletedBookingHistory,
    getProviderStatementDetails,
    createSettlementOrder,
    submitSettlementUtr,
    adminRejectSettlementUtr,
    cancelSettlementOrder,
    verifyAndFinalizeSettlement,
    recordRefundLedgerAdjustment,
    recordBookingCompletionLedger,
    reconcileProviderFinanceLedger,
    reconcileAllProvidersFinanceLedger,
    reconcileOrphanedBookingTransactions,
    getProviderDisplayName,
} from '../services/settlementLedgerService.js';
import {
    adminRejectBookingUtrPayment,
    finalizeBookingOnlinePayment,
    getAuthoritativeBookingAmountPaise,
} from '../services/paymentFinalizationService.js';
import { deleteBookingWithFinancialCleanup } from '../services/bookingLifecycleService.js';
import {
    previewTransactionDeletion,
    deleteNonBookingTransaction,
} from '../services/transactionDeletionService.js';
import { getUpiPublicStatus } from '../services/upiPaymentService.js';
import { generateSettlementReceiptPdf } from '../utils/settlementReceiptPdf.js';
import { dispatchNotification } from '../services/pushNotificationService.js';
import { isValidObjectId } from '../utils/security.js';
import {
    sanitizePagination,
    sendValidationError,
} from '../middleware/validationMiddleware.js';

const csvSafe = (val) => {
    const str = String(val ?? '');
    const neutralized = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
    return `"${neutralized.replace(/"/g, '""')}"`;
};

const formatRuleForClient = (r) => {
    if (!r) return null;
    const obj = typeof r.toObject === 'function' ? r.toObject() : r;
    return {
        ...obj,
        ratePercent: Number(obj.rateBps || 0) / 100,
        fixedInr: Number(obj.fixedPaise || 0) / 100,
    };
};

// ─────────────────────────────────────────────────────────────────────────────
// ADMIN: Global Billing Rules Manager
// ─────────────────────────────────────────────────────────────────────────────

export const listAdminBillingRules = async (req, res) => {
    try {
        res.set('Cache-Control', 'no-store, no-cache, must-revalidate');
        const statusFilter = String(req.query.status || '').trim().toUpperCase();
        const query = {};
        if (['DRAFT', 'PUBLISHED', 'INACTIVE', 'ARCHIVED'].includes(statusFilter)) {
            query.status = statusFilter;
        }
        const rules = await BillingRule.find(query)
            .sort({ priority: 1, updatedAt: -1 })
            .lean();
        res.json({
            rules: rules.map(formatRuleForClient),
            hasPublishedRules: rules.some((r) => r.status === 'PUBLISHED'),
        });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
};

export const seedAdminDefaultBillingRules = async (req, res) => {
    try {
        const result = await seedDefaultBillingRulesIfEmpty(req.user._id);
        res.json(result);
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
};

export const createAdminBillingRule = async (req, res) => {
    try {
        const validation = validateBillingRuleInput(req.body, { partial: false });
        if (!validation.isValid) {
            return sendValidationError(res, validation.errors);
        }

        const existing = await BillingRule.findOne({ ruleKey: validation.data.ruleKey }).lean();
        if (existing) {
            return sendValidationError(res, { ruleKey: 'A billing rule with this rule key already exists.' });
        }

        const rule = await BillingRule.create({
            ...validation.data,
            status: 'DRAFT',
            version: 1,
            updatedBy: req.user._id,
        });

        await recordBillingAudit({
            action: 'RULE_CREATED',
            entityType: 'BILLING_RULE',
            entityId: String(rule._id),
            actorId: req.user._id,
            actorRole: req.user.role,
            after: rule.toObject(),
        });

        res.status(201).json({ rule: formatRuleForClient(rule) });
    } catch (err) {
        if (err?.code === 11000) {
            return sendValidationError(res, { ruleKey: 'Rule key must be unique.' });
        }
        res.status(500).json({ message: err.message });
    }
};

export const updateAdminBillingRule = async (req, res) => {
    try {
        if (!isValidObjectId(req.params.id)) {
            return res.status(400).json({ message: 'Invalid rule ID.' });
        }
        const rule = await BillingRule.findById(req.params.id);
        if (!rule) return res.status(404).json({ message: 'Billing rule not found.' });
        if (rule.status === 'ARCHIVED') {
            return res.status(409).json({ message: 'Archived rules cannot be edited. Create a new rule instead.' });
        }

        const validation = validateBillingRuleInput(req.body, { partial: true });
        if (!validation.isValid) {
            return sendValidationError(res, validation.errors);
        }

        const before = rule.toObject();
        delete validation.data.ruleKey; // ruleKey stays immutable once created
        Object.assign(rule, validation.data, { updatedBy: req.user._id });
        if (rule.status === 'PUBLISHED') {
            rule.version = (rule.version || 1) + 1;
            await rule.save();
            await recordBillingRuleVersion({
                rule,
                action: 'PUBLISHED',
                actorId: req.user._id,
                reason: String(req.body?.reason || 'Updated published rule'),
            });
            invalidateBillingRulesCache();
        } else {
            await rule.save();
        }

        await recordBillingAudit({
            action: 'RULE_UPDATED',
            entityType: 'BILLING_RULE',
            entityId: String(rule._id),
            actorId: req.user._id,
            actorRole: req.user.role,
            reason: String(req.body?.reason || ''),
            before,
            after: rule.toObject(),
        });

        res.json({ rule: formatRuleForClient(rule) });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
};

const transitionRuleStatus = async (req, res, targetStatus, versionAction) => {
    try {
        if (!isValidObjectId(req.params.id)) {
            return res.status(400).json({ message: 'Invalid rule ID.' });
        }
        const rule = await BillingRule.findById(req.params.id);
        if (!rule) return res.status(404).json({ message: 'Billing rule not found.' });

        const before = rule.toObject();
        rule.status = targetStatus;
        rule.updatedBy = req.user._id;
        if (targetStatus === 'PUBLISHED') {
            rule.version = before.status === 'DRAFT' ? rule.version || 1 : (rule.version || 1) + 1;
            rule.publishedAt = new Date();
            rule.publishedBy = req.user._id;
        }
        await rule.save();

        await recordBillingRuleVersion({
            rule,
            action: versionAction,
            actorId: req.user._id,
            reason: String(req.body?.reason || `Rule ${versionAction.toLowerCase()}`),
        });
        invalidateBillingRulesCache();

        await recordBillingAudit({
            action: `RULE_${versionAction}`,
            entityType: 'BILLING_RULE',
            entityId: String(rule._id),
            actorId: req.user._id,
            actorRole: req.user.role,
            reason: String(req.body?.reason || ''),
            before,
            after: rule.toObject(),
        });

        res.json({ rule: formatRuleForClient(rule) });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
};

export const publishAdminBillingRule = (req, res) =>
    transitionRuleStatus(req, res, 'PUBLISHED', 'PUBLISHED');
export const deactivateAdminBillingRule = (req, res) =>
    transitionRuleStatus(req, res, 'INACTIVE', 'DEACTIVATED');
export const archiveAdminBillingRule = (req, res) =>
    transitionRuleStatus(req, res, 'ARCHIVED', 'ARCHIVED');

export const listAdminRuleVersions = async (req, res) => {
    try {
        if (!isValidObjectId(req.params.id)) {
            return res.status(400).json({ message: 'Invalid rule ID.' });
        }
        const versions = await BillingRuleVersion.find({ ruleId: req.params.id })
            .populate('changedBy', 'name email')
            .sort({ version: -1 })
            .lean();
        res.json({ versions });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
};

export const previewAdminBilling = async (req, res) => {
    try {
        res.set('Cache-Control', 'no-store, no-cache, must-revalidate');
        const sampleAmountInr = Number(req.body?.catalogAmountInr ?? 500);
        const discountInr = Number(req.body?.discountInr ?? 0);
        if (!Number.isFinite(sampleAmountInr) || sampleAmountInr <= 0 || sampleAmountInr > 1000000) {
            return sendValidationError(res, { catalogAmountInr: 'Enter a valid preview amount between ₹1 and ₹10,00,000.' });
        }

        const published = await getPublishedBillingRules({ forceRefresh: true });
        let rulesForPreview = published;

        // Allow previewing an unsaved draft rule alongside currently published rules
        if (req.body?.draftRule && typeof req.body.draftRule === 'object') {
            const v = validateBillingRuleInput(req.body.draftRule, { partial: false });
            if (!v.isValid) return sendValidationError(res, v.errors);
            const synthetic = { ...v.data, status: 'PUBLISHED', version: (req.body.draftRule.version || 0) + 1 };
            rulesForPreview = [
                ...published.filter((r) => r.ruleKey !== synthetic.ruleKey),
                synthetic,
            ];
        }

        const paymentMethod = req.body?.paymentMethod === 'online' ? 'online' : 'cash_on_delivery';
        const bookingMode = req.body?.bookingMode === 'HOURLY_PROVIDER' ? 'HOURLY_PROVIDER' : 'FIXED_PRICE';

        const quote = calculateBillingQuote(
            {
                catalogSubtotalPaise: Math.round(sampleAmountInr * 100),
                discountPaise: Math.max(0, Math.round(discountInr * 100)),
                paymentMethod,
                bookingMode,
                context: {
                    categoryId: req.body?.categoryId || '',
                    serviceId: req.body?.serviceId || '',
                    city: req.body?.city || 'Lucknow',
                    pincode: req.body?.pincode || '',
                },
            },
            rulesForPreview
        );

        res.json({
            preview: quote,
            summary: {
                catalogAmountInr: quote.catalogSubtotalPaise / 100,
                discountInr: quote.discountPaise / 100,
                customerPayableInr: quote.customerTotalPaise / 100,
                providerNetEarningsInr: quote.providerNetEarningsPaise / 100,
                companySettlementDueInr: quote.companyGrossSettlementDuePaise / 100,
                providerOwesCompanyInr: quote.providerOwesCompanyPaise / 100,
                onlinePayoutCreditInr: quote.onlinePayoutCreditPaise / 100,
            },
        });
    } catch (err) {
        if (err?.code === 'BILLING_CONFIG_MISSING') {
            return res.status(err.statusCode || 503).json({ code: err.code, message: err.message });
        }
        res.status(500).json({ message: err.message });
    }
};

// ─────────────────────────────────────────────────────────────────────────────
// ADMIN: Global Outstanding Due Limit & Settlement Settings
// ─────────────────────────────────────────────────────────────────────────────

export const getAdminBillingSettings = async (_req, res) => {
    try {
        res.set('Cache-Control', 'no-store, no-cache, must-revalidate');
        const settings = await getBillingSettings({ forceRefresh: true });
        const hasTaxBps = isValidRateBps(settings?.defaultCustomerTaxBps);
        const hasCommBps = isValidRateBps(settings?.defaultProviderCommissionBps);
        res.json({
            database: mongoose.connection?.name || process.env.MONGODB_DB_NAME || 'SkillNear-DB',
            settings: {
                ...settings,
                maxOutstandingDueInr: Number(settings.maxOutstandingDuePaise || 0) / 100,
                warningThresholdInr: Number(settings.warningThresholdPaise || 0) / 100,
                minPartialSettlementInr: Number(settings.minPartialSettlementPaise || 0) / 100,
                defaultCustomerTaxPercent: hasTaxBps
                    ? Number(settings.defaultCustomerTaxBps) / 100
                    : null,
                defaultProviderCommissionPercent: hasCommBps
                    ? Number(settings.defaultProviderCommissionBps) / 100
                    : null,
                isRateConfigComplete: hasTaxBps && hasCommBps,
            },
            gatewayStatus: getUpiPublicStatus(),
        });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
};

export const updateAdminBillingSettings = async (req, res) => {
    try {
        res.set('Cache-Control', 'no-store, no-cache, must-revalidate');
        const current = await getBillingSettings({ forceRefresh: true });
        const maxDuePaise =
            req.body?.maxOutstandingDuePaise !== undefined
                ? Math.round(Number(req.body.maxOutstandingDuePaise))
                : req.body?.maxOutstandingDueInr !== undefined
                ? Math.round(Number(req.body.maxOutstandingDueInr) * 100)
                : current.maxOutstandingDuePaise;

        const warningPaise =
            req.body?.warningThresholdPaise !== undefined
                ? Math.round(Number(req.body.warningThresholdPaise))
                : req.body?.warningThresholdInr !== undefined
                ? Math.round(Number(req.body.warningThresholdInr) * 100)
                : current.warningThresholdPaise;

        const minPartialPaise =
            req.body?.minPartialSettlementPaise !== undefined
                ? Math.round(Number(req.body.minPartialSettlementPaise))
                : req.body?.minPartialSettlementInr !== undefined
                ? Math.round(Number(req.body.minPartialSettlementInr) * 100)
                : current.minPartialSettlementPaise;

        const parseRateInputBps = (bpsVal, pctVal, currentBps) => {
            if (bpsVal !== undefined) {
                if (bpsVal === null || bpsVal === '') return NaN;
                const n = Number(bpsVal);
                return Number.isFinite(n) ? Math.round(n) : NaN;
            }
            if (pctVal !== undefined) {
                if (pctVal === null || pctVal === '') return NaN;
                const n = Number(pctVal);
                return Number.isFinite(n) ? Math.round(n * 100) : NaN;
            }
            return isValidRateBps(currentBps) ? Math.round(Number(currentBps)) : NaN;
        };

        const customerTaxBps = parseRateInputBps(
            req.body?.defaultCustomerTaxBps,
            req.body?.defaultCustomerTaxPercent,
            current?.defaultCustomerTaxBps
        );

        const providerCommBps = parseRateInputBps(
            req.body?.defaultProviderCommissionBps,
            req.body?.defaultProviderCommissionPercent,
            current?.defaultProviderCommissionBps
        );

        const errs = {};
        if (!Number.isFinite(maxDuePaise) || maxDuePaise < 0 || maxDuePaise > 100000000) {
            errs.maxOutstandingDueInr = 'Maximum due limit must be between ₹0 and ₹10,00,000.';
        }
        if (!Number.isFinite(warningPaise) || warningPaise < 0 || warningPaise > maxDuePaise) {
            errs.warningThresholdInr = 'Warning threshold must be between ₹0 and the maximum due limit.';
        }
        if (!Number.isFinite(minPartialPaise) || minPartialPaise < 100 || (maxDuePaise > 0 && minPartialPaise > maxDuePaise)) {
            errs.minPartialSettlementInr = 'Minimum partial settlement must be at least ₹1 and not exceed the max limit.';
        }
        if (!isValidRateBps(customerTaxBps)) {
            errs.defaultCustomerTaxPercent = 'Platform Fee & Tax must be a valid number between 0% and 100%.';
        }
        if (!isValidRateBps(providerCommBps)) {
            errs.defaultProviderCommissionPercent = 'Platform Commission must be a valid number between 0% and 100%.';
        }
        if (Object.keys(errs).length > 0) return sendValidationError(res, errs);

        const nextEnabled =
            req.body?.settlementRestrictionEnabled !== undefined
                ? Boolean(req.body.settlementRestrictionEnabled)
                : Boolean(current.settlementRestrictionEnabled);
        const nextPartial =
            req.body?.allowPartialSettlement !== undefined
                ? Boolean(req.body.allowPartialSettlement)
                : Boolean(current.allowPartialSettlement);

        await BillingSettings.findByIdAndUpdate(
            'global',
            {
                $set: {
                    settlementRestrictionEnabled: nextEnabled,
                    maxOutstandingDuePaise: maxDuePaise,
                    warningThresholdPaise: warningPaise,
                    allowPartialSettlement: nextPartial,
                    minPartialSettlementPaise: minPartialPaise,
                    defaultCustomerTaxBps: customerTaxBps,
                    defaultProviderCommissionBps: providerCommBps,
                    updatedBy: req.user._id,
                },
                $inc: { version: 1 },
            },
            { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true }
        );

        // Fresh uncached read to verify both rate fields were genuinely persisted in MongoDB
        const updated = await BillingSettings.findById('global').lean();
        if (
            !updated ||
            !isValidRateBps(updated.defaultCustomerTaxBps) ||
            !isValidRateBps(updated.defaultProviderCommissionBps) ||
            Math.round(Number(updated.defaultCustomerTaxBps)) !== customerTaxBps ||
            Math.round(Number(updated.defaultProviderCommissionBps)) !== providerCommBps
        ) {
            return res.status(500).json({
                code: 'BILLING_SETTINGS_PERSIST_FAILED',
                message:
                    'Billing rate fields were not persisted to MongoDB. Restart the backend server so the latest BillingSettings schema is loaded, then retry.',
            });
        }

        // Keep any seeded DB baseline rules in sync with BillingSettings so Save Rates always takes effect
        const baselineSyncs = [
            {
                ruleKey: 'default-customer-tax',
                rateBps: customerTaxBps,
                name: `Platform Fee & Tax (${formatRateLabelPct(customerTaxBps)}%)`,
            },
            {
                ruleKey: 'default-provider-commission',
                rateBps: providerCommBps,
                name: `Platform Commission (${formatRateLabelPct(providerCommBps)}%)`,
            },
        ];
        for (const sync of baselineSyncs) {
            const ruleDoc = await BillingRule.findOne({ ruleKey: sync.ruleKey });
            if (!ruleDoc || ruleDoc.status === 'ARCHIVED') continue;
            if (ruleDoc.rateBps === sync.rateBps && ruleDoc.name === sync.name) continue;
            ruleDoc.rateBps = sync.rateBps;
            ruleDoc.valueType = 'PERCENTAGE';
            ruleDoc.name = sync.name;
            ruleDoc.updatedBy = req.user._id;
            if (ruleDoc.status === 'PUBLISHED') {
                ruleDoc.version = (ruleDoc.version || 1) + 1;
                await ruleDoc.save();
                await recordBillingRuleVersion({
                    rule: ruleDoc,
                    action: 'PUBLISHED',
                    actorId: req.user._id,
                    reason: 'Synced from default billing rates',
                });
            } else {
                await ruleDoc.save();
            }
        }

        invalidateBillingSettingsCache();
        invalidateBillingRulesCache();

        await recordBillingAudit({
            action: 'SETTINGS_UPDATED',
            entityType: 'BILLING_SETTINGS',
            entityId: 'global',
            actorId: req.user._id,
            actorRole: req.user.role,
            reason: String(req.body?.reason || ''),
            before: current,
            after: updated,
        });

        // Immediately push updated settings to connected providers so eligibility re-evaluates live
        if (req.io) {
            const providers = await User.find({ role: 'provider', 'providerDetails.isApproved': true })
                .select('_id')
                .lean();
            for (const p of providers) {
                req.io.to(String(p._id)).emit('billingSettingsUpdated', {
                    settlementRestrictionEnabled: updated.settlementRestrictionEnabled,
                    maxOutstandingDuePaise: updated.maxOutstandingDuePaise,
                    warningThresholdPaise: updated.warningThresholdPaise,
                });
            }
        }

        res.json({
            database: mongoose.connection?.name || process.env.MONGODB_DB_NAME || 'SkillNear-DB',
            settings: {
                ...updated,
                maxOutstandingDueInr: updated.maxOutstandingDuePaise / 100,
                warningThresholdInr: updated.warningThresholdPaise / 100,
                minPartialSettlementInr: updated.minPartialSettlementPaise / 100,
                defaultCustomerTaxPercent: Number(updated.defaultCustomerTaxBps) / 100,
                defaultProviderCommissionPercent: Number(updated.defaultProviderCommissionBps) / 100,
                isRateConfigComplete: true,
            },
        });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
};

// ─────────────────────────────────────────────────────────────────────────────
// ADMIN: Provider Settlement Management, Reconciliation, Export & Adjustments
// ─────────────────────────────────────────────────────────────────────────────

export const listAdminProviderSettlements = async (req, res) => {
    try {
        const { page, limit, skip } = sanitizePagination(req.query);
        const search = String(req.query.search || '').trim();
        const rawStatus = String(req.query.status || 'ALL').toUpperCase();
        const paymentMethod = String(req.query.paymentMethod || 'ALL').trim().toUpperCase();
        const startDate = String(req.query.startDate || '').trim();
        const endDate = String(req.query.endDate || '').trim();
        const ledgerMode = 'LIVE';

        const userFilter = { role: 'provider' };
        if (search) {
            const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            const orClauses = [
                { name: new RegExp(escaped, 'i') },
                { fullName: new RegExp(escaped, 'i') },
                { email: new RegExp(escaped, 'i') },
                { phone: new RegExp(escaped, 'i') },
            ];
            if (isValidObjectId(search)) orClauses.push({ _id: search });
            userFilter.$or = orClauses;
        }

        const [providers, settings] = await Promise.all([
            User.find(userFilter)
                .select('name fullName email phone providerDetails.isApproved')
                .sort({ createdAt: -1 })
                .lean(),
            getBillingSettings({ forceRefresh: true }),
        ]);

        const providerIds = providers.map((p) => p._id);
        const [lastSettlementDocs, pendingWdCounts] = await Promise.all([
            providerIds.length > 0
                ? ProviderSettlement.aggregate([
                      {
                          $match: {
                              providerId: { $in: providerIds },
                              ...ledgerModeFilter(ledgerMode),
                              isDeleted: { $ne: true },
                              status: 'PAID',
                          },
                      },
                      { $sort: { paidAt: -1, createdAt: -1 } },
                      {
                          $group: {
                              _id: '$providerId',
                              doc: {
                                  $first: {
                                      settlementNumber: '$settlementNumber',
                                      receiptNumber: '$receiptNumber',
                                      paidAt: '$paidAt',
                                      gatewayPaymentId: '$gatewayPaymentId',
                                      amountPaise: '$amountPaise',
                                      ledgerMode: '$ledgerMode',
                                  },
                              },
                          },
                      },
                  ])
                : [],
            providerIds.length > 0
                ? Withdrawal.aggregate([
                      {
                          $match: {
                              $or: [
                                  { user: { $in: providerIds } },
                                  { providerId: { $in: providerIds } },
                              ],
                              ...ledgerModeFilter(ledgerMode),
                              isDeleted: { $ne: true },
                              status: { $in: ['pending', 'approved', 'processing'] },
                          },
                      },
                      {
                          $group: {
                              _id: { $ifNull: ['$providerId', '$user'] },
                              count: { $sum: 1 },
                          },
                      },
                  ])
                : [],
        ]);
        const lastSettlementMap = new Map(lastSettlementDocs.map((d) => [String(d._id), d.doc]));
        const pendingWdMap = new Map(pendingWdCounts.map((d) => [String(d._id), d.count]));

        const allRows = await Promise.all(
            providers.map(async (p) => {
                const summary = await getProviderFinancialSummary(p._id, {
                    settingsOverride: settings,
                    ledgerMode,
                    startDate,
                    endDate,
                });
                const pidStr = String(p._id);
                return {
                    provider: {
                        _id: p._id,
                        name: p.fullName || p.name || 'Provider',
                        email: p.email || '',
                        phone: p.phone || '',
                        isApproved: Boolean(p.providerDetails?.isApproved),
                    },
                    ...summary,
                    pendingWithdrawalsPaise: summary.withdrawnReservedPaise,
                    pendingWithdrawalsCount: pendingWdMap.get(pidStr) || 0,
                    lastSettlement: lastSettlementMap.get(pidStr) || null,
                };
            })
        );

        const filteredRows = allRows.filter((row) => {
            if (paymentMethod === 'CASH' && row.cashCollectedPaise <= 0) return false;
            if (paymentMethod === 'ONLINE' && row.onlineCollectedPaise <= 0) return false;

            if (rawStatus === 'RESTRICTED' || rawStatus === 'PAUSED') return row.restriction.isBlocked;
            if (rawStatus === 'WARNING') return row.restriction.isWarning;
            if (rawStatus === 'OWING' || rawStatus === 'HAS_DUES') return row.outstandingDuePaise > 0;
            if (rawStatus === 'CLEAR' || rawStatus === 'SETTLED') return row.outstandingDuePaise <= 0;
            if (rawStatus === 'HAS_PAYOUT') return row.availableOnlineWithdrawalPaise > 0;
            if (rawStatus === 'PENDING_WITHDRAWAL') return row.withdrawnReservedPaise > 0;
            if (rawStatus === 'ANOMALY') return row.excessSettlementCreditsPaise > 0 || row.recoverableBalancePaise > 0;
            return true;
        });

        const overview = {
            ...aggregatePlatformFinanceOverview(filteredRows),
            pendingWithdrawalRequestsCount: filteredRows.reduce(
                (acc, r) => acc + Math.max(0, Number(r.pendingWithdrawalsCount || 0)),
                0
            ),
        };
        const total = filteredRows.length;
        const pageRows = filteredRows.slice(skip, skip + limit);
        const anomaliesSummary = {
            excessSettlementProviders: filteredRows.filter((r) => r.excessSettlementCreditsPaise > 0).length,
            totalExcessSettlementCreditsPaise: overview.totalExcessSettlementCreditsPaise,
            recoverableBalanceProviders: filteredRows.filter((r) => r.recoverableBalancePaise > 0).length,
        };

        const [pendingBookingUtrs, pendingSettlementUtrs] = await Promise.all([
            Booking.find({
                isDeleted: { $ne: true },
                isDemoPayment: { $ne: true },
                recordType: { $ne: 'TEST' },
                paymentStatus: { $ne: 'paid' },
                utrStatus: 'PENDING_VERIFICATION',
                utrNumber: { $type: 'string', $gt: '' },
            })
                .select('totalPrice totalPricePaise billingSnapshot.customerTotalPaise')
                .lean(),
            ProviderSettlement.find({
                ...ledgerModeFilter(ledgerMode),
                isDeleted: { $ne: true },
                status: { $in: ['CREATED', 'PENDING'] },
                utrStatus: 'PENDING_VERIFICATION',
                utrNumber: { $type: 'string', $gt: '' },
            })
                .select('amountPaise')
                .lean(),
        ]);
        const pendingUtrVerifications = {
            bookingsCount: pendingBookingUtrs.length,
            bookingsPaise: pendingBookingUtrs.reduce(
                (acc, b) =>
                    acc +
                    Math.max(
                        0,
                        Math.round(
                            Number(
                                b.billingSnapshot?.customerTotalPaise ||
                                    b.totalPricePaise ||
                                    Number(b.totalPrice || 0) * 100
                            )
                        )
                    ),
                0
            ),
            settlementsCount: pendingSettlementUtrs.length,
            settlementsPaise: pendingSettlementUtrs.reduce(
                (acc, s) => acc + Math.max(0, Math.round(Number(s.amountPaise || 0))),
                0
            ),
            totalCount: pendingBookingUtrs.length + pendingSettlementUtrs.length,
        };

        res.set('Cache-Control', 'no-store');
        res.json({
            ledgerMode,
            filters: { search, status: rawStatus, paymentMethod, startDate, endDate },
            overview,
            pendingUtrVerifications,
            anomaliesSummary,
            providers: pageRows,
            pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
            settings: {
                settlementRestrictionEnabled: settings.settlementRestrictionEnabled,
                maxOutstandingDuePaise: settings.maxOutstandingDuePaise,
                warningThresholdPaise: settings.warningThresholdPaise,
            },
        });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
};

export const getAdminProviderStatement = async (req, res) => {
    try {
        const providerId = req.params.providerId;
        if (!isValidObjectId(providerId)) {
            return res.status(400).json({ message: 'Invalid provider ID.' });
        }
        const ledgerMode = 'LIVE';
        const startDate = String(req.query.startDate || '').trim();
        const endDate = String(req.query.endDate || '').trim();
        const paymentMethod = String(req.query.paymentMethod || 'ALL').trim();
        const entryType = String(req.query.entryType || '').trim();
        const includeDeleted = String(req.query.includeDeleted || '').toLowerCase() === 'true';

        const statement = await getProviderStatementDetails(providerId, {
            ledgerMode,
            startDate,
            endDate,
            paymentMethod,
            entryType,
            includeDeleted,
        });
        if (!statement.provider) {
            return res.status(404).json({ message: 'Provider not found.' });
        }
        res.set('Cache-Control', 'no-store');
        res.json(statement);
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
};

export const exportAdminProviderCsv = async (req, res) => {
    try {
        const providerId = req.params.providerId;
        if (!isValidObjectId(providerId)) {
            return res.status(400).json({ message: 'Invalid provider ID.' });
        }
        const ledgerMode = 'LIVE';
        const includeDeleted = String(req.query.includeDeleted || '').toLowerCase() === 'true';
        const csvQuery = { providerId, ...ledgerModeFilter(ledgerMode) };
        if (!includeDeleted) csvQuery.hiddenFromActive = { $ne: true };
        const entries = await ProviderLedgerEntry.find(csvQuery)
            .sort({ createdAt: -1 })
            .limit(1000)
            .lean();

        const header = ['Date', 'Mode', 'Event Type', 'Bucket', 'Direction', 'Amount (INR)', 'Service ID', 'Reference', 'Notes'].join(',');
        const lines = entries.map((e) =>
            [
                csvSafe(new Date(e.createdAt).toISOString()),
                csvSafe(e.ledgerMode || 'LIVE'),
                csvSafe(e.entryType),
                csvSafe(e.bucket),
                csvSafe(e.direction),
                csvSafe((Number(e.amountPaise || 0) / 100).toFixed(2)),
                csvSafe(e.serviceId || ''),
                csvSafe(e.transactionRef || ''),
                csvSafe(e.notes || ''),
            ].join(',')
        );

        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="provider-ledger-${ledgerMode.toLowerCase()}-${providerId}.csv"`);
        res.send([header, ...lines].join('\n'));
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
};

export const listAdminSettlementOrders = async (req, res) => {
    try {
        const { page, limit, skip } = sanitizePagination(req.query);
        const statusFilter = String(req.query.status || '').toUpperCase();
        const ledgerMode = 'LIVE';
        const includeDeleted = String(req.query.includeDeleted || '').toLowerCase() === 'true';
        const query = {
            ...ledgerModeFilter(ledgerMode),
            ...(includeDeleted ? {} : { isDeleted: { $ne: true } }),
        };
        if (statusFilter === 'PENDING_VERIFICATION') {
            query.status = { $in: ['CREATED', 'PENDING'] };
            query.utrStatus = 'PENDING_VERIFICATION';
            query.utrNumber = { $type: 'string', $gt: '' };
        } else if (['CREATED', 'PENDING', 'PAID', 'FAILED', 'CANCELLED', 'EXPIRED'].includes(statusFilter)) {
            query.status = statusFilter;
        }
        const [items, total, pendingVerificationCount] = await Promise.all([
            ProviderSettlement.find(query)
                .populate('providerId', 'name fullName email phone')
                .sort({ createdAt: -1 })
                .skip(skip)
                .limit(limit)
                .lean(),
            ProviderSettlement.countDocuments(query),
            ProviderSettlement.countDocuments({
                ...ledgerModeFilter(ledgerMode),
                isDeleted: { $ne: true },
                status: { $in: ['CREATED', 'PENDING'] },
                utrStatus: 'PENDING_VERIFICATION',
                utrNumber: { $type: 'string', $gt: '' },
            }),
        ]);
        res.json({
            ledgerMode,
            pendingVerificationCount,
            settlements: items,
            pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
        });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
};

export const reconcileAdminFinanceLedger = async (req, res) => {
    try {
        const mode = String(req.body?.mode || req.query?.mode || 'ALL').toUpperCase();
        const targetProviderId = String(req.body?.providerId || '').trim();
        const result = targetProviderId && isValidObjectId(targetProviderId)
            ? {
                  providersChecked: 1,
                  ...(await reconcileProviderFinanceLedger(targetProviderId, { ledgerMode: mode })),
                  orphans: await reconcileOrphanedBookingTransactions(),
              }
            : await reconcileAllProvidersFinanceLedger({ ledgerMode: mode });

        await recordBillingAudit({
            action: 'LEDGER_RECONCILED',
            entityType: 'LEDGER',
            entityId: targetProviderId || 'ALL_PROVIDERS',
            actorId: req.user._id,
            actorRole: req.user.role,
            reason: `Reconciled missing ledger entries (${mode})`,
            after: result,
        });

        res.json({ reconciled: true, ...result });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
};

export const reconcileAdminSettlement = async (req, res) => {
    try {
        if (!isValidObjectId(req.params.id)) {
            return res.status(400).json({ message: 'Invalid settlement ID.' });
        }
        const settlement = await ProviderSettlement.findById(req.params.id);
        if (!settlement) return res.status(404).json({ message: 'Settlement order not found.' });

        const reference = String(req.body?.paymentReference || '').trim();
        if (!reference) {
            return sendValidationError(res, { paymentReference: 'Provide a verified bank/gateway reference ID.' });
        }

        const result = await verifyAndFinalizeSettlement({
            settlementId: settlement._id,
            gatewayOrderId: settlement.gatewayOrderId,
            gatewayPaymentId: reference,
            actorId: req.user._id,
            io: req.io,
        });

        await recordBillingAudit({
            action: 'SETTLEMENT_MANUAL_RECONCILED',
            entityType: 'PROVIDER_SETTLEMENT',
            entityId: String(settlement._id),
            actorId: req.user._id,
            actorRole: req.user.role,
            reason: String(req.body?.reason || `Manual reconciliation: ${reference}`),
        });

        res.json(result);
    } catch (err) {
        res.status(err.statusCode || 500).json({ message: err.message, code: err.code });
    }
};

export const createAdminLedgerAdjustment = async (req, res) => {
    try {
        const { providerId } = req.params;
        if (!isValidObjectId(providerId)) {
            return res.status(400).json({ message: 'Invalid provider ID.' });
        }
        const bucket = String(req.body?.bucket || 'COMPANY_DUES');
        const direction = String(req.body?.direction || 'CREDIT');
        const amountPaise =
            req.body?.amountPaise !== undefined
                ? Math.round(Number(req.body.amountPaise))
                : Math.round(Number(req.body?.amountInr || 0) * 100);
        const reason = String(req.body?.reason || '').trim();

        const errs = {};
        if (!['COMPANY_DUES', 'ONLINE_PAYOUT', 'NET_EARNINGS', 'CASH_COLLECTED', 'SETTLEMENT_PAID'].includes(bucket)) {
            errs.bucket = 'Select a valid ledger bucket.';
        }
        if (!['CREDIT', 'DEBIT'].includes(direction)) {
            errs.direction = 'Direction must be CREDIT or DEBIT.';
        }
        if (!Number.isFinite(amountPaise) || amountPaise <= 0 || amountPaise > 100000000) {
            errs.amountInr = 'Adjustment amount must be greater than ₹0.';
        }
        if (reason.length < 5) {
            errs.reason = 'Provide a clear audit reason (minimum 5 characters).';
        }
        if (Object.keys(errs).length > 0) return sendValidationError(res, errs);

        const eventId = `admin-adj:${providerId}:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`;
        const entry = await ProviderLedgerEntry.create({
            eventId,
            providerId,
            entryType: 'ADMIN_ADJUSTMENT',
            bucket,
            direction,
            amountPaise,
            notes: reason,
            createdBy: req.user._id,
        });

        await recordBillingAudit({
            action: 'ADMIN_LEDGER_ADJUSTMENT',
            entityType: 'LEDGER',
            entityId: String(entry._id),
            actorId: req.user._id,
            actorRole: req.user.role,
            reason,
            after: entry.toObject(),
        });

        const summary = await getProviderFinancialSummary(providerId);
        if (req.io) {
            req.io.to(String(providerId)).emit('settlementUpdated', {
                providerId: String(providerId),
                outstandingDuePaise: summary.outstandingDuePaise,
                isBlocked: summary.restriction.isBlocked,
            });
        }

        res.status(201).json({ entry, summary });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
};

export const sendAdminSettlementReminder = async (req, res) => {
    try {
        const { providerId } = req.params;
        if (!isValidObjectId(providerId)) {
            return res.status(400).json({ message: 'Invalid provider ID.' });
        }
        const summary = await getProviderFinancialSummary(providerId);
        await dispatchNotification({
            io: req.io,
            recipientId: providerId,
            senderId: req.user._id,
            appType: 'PROVIDER',
            type: 'payment_pending',
            title: 'Settlement reminder',
            message: `Your outstanding dues are ₹${(summary.outstandingDuePaise / 100).toFixed(2)}. Pay now to keep accepting new bookings.`,
            pushTitle: 'SkillNear Settlement Reminder',
            pushBody: 'Open Payments in SkillNear Provider to clear your outstanding dues.',
            link: '/provider-app/earnings?section=settlement',
            eventId: `settlement-reminder-${providerId}-${Date.now()}`,
            relatedEntityId: String(providerId),
            relatedEntityType: 'settlement',
        });

        await recordBillingAudit({
            action: 'SETTLEMENT_REMINDER_SENT',
            entityType: 'REMINDER',
            entityId: String(providerId),
            actorId: req.user._id,
            actorRole: req.user.role,
            metadata: { outstandingDuePaise: summary.outstandingDuePaise },
        });

        res.json({ sent: true, outstandingDuePaise: summary.outstandingDuePaise });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
};

export const createAdminBookingRefund = async (req, res) => {
    try {
        const { bookingId } = req.params;
        if (!isValidObjectId(bookingId)) {
            return res.status(400).json({ message: 'Invalid booking ID.' });
        }
        const booking = await Booking.findById(bookingId);
        if (!booking) return res.status(404).json({ message: 'Booking not found.' });

        const refundPaise =
            req.body?.amountPaise !== undefined
                ? Math.round(Number(req.body.amountPaise))
                : Math.round(Number(req.body?.amountInr || 0) * 100);
        const maxRefundable = Math.max(
            0,
            Math.round(Number(booking.totalPricePaise || Number(booking.totalPrice || 0) * 100)) -
                Math.round(Number(booking.refundedPaise || 0))
        );
        const reason = String(req.body?.reason || '').trim();
        if (!Number.isFinite(refundPaise) || refundPaise <= 0 || refundPaise > maxRefundable) {
            return sendValidationError(res, {
                amountInr: `Refund must be between ₹0.01 and ₹${(maxRefundable / 100).toFixed(2)}.`,
            });
        }
        if (reason.length < 5) {
            return sendValidationError(res, { reason: 'Provide a refund reason (minimum 5 characters).' });
        }

        const entries = await recordRefundLedgerAdjustment({
            booking,
            refundAmountPaise: refundPaise,
            reason,
            actorId: req.user._id,
        });

        res.status(201).json({ refundedPaise: refundPaise, entries });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
};

export const listAdminBillingTransactions = async (req, res) => {
    try {
        const { page, limit, skip } = sanitizePagination(req.query);
        const bucket = String(req.query.bucket || '').trim().toUpperCase();
        const search = String(req.query.search || '').trim();
        const paymentMethod = String(req.query.paymentMethod || 'ALL').trim().toUpperCase();
        const startDate = String(req.query.startDate || '').trim();
        const endDate = String(req.query.endDate || '').trim();
        const ledgerMode = 'LIVE';
        const includeDeleted = String(req.query.includeDeleted || '').toLowerCase() === 'true';
        const query = {
            ...ledgerModeFilter(ledgerMode),
            ...buildLedgerDateFilter({ startDate, endDate }),
        };
        if (!includeDeleted) {
            query.hiddenFromActive = { $ne: true };
        }
        if (['CASH_COLLECTED', 'ONLINE_COLLECTED', 'NET_EARNINGS', 'COMPANY_DUES', 'ONLINE_PAYOUT', 'SETTLEMENT_PAID', 'WITHDRAWALS_PAID'].includes(bucket)) {
            query.bucket = bucket;
        }
        if (paymentMethod === 'CASH') {
            query.entryType = { $in: ['BOOKING_CASH_COLLECTED', 'COMPANY_DUE_ACCRUED'] };
        } else if (paymentMethod === 'ONLINE') {
            query.entryType = { $in: ['BOOKING_ONLINE_COLLECTED', 'COMPANY_DUE_OFFSET_ONLINE', 'ONLINE_PAYOUT_CREDITED'] };
        } else if (paymentMethod === 'SETTLEMENT') {
            query.entryType = 'SETTLEMENT_PAYMENT_VERIFIED';
        } else if (paymentMethod === 'WITHDRAWAL') {
            query.entryType = { $in: ['WITHDRAWAL_RESERVED', 'WITHDRAWAL_PAID', 'WITHDRAWAL_REVERSED'] };
        }
        if (search) {
            const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            const orClauses = [
                { serviceId: new RegExp(escaped, 'i') },
                { transactionRef: new RegExp(escaped, 'i') },
                { gatewayOrderId: new RegExp(escaped, 'i') },
                { gatewayPaymentId: new RegExp(escaped, 'i') },
                { eventId: new RegExp(escaped, 'i') },
                ...(/^WD-[a-f0-9]{24}$/i.test(search) ? [{ withdrawalId: search.slice(3) }] : []),
            ];
            if (isValidObjectId(search)) {
                orClauses.push({ bookingId: search }, { providerId: search });
            }
            query.$and = [...(query.$and || []), { $or: orClauses }];
        }
        const [rawEntries, total] = await Promise.all([
            ProviderLedgerEntry.find(query)
                .populate('providerId', 'name fullName email')
                .sort({ createdAt: -1 })
                .skip(skip)
                .limit(limit)
                .lean(),
            ProviderLedgerEntry.countDocuments(query),
        ]);
        const withdrawalIds = [...new Set(rawEntries.map(e => e.withdrawalId && String(e.withdrawalId)).filter(Boolean))];
        const linkedWithdrawals = withdrawalIds.length ? await Withdrawal.find({ _id: { $in: withdrawalIds } }).select('_id referenceId').lean() : [];
        const withdrawalReferences = new Map(linkedWithdrawals.map(w => [String(w._id), w.referenceId || '']));
        const entries = rawEntries.map((e) => {
            let method = 'System';
            if (['BOOKING_CASH_COLLECTED', 'COMPANY_DUE_ACCRUED'].includes(e.entryType)) method = 'Cash';
            else if (['BOOKING_ONLINE_COLLECTED', 'COMPANY_DUE_OFFSET_ONLINE', 'ONLINE_PAYOUT_CREDITED'].includes(e.entryType)) method = 'Online';
            else if (e.entryType === 'SETTLEMENT_PAYMENT_VERIFIED') method = 'Settlement';
            else if (['WITHDRAWAL_RESERVED', 'WITHDRAWAL_PAID', 'WITHDRAWAL_REVERSED'].includes(e.entryType)) method = 'Withdrawal';
            else if (e.entryType === 'REFUND_ADJUSTMENT') method = 'Refund';
            const isReversal = Boolean(
                e.metadata?.bookingDeleteReversalOf ||
                    e.metadata?.archiveReversalOf ||
                    e.metadata?.txDeleteReversalOf
            );
            return {
                ...e,
                withdrawalReference: withdrawalReferences.get(String(e.withdrawalId || '')) || '',
                method,
                source: e.metadata?.source || (e.ledgerMode === 'TEST' ? 'DEMO_SIMULATED' : 'LIVE_VERIFIED'),
                status: isReversal ? 'REVERSED' : e.entryType === 'WITHDRAWAL_RESERVED' ? 'RESERVED' : 'CONFIRMED',
                isReversal,
            };
        });
        res.set('Cache-Control', 'no-store');
        res.json({
            ledgerMode,
            entries,
            pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
        });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
};

export const getAdminCustomerPayments = async (req, res) => {
    try {
        const { page, limit, skip } = sanitizePagination(req.query);
        const ledgerMode = 'LIVE';
        const search = String(req.query.search || '').trim();
        const paymentMethodFilter = String(req.query.paymentMethod || 'ALL').trim().toUpperCase();
        const statusFilter = String(req.query.status || 'ALL').trim().toLowerCase();
        const userIdFilter = String(req.query.userId || '').trim();
        const startDate = String(req.query.startDate || '').trim();
        const endDate = String(req.query.endDate || '').trim();
        const includeCancelledUnpaid = String(req.query.includeCancelled || '').toLowerCase() === 'true';

        const filter = {
            isDeleted: { $ne: true },
            ...(ledgerMode === 'TEST'
                ? { $or: [{ isDemoPayment: true }, { recordType: 'TEST' }] }
                : { isDemoPayment: { $ne: true }, recordType: { $ne: 'TEST' } }),
        };

        if (userIdFilter && isValidObjectId(userIdFilter)) {
            filter.$and = [
                ...(filter.$and || []),
                { $or: [{ user: userIdFilter }, { customerId: userIdFilter }, { provider: userIdFilter }] },
            ];
        }

        const dateRange = buildLedgerDateFilter({ startDate, endDate });
        if (dateRange.createdAt) {
            filter.createdAt = dateRange.createdAt;
        }

        if (!includeCancelledUnpaid && statusFilter === 'all') {
            filter.$and = [
                ...(filter.$and || []),
                {
                    $or: [
                        { status: { $ne: 'cancelled' } },
                        { paymentStatus: { $in: ['paid', 'failed', 'refunded'] } },
                        { demoPaymentStatus: { $in: ['paid', 'failed'] } },
                    ],
                },
            ];
        }

        const bookings = await Booking.find(filter)
            .populate('user', 'name fullName email phone avatar')
            .populate('customerId', 'name fullName email phone avatar')
            .populate('provider', 'name fullName email phone avatar role')
            .populate('service', 'title category')
            .sort({ paymentConfirmedAt: -1, completedAt: -1, createdAt: -1 })
            .lean();

        const bookingIds = bookings.map((b) => b._id);
        const [invoices, paymentRecords, refundEntries] = await Promise.all([
            bookingIds.length > 0
                ? Invoice.find({ bookingId: { $in: bookingIds }, hiddenFromActive: { $ne: true } })
                      .select('_id bookingId invoiceNumber status issuedAt totalDuePaise amountPaidPaise refundedPaise paymentStatus')
                      .lean()
                : [],
            bookingIds.length > 0
                ? BookingPaymentRecord.find({ bookingId: { $in: bookingIds } })
                      .select('bookingId paymentReference confirmationSource isSimulated ledgerMode confirmedAt confirmedBy paymentMethod amountPaise')
                      .lean()
                : [],
            bookingIds.length > 0
                ? ProviderLedgerEntry.find({
                      bookingId: { $in: bookingIds },
                      entryType: 'REFUND_ADJUSTMENT',
                      hiddenFromActive: { $ne: true },
                      ...ledgerModeFilter(ledgerMode),
                  })
                      .select('bookingId amountPaise transactionRef gatewayRefundId notes createdAt bucket direction')
                      .sort({ createdAt: -1 })
                      .lean()
                : [],
        ]);

        const invoiceMap = new Map(invoices.map((i) => [String(i.bookingId), i]));
        const recordMap = new Map(paymentRecords.map((r) => [String(r.bookingId), r]));
        const refundMap = new Map();
        for (const r of refundEntries) {
            const k = String(r.bookingId);
            const list = refundMap.get(k) || [];
            list.push(r);
            refundMap.set(k, list);
        }

        const normalizedRows = bookings.map((b) => {
            const bid = String(b._id);
            const inv = invoiceMap.get(bid) || null;
            const rec = recordMap.get(bid) || null;
            const refunds = refundMap.get(bid) || [];
            const isCash =
                b.paymentMode === 'Cash' ||
                (b.paymentMode !== 'Online' && b.paymentMethod === 'cash_on_delivery');
            const isOnline =
                b.paymentMode === 'Online' ||
                ['online', 'upi', 'card', 'netbanking', 'wallet'].includes(
                    String(b.paymentMethod || '').toLowerCase()
                );
            const methodLabel = isCash ? 'Cash' : isOnline ? 'Online' : 'Pending';
            const grossPaise = Math.max(
                0,
                Math.round(
                    Number(
                        b.billingSnapshot?.customerTotalPaise ||
                            b.totalPricePaise ||
                            Number(b.totalPrice || 0) * 100
                    )
                )
            );
            const effectiveStatus =
                ledgerMode === 'TEST'
                    ? String(b.demoPaymentStatus || (b.paymentStatus === 'refunded' ? 'refunded' : 'pending')).toLowerCase()
                    : String(b.paymentStatus || 'pending').toLowerCase();
            const refundedPaise = Math.max(
                0,
                Math.round(
                    Number(
                        b.refundedPaise ||
                            refunds.reduce((acc, r) => acc + Math.max(0, Number(r.amountPaise || 0)), 0)
                    )
                )
            );
            const paymentReference = String(
                rec?.utrNumber ||
                    rec?.paymentReference ||
                    b.utrNumber ||
                    b.paymentReference ||
                    b.demoPaymentReceiptId ||
                    b.paymentGatewayPaymentId ||
                    ''
            ).trim();
            const isSimulated = Boolean(
                rec?.isSimulated ||
                    b.isDemoPayment ||
                    b.paymentConfirmationSource === 'SIMULATED_DEV_QR_COLLECTED' ||
                    ledgerMode === 'TEST'
            );
            const source = isSimulated
                ? 'DEMO_SIMULATED'
                : effectiveStatus === 'paid' && isCash
                ? 'CASH_CONFIRMED'
                : effectiveStatus === 'paid'
                ? 'UPI_ADMIN_VERIFIED'
                : b.utrStatus === 'PENDING_VERIFICATION'
                ? 'UTR_PENDING_VERIFICATION'
                : 'PENDING';

            const breakdown = b.billingSnapshot
                ? decomposeBookingBillingBreakdown(b.billingSnapshot, {
                      grossPaise,
                      netEarningsPaise: Number(b.billingSnapshot.providerNetEarningsPaise || 0),
                      companyChargesPaise: Number(b.billingSnapshot.companyGrossSettlementDuePaise || 0),
                  })
                : null;

            const customerObj = b.user || b.customerId || null;
            const providerObj = b.provider || null;
            const alloc = ledgerMode === 'TEST' ? b.testLedgerAllocation : b.ledgerAllocation;

            return {
                _id: bid,
                bookingId: bid,
                serviceOrderId: String(b.serviceOrderId || ''),
                ledgerMode,
                bookingStatus: String(b.status || 'pending'),
                isArchived: Boolean(b.isArchived),
                serviceTitle: b.service?.title || b.serviceTitleSnapshot || 'Service',
                customer: customerObj
                    ? {
                          _id: String(customerObj._id),
                          name: customerObj.fullName || customerObj.name || 'Customer',
                          email: customerObj.email || '',
                          phone: customerObj.phone || '',
                      }
                    : null,
                provider: providerObj
                    ? {
                          _id: String(providerObj._id),
                          name: providerObj.fullName || providerObj.name || 'Provider',
                          email: providerObj.email || '',
                          phone: providerObj.phone || '',
                      }
                    : null,
                grossAmountPaise: grossPaise,
                subtotalPaise: Math.max(0, Math.round(Number(b.subtotalPaise || b.billingSnapshot?.catalogSubtotalPaise || 0))),
                discountPaise: Math.max(0, Math.round(Number(b.discountPaise || b.billingSnapshot?.discountPaise || 0))),
                taxPaise: Math.max(0, Math.round(Number(b.taxPaise || b.billingSnapshot?.customerTaxPaise || 0))),
                platformFeePaise: Math.max(0, Math.round(Number(b.platformFeePaise || b.billingSnapshot?.customerFeesPaise || 0))),
                refundedPaise,
                paymentMethod: methodLabel,
                paymentMethodRaw: String(b.paymentMethod || 'pending'),
                paymentStatus: effectiveStatus,
                paymentReference,
                upiVpa: String(b.upiVpa || ''),
                utrNumber: String(b.utrNumber || rec?.utrNumber || ''),
                utrStatus: String(b.utrStatus || ''),
                utrSubmittedAt: b.utrSubmittedAt || null,
                utrRejectionReason: String(b.utrRejectionReason || ''),
                gatewayOrderId: String(b.paymentGatewayOrderId || ''),
                gatewayPaymentId: String(b.paymentGatewayPaymentId || ''),
                confirmationSource: String(rec?.confirmationSource || b.paymentConfirmationSource || ''),
                source,
                isSimulated,
                date: b.paymentConfirmedAt || rec?.confirmedAt || b.utrSubmittedAt || b.completedAt || b.createdAt,
                createdAt: b.createdAt,
                canApproveCash: Boolean(ledgerMode === 'LIVE' && isCash && effectiveStatus === 'pending' && !b.isDemoPayment),
                canVerifyUtr: Boolean(
                    ledgerMode === 'LIVE' &&
                        effectiveStatus === 'pending' &&
                        b.utrStatus === 'PENDING_VERIFICATION' &&
                        Boolean(b.utrNumber) &&
                        !b.isDemoPayment
                ),
                canRefund: Boolean(effectiveStatus === 'paid' && refundedPaise < grossPaise && grossPaise > 0),
                invoice: inv
                    ? {
                          _id: String(inv._id),
                          invoiceNumber: inv.invoiceNumber,
                          status: inv.status,
                          issuedAt: inv.issuedAt,
                          totalDuePaise: inv.totalDuePaise,
                          amountPaidPaise: inv.amountPaidPaise,
                          refundedPaise: inv.refundedPaise,
                      }
                    : null,
                paymentRecord: rec
                    ? {
                          paymentReference: rec.paymentReference,
                          confirmationSource: rec.confirmationSource,
                          isSimulated: rec.isSimulated,
                          confirmedAt: rec.confirmedAt,
                      }
                    : null,
                allocation: alloc || null,
                breakdown,
                refundEntries: refunds.map((r) => ({
                    _id: String(r._id),
                    amountPaise: r.amountPaise,
                    transactionRef: r.transactionRef || r.gatewayRefundId || '',
                    notes: r.notes || '',
                    bucket: r.bucket,
                    direction: r.direction,
                    createdAt: r.createdAt,
                })),
            };
        });

        const pendingVerificationRows = normalizedRows.filter((r) => r.canVerifyUtr);
        const searchLower = search.toLowerCase();
        const filtered = normalizedRows.filter((row) => {
            if (paymentMethodFilter === 'CASH' && row.paymentMethod !== 'Cash') return false;
            if (paymentMethodFilter === 'ONLINE' && row.paymentMethod !== 'Online') return false;
            if (paymentMethodFilter === 'PENDING' && row.paymentMethod !== 'Pending') return false;
            if (statusFilter === 'pending_verification') {
                if (!row.canVerifyUtr) return false;
            } else if (statusFilter && statusFilter !== 'all' && row.paymentStatus !== statusFilter) {
                return false;
            }
            if (searchLower) {
                const hay = [
                    row.bookingId,
                    row.serviceOrderId,
                    row.customer?.name,
                    row.customer?.email,
                    row.provider?.name,
                    row.provider?.email,
                    row.paymentReference,
                    row.utrNumber,
                    row.gatewayOrderId,
                    row.gatewayPaymentId,
                    row.invoice?.invoiceNumber,
                    row.paymentMethod,
                    row.serviceTitle,
                ]
                    .filter(Boolean)
                    .join(' ')
                    .toLowerCase();
                if (!hay.includes(searchLower)) return false;
            }
            return true;
        });

        const summary = filtered.reduce(
            (acc, r) => {
                acc.totalCount += 1;
                acc.totalVolumePaise += r.grossAmountPaise;
                acc.refundedVolumePaise += r.refundedPaise;
                if (r.paymentStatus === 'paid') {
                    acc.paidVolumePaise += r.grossAmountPaise;
                    if (r.paymentMethod === 'Cash') acc.cashPaidPaise += r.grossAmountPaise;
                    if (r.paymentMethod === 'Online') acc.onlinePaidPaise += r.grossAmountPaise;
                } else if (r.paymentStatus === 'pending') {
                    acc.pendingVolumePaise += r.grossAmountPaise;
                }
                return acc;
            },
            {
                totalCount: 0,
                totalVolumePaise: 0,
                paidVolumePaise: 0,
                pendingVolumePaise: 0,
                pendingVerificationCount: pendingVerificationRows.length,
                pendingVerificationPaise: pendingVerificationRows.reduce(
                    (sum, r) => sum + r.grossAmountPaise,
                    0
                ),
                refundedVolumePaise: 0,
                cashPaidPaise: 0,
                onlinePaidPaise: 0,
            }
        );

        const total = filtered.length;
        const items = filtered.slice(skip, skip + limit);

        res.set('Cache-Control', 'no-store');
        res.json({
            ledgerMode,
            summary,
            payments: items,
            pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
        });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
};

export const listAdminBillingAuditLogs = async (req, res) => {
    try {
        const { page, limit, skip } = sanitizePagination(req.query);
        const entityType = String(req.query.entityType || '').trim().toUpperCase();
        const search = String(req.query.search || '').trim();
        const startDate = String(req.query.startDate || '').trim();
        const endDate = String(req.query.endDate || '').trim();

        const query = { ...buildLedgerDateFilter({ startDate, endDate }) };
        if (entityType && entityType !== 'ALL') {
            query.entityType = entityType;
        }
        if (search) {
            const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            query.$or = [
                { action: new RegExp(escaped, 'i') },
                { entityId: new RegExp(escaped, 'i') },
                { reason: new RegExp(escaped, 'i') },
                { actorRole: new RegExp(escaped, 'i') },
            ];
        }

        const [logs, total] = await Promise.all([
            BillingAuditLog.find(query)
                .populate('actorId', 'name fullName email role')
                .sort({ createdAt: -1 })
                .skip(skip)
                .limit(limit)
                .lean(),
            BillingAuditLog.countDocuments(query),
        ]);
        res.set('Cache-Control', 'no-store');
        res.json({
            logs,
            pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
        });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
};

// ─────────────────────────────────────────────────────────────────────────────
// PROVIDER: Payments, Earnings, Settlement Payments & Receipts
// ─────────────────────────────────────────────────────────────────────────────

export const getProviderFinanceSummary = async (req, res) => {
    try {
        await reconcileProviderFinanceLedger(req.user._id, { ledgerMode: 'LIVE' });
        const summary = await getProviderFinancialSummary(req.user._id, { ledgerMode: 'LIVE' });
        res.set('Cache-Control', 'no-store');
        res.json({
            ledgerMode: 'LIVE',
            isSimulatedEnvironment: false,
            summary,
            gatewayStatus: getUpiPublicStatus(),
        });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
};

export const getProviderFinanceHistory = async (req, res) => {
    try {
        const { page, limit, skip } = sanitizePagination(req.query);

        await reconcileProviderFinanceLedger(req.user._id, { ledgerMode: 'LIVE' });
        const result = await getProviderCompletedBookingHistory(req.user._id, {
            page,
            limit,
            skip,
        });
        res.set('Cache-Control', 'no-store');
        res.json({ ...result });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
};

export const previewAdminTransactionDeletion = async (req, res) => {
    try {
        const preview = await previewTransactionDeletion({
            sourceType: req.params.sourceType,
            id: req.params.id,
        });
        res.set('Cache-Control', 'no-store');
        res.json(preview);
    } catch (err) {
        res.status(err.statusCode || 500).json({
            code: err.code || 'PREVIEW_FAILED',
            message: err.message,
        });
    }
};

export const deleteAdminNonBookingTransaction = async (req, res) => {
    try {
        const result = await deleteNonBookingTransaction({
            sourceType: req.params.sourceType,
            id: req.params.id,
            actorId: req.user._id,
            actorRole: req.user.role || 'admin',
            reason: req.body?.reason || '',
            confirmationMode: req.body?.confirmationMode || '',
            externalReference: req.body?.externalReference || '',
            initiateRefund: Boolean(req.body?.initiateRefund),
            returnToBalance: Boolean(req.body?.returnToBalance),
            operationId: req.body?.operationId || '',
            io: req.io,
        });
        res.json(result);
    } catch (err) {
        res.status(err.statusCode || 500).json({
            code: err.code || 'TRANSACTION_DELETE_FAILED',
            message: err.message,
            ...(err.preview ? { preview: err.preview } : {}),
            ...(err.refundId ? { refundId: err.refundId } : {}),
        });
    }
};

export const listProviderSettlements = async (req, res) => {
    try {
        const { page, limit, skip } = sanitizePagination(req.query);
        const ledgerMode = 'LIVE'; // Provider cash clearance and payout must use real funds only.
        const query = {
            providerId: req.user._id,
            ...ledgerModeFilter(ledgerMode),
            isDeleted: { $ne: true },
        };
        const [items, total] = await Promise.all([
            ProviderSettlement.find(query)
                .select('-gatewaySignature')
                .sort({ createdAt: -1 })
                .skip(skip)
                .limit(limit)
                .lean(),
            ProviderSettlement.countDocuments(query),
        ]);
        res.set('Cache-Control', 'no-store');
        res.json({
            ledgerMode,
            isSimulatedEnvironment: ledgerMode === 'TEST',
            settlements: items,
            pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
        });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
};

export const createProviderSettlementOrder = async (req, res) => {
    try {
        const ledgerMode = 'LIVE'; // Provider cash clearance and payout must use real funds only.
        const amountPaise =
            req.body?.amountPaise !== undefined && req.body?.amountPaise !== ''
                ? Math.round(Number(req.body.amountPaise))
                : req.body?.amountInr !== undefined && req.body?.amountInr !== ''
                ? Math.round(Number(req.body.amountInr) * 100)
                : undefined;

        const result = await createSettlementOrder({
            providerId: req.user._id,
            amountPaise,
            idempotencyKey: req.body?.idempotencyKey || '',
        });

        res.status(result.reused ? 200 : 201).json({
            ledgerMode: 'LIVE',
            settlement: result.settlement,
            order: result.order || null,
            reused: result.reused,
            gatewayStatus: getUpiPublicStatus(),
        });
    } catch (err) {
        res.status(err.statusCode || 500).json({
            success: false,
            code: err.code || 'SETTLEMENT_ORDER_FAILED',
            message: err.message,
            ...(err.activeSettlement ? { activeSettlement: err.activeSettlement } : {}),
        });
    }
};

export const cancelProviderSettlementOrder = async (req, res) => {
    try {
        if (!isValidObjectId(req.params.id)) {
            return res.status(400).json({ message: 'Invalid settlement ID.' });
        }
        const result = await cancelSettlementOrder({
            providerId: req.user._id,
            settlementId: req.params.id,
            isAdmin: req.user.role === 'admin',
        });
        res.json({
            cancelled: true,
            alreadyCancelled: result.alreadyCancelled,
            settlement: result.settlement,
        });
    } catch (err) {
        res.status(err.statusCode || 500).json({
            success: false,
            code: err.code || 'SETTLEMENT_CANCEL_FAILED',
            message: err.message,
        });
    }
};

export const submitProviderSettlementUtr = async (req, res) => {
    try {
        if (!isValidObjectId(req.params.id)) {
            return res.status(400).json({ message: 'Invalid settlement ID.' });
        }
        const result = await submitSettlementUtr({
            providerId: req.user._id,
            settlementId: req.params.id,
            utrNumber: req.body?.utrNumber,
            actorId: req.user._id,
            io: req.io,
        });
        res.status(result.alreadySubmitted ? 200 : 201).json({
            submitted: true,
            alreadySubmitted: result.alreadySubmitted,
            settlement: result.settlement,
        });
    } catch (err) {
        res.status(err.statusCode || 500).json({
            success: false,
            code: err.code || 'SETTLEMENT_UTR_FAILED',
            message: err.message,
        });
    }
};

export const verifyAdminSettlementUtr = async (req, res) => {
    try {
        if (!isValidObjectId(req.params.id)) {
            return res.status(400).json({ message: 'Invalid settlement ID.' });
        }
        if (req.body?.bankReceiptConfirmed !== true) {
            return res.status(400).json({
                code: 'BANK_CONFIRMATION_REQUIRED',
                message: 'Confirm that you verified the actual bank credit and exact amount before approving.',
            });
        }
        const settlement = await ProviderSettlement.findById(req.params.id).lean();
        if (!settlement) {
            return res.status(404).json({ message: 'Settlement order not found.' });
        }
        const verifiedPaise =
            req.body?.verifiedAmountPaise !== undefined && req.body?.verifiedAmountPaise !== ''
                ? Math.round(Number(req.body.verifiedAmountPaise))
                : req.body?.verifiedAmountInr !== undefined && req.body?.verifiedAmountInr !== ''
                ? Math.round(Number(req.body.verifiedAmountInr) * 100)
                : settlement.amountPaise;

        const result = await verifyAndFinalizeSettlement({
            settlementId: settlement._id,
            gatewayOrderId: settlement.gatewayOrderId,
            gatewayPaymentId: req.body?.utrNumber || settlement.utrNumber,
            expectedAmountPaise: verifiedPaise,
            expectedCurrency: 'INR',
            actorId: req.user._id,
            io: req.io,
        });
        res.json({
            verified: true,
            alreadyPaid: result.alreadyPaid,
            settlement: result.settlement,
            summary: result.summary,
        });
    } catch (err) {
        res.status(err.statusCode || 500).json({
            success: false,
            code: err.code || 'SETTLEMENT_VERIFY_FAILED',
            message: err.message,
        });
    }
};

export const rejectAdminSettlementUtr = async (req, res) => {
    try {
        if (!isValidObjectId(req.params.id)) {
            return res.status(400).json({ message: 'Invalid settlement ID.' });
        }
        const result = await adminRejectSettlementUtr({
            settlementId: req.params.id,
            actorId: req.user._id,
            reason: req.body?.reason,
            io: req.io,
        });
        res.json(result);
    } catch (err) {
        res.status(err.statusCode || 500).json({
            success: false,
            code: err.code || 'SETTLEMENT_REJECT_FAILED',
            message: err.message,
        });
    }
};

export const verifyAdminBookingUtr = async (req, res) => {
    try {
        if (!isValidObjectId(req.params.bookingId)) {
            return res.status(400).json({ message: 'Invalid booking ID.' });
        }
        if (req.body?.bankReceiptConfirmed !== true) {
            return res.status(400).json({
                code: 'BANK_CONFIRMATION_REQUIRED',
                message: 'Confirm that you verified the actual bank credit and exact amount before approving.',
            });
        }
        const booking = await Booking.findById(req.params.bookingId).lean();
        if (!booking) return res.status(404).json({ message: 'Booking not found.' });
        const expectedPaise = getAuthoritativeBookingAmountPaise(booking);
        const verifiedPaise =
            req.body?.verifiedAmountPaise !== undefined && req.body?.verifiedAmountPaise !== ''
                ? Math.round(Number(req.body.verifiedAmountPaise))
                : req.body?.verifiedAmountInr !== undefined && req.body?.verifiedAmountInr !== ''
                ? Math.round(Number(req.body.verifiedAmountInr) * 100)
                : expectedPaise;

        const result = await finalizeBookingOnlinePayment({
            bookingId: booking._id,
            actorId: req.user._id,
            actorRole: 'admin',
            confirmationSource: 'UPI_ADMIN_VERIFIED',
            verifiedPaymentReference: req.body?.utrNumber || booking.utrNumber,
            verifiedAmountPaise: verifiedPaise,
            paymentMethod: 'upi',
            io: req.io,
        });
        res.json(result);
    } catch (err) {
        res.status(err.statusCode || 500).json({
            success: false,
            code: err.code || 'BOOKING_UTR_VERIFY_FAILED',
            message: err.message,
        });
    }
};

export const rejectAdminBookingUtr = async (req, res) => {
    try {
        if (!isValidObjectId(req.params.bookingId)) {
            return res.status(400).json({ message: 'Invalid booking ID.' });
        }
        const result = await adminRejectBookingUtrPayment({
            bookingId: req.params.bookingId,
            actorId: req.user._id,
            actorRole: 'admin',
            reason: req.body?.reason,
            io: req.io,
        });
        res.json(result);
    } catch (err) {
        res.status(err.statusCode || 500).json({
            success: false,
            code: err.code || 'BOOKING_UTR_REJECT_FAILED',
            message: err.message,
        });
    }
};

const loadAuthorizedSettlement = async (req, res) => {
    if (!isValidObjectId(req.params.id)) {
        res.status(400).json({ message: 'Invalid settlement ID.' });
        return null;
    }
    const settlement = await ProviderSettlement.findById(req.params.id)
        .select('-gatewaySignature')
        .lean();
    if (!settlement) {
        res.status(404).json({ message: 'Settlement record not found.' });
        return null;
    }
    if (
        req.user.role !== 'admin' &&
        String(settlement.providerId) !== String(req.user._id)
    ) {
        res.status(403).json({ message: 'Not authorized to access this settlement receipt.' });
        return null;
    }
    return settlement;
};

export const getSettlementReceipt = async (req, res) => {
    try {
        const settlement = await loadAuthorizedSettlement(req, res);
        if (!settlement) return;
        const providerName = await getProviderDisplayName(settlement.providerId);
        res.json({ settlement, providerName });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
};

export const downloadSettlementReceiptPdf = async (req, res) => {
    try {
        const settlement = await loadAuthorizedSettlement(req, res);
        if (!settlement) return;
        if (settlement.status !== 'PAID') {
            return res.status(409).json({ message: 'Receipt is available only after payment verification.' });
        }
        const providerName = await getProviderDisplayName(settlement.providerId);
        const buffer = generateSettlementReceiptPdf({ settlement, providerName });
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader(
            'Content-Disposition',
            `attachment; filename="receipt-${settlement.receiptNumber || settlement.settlementNumber}.pdf"`
        );
        res.send(buffer);
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
};
