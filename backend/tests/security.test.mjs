import test from 'node:test';
import assert from 'node:assert/strict';
import {
    generateSixDigitOtp,
    hashOtp,
    verifyOtpHash,
    encryptOtp,
    decryptOtp,
    toPaise,
    fromPaise,
    createRateLimiter,
    isValidObjectId,
} from '../utils/security.js';

test('generateSixDigitOtp produces a 6-digit numeric string', () => {
    for (let i = 0; i < 20; i += 1) {
        const otp = generateSixDigitOtp();
        assert.match(otp, /^\d{6}$/);
    }
});

test('hashOtp and verifyOtpHash validate exact matches timing-safely', () => {
    const otp = '482910';
    const digest = hashOtp(otp);
    assert.notEqual(digest, otp);
    assert.equal(digest.length, 64);
    assert.equal(verifyOtpHash('482910', digest), true);
    assert.equal(verifyOtpHash(' 482910 ', digest), true);
    assert.equal(verifyOtpHash('482911', digest), false);
    assert.equal(verifyOtpHash('482910', ''), false);
    assert.equal(verifyOtpHash('482910', 'not-a-hex-digest'), false);
});

test('encryptOtp and decryptOtp round-trip cleanly with AES-256-GCM', () => {
    process.env.JWT_SECRET = 'unit-test-secret-key';
    const otp = '731942';
    const encrypted = encryptOtp(otp);
    assert.ok(encrypted.includes(':'));
    assert.notEqual(encrypted, otp);
    assert.equal(decryptOtp(encrypted), otp);
    assert.equal(decryptOtp('corrupted:data:here'), null);
});

test('toPaise and fromPaise avoid floating-point drift', () => {
    assert.equal(toPaise(499.99), 49999);
    assert.equal(toPaise(19.99), 1999);
    assert.equal(toPaise(0.1 + 0.2), 30);
    assert.equal(toPaise(-10), 0);
    assert.equal(toPaise('invalid'), 0);
    assert.equal(fromPaise(49999), 499.99);
    assert.equal(fromPaise(0), 0);
    assert.equal(fromPaise('invalid'), 0);
});

test('isValidObjectId accepts only 24-char hex strings', () => {
    assert.equal(isValidObjectId('507f1f77bcf86cd799439011'), true);
    assert.equal(isValidObjectId('507F1F77BCF86CD799439011'), true);
    assert.equal(isValidObjectId('invalid-id'), false);
    assert.equal(isValidObjectId('507f1f77bcf86cd79943901'), false);
    assert.equal(isValidObjectId(''), false);
});

test('createRateLimiter allows up to max requests then responds 429 with Retry-After', () => {
    const limiter = createRateLimiter({ windowMs: 60_000, max: 2, message: 'Slow down' });
    const req = { ip: '127.0.0.1', baseUrl: '/api/auth', path: '/login', headers: {} };

    const runOnce = () => {
        let nextCalled = false;
        let statusCode = null;
        let body = null;
        const headers = {};
        const res = {
            set(k, v) { headers[k] = v; },
            status(code) { statusCode = code; return this; },
            json(payload) { body = payload; return this; },
        };
        limiter(req, res, () => { nextCalled = true; });
        return { nextCalled, statusCode, body, headers };
    };

    assert.equal(runOnce().nextCalled, true);
    assert.equal(runOnce().nextCalled, true);

    const blocked = runOnce();
    assert.equal(blocked.nextCalled, false);
    assert.equal(blocked.statusCode, 429);
    assert.equal(blocked.body?.code, 'RATE_LIMITED');
    assert.equal(blocked.body?.message, 'Slow down');
    assert.ok(Number(blocked.headers['Retry-After']) > 0);
});
