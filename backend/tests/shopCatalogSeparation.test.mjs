import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import Category from '../models/Category.js';
import Service from '../models/Service.js';
import { buildCategoryPayload, buildServiceGroupNode } from '../utils/catalogHelpers.js';
import { resolveServiceOption } from '../utils/bookingPricing.js';
import { getServices } from '../controllers/serviceController.js';
import { getPublicServiceItemDetails } from '../controllers/serviceDetailController.js';
import { getCatalogCategoryById } from '../controllers/catalogController.js';

const makeRes = () => {
    const headers = {};
    let statusCode = 200;
    let body = null;
    return {
        set(k, v) { headers[k] = v; return this; },
        status(code) { statusCode = code; return this; },
        json(payload) { body = payload; return this; },
        get statusCode() { return statusCode; },
        get body() { return body; },
    };
};

test('catalog helpers exclude approved shops while preserving regular and consultation services', () => {
    const catId = new mongoose.Types.ObjectId('507f1f77bcf86cd799439011');
    const categoryDoc = { _id: catId, name: 'Plumbers', slug: 'plumbers', isActive: true };
    const regular = {
        _id: new mongoose.Types.ObjectId(),
        categoryId: catId,
        category: 'Plumbers',
        title: 'Bath Fittings',
        businessType: 'service',
        isActive: true,
        isApproved: true,
        price: 148,
    };
    const consultation = {
        _id: new mongoose.Types.ObjectId(),
        categoryId: catId,
        category: 'Plumbers',
        title: 'Plumber Consultation',
        businessType: 'service',
        isConsultation: true,
        isActive: true,
        isApproved: true,
        price: 149,
    };
    const approvedShop = {
        _id: new mongoose.Types.ObjectId(),
        categoryId: catId,
        category: 'Plumbers',
        title: 'Sharma Sanitary Shop',
        businessType: 'shop',
        isActive: true,
        isApproved: true,
        moderationStatus: 'approved',
        price: 0,
    };

    assert.equal(buildServiceGroupNode(approvedShop), null);
    assert.ok(buildServiceGroupNode(regular));
    assert.ok(buildServiceGroupNode(consultation));

    const payload = buildCategoryPayload('plumbers', [regular, consultation, approvedShop], categoryDoc);
    assert.ok(payload);
    assert.deepEqual(
        payload.serviceGroups.map((g) => g.title),
        ['Bath Fittings', 'Plumber Consultation']
    );
    assert.equal(payload.serviceGroups.some((g) => g.title.includes('Shop')), false);
});

test('resolveServiceOption rejects shop listings from cart, quotes, and bookings', () => {
    const res = resolveServiceOption({
        _id: 'shop1',
        title: 'Gupta Hardware',
        businessType: 'shop',
        price: 0,
    });
    assert.equal(res.code, 'SHOP_NOT_BOOKABLE');
});

test('getServices separates regular services from Nearby Shops and details modal rejects shops', async () => {
    const catId = new mongoose.Types.ObjectId('507f1f77bcf86cd799439011');
    const shopId = new mongoose.Types.ObjectId();
    const docs = [
        {
            _id: new mongoose.Types.ObjectId(),
            categoryId: { _id: catId, name: 'Plumbers', slug: 'plumbers', isActive: true },
            category: 'Plumbers',
            title: 'Tap Repair',
            businessType: 'service',
            isActive: true,
            isApproved: true,
            location: { city: 'Lucknow', zipCode: '226010' },
        },
        {
            _id: shopId,
            categoryId: { _id: catId, name: 'Plumbers', slug: 'plumbers', isActive: true },
            category: 'Plumbers',
            title: 'Approved Hardware Store',
            businessType: 'shop',
            isActive: true,
            isApproved: true,
            location: { city: 'Lucknow', zipCode: '226010' },
        },
    ];

    const origCatFind = Category.find;
    const origCatFindOne = Category.findOne;
    const origSrvFind = Service.find;
    const origSrvFindById = Service.findById;

    try {
        Category.find = () => ({ select: () => ({ lean: async () => [] }) });
        Category.findOne = () => ({
            lean: async () => ({ _id: catId, name: 'Plumbers', slug: 'plumbers', isActive: true }),
        });

        Service.find = (query = {}) => ({
            select() { return this; },
            populate() { return this; },
            sort() { return this; },
            lean: async () => docs.filter((d) => {
                if (query.businessType === 'shop') return d.businessType === 'shop';
                if (query.businessType && query.businessType.$ne === 'shop') return d.businessType !== 'shop';
                return true;
            }),
        });

        Service.findById = (id) => ({
            populate() { return this; },
            lean: async () => docs.find((d) => String(d._id) === String(id)) || null,
        });

        // 1. Default /api/services excludes approved shop
        const srvRes = makeRes();
        await getServices({ query: {} }, srvRes);
        assert.equal(srvRes.statusCode, 200);
        assert.deepEqual(srvRes.body.map((s) => s.title), ['Tap Repair']);

        // 2. Nearby Shops /api/services?businessType=shop returns ONLY approved shop
        const shopRes = makeRes();
        await getServices({ query: { businessType: 'shop' } }, shopRes);
        assert.equal(shopRes.statusCode, 200);
        assert.deepEqual(shopRes.body.map((s) => s.title), ['Approved Hardware Store']);

        // 3. Category services endpoint excludes approved shop
        const catRes = makeRes();
        await getCatalogCategoryById({ params: { categoryId: 'plumbers' }, query: {} }, catRes);
        assert.equal(catRes.statusCode, 200);
        assert.deepEqual(catRes.body.serviceGroups.map((g) => g.title), ['Tap Repair']);

        // 4. Service details modal API rejects shop ID with 404
        const detailRes = makeRes();
        await getPublicServiceItemDetails({ params: { serviceId: String(shopId), subServiceId: 'base' } }, detailRes);
        assert.equal(detailRes.statusCode, 404);
        assert.equal(detailRes.body.code, 'SERVICE_NOT_FOUND');
    } finally {
        Category.find = origCatFind;
        Category.findOne = origCatFindOne;
        Service.find = origSrvFind;
        Service.findById = origSrvFindById;
    }
});
