import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateOrderChatAccess } from '../controllers/chatController.js';

describe('evaluateOrderChatAccess strict 1-to-1 and auto-hide rules', () => {
    const baseBooking = {
        _id: '507f1f77bcf86cd799439011',
        user: 'cust1',
        provider: 'prov1',
        status: 'in_progress',
    };

    test('allows ONLY booking customer and assigned provider while active', () => {
        assert.equal(evaluateOrderChatAccess(baseBooking, 'cust1', 'customer').allowed, true);
        assert.equal(evaluateOrderChatAccess(baseBooking, 'prov1', 'provider').allowed, true);

        const outsider = evaluateOrderChatAccess(baseBooking, 'other-user', 'customer');
        assert.equal(outsider.allowed, false);
        assert.equal(outsider.status, 403);
        assert.equal(outsider.code, 'CHAT_FORBIDDEN');
    });

    test('blocks pending orders before provider accepts', () => {
        const pending = evaluateOrderChatAccess({ ...baseBooking, status: 'pending' }, 'cust1', 'customer');
        assert.equal(pending.allowed, false);
        assert.equal(pending.status, 409);
    });

    test('hides ended order chats from BOTH customer and provider while preserving admin access', () => {
        for (const ended of ['delivered', 'completed', 'cancelled']) {
            const custView = evaluateOrderChatAccess({ ...baseBooking, status: ended }, 'cust1', 'customer');
            const provView = evaluateOrderChatAccess({ ...baseBooking, status: ended }, 'prov1', 'provider');
            const adminView = evaluateOrderChatAccess({ ...baseBooking, status: ended }, 'admin1', 'admin');

            assert.equal(custView.allowed, false);
            assert.equal(custView.hidden, true);
            assert.equal(custView.code, 'CHAT_HIDDEN_AFTER_SERVICE_END');

            assert.equal(provView.allowed, false);
            assert.equal(provView.hidden, true);

            assert.equal(adminView.allowed, true);
            assert.equal(adminView.isAdminView, true);
        }
    });
});
