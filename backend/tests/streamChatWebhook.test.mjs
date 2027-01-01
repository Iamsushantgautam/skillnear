import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
    verifyStreamWebhookSignature,
    extractBookingIdFromStreamChannel,
} from '../services/streamChatService.js';
import { normalizeSafeAppLink, sanitizePushText } from '../services/pushNotificationService.js';

const sign = (raw, secret) =>
    crypto.createHmac('sha256', secret).update(raw).digest('hex');

test('Stream webhook signature verification accepts valid HMAC and rejects tampered payloads', () => {
    const secret = crypto.randomBytes(16).toString('hex');
    const raw = JSON.stringify({
        type: 'message.new',
        channel: { type: 'booking', id: 'booking-660000000000000000000001' },
        message: { id: 'msg-1', text: 'I am arriving in 10 minutes' },
    });
    const valid = sign(raw, secret);

    assert.equal(verifyStreamWebhookSignature(raw, valid, secret), true);
    assert.equal(verifyStreamWebhookSignature(`${raw} `, valid, secret), false);
    assert.equal(verifyStreamWebhookSignature(raw, 'bad-sig', secret), false);
    assert.equal(verifyStreamWebhookSignature(raw, '', secret), false);
    assert.equal(verifyStreamWebhookSignature('', valid, secret), false);
});

test('extractBookingIdFromStreamChannel extracts canonical 24-hex ObjectId from custom or cid', () => {
    assert.equal(
        extractBookingIdFromStreamChannel({ custom: { booking_id: '660000000000000000000001' } }),
        '660000000000000000000001'
    );
    assert.equal(
        extractBookingIdFromStreamChannel({ id: 'booking-660000000000000000000002' }),
        '660000000000000000000002'
    );
    assert.equal(
        extractBookingIdFromStreamChannel({ cid: 'booking:booking-660000000000000000000003' }),
        '660000000000000000000003'
    );
    assert.equal(
        extractBookingIdFromStreamChannel({ id: 'general-chat' }),
        ''
    );
});

test('chat push deep links remain strictly isolated between CUSTOMER and PROVIDER apps', () => {
    assert.equal(
        normalizeSafeAppLink('/chat?booking=660000000000000000000001', 'CUSTOMER'),
        '/chat?booking=660000000000000000000001'
    );
    assert.equal(
        normalizeSafeAppLink('/provider-app/messages?booking=660000000000000000000001', 'PROVIDER'),
        '/provider-app/messages?booking=660000000000000000000001'
    );
    // Cross-app deep link blocked
    assert.equal(
        normalizeSafeAppLink('/provider-app/messages?booking=660000000000000000000001', 'CUSTOMER'),
        '/'
    );
    assert.equal(
        normalizeSafeAppLink('/chat?booking=660000000000000000000001', 'PROVIDER'),
        '/provider-app/'
    );
    // Sensitive phone/OTP scrubbed from lock-screen text
    const scrubbed = sanitizePushText('Call 9876543210 OTP 482910');
    assert.ok(!scrubbed.includes('9876543210'));
    assert.ok(!scrubbed.includes('482910'));
});
