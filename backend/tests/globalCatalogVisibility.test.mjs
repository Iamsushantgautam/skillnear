import test from 'node:test';
import assert from 'node:assert/strict';
import Category from '../models/Category.js';
import Service from '../models/Service.js';
import HomeSection from '../models/HomeSection.js';
import {
    getCatalogCategories,
    getCatalogCategoryById,
    getSubServiceById,
} from '../controllers/catalogController.js';
import { getServices } from '../controllers/serviceController.js';
import { getPublicHomeSections } from '../controllers/homeSectionController.js';
import { buildServiceGroupNode } from '../utils/catalogHelpers.js';
import { computeAuthoritativeQuote } from '../utils/bookingPricing.js';
import { evaluateProviderEligibility } from '../utils/bookingEligibility.js';
import {
    calculateBillingQuote,
    buildDefaultFallbackRules,
} from '../services/billingEngineService.js';

const CARPENTER_CAT_ID = '6b32b5df7f513a0130e7701e';
const NEW_CAT_ID = '6b32b5df7f513a0130e77099';
const DISABLED_CAT_ID = '6b32b5df7f513a0130e77088';

const DOOR_ID = '69f8a9553fd620e11d8f9901';
const BED_ID = '69f8a9553fd620e11d8f9902';
const HANGER_ID = '69f8a9553fd620e11d8f99a8';
const HANGER_SUB_1 = '69f8a9553fd620e11d8f99b1';
const HANGER_SUB_2 = '69f8a9553fd620e11d8f99b2';
const INACTIVE_PARENT_ID = '69f8a9553fd620e11d8f9903';
const ALL_INACTIVE_SUBS_ID = '69f8a9553fd620e11d8f9904';
const UNAPPROVED_ID = '69f8a9553fd620e11d8f9905';
const DELETED_ID = '69f8a9553fd620e11d8f9906';
const SHOP_LKO_ID = '69f8a9553fd620e11d8f9907';
const SHOP_DELHI_ID = '69f8a9553fd620e11d8f9908';
const NEW_CAT_SRV_ID = '69f8a9553fd620e11d8f9909';
const DISABLED_CAT_SRV_ID = '69f8a9553fd620e11d8f9910';
const PROVIDER_DOC_ID = '69f8a9553fd620e11d8f9999';
const PROF_CARPENTER_ID = '69f8a9553fd620e11d8f9988';

const billingRules = buildDefaultFallbackRules({
    version: 1,
    defaultCustomerTaxBps: 500,
    defaultProviderCommissionBps: 1000,
});
billingRules._engine = calculateBillingQuote;

const makeRes = () => {
    const res = {
        statusCode: 200,
        body: null,
        headers: {},
        set(k, v) {
            this.headers[k] = v;
            return this;
        },
        status(code) {
            this.statusCode = code;
            return this;
        },
        json(payload) {
            this.body = payload;
            return this;
        },
    };
    return res;
};

const matchesRegex = (val, rx) => {
    if (val === undefined || val === null) return false;
    if (Array.isArray(val)) return val.some((entry) => matchesRegex(entry, rx));
    const re = new RegExp(rx.$regex, rx.$options || '');
    return re.test(String(val));
};

const getByPath = (obj, path) =>
    path.split('.').reduce((acc, part) => (acc == null ? undefined : acc[part]), obj);

const matchesFilter = (doc, filter = {}) => {
    if (!filter || typeof filter !== 'object') return true;
    for (const [k, cond] of Object.entries(filter)) {
        if (k === '$and') {
            if (!cond.every((c) => matchesFilter(doc, c))) return false;
            continue;
        }
        if (k === '$or') {
            if (!cond.some((c) => matchesFilter(doc, c))) return false;
            continue;
        }
        const val = getByPath(doc, k);
        if (cond && typeof cond === 'object' && !Array.isArray(cond) && !(cond instanceof RegExp)) {
            if ('$ne' in cond) {
                const cmp = val && typeof val === 'object' && val._id ? String(val._id) : val;
                if (cmp === cond.$ne) return false;
            }
            if ('$in' in cond) {
                const cmp = val && typeof val === 'object' && val._id ? String(val._id) : val;
                if (!cond.$in.map(String).includes(String(cmp))) return false;
            }
            if ('$regex' in cond) {
                if (!matchesRegex(val, cond)) return false;
            }
        } else {
            const cmp = val && typeof val === 'object' && val._id ? String(val._id) : val;
            if (String(cmp) !== String(cond)) return false;
        }
    }
    return true;
};

const makeChain = (rows) => {
    const chain = {
        select() { return chain; },
        populate() { return chain; },
        sort() { return chain; },
        lean: async () => rows,
    };
    return chain;
};

const categoriesFixture = [
    { _id: CARPENTER_CAT_ID, name: 'Carpenters', slug: 'carpenters', isActive: true, displayOrder: 1 },
    { _id: NEW_CAT_ID, name: 'Solar Care', slug: 'solar-care', isActive: true, displayOrder: 2 },
    { _id: DISABLED_CAT_ID, name: 'Archived Cat', slug: 'archived-cat', isActive: false, displayOrder: 3 },
];

const servicesFixture = [
    {
        _id: DOOR_ID,
        title: 'Door',
        category: 'Carpenters',
        categoryId: { _id: CARPENTER_CAT_ID, name: 'Carpenters', slug: 'carpenters', isActive: true },
        provider: { _id: PROVIDER_DOC_ID, name: 'SkillNear Catalog' },
        businessType: 'service',
        isActive: true,
        isApproved: true,
        isDeleted: false,
        isCatalogManaged: true,
        supportedLocations: ['Lucknow'],
        location: { city: 'Lucknow', zipCode: '226010' },
        coveragePincodes: ['226010'],
        displayOrder: 1,
        eligibleProfessionIds: [PROF_CARPENTER_ID],
        subServices: [
            { _id: '69f8a9553fd620e11d8f99d1', title: 'Major door repair', slug: 'major-door-repair', price: 299, isActive: true, isAvailable: true, variants: [] },
        ],
    },
    {
        _id: BED_ID,
        title: 'Bed',
        category: 'Carpenters',
        categoryId: { _id: CARPENTER_CAT_ID, name: 'Carpenters', slug: 'carpenters', isActive: true },
        provider: { _id: PROVIDER_DOC_ID, name: 'SkillNear Catalog' },
        businessType: 'service',
        isActive: true,
        isApproved: true,
        isDeleted: false,
        isCatalogManaged: true,
        supportedLocations: ['Kanpur'],
        location: { city: 'Kanpur', zipCode: '208001' },
        coveragePincodes: [],
        displayOrder: 2,
        eligibleProfessionIds: [PROF_CARPENTER_ID],
        subServices: [
            { _id: '69f8a9553fd620e11d8f99b9', title: 'Bed frame fix', slug: 'bed-frame-fix', price: 399, isActive: true, isAvailable: true, supportedLocations: ['Kanpur'], variants: [] },
            { _id: '69f8a9553fd620e11d8f99ba', title: 'Inactive bed sub', slug: 'inactive-bed-sub', price: 199, isActive: false, isAvailable: true, variants: [{ _id: '69f8a9553fd620e11d8f99bb', title: 'Hidden variant', price: 99, isActive: true, isAvailable: true }] },
        ],
    },
    // Exact reproduction of the live Clothes hanger legacy record
    {
        _id: HANGER_ID,
        title: 'Clothes hanger',
        category: 'Carpenters',
        categoryId: { _id: CARPENTER_CAT_ID, name: 'Carpenters', slug: 'carpenters', isActive: true },
        provider: { _id: PROVIDER_DOC_ID, name: 'SkillNear Catalog' },
        businessType: 'service',
        isActive: true,
        isApproved: true,
        isDeleted: false,
        isCatalogManaged: false,
        supportedLocations: [],
        location: {},
        coveragePincodes: [],
        displayOrder: 3,
        eligibleProfessionIds: [PROF_CARPENTER_ID],
        subServices: [
            { _id: HANGER_SUB_1, title: 'Wall-mounted hanger installation', slug: 'wall-mounted-hanger-installation', price: 149, isActive: true, isAvailable: true, variants: [] },
            { _id: HANGER_SUB_2, title: 'Ceiling clothes hanger installation', slug: 'ceiling-clothes-hanger-installation', price: 249, isActive: true, isAvailable: true, variants: [] },
        ],
    },
    {
        _id: INACTIVE_PARENT_ID,
        title: 'Inactive Cabinet',
        category: 'Carpenters',
        categoryId: { _id: CARPENTER_CAT_ID, name: 'Carpenters', slug: 'carpenters', isActive: true },
        businessType: 'service',
        isActive: false,
        isApproved: true,
        isDeleted: false,
        subServices: [
            { _id: '69f8a9553fd620e11d8f99c1', title: 'Child under inactive parent', price: 99, isActive: true, isAvailable: true, variants: [] },
        ],
    },
    {
        _id: ALL_INACTIVE_SUBS_ID,
        title: 'All Disabled Subs',
        category: 'Carpenters',
        categoryId: { _id: CARPENTER_CAT_ID, name: 'Carpenters', slug: 'carpenters', isActive: true },
        businessType: 'service',
        isActive: true,
        isApproved: true,
        isDeleted: false,
        price: 199,
        subServices: [
            { _id: '69f8a9553fd620e11d8f99c2', title: 'Disabled A', price: 99, isActive: false, isAvailable: true, variants: [] },
        ],
    },
    {
        _id: UNAPPROVED_ID,
        title: 'Pending Approval Table',
        category: 'Carpenters',
        categoryId: { _id: CARPENTER_CAT_ID, name: 'Carpenters', slug: 'carpenters', isActive: true },
        businessType: 'service',
        isActive: true,
        isApproved: false,
        isDeleted: false,
        price: 499,
        subServices: [],
    },
    {
        _id: DELETED_ID,
        title: 'Deleted Rack',
        category: 'Carpenters',
        categoryId: { _id: CARPENTER_CAT_ID, name: 'Carpenters', slug: 'carpenters', isActive: true },
        businessType: 'service',
        isActive: true,
        isApproved: true,
        isDeleted: true,
        price: 129,
        subServices: [],
    },
    {
        _id: SHOP_LKO_ID,
        title: 'Lucknow Timber Shop',
        category: 'Carpenters',
        categoryId: { _id: CARPENTER_CAT_ID, name: 'Carpenters', slug: 'carpenters', isActive: true },
        businessType: 'shop',
        isActive: true,
        isApproved: true,
        isDeleted: false,
        location: { city: 'Lucknow', zipCode: '226010' },
        coveragePincodes: ['226010'],
    },
    {
        _id: SHOP_DELHI_ID,
        title: 'Delhi Timber Shop',
        category: 'Carpenters',
        categoryId: { _id: CARPENTER_CAT_ID, name: 'Carpenters', slug: 'carpenters', isActive: true },
        businessType: 'shop',
        isActive: true,
        isApproved: true,
        isDeleted: false,
        location: { city: 'Delhi', zipCode: '110001' },
        coveragePincodes: ['110001'],
    },
    {
        _id: NEW_CAT_SRV_ID,
        title: 'Panel Wash',
        category: 'Solar Care',
        categoryId: { _id: NEW_CAT_ID, name: 'Solar Care', slug: 'solar-care', isActive: true },
        provider: { _id: PROVIDER_DOC_ID, name: 'SkillNear Catalog' },
        businessType: 'service',
        isActive: true,
        isApproved: true,
        isDeleted: false,
        isCatalogManaged: false,
        supportedLocations: [],
        location: {},
        price: 599,
        subServices: [],
    },
    {
        _id: DISABLED_CAT_SRV_ID,
        title: 'Old Service',
        category: 'Archived Cat',
        categoryId: { _id: DISABLED_CAT_ID, name: 'Archived Cat', slug: 'archived-cat', isActive: false },
        businessType: 'service',
        isActive: true,
        isApproved: true,
        isDeleted: false,
        price: 299,
        subServices: [],
    },
];

test('global catalog endpoints return identical active catalog including Clothes hanger across locations and exclude inactive/deleted/shops', async () => {
    const origCatFind = Category.find;
    const origCatFindOne = Category.findOne;
    const origSrvFind = Service.find;
    const origSrvFindById = Service.findById;

    Category.find = (filter) => makeChain(categoriesFixture.filter((c) => matchesFilter(c, filter)));
    Category.findOne = (filter) => makeChain(categoriesFixture.find((c) => matchesFilter(c, filter)) || null);
    Service.find = (filter) => makeChain(servicesFixture.filter((s) => matchesFilter(s, filter)));
    Service.findById = (id) => makeChain(servicesFixture.find((s) => String(s._id) === String(id)) || null);

    try {
        const queries = [
            {},
            { pincode: '226001' },
            { pincode: '226010' },
            { city: 'Delhi', pincode: '110001' },
            { location: 'Mumbai' },
        ];

        const expectedCategorySlugs = ['carpenters', 'solar-care'];
        const expectedCarpenterTitles = ['Door', 'Bed', 'Clothes hanger'];

        for (const q of queries) {
            const catRes = makeRes();
            await getCatalogCategories({ query: q }, catRes);
            assert.equal(catRes.statusCode, 200);
            assert.deepEqual(catRes.body.categories.map((c) => c.slug), expectedCategorySlugs);
            const expectedCoverage = q.pincode
                ? q.pincode.startsWith('226')
                : q.location
                ? q.location.toLowerCase() === 'lucknow'
                : true;
            assert.equal(catRes.body.coverageAvailable, expectedCoverage);

            const grpRes = makeRes();
            await getCatalogCategoryById({ params: { categoryId: 'carpenters' }, query: q }, grpRes);
            assert.equal(grpRes.statusCode, 200);
            assert.deepEqual(grpRes.body.serviceGroups.map((g) => g.title), expectedCarpenterTitles);
            assert.equal(grpRes.body.coverageAvailable, expectedCoverage);

            const hanger = grpRes.body.serviceGroups.find((g) => g.title === 'Clothes hanger');
            assert.ok(hanger);
            assert.equal(hanger.subServices.length, 2);

            const bed = grpRes.body.serviceGroups.find((g) => g.title === 'Bed');
            assert.deepEqual(bed.subServices.map((s) => s.title), ['Bed frame fix']); // Kanpur sub visible; inactive sub hidden

            const srvRes = makeRes();
            await getServices({ query: q }, srvRes);
            assert.equal(srvRes.statusCode, 200);
            const titles = srvRes.body.map((s) => s.title);
            assert.ok(titles.includes('Clothes hanger'));
            assert.ok(titles.includes('Panel Wash'));
            assert.ok(!titles.includes('Inactive Cabinet'));
            assert.ok(!titles.includes('Pending Approval Table'));
            assert.ok(!titles.includes('Deleted Rack'));
            assert.ok(!titles.includes('Lucknow Timber Shop'));
            assert.ok(!titles.includes('Old Service'));
        }

        // Shops remain launch-city scoped independently from global services
        const shopLko = makeRes();
        await getServices({ query: { businessType: 'shop', pincode: '226010' } }, shopLko);
        assert.deepEqual(shopLko.body.map((s) => s.title), ['Lucknow Timber Shop']);

        const shopDelhi = makeRes();
        await getServices({ query: { businessType: 'shop', pincode: '110001' } }, shopDelhi);
        assert.deepEqual(shopDelhi.body, []);

        // Inactive parent and soft-deleted service are rejected by getSubServiceById and buildServiceGroupNode
        assert.equal(buildServiceGroupNode(servicesFixture.find((s) => s._id === INACTIVE_PARENT_ID)), null);
        assert.equal(buildServiceGroupNode(servicesFixture.find((s) => s._id === DELETED_ID)), null);
        assert.equal(buildServiceGroupNode(servicesFixture.find((s) => s._id === UNAPPROVED_ID)), null);
        assert.equal(buildServiceGroupNode(servicesFixture.find((s) => s._id === ALL_INACTIVE_SUBS_ID)).subServices.length, 0);

        const delSubRes = makeRes();
        await getSubServiceById({ params: { groupId: DELETED_ID, subServiceId: 'base' }, query: {} }, delSubRes);
        assert.equal(delSubRes.statusCode, 404);
    } finally {
        Category.find = origCatFind;
        Category.findOne = origCatFindOne;
        Service.find = origSrvFind;
        Service.findById = origSrvFindById;
    }
});

test('getPublicHomeSections excludes inactive sub-services, variants under inactive parents, and soft-deleted services', async () => {
    const origCount = HomeSection.countDocuments;
    const origSecFind = HomeSection.find;
    const origCatFind = Category.find;
    const origSrvFind = Service.find;

    HomeSection.countDocuments = async () => 1;
    HomeSection.find = () => makeChain([
        {
            _id: 'sec-1',
            title: 'Popular Services',
            sectionType: 'cards',
            isActive: true,
            hideWithoutImage: false,
            cards: [
                { _id: 'c1', itemType: 'subService', serviceId: HANGER_ID, subServiceId: HANGER_SUB_1 },
                { _id: 'c2', itemType: 'subService', serviceId: BED_ID, subServiceId: '69f8a9553fd620e11d8f99ba' }, // inactive sub
                { _id: 'c3', itemType: 'variant', serviceId: BED_ID, subServiceId: '69f8a9553fd620e11d8f99ba', variantId: '69f8a9553fd620e11d8f99bb' }, // child of inactive sub
                { _id: 'c4', itemType: 'service', serviceId: DELETED_ID }, // soft-deleted
            ],
        },
    ]);
    Category.find = () => makeChain(categoriesFixture);
    Service.find = (filter) => makeChain(servicesFixture.filter((s) => matchesFilter(s, filter)));

    try {
        const res = makeRes();
        await getPublicHomeSections({ query: {} }, res);
        assert.equal(res.statusCode, 200);
        assert.equal(res.body.sections.length, 1);
        assert.deepEqual(
            res.body.sections[0].cards.map((c) => c.cardId),
            ['c1']
        );
    } finally {
        HomeSection.countDocuments = origCount;
        HomeSection.find = origSecFind;
        Category.find = origCatFind;
        Service.find = origSrvFind;
    }
});

test('booking quote accepts legacy Clothes hanger without service-level geo rules and rejects inactive/deleted/unapproved items', () => {
    const map = new Map(servicesFixture.map((s) => [String(s._id), s]));

    const okQuote = computeAuthoritativeQuote({
        requestedItems: [
            { serviceId: HANGER_ID, subServiceId: HANGER_SUB_1, variantId: 'base', quantity: 2 },
        ],
        servicesById: map,
        billingRules,
        address: { city: 'Lucknow', pincode: '226010' },
    });
    assert.equal(okQuote.hasChanges, false);
    assert.equal(okQuote.quote.subtotal, 298);

    for (const badId of [INACTIVE_PARENT_ID, UNAPPROVED_ID, DELETED_ID, DISABLED_CAT_SRV_ID]) {
        const badQuote = computeAuthoritativeQuote({
            requestedItems: [{ serviceId: badId, variantId: 'base', quantity: 1 }],
            servicesById: map,
            billingRules,
            address: { city: 'Lucknow', pincode: '226010' },
        });
        assert.equal(badQuote.changes.some((c) => c.type === 'unavailable'), true);
    }
});

test('provider matching filters strictly by coverage, availability, approval, and verified profession on the same global service', () => {
    const hangerSrv = servicesFixture.find((s) => s._id === HANGER_ID);
    const servicesById = new Map([[HANGER_ID, hangerSrv]]);
    const baseProvider = {
        _id: '69f8a9553fd620e11d8f1111',
        role: 'provider',
        isActive: true,
        isBanned: false,
        address: { city: 'Lucknow', pincode: '226010' },
        providerDetails: {
            isApproved: true,
            availability: true,
            enabledBookingModes: ['FIXED_PRICE'],
            supportedPincodes: ['226010'],
            selectedServices: [HANGER_ID],
            approvedProfessionIds: [PROF_CARPENTER_ID],
            approvedSkills: [],
        },
    };
    const item = [{ service: HANGER_ID, subServiceId: HANGER_SUB_1, variantId: 'base' }];
    const activeProfs = new Set([PROF_CARPENTER_ID]);

    assert.equal(
        evaluateProviderEligibility(
            baseProvider,
            { bookingMode: 'FIXED_PRICE', items: item, address: { city: 'Lucknow', pincode: '226010' } },
            servicesById,
            { activeProfessionIds: activeProfs, requireProfessionMapping: true }
        ).eligible,
        true
    );

    const outOfPin = evaluateProviderEligibility(
        baseProvider,
        { bookingMode: 'FIXED_PRICE', items: item, address: { city: 'Lucknow', pincode: '226201' } },
        servicesById,
        { activeProfessionIds: activeProfs, requireProfessionMapping: true }
    );
    assert.equal(outOfPin.eligible, false);
    assert.ok(outOfPin.reasons.includes('OUT_OF_SERVICE_PIN_OR_RADIUS'));

    const offlineProv = evaluateProviderEligibility(
        { ...baseProvider, providerDetails: { ...baseProvider.providerDetails, availability: false } },
        { bookingMode: 'FIXED_PRICE', items: item, address: { city: 'Lucknow', pincode: '226010' } },
        servicesById,
        { activeProfessionIds: activeProfs, requireProfessionMapping: true }
    );
    assert.equal(offlineProv.eligible, false);
    assert.ok(offlineProv.reasons.includes('UNAVAILABLE'));

    const unverifiedProf = evaluateProviderEligibility(
        { ...baseProvider, providerDetails: { ...baseProvider.providerDetails, approvedProfessionIds: [] } },
        { bookingMode: 'FIXED_PRICE', items: item, address: { city: 'Lucknow', pincode: '226010' } },
        servicesById,
        { activeProfessionIds: activeProfs, requireProfessionMapping: true }
    );
    assert.equal(unverifiedProf.eligible, false);
    assert.ok(unverifiedProf.reasons.includes('PROFESSION_MISMATCH'));
});
