import test from 'node:test';
import assert from 'node:assert/strict';
import { isConsultationItem, isManualProviderConsultationItem } from '../utils/providerCatalog.js';
import { buildCategoryPayload, validateCatalogServiceInput } from '../utils/catalogHelpers.js';
import { mergeCartItemList } from '../controllers/cartController.js';
import { computeAuthoritativeQuote } from '../utils/bookingPricing.js';
import { evaluateProviderEligibility } from '../utils/bookingEligibility.js';
import {
    calculateBillingQuote,
    buildDefaultFallbackRules,
} from '../services/billingEngineService.js';
import {
    isServiceInLaunchCity,
    buildServiceLaunchCityScope,
} from '../config/launchCities.js';

const testBillingRules = buildDefaultFallbackRules({
    version: 1,
    defaultCustomerTaxBps: 500,
    defaultProviderCommissionBps: 1000,
});
testBillingRules._engine = calculateBillingQuote;

const CAT_PLUMB_ID = '507f1f77bcf86cd799439100';
const CAT_ELEC_ID = '507f1f77bcf86cd799439200';
const ADMIN_OWNER = { _id: '507f1f77bcf86cd799439001', name: 'SkillNear Catalog' };
const REG_SRV_ID = '507f1f77bcf86cd799439011';
const CONSULT_SRV_ID = '507f1f77bcf86cd799439022';
const SUB_TAP_ID = '607f1f77bcf86cd799439031';

const catPlumb = {
    _id: CAT_PLUMB_ID,
    name: 'Plumbers',
    slug: 'plumbers',
    isActive: true,
    displayOrder: 1,
};

const regularService = {
    _id: REG_SRV_ID,
    title: 'Tap & Mixer',
    slug: 'tap-and-mixer',
    category: 'Plumbers',
    categoryId: catPlumb,
    provider: ADMIN_OWNER,
    businessType: 'service',
    isCatalogManaged: true,
    isConsultation: false,
    isActive: true,
    isApproved: true,
    displayOrder: 1,
    price: 0,
    currency: 'INR',
    subServices: [
        {
            _id: SUB_TAP_ID,
            title: 'Tap repair',
            slug: 'tap-repair',
            price: 149,
            duration: '30 min',
            isActive: true,
            isAvailable: true,
            variants: [],
        },
    ],
};

const consultService = {
    _id: CONSULT_SRV_ID,
    title: 'Plumber consultation',
    slug: 'plumber-consultation',
    category: 'Plumbers',
    categoryId: catPlumb,
    provider: ADMIN_OWNER,
    businessType: 'service',
    isCatalogManaged: true,
    isConsultation: true,
    consultationFeeCovers: 'On-site inspection, fault diagnosis, and written repair estimate.',
    description: 'Assess the plumbing issue\nExplains additional work and quote before starting',
    isActive: true,
    isApproved: true,
    displayOrder: 0, // Even with lower displayOrder, consultation must appear at the end
    price: 99,
    duration: '30 min',
    currency: 'INR',
    unit: 'visit',
    images: ['/images/plumber-consult.webp'],
};

test('distinguishes manual provider consultation keys from catalog consultation services', () => {
    assert.equal(isManualProviderConsultationItem({ serviceId: 'consultation:prov-1:cat-1' }), true);
    assert.equal(isManualProviderConsultationItem({ serviceId: CONSULT_SRV_ID, variantId: 'consultation' }), true);
    assert.equal(isConsultationItem({ serviceId: 'consultation:prov-1:cat-1' }), true);

    assert.equal(
        isManualProviderConsultationItem({
            serviceId: CONSULT_SRV_ID,
            serviceGroupId: CONSULT_SRV_ID,
            variantId: 'base',
            isConsultation: true,
        }),
        false
    );
});

test('buildCategoryPayload places consultation at end and exposes consultation metadata', () => {
    const payload = buildCategoryPayload('plumbers', [consultService, regularService], catPlumb);
    assert.ok(payload);
    assert.equal(payload.serviceGroups.length, 2);
    assert.equal(payload.serviceGroups[0].serviceGroupId, REG_SRV_ID);
    assert.equal(payload.serviceGroups[0].isConsultation, false);

    const last = payload.serviceGroups[1];
    assert.equal(last.serviceGroupId, CONSULT_SRV_ID);
    assert.equal(last.isConsultation, true);
    assert.equal(last.serviceType, 'consultation');
    assert.equal(last.consultationFeeCovers, consultService.consultationFeeCovers);
    assert.equal(last.subServices[0].isConsultation, true);
    assert.equal(last.subServices[0].consultationFeeCovers, consultService.consultationFeeCovers);
    assert.equal(payload.consultation.serviceGroupId, CONSULT_SRV_ID);

    // Inactive consultation does not show up
    const inactivePayload = buildCategoryPayload(
        'plumbers',
        [regularService],
        catPlumb
    );
    assert.equal(inactivePayload.consultation, null);
    assert.equal(inactivePayload.serviceGroups.length, 1);
});

test('validateCatalogServiceInput validates consultation flags and feeCovers text', () => {
    const res = validateCatalogServiceInput({
        categoryId: CAT_PLUMB_ID,
        title: 'Plumber consultation',
        description: 'On-site inspection and quote',
        price: 99,
        duration: '30 min',
        isConsultation: true,
        consultationFeeCovers: '  Inspection and written quote  ',
    });
    assert.equal(res.isValid, true);
    assert.equal(res.data.isConsultation, true);
    assert.equal(res.data.consultationFeeCovers, 'Inspection and written quote');
});

test('cart merging allows consultation-first and services-first in the same category without blocking', () => {
    const consultLine = {
        categoryId: CAT_PLUMB_ID,
        category: 'Plumbers',
        serviceGroupId: CONSULT_SRV_ID,
        serviceId: CONSULT_SRV_ID,
        subServiceId: 'base',
        variantId: 'base',
        serviceTitle: 'Plumber consultation',
        leafName: 'Plumber consultation',
        providerId: ADMIN_OWNER._id,
        unitPrice: 99,
        isConsultation: true,
        pricingBasis: 'per visit',
        maxQuantity: 10,
    };
    const regularLine = {
        categoryId: CAT_PLUMB_ID,
        category: 'Plumbers',
        serviceGroupId: REG_SRV_ID,
        serviceId: REG_SRV_ID,
        subServiceId: SUB_TAP_ID,
        variantId: 'base',
        serviceTitle: 'Tap & Mixer',
        leafName: 'Tap repair',
        providerId: ADMIN_OWNER._id,
        unitPrice: 149,
        isConsultation: false,
        pricingBasis: '',
        maxQuantity: 10,
    };

    // Consultation first -> regular service second
    const c1 = mergeCartItemList([], consultLine, 1);
    assert.equal(c1.error, undefined);
    const c2 = mergeCartItemList(c1.items, regularLine, 1);
    assert.equal(c2.error, undefined);
    assert.equal(c2.items.length, 2);

    // Regular service first -> consultation second
    const r1 = mergeCartItemList([], regularLine, 1);
    assert.equal(r1.error, undefined);
    const r2 = mergeCartItemList(r1.items, consultLine, 1);
    assert.equal(r2.error, undefined);
    assert.equal(r2.items.length, 2);

    // Different category is still blocked
    const elecLine = {
        ...regularLine,
        categoryId: CAT_ELEC_ID,
        category: 'Electricians',
        serviceId: '507f1f77bcf86cd799439088',
        serviceGroupId: '507f1f77bcf86cd799439088',
    };
    const diff = mergeCartItemList(c1.items, elecLine, 1);
    assert.equal(diff.code, 'DIFFERENT_CATEGORY');
});

test('computeAuthoritativeQuote quotes consultation alone and mixed with regular services (both orders)', () => {
    const servicesById = new Map([
        [REG_SRV_ID, regularService],
        [CONSULT_SRV_ID, consultService],
    ]);

    // Consultation alone with tampered price
    const solo = computeAuthoritativeQuote({
        requestedItems: [
            {
                serviceId: CONSULT_SRV_ID,
                subServiceId: 'base',
                variantId: 'base',
                quantity: 1,
                expectedUnitPrice: 1,
            },
        ],
        servicesById,
        billingRules: testBillingRules,
    });
    assert.equal(solo.error, undefined);
    assert.equal(solo.hasChanges, true);
    assert.equal(solo.quote.subtotal, 99);
    assert.equal(solo.quote.items[0].isConsultation, true);
    assert.equal(solo.quote.items[0].pricingBasis, 'per visit');

    // Consultation + regular (consultation first)
    const mixA = computeAuthoritativeQuote({
        requestedItems: [
            { serviceId: CONSULT_SRV_ID, subServiceId: 'base', variantId: 'base', quantity: 1 },
            { serviceId: REG_SRV_ID, subServiceId: SUB_TAP_ID, variantId: 'base', quantity: 2 },
        ],
        servicesById,
        billingRules: testBillingRules,
    });
    assert.equal(mixA.error, undefined);
    assert.equal(mixA.quote.subtotal, 99 + 298);
    assert.equal(mixA.quote.items.length, 2);

    // Regular + consultation (services first)
    const mixB = computeAuthoritativeQuote({
        requestedItems: [
            { serviceId: REG_SRV_ID, subServiceId: SUB_TAP_ID, variantId: 'base', quantity: 2 },
            { serviceId: CONSULT_SRV_ID, subServiceId: 'base', variantId: 'base', quantity: 1 },
        ],
        servicesById,
        billingRules: testBillingRules,
    });
    assert.equal(mixB.error, undefined);
    assert.equal(mixB.quote.subtotal, mixA.quote.subtotal);
    assert.equal(mixB.quote.totalPrice, mixA.quote.totalPrice);
});

test('matching matches consultation requests strictly to eligible verified providers of the same category', () => {
    const servicesById = new Map([
        [REG_SRV_ID, regularService],
        [CONSULT_SRV_ID, consultService],
    ]);

    const address = { city: 'Lucknow', pincode: '226010', lat: 26.85, lng: 80.99 };
    const baseProv = {
        role: 'provider',
        isBanned: false,
        isActive: true,
        address: { city: 'Lucknow', pincode: '226010' },
        geoCoordinates: { type: 'Point', coordinates: [80.99, 26.85] },
    };

    const plumbWithConsult = {
        ...baseProv,
        _id: '507f1f77bcf86cd799439501',
        providerDetails: {
            isApproved: true,
            availability: true,
            enabledBookingModes: ['FIXED_PRICE'],
            selectedCategoryIds: [CAT_PLUMB_ID],
            selectedServices: [REG_SRV_ID],
            selectedOptions: [{ service: REG_SRV_ID, subServiceId: SUB_TAP_ID, variantId: 'base' }],
            categoryConsultations: [{ categoryId: CAT_PLUMB_ID, enabled: true, feeInPaise: 9900 }],
        },
    };
    const plumbNoConsult = {
        ...baseProv,
        _id: '507f1f77bcf86cd799439502',
        providerDetails: {
            ...plumbWithConsult.providerDetails,
            categoryConsultations: [{ categoryId: CAT_PLUMB_ID, enabled: false, feeInPaise: 9900 }],
        },
    };
    const elecWithConsult = {
        ...baseProv,
        _id: '507f1f77bcf86cd799439503',
        providerDetails: {
            isApproved: true,
            availability: true,
            enabledBookingModes: ['FIXED_PRICE'],
            selectedCategoryIds: [CAT_ELEC_ID],
            selectedServices: [],
            selectedOptions: [],
            categoryConsultations: [{ categoryId: CAT_ELEC_ID, enabled: true, feeInPaise: 9900 }],
        },
    };

    const consultOnlyBooking = {
        user: '507f1f77bcf86cd799439999',
        bookingMode: 'FIXED_PRICE',
        address,
        items: [
            {
                service: CONSULT_SRV_ID,
                categoryId: CAT_PLUMB_ID,
                subServiceId: 'base',
                variantId: 'base',
                isConsultation: true,
                quantity: 1,
            },
        ],
    };

    assert.equal(evaluateProviderEligibility(plumbWithConsult, consultOnlyBooking, servicesById).eligible, true);
    assert.equal(evaluateProviderEligibility(plumbNoConsult, consultOnlyBooking, servicesById).eligible, false);
    assert.equal(evaluateProviderEligibility(elecWithConsult, consultOnlyBooking, servicesById).eligible, false);

    // Mixed booking (consultation + tap repair) matches only plumber offering BOTH
    const mixedBooking = {
        ...consultOnlyBooking,
        items: [
            ...consultOnlyBooking.items,
            {
                service: REG_SRV_ID,
                categoryId: CAT_PLUMB_ID,
                subServiceId: SUB_TAP_ID,
                variantId: 'base',
                isConsultation: false,
                quantity: 1,
            },
        ],
    };
    assert.equal(evaluateProviderEligibility(plumbWithConsult, mixedBooking, servicesById).eligible, true);
    assert.equal(evaluateProviderEligibility(plumbNoConsult, mixedBooking, servicesById).eligible, false);
    assert.equal(evaluateProviderEligibility(elecWithConsult, mixedBooking, servicesById).eligible, false);
});

test('launch-city scope applies strictly to geographically anchored entities (shops) without using isCatalogManaged or supportedLocations', () => {
    const scope = buildServiceLaunchCityScope();
    assert.equal(Array.isArray(scope), true);
    assert.equal(scope.some((clause) => Array.isArray(clause.$and)), false);

    // Local shops must NOT match via supportedLocations alone
    assert.equal(
        isServiceInLaunchCity({
            businessType: 'shop',
            isCatalogManaged: false,
            supportedLocations: ['Lucknow'],
            location: { isRemote: false },
            coveragePincodes: [],
        }),
        false
    );

    // Local shop with explicit Lucknow location remains included
    assert.equal(
        isServiceInLaunchCity({
            businessType: 'shop',
            isCatalogManaged: false,
            supportedLocations: ['Lucknow'],
            location: { city: 'Lucknow', zipCode: '226010' },
            coveragePincodes: ['226010'],
        }),
        true
    );

    // SupportedLocations alone never satisfies geographic launch-city matching
    assert.equal(
        isServiceInLaunchCity({
            businessType: 'service',
            isCatalogManaged: true,
            supportedLocations: ['Lucknow'],
            location: {},
            coveragePincodes: [],
        }),
        false
    );

    // Non-launch city location returns false
    assert.equal(
        isServiceInLaunchCity({
            businessType: 'shop',
            location: { city: 'Delhi', zipCode: '110001' },
            coveragePincodes: [],
        }),
        false
    );
});
