import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatCustomerFeeLabel,
  formatCustomerFeeLines,
  resolveLegacyBookingFeeLines,
} from '../src/utils/billingLabels.js';

test('formatCustomerFeeLabel strips percentages while preserving names and inclusive marker', () => {
  assert.equal(formatCustomerFeeLabel('Platform Fee & Tax (5%)'), 'Platform Fee & Tax');
  assert.equal(formatCustomerFeeLabel('New SkillNear favicon (10%)'), 'New SkillNear favicon');
  assert.equal(formatCustomerFeeLabel('Handling Fee (2.5%)'), 'Handling Fee');
  assert.equal(formatCustomerFeeLabel('GST 18%'), 'GST');
  assert.equal(formatCustomerFeeLabel('Convenience Charge - 3%'), 'Convenience Charge');
  assert.equal(
    formatCustomerFeeLabel('Platform Fee & Tax (5%)', { taxInclusion: 'INCLUSIVE' }),
    'Platform Fee & Tax (incl.)'
  );
  assert.equal(formatCustomerFeeLabel(''), 'Fee');
});

test('formatCustomerFeeLines preserves amounts, keys, and order while removing percentages', () => {
  const lines = formatCustomerFeeLines([
    { ruleKey: 'default-tax', label: 'Platform Fee & Tax (5%)', amountPaise: 5000, taxInclusion: 'EXCLUSIVE' },
    { ruleKey: 'handling', label: 'Handling Fee (2%)', amountPaise: 2000, taxInclusion: 'EXCLUSIVE' },
  ]);
  assert.deepEqual(lines, [
    { key: 'default-tax', label: 'Platform Fee & Tax', amount: 50 },
    { key: 'handling', label: 'Handling Fee', amount: 20 },
  ]);
});

test('formatCustomerFeeLines supports name fallback and preserveLabels for invoices', () => {
  const raw = [
    { ruleKey: 'default-customer-tax', label: 'Platform Fee & Tax (10%)', amountPaise: 1090, taxInclusion: 'EXCLUSIVE' },
    { ruleKey: 'custom-rule', name: 'New Rule (10%)', amountPaise: 1090, taxInclusion: 'EXCLUSIVE' },
    { ruleKey: 'gst-incl', label: 'GST (18%)', amountPaise: 1800, taxInclusion: 'INCLUSIVE' },
  ];
  assert.deepEqual(formatCustomerFeeLines(raw), [
    { key: 'default-customer-tax', label: 'Platform Fee & Tax', amount: 10.9 },
    { key: 'custom-rule', label: 'New Rule', amount: 10.9 },
    { key: 'gst-incl', label: 'GST (incl.)', amount: 18 },
  ]);
  assert.deepEqual(formatCustomerFeeLines(raw, { preserveLabels: true }), [
    { key: 'default-customer-tax', label: 'Platform Fee & Tax (10%)', amount: 10.9 },
    { key: 'custom-rule', label: 'New Rule (10%)', amount: 10.9 },
    { key: 'gst-incl', label: 'GST (18%) (incl.)', amount: 18 },
  ]);
});

test('resolveLegacyBookingFeeLines avoids double-counting when taxPaise includes platformFeePaise', () => {
  // Matches bookingPricing.js: taxPaise = exclusiveTax (1090) + customerFees (1090) = 2180
  assert.deepEqual(
    resolveLegacyBookingFeeLines({
      subtotalPaise: 10900,
      discountPaise: 0,
      platformFeePaise: 1090,
      taxPaise: 2180,
      totalPaise: 13080,
    }),
    [
      { key: 'legacy-platform-fee', label: 'Platform fee', amount: 10.9 },
      { key: 'legacy-tax', label: 'Tax', amount: 10.9 },
    ]
  );

  // Pre-engine booking where platformFeePaise and taxPaise were stored separately
  assert.deepEqual(
    resolveLegacyBookingFeeLines({
      subtotalPaise: 10000,
      discountPaise: 0,
      platformFeePaise: 500,
      taxPaise: 1000,
      totalPaise: 11500,
    }),
    [
      { key: 'legacy-platform-fee', label: 'Platform fee', amount: 5 },
      { key: 'legacy-tax', label: 'Tax', amount: 10 },
    ]
  );
});
