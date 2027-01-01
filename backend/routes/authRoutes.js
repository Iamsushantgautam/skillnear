import express from 'express';
import {
    registerUser,
    loginUser,
    refreshAccessToken,
    logoutUser,
    getUserProfile,
    applyToBeProvider,
    switchActiveMode,
    forgotPassword,
    resetPassword,
} from '../controllers/authController.js';
import { protect } from '../middleware/authMiddleware.js';
import { createRateLimiter } from '../utils/security.js';

const router = express.Router();

const authLimiter = createRateLimiter({
    prefix: 'auth-ip',
    windowMs: 15 * 60 * 1000,
    max: 30,
    keyGenerator: (req) => `${req.ip || 'unknown'}:${req.path}`,
    message: 'Too many authentication attempts. Please try again shortly.',
});
const authAccountLimiter = createRateLimiter({
    prefix: 'auth-acct',
    windowMs: 15 * 60 * 1000,
    max: 12,
    keyGenerator: (req) => {
        const acct = String(req.body?.email || req.body?.username || '').trim().toLowerCase();
        return `${req.ip || 'unknown'}:${acct || 'missing'}:${req.path}`;
    },
    message: 'Too many login attempts for this account. Please try again later.',
});
const otpLimiter = createRateLimiter({
    prefix: 'reset-ip',
    windowMs: 15 * 60 * 1000,
    max: 10,
    keyGenerator: (req) => `${req.ip || 'unknown'}:${req.path}`,
    message: 'Too many OTP requests. Please wait before requesting another code.',
});
const otpAccountLimiter = createRateLimiter({
    prefix: 'reset-acct',
    windowMs: 15 * 60 * 1000,
    max: 5,
    keyGenerator: (req) => {
        const acct = String(req.body?.email || req.body?.username || '').trim().toLowerCase();
        return `acct:${acct || 'missing'}:${req.path}`;
    },
    message: 'Too many reset requests for this account. Please wait before trying again.',
});
const refreshLimiter = createRateLimiter({
    prefix: 'refresh',
    windowMs: 15 * 60 * 1000,
    max: 60,
    keyGenerator: (req) => `${req.ip || 'unknown'}:refresh`,
    message: 'Too many session refresh requests. Please slow down.',
});

router.post('/register', authLimiter, authAccountLimiter, registerUser);
router.post('/login', authLimiter, authAccountLimiter, loginUser);
router.post('/refresh', refreshLimiter, refreshAccessToken);
router.post('/logout', protect, logoutUser);
router.post('/forgot-password', otpLimiter, otpAccountLimiter, forgotPassword);
router.post('/reset-password', otpLimiter, otpAccountLimiter, resetPassword);
router.get('/profile', protect, getUserProfile);
router.post('/become-provider', protect, applyToBeProvider);
router.put('/mode', protect, switchActiveMode);

export default router;
