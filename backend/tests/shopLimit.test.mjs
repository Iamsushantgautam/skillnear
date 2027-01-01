import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import Category from '../models/Category.js';
import Service from '../models/Service.js';
import User from '../models/User.js';
import {
    MAX_USER_SHOPS,
    SHOP_LIMIT_MESSAGE,
    getMyShops,
    createShopListing,
    updateShopListing,
    createAdminShop,
} from '../controllers/serviceController.js';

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
        get headers() { return headers; },
    };
};

const makeShopBody = (n, extra = {}) => ({
    name: `Test Local Shop ${n}`,
    categoryId: '507f1f77bcf86cd799439011',
    address: `${n} Main Market, Gomti Nagar`,
    city: 'Lucknow',
    area: 'Gomti Nagar',
    pincode: '226010',
    publicPhone: '9876543210',
    ...extra,
});

const installInMemoryMocks = ({ initialShops = [] } = {}) => {
    const shops = initialShops.map((s) => ({ ...s }));
    const locks = new Map();
    const originals = {
        catFindById: Category.findById,
        srvFind: Service.find,
        srvFindOne: Service.findOne,
        srvCount: Service.countDocuments,
        srvCreate: Service.create,
        userFindOneAndUpdate: User.findOneAndUpdate,
        userUpdateOne: User.updateOne,
    };

    const matchQuery = (doc, query = {}) => {
        if (query.businessType && doc.businessType !== query.businessType) return false;
        if (query.provider && String(doc.provider) !== String(query.provider)) return false;
        if (query._id && typeof query._id === 'object' && query._id.$ne) {
            if (String(doc._id) === String(query._id.$ne)) return false;
        } else if (query._id && String(doc._id) !== String(query._id)) {
            return false;
        }
        if (query['location.zipCode'] && doc.location?.zipCode !== query['location.zipCode']) return false;
        if (query.title instanceof RegExp) {
            if (!query.title.test(doc.title)) return false;
        } else if (query.title && typeof query.title === 'object' && query.title.$regex) {
            const re = new RegExp(query.title.$regex, query.title.$options || '');
            if (!re.test(doc.title)) return false;
        }
        return true;
    };

    Category.findById = () => ({
        select: () => ({
            lean: async () => ({
                _id: new mongoose.Types.ObjectId('507f1f77bcf86cd799439011'),
                name: 'Plumbers',
                slug: 'plumbers',
                isActive: true,
            }),
        }),
    });

    Service.find = (query = {}) => {
        const filtered = shops.filter((s) => matchQuery(s, query));
        return {
            populate: () => ({
                sort: () => ({
                    lean: async () => filtered.map((s) => ({ ...s })),
                }),
            }),
        };
    };

    Service.findOne = (query = {}) => {
        const found = shops.find((s) => matchQuery(s, query)) || null;
        const wrap = found
            ? {
                ...found,
                save: async function save() {
                    const idx = shops.findIndex((s) => String(s._id) === String(this._id));
                    if (idx >= 0) shops[idx] = { ...this };
                    return this;
                },
            }
            : null;
        const result = Promise.resolve(wrap);
        result.select = () => ({ lean: async () => (found ? { ...found } : null) });
        result.lean = async () => (found ? { ...found } : null);
        return result;
    };

    Service.countDocuments = async (query = {}) => {
        await new Promise((r) => setTimeout(r, 8));
        return shops.filter((s) => matchQuery(s, query)).length;
    };

    Service.create = async (doc) => {
        await new Promise((r) => setTimeout(r, 8));
        const created = { _id: new mongoose.Types.ObjectId(), ...doc };
        shops.push(created);
        return created;
    };

    User.findOneAndUpdate = (query, update) => ({
        select: () => ({
            lean: async () => {
                const key = String(query._id);
                const cur = locks.get(key) || null;
                const stale = query.$or?.[2]?.shopCreateLockAt?.$lt;
                if (cur && (!stale || cur >= stale)) return null;
                locks.set(key, update.$set.shopCreateLockAt);
                return { _id: query._id };
            },
        }),
    });

    User.updateOne = async (query) => {
        const key = String(query._id);
        if (locks.get(key) === query.shopCreateLockAt) {
            locks.set(key, null);
        }
        return { modifiedCount: 1 };
    };

    const restore = () => {
        Category.findById = originals.catFindById;
        Service.find = originals.srvFind;
        Service.findOne = originals.srvFindOne;
        Service.countDocuments = originals.srvCount;
        Service.create = originals.srvCreate;
        User.findOneAndUpdate = originals.userFindOneAndUpdate;
        User.updateOne = originals.userUpdateOne;
    };

    return { shops, restore };
};

test('enforces 3-shop limit per customer/provider across statuses and ignores spoofed client role', async () => {
    const userId = new mongoose.Types.ObjectId();
    const env = installInMemoryMocks();
    try {
        for (let i = 1; i <= 3; i += 1) {
            const res = makeRes();
            await createShopListing(
                {
                    user: { _id: userId, role: i === 2 ? 'provider' : 'customer' },
                    body: makeShopBody(i),
                },
                res
            );
            assert.equal(res.statusCode, 201);
            assert.equal(res.body.shopCount, i);
            assert.equal(res.body.maxShops, MAX_USER_SHOPS);
        }

        // Simulate mixed statuses (pending, approved, rejected) on the 3 existing shops
        env.shops[1].moderationStatus = 'approved';
        env.shops[1].isApproved = true;
        env.shops[1].isActive = true;
        env.shops[2].moderationStatus = 'rejected';

        // 4th attempt blocked even if client spoofs role: 'admin'
        const res4 = makeRes();
        await createShopListing(
            { user: { _id: userId, role: 'customer' }, body: makeShopBody(4, { role: 'admin' }) },
            res4
        );
        assert.equal(res4.statusCode, 409);
        assert.equal(res4.body.code, 'SHOP_LIMIT_REACHED');
        assert.equal(res4.body.message, SHOP_LIMIT_MESSAGE);
        assert.equal(env.shops.length, 3);

        // Editing an existing shop still succeeds at 3/3
        const editRes = makeRes();
        await updateShopListing(
            {
                user: { _id: userId, role: 'customer' },
                params: { id: String(env.shops[0]._id) },
                body: makeShopBody(1, { name: 'Updated Shop One' }),
            },
            editRes
        );
        assert.equal(editRes.statusCode, 200);
        assert.equal(editRes.body.shop.title, 'Updated Shop One');
        assert.equal(env.shops.length, 3);

        // getMyShops reports 3 of 3, canAddShop=false
        const listRes = makeRes();
        await getMyShops({ user: { _id: userId, role: 'customer' } }, listRes);
        assert.equal(listRes.statusCode, 200);
        assert.equal(listRes.body.shopCount, 3);
        assert.equal(listRes.body.maxShops, 3);
        assert.equal(listRes.body.canAddShop, false);
    } finally {
        env.restore();
    }
});

test('serializes concurrent submissions so only 1 succeeds when user has 2 shops', async () => {
    const userId = new mongoose.Types.ObjectId();
    const env = installInMemoryMocks({
        initialShops: [
            { _id: new mongoose.Types.ObjectId(), provider: userId, businessType: 'shop', title: 'Existing 1', location: { zipCode: '226010' } },
            { _id: new mongoose.Types.ObjectId(), provider: userId, businessType: 'shop', title: 'Existing 2', location: { zipCode: '226010' } },
        ],
    });
    try {
        const resA = makeRes();
        const resB = makeRes();
        await Promise.all([
            createShopListing({ user: { _id: userId, role: 'customer' }, body: makeShopBody(3) }, resA),
            createShopListing({ user: { _id: userId, role: 'customer' }, body: makeShopBody(4) }, resB),
        ]);

        const statuses = [resA.statusCode, resB.statusCode].sort();
        assert.deepEqual(statuses, [201, 409]);
        const rejected = resA.statusCode === 409 ? resA : resB;
        assert.equal(rejected.body.code, 'SHOP_LIMIT_REACHED');
        assert.equal(env.shops.length, 3);
    } finally {
        env.restore();
    }
});

test('preserves pre-existing >3 shops and allows admins unlimited shops', async () => {
    const legacyUserId = new mongoose.Types.ObjectId();
    const adminId = new mongoose.Types.ObjectId();
    const env = installInMemoryMocks({
        initialShops: [1, 2, 3, 4].map((i) => ({
            _id: new mongoose.Types.ObjectId(),
            provider: legacyUserId,
            businessType: 'shop',
            title: `Legacy Shop ${i}`,
            location: { zipCode: '226010' },
        })),
    });
    try {
        // Legacy account keeps all 4 listings; blocked from adding a 5th
        const listRes = makeRes();
        await getMyShops({ user: { _id: legacyUserId, role: 'provider' } }, listRes);
        assert.equal(listRes.body.shops.length, 4);
        assert.equal(listRes.body.shopCount, 4);
        assert.equal(listRes.body.canAddShop, false);

        const blocked = makeRes();
        await createShopListing({ user: { _id: legacyUserId, role: 'provider' }, body: makeShopBody(5) }, blocked);
        assert.equal(blocked.statusCode, 409);
        assert.equal(blocked.body.code, 'SHOP_LIMIT_REACHED');
        assert.equal(env.shops.filter((s) => String(s.provider) === String(legacyUserId)).length, 4);

        // Admin creates 4 shops via admin route and 1 via shared route -> all succeed
        for (let i = 1; i <= 4; i += 1) {
            const adminRes = makeRes();
            await createAdminShop({ user: { _id: adminId, role: 'admin' }, body: makeShopBody(100 + i) }, adminRes);
            assert.equal(adminRes.statusCode, 201);
        }
        const adminSharedRes = makeRes();
        await createShopListing({ user: { _id: adminId, role: 'admin' }, body: makeShopBody(200) }, adminSharedRes);
        assert.equal(adminSharedRes.statusCode, 201);
        assert.equal(adminSharedRes.body.maxShops, null);

        const adminList = makeRes();
        await getMyShops({ user: { _id: adminId, role: 'admin' } }, adminList);
        assert.equal(adminList.body.shopCount, 5);
        assert.equal(adminList.body.maxShops, null);
        assert.equal(adminList.body.canAddShop, true);
    } finally {
        env.restore();
    }
});
