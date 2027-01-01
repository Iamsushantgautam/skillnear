import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
    slugifyCategory,
    escapeRegex,
    getServiceLowestPrice,
    buildCategoryCatalog,
    buildCategoryPayload,
    validateCategoryInput,
    validateCatalogServiceInput,
} from '../utils/catalogHelpers.js';

describe('catalogHelpers', () => {
    it('builds dynamic categories from real service documents without hardcoded lists', () => {
        const services = [
            {
                _id: 's1',
                title: 'Threading Services',
                category: 'Salon & Grooming',
                currency: 'INR',
                images: ['https://example.com/salon.jpg'],
                businessType: 'service',
                variants: [
                    { _id: 'v1', name: 'Eyebrows', price: 49, isAvailable: true },
                    { _id: 'v2', name: 'Full face', price: 199, isAvailable: true },
                ],
            },
            {
                _id: 's2',
                title: 'Tap Repair',
                category: 'Plumbers',
                currency: 'INR',
                price: 149,
                images: ['https://example.com/plumbing.jpg'],
                businessType: 'service',
            },
            {
                _id: 's3',
                title: 'Pipe Fitting',
                category: 'Plumbers',
                currency: 'INR',
                price: 299,
                businessType: 'service',
            },
        ];

        const categories = buildCategoryCatalog(services);
        assert.equal(categories.length, 2);
        assert.equal(categories[0].categoryId, 'plumbers');
        assert.equal(categories[0].serviceCount, 2);
        assert.equal(categories[0].startingPrice, 149);
        assert.equal(categories[1].categoryId, 'salon-grooming');
        assert.equal(categories[1].optionCount, 2);
        assert.equal(categories[1].startingPrice, 49);

        const payload = buildCategoryPayload('salon-grooming', services);
        assert.equal(payload.services.length, 1);
        assert.equal(payload.services[0]._id, 's1');
        assert.equal(buildCategoryPayload('nonexistent', services), null);
    });

    it('ignores unavailable variants when computing lowest category price', () => {
        const price = getServiceLowestPrice({
            variants: [
                { price: 10, isAvailable: false },
                { price: 120, isAvailable: true },
            ],
        });
        assert.equal(price, 120);
        assert.equal(slugifyCategory('AC Repair & Service'), 'ac-repair-service');
    });

    it('respects Category displayOrder, disabled status, and includeEmpty flag', () => {
        const categoryDocs = [
            { _id: 'c1', name: 'Cleaning', slug: 'cleaning', displayOrder: 2, isActive: true, description: 'Home cleaning' },
            { _id: 'c2', name: 'Plumbing', slug: 'plumbing', displayOrder: 0, isActive: true, description: 'Pipe repairs' },
            { _id: 'c3', name: 'Disabled Cat', slug: 'disabled-cat', displayOrder: 1, isActive: false },
        ];
        const services = [
            { _id: 's1', title: 'Bath Clean', category: 'Cleaning', categoryId: 'c1', price: 499, displayOrder: 2 },
            { _id: 's2', title: 'Sofa Clean', category: 'Cleaning', categoryId: 'c1', price: 799, displayOrder: 1 },
            { _id: 's3', title: 'Hidden Service', category: 'Disabled Cat', categoryId: 'c3', price: 99 },
        ];

        const nonEmpty = buildCategoryCatalog(services, categoryDocs, { includeEmpty: false });
        assert.equal(nonEmpty.length, 1);
        assert.equal(nonEmpty[0].slug, 'cleaning');

        const withEmpty = buildCategoryCatalog(services, categoryDocs, { includeEmpty: true });
        assert.equal(withEmpty.length, 2);
        assert.equal(withEmpty[0].slug, 'plumbing');
        assert.equal(withEmpty[1].slug, 'cleaning');

        const payload = buildCategoryPayload('cleaning', services, categoryDocs[0]);
        assert.equal(payload.services.length, 2);
        assert.equal(payload.services[0]._id, 's2'); // sorted by displayOrder ASC
        assert.equal(buildCategoryPayload('disabled-cat', services, categoryDocs[2]), null);
        assert.equal(buildCategoryPayload('plumbing', services, categoryDocs[1]).services.length, 0);
    });

    it('validates category and service payloads safely', () => {
        const badCat = validateCategoryInput({ name: 'A', image: 'javascript:alert(1)' });
        assert.equal(badCat.isValid, false);
        assert.ok(badCat.errors.name);
        assert.ok(badCat.errors.image);

        const goodCat = validateCategoryInput({
            name: "Women's Salon & Spa",
            description: 'Salon services',
            image: 'https://cdn.example.com/salon.webp',
            displayOrder: 3,
        });
        assert.equal(goodCat.isValid, true);
        assert.equal(goodCat.data.slug, 'women-s-salon-spa');

        const badSrv = validateCatalogServiceInput({
            title: 'Tap repair',
            description: 'Fix leaking tap',
            categoryId: 'not-an-id',
        });
        assert.equal(badSrv.isValid, false);
        assert.ok(badSrv.errors.categoryId);
        assert.ok(badSrv.errors.price);

        const variantSrv = validateCatalogServiceInput({
            title: 'Threading',
            description: 'Precision threading options',
            categoryId: '507f1f77bcf86cd799439011',
            variants: [
                { _id: '607f1f77bcf86cd799439001', name: 'Eyebrows', price: 49, duration: '15 min' },
                { name: 'Full face', price: 199, duration: '30 min' },
            ],
        });
        assert.equal(variantSrv.isValid, true);
        assert.equal(variantSrv.data.price, 49);
        assert.equal(variantSrv.data.priceType, 'starting_at');
        assert.equal(variantSrv.data.variants[0]._id, '607f1f77bcf86cd799439001');
        assert.equal(variantSrv.data.currency, 'INR');
    });

    it('supports secondary cover images and safe relative file paths across catalog levels', () => {
        const catOk = validateCategoryInput({
            name: 'Salon',
            image: '/images/salon-primary.webp',
            secondaryImage: 'assets/salon-cover.webp',
        });
        assert.equal(catOk.isValid, true);
        assert.equal(catOk.data.image, '/images/salon-primary.webp');
        assert.equal(catOk.data.secondaryImage, 'assets/salon-cover.webp');

        const catBad = validateCategoryInput({
            name: 'Salon',
            secondaryImage: 'D:\\secret\\image.png',
        });
        assert.equal(catBad.isValid, false);
        assert.ok(catBad.errors.secondaryImage);

        const srvOk = validateCatalogServiceInput({
            title: 'Bath Fittings',
            description: 'Bath fittings & showers',
            categoryId: '507f1f77bcf86cd799439011',
            image: '/images/bath-1.webp',
            secondaryImage: '/images/bath-2.webp',
            price: 148,
            subServices: [
                {
                    title: 'Shower Installation',
                    image: '/images/shower-1.webp',
                    secondaryImage: '/images/shower-2.webp',
                    variants: [
                        {
                            title: 'Ceiling Mounted',
                            image: '/images/ceiling-1.webp',
                            secondaryImage: '/images/ceiling-2.webp',
                            price: 209,
                        },
                    ],
                },
            ],
        });
        assert.equal(srvOk.isValid, true);
        assert.deepEqual(srvOk.data.images, ['/images/bath-1.webp', '/images/bath-2.webp']);
        assert.equal(srvOk.data.secondaryImage, '/images/bath-2.webp');
        assert.equal(srvOk.data.subServices[0].secondaryImage, '/images/shower-2.webp');
        assert.equal(srvOk.data.subServices[0].variants[0].secondaryImage, '/images/ceiling-2.webp');

        const srvBadSub = validateCatalogServiceInput({
            title: 'Bath Fittings',
            description: 'Bath fittings & showers',
            categoryId: '507f1f77bcf86cd799439011',
            price: 148,
            subServices: [
                { title: 'Bad Sub', secondaryImage: '../etc/passwd' },
            ],
        });
        assert.equal(srvBadSub.isValid, false);
        assert.ok(srvBadSub.errors.subServices);
    });

    it('escapes regex characters safely and derives subCategories from real services', () => {
        assert.equal(escapeRegex('AC (Split) + Repair?'), 'AC \\(Split\\) \\+ Repair\\?');

        const services = [
            { _id: 's1', title: 'Tap repair', category: 'Plumbing', subCategory: 'Taps & Mixers', price: 149 },
            { _id: 's2', title: 'Tap replacement', category: 'Plumbing', subCategory: 'Taps & Mixers', price: 249 },
            { _id: 's3', title: 'Sink blockage', category: 'Plumbing', subCategory: 'Drainage', price: 349 },
        ];
        const payload = buildCategoryPayload('plumbing', services);
        assert.equal(payload.subCategories.length, 2);
        assert.equal(payload.subCategories[0].name, 'Drainage');
        assert.equal(payload.subCategories[0].serviceCount, 1);
        assert.equal(payload.subCategories[1].name, 'Taps & Mixers');
        assert.equal(payload.subCategories[1].serviceCount, 2);
    });
});
