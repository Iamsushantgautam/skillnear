import crypto from 'node:crypto';
import BillingRule from '../models/BillingRule.js';
import BillingRuleVersion from '../models/BillingRuleVersion.js';
import BillingAuditLog from '../models/BillingAuditLog.js';
import BillingSettings from '../models/BillingSettings.js';
import { istLocalToUtcDate } from '../utils/istTime.js';

export const RULE_TYPES = [
    'GST',
    'TAX',
    'PLATFORM_FEE',
    'COMMISSION',
    'SERVICE_CHARGE',
    'HANDLING_FEE',
    'CUSTOM_FEE',
];
export const VALUE_TYPES = ['PERCENTAGE', 'FIXED_PAISE'];
export const CALCULATION_BASES = [
    'ITEM_SUBTOTAL',
    'TAXABLE_SUBTOTAL',
    'CUSTOMER_PRE_TAX',
    'TOTAL_INCLUDING_FEES',
];
export const TAX_INCLUSIONS = ['EXCLUSIVE', 'INCLUSIVE'];
export const PAYERS = ['CUSTOMER', 'PROVIDER', 'COMPANY'];
export const RECIPIENTS = ['COMPANY', 'TAX_AUTHORITY', 'PROVIDER'];
export const REMITTED_BY = ['COMPANY', 'PROVIDER', 'NONE'];
export const SCOPE_LEVELS = ['GLOBAL', 'CATEGORY', 'SERVICE', 'LOCATION'];
export const RULE_STATUSES = ['DRAFT', 'PUBLISHED', 'INACTIVE', 'ARCHIVED'];

const SCOPE_SPECIFICITY = {
    GLOBAL: 0,
    LOCATION: 1,
    CATEGORY: 2,
    SERVICE: 3,
};

export class BillingConfigError extends Error {
    constructor(
        message = 'Billing rates are not configured in the database. Please set default Platform Commission (%) and Platform Fee & Tax (%) in Admin → Billing & Statements.'
    ) {
        super(message);
        this.name = 'BillingConfigError';
        this.code = 'BILLING_CONFIG_MISSING';
        this.statusCode = 503;
    }
}

export const isValidRateBps = (value) =>
    value !== undefined &&
    value !== null &&
    value !== '' &&
    Number.isFinite(Number(value)) &&
    Number(value) >= 0 &&
    Number(value) <= 10000;

export const assertValidBillingSettings = (settings) => {
    if (
        !settings ||
        !isValidRateBps(settings.defaultCustomerTaxBps) ||
        !isValidRateBps(settings.defaultProviderCommissionBps)
    ) {
        throw new BillingConfigError();
    }
    return {
        taxBps: Math.round(Number(settings.defaultCustomerTaxBps)),
        commBps: Math.round(Number(settings.defaultProviderCommissionBps)),
    };
};

export const formatRateLabelPct = (bps) => {
    const pct = Number(bps || 0) / 100;
    return Number.isInteger(pct) ? String(pct) : String(Number(pct.toFixed(2)));
};

export const formatFeeLineLabel = (rule) => {
    const rawName = String(rule?.name || rule?.label || 'Fee').trim();
    if (
        rule?.valueType === 'PERCENTAGE' &&
        isValidRateBps(rule?.rateBps) &&
        !rawName.includes('%')
    ) {
        return `${rawName} (${formatRateLabelPct(rule.rateBps)}%)`;
    }
    return rawName;
};

export const buildDefaultFallbackRules = (settings = null) => {
    const { taxBps, commBps } = assertValidBillingSettings(settings);

    return [
        {
            ruleKey: 'default-customer-tax',
            version: Number(settings?.version || 1),
            name: `Platform Fee & Tax (${formatRateLabelPct(taxBps)}%)`,
            type: 'TAX',
            valueType: 'PERCENTAGE',
            rateBps: taxBps,
            fixedPaise: 0,
            calculationBase: 'ITEM_SUBTOTAL',
            taxInclusion: 'EXCLUSIVE',
            payer: 'CUSTOMER',
            recipient: 'COMPANY',
            remittedBy: 'COMPANY',
            scope: { level: 'GLOBAL', categoryIds: [], serviceIds: [], cities: [], pincodes: [], bookingModes: [] },
            priority: 10,
            conflictGroup: 'default-tax',
            status: 'PUBLISHED',
        },
        {
            ruleKey: 'default-provider-commission',
            version: Number(settings?.version || 1),
            name: `Platform Commission (${formatRateLabelPct(commBps)}%)`,
            type: 'COMMISSION',
            valueType: 'PERCENTAGE',
            rateBps: commBps,
            fixedPaise: 0,
            calculationBase: 'ITEM_SUBTOTAL',
            taxInclusion: 'EXCLUSIVE',
            payer: 'PROVIDER',
            recipient: 'COMPANY',
            remittedBy: 'COMPANY',
            scope: { level: 'GLOBAL', categoryIds: [], serviceIds: [], cities: [], pincodes: [], bookingModes: [] },
            priority: 200,
            conflictGroup: 'default-commission',
            status: 'PUBLISHED',
        },
    ];
};

let cachedPublishedRules = null;
let cacheTimestamp = 0;
const CACHE_TTL_MS = 60 * 1000;

export const invalidateBillingRulesCache = () => {
    cachedPublishedRules = null;
    cacheTimestamp = 0;
};

/**
 * Keeps baseline Platform Fee & Tax and Platform Commission from BillingSettings active
 * at all times, treating published BillingRule documents as additional charges unless
 * a DB rule explicitly shares the same baseline ruleKey.
 */
export const mergeBaseAndAdditionalRules = (settings = null, dbRules = []) => {
    const baseRules = buildDefaultFallbackRules(settings);
    const activeDbRules = Array.isArray(dbRules) ? dbRules : [];
    const dbKeys = new Set(activeDbRules.map((r) => String(r?.ruleKey || '').trim()));
    const keptBaseRules = baseRules.filter((r) => !dbKeys.has(r.ruleKey));
    return [...keptBaseRules, ...activeDbRules];
};

export const getPublishedBillingRules = async ({ forceRefresh = false } = {}) => {
    const now = Date.now();
    if (!forceRefresh && cachedPublishedRules && now - cacheTimestamp < CACHE_TTL_MS) {
        return cachedPublishedRules;
    }
    const [dbRules, settings] = await Promise.all([
        BillingRule.find({ status: 'PUBLISHED' })
            .sort({ priority: 1, ruleKey: 1 })
            .lean(),
        BillingSettings.findById('global').lean(),
    ]);
    const mergedRules = mergeBaseAndAdditionalRules(settings, dbRules);
    cachedPublishedRules = mergedRules;
    cacheTimestamp = now;
    return mergedRules;
};

const normId = (v) => String(v?._id || v || '').trim();
const normLower = (v) => String(v || '').trim().toLowerCase();

const ruleMatchesContext = (rule, ctx = {}, nowDate = new Date()) => {
    if (!rule || rule.status !== 'PUBLISHED') return false;

    const effFrom = rule.effectiveFrom ? new Date(rule.effectiveFrom).getTime() : 0;
    const effTo = rule.effectiveTo ? new Date(rule.effectiveTo).getTime() : 0;
    const nowMs = nowDate.getTime();
    if (effFrom && effFrom > nowMs) return false;
    if (effTo && effTo < nowMs) return false;

    const scope = rule.scope || { level: 'GLOBAL' };
    const modes = Array.isArray(scope.bookingModes) ? scope.bookingModes : [];
    if (modes.length > 0 && ctx.bookingMode && !modes.includes(ctx.bookingMode)) {
        return false;
    }

    const level = scope.level || 'GLOBAL';
    if (level === 'GLOBAL') return true;

    if (level === 'CATEGORY') {
        const ruleCats = new Set((scope.categoryIds || []).map(normId).filter(Boolean));
        const ctxCats = [
            ...(Array.isArray(ctx.categoryIds) ? ctx.categoryIds : []),
            ctx.categoryId,
        ]
            .map(normId)
            .filter(Boolean);
        return ctxCats.some((id) => ruleCats.has(id));
    }

    if (level === 'SERVICE') {
        const ruleSrvs = new Set((scope.serviceIds || []).map(normId).filter(Boolean));
        const ctxSrvs = [
            ...(Array.isArray(ctx.serviceIds) ? ctx.serviceIds : []),
            ctx.serviceId,
        ]
            .map(normId)
            .filter(Boolean);
        return ctxSrvs.some((id) => ruleSrvs.has(id));
    }

    if (level === 'LOCATION') {
        const rulePins = new Set((scope.pincodes || []).map((p) => String(p || '').trim()).filter(Boolean));
        const ruleCities = new Set((scope.cities || []).map(normLower).filter(Boolean));
        const pin = String(ctx.pincode || '').trim();
        const city = normLower(ctx.city || '');
        if (rulePins.size > 0 && pin && rulePins.has(pin)) return true;
        if (ruleCities.size > 0 && city && ruleCities.has(city)) return true;
        return false;
    }

    return false;
};

/**
 * Resolves applicable rules deterministically.
 * Within a shared conflictGroup, the highest-specificity scope wins (SERVICE > CATEGORY > LOCATION > GLOBAL),
 * breaking ties by lowest priority and then ruleKey.
 */
export const resolveApplicableRules = (rules = [], context = {}, nowDate = new Date()) => {
    const matching = (Array.isArray(rules) ? rules : []).filter((r) =>
        ruleMatchesContext(r, context, nowDate)
    );

    const isBetterRule = (candidate, existing) => {
        const rSpec = SCOPE_SPECIFICITY[candidate.scope?.level || 'GLOBAL'] ?? 0;
        const eSpec = SCOPE_SPECIFICITY[existing.scope?.level || 'GLOBAL'] ?? 0;
        const rPrio = Number(candidate.priority ?? 100);
        const ePrio = Number(existing.priority ?? 100);
        return (
            rSpec > eSpec ||
            (rSpec === eSpec && rPrio < ePrio) ||
            (rSpec === eSpec && rPrio === ePrio && Number(candidate.version || 1) > Number(existing.version || 1))
        );
    };

    // Deduplicate identical ruleKeys so the same rule can never be applied twice
    const dedupedByKey = new Map();
    for (const rule of matching) {
        const rk = normLower(rule.ruleKey);
        if (!rk) continue;
        const existing = dedupedByKey.get(rk);
        if (!existing || isBetterRule(rule, existing)) {
            dedupedByKey.set(rk, rule);
        }
    }

    const winnersByGroup = new Map();
    const ungrouped = [];

    for (const rule of dedupedByKey.values()) {
        const group = normLower(rule.conflictGroup);
        if (!group) {
            ungrouped.push(rule);
            continue;
        }
        const existing = winnersByGroup.get(group);
        if (!existing) {
            winnersByGroup.set(group, rule);
            continue;
        }
        if (
            isBetterRule(rule, existing) ||
            (
                (SCOPE_SPECIFICITY[rule.scope?.level || 'GLOBAL'] ?? 0) ===
                    (SCOPE_SPECIFICITY[existing.scope?.level || 'GLOBAL'] ?? 0) &&
                Number(rule.priority ?? 100) === Number(existing.priority ?? 100) &&
                String(rule.ruleKey) < String(existing.ruleKey)
            )
        ) {
            winnersByGroup.set(group, rule);
        }
    }

    return [...ungrouped, ...winnersByGroup.values()].sort((a, b) => {
        const pDiff = Number(a.priority ?? 100) - Number(b.priority ?? 100);
        if (pDiff !== 0) return pDiff;
        return String(a.ruleKey || '').localeCompare(String(b.ruleKey || ''));
    });
};

const computeRulePaise = (rule, basePaise) => {
    const safeBase = Math.max(0, Math.round(Number(basePaise || 0)));
    if (rule.valueType === 'FIXED_PAISE') {
        return Math.max(0, Math.round(Number(rule.fixedPaise || 0)));
    }
    const bps = Math.max(0, Math.min(10000, Math.round(Number(rule.rateBps || 0))));
    if (rule.taxInclusion === 'INCLUSIVE' && (rule.type === 'GST' || rule.type === 'TAX')) {
        // Extract tax included inside base: base * rate / (10000 + rate)
        return Math.round((safeBase * bps) / (10000 + bps));
    }
    return Math.round((safeBase * bps) / 10000);
};

/**
 * Pure authoritative billing & settlement engine using integer paise only.
 * Never double-counts taxes/fees and cleanly distinguishes Cash vs Online settlements.
 */
export const calculateBillingQuote = (
    {
        catalogSubtotalPaise = 0,
        discountPaise = 0,
        paymentMethod = 'cash_on_delivery',
        bookingMode = 'FIXED_PRICE',
        context = {},
        nowDate = new Date(),
    },
    allRules
) => {
    if (!Array.isArray(allRules)) {
        throw new BillingConfigError(
            'Billing rules must be loaded from the database before calculating a quote.'
        );
    }
    const rawSubtotal = Math.max(0, Math.round(Number(catalogSubtotalPaise || 0)));
    const safeDiscount = Math.min(rawSubtotal, Math.max(0, Math.round(Number(discountPaise || 0))));
    const taxableSubtotal = Math.max(0, rawSubtotal - safeDiscount);

    const applicable = resolveApplicableRules(
        allRules,
        { ...context, bookingMode },
        nowDate
    );

    const isTaxType = (t) => t === 'GST' || t === 'TAX';
    const nonTaxRules = applicable.filter((r) => !isTaxType(r.type));
    const taxRules = applicable.filter((r) => isTaxType(r.type));

    const appliedRules = [];
    const customerFeeBreakdown = [];
    const providerDeductionBreakdown = [];

    let customerExclusiveFeesPaise = 0;
    let customerExclusiveTaxPaise = 0;
    let customerInclusiveTaxPaise = 0;
    let providerDeductionsPaise = 0;
    let providerTaxRemittanceDuePaise = 0;
    let companyAbsorbedPaise = 0;

    // Pass 1: Non-tax rules (platform fees, commissions, service charges, handling fees, custom fees)
    for (const rule of nonTaxRules) {
        let basePaise = taxableSubtotal;
        if (rule.calculationBase === 'ITEM_SUBTOTAL') basePaise = rawSubtotal;
        else if (rule.calculationBase === 'CUSTOMER_PRE_TAX') {
            basePaise = taxableSubtotal + customerExclusiveFeesPaise;
        } else if (rule.calculationBase === 'TOTAL_INCLUDING_FEES') {
            basePaise = taxableSubtotal + customerExclusiveFeesPaise;
        }

        const amountPaise = computeRulePaise(rule, basePaise);
        const applied = {
            ruleKey: String(rule.ruleKey),
            version: Number(rule.version || 1),
            name: String(rule.name),
            type: rule.type,
            valueType: rule.valueType,
            rateBps: Number(rule.rateBps || 0),
            fixedPaise: Number(rule.fixedPaise || 0),
            calculationBase: rule.calculationBase || 'ITEM_SUBTOTAL',
            taxInclusion: rule.taxInclusion || 'EXCLUSIVE',
            payer: rule.payer || 'CUSTOMER',
            recipient: rule.recipient || 'COMPANY',
            remittedBy: rule.remittedBy || 'COMPANY',
            amountPaise,
        };
        appliedRules.push(applied);

        if (rule.payer === 'CUSTOMER') {
            customerExclusiveFeesPaise += amountPaise;
            customerFeeBreakdown.push({
                ruleKey: applied.ruleKey,
                label: formatFeeLineLabel(applied),
                type: applied.type,
                valueType: applied.valueType,
                rateBps: applied.rateBps,
                fixedPaise: applied.fixedPaise,
                taxInclusion: applied.taxInclusion,
                amountPaise,
                priority: Number(rule.priority ?? 100),
            });
        } else if (rule.payer === 'PROVIDER') {
            providerDeductionsPaise += amountPaise;
            if (rule.recipient === 'COMPANY' || rule.remittedBy === 'COMPANY') {
                providerDeductionBreakdown.push({
                    ruleKey: applied.ruleKey,
                    ruleName: applied.name,
                    type: applied.type,
                    amountPaise,
                    payer: rule.payer,
                    recipient: rule.recipient,
                    remittedBy: rule.remittedBy,
                });
            }
        } else if (rule.payer === 'COMPANY') {
            companyAbsorbedPaise += amountPaise;
        }
    }

    // Pass 2: Tax rules (GST & other tax components)
    for (const rule of taxRules) {
        let basePaise = taxableSubtotal;
        if (rule.calculationBase === 'ITEM_SUBTOTAL') basePaise = rawSubtotal;
        else if (
            rule.calculationBase === 'CUSTOMER_PRE_TAX' ||
            rule.calculationBase === 'TOTAL_INCLUDING_FEES'
        ) {
            basePaise = taxableSubtotal + customerExclusiveFeesPaise;
        }

        const amountPaise = computeRulePaise(rule, basePaise);
        const applied = {
            ruleKey: String(rule.ruleKey),
            version: Number(rule.version || 1),
            name: String(rule.name),
            type: rule.type,
            valueType: rule.valueType,
            rateBps: Number(rule.rateBps || 0),
            fixedPaise: Number(rule.fixedPaise || 0),
            calculationBase: rule.calculationBase || 'TAXABLE_SUBTOTAL',
            taxInclusion: rule.taxInclusion || 'EXCLUSIVE',
            payer: rule.payer || 'CUSTOMER',
            recipient: rule.recipient || 'TAX_AUTHORITY',
            remittedBy: rule.remittedBy || 'COMPANY',
            amountPaise,
        };
        appliedRules.push(applied);

        if (rule.payer === 'CUSTOMER') {
            if (rule.taxInclusion === 'INCLUSIVE') {
                customerInclusiveTaxPaise += amountPaise;
            } else {
                customerExclusiveTaxPaise += amountPaise;
            }
            customerFeeBreakdown.push({
                ruleKey: applied.ruleKey,
                label: formatFeeLineLabel(applied),
                type: applied.type,
                valueType: applied.valueType,
                rateBps: applied.rateBps,
                fixedPaise: applied.fixedPaise,
                taxInclusion: applied.taxInclusion,
                amountPaise,
                priority: Number(rule.priority ?? 100),
            });
            // When customer pays tax that COMPANY must remit, cash collection puts that liability on provider until settled
            if (rule.remittedBy === 'COMPANY') {
                providerTaxRemittanceDuePaise += amountPaise;
                providerDeductionBreakdown.push({
                    ruleKey: applied.ruleKey,
                    ruleName: applied.name,
                    type: applied.type,
                    amountPaise,
                    payer: rule.payer,
                    recipient: rule.recipient,
                    remittedBy: rule.remittedBy,
                });
            }
        } else if (rule.payer === 'PROVIDER') {
            providerDeductionsPaise += amountPaise;
            if (rule.remittedBy === 'COMPANY') {
                providerTaxRemittanceDuePaise += amountPaise;
                providerDeductionBreakdown.push({
                    ruleKey: applied.ruleKey,
                    ruleName: applied.name,
                    type: applied.type,
                    amountPaise,
                    payer: rule.payer,
                    recipient: rule.recipient,
                    remittedBy: rule.remittedBy,
                });
            }
        } else if (rule.payer === 'COMPANY') {
            companyAbsorbedPaise += amountPaise;
        }
    }

    // Always display default Platform Fee & Tax first, followed by manual rules in priority order
    customerFeeBreakdown.sort((a, b) => {
        const aIsBase = a.ruleKey === 'default-customer-tax' ? 0 : 1;
        const bIsBase = b.ruleKey === 'default-customer-tax' ? 0 : 1;
        if (aIsBase !== bIsBase) return aIsBase - bIsBase;
        const pDiff = Number(a.priority ?? 100) - Number(b.priority ?? 100);
        if (pDiff !== 0) return pDiff;
        return String(a.ruleKey || '').localeCompare(String(b.ruleKey || ''));
    });

    const customerTotalPaise = taxableSubtotal + customerExclusiveFeesPaise + customerExclusiveTaxPaise;
    const totalCustomerTaxPaise = customerExclusiveTaxPaise + customerInclusiveTaxPaise;

    // Provider net earnings = service value earned (taxableSubtotal minus provider-borne deductions & inclusive tax remitted by company)
    const providerInclusiveTaxDeductedPaise = taxRules
        .filter((r) => r.payer === 'CUSTOMER' && r.taxInclusion === 'INCLUSIVE' && r.remittedBy === 'COMPANY')
        .reduce((acc, r) => {
            const match = appliedRules.find((a) => a.ruleKey === String(r.ruleKey));
            return acc + (match ? match.amountPaise : 0);
        }, 0);

    const providerNetEarningsPaise = Math.max(
        0,
        taxableSubtotal - providerDeductionsPaise - providerInclusiveTaxDeductedPaise
    );

    // Total charges company expects from this booking (all COMPANY-recipient or COMPANY-remitted obligations from customer/provider)
    const companyGrossSettlementDuePaise = providerDeductionBreakdown.reduce(
        (sum, item) => sum + item.amountPaise,
        0
    );

    const isCash =
        paymentMethod === 'cash_on_delivery' ||
        String(paymentMethod).toLowerCase() === 'cash';

    // Cash: provider holds customer cash and owes company settlement due.
    // Online: platform holds customer payment, retains company due, credits net earnings to online payout balance.
    const providerOwesCompanyPaise = isCash ? companyGrossSettlementDuePaise : 0;
    const companyRetainedFromOnlinePaise = isCash ? 0 : companyGrossSettlementDuePaise;
    const onlinePayoutCreditPaise = isCash ? 0 : providerNetEarningsPaise;

    const ruleVersionHash = crypto
        .createHash('sha256')
        .update(JSON.stringify(appliedRules.map((r) => `${r.ruleKey}@v${r.version}:${r.amountPaise}`)))
        .digest('hex')
        .slice(0, 16);

    return {
        ruleVersionHash,
        catalogSubtotalPaise: rawSubtotal,
        discountPaise: safeDiscount,
        taxableSubtotalPaise: taxableSubtotal,
        customerFeesPaise: customerExclusiveFeesPaise,
        customerTaxPaise: totalCustomerTaxPaise,
        customerExclusiveTaxPaise,
        customerInclusiveTaxPaise,
        customerTotalPaise,
        providerDeductionsPaise,
        providerTaxRemittanceDuePaise,
        providerNetEarningsPaise,
        companyAbsorbedPaise,
        companyGrossSettlementDuePaise,
        companyRetainedFromOnlinePaise,
        providerOwesCompanyPaise,
        onlinePayoutCreditPaise,
        capturedPaymentMethod: isCash ? 'cash_on_delivery' : 'online',
        appliedRules,
        customerFeeBreakdown,
        providerDeductionBreakdown,
        // Effective customer tax rate for backward-compatible Booking.taxRate
        effectiveTaxRate:
            taxableSubtotal > 0
                ? Math.round(((customerExclusiveFeesPaise + customerExclusiveTaxPaise) / taxableSubtotal) * 10000) / 10000
                : 0,
    };
};

export const validateBillingRuleInput = (body = {}, { partial = false } = {}) => {
    const errors = {};
    const data = {};

    if (!partial || body.ruleKey !== undefined) {
        const key = String(body.ruleKey || '')
            .trim()
            .toLowerCase()
            .replace(/[^a-z0-9-_]/g, '-')
            .replace(/-+/g, '-')
            .replace(/^-|-$/g, '');
        if (key.length < 2 || key.length > 60) {
            errors.ruleKey = 'Rule key must be 2–60 lowercase letters, numbers, or hyphens.';
        } else {
            data.ruleKey = key;
        }
    }

    if (!partial || body.name !== undefined) {
        const name = String(body.name || '').trim();
        if (name.length < 2 || name.length > 100) {
            errors.name = 'Rule name must be between 2 and 100 characters.';
        } else {
            data.name = name;
        }
    }

    if (body.description !== undefined) {
        data.description = String(body.description || '').trim().slice(0, 300);
    }

    if (!partial || body.type !== undefined) {
        if (!RULE_TYPES.includes(body.type)) {
            errors.type = `Rule type must be one of: ${RULE_TYPES.join(', ')}.`;
        } else {
            data.type = body.type;
        }
    }

    if (!partial || body.valueType !== undefined) {
        if (!VALUE_TYPES.includes(body.valueType)) {
            errors.valueType = 'Value type must be PERCENTAGE or FIXED_PAISE.';
        } else {
            data.valueType = body.valueType;
        }
    }

    const effValueType = data.valueType || body.valueType;
    if (effValueType === 'PERCENTAGE' || body.rateBps !== undefined || body.ratePercent !== undefined) {
        const rawBps =
            body.rateBps !== undefined
                ? Number(body.rateBps)
                : body.ratePercent !== undefined
                ? Math.round(Number(body.ratePercent) * 100)
                : NaN;
        if (effValueType === 'PERCENTAGE') {
            if (!Number.isInteger(rawBps) || rawBps < 0 || rawBps > 10000) {
                errors.ratePercent = 'Percentage rate must be between 0% and 100% (up to 2 decimal places).';
            } else {
                data.rateBps = rawBps;
                data.fixedPaise = 0;
            }
        }
    }

    if (effValueType === 'FIXED_PAISE' || body.fixedPaise !== undefined || body.fixedInr !== undefined) {
        const rawPaise =
            body.fixedPaise !== undefined
                ? Math.round(Number(body.fixedPaise))
                : body.fixedInr !== undefined
                ? Math.round(Number(body.fixedInr) * 100)
                : NaN;
        if (effValueType === 'FIXED_PAISE') {
            if (!Number.isFinite(rawPaise) || rawPaise < 0 || rawPaise > 100000000) {
                errors.fixedInr = 'Fixed INR amount must be between ₹0 and ₹10,00,000.';
            } else {
                data.fixedPaise = rawPaise;
                data.rateBps = 0;
            }
        }
    }

    if (body.calculationBase !== undefined) {
        if (!CALCULATION_BASES.includes(body.calculationBase)) {
            errors.calculationBase = 'Select a valid calculation base.';
        } else data.calculationBase = body.calculationBase;
    }

    if (body.taxInclusion !== undefined) {
        if (!TAX_INCLUSIONS.includes(body.taxInclusion)) {
            errors.taxInclusion = 'Tax inclusion must be EXCLUSIVE or INCLUSIVE.';
        } else data.taxInclusion = body.taxInclusion;
    }

    if (body.payer !== undefined) {
        if (!PAYERS.includes(body.payer)) {
            errors.payer = 'Payer must be CUSTOMER, PROVIDER, or COMPANY.';
        } else data.payer = body.payer;
    }

    if (body.recipient !== undefined) {
        if (!RECIPIENTS.includes(body.recipient)) {
            errors.recipient = 'Recipient must be COMPANY, TAX_AUTHORITY, or PROVIDER.';
        } else data.recipient = body.recipient;
    }

    if (body.remittedBy !== undefined) {
        if (!REMITTED_BY.includes(body.remittedBy)) {
            errors.remittedBy = 'Remitted by must be COMPANY, PROVIDER, or NONE.';
        } else data.remittedBy = body.remittedBy;
    }

    if (body.priority !== undefined) {
        const p = Math.trunc(Number(body.priority));
        if (!Number.isFinite(p) || p < 0 || p > 1000) {
            errors.priority = 'Priority must be an integer between 0 and 1000.';
        } else data.priority = p;
    }

    if (body.conflictGroup !== undefined) {
        data.conflictGroup = String(body.conflictGroup || '')
            .trim()
            .toLowerCase()
            .replace(/[^a-z0-9-_]/g, '-')
            .slice(0, 60);
    }

    if (body.effectiveFrom !== undefined && body.effectiveFrom !== '') {
        const raw = String(body.effectiveFrom).trim();
        const d = /^\d{4}-\d{2}-\d{2}$/.test(raw)
            ? istLocalToUtcDate(raw, 0, 0, 0, 0)
            : new Date(raw);
        if (!d || Number.isNaN(d.getTime())) errors.effectiveFrom = 'Invalid effective start date.';
        else data.effectiveFrom = d;
    }

    if (body.effectiveTo !== undefined) {
        if (!body.effectiveTo) data.effectiveTo = null;
        else {
            const raw = String(body.effectiveTo).trim();
            const d = /^\d{4}-\d{2}-\d{2}$/.test(raw)
                ? istLocalToUtcDate(raw, 23, 59, 59, 999)
                : new Date(raw);
            if (!d || Number.isNaN(d.getTime())) errors.effectiveTo = 'Invalid effective end date.';
            else data.effectiveTo = d;
        }
    }

    if (body.scope !== undefined && typeof body.scope === 'object') {
        const level = body.scope.level || 'GLOBAL';
        if (!SCOPE_LEVELS.includes(level)) {
            errors.scope = 'Scope level must be GLOBAL, CATEGORY, SERVICE, or LOCATION.';
        } else {
            const isOid = (v) => /^[a-f0-9]{24}$/i.test(String(v || '').trim());
            data.scope = {
                level,
                categoryIds: Array.isArray(body.scope.categoryIds)
                    ? body.scope.categoryIds.map(String).filter(isOid)
                    : [],
                serviceIds: Array.isArray(body.scope.serviceIds)
                    ? body.scope.serviceIds.map(String).filter(isOid)
                    : [],
                cities: Array.isArray(body.scope.cities)
                    ? body.scope.cities.map((c) => String(c || '').trim()).filter(Boolean).slice(0, 50)
                    : [],
                pincodes: Array.isArray(body.scope.pincodes)
                    ? body.scope.pincodes.map((p) => String(p || '').trim()).filter((p) => /^\d{6}$/.test(p)).slice(0, 200)
                    : [],
                bookingModes: Array.isArray(body.scope.bookingModes)
                    ? body.scope.bookingModes.filter((m) => ['FIXED_PRICE', 'HOURLY_PROVIDER'].includes(m))
                    : [],
            };
        }
    }

    return {
        data,
        errors,
        isValid: Object.keys(errors).length === 0,
    };
};

export const recordBillingRuleVersion = async ({ rule, action, actorId, reason = '' }) => {
    const snapshot = typeof rule.toObject === 'function' ? rule.toObject() : { ...rule };
    return BillingRuleVersion.create({
        ruleId: rule._id,
        ruleKey: rule.ruleKey,
        version: rule.version || 1,
        action,
        snapshot,
        changedBy: actorId || null,
        reason: String(reason || '').slice(0, 300),
    });
};

export const recordBillingAudit = async ({
    action,
    entityType,
    entityId = '',
    actorId = null,
    actorRole = 'admin',
    reason = '',
    before = null,
    after = null,
    metadata = null,
}) => {
    try {
        return await BillingAuditLog.create({
            action,
            entityType,
            entityId: String(entityId || ''),
            actorId: actorId || null,
            actorRole,
            reason: String(reason || '').slice(0, 500),
            before,
            after,
            metadata,
        });
    } catch (err) {
        console.error('Billing audit log write error:', err.message);
        return null;
    }
};

export const seedDefaultBillingRulesIfEmpty = async (actorId = null) => {
    const count = await BillingRule.countDocuments();
    if (count > 0) return { seeded: false, count };
    const settings = await BillingSettings.findById('global').lean();
    const baseRules = buildDefaultFallbackRules(settings);
    const created = await BillingRule.insertMany(
        baseRules.map((r) => ({
            ...r,
            publishedAt: new Date(),
            publishedBy: actorId || null,
            updatedBy: actorId || null,
        }))
    );
    for (const rule of created) {
        await recordBillingRuleVersion({ rule, action: 'PUBLISHED', actorId, reason: 'Initial baseline migration' });
    }
    invalidateBillingRulesCache();
    return { seeded: true, count: created.length };
};
