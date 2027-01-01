import test from 'node:test';
import assert from 'node:assert/strict';
import Service from '../models/Service.js';
import User from '../models/User.js';
import ProviderApplication from '../models/ProviderApplication.js';
import Booking from '../models/Booking.js';
import Invoice from '../models/Invoice.js';
import BookingMessage from '../models/BookingMessage.js';
import Review from '../models/Review.js';
import Notification from '../models/Notification.js';
import ProviderSettlement from '../models/ProviderSettlement.js';
import ProviderLedgerEntry from '../models/ProviderLedgerEntry.js';
import { getAdminServices, getAnalytics } from '../controllers/adminController.js';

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

const matchCond = (doc, cond = {}) => {
    if (cond.$and && !cond.$and.every((c) => matchCond(doc, c))) return false;
    if (cond.$or && !cond.$or.some((c) => matchCond(doc, c))) return false;
    for (const [key, val] of Object.entries(cond)) {
        if (key === '$and' || key === '$or') continue;
        const parts = key.split('.');
        let actual = doc;
        for (const p of parts) {
            actual = actual?.[p];
        }
        if (val && typeof val === 'object' && !Array.isArray(val)) {
            if ('$ne' in val && actual === val.$ne) return false;
            if ('$in' in val && !val.$in.includes(actual)) return false;
        } else if (actual !== val) {
            return false;
        }
    }
    return true;
};

test('getAdminServices separates shops and regular services via businessType', async (t) => {
    const docs = [
        { _id: 'svc1', title: 'Tap Repair', businessType: 'service', isApproved: false, isActive: false, isDeleted: false, createdAt: 1, updatedAt: 1 },
        { _id: 'svc2', title: 'AC Service', businessType: 'service', isApproved: true, isActive: true, isDeleted: false, createdAt: 2, updatedAt: 2 },
        { _id: 'shop1', title: 'Sharma Hardware', businessType: 'shop', isApproved: true, isActive: true, moderationStatus: 'approved', isDeleted: false, createdAt: 1, updatedAt: 5 },
        { _id: 'shop2', title: 'Verma Electricals', businessType: 'shop', isApproved: false, isActive: false, moderationStatus: 'pending', isDeleted: false, createdAt: 3, updatedAt: 3 },
        { _id: 'shop3', title: 'Old Rejected Shop', businessType: 'shop', isApproved: false, isActive: false, moderationStatus: 'rejected', isDeleted: false, createdAt: 4, updatedAt: 4 },
        { _id: 'shop4', title: 'Live Shop With Revision', businessType: 'shop', isApproved: true, isActive: true, moderationStatus: 'approved', pendingShopEdit: { status: 'pending', revision: 2 }, isDeleted: false, createdAt: 2, updatedAt: 6 },
        { _id: 'shop5', title: 'Deleted Shop', businessType: 'shop', isApproved: false, isActive: false, isDeleted: true, createdAt: 5, updatedAt: 7 },
    ];

    const origFind = Service.find;
    let lastPopulateFields = [];
    let lastSort = null;
    Service.find = (filter) => {
        lastPopulateFields = [];
        const matched = docs.filter((d) => matchCond(d, filter));
        const chain = {
            populate(field) {
                lastPopulateFields.push(field);
                return chain;
            },
            sort(spec) {
                lastSort = spec;
                const copy = [...matched];
                if (spec?.updatedAt === -1) copy.sort((a, b) => b.updatedAt - a.updatedAt);
                else if (spec?.createdAt === -1) copy.sort((a, b) => b.createdAt - a.createdAt);
                return Promise.resolve(copy);
            },
        };
        return chain;
    };
    t.after(() => { Service.find = origFind; });

    // Only shops, sorted by updatedAt desc, excluding deleted
    const shopsRes = makeRes();
    await getAdminServices({ query: { businessType: 'shop' } }, shopsRes);
    assert.equal(shopsRes.statusCode, 200);
    assert.deepEqual(shopsRes.body.map((d) => d._id), ['shop4', 'shop1', 'shop3', 'shop2']);
    assert.deepEqual(lastPopulateFields, ['provider', 'categoryId']);
    assert.deepEqual(lastSort, { updatedAt: -1, createdAt: -1 });

    // Shop approval requests: pending new shops + approved shops with pending revision (excludes rejected & deleted)
    const shopReqRes = makeRes();
    await getAdminServices({ query: { businessType: 'shop', status: 'pending' } }, shopReqRes);
    assert.equal(shopReqRes.statusCode, 200);
    assert.deepEqual(shopReqRes.body.map((d) => d._id), ['shop4', 'shop2']);

    // Only regular services (no shops)
    const svcRes = makeRes();
    await getAdminServices({ query: { businessType: 'service' } }, svcRes);
    assert.equal(svcRes.statusCode, 200);
    assert.deepEqual(svcRes.body.map((d) => d._id), ['svc2', 'svc1']);
    assert.deepEqual(lastSort, { createdAt: -1 });
});

test('getAnalytics returns separate service and shop counts', async (t) => {
    const docs = [
        { businessType: 'service', isApproved: true, isActive: true, isDeleted: false },
        { businessType: 'service', isApproved: false, isActive: false, isDeleted: false },
        { businessType: 'shop', isApproved: true, isActive: true, moderationStatus: 'approved', isDeleted: false },
        { businessType: 'shop', isApproved: true, isActive: true, moderationStatus: 'approved', pendingShopEdit: { status: 'pending' }, isDeleted: false },
        { businessType: 'shop', isApproved: false, isActive: false, moderationStatus: 'pending', isDeleted: false },
        { businessType: 'shop', isApproved: false, isActive: false, moderationStatus: 'rejected', isDeleted: false },
        { businessType: 'shop', isApproved: false, isActive: false, moderationStatus: 'pending', isDeleted: true },
    ];

    const origServiceCount = Service.countDocuments;
    const origUserCount = User.countDocuments;
    const origAppCount = ProviderApplication.countDocuments;
    const origBookingCount = Booking.countDocuments;
    const origBookingFind = Booking.find;
    const origLedgerFind = ProviderLedgerEntry.find;
    const origInvoiceFind = Invoice.find;
    const origMsgFind = BookingMessage.find;
    const origReviewFind = Review.find;
    const origNotifFind = Notification.find;
    const origSettlementCount = ProviderSettlement.countDocuments;

    const emptyFind = () => ({ select() { return { lean: async () => [] }; } });

    Service.countDocuments = async (filter) => docs.filter((d) => matchCond(d, filter)).length;
    User.countDocuments = async () => 0;
    ProviderApplication.countDocuments = async () => 0;
    Booking.countDocuments = async () => 0;
    Booking.find = () => ({
        select() { return { lean: async () => [] }; },
        sort() {
            return {
                limit() {
                    return {
                        populate() {
                            return { populate: async () => [] };
                        },
                    };
                },
            };
        },
    });
    ProviderLedgerEntry.find = emptyFind;
    Invoice.find = emptyFind;
    BookingMessage.find = emptyFind;
    Review.find = emptyFind;
    Notification.find = emptyFind;
    ProviderSettlement.countDocuments = async () => 0;

    t.after(() => {
        Service.countDocuments = origServiceCount;
        User.countDocuments = origUserCount;
        ProviderApplication.countDocuments = origAppCount;
        Booking.countDocuments = origBookingCount;
        Booking.find = origBookingFind;
        ProviderLedgerEntry.find = origLedgerFind;
        Invoice.find = origInvoiceFind;
        BookingMessage.find = origMsgFind;
        Review.find = origReviewFind;
        Notification.find = origNotifFind;
        ProviderSettlement.countDocuments = origSettlementCount;
    });

    const res = makeRes();
    await getAnalytics({}, res);
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body.services, { totalServices: 1, pendingServices: 1 });
    assert.deepEqual(res.body.shops, { totalShops: 2, pendingShops: 2 });
});
