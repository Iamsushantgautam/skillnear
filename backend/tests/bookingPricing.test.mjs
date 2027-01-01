import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  sanitizeServiceVariants,
  resolveServiceOption,
  computeAuthoritativeQuote,
  normalizeRequestedItems,
} from '../utils/bookingPricing.js';
import { resolveItemLeafName } from '../utils/itemName.js';
import {
  calculateBillingQuote,
  buildDefaultFallbackRules,
} from '../services/billingEngineService.js';

const testBillingRules = buildDefaultFallbackRules({
  version: 1,
  defaultCustomerTaxBps: 500,
  defaultProviderCommissionBps: 1000,
});
testBillingRules._engine = calculateBillingQuote;

const mockService = {
  _id: '507f1f77bcf86cd799439011',
  title: 'Grooming Service',
  provider: { _id: '507f1f77bcf86cd799439022', name: 'Riya Studio' },
  currency: 'INR',
  isActive: true,
  isApproved: true,
  variants: [
    { _id: '607f1f77bcf86cd799439001', name: 'Option A', price: 100, duration: '15 min', maxQuantity: 4, isAvailable: true },
    { _id: '607f1f77bcf86cd799439002', name: 'Option B', price: 200, duration: '30 min', maxQuantity: 2, isAvailable: false },
  ],
};

describe('bookingPricing', () => {
  it('ignores tampered client prices and flags price_changed', () => {
    const servicesById = new Map([[mockService._id, mockService]]);
    const res = computeAuthoritativeQuote({
      requestedItems: normalizeRequestedItems({
        items: [{ serviceId: mockService._id, variantId: '607f1f77bcf86cd799439001', unitPrice: 1, quantity: 2 }],
      }),
      servicesById,
      expectedTotal: 2.1,
      billingRules: testBillingRules,
    });

    assert.equal(res.error, undefined);
    assert.equal(res.hasChanges, true);
    assert.equal(res.quote.subtotal, 200);
    assert.equal(res.quote.tax, 10);
    assert.equal(res.quote.totalPrice, 210);
    assert.equal(res.changes[0].type, 'price_changed');
  });

  it('flags unavailable variants and quantity limits', () => {
    const servicesById = new Map([[mockService._id, mockService]]);
    const unavailableRes = computeAuthoritativeQuote({
      requestedItems: [{ serviceId: mockService._id, variantId: '607f1f77bcf86cd799439002', quantity: 1 }],
      servicesById,
      billingRules: testBillingRules,
    });
    assert.equal(unavailableRes.hasChanges, true);
    assert.equal(unavailableRes.changes[0].type, 'unavailable');

    const qtyRes = computeAuthoritativeQuote({
      requestedItems: [{ serviceId: mockService._id, variantId: '607f1f77bcf86cd799439001', quantity: 10 }],
      servicesById,
      billingRules: testBillingRules,
    });
    assert.equal(qtyRes.hasChanges, true);
    assert.equal(qtyRes.changes[0].type, 'quantity_exceeded');
    assert.equal(qtyRes.quote.items[0].quantity, 4);
  });

  it('rejects mixed providers in one booking', () => {
    const otherService = {
      ...mockService,
      _id: '507f1f77bcf86cd799439099',
      provider: { _id: '507f1f77bcf86cd799439088', name: 'Other Provider' },
    };
    const servicesById = new Map([
      [mockService._id, mockService],
      [otherService._id, otherService],
    ]);
    const res = computeAuthoritativeQuote({
      requestedItems: [
        { serviceId: mockService._id, variantId: '607f1f77bcf86cd799439001', quantity: 1 },
        { serviceId: otherService._id, variantId: '607f1f77bcf86cd799439001', quantity: 1 },
      ],
      servicesById,
    });
    assert.equal(res.code, 'MIXED_PROVIDERS');
    assert.equal(res.statusCode, 400);
  });

  it('sanitizes provider-submitted variants safely', () => {
    const cleaned = sanitizeServiceVariants([
      { name: ' Trim ', price: '150', duration: '20 min', maxQuantity: 99, isAvailable: true },
      { name: '', price: 100 },
      { name: 'Bad Price', price: -20 },
    ]);
    assert.equal(cleaned.length, 1);
    assert.equal(cleaned[0].name, 'Trim');
    assert.equal(cleaned[0].price, 150);
    assert.equal(cleaned[0].maxQuantity, 10);
  });

  it('blocks checkout when the service parent category is disabled', () => {
    const disabledCatService = {
      ...mockService,
      categoryId: { _id: '707f1f77bcf86cd799439001', slug: 'salon', isActive: false },
    };
    const servicesById = new Map([[disabledCatService._id, disabledCatService]]);
    const res = computeAuthoritativeQuote({
      requestedItems: [{ serviceId: disabledCatService._id, variantId: '607f1f77bcf86cd799439001', quantity: 1 }],
      servicesById,
      billingRules: testBillingRules,
    });
    assert.equal(res.hasChanges, true);
    assert.equal(res.changes[0].type, 'unavailable');
  });

  it('returns BILLING_CONFIG_MISSING (503) instead of substituting a hardcoded rate', () => {
    const servicesById = new Map([[mockService._id, mockService]]);
    const res = computeAuthoritativeQuote({
      requestedItems: [{ serviceId: mockService._id, variantId: '607f1f77bcf86cd799439001', quantity: 1 }],
      servicesById,
    });
    assert.equal(res.code, 'BILLING_CONFIG_MISSING');
    assert.equal(res.statusCode, 503);
  });

  it('resolves exact leaf names and leaf prices for 3-level and 4-level hierarchies without concatenation', () => {
    const bathFittings = {
      _id: '507f1f77bcf86cd799439100',
      title: 'Bath Fittings',
      category: 'Plumbers',
      categoryId: { _id: '707f1f77bcf86cd799439100', name: 'Plumbers', slug: 'plumbers', isActive: true },
      provider: { _id: '507f1f77bcf86cd799439200', name: 'Lucknow Plumber' },
      currency: 'INR',
      price: 148,
      isActive: true,
      isApproved: true,
      subServices: [
        {
          _id: '807f1f77bcf86cd799439001',
          title: 'Bath Accessory Installation',
          slug: 'bath-accessory-installation',
          price: 148,
          isActive: true,
          isAvailable: true,
          variants: [],
        },
        {
          _id: '807f1f77bcf86cd799439002',
          title: 'Shower Installation',
          slug: 'shower-installation',
          price: 174,
          isActive: true,
          isAvailable: true,
          variants: [
            {
              _id: '907f1f77bcf86cd799439001',
              name: 'Ceiling Mounted',
              title: 'Ceiling Mounted',
              price: 209,
              isActive: true,
              isAvailable: true,
            },
            {
              _id: '907f1f77bcf86cd799439002',
              name: 'Wall Mounted / Handheld',
              title: 'Wall Mounted / Handheld',
              price: 174,
              isActive: true,
              isAvailable: true,
            },
          ],
        },
      ],
    };

    const servicesById = new Map([[bathFittings._id, bathFittings]]);

    // Rejects parent-only selection when subServices exist
    const missingSub = resolveServiceOption(bathFittings, 'base', '');
    assert.equal(missingSub.code, 'SUB_SERVICE_REQUIRED');

    // Rejects parent sub-service when variants exist
    const missingVar = resolveServiceOption(bathFittings, 'base', '807f1f77bcf86cd799439002');
    assert.equal(missingVar.code, 'VARIANT_REQUIRED');

    // Quotes all three exact leaf items with tampered client prices ignored
    const res = computeAuthoritativeQuote({
      requestedItems: [
        { serviceId: bathFittings._id, subServiceId: '807f1f77bcf86cd799439001', variantId: 'base', unitPrice: 1, quantity: 1 },
        { serviceId: bathFittings._id, subServiceId: '807f1f77bcf86cd799439002', variantId: '907f1f77bcf86cd799439001', unitPrice: 1, quantity: 1 },
        { serviceId: bathFittings._id, subServiceId: '807f1f77bcf86cd799439002', variantId: '907f1f77bcf86cd799439002', unitPrice: 1, quantity: 2 },
      ],
      servicesById,
      billingRules: testBillingRules,
    });

    assert.equal(res.error, undefined);
    assert.equal(res.quote.items.length, 3);
    assert.deepEqual(
      res.quote.items.map((i) => ({
        category: i.category,
        leaf: resolveItemLeafName(i),
        subServiceTitle: i.subServiceTitle,
        unitPrice: i.unitPrice,
        lineTotal: i.lineTotal,
      })),
      [
        { category: 'Plumbers', leaf: 'Bath Accessory Installation', subServiceTitle: 'Bath Accessory Installation', unitPrice: 148, lineTotal: 148 },
        { category: 'Plumbers', leaf: 'Ceiling Mounted', subServiceTitle: 'Shower Installation', unitPrice: 209, lineTotal: 209 },
        { category: 'Plumbers', leaf: 'Wall Mounted / Handheld', subServiceTitle: 'Shower Installation', unitPrice: 174, lineTotal: 348 },
      ]
    );
    assert.equal(res.quote.subtotal, 705);
  });
});
