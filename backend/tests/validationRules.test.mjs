import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import {
    FIELD_LIMITS,
    clampPhoneDigits,
    validateFullName,
    validateEmail,
    validateIndianPhone,
    formatIndianPhoneE164,
    validatePassword,
    validateUsername,
    validatePincode,
    validateTextLength,
    validateSlug,
    validateNumberRange,
    validateInrAmount,
    validateOtp,
    validateObjectId,
    validateDocumentIdFormat,
} from '../utils/validationRules.js';
import {
    sanitizeNoSqlObject,
    findUnexpectedKeys,
    sanitizePagination,
    sanitizeSearchText,
    escapeRegexSafe,
} from '../middleware/validationMiddleware.js';
import {
    validateImageDimensions,
    validateUploadBuffer,
} from '../utils/documentVault.js';

describe('validationRules boundaries & Unicode', () => {
    test('allows legitimate Indian/Unicode names and enforces 2–80 character bounds', () => {
        assert.equal(validateFullName('Ravi Verma'), null);
        assert.equal(validateFullName("O'Connor-Sharma"), null);
        assert.equal(validateFullName('सुशांत गौतम'), null);
        assert.equal(validateFullName('AB'), null); // exact min (2)
        assert.equal(validateFullName('A'.repeat(80)), null); // exact max (80)
        assert.ok(validateFullName('A')); // min - 1
        assert.ok(validateFullName('A'.repeat(81))); // max + 1
        assert.ok(validateFullName('')); // empty
        assert.ok(validateFullName('Admin123')); // digits rejected
        assert.ok(validateFullName('<script>alert(1)</script>'));
    });

    test('validates email max 254 chars and rejects invalid formats', () => {
        assert.equal(validateEmail('user@skillnear.in'), null);
        assert.ok(validateEmail(''));
        assert.ok(validateEmail('not-an-email'));
        assert.ok(validateEmail(`${'a'.repeat(250)}@b.com`)); // > 254
    });

    test('validates Indian mobile numbers and normalizes to +91 format', () => {
        assert.equal(validateIndianPhone('9876543210'), null);
        assert.equal(validateIndianPhone('+91 98765-43210'), null);
        assert.equal(formatIndianPhoneE164('9876543210'), '+919876543210');
        assert.equal(formatIndianPhoneE164('09876543210'), '+919876543210');
        assert.ok(validateIndianPhone('1234567890')); // starts with 1
        assert.ok(validateIndianPhone('987654321')); // 9 digits
        assert.ok(validateIndianPhone('98765432101')); // 11 digits
    });

    test('clamps phone inputs to 10 digits while preserving valid pastes and 91-prefixed mobiles', () => {
        assert.equal(clampPhoneDigits('9876543210'), '9876543210');
        assert.equal(clampPhoneDigits('987654321099'), '9876543210');
        assert.equal(clampPhoneDigits('91234567895'), '9123456789'); // starts with 91, extra typed digit trimmed
        assert.equal(clampPhoneDigits('+91 98765-43210'), '9876543210');
        assert.equal(clampPhoneDigits('919876543210'), '9876543210');
        assert.equal(clampPhoneDigits('09876543210'), '9876543210');
        assert.equal(clampPhoneDigits('abc98-765 43210xyz'), '9876543210');
        assert.equal(clampPhoneDigits(''), '');
    });

    test('validates 12–128 char passphrases with spaces and never truncates', () => {
        assert.equal(validatePassword('a very safe passphrase with spaces'), null);
        assert.equal(validatePassword('x'.repeat(12)), null); // exact min
        assert.equal(validatePassword('x'.repeat(128)), null); // exact max
        assert.ok(validatePassword('x'.repeat(11))); // min - 1
        assert.ok(validatePassword('x'.repeat(129))); // max + 1
        assert.equal(validatePassword('shortpw', { enforceStrongLength: false }), null); // legacy login OK
    });

    test('enforces username, slug, PIN code, OTP, and ObjectId limits', () => {
        assert.equal(validateUsername('sushant_01'), null);
        assert.ok(validateUsername('ab'));
        assert.equal(validateSlug('bath-fittings-lucknow'), null);
        assert.ok(validateSlug('Bad Slug!'));
        assert.equal(validatePincode('226010'), null);
        assert.ok(validatePincode('22601'));
        assert.ok(validatePincode('2260100'));
        assert.equal(validateOtp('123456', 6), null);
        assert.ok(validateOtp('12345', 6));
        assert.ok(validateOtp('12345a', 6));
        assert.equal(validateObjectId('6998a5eda227756809a941b0'), null);
        assert.ok(validateObjectId('invalid-id'));
    });

    test('enforces numeric ranges, INR decimal precision, and rejects NaN/negatives', () => {
        assert.equal(validateNumberRange(0, { min: 0, max: 60, integer: true }), null);
        assert.equal(validateNumberRange(60, { min: 0, max: 60, integer: true }), null);
        assert.ok(validateNumberRange(-1, { min: 0, max: 60, integer: true }));
        assert.ok(validateNumberRange(61, { min: 0, max: 60, integer: true }));
        assert.ok(validateNumberRange(2.5, { min: 0, max: 60, integer: true }));
        assert.ok(validateNumberRange(NaN, { min: 0, max: 60 }));

        assert.equal(validateInrAmount('299.50', { min: 1, max: 50000 }), null);
        assert.ok(validateInrAmount('299.555', { min: 1, max: 50000 })); // > 2 decimals
        assert.ok(validateInrAmount('-10', { min: 1, max: 50000 }));
        assert.ok(validateInrAmount('0', { min: 1, max: 50000 }));
        assert.ok(validateInrAmount('999999', { min: 1, max: 50000 }));
    });

    test('validates optional document ID formats (format check only)', () => {
        assert.equal(validateDocumentIdFormat('aadhaar', '1234 5678 9012'), null);
        assert.ok(validateDocumentIdFormat('aadhaar', '1234'));
        assert.equal(validateDocumentIdFormat('pan', 'ABCDE1234F'), null);
        assert.ok(validateDocumentIdFormat('pan', 'BADPAN'));
        assert.equal(validateDocumentIdFormat('voter_id', 'ABC1234567'), null);
        assert.ok(validateDocumentIdFormat('voter_id', '1234567'));
        assert.equal(validateDocumentIdFormat('driving_licence', 'UP3220190012345'), null);
        assert.ok(validateDocumentIdFormat('driving_licence', 'UP1'));
        assert.equal(validateDocumentIdFormat('supporting_document', 'DOC-2024/12345'), null);
        assert.ok(validateDocumentIdFormat('supporting_document', '784562310.0.2314562319807ZV@@@(*&^%$#@'));
        assert.ok(validateDocumentIdFormat('skill_certificate', 'AB@12'));
        assert.equal(validateDocumentIdFormat('skill_certificate', 'ITI-2024-001'), null);
        assert.ok(validateDocumentIdFormat('aadhaar', '12345678901@'));
        assert.equal(validateDocumentIdFormat('aadhaar', ''), null);
    });

    test('validates text bounds for descriptions and review text', () => {
        assert.equal(validateTextLength('x'.repeat(1000), { max: FIELD_LIMITS.REVIEW_TEXT_MAX }), null);
        assert.ok(validateTextLength('x'.repeat(1001), { max: FIELD_LIMITS.REVIEW_TEXT_MAX }));
    });
});

describe('validationMiddleware security guards', () => {
    test('strips NoSQL operators, dotted keys, and prototype pollution keys recursively', () => {
        const dirty = {
            email: 'user@example.com',
            $ne: '',
            'profile.role': 'admin',
            __proto__: { polluted: true },
            nested: { $gt: 0, safe: 'ok' },
        };
        const clean = sanitizeNoSqlObject(dirty);
        assert.equal(clean.email, 'user@example.com');
        assert.equal(clean.$ne, undefined);
        assert.equal(clean['profile.role'], undefined);
        assert.equal(clean.nested.$gt, undefined);
        assert.equal(clean.nested.safe, 'ok');
    });

    test('detects unexpected mass-assignment keys and clamps pagination to max 50', () => {
        assert.deepEqual(findUnexpectedKeys({ email: 'a', role: 'admin' }, ['email']), ['role']);
        assert.deepEqual(sanitizePagination({ page: -5, limit: 9999 }), { page: 1, limit: 50, skip: 0 });
        assert.deepEqual(sanitizePagination({ page: 2, limit: 20 }), { page: 2, limit: 20, skip: 20 });
        assert.equal(sanitizeSearchText('x'.repeat(200)).length, FIELD_LIMITS.SEARCH_QUERY_MAX);
        assert.equal(escapeRegexSafe('a+b*(c)?'), 'a\\+b\\*\\(c\\)\\?');
    });

    test('rejects PNG decompression bombs via header dimensions check', () => {
        // Synthetic PNG IHDR header with width=20000, height=20000
        const bombPng = Buffer.alloc(32);
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(bombPng, 0);
        bombPng.writeUInt32BE(13, 8);
        Buffer.from('IHDR').copy(bombPng, 12);
        bombPng.writeUInt32BE(20000, 16);
        bombPng.writeUInt32BE(20000, 20);

        const dimCheck = validateImageDimensions(bombPng, 'image/png');
        assert.equal(dimCheck.valid, false);
        assert.equal(dimCheck.code, 'IMAGE_DIMENSIONS_EXCEEDED');

        const uploadCheck = validateUploadBuffer(bombPng, 'image/png', FIELD_LIMITS.PROFILE_IMAGE_MAX_BYTES, {
            imagesOnly: true,
        });
        assert.equal(uploadCheck.valid, false);
        assert.equal(uploadCheck.code, 'IMAGE_DIMENSIONS_EXCEEDED');
    });
});
