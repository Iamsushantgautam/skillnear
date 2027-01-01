import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { admin, provider } from '../middleware/authMiddleware.js';
import { shouldClearSessionOn401 } from '../../client/src/utils/api.js';

const mockRes = () => {
    const out = { statusCode: 200, body: null };
    return {
        out,
        status(code) {
            out.statusCode = code;
            return this;
        },
        json(payload) {
            out.body = payload;
            return this;
        },
    };
};

describe('deny request logout regression guards', () => {
    it('returns 403 Forbidden (never 401) for authenticated role/approval mismatches', () => {
        const res1 = mockRes();
        let nextCalled = false;
        admin({ user: { role: 'provider' } }, res1, () => { nextCalled = true; });
        assert.equal(nextCalled, false);
        assert.equal(res1.out.statusCode, 403);
        assert.equal(res1.out.body?.code, 'FORBIDDEN_ROLE');

        const res2 = mockRes();
        provider({ user: { role: 'customer', providerDetails: { isApproved: false } } }, res2, () => { nextCalled = true; });
        assert.equal(nextCalled, false);
        assert.equal(res2.out.statusCode, 403);
        assert.equal(res2.out.body?.code, 'FORBIDDEN_ROLE');

        const res3 = mockRes();
        provider({ user: { role: 'provider', providerDetails: { isApproved: true } } }, res3, () => { nextCalled = true; });
        assert.equal(nextCalled, true);
    });

    it('clears session ONLY on genuine token/auth 401 errors, never on 403/404/409 or permission messages', () => {
        assert.equal(shouldClearSessionOn401(403, '/api/bookings/1/decline', { message: 'Forbidden' }), false);
        assert.equal(shouldClearSessionOn401(404, '/api/bookings/1/decline', { message: 'Booking not found' }), false);
        assert.equal(shouldClearSessionOn401(409, '/api/bookings/1/decline', { message: 'Already processed' }), false);
        assert.equal(shouldClearSessionOn401(500, '/api/bookings/1/decline', { message: 'Server error' }), false);
        assert.equal(shouldClearSessionOn401(undefined, '/api/bookings/1/decline', null), false);

        // Even a mislabeled 401 role/permission error must NOT log the user out
        assert.equal(
            shouldClearSessionOn401(401, '/api/bookings/1/status', { message: 'Not authorized to change to this status' }),
            false
        );
        assert.equal(
            shouldClearSessionOn401(401, '/api/bookings/1/decline', { code: 'FORBIDDEN_ROLE', message: 'Denied' }),
            false
        );

        // Public login 401 must NOT trigger session clear
        assert.equal(shouldClearSessionOn401(401, '/api/auth/login', { message: 'Invalid credentials' }), false);

        // Genuine token expiry/missing MUST trigger session expiry handler
        assert.equal(shouldClearSessionOn401(401, '/api/bookings/1/decline', { code: 'AUTH_TOKEN_INVALID', message: 'Not authorized, token failed' }), true);
        assert.equal(shouldClearSessionOn401(401, '/api/bookings/1/decline', { code: 'AUTH_TOKEN_MISSING', message: 'Not authorized, no token' }), true);
        assert.equal(shouldClearSessionOn401(401, '/api/bookings/1/decline', { message: 'Not authorized, token failed' }), true);
    });
});
