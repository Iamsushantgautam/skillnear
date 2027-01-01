import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import Category from '../models/Category.js';
import Service from '../models/Service.js';
import User from '../models/User.js';
import Notification from '../models/Notification.js';
import ProviderProfession from '../models/ProviderProfession.js';
import {
    buildCategoryEligibleProfessionMap,
    validateCategoryConsultations,
} from '../utils/providerApplicationHelpers.js';
import {
    createCatalogService,
    updateCatalogService,
} from '../controllers/adminCatalogController.js';
import {
    submitProviderCategoryRequest,
    getProviderCategoryRequests,
} from '../controllers/userController.js';

const PROF_PLUMBER = '507f1f77bcf86cd799439101';
const PROF_ELEC = '507f1f77bcf86cd799439102';
const PROF_CARPENTER = '507f1f77bcf86cd799439103';
const PROF_INACTIVE = '507f1f77bcf86cd799439109';
const CAT_PLUMBERS = '507f1f77bcf86cd799439200';
const SRV_CONSULT = '507f1f77bcf86cd799439250';
const ADMIN_ID = '507f1f77bcf86cd799439300';
const PROV_ID = '507f1f77bcf86cd799439301';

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

test('buildCategoryEligibleProfessionMap and validateCategoryConsultations enforce active, verified, and category-matched professions', () => {
    const categories = [{ _id: CAT_PLUMBERS, name: 'Plumbers', slug: 'plumbers', isActive: true }];
    const activeProfs = new Set([PROF_PLUMBER, PROF_ELEC, PROF_CARPENTER]);
    const profNames = new Map([
        [PROF_PLUMBER, 'Plumber'],
        [PROF_ELEC, 'Electrician'],
        [PROF_CARPENTER, 'Carpenter'],
    ]);

    const services = [
        {
            _id: SRV_CONSULT,
            categoryId: CAT_PLUMBERS,
            isActive: true,
            isConsultation: true,
            eligibleProfessionIds: [PROF_PLUMBER, PROF_ELEC],
        },
        {
            _id: '507f1f77bcf86cd799439251',
            categoryId: CAT_PLUMBERS,
            isActive: true,
            isConsultation: false,
            eligibleProfessionIds: [PROF_PLUMBER, PROF_CARPENTER],
        },
    ];

    const catMap = buildCategoryEligibleProfessionMap(services, activeProfs);
    // Standalone consultation mapping takes precedence over regular service union
    assert.deepEqual(Array.from(catMap.get(CAT_PLUMBERS)).sort(), [PROF_PLUMBER, PROF_ELEC].sort());

    const baseCtx = {
        categories,
        allowedCategoryId: CAT_PLUMBERS,
        activeProfessionIds: activeProfs,
        providerApprovedProfessionIds: new Set([PROF_PLUMBER, PROF_CARPENTER]),
        categoryEligibleProfessionIdsByCatId: catMap,
        professionNameById: profNames,
        requireProfession: true,
        requireCategoryMapping: true,
    };

    // Valid: verified Plumber on Plumbers consultation
    const ok = validateCategoryConsultations(
        [{ categoryId: CAT_PLUMBERS, categorySlug: 'plumbers', professionId: PROF_PLUMBER, feeInPaise: 9900, description: 'Visit' }],
        baseCtx
    );
    assert.equal(ok.valid, true);
    assert.equal(ok.consultations[0].professionId, PROF_PLUMBER);
    assert.equal(ok.consultations[0].professionName, 'Plumber');
    assert.equal(ok.consultations[0].feeInPaise, 9900);

    // Reject missing profession
    const missing = validateCategoryConsultations(
        [{ categoryId: CAT_PLUMBERS, categorySlug: 'plumbers', feeInPaise: 9900 }],
        baseCtx
    );
    assert.equal(missing.valid, false);
    assert.equal(missing.code, 'PROFESSION_REQUIRED');

    // Reject inactive profession
    const inactive = validateCategoryConsultations(
        [{ categoryId: CAT_PLUMBERS, categorySlug: 'plumbers', professionId: PROF_INACTIVE, feeInPaise: 9900 }],
        baseCtx
    );
    assert.equal(inactive.valid, false);
    assert.equal(inactive.code, 'INVALID_PROFESSION');

    // Reject pending/unapproved profession (Electrician is eligible for category, but NOT approved for this provider)
    const pending = validateCategoryConsultations(
        [{ categoryId: CAT_PLUMBERS, categorySlug: 'plumbers', professionId: PROF_ELEC, feeInPaise: 9900 }],
        baseCtx
    );
    assert.equal(pending.valid, false);
    assert.equal(pending.code, 'PROFESSION_NOT_APPROVED');

    // Reject unrelated profession (Carpenter is approved for this provider, but NOT mapped to Plumbers consultation)
    const unrelated = validateCategoryConsultations(
        [{ categoryId: CAT_PLUMBERS, categorySlug: 'plumbers', professionId: PROF_CARPENTER, feeInPaise: 9900 }],
        baseCtx
    );
    assert.equal(unrelated.valid, false);
    assert.equal(unrelated.code, 'PROFESSION_CATEGORY_MISMATCH');

    // Reject unmapped category consultation
    const unmapped = validateCategoryConsultations(
        [{ categoryId: CAT_PLUMBERS, categorySlug: 'plumbers', professionId: PROF_PLUMBER, feeInPaise: 9900 }],
        {
            ...baseCtx,
            categoryEligibleProfessionIdsByCatId: new Map([[CAT_PLUMBERS, new Set()]]),
        }
    );
    assert.equal(unmapped.valid, false);
    assert.equal(unmapped.code, 'CONSULTATION_UNMAPPED');
});

test('admin createCatalogService and updateCatalogService validate profession IDs and clear Unmapped status', async (t) => {
    const activeProfs = [
        { _id: PROF_PLUMBER, name: 'Plumber', isActive: true },
        { _id: PROF_ELEC, name: 'Electrician', isActive: true },
    ];
    let savedDoc = null;

    const origCatFindById = Category.findById;
    const origSrvFindOne = Service.findOne;
    const origSrvCreate = Service.create;
    const origSrvFindById = Service.findById;
    const origProfFind = ProviderProfession.find;

    Category.findById = () => ({
        lean: async () => ({ _id: CAT_PLUMBERS, name: 'Plumbers', slug: 'plumbers', isActive: true }),
    });
    Service.findOne = () => ({
        select() { return { lean: async () => null }; },
        sort() { return { select() { return { lean: async () => null }; } }; },
    });
    Service.create = async (doc) => {
        savedDoc = { _id: SRV_CONSULT, businessType: 'service', isDeleted: false, ...doc };
        return savedDoc;
    };
    Service.findById = () => {
        if (!savedDoc) return null;
        return {
            ...savedDoc,
            toObject() { return { ...savedDoc }; },
            async save() {
                Object.assign(savedDoc, this);
                delete savedDoc.toObject;
                delete savedDoc.save;
                return this;
            },
            populate() {
                return {
                    populate() {
                        return { lean: async () => ({ ...savedDoc, categoryId: { _id: CAT_PLUMBERS, name: 'Plumbers', slug: 'plumbers' } }) };
                    },
                };
            },
        };
    };
    ProviderProfession.find = (filter) => ({
        select() {
            return {
                lean: async () => {
                    const reqIds = filter?._id?.$in?.map(String);
                    return reqIds
                        ? activeProfs.filter((p) => reqIds.includes(p._id))
                        : activeProfs;
                },
            };
        },
    });

    t.after(() => {
        Category.findById = origCatFindById;
        Service.findOne = origSrvFindOne;
        Service.create = origSrvCreate;
        Service.findById = origSrvFindById;
        ProviderProfession.find = origProfFind;
    });

    // Reject inactive profession ID on admin create
    const badRes = makeRes();
    await createCatalogService(
        {
            user: { _id: ADMIN_ID },
            body: {
                categoryId: CAT_PLUMBERS,
                title: 'Plumber Consultation',
                description: 'Inspection visit',
                price: 99,
                duration: '30 min',
                isConsultation: true,
                eligibleProfessionIds: [PROF_INACTIVE],
            },
        },
        badRes
    );
    assert.equal(badRes.statusCode, 400);
    assert.equal(badRes.body.code, 'INVALID_PROFESSION');

    // Accept multi-profession consultation creation & clear Unmapped
    const okRes = makeRes();
    await createCatalogService(
        {
            user: { _id: ADMIN_ID },
            body: {
                categoryId: CAT_PLUMBERS,
                title: 'Plumber Consultation',
                description: 'Inspection visit',
                price: 99,
                duration: '30 min',
                isConsultation: true,
                eligibleProfessionIds: [PROF_PLUMBER, PROF_ELEC],
            },
        },
        okRes
    );
    assert.equal(okRes.statusCode, 201);
    assert.equal(okRes.body.service.isConsultation, true);
    assert.equal(okRes.body.service.price, 99);
    assert.equal(okRes.body.service.duration, '30 min');
    assert.deepEqual(okRes.body.service.eligibleProfessionIds, [PROF_PLUMBER, PROF_ELEC]);
    assert.equal(okRes.body.service.mappingSummary.hasUnmappedActiveItems, false);

    // Reject inactive profession ID on admin update
    const badUpdate = makeRes();
    await updateCatalogService(
        {
            user: { _id: ADMIN_ID },
            params: { id: SRV_CONSULT },
            body: { eligibleProfessionIds: [PROF_INACTIVE] },
        },
        badUpdate
    );
    assert.equal(badUpdate.statusCode, 400);
    assert.equal(badUpdate.body.code, 'INVALID_PROFESSION');
});

test('provider submitProviderCategoryRequest saves verified professionId on consultation and corrects unmapped offers', async (t) => {
    const userDoc = {
        _id: PROV_ID,
        name: 'Test Plumber',
        role: 'provider',
        providerDetails: {
            isApproved: true,
            approvedProfessionIds: [PROF_PLUMBER],
            pendingProfessionIds: [PROF_ELEC],
            selectedCategories: [],
            selectedServices: [],
            selectedOptions: [],
            categoryConsultations: [
                { categoryId: CAT_PLUMBERS, categorySlug: 'plumbers', categoryName: 'Plumbers', enabled: true, feeInPaise: 9900, description: 'Old unmapped' },
            ],
            categoryRequests: [],
        },
        markModified() {},
        async save() { return this; },
    };

    const origUserFindById = User.findById;
    const origUserFind = User.find;
    const origCatFindOne = Category.findOne;
    const origSrvFind = Service.find;
    const origProfFind = ProviderProfession.find;
    const origNotifCreate = Notification.create;

    User.findById = async () => userDoc;
    User.find = () => ({ select() { return { lean: async () => [] }; } });
    Category.findOne = () => ({
        lean: async () => ({ _id: CAT_PLUMBERS, name: 'Plumbers', slug: 'plumbers', isActive: true }),
    });
    Service.find = () => ({
        select() {
            return {
                lean: async () => [
                    {
                        _id: SRV_CONSULT,
                        title: 'Plumber Consultation',
                        category: 'Plumbers',
                        categoryId: CAT_PLUMBERS,
                        isActive: true,
                        isApproved: true,
                        isConsultation: true,
                        eligibleProfessionIds: [PROF_PLUMBER, PROF_ELEC],
                        subServices: [],
                        variants: [],
                    },
                ],
            };
        },
    });
    ProviderProfession.find = () => ({
        select() {
            return {
                lean: async () => [
                    { _id: PROF_PLUMBER, name: 'Plumber' },
                    { _id: PROF_ELEC, name: 'Electrician' },
                ],
            };
        },
    });
    Notification.create = async () => ({});

    t.after(() => {
        User.findById = origUserFindById;
        User.find = origUserFind;
        Category.findOne = origCatFindOne;
        Service.find = origSrvFind;
        ProviderProfession.find = origProfFind;
        Notification.create = origNotifCreate;
    });

    // Pending profession (Electrician) MUST be rejected
    const pendingRes = makeRes();
    await submitProviderCategoryRequest(
        {
            user: { _id: PROV_ID },
            body: {
                categorySlug: 'plumbers',
                selectedOptions: [],
                categoryConsultations: [
                    { categoryId: CAT_PLUMBERS, categorySlug: 'plumbers', professionId: PROF_ELEC, feeInPaise: 14900, description: 'Visit' },
                ],
            },
        },
        pendingRes
    );
    assert.equal(pendingRes.statusCode, 400);
    assert.equal(pendingRes.body.code, 'PROFESSION_NOT_APPROVED');

    // Verified eligible profession (Plumber) succeeds and persists pending review without auto-approving role
    const okRes = makeRes();
    await submitProviderCategoryRequest(
        {
            user: { _id: PROV_ID },
            body: {
                categorySlug: 'plumbers',
                selectedOptions: [],
                categoryConsultations: [
                    { categoryId: CAT_PLUMBERS, categorySlug: 'plumbers', professionId: PROF_PLUMBER, feeInPaise: 14900, description: 'Inspection & estimate' },
                ],
            },
        },
        okRes
    );
    assert.equal(okRes.statusCode, 201);
    assert.equal(okRes.body.request.status, 'pending');
    assert.equal(okRes.body.request.categoryConsultations[0].professionId, PROF_PLUMBER);
    assert.equal(okRes.body.request.categoryConsultations[0].professionName, 'Plumber');
    assert.equal(okRes.body.request.categoryConsultations[0].feeInPaise, 14900);
    assert.deepEqual(userDoc.providerDetails.approvedProfessionIds, [PROF_PLUMBER]);
    assert.deepEqual(userDoc.providerDetails.pendingProfessionIds, [PROF_ELEC]);

    // Simulate reload/reopen via GET /api/users/provider/category-requests
    const origUserFindByIdChain = User.findById;
    const origCatFind = Category.find;
    const origSrvFindReload = Service.find;
    User.findById = () => ({
        select() {
            return {
                lean: async () => ({
                    ...userDoc,
                    providerDetails: {
                        ...userDoc.providerDetails,
                        categoryRequests: userDoc.providerDetails.categoryRequests.map((r) => ({
                            ...r,
                            categoryConsultations: r.categoryConsultations.map((c) => ({
                                ...c,
                                professionName: '', // verify backend enriches missing name on reload too
                            })),
                        })),
                    },
                }),
            };
        },
    });
    Category.find = () => ({
        select() {
            return {
                lean: async () => [{ _id: CAT_PLUMBERS, name: 'Plumbers', slug: 'plumbers', image: '', isActive: true }],
            };
        },
    });
    Service.find = () => ({
        populate() {
            return {
                select() {
                    return { lean: async () => [] };
                },
            };
        },
    });
    try {
        const reloadRes = makeRes();
        await getProviderCategoryRequests({ user: { _id: PROV_ID } }, reloadRes);
        assert.equal(reloadRes.statusCode, 200);
        assert.equal(reloadRes.body.requests.length, 1);
        const reloaded = reloadRes.body.requests[0];
        assert.equal(reloaded.status, 'pending');
        assert.equal(reloaded.categoryConsultations.length, 1);
        assert.equal(reloaded.categoryConsultations[0].professionId, PROF_PLUMBER);
        assert.equal(reloaded.categoryConsultations[0].professionName, 'Plumber');
        assert.equal(reloaded.categoryConsultations[0].feeInPaise, 14900);
    } finally {
        User.findById = origUserFindByIdChain;
        Category.find = origCatFind;
        Service.find = origSrvFindReload;
    }
});

test('StepServicesPricing consultation modal has no nested form and ProviderCatalogSelector reuses customer SubServiceRow outside Category Edit', () => {
    const stepUrl = new URL('../../client/src/components/providerOnboarding/StepServicesPricing.jsx', import.meta.url);
    const modalUrl = new URL('../../client/src/components/providerOnboarding/ConsultationEditorModal.jsx', import.meta.url);
    const selectorUrl = new URL('../../client/src/components/dashboard/ProviderCatalogSelector.jsx', import.meta.url);
    const subRowUrl = new URL('../../client/src/components/catalog/SubServiceRow.jsx', import.meta.url);
    const stepSrc = fs.readFileSync(stepUrl, 'utf8');
    const modalSrc = fs.readFileSync(modalUrl, 'utf8');
    const selectorSrc = fs.readFileSync(selectorUrl, 'utf8');
    const subRowSrc = fs.readFileSync(subRowUrl, 'utf8');

    // No nested <form> or submit button inside StepServicesPricing or ConsultationEditorModal
    assert.equal(/<form\b/i.test(stepSrc), false);
    assert.equal(/type=["']submit["']/i.test(stepSrc), false);
    assert.equal(/<form\b/i.test(modalSrc), false);
    assert.equal(/type=["']submit["']/i.test(modalSrc), false);
    assert.equal(stepSrc.includes('createPortal'), true);
    assert.equal(modalSrc.includes('createPortal'), true);
    assert.equal(stepSrc.includes('handleSaveConsult'), true);
    assert.equal(stepSrc.includes('ConsultationEditorModal'), true);

    // ProviderCatalogSelector reuses customer SubServiceRow directly & hides consultation inside Category Edit
    assert.equal(selectorSrc.includes("import SubServiceRow from '../catalog/SubServiceRow'"), true);
    assert.equal(selectorSrc.includes('<SubServiceRow'), true);
    assert.equal(selectorSrc.includes('actionSlot='), true);
    assert.equal(selectorSrc.includes('showConsultation={false}'), true);
    assert.equal(selectorSrc.includes('ConsultationEditorModal'), true);
    assert.equal(selectorSrc.includes('categoryConsultationsRef'), true);
    assert.equal(selectorSrc.includes('submitError'), true);
    assert.equal(selectorSrc.includes("api.post('/api/users/provider/category-requests'"), true);

    // Customer SubServiceRow keeps AddButton unchanged when actionSlot is unset
    assert.equal(subRowSrc.includes('actionSlot = null'), true);
    assert.equal(subRowSrc.includes('<AddButton'), true);
});
