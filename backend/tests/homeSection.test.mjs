import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
    validateHomeSectionInput,
    resolveHomeCard,
} from '../controllers/homeSectionController.js';

describe('homeSectionController', () => {
    it('validates home carousel settings and rejects invalid card refs or links', () => {
        const bad = validateHomeSectionInput({
            title: 'A',
            visibleCardsDesktop: 9,
            maxCards: 0,
            seeAllTo: 'https://evil.example',
        });
        assert.equal(bad.isValid, false);
        assert.ok(bad.errors.title);
        assert.ok(bad.errors.visibleCardsDesktop);
        assert.ok(bad.errors.maxCards);
        assert.ok(bad.errors.seeAllTo);

        const good = validateHomeSectionInput({
            title: 'Popular Plumbing',
            visibleCardsDesktop: 4,
            maxCards: 8,
            imagePreference: 'secondary',
            seeAllTo: '/categories/plumbers',
            cards: [
                { itemType: 'category', categoryId: '507f1f77bcf86cd799439011' },
                {
                    itemType: 'variant',
                    serviceId: '507f1f77bcf86cd799439012',
                    subServiceId: '507f1f77bcf86cd799439013',
                    variantId: '507f1f77bcf86cd799439014',
                    imagePreference: 'primary',
                },
            ],
        });
        assert.equal(good.isValid, true);
        assert.equal(good.data.cards.length, 2);
        assert.equal(good.data.imagePreference, 'secondary');
    });

    it('resolves category, service, subService, and variant cards using live images and prices', () => {
        const category = {
            _id: 'c1',
            name: 'Plumbers',
            slug: 'plumbers',
            image: '/cat-1.webp',
            secondaryImage: '/cat-2.webp',
            isActive: true,
        };
        const service = {
            _id: 's1',
            categoryId: 'c1',
            category: 'Plumbers',
            title: 'Bath Fittings',
            images: ['/srv-1.webp', '/srv-2.webp'],
            secondaryImage: '/srv-2.webp',
            isActive: true,
            isApproved: true,
            subServices: [
                {
                    _id: 'sub1',
                    title: 'Shower Installation',
                    slug: 'shower-installation',
                    image: '/sub-1.webp',
                    secondaryImage: '',
                    isActive: true,
                    isAvailable: true,
                    variants: [
                        {
                            _id: 'v1',
                            title: 'Ceiling Mounted',
                            slug: 'ceiling-mounted',
                            image: '/var-1.webp',
                            secondaryImage: '/var-2.webp',
                            price: 209,
                            isActive: true,
                            isAvailable: true,
                        },
                    ],
                },
            ],
        };

        const ctx = {
            categoryMap: new Map([['c1', category]]),
            serviceMap: new Map([['s1', service]]),
        };
        const section = { imagePreference: 'primary', hideWithoutImage: true };

        const catCard = resolveHomeCard({ itemType: 'category', categoryId: 'c1' }, section, ctx);
        assert.equal(catCard.image, '/cat-1.webp');
        assert.equal(catCard.to, '/categories/plumbers');

        const srvCard = resolveHomeCard(
            { itemType: 'service', serviceId: 's1', imagePreference: 'secondary' },
            section,
            ctx
        );
        assert.equal(srvCard.image, '/srv-2.webp');
        assert.equal(srvCard.price, 209);
        assert.equal(srvCard.isBookable, true);

        const missingSecSub = resolveHomeCard(
            { itemType: 'subService', serviceId: 's1', subServiceId: 'sub1', imagePreference: 'secondary' },
            section,
            ctx
        );
        assert.equal(missingSecSub, null);

        const varCard = resolveHomeCard(
            { itemType: 'variant', serviceId: 's1', subServiceId: 'sub1', variantId: 'v1' },
            section,
            ctx
        );
        assert.equal(varCard.title, 'Ceiling Mounted');
        assert.equal(varCard.image, '/var-1.webp');
        assert.equal(varCard.price, 209);
    });

    it('validates image gallery sections and rejects unsafe image URLs or links', () => {
        const good = validateHomeSectionInput({
            title: 'Festive Banner',
            sectionType: 'images',
            hideTitle: true,
            images: [
                { image: '/images/banner-1.webp', alt: 'Banner 1', linkTo: '/categories/plumbers' },
                { image: 'https://cdn.example.com/b2.webp', alt: 'Banner 2', linkTo: '' },
            ],
        });
        assert.equal(good.isValid, true);
        assert.equal(good.data.sectionType, 'images');
        assert.equal(good.data.hideTitle, true);
        assert.equal(good.data.images.length, 2);

        const badImg = validateHomeSectionInput({
            title: 'Bad Banner',
            sectionType: 'images',
            images: [{ image: 'javascript:alert(1)', linkTo: '' }],
        });
        assert.equal(badImg.isValid, false);
        assert.ok(badImg.errors.images);

        const badLink = validateHomeSectionInput({
            title: 'Bad Link',
            sectionType: 'images',
            images: [{ image: '/images/ok.webp', linkTo: 'https://evil.example' }],
        });
        assert.equal(badLink.isValid, false);
        assert.ok(badLink.errors.images);
    });
});
