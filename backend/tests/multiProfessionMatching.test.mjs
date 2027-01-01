import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';

import User from '../models/User.js';
import Service from '../models/Service.js';
import ProviderProfession from '../models/ProviderProfession.js';
import ProviderOffering from '../models/ProviderOffering.js';
import ProviderApplication from '../models/ProviderApplication.js';
import {
    findEligibleProvidersWithDiagnostics,
    resolveBookingProfessionRequirements,
} from '../services/providerMatchingService.js';
import { evaluateProviderEligibility } from '../utils/bookingEligibility.js';

const oid = () => new mongoose.Types.ObjectId();

const matchFilter = (doc, filter = {}) => {
    if (!filter || Object.keys(filter).length === 0) return true;
    for (const [key, val] of Object.entries(filter)) {
        if (key === '$and') {
            if (!val.every((c) => matchFilter(doc, c))) return false;
            continue;
        }
        if (key === '$or') {
            if (!val.some((c) => matchFilter(doc, c))) return false;
            continue;
        }
        const docVal = key.split('.').reduce((acc, p) => (acc == null ? undefined : acc[p]), doc);
        if (val && typeof val === 'object' && !(val instanceof mongoose.Types.ObjectId)) {
            if ('$in' in val) {
                const want = val.$in.map(String);
                if (Array.isArray(docVal)) {
                    if (!docVal.some((item) => {
                        if (want.includes(String(item))) return true;
                        if (item && typeof item === 'object' && item.service) return want.includes(String(item.service));
                        return false;
                    })) return false;
                } else if (!want.includes(String(docVal))) return false;
            }
            if ('$all' in val) {
                const want = val.$all.map(String);
                const have = new Set(Array.isArray(docVal) ? docVal.map(String) : []);
                if (!want.every((w) => have.has(w))) return false;
            }
            if ('$ne' in val) {
                if (typeof val.$ne === 'boolean') {
                    if (docVal === val.$ne) return false;
                } else if (String(docVal) === String(val.$ne)) return false;
            }
            if ('$elemMatch' in val) {
                if (!Array.isArray(docVal) || !docVal.some((el) => matchFilter(el, val.$elemMatch))) return false;
            }
            continue;
        }
        if (Array.isArray(docVal)) {
            if (!docVal.map(String).includes(String(val))) return false;
        } else if (String(docVal) !== String(val)) {
            return false;
        }
    }
    return true;
};

const wrap = (res) => {
    const obj = {
        select() { return obj; },
        sort() { return obj; },
        lean() { return Promise.resolve(res); },
        then(a, b) { return Promise.resolve(res).then(a, b); },
    };
    return obj;
};

const withFixture = async (fn) => {
    const CUST = oid();
    const CAT_PLUMB = oid();
    const CAT_APPL = oid();
    const PROF_PLUMB = oid();
    const PROF_WM = oid();
    const PROF_ELEC = oid();

    const SRV_BASIN = oid();
    const SUB_WASHBASIN = oid();
    const SUB_WASTE = oid();

    const SRV_FILTER = oid();
    const SUB_SHOWER_FILTER = oid();
    const SUB_WM_FILTER = oid();

    const SRV_SPECIAL = oid();
    const SUB_SPECIAL = oid();

    const SRV_UNMAPPED = oid();

    const ADDR = { city: 'Lucknow', pincode: '226020', lat: 26.8982, lng: 80.9412 };

    const profs = [
        { _id: PROF_PLUMB, name: 'Plumber', slug: 'plumber', isActive: true, sortOrder: 1 },
        { _id: PROF_WM, name: 'Washing Machine Technician', slug: 'washing-machine-technician', isActive: true, sortOrder: 2 },
        { _id: PROF_ELEC, name: 'Electrician', slug: 'electrician', isActive: true, sortOrder: 3 },
    ];

    const services = [
        {
            _id: SRV_BASIN,
            title: 'Basin & Sink',
            category: 'Plumbers',
            categoryId: CAT_PLUMB,
            eligibleProfessionIds: [PROF_PLUMB],
            requiredSkillKeys: [],
            subServices: [
                { _id: SUB_WASHBASIN, title: 'Washbasin Installation', isActive: true, professionOverride: false, eligibleProfessionIds: [], requiredSkillKeys: [], variants: [] },
                { _id: SUB_WASTE, title: 'Waste Pipe Replacement', isActive: true, professionOverride: false, eligibleProfessionIds: [], requiredSkillKeys: [], variants: [] },
            ],
            variants: [],
        },
        {
            _id: SRV_FILTER,
            title: 'Water Filter',
            category: 'Plumbers',
            categoryId: CAT_PLUMB,
            eligibleProfessionIds: [PROF_PLUMB, PROF_WM],
            requiredSkillKeys: [],
            subServices: [
                { _id: SUB_SHOWER_FILTER, title: 'Shower filter installation', isActive: true, professionOverride: true, eligibleProfessionIds: [PROF_PLUMB], requiredSkillKeys: [], variants: [] },
                { _id: SUB_WM_FILTER, title: 'Washing machine filter installation', isActive: true, professionOverride: true, eligibleProfessionIds: [PROF_WM], requiredSkillKeys: [], variants: [] },
            ],
            variants: [],
        },
        {
            _id: SRV_SPECIAL,
            title: 'Specialized Appliance',
            category: 'Appliances',
            categoryId: CAT_APPL,
            eligibleProfessionIds: [PROF_WM],
            requiredSkillKeys: ['wm-advanced'],
            subServices: [
                { _id: SUB_SPECIAL, title: 'Motor Diagnostics', isActive: true, professionOverride: false, eligibleProfessionIds: [], requiredSkillKeys: [], variants: [] },
            ],
            variants: [],
        },
        {
            _id: SRV_UNMAPPED,
            title: 'Unmapped Service',
            category: 'Misc',
            categoryId: CAT_APPL,
            eligibleProfessionIds: [],
            requiredSkillKeys: [],
            subServices: [],
            variants: [],
        },
    ];

    const mkProv = (id, name, {
        profsList = [],
        skills = [],
        servicesList = [],
        optionsList = [],
        cats = [CAT_PLUMB],
        availability = true,
        isApproved = true,
        isBanned = false,
        isActive = true,
        pincode = '226020',
        lat = 26.8982,
        lng = 80.9412,
        bookingModes = ['FIXED_PRICE'],
    } = {}) => ({
        _id: id,
        name,
        fullName: name,
        role: 'provider',
        isBanned,
        isActive,
        address: { city: 'Lucknow', pincode },
        geoCoordinates: { type: 'Point', coordinates: [lng, lat] },
        providerDetails: {
            isApproved,
            availability,
            enabledBookingModes: bookingModes,
            supportedPincodes: [pincode],
            serviceLocations: [],
            selectedCategoryIds: cats,
            selectedCategories: [],
            selectedServices: servicesList,
            selectedOptions: optionsList,
            categoryConsultations: [],
            approvedProfessionIds: profsList,
            approvedSkills: skills,
        },
    });

    const P_BOTH_ALL = oid();
    const P_BOTH_CROSS_CAT = oid();
    const P_BOTH_MISSING_VAR = oid();
    const P_BOTH_MISSING_SVC = oid();
    const P_BOTH_MISSING_SKILL = oid();
    const P_PLUMB_ONLY = oid();
    const P_WM_ONLY = oid();
    const P_OFFLINE = oid();
    const P_FAR = oid();
    const P_UNAPPROVED = oid();

    const users = [
        mkProv(P_BOTH_ALL, 'Multi All Capable', {
            profsList: [PROF_PLUMB, PROF_WM],
            skills: ['wm-advanced'],
            servicesList: [SRV_BASIN, SRV_FILTER, SRV_SPECIAL],
            optionsList: [
                { service: SRV_BASIN, subServiceId: String(SUB_WASHBASIN), variantId: 'base' },
                { service: SRV_BASIN, subServiceId: String(SUB_WASTE), variantId: 'base' },
                { service: SRV_FILTER, subServiceId: String(SUB_SHOWER_FILTER), variantId: 'base' },
                { service: SRV_FILTER, subServiceId: String(SUB_WM_FILTER), variantId: 'base' },
                { service: SRV_SPECIAL, subServiceId: String(SUB_SPECIAL), variantId: 'base' },
            ],
        }),
        // Cross-category navigation: provider selected under CAT_APPL only, yet holds exact approved professions & group offerings
        mkProv(P_BOTH_CROSS_CAT, 'Multi Cross Category', {
            profsList: [PROF_PLUMB, PROF_WM],
            cats: [CAT_APPL],
            servicesList: [SRV_BASIN, SRV_FILTER],
        }),
        // Approved for both professions, but ONLY shower filter (NOT washing machine filter)
        mkProv(P_BOTH_MISSING_VAR, 'Multi Missing Variant', {
            profsList: [PROF_PLUMB, PROF_WM],
            servicesList: [SRV_BASIN, SRV_FILTER],
            optionsList: [
                { service: SRV_BASIN, subServiceId: String(SUB_WASHBASIN), variantId: 'base' },
                { service: SRV_FILTER, subServiceId: String(SUB_SHOWER_FILTER), variantId: 'base' },
            ],
        }),
        // Approved for both professions, but missing Water Filter service entirely
        mkProv(P_BOTH_MISSING_SVC, 'Multi Missing Service', {
            profsList: [PROF_PLUMB, PROF_WM],
            servicesList: [SRV_BASIN],
        }),
        // Approved for both professions, offers SRV_SPECIAL, but missing required skill 'wm-advanced'
        mkProv(P_BOTH_MISSING_SKILL, 'Multi Missing Skill', {
            profsList: [PROF_PLUMB, PROF_WM],
            skills: [],
            servicesList: [SRV_BASIN, SRV_SPECIAL],
        }),
        mkProv(P_PLUMB_ONLY, 'Plumber Only', {
            profsList: [PROF_PLUMB],
            servicesList: [SRV_BASIN, SRV_FILTER],
        }),
        mkProv(P_WM_ONLY, 'WM Tech Only', {
            profsList: [PROF_WM],
            servicesList: [SRV_FILTER],
            optionsList: [
                { service: SRV_FILTER, subServiceId: String(SUB_WM_FILTER), variantId: 'base' },
            ],
        }),
        mkProv(P_OFFLINE, 'Offline Multi', {
            profsList: [PROF_PLUMB, PROF_WM],
            servicesList: [SRV_BASIN, SRV_FILTER],
            availability: false,
        }),
        mkProv(P_FAR, 'Far Multi', {
            profsList: [PROF_PLUMB, PROF_WM],
            servicesList: [SRV_BASIN, SRV_FILTER],
            pincode: '229001',
            lat: 26.23,
            lng: 81.24,
        }),
        mkProv(P_UNAPPROVED, 'Unapproved Multi', {
            profsList: [PROF_PLUMB, PROF_WM],
            servicesList: [SRV_BASIN, SRV_FILTER],
            isApproved: false,
        }),
        // Self-booking candidate (customerId === provider._id)
        mkProv(CUST, 'Self Booking User', {
            profsList: [PROF_PLUMB, PROF_WM],
            servicesList: [SRV_BASIN, SRV_FILTER],
        }),
    ];

    const origs = {
        profFind: ProviderProfession.find,
        srvFind: Service.find,
        offFind: ProviderOffering.find,
        appFind: ProviderApplication.find,
        userCount: User.countDocuments,
        userFind: User.find,
    };
    ProviderProfession.find = () => wrap(profs);
    Service.find = (f) => wrap(services.filter((s) => matchFilter(s, f)));
    ProviderOffering.find = () => wrap([]);
    ProviderApplication.find = () => wrap([]);
    User.countDocuments = async (f) => users.filter((u) => matchFilter(u, f)).length;
    User.find = (f) => wrap(users.filter((u) => matchFilter(u, f)));

    try {
        await fn({
            CUST,
            PROF_PLUMB,
            PROF_WM,
            SRV_BASIN,
            SUB_WASHBASIN,
            SUB_WASTE,
            SRV_FILTER,
            SUB_SHOWER_FILTER,
            SUB_WM_FILTER,
            SRV_SPECIAL,
            SUB_SPECIAL,
            SRV_UNMAPPED,
            ADDR,
            users,
            servicesMap: new Map(services.map((s) => [String(s._id), s])),
            activeProfSet: new Set(profs.map((p) => String(p._id))),
            P_BOTH_ALL,
            P_BOTH_CROSS_CAT,
            P_BOTH_MISSING_VAR,
            P_BOTH_MISSING_SVC,
            P_BOTH_MISSING_SKILL,
            P_PLUMB_ONLY,
            P_WM_ONLY,
            P_OFFLINE,
            P_FAR,
            P_UNAPPROVED,
        });
    } finally {
        ProviderProfession.find = origs.profFind;
        Service.find = origs.srvFind;
        ProviderOffering.find = origs.offFind;
        ProviderApplication.find = origs.appFind;
        User.countDocuments = origs.userCount;
        User.find = origs.userFind;
    }
};

describe('Multi-profession & multi-service provider matching', () => {
    test('Plumber-only, WM-only, and combined Basin + WM Filter carts match the exact qualified providers', async () => {
        await withFixture(async (f) => {
            // 1. Plumber-only booking
            const plumbRes = await findEligibleProvidersWithDiagnostics({
                address: f.ADDR,
                customerId: f.CUST,
                requestedItems: [{ service: f.SRV_BASIN, subServiceId: String(f.SUB_WASHBASIN), variantId: 'base' }],
                servicesById: f.servicesMap,
            });
            const plumbIds = new Set(plumbRes.providerIds.map(String));
            assert.ok(plumbIds.has(String(f.P_PLUMB_ONLY)));
            assert.ok(plumbIds.has(String(f.P_BOTH_ALL)));
            assert.ok(plumbIds.has(String(f.P_BOTH_CROSS_CAT)));
            assert.ok(!plumbIds.has(String(f.P_WM_ONLY)));
            assert.ok(!plumbIds.has(String(f.P_OFFLINE)));
            assert.ok(!plumbIds.has(String(f.P_FAR)));
            assert.ok(!plumbIds.has(String(f.P_UNAPPROVED)));
            assert.ok(!plumbIds.has(String(f.CUST)));

            // 2. WM-only booking (explicit leaf override -> WM Technician only; Plumber-only excluded!)
            const wmRes = await findEligibleProvidersWithDiagnostics({
                address: f.ADDR,
                customerId: f.CUST,
                requestedItems: [{ service: f.SRV_FILTER, subServiceId: String(f.SUB_WM_FILTER), variantId: 'base' }],
                servicesById: f.servicesMap,
            });
            const wmIds = new Set(wmRes.providerIds.map(String));
            assert.ok(wmIds.has(String(f.P_WM_ONLY)));
            assert.ok(wmIds.has(String(f.P_BOTH_ALL)));
            assert.ok(wmIds.has(String(f.P_BOTH_CROSS_CAT)));
            assert.ok(!wmIds.has(String(f.P_PLUMB_ONLY)), 'Plumber-only must not match WM leaf override');
            assert.ok(!wmIds.has(String(f.P_BOTH_MISSING_VAR)), 'Provider missing WM filter variant must be excluded');

            // 3. Combined Basin & Sink (Plumber) + Shower filter (Plumber) + WM Filter (WM Technician)
            const combinedItems = [
                { service: f.SRV_BASIN, subServiceId: String(f.SUB_WASHBASIN), variantId: 'base' },
                { service: f.SRV_FILTER, subServiceId: String(f.SUB_SHOWER_FILTER), variantId: 'base' },
                { service: f.SRV_FILTER, subServiceId: String(f.SUB_WM_FILTER), variantId: 'base' },
            ];
            const reqInfo = resolveBookingProfessionRequirements(combinedItems, f.servicesMap, {
                activeProfessionIds: f.activeProfSet,
                requireMapping: true,
            });
            assert.equal(reqInfo.commonProfessionIds.length, 0);
            assert.equal(reqInfo.allEligibleProfessionIds.length, 2);

            const combRes = await findEligibleProvidersWithDiagnostics({
                address: f.ADDR,
                customerId: f.CUST,
                requestedItems: combinedItems,
                servicesById: f.servicesMap,
            });
            const combIds = new Set(combRes.providerIds.map(String));
            assert.deepEqual(
                [...combIds].sort(),
                [String(f.P_BOTH_ALL), String(f.P_BOTH_CROSS_CAT)].sort(),
                'ONLY providers approved for BOTH professions AND ALL selected items receive the combined booking'
            );
            assert.ok(!combIds.has(String(f.P_PLUMB_ONLY)));
            assert.ok(!combIds.has(String(f.P_WM_ONLY)));
            assert.ok(!combIds.has(String(f.P_BOTH_MISSING_VAR)));
            assert.ok(!combIds.has(String(f.P_BOTH_MISSING_SVC)));

            // Diagnostics report exact failure reasons
            assert.ok(combRes.diagnostics.excludedReasons.PROFESSION_MISMATCH >= 1);
            assert.ok(combRes.diagnostics.excludedReasons.VARIANT_OR_SUBSERVICE_MISMATCH >= 1);
            assert.ok(combRes.diagnostics.excludedReasons.SERVICE_MISMATCH >= 1);
            assert.ok(combRes.diagnostics.excludedReasons.OUT_OF_AREA >= 1 || combRes.diagnostics.excludedReasons.OUT_OF_SERVICE_PIN_OR_RADIUS >= 1);

            // Acceptance check agrees 100% with initial/retry matching
            for (const u of f.users) {
                const acceptEval = evaluateProviderEligibility(
                    u,
                    { user: f.CUST, bookingMode: 'FIXED_PRICE', items: combinedItems, address: f.ADDR },
                    f.servicesMap,
                    { radiusKm: 15, activeProfessionIds: f.activeProfSet, requireProfessionMapping: true }
                );
                assert.equal(
                    acceptEval.eligible,
                    combIds.has(String(u._id)),
                    `Accept validation must match dispatch for ${u.name}`
                );
            }
        });
    });

    test('required skill check excludes multi-profession provider missing skill; same-profession partial offering excluded; unmapped returns ITEM_PROFESSION_UNMAPPED', async () => {
        await withFixture(async (f) => {
            // Multi-profession + required skill 'wm-advanced'
            const skillItems = [
                { service: f.SRV_BASIN, subServiceId: String(f.SUB_WASHBASIN), variantId: 'base' },
                { service: f.SRV_SPECIAL, subServiceId: String(f.SUB_SPECIAL), variantId: 'base' },
            ];
            const skillRes = await findEligibleProvidersWithDiagnostics({
                address: f.ADDR,
                customerId: f.CUST,
                requestedItems: skillItems,
                servicesById: f.servicesMap,
            });
            assert.deepEqual(skillRes.providerIds.map(String), [String(f.P_BOTH_ALL)]);
            assert.ok(skillRes.diagnostics.excludedReasons.SKILL_MISMATCH >= 1);

            // Same-profession multi-service (Washbasin + Waste pipe): P_BOTH_MISSING_VAR only has Washbasin
            const sameProfItems = [
                { service: f.SRV_BASIN, subServiceId: String(f.SUB_WASHBASIN), variantId: 'base' },
                { service: f.SRV_BASIN, subServiceId: String(f.SUB_WASTE), variantId: 'base' },
            ];
            const sameRes = await findEligibleProvidersWithDiagnostics({
                address: f.ADDR,
                customerId: f.CUST,
                requestedItems: sameProfItems,
                servicesById: f.servicesMap,
            });
            const sameIds = new Set(sameRes.providerIds.map(String));
            assert.ok(sameIds.has(String(f.P_BOTH_ALL)));
            assert.ok(sameIds.has(String(f.P_PLUMB_ONLY)));
            assert.ok(!sameIds.has(String(f.P_BOTH_MISSING_VAR)));

            // Unmapped item reports exact ITEM_PROFESSION_UNMAPPED
            const unmappedRes = await findEligibleProvidersWithDiagnostics({
                address: f.ADDR,
                customerId: f.CUST,
                requestedItems: [{ service: f.SRV_UNMAPPED, variantId: 'base' }],
                servicesById: f.servicesMap,
            });
            assert.equal(unmappedRes.providerIds.length, 0);
            assert.equal(unmappedRes.diagnostics.unmappedItems.length, 1);
            assert.equal(unmappedRes.diagnostics.excludedReasons.ITEM_PROFESSION_UNMAPPED, 1);
        });
    });
});
