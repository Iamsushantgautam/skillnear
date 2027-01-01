import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveServiceOption, computeAuthoritativeQuote } from '../utils/bookingPricing.js';
import { serializeBookingForProviderRequest } from '../utils/bookingSerializer.js';
import { buildDefaultFallbackRules, calculateBillingQuote } from '../services/billingEngineService.js';
import {
    resolveExactItemImagesFromService,
    hydrateItemsWithOwnImages,
} from '../utils/itemImageResolver.js';

test('resolveServiceOption preserves strict per-item primary and secondary images with zero parent fallbacks', () => {
    const service = {
        _id: '660000000000000000000001',
        title: 'Plumbing Service',
        category: 'Plumbers',
        images: ['/parent-pri.webp', '/parent-sec.webp'],
        secondaryImage: '/parent-sec.webp',
        provider: { _id: '660000000000000000000010', name: 'Pro' },
        subServices: [
            {
                _id: 'sub1',
                title: 'Washbasin Repair',
                image: '/sub-pri.webp',
                secondaryImage: '/sub-sec.webp',
                variants: [
                    { _id: 'var-empty', title: 'No Image Variant', price: 150, image: '', secondaryImage: '' },
                    { _id: 'var-both', title: 'Both Images Variant', price: 250, image: '/var-pri.webp', secondaryImage: '/var-sec.webp' },
                ],
            },
            {
                _id: 'sub-empty',
                title: 'No Image Sub',
                price: 300,
                image: '',
                secondaryImage: '',
            },
        ],
    };

    const varEmpty = resolveServiceOption(service, 'var-empty', 'sub1');
    assert.equal(varEmpty.option.image, '');
    assert.equal(varEmpty.option.secondaryImage, '');

    const varBoth = resolveServiceOption(service, 'var-both', 'sub1');
    assert.equal(varBoth.option.image, '/var-pri.webp');
    assert.equal(varBoth.option.secondaryImage, '/var-sec.webp');

    const subEmpty = resolveServiceOption(service, 'base', 'sub-empty');
    assert.equal(subEmpty.option.image, '');
    assert.equal(subEmpty.option.secondaryImage, '');

    const billingRules = buildDefaultFallbackRules({
        version: 1,
        defaultProviderCommissionBps: 1000,
        defaultCustomerTaxBps: 500,
    });
    billingRules._engine = calculateBillingQuote;

    const quote = computeAuthoritativeQuote({
        requestedItems: [
            { serviceId: service._id, subServiceId: 'sub1', variantId: 'var-both', quantity: 1 },
            { serviceId: service._id, subServiceId: 'sub1', variantId: 'var-empty', quantity: 1 },
        ],
        servicesById: new Map([[service._id, service]]),
        billingRules,
    });
    assert.equal(quote.error, undefined);
    assert.equal(quote.quote.items[0].image, '/var-pri.webp');
    assert.equal(quote.quote.items[0].secondaryImage, '/var-sec.webp');
    assert.equal(quote.quote.items[1].image, '');
    assert.equal(quote.quote.items[1].secondaryImage, '');
});

test('hydrateItemsWithOwnImages safely hydrates legacy snapshots without overwriting historical fields', () => {
    const srvId = '660000000000000000000002';
    const serviceDoc = {
        _id: srvId,
        images: ['/srv-pri.webp'],
        secondaryImage: '/srv-sec.webp',
        subServices: [
            {
                _id: 'subA',
                slug: 'sub-a',
                image: '/sub-pri.webp',
                secondaryImage: '/sub-sec.webp',
                variants: [
                    { _id: 'v1', slug: 'v-1', title: 'New Title', image: '/v1-pri.webp', secondaryImage: '/v1-sec.webp' },
                    { _id: 'v2', slug: 'v-2', title: 'No Img', image: '', secondaryImage: '' },
                ],
            },
        ],
    };

    assert.deepEqual(
        resolveExactItemImagesFromService(serviceDoc, { subServiceId: 'subA', variantId: 'v1' }),
        { image: '/v1-pri.webp', secondaryImage: '/v1-sec.webp' }
    );
    assert.deepEqual(
        resolveExactItemImagesFromService(serviceDoc, { subServiceId: 'subA', variantId: 'v2' }),
        { image: '', secondaryImage: '' }
    );

    const legacyItems = [
        {
            service: srvId,
            subServiceId: 'subA',
            variantId: 'v1',
            leafName: 'Historical Name',
            unitPrice: 123,
            quantity: 2,
        },
        {
            service: srvId,
            subServiceId: 'subA',
            variantId: 'v2',
            leafName: 'No Image Item',
            unitPrice: 456,
            quantity: 1,
        },
    ];
    const hydrated = hydrateItemsWithOwnImages(legacyItems, new Map([[srvId, serviceDoc]]));
    assert.equal(hydrated[0].image, '/v1-pri.webp');
    assert.equal(hydrated[0].secondaryImage, '/v1-sec.webp');
    assert.equal(hydrated[0].leafName, 'Historical Name');
    assert.equal(hydrated[0].unitPrice, 123);
    assert.equal(hydrated[0].quantity, 2);
    assert.equal(hydrated[1].image || '', '');
    assert.equal(hydrated[1].secondaryImage || '', '');
});

test('serializeBookingForProviderRequest keeps item image and secondaryImage fields cleanly', () => {
    const serialized = serializeBookingForProviderRequest({
        _id: '660000000000000000000099',
        status: 'confirmed',
        service: {
            _id: '660000000000000000000001',
            title: 'Plumbing',
            category: 'Plumbers',
            images: ['/parent-pri.webp'],
            categoryId: { _id: 'cat1', name: 'Plumbers', slug: 'plumbers', image: '/cat-cover.webp' },
        },
        items: [
            {
                serviceItemId: 'ITEM1',
                serviceTitle: 'Plumbing',
                variantId: 'var-both',
                variantName: 'Both Images',
                leafName: 'Both Images',
                image: '/var-pri.webp',
                secondaryImage: '/var-sec.webp',
                quantity: 1,
            },
            {
                serviceItemId: 'ITEM2',
                serviceTitle: 'Plumbing',
                variantId: 'var-empty',
                variantName: 'Empty',
                leafName: 'Empty',
                quantity: 1,
            },
        ],
    });
    assert.equal(serialized.items[0].image, '/var-pri.webp');
    assert.equal(serialized.items[0].secondaryImage, '/var-sec.webp');
    assert.equal(serialized.items[1].image, '');
    assert.equal(serialized.items[1].secondaryImage, '');
});
