import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
    calculateBillingQuote,
    resolveApplicableRules,
    validateBillingRuleInput,
    buildDefaultFallbackRules,
    mergeBaseAndAdditionalRules,
    BillingConfigError,
} from '../services/billingEngineService.js';

const BASE_TEST_RULES = buildDefaultFallbackRules({
    version: 1,
    defaultCustomerTaxBps: 500,
    defaultProviderCommissionBps: 1000,
});
import { aggregateLedgerEntries } from '../services/settlementLedgerService.js';
import {
    computeHmacSha256Hex,
    verifyRazorpayPaymentSignature,
    verifyRazorpayWebhookSignature,
} from '../services/paymentGatewayService.js';
import {
    serializeBooking,
    serializeBookingForProviderRequest,
    extractCustomerFeeBreakdown,
} from '../utils/bookingSerializer.js';
import { buildInvoiceSnapshotFromBooking } from '../services/invoiceService.js';
import { generateSettlementReceiptPdf } from '../utils/settlementReceiptPdf.js';

const ILLUSTRATIVE_RULES = [
    {
        ruleKey: 'gst-10-remit',
        version: 1,
        name: 'GST Allocated (10%)',
        type: 'GST',
        valueType: 'PERCENTAGE',
        rateBps: 1000,
        fixedPaise: 0,
        calculationBase: 'TAXABLE_SUBTOTAL',
        taxInclusion: 'INCLUSIVE',
        payer: 'CUSTOMER',
        recipient: 'TAX_AUTHORITY',
        remittedBy: 'COMPANY',
        scope: { level: 'GLOBAL', categoryIds: [], serviceIds: [], cities: [], pincodes: [], bookingModes: [] },
        priority: 100,
        conflictGroup: 'gst',
        status: 'PUBLISHED',
    },
    {
        ruleKey: 'platform-fee-40',
        version: 1,
        name: 'Platform Fee',
        type: 'PLATFORM_FEE',
        valueType: 'FIXED_PAISE',
        rateBps: 0,
        fixedPaise: 4000,
        calculationBase: 'ITEM_SUBTOTAL',
        taxInclusion: 'EXCLUSIVE',
        payer: 'PROVIDER',
        recipient: 'COMPANY',
        remittedBy: 'COMPANY',
        scope: { level: 'GLOBAL', categoryIds: [], serviceIds: [], cities: [], pincodes: [], bookingModes: [] },
        priority: 20,
        conflictGroup: '',
        status: 'PUBLISHED',
    },
    {
        ruleKey: 'handling-fee-10',
        version: 1,
        name: 'Handling Fee',
        type: 'HANDLING_FEE',
        valueType: 'FIXED_PAISE',
        rateBps: 0,
        fixedPaise: 1000,
        calculationBase: 'ITEM_SUBTOTAL',
        taxInclusion: 'EXCLUSIVE',
        payer: 'PROVIDER',
        recipient: 'COMPANY',
        remittedBy: 'COMPANY',
        scope: { level: 'GLOBAL', categoryIds: [], serviceIds: [], cities: [], pincodes: [], bookingModes: [] },
        priority: 30,
        conflictGroup: '',
        status: 'PUBLISHED',
    },
];

test('billing engine: exclusive & inclusive multi-fee rules with zero double-counting', () => {
    const exclusiveRules = [
        {
            ruleKey: 'gst-10-excl',
            version: 1,
            name: 'GST (10%)',
            type: 'GST',
            valueType: 'PERCENTAGE',
            rateBps: 1000,
            calculationBase: 'TAXABLE_SUBTOTAL',
            taxInclusion: 'EXCLUSIVE',
            payer: 'CUSTOMER',
            recipient: 'TAX_AUTHORITY',
            remittedBy: 'COMPANY',
            scope: { level: 'GLOBAL' },
            priority: 100,
            conflictGroup: 'gst-slot',
            status: 'PUBLISHED',
        },
        {
            ruleKey: 'svc-fee-15',
            version: 1,
            name: 'Service Charge',
            type: 'SERVICE_CHARGE',
            valueType: 'FIXED_PAISE',
            fixedPaise: 1500,
            calculationBase: 'ITEM_SUBTOTAL',
            payer: 'CUSTOMER',
            recipient: 'COMPANY',
            remittedBy: 'COMPANY',
            scope: { level: 'GLOBAL' },
            priority: 20,
            status: 'PUBLISHED',
        },
        {
            ruleKey: 'prov-comm-10',
            version: 1,
            name: 'Platform Commission',
            type: 'COMMISSION',
            valueType: 'PERCENTAGE',
            rateBps: 1000,
            calculationBase: 'ITEM_SUBTOTAL',
            payer: 'PROVIDER',
            recipient: 'COMPANY',
            remittedBy: 'COMPANY',
            scope: { level: 'GLOBAL' },
            priority: 50,
            status: 'PUBLISHED',
        },
    ];

    const cashQuote = calculateBillingQuote(
        { catalogSubtotalPaise: 50000, discountPaise: 0, paymentMethod: 'cash_on_delivery' },
        exclusiveRules
    );
    // Customer pays 500 + 15 fee + 50 GST = 565
    assert.equal(cashQuote.customerTotalPaise, 56500);
    // Provider owes: 50 commission + 50 GST (remitted by company) = 100; Wait — plus 15 customer service fee collected by provider!
    assert.equal(cashQuote.providerNetEarningsPaise, 45000);
    assert.equal(cashQuote.providerOwesCompanyPaise, 10000);
    assert.equal(cashQuote.onlinePayoutCreditPaise, 0);

    const onlineQuote = calculateBillingQuote(
        { catalogSubtotalPaise: 50000, discountPaise: 0, paymentMethod: 'online' },
        exclusiveRules
    );
    assert.equal(onlineQuote.customerTotalPaise, 56500);
    assert.equal(onlineQuote.providerNetEarningsPaise, 45000);
    // Online booking: platform already retained charges -> ZERO dues owed by provider
    assert.equal(onlineQuote.providerOwesCompanyPaise, 0);
    assert.equal(onlineQuote.companyRetainedFromOnlinePaise, 10000);
    assert.equal(onlineQuote.onlinePayoutCreditPaise, 45000);

    // Inclusive rule test
    const inclusiveQuote = calculateBillingQuote(
        { catalogSubtotalPaise: 55000, discountPaise: 0, paymentMethod: 'cash_on_delivery' },
        ILLUSTRATIVE_RULES
    );
    assert.equal(inclusiveQuote.customerTotalPaise, 55000);
    assert.equal(inclusiveQuote.customerInclusiveTaxPaise, 5000); // 550 * 10/110 = 50
    assert.equal(inclusiveQuote.providerDeductionsPaise, 5000); // 40 platform + 10 handling
    assert.equal(inclusiveQuote.providerNetEarningsPaise, 45000); // 550 - 50 GST - 50 fees
    assert.equal(inclusiveQuote.providerOwesCompanyPaise, 10000); // 50 GST + 40 + 10
});

test('billing engine: scope specificity overrides broader conflictGroup deterministically', () => {
    const rules = [
        {
            ruleKey: 'gst-global',
            version: 1,
            name: 'Global GST 18%',
            type: 'GST',
            valueType: 'PERCENTAGE',
            rateBps: 1800,
            scope: { level: 'GLOBAL' },
            conflictGroup: 'gst-rate',
            priority: 100,
            status: 'PUBLISHED',
        },
        {
            ruleKey: 'gst-category-plumber',
            version: 2,
            name: 'Plumber GST 12%',
            type: 'GST',
            valueType: 'PERCENTAGE',
            rateBps: 1200,
            scope: { level: 'CATEGORY', categoryIds: ['660000000000000000000001'] },
            conflictGroup: 'gst-rate',
            priority: 100,
            status: 'PUBLISHED',
        },
        {
            ruleKey: 'gst-inactive',
            version: 1,
            name: 'Inactive GST 5%',
            type: 'GST',
            valueType: 'PERCENTAGE',
            rateBps: 500,
            scope: { level: 'SERVICE', serviceIds: ['660000000000000000000099'] },
            conflictGroup: 'gst-rate',
            priority: 1,
            status: 'INACTIVE',
        },
    ];

    const resolved = resolveApplicableRules(rules, {
        categoryId: '660000000000000000000001',
        serviceId: '660000000000000000000099',
    });
    assert.equal(resolved.length, 1);
    assert.equal(resolved[0].ruleKey, 'gst-category-plumber');
});

test('billing engine: validates rule payloads strictly and rejects invalid rates/scopes', () => {
    const bad = validateBillingRuleInput({
        ruleKey: 'a',
        name: 'X',
        type: 'BOGUS',
        valueType: 'PERCENTAGE',
        ratePercent: 150,
    });
    assert.equal(bad.isValid, false);
    assert.ok(bad.errors.ruleKey);
    assert.ok(bad.errors.name);
    assert.ok(bad.errors.type);
    assert.ok(bad.errors.ratePercent);

    const good = validateBillingRuleInput({
        ruleKey: 'gst-18-global',
        name: 'GST 18%',
        type: 'GST',
        valueType: 'PERCENTAGE',
        ratePercent: 18,
        payer: 'CUSTOMER',
        recipient: 'TAX_AUTHORITY',
        remittedBy: 'COMPANY',
        scope: { level: 'GLOBAL' },
    });
    assert.equal(good.isValid, true);
    assert.equal(good.data.rateBps, 1800);
});

test('ledger aggregator: below-limit, exact-limit, above-limit, partial settlement, online isolation, and refund', () => {
    const settings = {
        settlementRestrictionEnabled: true,
        maxOutstandingDuePaise: 100000, // Rs. 1,000
        warningThresholdPaise: 70000, // Rs. 700
        allowPartialSettlement: true,
        minPartialSettlementPaise: 10000,
    };

    // Rs. 999 due -> allowed, warning active
    const belowLimit = aggregateLedgerEntries(
        [
            { bucket: 'CASH_COLLECTED', direction: 'CREDIT', amountPaise: 500000 },
            { bucket: 'NET_EARNINGS', direction: 'CREDIT', amountPaise: 400100 },
            {
                bucket: 'COMPANY_DUES',
                direction: 'DEBIT',
                amountPaise: 99900,
                breakdown: [{ ruleKey: 'platform-fee', ruleName: 'Platform Fee', type: 'PLATFORM_FEE', amountPaise: 99900 }],
            },
        ],
        settings
    );
    assert.equal(belowLimit.restriction.isBlocked, false);
    assert.equal(belowLimit.restriction.isWarning, true);
    // Cash collected MUST NEVER be credited to withdrawable online balance
    assert.equal(belowLimit.availableOnlineWithdrawalPaise, 0);

    // Exact Rs. 1,000 due -> BLOCKED
    const exactLimit = aggregateLedgerEntries(
        [
            { bucket: 'COMPANY_DUES', direction: 'DEBIT', amountPaise: 100000 },
            { bucket: 'ONLINE_PAYOUT', direction: 'CREDIT', amountPaise: 40000 },
            { bucket: 'ONLINE_PAYOUT', direction: 'DEBIT', amountPaise: 15000 }, // reserved withdrawal
        ],
        settings
    );
    assert.equal(exactLimit.restriction.isBlocked, true);
    assert.equal(exactLimit.outstandingDuePaise, 100000);
    assert.equal(exactLimit.availableOnlineWithdrawalPaise, 25000);

    // After verified Rs. 400 partial settlement -> Rs. 600 remaining -> UNBLOCKED
    const afterPartial = aggregateLedgerEntries(
        [
            { bucket: 'COMPANY_DUES', direction: 'DEBIT', amountPaise: 100000 },
            { bucket: 'COMPANY_DUES', direction: 'CREDIT', amountPaise: 40000 },
            { bucket: 'SETTLEMENT_PAID', direction: 'CREDIT', amountPaise: 40000 },
        ],
        settings
    );
    assert.equal(afterPartial.outstandingDuePaise, 60000);
    assert.equal(afterPartial.restriction.isBlocked, false);
    assert.equal(afterPartial.restriction.isWarning, false);

    // After refund adjustment crediting Rs. 200 back against dues
    const afterRefund = aggregateLedgerEntries(
        [
            { bucket: 'COMPANY_DUES', direction: 'DEBIT', amountPaise: 100000 },
            { bucket: 'COMPANY_DUES', direction: 'CREDIT', amountPaise: 20000 },
        ],
        settings
    );
    assert.equal(afterRefund.outstandingDuePaise, 80000);
    assert.equal(afterRefund.restriction.isBlocked, false);
});

test('gateway HMAC verification: accepts valid signatures, rejects tampered/missing signatures', () => {
    const secret = crypto.randomBytes(16).toString('hex');
    const orderId = 'order_test_123';
    const paymentId = 'pay_test_456';
    const validSig = computeHmacSha256Hex(`${orderId}|${paymentId}`, secret);

    assert.equal(
        verifyRazorpayPaymentSignature({ orderId, paymentId, signature: validSig, secretOverride: secret }),
        true
    );
    assert.equal(
        verifyRazorpayPaymentSignature({ orderId, paymentId, signature: `${validSig}00`, secretOverride: secret }),
        false
    );
    assert.equal(
        verifyRazorpayPaymentSignature({ orderId, paymentId: 'pay_tampered', signature: validSig, secretOverride: secret }),
        false
    );

    const rawBody = JSON.stringify({ event: 'payment.captured', id: 'evt_1' });
    const whSig = computeHmacSha256Hex(rawBody, secret);
    assert.equal(verifyRazorpayWebhookSignature({ rawBody, signature: whSig, secretOverride: secret }), true);
    assert.equal(verifyRazorpayWebhookSignature({ rawBody: rawBody + ' ', signature: whSig, secretOverride: secret }), false);
});

test('role separation: customers never receive provider earnings; providers never receive customer fees', () => {
    const quote = calculateBillingQuote(
        { catalogSubtotalPaise: 50000, discountPaise: 0, paymentMethod: 'cash_on_delivery' },
        BASE_TEST_RULES
    );
    const booking = {
        _id: '660000000000000000000011',
        serviceOrderId: '9876543210123456',
        bookingMode: 'FIXED_PRICE',
        status: 'pending',
        subtotalPaise: 50000,
        taxPaise: 2500,
        totalPricePaise: 52500,
        billingSnapshot: quote,
        items: [
            {
                serviceItemId: '9876543210123456-01',
                serviceTitle: 'AC Service',
                variantName: 'Jet Pump',
                unitPricePaise: 50000,
                quantity: 1,
                lineTotalPaise: 50000,
            },
        ],
        address: { street: 'Private St', locality: 'Gomti Nagar', city: 'Lucknow', pincode: '226010' },
        customerName: 'Test Customer',
        customerPhone: '+919999999999',
    };

    const cust = serializeBooking(booking);
    assert.equal(cust.billingSnapshot, undefined);
    assert.equal(cust.providerEarnings, undefined);
    assert.equal(cust.paymentSummary.totalPaise, 52500);
    assert.equal(cust.paymentSummary.feeBreakdown.length, 1);

    const prov = serializeBookingForProviderRequest(booking);
    assert.equal(prov.totalPricePaise, undefined);
    assert.equal(prov.paymentSummary, undefined);
    assert.equal(prov.items[0].unitPricePaise, undefined);
    assert.equal(prov.providerEarnings.amountPaise, 45000); // 50000 - 10%
});

test('settlement receipt PDF renders valid PDF 1.4 with verified fields', () => {
    const buf = generateSettlementReceiptPdf({
        settlement: {
            settlementNumber: 'STL-2026-000001',
            receiptNumber: 'RCP-2026-000001',
            status: 'PAID',
            settlementType: 'FULL',
            gateway: 'RAZORPAY',
            gatewayOrderId: 'order_123',
            gatewayPaymentId: 'pay_456',
            outstandingBeforePaise: 100000,
            amountPaise: 100000,
            outstandingAfterPaise: 0,
            verifiedAt: '2026-12-29T10:00:00.000Z',
        },
        providerName: 'Rohan Plumber',
    });
    const text = buf.toString('utf8');
    assert.ok(text.startsWith('%PDF-1.4'));
    assert.ok(text.includes('SETTLEMENT RECEIPT'));
    assert.ok(text.includes('RCP-2026-000001'));
    assert.ok(text.includes('Rs. 1000.00'));
    assert.ok(text.includes('%%EOF'));
});

test('buildDefaultFallbackRules reflects admin-configured commission and tax percentages', () => {
    const rules = buildDefaultFallbackRules({
        version: 4,
        defaultCustomerTaxBps: 750, // 7.5%
        defaultProviderCommissionBps: 1200, // 12%
    });
    assert.equal(rules[0].name, 'Platform Fee & Tax (7.5%)');
    assert.equal(rules[0].rateBps, 750);
    assert.equal(rules[0].version, 4);
    assert.equal(rules[1].name, 'Platform Commission (12%)');
    assert.equal(rules[1].rateBps, 1200);

    const quote = calculateBillingQuote(
        { catalogSubtotalPaise: 10000, paymentMethod: 'cash_on_delivery', bookingMode: 'FIXED_PRICE' },
        rules
    );
    assert.equal(quote.customerTotalPaise, 10750); // ₹100 + ₹7.50
    assert.equal(quote.providerNetEarningsPaise, 8800); // ₹100 - ₹12.00
    assert.equal(quote.companyGrossSettlementDuePaise, 1950); // ₹7.50 + ₹12.00
});

test('mergeBaseAndAdditionalRules stacks custom rules on top of default commission and tax rates', () => {
    const settings = {
        version: 2,
        defaultCustomerTaxBps: 800, // 8%
        defaultProviderCommissionBps: 1200, // 12%
    };
    const extraRule = {
        ruleKey: 'handling-fee-20',
        version: 1,
        name: 'Handling Fee',
        type: 'HANDLING_FEE',
        valueType: 'FIXED_PAISE',
        fixedPaise: 2000,
        calculationBase: 'ITEM_SUBTOTAL',
        taxInclusion: 'EXCLUSIVE',
        payer: 'CUSTOMER',
        recipient: 'COMPANY',
        remittedBy: 'COMPANY',
        scope: { level: 'GLOBAL' },
        priority: 50,
        conflictGroup: '',
        status: 'PUBLISHED',
    };

    const merged = mergeBaseAndAdditionalRules(settings, [extraRule]);
    assert.equal(merged.length, 3);

    const quote = calculateBillingQuote(
        { catalogSubtotalPaise: 10000, paymentMethod: 'cash_on_delivery', bookingMode: 'FIXED_PRICE' },
        merged
    );
    // Customer pays ₹100 + ₹20 handling fee + ₹8 default tax = ₹128
    assert.equal(quote.customerTotalPaise, 12800);
    assert.equal(quote.customerFeeBreakdown.length, 2);
    assert.equal(quote.providerNetEarningsPaise, 8800); // ₹100 - ₹12 default commission

    // Explicit override with same ruleKey does not double-apply the default
    const overrideTax = {
        ...extraRule,
        ruleKey: 'default-customer-tax',
        name: 'Platform Fee & Tax (6%)',
        type: 'TAX',
        valueType: 'PERCENTAGE',
        rateBps: 600,
        fixedPaise: 0,
    };
    const overridden = mergeBaseAndAdditionalRules(settings, [overrideTax]);
    assert.equal(overridden.length, 2);
    const overQuote = calculateBillingQuote(
        { catalogSubtotalPaise: 10000, paymentMethod: 'cash_on_delivery', bookingMode: 'FIXED_PRICE' },
        overridden
    );
    assert.equal(overQuote.customerTotalPaise, 10600);
});

test('billing engine: supports 0% defaults, orders default fee before manual rules with % labels, prevents duplicates, and throws on missing config', () => {
    // Missing DB settings must throw BillingConfigError (never silently use 5% / 10%)
    assert.throws(() => buildDefaultFallbackRules(null), BillingConfigError);
    assert.throws(() => buildDefaultFallbackRules({}), BillingConfigError);
    assert.throws(() => mergeBaseAndAdditionalRules({}, []), BillingConfigError);
    assert.throws(() => calculateBillingQuote({ catalogSubtotalPaise: 10000 }), BillingConfigError);

    // 0% default rates are valid and produce ₹0 fee and ₹0 commission
    const zeroRules = mergeBaseAndAdditionalRules(
        { version: 3, defaultCustomerTaxBps: 0, defaultProviderCommissionBps: 0 },
        []
    );
    const zeroQuote = calculateBillingQuote(
        { catalogSubtotalPaise: 100000, paymentMethod: 'cash_on_delivery', bookingMode: 'FIXED_PRICE' },
        zeroRules
    );
    assert.equal(zeroQuote.customerTotalPaise, 100000);
    assert.equal(zeroQuote.providerNetEarningsPaise, 100000);
    assert.equal(zeroQuote.customerFeeBreakdown[0].label, 'Platform Fee & Tax (0%)');

    // Example: ₹1,000 subtotal + Platform Fee & Tax (5%) = ₹50 + Handling Fee (2%) = ₹20 -> ₹1,070
    const manualHandling = {
        ruleKey: 'handling-fee-pct',
        version: 1,
        name: 'Handling Fee',
        type: 'HANDLING_FEE',
        valueType: 'PERCENTAGE',
        rateBps: 200,
        fixedPaise: 0,
        calculationBase: 'ITEM_SUBTOTAL',
        taxInclusion: 'EXCLUSIVE',
        payer: 'CUSTOMER',
        recipient: 'COMPANY',
        remittedBy: 'COMPANY',
        scope: { level: 'GLOBAL' },
        priority: 5, // lower than default-tax priority to prove default STILL renders first
        conflictGroup: '',
        status: 'PUBLISHED',
    };
    const mergedWithDup = mergeBaseAndAdditionalRules(
        { version: 5, defaultCustomerTaxBps: 500, defaultProviderCommissionBps: 1000 },
        [manualHandling, { ...manualHandling }] // duplicate passed intentionally
    );
    const q = calculateBillingQuote(
        { catalogSubtotalPaise: 100000, paymentMethod: 'cash_on_delivery', bookingMode: 'FIXED_PRICE' },
        mergedWithDup
    );
    assert.equal(q.customerTotalPaise, 107000); // ₹1,070
    assert.equal(q.customerFeeBreakdown.length, 2); // duplicate prevented
    assert.equal(q.customerFeeBreakdown[0].label, 'Platform Fee & Tax (5%)');
    assert.equal(q.customerFeeBreakdown[0].amountPaise, 5000);
    assert.equal(q.customerFeeBreakdown[1].label, 'Handling Fee (2%)');
    assert.equal(q.customerFeeBreakdown[1].amountPaise, 2000);
    assert.equal(q.providerNetEarningsPaise, 90000); // ₹1,000 - ₹100 default commission only
});

test('extractCustomerFeeBreakdown preserves all individual customer rows and falls back to appliedRules without leaking provider rules', () => {
    const bookingWithSnapshot = {
        _id: '660000000000000000000099',
        serviceOrderId: '1234567890123456',
        bookingMode: 'FIXED_PRICE',
        status: 'confirmed',
        subtotalPaise: 10900,
        platformFeePaise: 1090,
        taxPaise: 2180,
        totalPricePaise: 13080,
        billingSnapshot: {
            customerFeeBreakdown: [
                { ruleKey: 'custom-charge', label: 'Service Charge (10%)', type: 'CUSTOM_FEE', taxInclusion: 'EXCLUSIVE', amountPaise: 1090, priority: 50 },
                { ruleKey: 'default-customer-tax', label: 'Platform Fee & Tax (10%)', type: 'TAX', taxInclusion: 'EXCLUSIVE', amountPaise: 1090, priority: 10 },
            ],
        },
        items: [],
    };
    const serialized = serializeBooking(bookingWithSnapshot);
    assert.deepEqual(
        serialized.paymentSummary.feeBreakdown.map((f) => [f.ruleKey, f.label, f.amountPaise]),
        [
            ['default-customer-tax', 'Platform Fee & Tax (10%)', 1090],
            ['custom-charge', 'Service Charge (10%)', 1090],
        ]
    );
    const inv = buildInvoiceSnapshotFromBooking(bookingWithSnapshot, 'INV-2026-000099');
    assert.deepEqual(
        inv.feeBreakdown.map((f) => [f.ruleKey, f.label, f.amountPaise]),
        [
            ['default-customer-tax', 'Platform Fee & Tax (10%)', 1090],
            ['custom-charge', 'Service Charge (10%)', 1090],
        ]
    );

    const legacyAppliedOnly = {
        billingSnapshot: {
            appliedRules: [
                { ruleKey: 'default-provider-commission', name: 'Platform Commission (10%)', payer: 'PROVIDER', amountPaise: 1090, priority: 200 },
                { ruleKey: 'custom-charge', name: 'New Rule', payer: 'CUSTOMER', type: 'CUSTOM_FEE', taxInclusion: 'EXCLUSIVE', amountPaise: 1090, priority: 50 },
                { ruleKey: 'default-customer-tax', name: 'Platform Fee & Tax (10%)', payer: 'CUSTOMER', type: 'TAX', taxInclusion: 'EXCLUSIVE', amountPaise: 1090, priority: 10 },
                { ruleKey: 'company-promo', name: 'Subsidy', payer: 'COMPANY', amountPaise: 500, priority: 1 },
            ],
        },
    };
    const extracted = extractCustomerFeeBreakdown(legacyAppliedOnly);
    assert.deepEqual(
        extracted.map((f) => [f.ruleKey, f.label, f.amountPaise]),
        [
            ['default-customer-tax', 'Platform Fee & Tax (10%)', 1090],
            ['custom-charge', 'New Rule', 1090],
        ]
    );
});
