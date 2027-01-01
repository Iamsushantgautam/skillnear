import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCategoryCatalog } from '../utils/catalogHelpers.js';
import { resolveHeroConfig } from '../controllers/heroConfigController.js';
import { resolveHomeCard } from '../controllers/homeSectionController.js';

const ACTIVE_CAT = {
    _id: '507f1f77bcf86cd799439111',
    name: 'Plumbers',
    slug: 'plumbers',
    image: '/images/plumber.webp',
    isActive: true,
    displayOrder: 1,
};

const DISABLED_CAT = {
    _id: '507f1f77bcf86cd799439222',
    name: 'Tutors',
    slug: 'tutors',
    image: '/images/tutors.webp',
    isActive: false,
    displayOrder: 2,
};

const UNFLAGGED_CAT = {
    _id: '507f1f77bcf86cd799439333',
    name: 'Legacy Cat',
    slug: 'legacy-cat',
    displayOrder: 3,
};

test('buildCategoryCatalog strictly exposes only isActive === true categories with ObjectId categoryRefId', () => {
    const result = buildCategoryCatalog(
        [
            {
                _id: '607f1f77bcf86cd799439001',
                title: 'Math Tutor',
                category: 'Tutors',
                categoryId: DISABLED_CAT._id,
                businessType: 'service',
            },
            {
                _id: '607f1f77bcf86cd799439002',
                title: 'Legacy Item',
                category: 'Legacy Cat',
                categoryId: UNFLAGGED_CAT._id,
                businessType: 'service',
            },
        ],
        [ACTIVE_CAT, DISABLED_CAT, UNFLAGGED_CAT],
        { includeEmpty: true }
    );

    assert.equal(result.length, 1);
    assert.equal(result[0].slug, 'plumbers');
    assert.equal(result[0].categoryRefId, ACTIVE_CAT._id);
    assert.equal(result[0].isActive, true);
});

test('resolveHeroConfig omits disabled categories on public hero config', () => {
    const publicHero = resolveHeroConfig(
        {
            primaryCategories: [
                { categoryId: ACTIVE_CAT._id, displayOrder: 0 },
                { categoryId: DISABLED_CAT._id, displayOrder: 1 },
            ],
            secondaryCategories: [],
            secondaryTitle: '',
        },
        [ACTIVE_CAT, DISABLED_CAT],
        { includeInactive: false }
    );
    assert.deepEqual(
        publicHero.primary.map((t) => t.slug),
        ['plumbers']
    );
});

test('resolveHomeCard excludes disabled category cards and services in disabled categories', () => {
    const categoryMap = new Map([
        [ACTIVE_CAT._id, ACTIVE_CAT],
        [DISABLED_CAT._id, DISABLED_CAT],
    ]);
    const serviceMap = new Map([
        [
            '707f1f77bcf86cd799439001',
            {
                _id: '707f1f77bcf86cd799439001',
                title: 'Disabled Cat Service',
                category: 'Tutors',
                categoryId: DISABLED_CAT._id,
                isActive: true,
                isApproved: true,
                price: 200,
                subServices: [],
            },
        ],
    ]);

    assert.equal(
        resolveHomeCard(
            { itemType: 'category', categoryId: DISABLED_CAT._id, isActive: true },
            { imagePreference: 'primary', hideWithoutImage: false },
            { categoryMap, serviceMap }
        ),
        null
    );

    assert.equal(
        resolveHomeCard(
            { itemType: 'service', serviceId: '707f1f77bcf86cd799439001', isActive: true },
            { imagePreference: 'primary', hideWithoutImage: false },
            { categoryMap, serviceMap }
        ),
        null
    );
});
