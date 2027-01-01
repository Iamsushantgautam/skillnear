import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import {
    filterServiceVisibleHierarchy,
    buildServiceGroupNode,
    buildCategoryPayload,
    buildCategoryCatalog,
    resolveCatalogOfferingSelection,
} from '../utils/catalogHelpers.js';
import { resolveServiceOption, computeAuthoritativeQuote } from '../utils/bookingPricing.js';

const CAT_ID = '660000000000000000000001';
const PROV_ID = '660000000000000000000009';
const catDoc = { _id: CAT_ID, name: 'Plumbers', slug: 'plumbers', isActive: true };

const makeRuleEngine = () => {
    const rules = [{ _id: 'r1' }];
    rules._engine = () => ({
        customerFeesPaise: 0,
        customerExclusiveTaxPaise: 0,
        customerTotalPaise: 29900,
        effectiveTaxRate: 0,
        customerFeeBreakdown: [],
    });
    return rules;
};

describe('shared catalog active/inactive visibility helper', () => {
    test('1. active parent + all inactive sub-services -> parent hidden everywhere (no base fallback)', () => {
        const srv = {
            _id: '770000000000000000000001',
            title: 'Bathroom Fittings',
            categoryId: catDoc,
            category: 'Plumbers',
            provider: PROV_ID,
            price: 299,
            isActive: true,
            isApproved: true,
            subServices: [
                { _id: '880000000000000000000001', title: 'Shower', isActive: false, price: 199, variants: [] },
                { _id: '880000000000000000000002', title: 'Tap', isActive: false, price: 99, variants: [] },
            ],
        };

        assert.equal(filterServiceVisibleHierarchy(srv), null);
        assert.equal(buildServiceGroupNode(srv), null);
        // Admin still sees full record with includeInactive: true
        assert.ok(filterServiceVisibleHierarchy(srv, { includeInactive: true }));
        assert.equal(buildServiceGroupNode(srv, { includeInactive: true }).subServices.length, 2);

        const payload = buildCategoryPayload('plumbers', [srv], catDoc);
        assert.equal(payload.serviceGroups.length, 0);
        assert.equal(payload.services.length, 0);

        const cats = buildCategoryCatalog([], [catDoc], { includeEmpty: false });
        assert.equal(cats.length, 0);

        // Provider API rejects base fallback submission
        const selBase = resolveCatalogOfferingSelection(
            { categoryId: CAT_ID, serviceId: srv._id, variantId: 'base' },
            { categories: [catDoc], services: [srv], allowParentGroupBase: true, matchCompositeVariantKey: true }
        );
        assert.equal(selBase.valid, false);
        assert.equal(selBase.code, 'INVALID_SERVICE');

        // Direct booking/cart rejects inactive sub-service ID
        const optRes = resolveServiceOption(srv, 'base', '880000000000000000000001');
        assert.equal(optRes.code, 'SUB_SERVICE_UNAVAILABLE');
    });

    test('2. mixed active/inactive children -> only active children displayed and accepted', () => {
        const srv = {
            _id: '770000000000000000000002',
            title: 'Tap & Mixer',
            categoryId: catDoc,
            category: 'Plumbers',
            provider: PROV_ID,
            isActive: true,
            isApproved: true,
            subServices: [
                { _id: '880000000000000000000011', title: 'Active Tap', isActive: true, isAvailable: true, price: 199, variants: [] },
                { _id: '880000000000000000000012', title: 'Hidden Tap', isActive: false, isAvailable: true, price: 149, variants: [] },
            ],
        };

        const filtered = filterServiceVisibleHierarchy(srv);
        assert.equal(filtered.subServices.length, 1);
        assert.equal(filtered.subServices[0].title, 'Active Tap');

        const node = buildServiceGroupNode(srv);
        assert.equal(node.subServices.length, 1);
        assert.equal(node.subServices[0].subServiceId, '880000000000000000000011');

        const quote = computeAuthoritativeQuote({
            requestedItems: [{ serviceId: srv._id, subServiceId: '880000000000000000000012', variantId: 'base', quantity: 1 }],
            servicesById: new Map([[srv._id, srv]]),
            billingRules: makeRuleEngine(),
        });
        assert.equal(quote.changes[0]?.type, 'unavailable');
        assert.equal(quote.changes[0]?.code, 'SUB_SERVICE_UNAVAILABLE');
    });

    test('3. active sub-service + all inactive variants -> sub-service hidden with no base fallback', () => {
        const srv = {
            _id: '770000000000000000000003',
            title: 'AC Repair',
            categoryId: catDoc,
            category: 'Plumbers',
            provider: PROV_ID,
            isActive: true,
            isApproved: true,
            subServices: [
                {
                    _id: '880000000000000000000021',
                    title: 'Gas Refill',
                    isActive: true,
                    isAvailable: true,
                    price: 500,
                    variants: [
                        { _id: '990000000000000000000001', title: 'R32', price: 1200, isActive: false, isAvailable: true },
                        { _id: '990000000000000000000002', title: 'R410', price: 1400, isActive: true, isAvailable: false },
                    ],
                },
            ],
        };

        assert.equal(filterServiceVisibleHierarchy(srv), null);
        assert.equal(buildServiceGroupNode(srv), null);

        // Flat service with all inactive variants also returns null (no base fallback)
        const flatSrv = {
            _id: '770000000000000000000004',
            title: 'Flat Repair',
            categoryId: catDoc,
            category: 'Plumbers',
            provider: PROV_ID,
            price: 300,
            isActive: true,
            isApproved: true,
            variants: [
                { _id: '990000000000000000000010', name: 'Old Opt', price: 300, isActive: true, isAvailable: false },
            ],
        };
        assert.equal(filterServiceVisibleHierarchy(flatSrv), null);
        assert.equal(buildServiceGroupNode(flatSrv), null);
        assert.equal(resolveServiceOption(flatSrv, '990000000000000000000010').code, 'VARIANT_UNAVAILABLE');
    });

    test('4. inactive parent + active child -> neither visible', () => {
        const srv = {
            _id: '770000000000000000000005',
            title: 'Inactive Parent',
            categoryId: catDoc,
            category: 'Plumbers',
            provider: PROV_ID,
            isActive: false,
            isApproved: true,
            subServices: [
                { _id: '880000000000000000000031', title: 'Active Child', isActive: true, isAvailable: true, price: 299, variants: [] },
            ],
        };

        assert.equal(filterServiceVisibleHierarchy(srv), null);
        assert.equal(buildServiceGroupNode(srv), null);
        assert.equal(resolveServiceOption(srv, 'base', '880000000000000000000031').code, 'SERVICE_UNAVAILABLE');
    });

    test('5 & 6. genuine active standalone service is visible/selectable and reactivation restores visibility', () => {
        const standalone = {
            _id: '770000000000000000000006',
            title: 'Inspection Visit',
            categoryId: catDoc,
            category: 'Plumbers',
            provider: PROV_ID,
            price: 149,
            isActive: true,
            isApproved: true,
            subServices: [],
            variants: [],
        };
        assert.ok(filterServiceVisibleHierarchy(standalone));
        assert.equal(buildServiceGroupNode(standalone).subServices[0].subServiceId, 'base');
        assert.equal(resolveServiceOption(standalone, 'base').option.unitPrice, 149);

        // Disable then reactivate
        const disabled = { ...standalone, isActive: false };
        assert.equal(filterServiceVisibleHierarchy(disabled), null);
        const reactivated = { ...disabled, isActive: true };
        assert.ok(filterServiceVisibleHierarchy(reactivated));
        assert.equal(buildServiceGroupNode(reactivated).subServices[0].price, 149);
    });
});
