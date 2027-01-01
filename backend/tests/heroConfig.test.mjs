import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
    validateHeroConfigInput,
    resolveHeroConfig,
} from '../controllers/heroConfigController.js';

describe('heroConfigController', () => {
    it('validates hero category selections, deduplicates IDs, and rejects invalid IDs', () => {
        const bad = validateHeroConfigInput({
            primaryCategories: [{ categoryId: 'not-an-objectid' }],
        });
        assert.equal(bad.isValid, false);
        assert.ok(bad.errors.primaryCategories);

        const good = validateHeroConfigInput({
            secondaryTitle: 'Smart Home Picks',
            primaryCategories: [
                { categoryId: '507f1f77bcf86cd799439011', label: 'Plumbing' },
                { categoryId: '507f1f77bcf86cd799439011', label: 'Duplicate' },
                { categoryId: '507f1f77bcf86cd799439012', label: '' },
            ],
            secondaryCategories: [
                { categoryId: '507f1f77bcf86cd799439013' },
            ],
        });
        assert.equal(good.isValid, true);
        assert.equal(good.data.primaryCategories.length, 2);
        assert.equal(good.data.primaryCategories[0].displayOrder, 0);
        assert.equal(good.data.primaryCategories[1].displayOrder, 1);
        assert.equal(good.data.secondaryTitle, 'Smart Home Picks');
    });

    it('resolves defaults using DB primary images and skips inactive categories when public', () => {
        const categories = [
            { _id: '507f1f77bcf86cd799439011', slug: 'plumbers', name: 'Plumbers', image: 'https://cdn.example/plumb.webp', isActive: true },
            { _id: '507f1f77bcf86cd799439012', slug: 'carpenters', name: 'Carpenters', image: 'https://cdn.example/carp.webp', isActive: true },
            { _id: '507f1f77bcf86cd799439013', slug: 'cleaning', name: 'Cleaning', image: 'https://cdn.example/clean.webp', isActive: false },
        ];

        const fallback = resolveHeroConfig(null, categories);
        assert.equal(fallback.configured, false);
        assert.deepEqual(fallback.primary.map((p) => p.slug), ['plumbers', 'carpenters']);
        assert.equal(fallback.primary[0].image, 'https://cdn.example/plumb.webp');

        const configured = resolveHeroConfig(
            {
                secondaryTitle: 'Quick Picks',
                primaryCategories: [
                    { categoryId: '507f1f77bcf86cd799439012', label: 'Woodwork', displayOrder: 0 },
                    { categoryId: '507f1f77bcf86cd799439013', displayOrder: 1 },
                    { categoryId: '507f1f77bcf86cd799439011', displayOrder: 2 },
                ],
                secondaryCategories: [],
            },
            categories
        );
        assert.equal(configured.configured, true);
        assert.deepEqual(configured.primary.map((p) => p.slug), ['carpenters', 'plumbers']);
        assert.equal(configured.primary[0].label, 'Woodwork');
        assert.equal(configured.secondaryTitle, 'Quick Picks');
    });
});


it('keeps distinct services in one category and excludes mismatched and inactive selections', () => {
    const [categoryId, serviceId, otherId, subServiceId] = ['507f1f77bcf86cd799439011', '507f1f77bcf86cd799439012', '507f1f77bcf86cd799439013', '507f1f77bcf86cd799439014'];
    const input = validateHeroConfigInput({ primaryCategories: [{ categoryId }, { categoryId, serviceId }, { categoryId, serviceId: otherId }, { categoryId, serviceId, subServiceId }, { categoryId, serviceId }] });
    assert.equal(input.isValid, true);
    assert.equal(input.data.primaryCategories.length, 4);
    const cats = [{ _id: categoryId, slug: 'appliance-repair', name: 'Appliances' }];
    const services = [{ _id: serviceId, categoryId, title: 'Washing Machine', subServices: [{ _id: subServiceId, title: 'Installation', image: 'installation.webp' }] }, { _id: otherId, categoryId, title: 'RO' }];
    const result = resolveHeroConfig(input.data, cats, { services });
    assert.deepEqual(result.primary.map(tile => tile.name), ['Appliances', 'Washing Machine', 'RO', 'Installation']);
    assert.equal(result.primary[3].subServiceId, subServiceId);
    assert.equal(result.primary[3].image, 'installation.webp');
    assert.equal(resolveHeroConfig(input.data, cats, { services: [services[0], { ...services[1], isActive: false }] }).primary.length, 3);
    assert.equal(resolveHeroConfig(input.data, cats, { services: [{ ...services[0], categoryId: otherId }, services[1]] }).primary.length, 2);
});
