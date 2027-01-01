import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
    isProviderEligibleForItems,
    isProviderEligibleForBookingMode,
    isProviderLocationEligible,
    isProviderEligibleForBooking,
    evaluateProviderEligibility,
    formatEligibilityReasons,
} from '../utils/bookingEligibility.js';
import Booking from '../models/Booking.js';
import User from '../models/User.js';
import Service from '../models/Service.js';
import ProviderOffering from '../models/ProviderOffering.js';
import ProviderApplication from '../models/ProviderApplication.js';
import ProviderProfession from '../models/ProviderProfession.js';
import ProviderLedgerEntry from '../models/ProviderLedgerEntry.js';
import BillingSettings from '../models/BillingSettings.js';
import { acceptBooking, getProviderBookings } from '../controllers/bookingController.js';

const CAT_PLUMBER = '660000000000000000000001';
const CAT_ELECTRIC = '660000000000000000000002';
const CAT_CARPENTER = '660000000000000000000003';
const CAT_AC = '660000000000000000000004';

const SRV_BATH = '770000000000000000000001';
const SRV_SWITCH = '770000000000000000000002';
const SRV_DOOR = '770000000000000000000003';
const SRV_AC = '770000000000000000000004';

const CUST_ID = '880000000000000000000001';

const servicesMap = new Map([
    [SRV_BATH, { _id: SRV_BATH, categoryId: { _id: CAT_PLUMBER, name: 'Plumbers', slug: 'plumbers' } }],
    [SRV_SWITCH, { _id: SRV_SWITCH, categoryId: { _id: CAT_ELECTRIC, name: 'Electricians', slug: 'electricians' } }],
    [SRV_DOOR, { _id: SRV_DOOR, categoryId: { _id: CAT_CARPENTER, name: 'Carpenters', slug: 'carpenters' } }],
    [SRV_AC, { _id: SRV_AC, categoryId: { _id: CAT_AC, name: 'AC Repair', slug: 'ac-repair' } }],
]);

const makeProvider = (id, overrides = {}) => ({
    _id: id,
    role: 'provider',
    isBanned: false,
    isActive: true,
    address: { city: 'Lucknow', pincode: '226001' },
    geoCoordinates: { type: 'Point', coordinates: [80.9462, 26.8467] },
    providerDetails: {
        isApproved: true,
        availability: true,
        enabledBookingModes: ['FIXED_PRICE', 'HOURLY_PROVIDER'],
        supportedPincodes: ['226001'],
        selectedCategories: ['plumbers'],
        selectedCategoryIds: [CAT_PLUMBER],
        selectedServices: [SRV_BATH],
        selectedOptions: [
            { service: SRV_BATH, subServiceId: 'tap-sub', variantId: 'tap-repair', variantName: 'Tap Repair' },
        ],
        ...(overrides.providerDetails || {}),
    },
    ...(overrides.root || {}),
});

const tapBooking = {
    user: CUST_ID,
    bookingMode: 'FIXED_PRICE',
    address: { city: 'Lucknow', pincode: '226001', lat: 26.8467, lng: 80.9462 },
    items: [
        {
            service: SRV_BATH,
            categoryId: CAT_PLUMBER,
            subServiceId: 'tap-sub',
            variantId: 'tap-repair',
            serviceTitle: 'Tap & Mixer',
            variantName: 'Tap Repair',
        },
    ],
};

describe('strict category-based provider matching', () => {
    it('matches only the eligible plumber offering Tap Repair and rejects electricians & carpenters', () => {
        const plumberTap = makeProvider('990000000000000000000001');
        const electrician = makeProvider('990000000000000000000002', {
            providerDetails: {
                selectedCategories: ['electricians'],
                selectedCategoryIds: [CAT_ELECTRIC],
                selectedServices: [SRV_SWITCH],
                selectedOptions: [{ service: SRV_SWITCH, variantId: 'switch-fix' }],
            },
        });
        const carpenter = makeProvider('990000000000000000000003', {
            providerDetails: {
                selectedCategories: ['carpenters'],
                selectedCategoryIds: [CAT_CARPENTER],
                selectedServices: [SRV_DOOR],
                selectedOptions: [{ service: SRV_DOOR, variantId: 'door-hinge' }],
            },
        });

        assert.equal(isProviderEligibleForBooking(plumberTap, tapBooking, servicesMap), true);
        assert.equal(isProviderEligibleForBooking(electrician, tapBooking, servicesMap), false);
        assert.equal(isProviderEligibleForBooking(carpenter, tapBooking, servicesMap), false);
    });

    it('excludes same-category plumbers without the requested service/variant and category-slug-only profiles', () => {
        const plumberShowerOnly = makeProvider('990000000000000000000004', {
            providerDetails: {
                selectedOptions: [
                    { service: SRV_BATH, subServiceId: 'shower-sub', variantId: 'shower-wall', variantName: 'Wall Shower' },
                ],
            },
        });
        const categorySlugOnly = makeProvider('990000000000000000000005', {
            providerDetails: {
                selectedCategories: ['plumbers'],
                selectedCategoryIds: [CAT_PLUMBER],
                selectedServices: [],
                selectedOptions: [],
            },
        });

        assert.equal(isProviderEligibleForBooking(plumberShowerOnly, tapBooking, servicesMap), false);
        assert.equal(isProviderEligibleForBooking(categorySlugOnly, tapBooking, servicesMap), false);
    });

    it('excludes unapproved, unavailable, banned, inactive, wrong-mode, self, and out-of-area providers', () => {
        const unapproved = makeProvider('990000000000000000000006', { providerDetails: { isApproved: false } });
        const unavailable = makeProvider('990000000000000000000007', { providerDetails: { availability: false } });
        const banned = makeProvider('990000000000000000000008', { root: { isBanned: true } });
        const inactive = makeProvider('990000000000000000000009', { root: { isActive: false } });
        const hourlyOnly = makeProvider('990000000000000000000010', { providerDetails: { enabledBookingModes: ['HOURLY_PROVIDER'] } });
        const outOfPin = makeProvider('990000000000000000000011', {
            root: {
                address: { city: 'Lucknow', pincode: '226010' },
                geoCoordinates: { type: 'Point', coordinates: [0, 0] },
            },
            providerDetails: { supportedPincodes: ['226010'] },
        });
        const selfCustomer = makeProvider(CUST_ID);

        assert.equal(isProviderEligibleForBooking(unapproved, tapBooking, servicesMap), false);
        assert.equal(isProviderEligibleForBooking(unavailable, tapBooking, servicesMap), false);
        assert.equal(isProviderEligibleForBooking(banned, tapBooking, servicesMap), false);
        assert.equal(isProviderEligibleForBooking(inactive, tapBooking, servicesMap), false);
        assert.equal(isProviderEligibleForBookingMode(hourlyOnly, 'FIXED_PRICE'), false);
        assert.equal(isProviderEligibleForBooking(hourlyOnly, tapBooking, servicesMap), false);
        assert.equal(isProviderLocationEligible(outOfPin, tapBooking.address), false);
        assert.equal(isProviderEligibleForBooking(outOfPin, tapBooking, servicesMap), false);
        assert.equal(isProviderEligibleForBooking(selfCustomer, tapBooking, servicesMap), false);
    });

    it('requires a single provider to offer EVERY item in a multi-item booking', () => {
        const multiBooking = {
            ...tapBooking,
            items: [
                ...tapBooking.items,
                { service: SRV_AC, categoryId: CAT_AC, variantId: 'ac-service', serviceTitle: 'AC Service' },
            ],
        };
        const plumberOnly = makeProvider('990000000000000000000012');
        const both = makeProvider('990000000000000000000013', {
            providerDetails: {
                selectedCategoryIds: [CAT_PLUMBER, CAT_AC],
                selectedServices: [SRV_BATH, SRV_AC],
                selectedOptions: [
                    { service: SRV_BATH, subServiceId: 'tap-sub', variantId: 'tap-repair' },
                    { service: SRV_AC, variantId: 'ac-service' },
                ],
            },
        });

        assert.equal(isProviderEligibleForItems(plumberOnly, multiBooking.items, servicesMap), false);
        assert.equal(isProviderEligibleForBooking(plumberOnly, multiBooking, servicesMap), false);
        assert.equal(isProviderEligibleForBooking(both, multiBooking, servicesMap), true);
    });

    it('supports radius check strictly without relaxing category/service matching', () => {
        const farElectrician = makeProvider('990000000000000000000014', {
            root: {
                address: { city: 'Lucknow', pincode: '226020' },
                geoCoordinates: { type: 'Point', coordinates: [80.9462, 26.8467] }, // close coordinates
            },
            providerDetails: {
                supportedPincodes: [],
                selectedCategoryIds: [CAT_ELECTRIC],
                selectedServices: [SRV_SWITCH],
                selectedOptions: [{ service: SRV_SWITCH, variantId: 'switch-fix' }],
            },
        });

        assert.equal(isProviderEligibleForBooking(farElectrician, tapBooking, servicesMap, { radiusKm: 25 }), false);
    });

    it('matches descendant sub-services/variants when provider is approved at entire service-group level', () => {
        const SRV_WATER_FILTER = '770000000000000000000099';
        const localMap = new Map([
            ...servicesMap,
            [SRV_WATER_FILTER, { _id: SRV_WATER_FILTER, categoryId: { _id: CAT_PLUMBER, name: 'Plumbers', slug: 'plumbers' } }],
        ]);
        const groupApprovedPlumber = makeProvider('990000000000000000000020', {
            providerDetails: {
                selectedCategoryIds: [], // simulates legacy approved doc missing selectedCategoryIds
                selectedServices: [SRV_WATER_FILTER],
                selectedOptions: [
                    { service: SRV_WATER_FILTER, subServiceId: '', variantId: 'base', variantName: 'Water Filter' },
                ],
            },
        });
        const descendantBooking = {
            ...tapBooking,
            items: [
                {
                    service: SRV_WATER_FILTER,
                    categoryId: CAT_PLUMBER,
                    subServiceId: '6b32c554a01a0fd8bd49f94b',
                    variantId: '6b32c554a01a0fd8bd49f94b',
                    serviceTitle: 'Water Filter',
                    variantName: 'Shower filter installation',
                },
            ],
        };
        assert.equal(isProviderEligibleForBooking(groupApprovedPlumber, descendantBooking, localMap), true);
        // Must NEVER leak to unrelated category or service group
        assert.equal(isProviderEligibleForBooking(groupApprovedPlumber, tapBooking, localMap), false);
    });

    it('uses active ProviderOffering records and approved serviceLocations radius [lng, lat]', () => {
        const offeringOnlyPlumber = makeProvider('990000000000000000000021', {
            root: {
                address: { city: 'Lucknow', pincode: '226001' },
                geoCoordinates: { type: 'Point', coordinates: [80.9462, 26.8467] },
            },
            providerDetails: {
                supportedPincodes: ['226001', '226020'],
                selectedServices: [], // legacy User doc missing selectedServices
                selectedOptions: [],
            },
        });
        const activeOfferings = [
            {
                categoryId: CAT_PLUMBER,
                serviceGroupId: SRV_BATH,
                subServiceId: 'tap-sub',
                variantId: 'tap-repair',
                isActive: true,
                isModeratedHidden: false,
            },
        ];
        const extraServiceLocations = [
            {
                pincode: '226020',
                radiusKm: 5,
                coordinates: { type: 'Point', coordinates: [80.9412, 26.8982] }, // Aliganj [lng, lat]
            },
        ];
        // Customer in Jankipuram/Madiyanva (226021) within radius of Aliganj coordinates
        const nearbyBooking = {
            ...tapBooking,
            address: { city: 'Lucknow', pincode: '226021', lat: 26.912, lng: 80.925 },
        };
        const evalOk = evaluateProviderEligibility(offeringOnlyPlumber, nearbyBooking, servicesMap, {
            offerings: activeOfferings,
            extraServiceLocations,
        });
        assert.equal(evalOk.eligible, true);
        assert.ok(evalOk.distanceKm !== null && evalOk.distanceKm <= 15);

        // Truly out-of-area booking without GPS coords is still excluded with exact reason
        const outOfArea = {
            ...tapBooking,
            address: { city: 'Lucknow', pincode: '226010' },
        };
        const evalOut = evaluateProviderEligibility(offeringOnlyPlumber, outOfArea, servicesMap, {
            offerings: activeOfferings,
            extraServiceLocations,
        });
        assert.equal(evalOut.eligible, false);
        assert.deepEqual(evalOut.reasons, ['OUT_OF_SERVICE_PIN_OR_RADIUS']);

        // Financially restricted provider remains eligible to VIEW requests (blocked only at acceptance)
        const restrictedProvider = makeProvider('990000000000000000000022', {
            providerDetails: { outstandingDuePaise: 500000 },
        });
        assert.equal(evaluateProviderEligibility(restrictedProvider, tapBooking, servicesMap).eligible, true);
    });
});

const PROF_PLUMBER = '550000000000000000000001';
const PROF_ELECTRIC = '550000000000000000000002';

const makeQuery = (val) => {
    const q = {
        select() { return q; },
        populate() { return q; },
        sort() { return q; },
        skip() { return q; },
        limit() { return q; },
        lean: async () => val,
        then(resolve, reject) { return Promise.resolve(val).then(resolve, reject); },
    };
    return q;
};

const makeMockRes = () => ({
    statusCode: 200,
    headers: {},
    body: null,
    setHeader(k, v) { this.headers[k] = v; },
    status(c) { this.statusCode = c; return this; },
    json(payload) { this.body = payload; return this; },
});

describe('live catalog hydration, profession inheritance, Requested Jobs parity, and accept guards', () => {
    it('prefers live servicesById over partially populated item.service and formats readable reasons', () => {
        const liveService = {
            _id: SRV_BATH,
            title: 'Tap & Mixer',
            categoryId: { _id: CAT_PLUMBER, name: 'Plumbers', slug: 'plumbers' },
            eligibleProfessionIds: [PROF_PLUMBER],
            requiredSkillKeys: ['plumbing_core'],
            subServices: [
                {
                    _id: 'tap-sub',
                    title: 'Tap Repair',
                    professionOverride: false,
                    variants: [
                        {
                            _id: 'tap-repair',
                            title: 'Leak Fix',
                            professionOverride: false,
                        },
                        {
                            _id: 'smart-faucet',
                            title: 'Smart Sensor Faucet',
                            professionOverride: true,
                            eligibleProfessionIds: [PROF_ELECTRIC],
                            requiredSkillKeys: ['smart_wiring'],
                        },
                    ],
                },
                {
                    _id: 'boiler-sub',
                    title: 'Electric Geyser Sub',
                    professionOverride: true,
                    eligibleProfessionIds: [PROF_ELECTRIC],
                    requiredSkillKeys: ['high_voltage'],
                    variants: [],
                },
            ],
        };

        const partialPopulatedBooking = {
            user: CUST_ID,
            bookingMode: 'FIXED_PRICE',
            address: { city: 'Lucknow', pincode: '226001', lat: 26.8467, lng: 80.9462 },
            items: [
                {
                    // Simulates acceptBooking populate selecting ONLY title, category, categoryId, isConsultation
                    service: {
                        _id: SRV_BATH,
                        title: 'Tap & Mixer',
                        categoryId: { _id: CAT_PLUMBER, name: 'Plumbers', slug: 'plumbers' },
                        isConsultation: false,
                    },
                    categoryId: CAT_PLUMBER,
                    subServiceId: 'tap-sub',
                    variantId: 'tap-repair',
                },
            ],
        };

        const plumber = makeProvider('990000000000000000000031', {
            providerDetails: {
                approvedProfessionIds: [PROF_PLUMBER],
                approvedSkills: ['plumbing_core'],
            },
        });
        const liveMap = new Map([[SRV_BATH, liveService]]);
        const activeProfSet = new Set([PROF_PLUMBER, PROF_ELECTRIC]);

        // Without live map (only partial populated doc), strict check would wrongly fail ITEM_PROFESSION_UNMAPPED
        const withoutLive = evaluateProviderEligibility(plumber, partialPopulatedBooking, new Map(), {
            activeProfessionIds: activeProfSet,
            requireProfessionMapping: true,
        });
        assert.equal(withoutLive.eligible, false);
        assert.deepEqual(withoutLive.reasons, ['ITEM_PROFESSION_UNMAPPED']);
        assert.match(formatEligibilityReasons(withoutLive.reasons), /missing an active profession mapping/i);

        // With live catalog map, partial populated doc MUST resolve to complete live doc and succeed
        const withLive = evaluateProviderEligibility(plumber, partialPopulatedBooking, liveMap, {
            activeProfessionIds: activeProfSet,
            requireProfessionMapping: true,
        });
        assert.equal(withLive.eligible, true);
        assert.deepEqual(withLive.matchedProfessionIds, [PROF_PLUMBER]);

        // Sub-service override rejects Plumber and accepts Electrician with skill
        const subOverrideBooking = {
            ...partialPopulatedBooking,
            items: [{ service: { _id: SRV_BATH, title: 'Tap & Mixer' }, subServiceId: 'boiler-sub', variantId: 'base' }],
        };
        const plumberSubCheck = evaluateProviderEligibility(plumber, subOverrideBooking, liveMap, {
            activeProfessionIds: activeProfSet,
            requireProfessionMapping: true,
        });
        assert.equal(plumberSubCheck.eligible, false);
        assert.deepEqual(plumberSubCheck.reasons, ['PROFESSION_MISMATCH']);

        // Variant override rejects Plumber and checks required skill strictly
        const varOverrideBooking = {
            ...partialPopulatedBooking,
            items: [{ service: { _id: SRV_BATH, title: 'Tap & Mixer' }, subServiceId: 'tap-sub', variantId: 'smart-faucet' }],
        };
        const elecNoSkill = makeProvider('990000000000000000000032', {
            providerDetails: {
                approvedProfessionIds: [PROF_ELECTRIC],
                approvedSkills: [],
                selectedServices: [SRV_BATH],
                selectedOptions: [{ service: SRV_BATH, subServiceId: '', variantId: 'base' }],
            },
        });
        const elecNoSkillCheck = evaluateProviderEligibility(elecNoSkill, varOverrideBooking, liveMap, {
            activeProfessionIds: activeProfSet,
            requireProfessionMapping: true,
        });
        assert.equal(elecNoSkillCheck.eligible, false);
        assert.deepEqual(elecNoSkillCheck.reasons, ['SKILL_MISMATCH']);
        assert.match(formatEligibilityReasons(elecNoSkillCheck.reasons), /required skill/i);

        const elecWithSkill = makeProvider('990000000000000000000033', {
            providerDetails: {
                approvedProfessionIds: [PROF_ELECTRIC],
                approvedSkills: ['smart_wiring'],
                selectedServices: [SRV_BATH],
                selectedOptions: [{ service: SRV_BATH, subServiceId: '', variantId: 'base' }],
            },
        });
        assert.equal(
            evaluateProviderEligibility(elecWithSkill, varOverrideBooking, liveMap, {
                activeProfessionIds: activeProfSet,
                requireProfessionMapping: true,
            }).eligible,
            true
        );

        // Inactive mapped profession still rejected
        const inactiveProfCheck = evaluateProviderEligibility(plumber, partialPopulatedBooking, liveMap, {
            activeProfessionIds: new Set([PROF_ELECTRIC]),
            requireProfessionMapping: true,
        });
        assert.equal(inactiveProfCheck.eligible, false);
        assert.deepEqual(inactiveProfCheck.reasons, ['NO_ACTIVE_PROFESSION_MAPPED']);
        assert.match(formatEligibilityReasons(inactiveProfCheck.reasons), /inactive/i);
    });

    it('keeps Requested Jobs listing, counts, and acceptBooking consistent with partial populated booking records', async () => {
        const providerId = '990000000000000000000041';
        const unauthorizedProviderId = '990000000000000000000042';
        const bookingId = '440000000000000000000001';

        const origBookingFind = Booking.find;
        const origBookingFindById = Booking.findById;
        const origBookingFindOneAndUpdate = Booking.findOneAndUpdate;
        const origBookingAggregate = Booking.aggregate;
        const origBookingCount = Booking.countDocuments;
        const origUserFindById = User.findById;
        const origServiceFind = Service.find;
        const origOfferingFind = ProviderOffering.find;
        const origAppFind = ProviderApplication.find;
        const origProfFind = ProviderProfession.find;
        const origLedgerFind = ProviderLedgerEntry.find;
        const origBillingFindOne = BillingSettings.findOne;
        const origBookingUpdateOne = Booking.updateOne;

        let liveServiceDoc = {
            _id: SRV_BATH,
            title: 'Tap & Mixer',
            categoryId: { _id: CAT_PLUMBER, name: 'Plumbers', slug: 'plumbers' },
            eligibleProfessionIds: [PROF_PLUMBER],
            requiredSkillKeys: ['plumbing_core'],
            subServices: [],
            variants: [],
        };

        let providerDoc = makeProvider(providerId, {
            providerDetails: {
                approvedProfessionIds: [PROF_PLUMBER],
                approvedSkills: ['plumbing_core'],
                selectedServices: [SRV_BATH],
                selectedOptions: [{ service: SRV_BATH, subServiceId: '', variantId: 'base' }],
            },
        });

        let pendingBooking = {
            _id: bookingId,
            serviceOrderId: 'SN-TEST-1',
            bookingCode: 'SN-TEST-1',
            user: CUST_ID,
            provider: providerId, // pending assigned booking AND listed in notifiedProviders
            notifiedProviders: [providerId],
            declinedProviders: [],
            bookingMode: 'FIXED_PRICE',
            status: 'pending',
            searchPhase: 'SEARCHING',
            searchExpiresAt: new Date(Date.now() + 60_000),
            expiredAt: null,
            address: { city: 'Lucknow', pincode: '226001', lat: 26.8467, lng: 80.9462 },
            items: [
                {
                    serviceItemId: 'SN-TEST-1-01',
                    service: {
                        _id: SRV_BATH,
                        title: 'Tap & Mixer',
                        categoryId: { _id: CAT_PLUMBER, name: 'Plumbers', slug: 'plumbers' },
                        isConsultation: false,
                    },
                    categoryId: CAT_PLUMBER,
                    subServiceId: '',
                    variantId: 'base',
                    serviceTitle: 'Tap & Mixer',
                    unitPrice: 299,
                    unitPricePaise: 29900,
                    quantity: 1,
                },
            ],
            totalPrice: 299,
            totalPricePaise: 29900,
            currency: 'INR',
        };

        let claimReturnsNull = false;
        let capturedClaimFilter = null;

        try {
            Booking.aggregate = async () => [];
            Booking.countDocuments = async () => 1;
            Booking.updateOne = async () => ({ matchedCount: 1, modifiedCount: 1 });
            Booking.find = () => makeQuery([pendingBooking]);
            Booking.findById = () => makeQuery(pendingBooking);
            Booking.findOneAndUpdate = (filter) => {
                capturedClaimFilter = filter;
                return makeQuery(claimReturnsNull ? null : { ...pendingBooking, status: 'confirmed' });
            };
            User.findById = (id) => makeQuery(String(id) === providerId ? providerDoc : makeProvider(unauthorizedProviderId));
            Service.find = () => makeQuery([liveServiceDoc]);
            ProviderOffering.find = () => makeQuery([]);
            ProviderApplication.find = () => makeQuery([]);
            ProviderProfession.find = () => makeQuery([{ _id: PROF_PLUMBER, name: 'Plumber', slug: 'plumber', isActive: true }]);
            ProviderLedgerEntry.find = () => makeQuery([]);
            BillingSettings.findOne = () => makeQuery({ maxOutstandingDuePaise: 500000 });

            // 1. Requested Jobs listing & counts include the eligible pending booking despite partial items.service
            const listRes = makeMockRes();
            await getProviderBookings(
                { user: { _id: providerId, role: 'provider' }, query: { scope: 'active', status: 'pending', withMeta: '1' } },
                listRes
            );
            assert.equal(listRes.statusCode, 200);
            assert.equal(listRes.body.counts.pending, 1);
            assert.equal(listRes.body.bookings.length, 1);

            // 2. Unauthorized provider (not in notifiedProviders) is rejected with 403
            const unauthRes = makeMockRes();
            await acceptBooking(
                { params: { id: bookingId }, user: { _id: unauthorizedProviderId, role: 'provider' }, body: {} },
                unauthRes
            );
            assert.equal(unauthRes.statusCode, 403);
            assert.equal(unauthRes.body.code, 'PROVIDER_NOT_AUTHORIZED');

            // 3. Expired offer is rejected with 409 OFFER_EXPIRED
            pendingBooking = { ...pendingBooking, searchExpiresAt: new Date(Date.now() - 10_000) };
            const expRes = makeMockRes();
            await acceptBooking(
                { params: { id: bookingId }, user: { _id: providerId, role: 'provider' }, body: {} },
                expRes
            );
            assert.equal(expRes.statusCode, 409);
            assert.equal(expRes.body.code, 'OFFER_EXPIRED');

            // 4. Unapproved skill after listing returns 403 PROVIDER_NOT_ELIGIBLE with readable explanation
            pendingBooking = { ...pendingBooking, searchExpiresAt: new Date(Date.now() + 60_000) };
            providerDoc = makeProvider(providerId, {
                providerDetails: {
                    approvedProfessionIds: [PROF_PLUMBER],
                    approvedSkills: [], // revoked before accept
                    selectedServices: [SRV_BATH],
                    selectedOptions: [{ service: SRV_BATH, subServiceId: '', variantId: 'base' }],
                },
            });
            const skillRes = makeMockRes();
            await acceptBooking(
                { params: { id: bookingId }, user: { _id: providerId, role: 'provider' }, body: {} },
                skillRes
            );
            assert.equal(skillRes.statusCode, 403);
            assert.equal(skillRes.body.code, 'PROVIDER_NOT_ELIGIBLE');
            assert.deepEqual(skillRes.body.reasons, ['SKILL_MISMATCH']);
            assert.match(skillRes.body.message, /required skill/i);

            // 5. Restored skill + concurrent claim loss returns 409 BOOKING_ALREADY_CLAIMED
            providerDoc = makeProvider(providerId, {
                providerDetails: {
                    approvedProfessionIds: [PROF_PLUMBER],
                    approvedSkills: ['plumbing_core'],
                    selectedServices: [SRV_BATH],
                    selectedOptions: [{ service: SRV_BATH, subServiceId: '', variantId: 'base' }],
                },
            });
            claimReturnsNull = true;
            capturedClaimFilter = null;
            const raceRes = makeMockRes();
            await acceptBooking(
                { params: { id: bookingId }, user: { _id: providerId, role: 'provider' }, body: {} },
                raceRes
            );
            assert.ok(capturedClaimFilter, 'Eligible Plumber must reach the atomic claim update');
            assert.equal(capturedClaimFilter.status, 'pending');
            assert.equal(raceRes.statusCode, 409);
            assert.equal(raceRes.body.code, 'BOOKING_ALREADY_CLAIMED');
        } finally {
            Booking.find = origBookingFind;
            Booking.findById = origBookingFindById;
            Booking.findOneAndUpdate = origBookingFindOneAndUpdate;
            Booking.aggregate = origBookingAggregate;
            Booking.countDocuments = origBookingCount;
            Booking.updateOne = origBookingUpdateOne;
            User.findById = origUserFindById;
            Service.find = origServiceFind;
            ProviderOffering.find = origOfferingFind;
            ProviderApplication.find = origAppFind;
            ProviderProfession.find = origProfFind;
            ProviderLedgerEntry.find = origLedgerFind;
            BillingSettings.findOne = origBillingFindOne;
        }
    });
});
