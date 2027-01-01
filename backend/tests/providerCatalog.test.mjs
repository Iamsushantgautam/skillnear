import test from 'node:test';
import assert from 'node:assert/strict';
import {
    buildProviderUnifiedCatalog,
    resolveProviderActiveConsultation,
    isConsultationItem,
    parseConsultationKey,
} from '../utils/providerCatalog.js';

const CATEGORIES = [
    { _id: 'cat-plumb', name: 'Plumbers', slug: 'plumbers', image: '/img/plumbers.png', displayOrder: 1, isActive: true },
    { _id: 'cat-elec', name: 'Electricians', slug: 'electricians', image: '/img/electricians.png', displayOrder: 2, isActive: true },
    { _id: 'cat-off', name: 'Disabled Cat', slug: 'disabled', image: '/img/off.png', displayOrder: 3, isActive: false },
];

const SERVICES = [
    {
        _id: 'srv-bath',
        title: 'Bath Fittings',
        slug: 'bath-fittings',
        category: 'Plumbers',
        categoryId: { _id: 'cat-plumb', name: 'Plumbers', slug: 'plumbers', image: '/img/plumbers.png' },
        provider: { _id: 'admin-catalog', name: 'SkillNear' },
        images: ['/img/bath.png'],
        currency: 'INR',
        isActive: true,
        isApproved: true,
        subServices: [
            {
                _id: 'sub-acc',
                title: 'Bath Accessory Installation',
                slug: 'bath-accessory-installation',
                price: 148,
                duration: '30 min',
                isActive: true,
                isAvailable: true,
                variants: [],
            },
            {
                _id: 'sub-shower',
                title: 'Shower Installation',
                slug: 'shower-installation',
                isActive: true,
                isAvailable: true,
                variants: [
                    { _id: 'var-ceil', title: 'Ceiling Mounted', price: 209, isActive: true, isAvailable: true },
                    { _id: 'var-wall', title: 'Wall Mounted / Handheld', price: 174, isActive: true, isAvailable: true },
                    { _id: 'var-off', title: 'Inactive Variant', price: 99, isActive: false, isAvailable: false },
                ],
            },
        ],
    },
    {
        _id: 'srv-hidden',
        title: 'Hidden Service',
        slug: 'hidden',
        category: 'Plumbers',
        categoryId: { _id: 'cat-plumb', name: 'Plumbers', slug: 'plumbers' },
        isActive: false,
        isApproved: true,
        subServices: [],
    },
];

test('buildProviderUnifiedCatalog combines categories, services, variants, and active hourly offerings while filtering inactive items', () => {
    const provider = {
        _id: 'prov-1',
        providerDetails: {
            selectedServices: ['srv-bath', 'srv-hidden'],
            selectedOptions: [
                { service: 'srv-bath', subServiceId: 'sub-acc', variantId: 'base' },
                { service: 'srv-bath', subServiceId: 'sub-shower', variantId: 'var-wall' },
                { service: 'srv-bath', subServiceId: 'sub-shower', variantId: 'var-off' },
            ],
        },
    };
    const offerings = [
        {
            _id: 'off-1',
            categoryId: 'cat-plumb',
            serviceGroupId: 'srv-bath',
            subServiceId: 'sub-acc',
            variantId: 'base',
            title: 'Bath Accessory Installation',
            hourlyRateInPaise: 29900,
            minimumBookingMinutes: 60,
            isActive: true,
            isModeratedHidden: false,
        },
        {
            _id: 'off-inactive',
            categoryId: 'cat-plumb',
            serviceGroupId: 'srv-bath',
            subServiceId: 'sub-shower',
            variantId: 'var-ceil',
            title: 'Inactive Hourly',
            hourlyRateInPaise: 19900,
            isActive: false,
            isModeratedHidden: false,
        },
        {
            _id: 'off-standalone',
            categoryId: 'cat-elec',
            serviceGroupId: null,
            title: 'Home Wiring Inspection',
            hourlyRateInPaise: 34900,
            minimumBookingMinutes: 90,
            isActive: true,
            isModeratedHidden: false,
        },
        {
            _id: 'off-disabled-cat',
            categoryId: 'cat-off',
            serviceGroupId: null,
            title: 'Should Not Appear',
            hourlyRateInPaise: 10000,
            isActive: true,
            isModeratedHidden: false,
        },
    ];

    const catalog = buildProviderUnifiedCatalog({
        provider,
        offerings,
        categories: CATEGORIES,
        services: SERVICES,
    });

    assert.equal(catalog.length, 2);
    assert.equal(catalog[0].name, 'Plumbers');
    assert.equal(catalog[0].image, '/img/plumbers.png');
    assert.equal(catalog[0].serviceGroups.length, 1);

    const subs = catalog[0].serviceGroups[0].subServices;
    assert.equal(subs.length, 2);

    // Leaf sub-service without variants keeps central catalog price AND links hourly offering
    assert.equal(subs[0].title, 'Bath Accessory Installation');
    assert.equal(subs[0].price, 148);
    assert.equal(subs[0].providerId, 'admin-catalog');
    assert.equal(subs[0].hourlyOffering._id, 'off-1');
    assert.equal(subs[0].hourlyOffering.hourlyRate, 299);

    // Branch sub-service with variants keeps ONLY active offered leaf variant
    assert.equal(subs[1].title, 'Shower Installation');
    assert.equal(subs[1].hasVariants, true);
    assert.equal(subs[1].price, null);
    assert.equal(subs[1].variants.length, 1);
    assert.equal(subs[1].variants[0].title, 'Wall Mounted / Handheld');
    assert.equal(subs[1].variants[0].price, 174);
    assert.equal(subs[1].startingPrice, 174);

    // Standalone active hourly offering appears under Electricians as hourly-only
    assert.equal(catalog[1].name, 'Electricians');
    const standaloneSub = catalog[1].serviceGroups[0].subServices[0];
    assert.equal(standaloneSub.isHourlyOnly, true);
    assert.equal(standaloneSub.price, null);
    assert.equal(standaloneSub.hourlyOffering._id, 'off-standalone');
    assert.equal(standaloneSub.hourlyOffering.hourlyRate, 349);
});

test('buildProviderUnifiedCatalog returns empty array when provider has no active catalog services or offerings', () => {
    const catalog = buildProviderUnifiedCatalog({
        provider: { _id: 'prov-2', providerDetails: { selectedServices: [], selectedOptions: [] } },
        offerings: [{ _id: 'off-x', categoryId: 'cat-plumb', isActive: false }],
        categories: CATEGORIES,
        services: SERVICES,
    });
    assert.deepEqual(catalog, []);
});

test('resolveProviderActiveConsultation returns active approved consultation only and rejects disabled/unapproved/inactive entries', () => {
    const approvedProvider = {
        _id: 'prov-consult',
        name: 'Rohan Plumber',
        isActive: true,
        isBanned: false,
        providerDetails: {
            isApproved: true,
            profileVisible: true,
            categoryConsultations: [
                {
                    categoryId: 'cat-plumb',
                    categorySlug: 'plumbers',
                    categoryName: 'Plumbers',
                    enabled: true,
                    feeInPaise: 9900,
                    description: 'On-site inspection & estimate',
                },
            ],
        },
    };
    const consult = resolveProviderActiveConsultation(approvedProvider, CATEGORIES);
    assert.equal(consult.consultationId, 'consultation:prov-consult:cat-plumb');
    assert.equal(consult.title, 'Consultation & Inspection');
    assert.equal(consult.price, 99);
    assert.equal(consult.pricingBasis, 'per visit');
    assert.equal(consult.providerId, 'prov-consult');
    assert.equal(consult.isConsultation, true);
    assert.equal(isConsultationItem({ serviceId: consult.consultationId }), true);
    assert.deepEqual(parseConsultationKey(consult.consultationId), {
        providerId: 'prov-consult',
        categoryKey: 'cat-plumb',
    });

    // Disabled consultation returns null
    const disabledConsult = resolveProviderActiveConsultation(
        {
            ...approvedProvider,
            providerDetails: {
                ...approvedProvider.providerDetails,
                categoryConsultations: [{ ...approvedProvider.providerDetails.categoryConsultations[0], enabled: false }],
            },
        },
        CATEGORIES
    );
    assert.equal(disabledConsult, null);

    // Unapproved provider returns null
    const unapproved = resolveProviderActiveConsultation(
        { ...approvedProvider, providerDetails: { ...approvedProvider.providerDetails, isApproved: false } },
        CATEGORIES
    );
    assert.equal(unapproved, null);

    // Inactive category returns null
    const inactiveCat = resolveProviderActiveConsultation(
        {
            ...approvedProvider,
            providerDetails: {
                ...approvedProvider.providerDetails,
                categoryConsultations: [{ categoryId: 'cat-off', enabled: true, feeInPaise: 5000 }],
            },
        },
        CATEGORIES
    );
    assert.equal(inactiveCat, null);

    // Free consultation (₹0) is preserved accurately
    const freeConsult = resolveProviderActiveConsultation(
        {
            ...approvedProvider,
            providerDetails: {
                ...approvedProvider.providerDetails,
                categoryConsultations: [{ categoryId: 'cat-plumb', enabled: true, feeInPaise: 0 }],
            },
        },
        CATEGORIES
    );
    assert.equal(freeConsult.price, 0);
    assert.equal(freeConsult.pricingBasis, 'per visit');
});
