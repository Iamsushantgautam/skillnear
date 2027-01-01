import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveHomeCard } from '../controllers/homeSectionController.js';

const catId = '660000000000000000000001';
const srvId = '660000000000000000000010';
const category = {
    _id: catId,
    name: 'Plumbers',
    slug: 'plumbers',
    image: '/cat-pri.webp',
    secondaryImage: '/cat-sec.webp',
    isActive: true,
};
const service = {
    _id: srvId,
    title: 'Tap Service',
    category: 'Plumbers',
    categoryId: category,
    images: ['/srv-pri.webp', '/srv-sec.webp'],
    secondaryImage: '/srv-sec.webp',
    isActive: true,
    isApproved: true,
    currency: 'INR',
    subServices: [
        {
            _id: 'sub1',
            slug: 'tap-repair',
            title: 'Tap Repair',
            image: '/sub-pri.webp',
            secondaryImage: '/sub-sec.webp',
            price: 199,
            isActive: true,
            isAvailable: true,
            variants: [],
        },
        {
            _id: 'sub-pri-only',
            slug: 'tap-pri-only',
            title: 'Tap Pri Only',
            image: '/sub-only-pri.webp',
            secondaryImage: '',
            price: 149,
            isActive: true,
            isAvailable: true,
            variants: [],
        },
        {
            _id: 'sub-sec-only',
            slug: 'tap-sec-only',
            title: 'Tap Sec Only',
            image: '',
            secondaryImage: '/sub-only-sec.webp',
            price: 179,
            isActive: true,
            isAvailable: true,
            variants: [],
        },
    ],
};
const ctx = {
    categoryMap: new Map([[catId, category]]),
    serviceMap: new Map([[srvId, service]]),
};

test('resolveHomeCard respects explicit primary, secondary, inherit, and customImage without global override', () => {
    const primarySection = { imagePreference: 'primary', hideWithoutImage: false };

    const cardPrimary = resolveHomeCard(
        { _id: 'c1', itemType: 'subService', serviceId: srvId, subServiceId: 'sub1', imagePreference: 'primary' },
        primarySection,
        ctx
    );
    assert.equal(cardPrimary.image, '/sub-pri.webp');
    assert.equal(cardPrimary.effectiveImagePreference, 'primary');

    const cardSecondary = resolveHomeCard(
        { _id: 'c2', itemType: 'subService', serviceId: srvId, subServiceId: 'sub1', imagePreference: 'secondary' },
        primarySection,
        ctx
    );
    assert.equal(cardSecondary.image, '/sub-sec.webp');
    assert.equal(cardSecondary.effectiveImagePreference, 'secondary');

    const cardInheritPrimary = resolveHomeCard(
        { _id: 'c3', itemType: 'subService', serviceId: srvId, subServiceId: 'sub1', imagePreference: 'inherit' },
        primarySection,
        ctx
    );
    assert.equal(cardInheritPrimary.image, '/sub-pri.webp');

    const cardInheritSecondary = resolveHomeCard(
        { _id: 'c4', itemType: 'subService', serviceId: srvId, subServiceId: 'sub1', imagePreference: 'inherit' },
        { imagePreference: 'secondary', hideWithoutImage: false },
        ctx
    );
    assert.equal(cardInheritSecondary.image, '/sub-sec.webp');

    const cardCustom = resolveHomeCard(
        {
            _id: 'c5',
            itemType: 'subService',
            serviceId: srvId,
            subServiceId: 'sub1',
            imagePreference: 'primary',
            customImage: '/custom-override.webp',
        },
        primarySection,
        ctx
    );
    assert.equal(cardCustom.image, '/custom-override.webp');
    assert.equal(cardCustom.customImage, '/custom-override.webp');
});

test('resolveHomeCard returns empty image when explicitly chosen image is missing (never silently swaps)', () => {
    const missingSecondary = resolveHomeCard(
        { _id: 'c6', itemType: 'subService', serviceId: srvId, subServiceId: 'sub-pri-only', imagePreference: 'secondary' },
        { imagePreference: 'primary', hideWithoutImage: false },
        ctx
    );
    assert.equal(missingSecondary.image, '');

    const missingPrimary = resolveHomeCard(
        { _id: 'c7', itemType: 'subService', serviceId: srvId, subServiceId: 'sub-sec-only', imagePreference: 'primary' },
        { imagePreference: 'secondary', hideWithoutImage: false },
        ctx
    );
    assert.equal(missingPrimary.image, '');

    const autoFallsBack = resolveHomeCard(
        { _id: 'c8', itemType: 'subService', serviceId: srvId, subServiceId: 'sub-pri-only', imagePreference: 'inherit' },
        { imagePreference: 'auto', hideWithoutImage: false },
        ctx
    );
    assert.equal(autoFallsBack.image, '/sub-only-pri.webp');

    const hiddenWhenMissing = resolveHomeCard(
        { _id: 'c9', itemType: 'subService', serviceId: srvId, subServiceId: 'sub-pri-only', imagePreference: 'secondary' },
        { imagePreference: 'primary', hideWithoutImage: true },
        ctx
    );
    assert.equal(hiddenWhenMissing, null);
});
