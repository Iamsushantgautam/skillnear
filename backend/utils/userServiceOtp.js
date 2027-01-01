import {
    generateSixDigitOtp,
    hashOtp,
    verifyOtpHash,
    encryptOtp,
    decryptOtp,
} from './security.js';

export const BOOKING_OTP_COOLDOWN_MS = 30 * 1000;
export const BOOKING_OTP_MAX_ATTEMPTS = 5;

/**
 * Timing-safe verification of a customer's 6-digit Service Start PIN against the
 * stored profile hash on User (`User.serviceStartOtpHash`).
 */
export const verifyCustomerProfileServicePin = (inputPin, storedHash) => {
    const clean = String(inputPin || '').trim();
    if (!/^\d{6}$/.test(clean) || !storedHash) {
        return false;
    }
    return verifyOtpHash(clean, storedHash);
};

/**
 * Returns the customer's persistent 6-digit Service Start PIN (creating one if missing).
 * Exposed strictly to the authenticated owning customer — never to providers or public APIs.
 */
export const ensureUserServiceOtp = async (UserModel, userId) => {
    const user = await UserModel.findById(userId)
        .select('+serviceStartOtpHash +serviceStartOtpEncrypted')
        .lean();

    if (user?.serviceStartOtpHash && user?.serviceStartOtpEncrypted) {
        const decrypted = decryptOtp(user.serviceStartOtpEncrypted);
        if (decrypted && /^\d{6}$/.test(decrypted)) {
            return {
                otp: decrypted,
                hash: user.serviceStartOtpHash,
                encrypted: user.serviceStartOtpEncrypted,
            };
        }
    }

    const otp = generateSixDigitOtp();
    const hash = hashOtp(otp);
    const encrypted = encryptOtp(otp);
    await UserModel.updateOne(
        { _id: userId },
        {
            $set: {
                serviceStartOtpHash: hash,
                serviceStartOtpEncrypted: encrypted,
            },
        }
    );
    return { otp, hash, encrypted };
};

/**
 * Updates the customer's reusable 6-digit profile Service Start PIN.
 * Verification reads directly from `User.serviceStartOtpHash`, so subsequent
 * verifications automatically use the latest saved PIN without altering completed
 * or already-verified bookings.
 */
export const setUserServiceOtp = async (UserModel, _BookingModel, userId, newOtp) => {
    const clean = String(newOtp || '').trim();
    if (!/^\d{6}$/.test(clean)) {
        return { error: 'Service Start PIN must be exactly 6 digits.' };
    }
    const hash = hashOtp(clean);
    const encrypted = encryptOtp(clean);
    await UserModel.updateOne(
        { _id: userId },
        {
            $set: {
                serviceStartOtpHash: hash,
                serviceStartOtpEncrypted: encrypted,
            },
        }
    );
    return { otp: clean, hash, encrypted };
};
