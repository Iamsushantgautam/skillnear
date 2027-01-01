import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import Category from '../models/Category.js';
import Service from '../models/Service.js';
import User from '../models/User.js';
import {
    getServices,
    getMyShops,
    createShopListing,
    updateShopListing,
    deleteShopListing,
    approveShopRevision,
    rejectShopRevision,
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
    };
};

const makeShopBody = (name, extra = {}) => ({
    name,
    categoryId: '507f1f77bcf86cd799439011',
    address: '12 Main Market, Gomti Nagar',
    city: 'Lucknow',
    area: 'Gomti Nagar',
    pincode: '226010',
    publicPhone: '9876543210',
    description: 'Original approved description',
    images: ['https://example.com/old.jpg'],
    lat: 26.85,
    lng: 80.99,
    ...extra,
});

const matchDoc = (doc, query = {}) => {
    if (query._id) {
        if (typeof query._id === 'object' && query._id.$ne) {
            if (String(doc._id) === String(query._id.$ne)) return false;
        } else if (String(doc._id) !== String(query._id)) {
            return false;
        }
    }
    if (query.businessType && doc.businessType !== query.businessType) return false;
    if (query.provider && String(doc.provider) !== String(query.provider)) return false;
    if (query.isDeleted?.$ne === true && doc.isDeleted === true) return false;
    if (query.isApproved !== undefined && doc.isApproved !== query.isApproved) return false;
    if (query.isActive !== undefined && doc.isActive !== query.isActive) return false;
    if (query['location.zipCode'] && doc.location?.zipCode !== query['location.zipCode']) return false;
    if (query['pendingShopEdit.status'] && doc.pendingShopEdit?.status !== query['pendingShopEdit.status']) return false;
    if (query['pendingShopEdit.revision'] !== undefined && Number(doc.pendingShopEdit?.revision) !== Number(query['pendingShopEdit.revision'])) return false;
    if (query.title?.$regex) {
        const re = new RegExp(query.title.$regex, query.title.$options || '');
        if (!re.test(doc.title)) return false;
    }
    return true;
};

const applyDotSet = (target, updates = {}) => {
    for (const [key, val] of Object.entries(updates)) {
        if (key.includes('.')) {
            const parts = key.split('.');
            let ref = target;
            for (let i = 0; i < parts.length - 1; i += 1) {
                ref[parts[i]] = ref[parts[i]] && typeof ref[parts[i]] === 'object' ? { ...ref[parts[i]] } : {};
                ref = ref[parts[i]];
            }
            ref[parts[parts.length - 1]] = val;
        } else {
            target[key] = val;
        }
    }
};

const installMocks = (initialShops = []) => {
    const shops = initialShops.map((s) => ({ ...s }));
    const locks = new Map();
    const originals = {
        catFind: Category.find,
        catFindById: Category.findById,
        srvFind: Service.find,
        srvFindOne: Service.findOne,
        srvFindOneAndUpdate: Service.findOneAndUpdate,
        srvCount: Service.countDocuments,
        srvCreate: Service.create,
        userFindOneAndUpdate: User.findOneAndUpdate,
        userUpdateOne: User.updateOne,
    };

    Category.find = () => ({ select: () => ({ lean: async () => [] }) });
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
        let selectedFields = '';
        const chain = {
            select(str) { selectedFields = str; return this; },
            populate() { return this; },
            sort() { return this; },
            lean: async () =>
                shops
                    .filter((s) => matchDoc(s, query))
                    .map((s) => {
                        const copy = { ...s };
                        if (selectedFields.includes('-pendingShopEdit')) delete copy.pendingShopEdit;
                        if (selectedFields.includes('-deletedBy')) delete copy.deletedBy;
                        if (selectedFields.includes('-deletedAt')) delete copy.deletedAt;
                        if (selectedFields.includes('-isDeleted')) delete copy.isDeleted;
                        return copy;
                    }),
        };
        return chain;
    };

    Service.findOne = (query = {}) => {
        const found = shops.find((s) => matchDoc(s, query)) || null;
        const wrapped = found
            ? {
                ...found,
                save: async function save() {
                    const idx = shops.findIndex((s) => String(s._id) === String(this._id));
                    if (idx >= 0) shops[idx] = { ...this };
                    return this;
                },
            }
            : null;
        const p = Promise.resolve(wrapped);
        p.select = () => ({ lean: async () => (found ? { ...found } : null) });
        p.lean = async () => (found ? { ...found } : null);
        return p;
    };

    Service.findOneAndUpdate = (query, update) => ({
        lean: async () => {
            const idx = shops.findIndex((s) => matchDoc(s, query));
            if (idx < 0) return null;
            const next = { ...shops[idx] };
            applyDotSet(next, update.$set || {});
            shops[idx] = next;
            return { ...next };
        },
    });

    Service.countDocuments = async (query = {}) => shops.filter((s) => matchDoc(s, query)).length;

    Service.create = async (doc) => {
        const created = { _id: new mongoose.Types.ObjectId(), isDeleted: false, ...doc };
        shops.push(created);
        return created;
    };

    User.findOneAndUpdate = (query, update) => ({
        select: () => ({
            lean: async () => {
                const k = String(query._id);
                if (locks.get(k)) return null;
                locks.set(k, update.$set.shopCreateLockAt);
                return { _id: query._id };
            },
        }),
    });
    User.updateOne = async (query) => {
        locks.delete(String(query._id));
        return { modifiedCount: 1 };
    };

    const restore = () => {
        Category.find = originals.catFind;
        Category.findById = originals.catFindById;
        Service.find = originals.srvFind;
        Service.findOne = originals.srvFindOne;
        Service.findOneAndUpdate = originals.srvFindOneAndUpdate;
        Service.countDocuments = originals.srvCount;
        Service.create = originals.srvCreate;
        User.findOneAndUpdate = originals.userFindOneAndUpdate;
        User.updateOne = originals.userUpdateOne;
    };

    return { shops, restore };
};

test('approved shop stays live on edit, blocks stale approval, preserves on reject, publishes on approve', async () => {
    const ownerId = new mongoose.Types.ObjectId();
    const shopId = new mongoose.Types.ObjectId();
    const env = installMocks([
        {
            _id: shopId,
            provider: ownerId,
            businessType: 'shop',
            title: 'Live Sanitary Shop',
            category: 'Plumbers',
            categoryId: new mongoose.Types.ObjectId('507f1f77bcf86cd799439011'),
            description: 'Original live desc',
            images: ['https://example.com/old.jpg'],
            location: { city: 'Lucknow', state: 'Uttar Pradesh', address: '12 Old St', zipCode: '226010' },
            shopDetails: { area: 'Gomti Nagar', publicPhone: '9876543210' },
            geoCoordinates: { type: 'Point', coordinates: [80.99, 26.85] },
            isApproved: true,
            isActive: true,
            moderationStatus: 'approved',
            isDeleted: false,
            pendingShopEdit: { status: 'none', revision: 0, data: null },
        },
    ]);

    try {
        // Edit #1 -> stored as pendingShopEdit rev 1, live shop stays untouched & approved
        const edit1 = makeRes();
        await updateShopListing(
            {
                user: { _id: ownerId, role: 'customer' },
                params: { id: String(shopId) },
                body: makeShopBody('Proposed Rev 1', { description: 'New desc 1' }),
            },
            edit1
        );
        assert.equal(edit1.statusCode, 200);
        assert.equal(edit1.body.hasPendingEdit, true);
        assert.equal(env.shops[0].title, 'Live Sanitary Shop');
        assert.equal(env.shops[0].isApproved, true);
        assert.equal(env.shops[0].isActive, true);
        assert.equal(env.shops[0].pendingShopEdit.status, 'pending');
        assert.equal(env.shops[0].pendingShopEdit.revision, 1);

        // Public Nearby Shops sees ONLY live approved data and NO pendingShopEdit field
        const pubRes = makeRes();
        await getServices({ query: { businessType: 'shop' } }, pubRes);
        assert.equal(pubRes.statusCode, 200);
        assert.equal(pubRes.body[0].title, 'Live Sanitary Shop');
        assert.equal('pendingShopEdit' in pubRes.body[0], false);

        // Edit #2 -> supersedes pendingShopEdit to rev 2
        const edit2 = makeRes();
        await updateShopListing(
            {
                user: { _id: ownerId, role: 'customer' },
                params: { id: String(shopId) },
                body: makeShopBody('Proposed Rev 2', { description: 'New desc 2' }),
            },
            edit2
        );
        assert.equal(edit2.statusCode, 200);
        assert.equal(env.shops[0].pendingShopEdit.revision, 2);

        // Stale approval of rev 1 is rejected with 409 REVISION_STALE
        const staleApprove = makeRes();
        await approveShopRevision(
            { params: { serviceId: String(shopId) }, body: { revision: 1 } },
            staleApprove
        );
        assert.equal(staleApprove.statusCode, 409);
        assert.equal(staleApprove.body.code, 'REVISION_STALE');
        assert.equal(env.shops[0].title, 'Live Sanitary Shop');

        // Reject rev 2 -> records rejectionReason, keeps live shop approved
        const rejectRes = makeRes();
        await rejectShopRevision(
            { params: { serviceId: String(shopId) }, body: { revision: 2, reason: 'Photo unclear' } },
            rejectRes
        );
        assert.equal(rejectRes.statusCode, 200);
        assert.equal(env.shops[0].title, 'Live Sanitary Shop');
        assert.equal(env.shops[0].isApproved, true);
        assert.equal(env.shops[0].pendingShopEdit.status, 'rejected');
        assert.equal(env.shops[0].pendingShopEdit.rejectionReason, 'Photo unclear');

        // Edit #3 -> rev 3, then approve rev 3 atomically publishes proposed fields
        await updateShopListing(
            {
                user: { _id: ownerId, role: 'customer' },
                params: { id: String(shopId) },
                body: makeShopBody('Published Rev 3', { description: 'Verified desc 3', images: ['https://example.com/new.jpg'] }),
            },
            makeRes()
        );
        const approveRes = makeRes();
        await approveShopRevision(
            { params: { serviceId: String(shopId) }, body: { revision: 3 } },
            approveRes
        );
        assert.equal(approveRes.statusCode, 200);
        assert.equal(env.shops[0].title, 'Published Rev 3');
        assert.equal(env.shops[0].description, 'Verified desc 3');
        assert.deepEqual(env.shops[0].images, ['https://example.com/new.jpg']);
        assert.equal(env.shops[0].isApproved, true);
        assert.equal(env.shops[0].isActive, true);
        assert.equal(env.shops[0].pendingShopEdit.status, 'none');
    } finally {
        env.restore();
    }
});

test('first-time pending edit stays unapproved; deletion checks auth, cancels revision, and frees quota', async () => {
    const ownerId = new mongoose.Types.ObjectId();
    const otherId = new mongoose.Types.ObjectId();
    const adminId = new mongoose.Types.ObjectId();
    const pendingId = new mongoose.Types.ObjectId();
    const shop2Id = new mongoose.Types.ObjectId();
    const shop3Id = new mongoose.Types.ObjectId();

    const env = installMocks([
        {
            _id: pendingId,
            provider: ownerId,
            businessType: 'shop',
            title: 'Draft Shop 1',
            category: 'Plumbers',
            location: { city: 'Lucknow', zipCode: '226010' },
            isApproved: false,
            isActive: false,
            moderationStatus: 'pending',
            isDeleted: false,
        },
        {
            _id: shop2Id,
            provider: ownerId,
            businessType: 'shop',
            title: 'Approved Shop 2',
            category: 'Plumbers',
            location: { city: 'Lucknow', zipCode: '226010' },
            isApproved: true,
            isActive: true,
            moderationStatus: 'approved',
            isDeleted: false,
            pendingShopEdit: { status: 'pending', revision: 1, data: makeShopBody('New Name') },
        },
        {
            _id: shop3Id,
            provider: ownerId,
            businessType: 'shop',
            title: 'Approved Shop 3',
            category: 'Plumbers',
            location: { city: 'Lucknow', zipCode: '226010' },
            isApproved: true,
            isActive: true,
            moderationStatus: 'approved',
            isDeleted: false,
        },
    ]);

    try {
        // First-time pending shop edit modifies draft directly, stays unapproved
        const editDraft = makeRes();
        await updateShopListing(
            {
                user: { _id: ownerId, role: 'customer' },
                params: { id: String(pendingId) },
                body: makeShopBody('Draft Shop 1 Renamed'),
            },
            editDraft
        );
        assert.equal(editDraft.statusCode, 200);
        assert.equal(editDraft.body.hasPendingEdit, false);
        assert.equal(env.shops[0].title, 'Draft Shop 1 Renamed');
        assert.equal(env.shops[0].isApproved, false);

        // Unauthorized delete by another user -> 403
        const badDel = makeRes();
        await deleteShopListing(
            { user: { _id: otherId, role: 'customer' }, params: { id: String(shop2Id) } },
            badDel
        );
        assert.equal(badDel.statusCode, 403);
        assert.equal(env.shops[1].isDeleted, false);

        // Owner deletes shop2 (which had a pending revision) -> soft-deleted, revision cancelled, quota drops 3 -> 2
        const ownerDel = makeRes();
        await deleteShopListing(
            { user: { _id: ownerId, role: 'customer' }, params: { id: String(shop2Id) } },
            ownerDel
        );
        assert.equal(ownerDel.statusCode, 200);
        assert.equal(ownerDel.body.shopCount, 2);
        assert.equal(ownerDel.body.canAddShop, true);
        assert.equal(env.shops[1].isDeleted, true);
        assert.equal(env.shops[1].isActive, false);
        assert.equal(env.shops[1].pendingShopEdit.status, 'none');

        // Public Nearby Shops no longer includes deleted shop2
        const pubAfterDel = makeRes();
        await getServices({ query: { businessType: 'shop' } }, pubAfterDel);
        assert.deepEqual(pubAfterDel.body.map((s) => s.title), ['Approved Shop 3']);

        // Owner can now add a new 3rd shop after deleting shop2
        const createNew = makeRes();
        await createShopListing(
            { user: { _id: ownerId, role: 'customer' }, body: makeShopBody('Replacement Shop') },
            createNew
        );
        assert.equal(createNew.statusCode, 201);
        assert.equal(createNew.body.shopCount, 3);

        // Admin can soft-delete owner's shop3
        const adminDel = makeRes();
        await deleteShopListing(
            { user: { _id: adminId, role: 'admin' }, params: { id: String(shop3Id) } },
            adminDel
        );
        assert.equal(adminDel.statusCode, 200);
        assert.equal(env.shops[2].isDeleted, true);

        // getMyShops excludes both soft-deleted shops
        const myRes = makeRes();
        await getMyShops({ user: { _id: ownerId, role: 'customer' } }, myRes);
        assert.equal(myRes.body.shopCount, 2);
    } finally {
        env.restore();
    }
});
