import test from 'node:test';
import assert from 'node:assert/strict';
import ProviderProfession from '../models/ProviderProfession.js';
import Service from '../models/Service.js';
import User from '../models/User.js';
import ProviderOffering from '../models/ProviderOffering.js';
import ProviderApplication from '../models/ProviderApplication.js';
import {
    getMyProviderProfessions,
    requestProviderProfessions,
    updateAdminProviderProfessions,
} from '../controllers/professionController.js';

const makeRes = () => {
    let statusCode = 200;
    let body = null;
    const headers = {};
    return {
        set(k, v) { headers[k] = v; return this; },
        status(code) { statusCode = code; return this; },
        json(payload) { body = payload; return this; },
        get statusCode() { return statusCode; },
        get body() { return body; },
    };
};

const PROF_PLUMBER = '507f1f77bcf86cd799439101';
const PROF_ELEC = '507f1f77bcf86cd799439102';
const PROF_RO = '507f1f77bcf86cd799439103';
const SRV_TAP = '507f1f77bcf86cd799439201';
const PROV_ID = '507f1f77bcf86cd799439301';

test('getMyProviderProfessions resolves real multi-role DB records and offered services', async (t) => {
    const profDocs = [
        { _id: PROF_PLUMBER, name: 'Plumber', slug: 'plumber', isActive: true },
        { _id: PROF_ELEC, name: 'Electrician', slug: 'electrician', isActive: true },
        { _id: PROF_RO, name: 'RO & Water Purifier Technician', slug: 'ro-water-purifier-technician', isActive: true },
    ];

    const origUserFindById = User.findById;
    const origProfFind = ProviderProfession.find;
    const origOffFind = ProviderOffering.find;
    const origSvcFind = Service.find;

    User.findById = () => ({
        select() {
            return {
                lean: async () => ({
                    _id: PROV_ID,
                    role: 'provider',
                    providerDetails: {
                        isApproved: true,
                        verificationStatus: 'verified',
                        professionReviewStatus: 'approved',
                        approvedProfessionIds: [PROF_PLUMBER, PROF_ELEC],
                        pendingProfessionIds: [PROF_RO],
                        approvedSkills: [`svc:${SRV_TAP}`],
                        pendingSkills: ['ro-membrane'],
                        selectedServices: [SRV_TAP],
                        selectedOptions: [],
                    },
                }),
            };
        },
    });
    ProviderProfession.find = (filter) => {
        const rows = filter?._id?.$in
            ? profDocs.filter((p) => filter._id.$in.map(String).includes(p._id))
            : profDocs.filter((p) => p.isActive);
        const chain = { select() { return chain; }, sort() { return chain; }, lean: async () => rows };
        return chain;
    };
    ProviderOffering.find = () => ({ select() { return { lean: async () => [] }; } });
    Service.find = () => ({
        select() {
            return {
                populate() {
                    return {
                        lean: async () => [
                            { _id: SRV_TAP, title: 'Tap Repair', category: 'Plumbers', categoryId: { name: 'Plumbers' }, subServices: [], variants: [] },
                        ],
                    };
                },
            };
        },
    });

    t.after(() => {
        User.findById = origUserFindById;
        ProviderProfession.find = origProfFind;
        ProviderOffering.find = origOffFind;
        Service.find = origSvcFind;
    });

    const res = makeRes();
    await getMyProviderProfessions({ user: { _id: PROV_ID } }, res);
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body.approvedProfessions.map((p) => p.name), ['Plumber', 'Electrician']);
    assert.deepEqual(res.body.pendingProfessions.map((p) => p.name), ['RO & Water Purifier Technician']);
    assert.equal(res.body.offeredServices.length, 1);
    assert.equal(res.body.offeredServices[0].title, 'Tap Repair');
});

test('requestProviderProfessions writes strictly to pending fields and never self-approves roles/skills', async (t) => {
    const userDoc = {
        _id: PROV_ID,
        role: 'provider',
        providerDetails: {
            isApproved: true,
            approvedProfessionIds: [PROF_PLUMBER],
            pendingProfessionIds: [],
            approvedSkills: ['pipe-fix'],
            pendingSkills: [],
            professionReviewStatus: 'approved',
        },
        markModified() {},
        async save() { return this; },
    };

    const origUserFindById = User.findById;
    const origProfCount = ProviderProfession.countDocuments;
    User.findById = async () => userDoc;
    ProviderProfession.countDocuments = async (filter) =>
        (filter?._id?.$in || []).length;

    t.after(() => {
        User.findById = origUserFindById;
        ProviderProfession.countDocuments = origProfCount;
    });

    const res = makeRes();
    await requestProviderProfessions(
        {
            user: { _id: PROV_ID },
            body: {
                // Attempt to inject already-approved role + new role + new skill
                requestedProfessionIds: [PROF_PLUMBER, PROF_RO],
                requestedSkills: ['pipe-fix', 'ro-membrane'],
                note: '5 years RO installation experience',
            },
        },
        res
    );

    assert.equal(res.statusCode, 201);
    assert.deepEqual(userDoc.providerDetails.approvedProfessionIds, [PROF_PLUMBER]);
    assert.deepEqual(userDoc.providerDetails.approvedSkills, ['pipe-fix']);
    assert.deepEqual(userDoc.providerDetails.pendingProfessionIds, [PROF_RO]);
    assert.deepEqual(userDoc.providerDetails.pendingSkills, ['ro-membrane']);
    assert.equal(userDoc.providerDetails.professionReviewStatus, 'pending');
    assert.equal(userDoc.role, 'provider');
    const thirdRole = '507f1f77bcf86cd799439291';
    const fourthRole = '507f1f77bcf86cd799439292';
    const third = makeRes();
    await requestProviderProfessions({ user: { _id: PROV_ID }, body: { requestedProfessionIds: [thirdRole] } }, third);
    assert.equal(third.statusCode, 201);
    const fourth = makeRes();
    await requestProviderProfessions({ user: { _id: PROV_ID }, body: { requestedProfessionIds: [fourthRole] } }, fourth);
    assert.equal(fourth.statusCode, 400);
    assert.equal(userDoc.providerDetails.pendingProfessionIds.length, 2);
});

test('getMyProviderProfessions deduplicates legacy selectedOptions/offerings and drops parent rows', async (t) => {
    const SRV_BATH = '507f1f77bcf86cd799439210';
    const SUB_ACC = '507f1f77bcf86cd799439211';
    const SUB_SHOWER = '507f1f77bcf86cd799439212';
    const VAR_CEILING = '507f1f77bcf86cd799439213';
    const VAR_WALL = '507f1f77bcf86cd799439214';

    const origUserFindById = User.findById;
    const origProfFind = ProviderProfession.find;
    const origOffFind = ProviderOffering.find;
    const origSvcFind = Service.find;

    User.findById = () => ({
        select() {
            return {
                lean: async () => ({
                    _id: PROV_ID,
                    role: 'provider',
                    providerDetails: {
                        isApproved: true,
                        verificationStatus: 'verified',
                        professionReviewStatus: 'approved',
                        approvedProfessionIds: [PROF_PLUMBER],
                        pendingProfessionIds: [],
                        approvedSkills: [],
                        pendingSkills: [],
                        selectedServices: [SRV_BATH],
                        selectedOptions: [
                            // Legacy: empty subServiceId, variantId holds subId
                            { service: SRV_BATH, subServiceId: '', variantId: SUB_ACC, variantName: 'Bath Accessory Installation' },
                            // Legacy: empty subServiceId, variantId holds nested variant ID
                            { service: SRV_BATH, subServiceId: '', variantId: VAR_CEILING, variantName: 'Shower Installation — Ceiling Mounted' },
                            { service: SRV_BATH, subServiceId: '', variantId: VAR_WALL, variantName: 'Shower Installation — Wall Mounted / Handheld' },
                            // Parent sub-service row that has child variants
                            { service: SRV_BATH, subServiceId: SUB_SHOWER, variantId: 'base', variantName: 'Shower Installation' },
                            // Parent group row
                            { service: SRV_BATH, subServiceId: '', variantId: 'base', variantName: 'Bath Fittings' },
                        ],
                    },
                }),
            };
        },
    });
    ProviderProfession.find = (filter) => {
        const rows = filter?._id?.$in
            ? [{ _id: PROF_PLUMBER, name: 'Plumber', slug: 'plumber', isActive: true }]
            : [{ _id: PROF_PLUMBER, name: 'Plumber', slug: 'plumber', isActive: true }];
        const chain = { select() { return chain; }, sort() { return chain; }, lean: async () => rows };
        return chain;
    };
    ProviderOffering.find = () => ({
        select() {
            return {
                lean: async () => [
                    // Modern duplicate entries overlapping legacy selectedOptions
                    { serviceGroupId: SRV_BATH, subServiceId: SUB_ACC, variantId: 'base', title: 'Bath Accessory Installation' },
                    { serviceGroupId: SRV_BATH, subServiceId: SUB_SHOWER, variantId: VAR_CEILING, title: 'Shower Installation — Ceiling Mounted' },
                    { serviceGroupId: SRV_BATH, subServiceId: SUB_SHOWER, variantId: VAR_WALL, title: 'Shower Installation — Wall Mounted / Handheld' },
                    { serviceGroupId: SRV_BATH, subServiceId: '', variantId: 'base', title: 'Bath Fittings' },
                ],
            };
        },
    });
    Service.find = () => ({
        select() {
            return {
                populate() {
                    return {
                        lean: async () => [
                            {
                                _id: SRV_BATH,
                                title: 'Bath Fittings',
                                category: 'Plumbers',
                                categoryId: { name: 'Plumbers' },
                                subServices: [
                                    { _id: SUB_ACC, title: 'Bath Accessory Installation', variants: [] },
                                    {
                                        _id: SUB_SHOWER,
                                        title: 'Shower Installation',
                                        variants: [
                                            { _id: VAR_CEILING, title: 'Ceiling Mounted' },
                                            { _id: VAR_WALL, title: 'Wall Mounted / Handheld' },
                                        ],
                                    },
                                ],
                                variants: [],
                            },
                        ],
                    };
                },
            };
        },
    });

    t.after(() => {
        User.findById = origUserFindById;
        ProviderProfession.find = origProfFind;
        ProviderOffering.find = origOffFind;
        Service.find = origSvcFind;
    });

    const res = makeRes();
    await getMyProviderProfessions({ user: { _id: PROV_ID } }, res);
    assert.equal(res.statusCode, 200);
    assert.deepEqual(
        res.body.offeredServices.map((s) => s.title),
        ['Bath Accessory Installation', 'Ceiling Mounted', 'Wall Mounted / Handheld']
    );
    assert.ok(res.body.offeredServices.every((s) => s.serviceTitle === 'Bath Fittings'));
});

test('end-to-end admin approve/reject/preserve flow persists, emits socket event, and resolves verified skill names', async (t) => {
    const SRV_BATH = '507f1f77bcf86cd799439210';
    const SUB_ACC = '507f1f77bcf86cd799439211';
    const SUB_SHOWER = '507f1f77bcf86cd799439212';
    const VAR_CEILING = '507f1f77bcf86cd799439213';
    const DELETED_SRV = '507f1f77bcf86cd799439999';

    const profDocs = [
        { _id: PROF_PLUMBER, name: 'Plumber', slug: 'plumber', isActive: true },
        { _id: PROF_ELEC, name: 'Electrician', slug: 'electrician', isActive: true },
        { _id: PROF_RO, name: 'RO & Water Purifier Technician', slug: 'ro-water-purifier-technician', isActive: true },
    ];

    const userDoc = {
        _id: PROV_ID,
        role: 'provider',
        providerDetails: {
            isApproved: true,
            verificationStatus: 'verified',
            approvedProfessionIds: [PROF_PLUMBER],
            pendingProfessionIds: [],
            approvedSkills: [`sub:${SRV_BATH}:${SUB_ACC}`, `var:${SRV_BATH}:${SUB_SHOWER}::${VAR_CEILING}`, `var:${SRV_BATH}:${SUB_SHOWER}:${VAR_CEILING}`, `svc:${DELETED_SRV}`],
            pendingSkills: [],
            selectedServices: [],
            selectedOptions: [],
            professionReviewStatus: 'approved',
            professionReviewNote: '',
        },
        markModified() {},
        async save() { return this; },
    };

    const emittedEvents = [];
    const mockIo = {
        to(room) {
            return {
                emit(eventName, payload) {
                    emittedEvents.push({ room, eventName, payload });
                },
            };
        },
    };

    const origUserFindById = User.findById;
    const origProfFind = ProviderProfession.find;
    const origProfCount = ProviderProfession.countDocuments;
    const origOffFind = ProviderOffering.find;
    const origSvcFind = Service.find;
    const origAppUpdateMany = ProviderApplication.updateMany;

    User.findById = (id) => {
        if (String(id) !== PROV_ID) return null;
        return {
            ...userDoc,
            select() {
                return {
                    lean: async () => ({
                        _id: userDoc._id,
                        role: userDoc.role,
                        providerDetails: JSON.parse(JSON.stringify(userDoc.providerDetails)),
                    }),
                };
            },
            then(resolve, reject) {
                return Promise.resolve(userDoc).then(resolve, reject);
            },
        };
    };
    ProviderProfession.find = (filter) => {
        const rows = filter?._id?.$in
            ? profDocs.filter((p) => filter._id.$in.map(String).includes(p._id))
            : profDocs.filter((p) => p.isActive);
        const chain = { select() { return chain; }, sort() { return chain; }, lean: async () => rows };
        return chain;
    };
    ProviderProfession.countDocuments = async (filter) => (filter?._id?.$in || []).length;
    ProviderOffering.find = () => ({ select() { return { lean: async () => [] }; } });
    Service.find = () => ({
        select() {
            return {
                populate() {
                    return {
                        lean: async () => [
                            {
                                _id: SRV_BATH,
                                title: 'Bath Fittings',
                                category: 'Plumbers',
                                categoryId: { name: 'Plumbers' },
                                subServices: [
                                    { _id: SUB_ACC, title: 'Bath Accessory Installation', variants: [] },
                                    {
                                        _id: SUB_SHOWER,
                                        title: 'Shower Installation',
                                        variants: [{ _id: VAR_CEILING, title: 'Ceiling Mounted' }],
                                    },
                                ],
                                variants: [],
                            },
                        ],
                    };
                },
            };
        },
    });
    ProviderApplication.updateMany = async () => ({ modifiedCount: 1 });

    t.after(() => {
        User.findById = origUserFindById;
        ProviderProfession.find = origProfFind;
        ProviderProfession.countDocuments = origProfCount;
        ProviderOffering.find = origOffFind;
        Service.find = origSvcFind;
        ProviderApplication.updateMany = origAppUpdateMany;
    });

    // 1. Provider submits two pending professions & two custom pending skills
    const reqRes = makeRes();
    await requestProviderProfessions(
        {
            user: { _id: PROV_ID },
            io: mockIo,
            body: {
                requestedProfessionIds: [PROF_ELEC, PROF_RO],
                requestedSkills: ['ro-membrane', 'tv-diagnostics'],
                note: 'Certifications uploaded',
            },
        },
        reqRes
    );
    assert.equal(reqRes.statusCode, 201);
    assert.equal(emittedEvents.length, 1);
    assert.equal(emittedEvents[0].eventName, 'providerProfessionsUpdated');
    assert.equal(emittedEvents[0].room, PROV_ID);

    // 2. Admin approves Electrician + ro-membrane, keeps RO + tv-diagnostics pending
    const partialRes = makeRes();
    await updateAdminProviderProfessions(
        {
            params: { userId: PROV_ID },
            io: mockIo,
            body: {
                approvedProfessionIds: [PROF_PLUMBER, PROF_ELEC],
                pendingProfessionIds: [PROF_RO],
                approvedSkills: [...userDoc.providerDetails.approvedSkills, 'ro-membrane'],
                pendingSkills: ['tv-diagnostics'],
                professionReviewNote: 'RO still pending verification',
            },
        },
        partialRes
    );
    assert.equal(partialRes.statusCode, 200);
    assert.equal(partialRes.body.providerDetails.professionReviewStatus, 'pending');
    assert.equal(emittedEvents.length, 2);
    assert.equal(emittedEvents[1].payload.professionReviewStatus, 'pending');

    // 3. Provider GET /api/provider/professions reflects partial approval with verified labels (no raw hex!)
    const midGet = makeRes();
    await getMyProviderProfessions({ user: { _id: PROV_ID } }, midGet);
    assert.equal(midGet.statusCode, 200);
    assert.deepEqual(midGet.body.approvedProfessions.map((p) => p.name), ['Plumber', 'Electrician']);
    assert.deepEqual(midGet.body.pendingProfessions.map((p) => p.name), ['RO & Water Purifier Technician']);
    assert.deepEqual(
        midGet.body.approvedSkillItems.map((s) => s.label),
        ['Bath Accessory Installation', 'Ceiling Mounted', 'RO Membrane']
    );
    assert.deepEqual(midGet.body.pendingSkillItems.map((s) => s.label), ['TV Diagnostics']);
    assert.ok(midGet.body.approvedSkillItems.every((s) => !/[a-f0-9]{24}/i.test(s.label)));

    // 4. Admin rejects RO and tv-diagnostics while preserving Plumber, Electrician, and approved skills
    const rejectRes = makeRes();
    await updateAdminProviderProfessions(
        {
            params: { userId: PROV_ID },
            io: mockIo,
            body: {
                approvedProfessionIds: [PROF_PLUMBER, PROF_ELEC],
                pendingProfessionIds: [],
                approvedSkills: userDoc.providerDetails.approvedSkills,
                pendingSkills: [],
                professionReviewNote: 'Need certificate for RO',
            },
        },
        rejectRes
    );
    assert.equal(rejectRes.statusCode, 200);
    assert.equal(rejectRes.body.providerDetails.professionReviewStatus, 'approved');
    assert.equal(emittedEvents.length, 3);

    // 5. Final fresh GET verifies persistence (equivalent to page reload)
    const finalGet = makeRes();
    await getMyProviderProfessions({ user: { _id: PROV_ID } }, finalGet);
    assert.equal(finalGet.statusCode, 200);
    assert.equal(finalGet.body.professionReviewStatus, 'approved');
    assert.deepEqual(finalGet.body.approvedProfessions.map((p) => p.name), ['Plumber', 'Electrician']);
    assert.deepEqual(finalGet.body.pendingProfessions, []);
    assert.deepEqual(finalGet.body.pendingSkillItems, []);
    assert.deepEqual(
        finalGet.body.approvedSkillItems.map((s) => s.label),
        ['Bath Accessory Installation', 'Ceiling Mounted', 'RO Membrane']
    );
});
