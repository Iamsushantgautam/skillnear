import test from 'node:test';
import assert from 'node:assert/strict';
import ProviderProfession from '../models/ProviderProfession.js';
import Service from '../models/Service.js';
import User from '../models/User.js';
import Booking from '../models/Booking.js';
import Notification from '../models/Notification.js';
import ProviderOffering from '../models/ProviderOffering.js';
import ProviderApplication from '../models/ProviderApplication.js';
import {
    getServiceMappingSummary,
    resolveEffectiveItemProfessions,
} from '../utils/professionHelpers.js';
import { evaluateProviderEligibility } from '../utils/bookingEligibility.js';
import { findEligibleProvidersWithDiagnostics } from '../services/providerMatchingService.js';
import {
    createProfession,
    updateProfessionStatus,
    deleteProfession,
} from '../controllers/professionController.js';
import { assignBookingProviderByAdmin } from '../controllers/bookingController.js';

const makeRes = () => {
    let statusCode = 200;
    let body = null;
    return {
        status(code) { statusCode = code; return this; },
        json(payload) { body = payload; return this; },
        get statusCode() { return statusCode; },
        get body() { return body; },
    };
};

// Stable IDs
const CAT_APPLIANCE = '507f1f77bcf86cd799439001';
const CAT_PLUMBERS = '507f1f77bcf86cd799439002';

const PROF_TV = '507f1f77bcf86cd799439101';
const PROF_ELEC = '507f1f77bcf86cd799439102';
const PROF_FRIDGE = '507f1f77bcf86cd799439103';
const PROF_RO = '507f1f77bcf86cd799439104';
const PROF_PLUMBER = '507f1f77bcf86cd799439105';
const PROF_INACTIVE = '507f1f77bcf86cd799439106';

const SRV_TV = '507f1f77bcf86cd799439201';
const SRV_FRIDGE = '507f1f77bcf86cd799439202';
const SRV_RO = '507f1f77bcf86cd799439203';
const SRV_TAP = '507f1f77bcf86cd799439204';
const SUB_TV_LED = '507f1f77bcf86cd799439301';
const VAR_TV_PANEL = '507f1f77bcf86cd799439401';
const VAR_TV_MOUNT = '507f1f77bcf86cd799439402';

const CUST_ID = '507f1f77bcf86cd799439501';
const PROV_TV_FAR = '507f1f77bcf86cd799439601';
const PROV_ELEC_SKILLED = '507f1f77bcf86cd799439602';
const PROV_ELEC_NO_SKILL = '507f1f77bcf86cd799439603';
const PROV_FRIDGE_NEAR = '507f1f77bcf86cd799439604';
const PROV_PENDING_ONLY = '507f1f77bcf86cd799439605';
const PROV_OUT_OF_AREA = '507f1f77bcf86cd799439606';
const PROV_MULTI_ROLE = '507f1f77bcf86cd799439607';
const PROV_RO = '507f1f77bcf86cd799439608';
const PROV_PLUMBER = '507f1f77bcf86cd799439609';

const CUSTOMER_ADDR = {
    city: 'Lucknow',
    pincode: '226010',
    lat: 26.8500,
    lng: 80.9900,
};

test('resolveEffectiveItemProfessions respects inheritance and deliberate sub-service / variant overrides', () => {
    const srv = {
        _id: SRV_TV,
        title: 'TV Services',
        eligibleProfessionIds: [PROF_TV, PROF_ELEC],
        requiredSkillKeys: [],
        subServices: [
            {
                _id: SUB_TV_LED,
                title: 'LED TV Repair',
                isActive: true,
                professionOverride: true,
                eligibleProfessionIds: [PROF_TV],
                requiredSkillKeys: ['tv-board'],
                variants: [
                    { _id: VAR_TV_PANEL, title: 'Panel Checkup', isActive: true, isAvailable: true, professionOverride: false },
                    { _id: VAR_TV_MOUNT, title: 'Wall Mount + Socket', isActive: true, isAvailable: true, professionOverride: true, eligibleProfessionIds: [PROF_TV, PROF_ELEC], requiredSkillKeys: ['tv-mount'] },
                ],
            },
        ],
    };

    const panel = resolveEffectiveItemProfessions(srv, srv.subServices[0], srv.subServices[0].variants[0]);
    assert.deepEqual(panel.eligibleProfessionIds, [PROF_TV]);
    assert.deepEqual(panel.requiredSkillKeys, ['tv-board']);
    assert.equal(panel.source, 'subService');

    const mount = resolveEffectiveItemProfessions(srv, srv.subServices[0], srv.subServices[0].variants[1]);
    assert.deepEqual(mount.eligibleProfessionIds, [PROF_TV, PROF_ELEC]);
    assert.deepEqual(mount.requiredSkillKeys, ['tv-mount']);
    assert.equal(mount.source, 'variant');

    const summary = getServiceMappingSummary(srv, new Set([PROF_TV, PROF_ELEC]));
    assert.equal(summary.hasUnmappedActiveItems, false);
    assert.equal(summary.totalLeaves, 2);

    const inactiveSummary = getServiceMappingSummary(srv, new Set([PROF_ELEC]));
    assert.equal(inactiveSummary.hasUnmappedActiveItems, true); // Panel Checkup requires PROF_TV which is inactive
    assert.equal(inactiveSummary.unmappedLeaves.length, 1);
});

test('profession-based matching enforces exact role, required skills, distance ranking, category independence, variant override, mixed-skill carts, and admin assignment', async (t) => {
    const activeProfs = [
        { _id: PROF_TV, name: 'TV Technician', slug: 'tv-technician', isActive: true },
        { _id: PROF_ELEC, name: 'Electrician', slug: 'electrician', isActive: true },
        { _id: PROF_FRIDGE, name: 'Refrigerator Technician', slug: 'refrigerator-technician', isActive: true },
        { _id: PROF_RO, name: 'RO & Water Purifier Technician', slug: 'ro-water-purifier-technician', isActive: true },
        { _id: PROF_PLUMBER, name: 'Plumber', slug: 'plumber', isActive: true },
    ];

    const serviceDocs = new Map([
        [
            SRV_TV,
            {
                _id: SRV_TV,
                title: 'TV Checkup',
                category: 'Appliance Repair',
                categoryId: CAT_APPLIANCE,
                eligibleProfessionIds: [PROF_TV, PROF_ELEC],
                requiredSkillKeys: ['tv-diagnostics'],
                subServices: [],
                variants: [
                    { _id: VAR_TV_PANEL, title: 'Panel Replacement', isActive: true, isAvailable: true, professionOverride: true, eligibleProfessionIds: [PROF_TV], requiredSkillKeys: ['tv-panel'] },
                ],
            },
        ],
        [
            SRV_FRIDGE,
            {
                _id: SRV_FRIDGE,
                title: 'Refrigerator Checkup',
                category: 'Appliance Repair',
                categoryId: CAT_APPLIANCE,
                eligibleProfessionIds: [PROF_FRIDGE],
                requiredSkillKeys: [],
                subServices: [],
                variants: [],
            },
        ],
        [
            SRV_RO,
            {
                _id: SRV_RO,
                title: 'Water Purifier Installation',
                category: 'Appliance Repair',
                categoryId: CAT_APPLIANCE,
                eligibleProfessionIds: [PROF_RO],
                requiredSkillKeys: [],
                subServices: [],
                variants: [],
            },
        ],
        [
            SRV_TAP,
            {
                _id: SRV_TAP,
                title: 'Tap Repair',
                category: 'Plumbers',
                categoryId: CAT_PLUMBERS,
                eligibleProfessionIds: [PROF_PLUMBER],
                requiredSkillKeys: [],
                subServices: [],
                variants: [],
            },
        ],
    ]);

    const makeProv = (id, name, { profs = [], pendingProfs = [], skills = [], pendingSkills = [], services = [], cats = [CAT_APPLIANCE], lat = 26.851, lng = 80.991, pin = '226010' }) => ({
        _id: id,
        name,
        fullName: name,
        role: 'provider',
        isBanned: false,
        isActive: true,
        address: { city: 'Lucknow', pincode: pin },
        geoCoordinates: { type: 'Point', coordinates: [lng, lat] },
        providerDetails: {
            isApproved: true,
            availability: true,
            enabledBookingModes: ['FIXED_PRICE'],
            approvedProfessionIds: profs,
            pendingProfessionIds: pendingProfs,
            approvedSkills: skills,
            pendingSkills,
            selectedCategoryIds: cats,
            selectedServices: services,
            selectedOptions: [],
            supportedPincodes: [pin],
            serviceLocations: [],
        },
    });

    const providers = [
        // Nearby wrong-skill Refrigerator Technician in SAME category (Appliance Repair)
        makeProv(PROV_FRIDGE_NEAR, 'Near Fridge Tech', { profs: [PROF_FRIDGE], services: [SRV_FRIDGE, SRV_TV], lat: 26.8501, lng: 80.9901 }),
        // Farther qualified TV Technician (should win over closer Fridge Tech!)
        makeProv(PROV_TV_FAR, 'Far TV Tech', { profs: [PROF_TV], skills: ['tv-diagnostics', 'tv-panel'], services: [SRV_TV], lat: 26.8800, lng: 81.0200 }),
        // Closer Electrician WITH required tv-diagnostics skill (should rank ahead of Far TV Tech!)
        makeProv(PROV_ELEC_SKILLED, 'Skilled Electrician', { profs: [PROF_ELEC], skills: ['tv-diagnostics'], services: [SRV_TV], lat: 26.8600, lng: 81.0000 }),
        // Electrician WITHOUT tv-diagnostics skill (must be excluded!)
        makeProv(PROV_ELEC_NO_SKILL, 'Unskilled Electrician', { profs: [PROF_ELEC], skills: [], services: [SRV_TV], lat: 26.8502, lng: 80.9902 }),
        // Provider with ONLY pending profession/skills (must NEVER receive jobs!)
        makeProv(PROV_PENDING_ONLY, 'Pending TV Applicant', { pendingProfs: [PROF_TV], pendingSkills: ['tv-diagnostics'], services: [SRV_TV], lat: 26.8502, lng: 80.9902 }),
        // Qualified TV Technician OUTSIDE service area (must be excluded!)
        makeProv(PROV_OUT_OF_AREA, 'Out of Area TV Tech', { profs: [PROF_TV], skills: ['tv-diagnostics'], services: [SRV_TV], lat: 27.5000, lng: 81.5000, pin: '226999' }),
        // Multi-profession provider with old category ID (tests category independence!)
        makeProv(PROV_MULTI_ROLE, 'Multi Skilled Tech', { profs: [PROF_FRIDGE, PROF_RO], cats: [CAT_PLUMBERS], services: [SRV_FRIDGE, SRV_RO], lat: 26.8650, lng: 81.0050 }),
        // RO Technician
        makeProv(PROV_RO, 'RO Tech', { profs: [PROF_RO], services: [SRV_RO], lat: 26.8550, lng: 80.9950 }),
        // Plumber (must NOT receive RO jobs!)
        makeProv(PROV_PLUMBER, 'General Plumber', { profs: [PROF_PLUMBER], cats: [CAT_PLUMBERS], services: [SRV_TAP, SRV_RO], lat: 26.8505, lng: 80.9905 }),
    ];

    const origProfFind = ProviderProfession.find;
    const origServiceFind = Service.find;
    const origServiceFindById = Service.findById;
    const origUserCount = User.countDocuments;
    const origUserFind = User.find;
    const origUserFindById = User.findById;
    const origOffFind = ProviderOffering.find;
    const origAppFind = ProviderApplication.find;
    const origBookingFindById = Booking.findById;
    const origBookingUpdate = Booking.findByIdAndUpdate;
    const origNotifUpdate = Notification.updateMany;

    ProviderProfession.find = () => {
        const chain = { select() { return chain; }, sort() { return chain; }, lean: async () => activeProfs };
        return chain;
    };
    Service.find = () => {
        const chain = { select() { return chain; }, lean: async () => Array.from(serviceDocs.values()) };
        return chain;
    };
    Service.findById = (id) => ({
        lean: async () => serviceDocs.get(String(id)) || null,
    });
    User.countDocuments = async () => providers.length;
    User.find = (filter) => {
        const reqProfs = filter?.['providerDetails.approvedProfessionIds']?.$in?.map(String) || null;
        const matched = providers.filter((p) => {
            if (!reqProfs) return true;
            return p.providerDetails.approvedProfessionIds.some((id) => reqProfs.includes(String(id)));
        });
        return { select() { return { lean: async () => matched }; } };
    };
    User.findById = (id) => ({
        select() { return { lean: async () => providers.find((p) => p._id === String(id)) || null }; },
    });
    ProviderOffering.find = () => ({ select() { return { lean: async () => [] }; } });
    ProviderApplication.find = () => ({ select() { return { lean: async () => [] }; } });
    Notification.updateMany = async () => ({ modifiedCount: 0 });

    t.after(() => {
        ProviderProfession.find = origProfFind;
        Service.find = origServiceFind;
        Service.findById = origServiceFindById;
        User.countDocuments = origUserCount;
        User.find = origUserFind;
        User.findById = origUserFindById;
        ProviderOffering.find = origOffFind;
        ProviderApplication.find = origAppFind;
        Booking.findById = origBookingFindById;
        Booking.findByIdAndUpdate = origBookingUpdate;
        Notification.updateMany = origNotifUpdate;
    });

    // 1. TV Checkup -> Skilled Electrician (closer) ranks first, Far TV Tech second; Fridge Tech, Unskilled Elec, Pending, Out-of-Area excluded!
    const tvMatch = await findEligibleProvidersWithDiagnostics({
        address: CUSTOMER_ADDR,
        customerId: CUST_ID,
        requestedItems: [{ service: SRV_TV, variantId: 'base' }],
        servicesById: serviceDocs,
    });
    assert.deepEqual(
        tvMatch.providerIds.map(String),
        [PROV_ELEC_SKILLED, PROV_TV_FAR]
    );

    // 2. Variant override: Panel Replacement requires ONLY TV Technician + tv-panel (Skilled Electrician excluded!)
    const panelMatch = await findEligibleProvidersWithDiagnostics({
        address: CUSTOMER_ADDR,
        customerId: CUST_ID,
        requestedItems: [{ service: SRV_TV, variantId: VAR_TV_PANEL }],
        servicesById: serviceDocs,
    });
    assert.deepEqual(panelMatch.providerIds.map(String), [PROV_TV_FAR]);

    // 3. RO Water Purifier -> RO Tech & Multi-Skilled Tech (despite Multi-Skilled having Plumbers category!); Plumber excluded!
    const roMatch = await findEligibleProvidersWithDiagnostics({
        address: CUSTOMER_ADDR,
        customerId: CUST_ID,
        requestedItems: [{ service: SRV_RO, variantId: 'base' }],
        servicesById: serviceDocs,
    });
    assert.deepEqual(roMatch.providerIds.map(String), [PROV_RO, PROV_MULTI_ROLE]);

    // 4. Multi-profession cart (TV + Fridge) evaluates actual candidates instead of rejecting blindly.
    //    Since no single provider in this fixture holds BOTH TV and Fridge professions, 0 match and diagnostics report real reasons.
    const mixedMatch = await findEligibleProvidersWithDiagnostics({
        address: CUSTOMER_ADDR,
        customerId: CUST_ID,
        requestedItems: [
            { service: SRV_TV, variantId: 'base' },
            { service: SRV_FRIDGE, variantId: 'base' },
        ],
        servicesById: serviceDocs,
    });
    assert.equal(mixedMatch.providerIds.length, 0);
    assert.equal(mixedMatch.diagnostics.mixedSkillCart, true);
    assert.ok(mixedMatch.diagnostics.afterServiceCandidateQuery > 0, 'Must evaluate real candidate providers before returning 0');
    assert.ok(mixedMatch.diagnostics.excludedReasons.PROFESSION_MISMATCH > 0, 'Diagnostics must report PROFESSION_MISMATCH instead of premature rejection');

    // 5. Inactive profession check directly via evaluateProviderEligibility
    const inactiveCheck = evaluateProviderEligibility(
        makeProv('507f1f77bcf86cd799439699', 'Only Inactive Role', { profs: [PROF_INACTIVE], services: [SRV_TV] }),
        { user: CUST_ID, bookingMode: 'FIXED_PRICE', items: [{ service: SRV_TV, variantId: 'base' }], address: CUSTOMER_ADDR },
        serviceDocs,
        { activeProfessionIds: new Set(activeProfs.map((p) => p._id)), requireProfessionMapping: true }
    );
    assert.equal(inactiveCheck.eligible, false);
    assert.deepEqual(inactiveCheck.reasons, ['PROFESSION_MISMATCH']);

    // 6. Admin manual assignment blocks wrong-skill provider, succeeds for eligible provider & saves snapshot
    let savedSet = null;
    Booking.findById = () => ({
        select() {
            return {
                lean: async () => ({
                    _id: '507f1f77bcf86cd799439888',
                    user: CUST_ID,
                    status: 'pending',
                    bookingMode: 'FIXED_PRICE',
                    address: CUSTOMER_ADDR,
                    items: [{ service: SRV_TV, variantId: 'base' }],
                    notifiedProviders: [],
                }),
            };
        },
    });
    Booking.findByIdAndUpdate = (_id, update) => {
        savedSet = update.$set;
        const chain = {
            populate() { return chain; },
            then(resolve) { return Promise.resolve({ _id: '507f1f77bcf86cd799439888', ...update.$set }).then(resolve); },
        };
        return chain;
    };

    const badAssignRes = makeRes();
    await assignBookingProviderByAdmin(
        { params: { id: '507f1f77bcf86cd799439888' }, body: { providerId: PROV_FRIDGE_NEAR } },
        badAssignRes
    );
    assert.equal(badAssignRes.statusCode, 409);
    assert.equal(badAssignRes.body.code, 'PROVIDER_NOT_ELIGIBLE');

    const goodAssignRes = makeRes();
    await assignBookingProviderByAdmin(
        { params: { id: '507f1f77bcf86cd799439888' }, body: { providerId: PROV_TV_FAR } },
        goodAssignRes
    );
    assert.equal(goodAssignRes.statusCode, 200);
    assert.equal(savedSet.assignedProfessionSnapshot.name, 'TV Technician');
    assert.equal(savedSet.assignedProfessionSnapshot.professionId, PROF_TV);
});

test('admin profession CRUD blocks duplicates, enforces impact confirmation on disable, and blocks deleting referenced roles', async (t) => {
    const origFindOne = ProviderProfession.findOne;
    const origFindById = ProviderProfession.findById;
    const origCreate = ProviderProfession.create;
    const origCount = ProviderProfession.countDocuments;
    const origUserCount = User.countDocuments;
    const origSvcCount = Service.countDocuments;
    const origAppCount = ProviderApplication.countDocuments;

    ProviderProfession.countDocuments = async () => 15;
    ProviderProfession.findOne = (q) => ({
        lean: async () => (q.$or?.some((c) => c.slug === 'solar-tech') ? { _id: 'dup1', nameNormalized: 'solar tech', slug: 'solar-tech' } : null),
    });
    ProviderProfession.create = async (doc) => ({ _id: '507f1f77bcf86cd799439777', ...doc });
    User.countDocuments = async () => 2;
    Service.countDocuments = async () => 1;
    ProviderApplication.countDocuments = async () => 0;

    t.after(() => {
        ProviderProfession.findOne = origFindOne;
        ProviderProfession.findById = origFindById;
        ProviderProfession.create = origCreate;
        ProviderProfession.countDocuments = origCount;
        User.countDocuments = origUserCount;
        Service.countDocuments = origSvcCount;
        ProviderApplication.countDocuments = origAppCount;
    });

    // Duplicate rejected
    const dupRes = makeRes();
    await createProfession({ body: { name: 'Solar Tech', slug: 'solar-tech' }, user: { _id: '507f1f77bcf86cd799439999' } }, dupRes);
    assert.equal(dupRes.statusCode, 409);
    assert.equal(dupRes.body.code, 'DUPLICATE_PROFESSION');

    // Brand-new role created without code changes
    const createRes = makeRes();
    await createProfession({ body: { name: 'EV Charger Technician' }, user: { _id: '507f1f77bcf86cd799439999' } }, createRes);
    assert.equal(createRes.statusCode, 201);
    assert.equal(createRes.body.profession.slug, 'ev-charger-technician');

    // Disabling referenced role without confirmImpact returns 409
    let savedActive = true;
    ProviderProfession.findById = async () => ({
        _id: PROF_TV,
        name: 'TV Technician',
        isActive: true,
        async save() { savedActive = this.isActive; },
    });
    const statusWarnRes = makeRes();
    await updateProfessionStatus({ params: { id: PROF_TV }, body: { isActive: false }, user: { _id: '507f1f77bcf86cd799439999' } }, statusWarnRes);
    assert.equal(statusWarnRes.statusCode, 409);
    assert.equal(statusWarnRes.body.code, 'IMPACT_CONFIRMATION_REQUIRED');
    assert.equal(savedActive, true);

    // Disabling WITH confirmImpact succeeds
    const statusOkRes = makeRes();
    await updateProfessionStatus({ params: { id: PROF_TV }, body: { isActive: false, confirmImpact: true }, user: { _id: '507f1f77bcf86cd799439999' } }, statusOkRes);
    assert.equal(statusOkRes.statusCode, 200);
    assert.equal(savedActive, false);

    // Deleting referenced role is strictly blocked
    const delRes = makeRes();
    await deleteProfession({ params: { id: PROF_TV } }, delRes);
    assert.equal(delRes.statusCode, 409);
    assert.equal(delRes.body.code, 'PROFESSION_REFERENCED');
});
