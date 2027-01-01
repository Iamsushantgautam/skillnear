import test from 'node:test';
import assert from 'node:assert/strict';
import Service from '../models/Service.js';
import ServiceDetail from '../models/ServiceDetail.js';
import Review from '../models/Review.js';
import User from '../models/User.js';
import ProviderOffering from '../models/ProviderOffering.js';
import {
    getPublicServiceItemDetails,
    getAdminServiceItemDetails,
    upsertAdminServiceItemDetails,
    deleteAdminServiceItemDetails,
} from '../controllers/serviceDetailController.js';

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

const SVC_NESTED_ID = '507f1f77bcf86cd799439101';
const SUB_ACTIVE_ID = '507f1f77bcf86cd799439201';
const SUB_INACTIVE_LOC_ID = '507f1f77bcf86cd799439202';
const VAR_1_ID = '507f1f77bcf86cd799439301';
const VAR_2_ID = '507f1f77bcf86cd799439302';
const SVC_STANDALONE_ID = '507f1f77bcf86cd799439102';
const SVC_CONSULT_ID = '507f1f77bcf86cd799439103';
const SVC_SHOP_ID = '507f1f77bcf86cd799439104';

test('admin service detail endpoints resolve nested, inactive, location-restricted, standalone, and consultation items without substituting base', async (t) => {
    const services = new Map([
        [
            SVC_NESTED_ID,
            {
                _id: SVC_NESTED_ID,
                title: 'Bath Fittings',
                category: 'Plumbers',
                categoryId: { _id: '507f1f77bcf86cd799439011', name: 'Plumbers', slug: 'plumbers', isActive: true },
                businessType: 'service',
                isActive: true,
                isApproved: true,
                currency: 'INR',
                subServices: [
                    {
                        _id: SUB_ACTIVE_ID,
                        title: 'Shower Installation',
                        slug: 'shower-installation',
                        isActive: true,
                        isAvailable: true,
                        supportedLocations: ['Lucknow'],
                        displayOrder: 0,
                        variants: [
                            { _id: VAR_1_ID, title: 'Ceiling Mounted', price: 209, isActive: true, isAvailable: true, supportedLocations: ['Lucknow'] },
                            { _id: VAR_2_ID, title: 'Wall Mounted', price: 174, isActive: false, isAvailable: false, supportedLocations: ['Delhi'] },
                        ],
                    },
                    {
                        _id: SUB_INACTIVE_LOC_ID,
                        title: 'Grouting',
                        slug: 'grouting',
                        price: 299,
                        isActive: false,
                        isAvailable: false,
                        supportedLocations: ['Delhi'],
                        displayOrder: 1,
                        variants: [],
                    },
                ],
            },
        ],
        [
            SVC_STANDALONE_ID,
            {
                _id: SVC_STANDALONE_ID,
                title: 'Standalone Pipe Check',
                category: 'Plumbers',
                categoryId: { _id: '507f1f77bcf86cd799439011', name: 'Plumbers', slug: 'plumbers', isActive: true },
                businessType: 'service',
                isActive: false,
                isApproved: true,
                price: 149,
                currency: 'INR',
                subServices: [],
            },
        ],
        [
            SVC_CONSULT_ID,
            {
                _id: SVC_CONSULT_ID,
                title: 'Plumber Consultation',
                category: 'Plumbers',
                categoryId: { _id: '507f1f77bcf86cd799439011', name: 'Plumbers', slug: 'plumbers', isActive: true },
                businessType: 'service',
                isConsultation: true,
                consultationFeeCovers: 'On-site fault diagnosis',
                isActive: true,
                isApproved: true,
                price: 99,
                currency: 'INR',
                subServices: [],
            },
        ],
        [
            SVC_SHOP_ID,
            {
                _id: SVC_SHOP_ID,
                title: 'Local Hardware Shop',
                category: 'Plumbers',
                businessType: 'shop',
                isActive: true,
                isApproved: true,
                subServices: [],
            },
        ],
    ]);

    const detailStore = new Map();

    const origServiceFindById = Service.findById;
    const origDetailFindOne = ServiceDetail.findOne;
    const origDetailUpdate = ServiceDetail.findOneAndUpdate;
    const origDetailDelete = ServiceDetail.deleteOne;
    const origReviewFind = Review.find;
    const origUserFind = User.find;
    const origOfferingDistinct = ProviderOffering.distinct;

    Service.findById = (id) => {
        const doc = services.get(String(id)) || null;
        const chain = {
            populate() { return chain; },
            lean: async () => doc,
        };
        return chain;
    };
    ServiceDetail.findOne = (filter) => ({
        lean: async () => detailStore.get(`${filter.serviceId}:${filter.subServiceId}`) || null,
    });
    ServiceDetail.findOneAndUpdate = (filter, update) => ({
        lean: async () => {
            const doc = { ...update.$set };
            detailStore.set(`${filter.serviceId}:${filter.subServiceId}`, doc);
            return doc;
        },
    });
    ServiceDetail.deleteOne = async (filter) => {
        detailStore.delete(`${filter.serviceId}:${filter.subServiceId}`);
        return { deletedCount: 1 };
    };
    Review.find = () => {
        const chain = {
            populate() { return chain; },
            sort() { return chain; },
            limit() { return chain; },
            lean: async () => [],
        };
        return chain;
    };
    User.find = () => {
        const chain = {
            select() { return chain; },
            sort() { return chain; },
            limit() { return chain; },
            lean: async () => [],
        };
        return chain;
    };
    ProviderOffering.distinct = async () => [];

    t.after(() => {
        Service.findById = origServiceFindById;
        ServiceDetail.findOne = origDetailFindOne;
        ServiceDetail.findOneAndUpdate = origDetailUpdate;
        ServiceDetail.deleteOne = origDetailDelete;
        Review.find = origReviewFind;
        User.find = origUserFind;
        ProviderOffering.distinct = origOfferingDistinct;
    });

    // 1. Nested service rejects 'base' (never substitutes another item)
    const baseErrRes = makeRes();
    await getAdminServiceItemDetails({ params: { serviceId: SVC_NESTED_ID, subServiceId: 'base' } }, baseErrRes);
    assert.equal(baseErrRes.statusCode, 404);
    assert.equal(baseErrRes.body.code, 'ITEM_NOT_FOUND');

    // 2. Active nested sub-service returns ALL variants (including inactive/Delhi) for admin
    const activeSubRes = makeRes();
    await getAdminServiceItemDetails({ params: { serviceId: SVC_NESTED_ID, subServiceId: SUB_ACTIVE_ID } }, activeSubRes);
    assert.equal(activeSubRes.statusCode, 200);
    assert.equal(activeSubRes.body.item.subServiceId, SUB_ACTIVE_ID);
    assert.equal(activeSubRes.body.item.variants.length, 2);

    // 3. Inactive + Delhi-only nested sub-service (Grouting) resolves for admin GET, PUT, and DELETE
    const groutingRes = makeRes();
    await getAdminServiceItemDetails({ params: { serviceId: SVC_NESTED_ID, subServiceId: SUB_INACTIVE_LOC_ID } }, groutingRes);
    assert.equal(groutingRes.statusCode, 200);
    assert.equal(groutingRes.body.item.title, 'Grouting');
    assert.equal(groutingRes.body.item.subServiceId, SUB_INACTIVE_LOC_ID);

    // Public endpoint still hides inactive/non-Lucknow item
    const pubGroutingRes = makeRes();
    await getPublicServiceItemDetails({ params: { serviceId: SVC_NESTED_ID, subServiceId: SUB_INACTIVE_LOC_ID } }, pubGroutingRes);
    assert.equal(pubGroutingRes.statusCode, 404);

    // Save custom details using slug alias -> persisted under canonical ObjectId
    const saveRes = makeRes();
    await upsertAdminServiceItemDetails(
        {
            params: { serviceId: SVC_NESTED_ID, subServiceId: 'grouting' },
            user: { _id: '507f1f77bcf86cd799439999' },
            body: {
                displayDescription: 'Deep tile grouting',
                howItWorks: { visible: true, title: 'Working process', displayOrder: 1, steps: [{ title: 'Clean joints', description: 'Vacuum debris' }] },
                topTechnicians: { visible: true, title: 'Top technicians', displayOrder: 2, image: '/images/tech-banner.webp' },
                faqs: { visible: true, title: 'FAQs', displayOrder: 4, items: [{ question: 'How long?', answer: '45 mins' }] },
            },
        },
        saveRes
    );
    assert.equal(saveRes.statusCode, 200);
    assert.equal(saveRes.body.details.subServiceId, SUB_INACTIVE_LOC_ID);

    // Reopen returns saved custom details intact
    const reopenRes = makeRes();
    await getAdminServiceItemDetails({ params: { serviceId: SVC_NESTED_ID, subServiceId: SUB_INACTIVE_LOC_ID } }, reopenRes);
    assert.equal(reopenRes.statusCode, 200);
    assert.equal(reopenRes.body.hasCustomDetails, true);
    assert.equal(reopenRes.body.details.displayDescription, 'Deep tile grouting');
    assert.equal(reopenRes.body.details.howItWorks.steps[0].title, 'Clean joints');
    assert.equal(reopenRes.body.details.topTechnicians.image, '/images/tech-banner.webp');
    assert.equal(reopenRes.body.details.faqs.items[0].answer, '45 mins');

    // Reset via slug deletes canonical key
    const delRes = makeRes();
    await deleteAdminServiceItemDetails({ params: { serviceId: SVC_NESTED_ID, subServiceId: 'grouting' } }, delRes);
    assert.equal(delRes.statusCode, 200);
    const afterDelRes = makeRes();
    await getAdminServiceItemDetails({ params: { serviceId: SVC_NESTED_ID, subServiceId: SUB_INACTIVE_LOC_ID } }, afterDelRes);
    assert.equal(afterDelRes.body.hasCustomDetails, false);

    // 4. Standalone inactive service resolves 'base' for admin
    const standRes = makeRes();
    await getAdminServiceItemDetails({ params: { serviceId: SVC_STANDALONE_ID, subServiceId: 'base' } }, standRes);
    assert.equal(standRes.statusCode, 200);
    assert.equal(standRes.body.item.subServiceId, 'base');
    assert.equal(standRes.body.item.title, 'Standalone Pipe Check');

    // 5. Consultation resolves 'base' with consultation metadata
    const consultRes = makeRes();
    await getAdminServiceItemDetails({ params: { serviceId: SVC_CONSULT_ID, subServiceId: 'base' } }, consultRes);
    assert.equal(consultRes.statusCode, 200);
    assert.equal(consultRes.body.serviceGroup.isConsultation, true);
    assert.equal(consultRes.body.serviceGroup.consultationFeeCovers, 'On-site fault diagnosis');

    // 6. Shop listing returns 404
    const shopRes = makeRes();
    await getAdminServiceItemDetails({ params: { serviceId: SVC_SHOP_ID, subServiceId: 'base' } }, shopRes);
    assert.equal(shopRes.statusCode, 404);
});
