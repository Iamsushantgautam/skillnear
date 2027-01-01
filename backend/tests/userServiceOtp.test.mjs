import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import {
    BOOKING_OTP_MAX_ATTEMPTS,
    verifyCustomerProfileServicePin,
    ensureUserServiceOtp,
    setUserServiceOtp,
} from '../utils/userServiceOtp.js';
import { hashOtp } from '../utils/security.js';

process.env.OTP_SECRET = 'unit-test-only-otp-cipher-secret';

describe('reusable customer profile Service Start PIN helpers', () => {
    test('verifyCustomerProfileServicePin validates 6-digit PIN timing-safely against User hash', () => {
        const storedHash = hashOtp('482913');
        assert.equal(BOOKING_OTP_MAX_ATTEMPTS, 5);
        assert.equal(verifyCustomerProfileServicePin('482913', storedHash), true);
        assert.equal(verifyCustomerProfileServicePin(' 482913 ', storedHash), true);
        assert.equal(verifyCustomerProfileServicePin('000000', storedHash), false);
        assert.equal(verifyCustomerProfileServicePin('48291', storedHash), false);
        assert.equal(verifyCustomerProfileServicePin('48291a', storedHash), false);
        assert.equal(verifyCustomerProfileServicePin('', storedHash), false);
        assert.equal(verifyCustomerProfileServicePin('482913', ''), false);
    });

    test('ensureUserServiceOtp creates once and returns the same persistent 6-digit PIN', async () => {
        let savedDoc = { _id: 'u1' };
        const UserMock = {
            findById: () => ({
                select: () => ({
                    lean: async () => ({ ...savedDoc }),
                }),
            }),
            updateOne: async (_filter, { $set }) => {
                savedDoc = { ...savedDoc, ...$set };
            },
        };

        const first = await ensureUserServiceOtp(UserMock, 'u1');
        assert.match(first.otp, /^\d{6}$/);
        assert.ok(savedDoc.serviceStartOtpHash);
        assert.ok(savedDoc.serviceStartOtpEncrypted);

        const second = await ensureUserServiceOtp(UserMock, 'u1');
        assert.equal(second.otp, first.otp);
        assert.equal(second.hash, first.hash);
        assert.equal(verifyCustomerProfileServicePin(first.otp, second.hash), true);
    });

    test('setUserServiceOtp validates 6 digits, updates User hash, and never mutates bookings', async () => {
        let savedDoc = { _id: 'u1', serviceStartOtpHash: hashOtp('111111') };
        let bookingTouched = false;
        const UserMock = {
            updateOne: async (_filter, { $set }) => {
                savedDoc = { ...savedDoc, ...$set };
            },
        };
        const BookingMock = {
            updateMany: async () => {
                bookingTouched = true;
            },
        };

        const bad = await setUserServiceOtp(UserMock, BookingMock, 'u1', '1234');
        assert.ok(bad.error);
        const alpha = await setUserServiceOtp(UserMock, BookingMock, 'u1', '12ab56');
        assert.ok(alpha.error);

        const ok = await setUserServiceOtp(UserMock, BookingMock, 'u1', '482913');
        assert.equal(ok.otp, '482913');
        assert.equal(bookingTouched, false);
        assert.equal(verifyCustomerProfileServicePin('111111', savedDoc.serviceStartOtpHash), false);
        assert.equal(verifyCustomerProfileServicePin('482913', savedDoc.serviceStartOtpHash), true);
    });
});
