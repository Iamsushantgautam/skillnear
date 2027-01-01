import test from 'node:test';
import assert from 'node:assert/strict';
import {
    buildServiceGroupNode,
    validateSubServicesInput,
} from '../utils/catalogHelpers.js';
import {
    resolveServiceOption,
    computeAuthoritativeQuote,
} from '../utils/bookingPricing.js';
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

const mockGroup = {
    _id: '69f000000000000000000001',
    provider: { _id: '69f000000000000000000099', name: 'SkillNear Catalog' },
    category: 'Plumbers',
    categoryId: { _id: '6b32b5df7f513a0130e77019', slug: 'plumbers', name: 'Plumbers', isActive: true },
    title: 'Bath Fittings',
    slug: 'bath-fittings',
    description: 'Bathroom fitting services',
    supportedLocations: ['Lucknow'],
    isActive: true,
    isApproved: true,
    displayOrder: 0,
    subServices: [
        {
            _id: '69f000000000000000000011',
            title: 'Bath Accessory Installation',
            slug: 'bath-accessory-installation',
            price: 148,
            priceInPaise: 14800,
            duration: '30 min',
            supportedLocations: ['Lucknow'],
            isActive: true,
            isAvailable: true,
            displayOrder: 0,
            variants: [],
        },
        {
            _id: '69f000000000000000000012',
            title: 'Shower Installation',
            slug: 'shower-installation',
            price: null,
            priceInPaise: null,
            supportedLocations: ['Lucknow'],
            isActive: true,
            isAvailable: true,
            displayOrder: 1,
            variants: [
                {
                    _id: '69f000000000000000000101',
                    title: 'Ceiling Mounted',
                    slug: 'ceiling-mounted',
                    priceInPaise: 20900,
                    supportedLocations: ['Lucknow'],
                    isActive: true,
                    isAvailable: true,
                    displayOrder: 0,
                },
                {
                    _id: '69f000000000000000000102',
                    title: 'Wall Mounted / Handheld',
                    slug: 'wall-mounted-handheld',
                    priceInPaise: 15900,
                    supportedLocations: ['Lucknow'],
                    isActive: true,
                    isAvailable: true,
                    displayOrder: 1,
                },
                {
                    _id: '69f000000000000000000103',
                    title: 'Inactive Variant',
                    slug: 'inactive-variant',
                    priceInPaise: 9900,
                    supportedLocations: ['Lucknow'],
                    isActive: false,
                    isAvailable: false,
                    displayOrder: 2,
                },
            ],
        },
        {
            _id: '69f000000000000000000013',
            title: 'Kanpur Only Sub',
            slug: 'kanpur-only-sub',
            priceInPaise: 10000,
            supportedLocations: ['Kanpur'],
            isActive: true,
            isAvailable: true,
            displayOrder: 2,
            variants: [],
        },
    ],
};

test('buildServiceGroupNode computes dynamic startingPrice, stays location-independent, and excludes inactive items', () => {
    const node = buildServiceGroupNode(mockGroup);
    assert.equal(node.subServices.length, 3); // Active sub-services are global regardless of supportedLocations

    const shower = node.subServices.find((s) => s.slug === 'shower-installation');
    assert.equal(shower.hasVariants, true);
    assert.equal(shower.price, null);
    assert.equal(shower.optionCount, 2); // inactive ₹99 variant excluded
    assert.equal(shower.startingPrice, 159); // lowest active available variant

    const acc = node.subServices.find((s) => s.slug === 'bath-accessory-installation');
    assert.equal(acc.hasVariants, false);
    assert.equal(acc.price, 148);
    assert.equal(acc.priceInPaise, 14800);
});

test('validateSubServicesInput rejects duplicate sibling slugs and negative prices', () => {
    const dup = validateSubServicesInput([
        { title: 'Tap Repair', price: 199 },
        { title: 'Tap Repair', price: 249 },
    ]);
    assert.match(dup.error, /Duplicate sibling sub-service slug/i);

    const neg = validateSubServicesInput([
        { title: 'Tap Repair', price: -50 },
    ]);
    assert.match(neg.error, /invalid price/i);

    const valid = validateSubServicesInput([
        { title: 'Shower Install', variants: [{ title: 'Ceiling Mounted', priceInPaise: 20900 }] },
    ]);
    assert.equal(valid.error, null);
    assert.equal(valid.subServices[0].variants[0].price, 209);
});

test('resolveServiceOption requires variant selection when sub-service has variants', () => {
    const missing = resolveServiceOption(mockGroup, 'base', '69f000000000000000000012');
    assert.equal(missing.code, 'VARIANT_REQUIRED');

    const ok = resolveServiceOption(mockGroup, '69f000000000000000000102', '69f000000000000000000012');
    assert.equal(ok.error, undefined);
    assert.equal(ok.option.unitPrice, 159);
    assert.equal(ok.option.subServiceId, '69f000000000000000000012');
});

test('computeAuthoritativeQuote overrides tampered client price on 4-level items', () => {
    const servicesById = new Map([[mockGroup._id, mockGroup]]);
    const result = computeAuthoritativeQuote({
        requestedItems: [
            {
                serviceGroupId: mockGroup._id,
                serviceId: mockGroup._id,
                subServiceId: '69f000000000000000000012',
                variantId: '69f000000000000000000101',
                quantity: 2,
                expectedUnitPrice: 1, // tampered!
            },
        ],
        servicesById,
        billingRules: testBillingRules,
    });

    assert.equal(result.hasChanges, true);
    assert.equal(result.changes[0].type, 'price_changed');
    assert.equal(result.quote.items[0].unitPrice, 209);
    assert.equal(result.quote.subtotal, 418);
});

test('buildServiceGroupNode hides inactive sub-services and never emits an unbookable ghost base item', () => {
    const groupEnabledOnly = {
        _id: '6b32c554a01a0fd8bd49f933',
        provider: { _id: '69f000000000000000000099', name: 'SkillNear Catalog' },
        category: 'Plumbers',
        categoryId: { _id: '6b32b5df7f513a0130e77019', slug: 'plumbers', name: 'Plumbers', isActive: true },
        title: 'Bath Fittings',
        slug: 'bath-fittings',
        description: 'Bathroom fitting services',
        price: 110,
        supportedLocations: ['Lucknow'],
        isActive: true,
        isApproved: true,
        subServices: [
            { _id: '69f000000000000000000021', title: 'Shower Installation', slug: 'shower-installation', isActive: false, price: null, variants: [] },
        ],
    };

    const node = buildServiceGroupNode(groupEnabledOnly);
    assert.equal(node.subServices.length, 0);
});

test('computeAuthoritativeQuote rejects mixing two different categories even with the same provider', () => {
    const electricianGroup = {
        _id: '69f000000000000000000002',
        provider: { _id: '69f000000000000000000099', name: 'SkillNear Catalog' },
        category: 'Electricians',
        categoryId: { _id: '6b32b5df7f513a0130e7701c', slug: 'electricians', name: 'Electricians', isActive: true },
        title: 'Switches & Sockets',
        price: 150,
        isActive: true,
        isApproved: true,
        subServices: [],
    };
    const servicesById = new Map([
        [mockGroup._id, mockGroup],
        [electricianGroup._id, electricianGroup],
    ]);
    const result = computeAuthoritativeQuote({
        requestedItems: [
            {
                serviceGroupId: mockGroup._id,
                serviceId: mockGroup._id,
                subServiceId: '69f000000000000000000011',
                variantId: 'base',
                quantity: 1,
            },
            {
                serviceGroupId: electricianGroup._id,
                serviceId: electricianGroup._id,
                subServiceId: 'base',
                variantId: 'base',
                quantity: 1,
            },
        ],
        servicesById,
        billingRules: testBillingRules,
    });
    assert.equal(result.code, 'MIXED_CATEGORIES');
    assert.equal(result.statusCode, 400);
});
