import test from 'node:test';
import assert from 'node:assert/strict';
import User from '../models/User.js';
import Category from '../models/Category.js';
import ProviderProfession from '../models/ProviderProfession.js';
import Notification from '../models/Notification.js';
import PushSubscription from '../models/PushSubscription.js';
import {
    extractPublishableLeafItems,
    notifyProvidersForNewCatalogItems,
} from '../services/catalogNotificationService.js';

const PROF_PLUMBER = '507f1f77bcf86cd799439101';
const PROF_CARPENTER = '507f1f77bcf86cd799439102';
const PROF_INACTIVE = '507f1f77bcf86cd799439109';
const CAT_PLUMBERS = '507f1f77bcf86cd799439200';
const SRV_BATH = '507f1f77bcf86cd799439210';
const SUB_OLD = '507f1f77bcf86cd799439211';
const SUB_SHOWER = '507f1f77bcf86cd799439212';
const VAR_CEILING = '507f1f77bcf86cd799439213';
const ADMIN_ID = '507f1f77bcf86cd799439300';

const PROV_PLUMBER_ID = '507f1f77bcf86cd799439301';
const PROV_CARPENTER_ID = '507f1f77bcf86cd799439302';
const PROV_MULTI_ID = '507f1f77bcf86cd799439303';
const PROV_PENDING_ID = '507f1f77bcf86cd799439304';
const PROV_UNAPPROVED_ID = '507f1f77bcf86cd799439305';

const setupHarness = (t, { failCreateForUserId = null } = {}) => {
    const providers = [
        {
            _id: PROV_PLUMBER_ID,
            role: 'provider',
            isActive: true,
            isBanned: false,
            providerDetails: {
                isApproved: true,
                approvedProfessionIds: [PROF_PLUMBER],
                pendingProfessionIds: [],
            },
        },
        {
            _id: PROV_CARPENTER_ID,
            role: 'provider',
            isActive: true,
            isBanned: false,
            providerDetails: {
                isApproved: true,
                approvedProfessionIds: [PROF_CARPENTER],
                pendingProfessionIds: [],
            },
        },
        {
            _id: PROV_MULTI_ID,
            role: 'provider',
            isActive: true,
            isBanned: false,
            providerDetails: {
                isApproved: true,
                approvedProfessionIds: [PROF_PLUMBER, PROF_CARPENTER],
                pendingProfessionIds: [],
            },
        },
        {
            _id: PROV_PENDING_ID,
            role: 'provider',
            isActive: true,
            isBanned: false,
            providerDetails: {
                isApproved: true,
                approvedProfessionIds: [],
                pendingProfessionIds: [PROF_PLUMBER],
            },
        },
        {
            _id: PROV_UNAPPROVED_ID,
            role: 'provider',
            isActive: true,
            isBanned: false,
            providerDetails: {
                isApproved: false,
                approvedProfessionIds: [PROF_PLUMBER],
                pendingProfessionIds: [],
            },
        },
    ];

    const notifications = [];
    const socketEvents = [];
    const mockIo = {
        to(room) {
            return {
                emit(eventName, payload) {
                    socketEvents.push({ room, eventName, payload });
                },
            };
        },
    };

    const origProfFind = ProviderProfession.find;
    const origUserFind = User.find;
    const origCatFindById = Category.findById;
    const origNotifFindOne = Notification.findOne;
    const origNotifCreate = Notification.create;
    const origNotifCount = Notification.countDocuments;
    const origNotifUpdateOne = Notification.updateOne;
    const origPushFind = PushSubscription.find;

    ProviderProfession.find = () => ({
        select() {
            return {
                lean: async () => [
                    { _id: PROF_PLUMBER },
                    { _id: PROF_CARPENTER },
                ],
            };
        },
    });
    User.find = (filter) => {
        const targetIds = (filter?.['providerDetails.approvedProfessionIds']?.$in || []).map(String);
        const rows = providers.filter(
            (p) =>
                p.role === 'provider' &&
                p.isActive !== false &&
                p.isBanned !== true &&
                p.providerDetails?.isApproved === true &&
                p.providerDetails.approvedProfessionIds.some((id) => targetIds.includes(String(id)))
        );
        return {
            select() {
                return { lean: async () => rows };
            },
        };
    };
    Category.findById = () => ({
        select() {
            return { lean: async () => ({ _id: CAT_PLUMBERS, slug: 'plumbers' }) };
        },
    });
    Notification.findOne = (filter) => ({
        lean: async () => notifications.find((n) => n.eventId === filter?.eventId) || null,
    });
    Notification.create = async (doc) => {
        if (failCreateForUserId && String(doc.recipient) === String(failCreateForUserId)) {
            throw new Error('Simulated DB write failure');
        }
        if (doc.eventId && notifications.some((n) => n.eventId === doc.eventId)) {
            const dup = new Error('Duplicate key');
            dup.code = 11000;
            throw dup;
        }
        const saved = {
            _id: `notif-${notifications.length + 1}`,
            isRead: false,
            ...doc,
            toObject() {
                return { ...saved };
            },
        };
        notifications.push(saved);
        return saved;
    };
    Notification.countDocuments = async (filter) => {
        const targetId = String(filter?.$or?.[0]?.recipient || '');
        return notifications.filter((n) => String(n.recipient) === targetId && !n.isRead).length;
    };
    Notification.updateOne = async () => ({ modifiedCount: 1 });
    PushSubscription.find = () => ({ lean: async () => [] });

    t.after(() => {
        ProviderProfession.find = origProfFind;
        User.find = origUserFind;
        Category.findById = origCatFindById;
        Notification.findOne = origNotifFindOne;
        Notification.create = origNotifCreate;
        Notification.countDocuments = origNotifCount;
        Notification.updateOne = origNotifUpdateOne;
        PushSubscription.find = origPushFind;
    });

    return { providers, notifications, socketEvents, mockIo };
};

test('notifies only eligible approved plumbers, includes exact copy and deep link, and ignores pending/unapproved/carpenters', async (t) => {
    const { providers, notifications, socketEvents, mockIo } = setupHarness(t);

    const newService = {
        _id: SRV_BATH,
        title: 'Bath Fittings',
        categoryId: { _id: CAT_PLUMBERS, slug: 'plumbers' },
        businessType: 'service',
        isActive: true,
        isApproved: true,
        eligibleProfessionIds: [PROF_PLUMBER],
        subServices: [
            { _id: SUB_SHOWER, title: 'Shower Installation', isActive: true, variants: [] },
        ],
    };

    const res = await notifyProvidersForNewCatalogItems({
        io: mockIo,
        beforeDoc: null,
        afterDoc: newService,
        senderId: ADMIN_ID,
    });

    assert.equal(res.notifiedCount, 2);
    assert.deepEqual(
        notifications.map((n) => String(n.recipient)).sort(),
        [PROV_PLUMBER_ID, PROV_MULTI_ID].sort()
    );
    const sample = notifications[0];
    assert.equal(sample.appType, 'PROVIDER');
    assert.equal(sample.type, 'service_update');
    assert.equal(sample.title, 'New service available');
    assert.equal(
        sample.message,
        'A new service, “Shower Installation”, has been added to your profession\'s catalog.'
    );
    assert.ok(sample.link.startsWith('/provider-app/account/services?'));
    assert.ok(sample.link.includes(`highlightService=${SRV_BATH}`));
    assert.ok(sample.link.includes('highlightCategory=plumbers'));
    assert.ok(sample.link.includes(`highlightSub=${SUB_SHOWER}`));

    // Real-time socket events emitted for both notification and badge update
    assert.ok(socketEvents.some((e) => e.room === PROV_PLUMBER_ID && e.eventName === 'newNotification'));
    assert.ok(socketEvents.some((e) => e.room === PROV_PLUMBER_ID && e.eventName === 'notificationBadgeUpdate'));
    assert.ok(socketEvents.every((e) => e.room !== PROV_CARPENTER_ID));
    assert.ok(socketEvents.every((e) => e.room !== PROV_PENDING_ID));
    assert.ok(socketEvents.every((e) => e.room !== PROV_UNAPPROVED_ID));

    // Never auto-assigns or auto-approves the new service
    assert.ok(providers.every((p) => !p.providerDetails.selectedServices));
});

test('deduplicates multi-profession recipients and is idempotent across repeated saves', async (t) => {
    const { notifications, mockIo } = setupHarness(t);

    const dualService = {
        _id: SRV_BATH,
        title: 'Universal Wall Mount',
        categoryId: { _id: CAT_PLUMBERS, slug: 'plumbers' },
        businessType: 'service',
        isActive: true,
        isApproved: true,
        eligibleProfessionIds: [PROF_PLUMBER, PROF_CARPENTER],
        subServices: [],
        variants: [],
    };

    const first = await notifyProvidersForNewCatalogItems({
        io: mockIo,
        beforeDoc: null,
        afterDoc: dualService,
        senderId: ADMIN_ID,
    });
    assert.equal(first.notifiedCount, 3);
    assert.deepEqual(
        notifications.map((n) => String(n.recipient)).sort(),
        [PROV_PLUMBER_ID, PROV_CARPENTER_ID, PROV_MULTI_ID].sort()
    );

    // Repeating with the same published state triggers 0 notifications
    const repeat = await notifyProvidersForNewCatalogItems({
        io: mockIo,
        beforeDoc: dualService,
        afterDoc: { ...dualService, title: 'Universal Wall Mount Pro' },
        senderId: ADMIN_ID,
    });
    assert.equal(repeat.notifiedCount, 0);
    assert.equal(notifications.length, 3);

    // Even if caller passes beforeDoc: null again (simulating race/republish), eventId blocks duplicates
    const dupRace = await notifyProvidersForNewCatalogItems({
        io: mockIo,
        beforeDoc: null,
        afterDoc: dualService,
        senderId: ADMIN_ID,
    });
    assert.equal(dupRace.notifiedCount, 0);
    assert.equal(notifications.length, 3);
});

test('skips drafts, shops, inactive professions, unmapped services, and ordinary edits; notifies only newly added sub-service', async (t) => {
    const { notifications, mockIo } = setupHarness(t);

    const draftDoc = {
        _id: SRV_BATH,
        title: 'Bath Fittings',
        categoryId: { _id: CAT_PLUMBERS, slug: 'plumbers' },
        businessType: 'service',
        isActive: false,
        isApproved: true,
        eligibleProfessionIds: [PROF_PLUMBER],
        subServices: [{ _id: SUB_OLD, title: 'Old Item', isActive: true, variants: [] }],
    };
    assert.equal(
        (await notifyProvidersForNewCatalogItems({ io: mockIo, beforeDoc: null, afterDoc: draftDoc })).notifiedCount,
        0
    );

    const shopDoc = { ...draftDoc, isActive: true, businessType: 'shop' };
    assert.equal(
        (await notifyProvidersForNewCatalogItems({ io: mockIo, beforeDoc: null, afterDoc: shopDoc })).notifiedCount,
        0
    );

    const unmappedDoc = { ...draftDoc, isActive: true, eligibleProfessionIds: [PROF_INACTIVE] };
    assert.equal(
        (await notifyProvidersForNewCatalogItems({ io: mockIo, beforeDoc: null, afterDoc: unmappedDoc })).notifiedCount,
        0
    );

    // Existing published service gets a newly added bookable sub-service variant
    const beforePublished = {
        _id: SRV_BATH,
        title: 'Bath Fittings',
        categoryId: { _id: CAT_PLUMBERS, slug: 'plumbers' },
        businessType: 'service',
        isActive: true,
        isApproved: true,
        eligibleProfessionIds: [PROF_PLUMBER],
        subServices: [{ _id: SUB_OLD, title: 'Old Item', isActive: true, variants: [] }],
    };
    const afterAddedSub = {
        ...beforePublished,
        subServices: [
            { _id: SUB_OLD, title: 'Old Item Updated Price', isActive: true, variants: [] },
            {
                _id: SUB_SHOWER,
                title: 'Shower Installation',
                isActive: true,
                variants: [{ _id: VAR_CEILING, title: 'Ceiling Mounted', isActive: true }],
            },
        ],
    };

    const res = await notifyProvidersForNewCatalogItems({
        io: mockIo,
        beforeDoc: beforePublished,
        afterDoc: afterAddedSub,
        senderId: ADMIN_ID,
    });
    assert.equal(res.itemCount, 1);
    assert.equal(res.notifiedCount, 2);
    assert.ok(notifications.every((n) => n.meta.itemTitle === 'Ceiling Mounted'));
    assert.ok(notifications.every((n) => n.link.includes(`highlightVar=${VAR_CEILING}`)));
    assert.equal(extractPublishableLeafItems(afterAddedSub, new Set([PROF_PLUMBER])).length, 2);
});

test('handles delivery failure for one provider gracefully without blocking others or throwing', async (t) => {
    const { notifications, mockIo } = setupHarness(t, { failCreateForUserId: PROV_PLUMBER_ID });

    const newService = {
        _id: SRV_BATH,
        title: 'Pipe Leak Repair',
        categoryId: { _id: CAT_PLUMBERS, slug: 'plumbers' },
        businessType: 'service',
        isActive: true,
        isApproved: true,
        eligibleProfessionIds: [PROF_PLUMBER],
        subServices: [],
        variants: [],
    };

    const res = await notifyProvidersForNewCatalogItems({
        io: mockIo,
        beforeDoc: null,
        afterDoc: newService,
        senderId: ADMIN_ID,
    });

    assert.equal(res.notifiedCount, 1);
    assert.deepEqual(notifications.map((n) => String(n.recipient)), [PROV_MULTI_ID]);
});
