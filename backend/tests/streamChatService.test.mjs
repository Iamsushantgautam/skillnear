import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
    BOOKING_CHANNEL_GRANTS,
    CHAT_UNLOCKED_STATUSES,
    CHAT_READONLY_STATUSES,
    getDeterministicChannelId,
    isBookingParticipant,
    sanitizeStreamUser,
    buildBookingReference,
    generateStreamUserToken,
} from '../services/streamChatService.js';

describe('streamChatService helpers', () => {
    it('builds deterministic valid Stream booking channel IDs', () => {
        const id1 = getDeterministicChannelId('507F1F77BCF86CD799439011');
        const id2 = getDeterministicChannelId('507f1f77bcf86cd799439011');
        assert.equal(id1, 'booking-507f1f77bcf86cd799439011');
        assert.equal(id1, id2);
        assert.ok(id1.length <= 64);
        assert.match(id1, /^[a-z0-9_-]+$/);
        assert.equal(buildBookingReference('507f1f77bcf86cd799439011'), '#99439011');
    });

    it('strictly authorizes only booking customer and assigned provider', () => {
        const booking = {
            user: { _id: 'cust123' },
            provider: 'prov456',
        };
        assert.equal(isBookingParticipant(booking, 'cust123'), true);
        assert.equal(isBookingParticipant(booking, 'prov456'), true);
        assert.equal(isBookingParticipant(booking, 'other789'), false);
        assert.equal(isBookingParticipant(booking, ''), false);
        assert.equal(isBookingParticipant(null, 'cust123'), false);
    });

    it('syncs only safe minimal public user fields to Stream', () => {
        const sanitized = sanitizeStreamUser({
            _id: 'u1',
            name: 'Asha Verma',
            email: 'private@example.com',
            phone: '+919999999999',
            password: 'hashed_password',
            avatar: 'javascript:alert(1)',
        });
        assert.deepEqual(sanitized, { id: 'u1', role: 'user', name: 'Asha Verma' });

        const withAvatar = sanitizeStreamUser({
            _id: 'u2',
            name: 'Ravi',
            avatar: 'https://example.com/ravi.png',
        });
        assert.equal(withAvatar.image, 'https://example.com/ravi.png');
    });

    it('enforces restrictive grants on booking channel type', () => {
        assert.deepEqual(BOOKING_CHANNEL_GRANTS.guest, []);
        assert.deepEqual(BOOKING_CHANNEL_GRANTS.anonymous, []);
        assert.deepEqual(BOOKING_CHANNEL_GRANTS.user, []);
        assert.ok(!BOOKING_CHANNEL_GRANTS.channel_member.includes('create-channel'));
        assert.ok(!BOOKING_CHANNEL_GRANTS.channel_member.includes('update-channel-members'));
        assert.ok(!BOOKING_CHANNEL_GRANTS.channel_member.includes('delete-channel'));
        assert.ok(BOOKING_CHANNEL_GRANTS.channel_member.includes('create-message'));
        assert.ok(BOOKING_CHANNEL_GRANTS.channel_member.includes('read-channel'));
        assert.ok(CHAT_UNLOCKED_STATUSES.has('confirmed'));
        assert.ok(!CHAT_UNLOCKED_STATUSES.has('pending'));
        assert.ok(CHAT_READONLY_STATUSES.has('cancelled'));
    });

    it('mints short-lived tokens when configured', () => {
        const prevKey = process.env.STREAM_API_KEY;
        const prevSecret = process.env.STREAM_API_SECRET;
        process.env.STREAM_API_KEY = 'strm_pk_unit_test';
        process.env.STREAM_API_SECRET = 'strm_sk_unit_test_secret_value_123456';
        try {
            const { token, expiresAt } = generateStreamUserToken('user-abc', 600);
            assert.equal(typeof token, 'string');
            assert.equal(token.split('.').length, 3);
            const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
            assert.equal(payload.user_id, 'user-abc');
            assert.ok(payload.exp - payload.iat <= 600);
            assert.ok(new Date(expiresAt).getTime() > Date.now());
        } finally {
            process.env.STREAM_API_KEY = prevKey;
            process.env.STREAM_API_SECRET = prevSecret;
        }
    });
});
