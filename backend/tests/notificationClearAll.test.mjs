import test from 'node:test';
import assert from 'node:assert/strict';
import Notification from '../models/Notification.js';
import { clearAllNotifications } from '../controllers/notificationController.js';

test('Clear All requires explicit app scope and preserves other app and user notifications', async (t) => {
    const updates = t.mock.method(Notification, 'updateMany', async () => ({ modifiedCount: 3 }));
    const counts = t.mock.method(Notification, 'countDocuments', async () => 0);
    const events = [];
    const req = { user: { _id: 'current-user' }, query: {}, io: { to: (room) => ({ emit: (name, data) => events.push({ room, name, data }) }) } };
    let status = 200, body;
    const res = { status(code) { status = code; return this; }, json(value) { body = value; return this; } };
    await clearAllNotifications(req, res);
    assert.equal(status, 400);
    assert.equal(updates.mock.callCount(), 0);
    req.query.appType = 'PROVIDER';
    status = 200;
    await clearAllNotifications(req, res);
    assert.equal(status, 200);
    assert.deepEqual(updates.mock.calls[0].arguments, [
        { $or: [{ recipient: 'current-user' }, { userId: 'current-user' }], appType: { $in: ['PROVIDER','ALL'] }, clearedForApps: { $ne: 'PROVIDER' } },
        { $addToSet: { clearedForApps: 'PROVIDER' } },
    ]);
    assert.equal(body.clearedCount, 3);
    assert.deepEqual(counts.mock.calls[0].arguments[0].clearedForApps, { $ne: 'PROVIDER' });
    assert.equal(events[0].room, 'current-user');
    assert.equal(events[0].data.listCleared, true);
});
