import User from '../models/User.js';
import {
    createSessionTokens,
    getSessionEffectiveExpiryMs,
    isSessionExpiredByInactivity,
    hashRefreshToken,
    safeCompareTokenHash,
    setRefreshCookie,
    clearRefreshCookie,
    readRefreshCookie,
} from '../utils/generateToken.js';
import sendEmail from '../utils/sendEmail.js';
import { generateSixDigitOtp, hashBoundOtp, verifyBoundOtpHash } from '../utils/security.js';
import {
    createLoginSession,
    disconnectSessionSockets,
    disconnectUserSockets,
} from '../utils/deviceInfo.js';
import { ensureUserServiceOtp } from '../utils/userServiceOtp.js';
import { serializeSelfUser } from '../utils/userSerializer.js';
import {
    detachUserSubscriptions,
    dispatchNotification,
} from '../services/pushNotificationService.js';
import {
    FIELD_LIMITS,
    normalizeEmail,
    formatIndianPhoneE164,
    validateFullName,
    validateEmail,
    validateIndianPhone,
    validatePassword,
    validateUsername,
    validateOtp,
    collectErrors,
} from '../utils/validationRules.js';
import { sendValidationError, findUnexpectedKeys } from '../middleware/validationMiddleware.js';

const MAX_OTP_ATTEMPTS = 5;
const RESET_OTP_TTL_MS = 10 * 60 * 1000;
const RESET_OTP_COOLDOWN_MS = 60 * 1000;
const GENERIC_FORGOT_PASSWORD_MESSAGE =
    'If an account matches those details, a password reset code has been sent to the registered email.';

const formatAuthUser = (user, sessionTokens = null) => ({
    ...serializeSelfUser(user),
    ...(sessionTokens?.token ? { token: sessionTokens.token } : {}),
    ...(sessionTokens?.refreshToken ? { refreshToken: sessionTokens.refreshToken } : {}),
    ...(sessionTokens?.sessionId ? { sessionId: sessionTokens.sessionId } : {}),
});

// @desc    Register a new customer account (always defaults to customer role)
// @route   POST /api/auth/register
// @access  Public
export const registerUser = async (req, res) => {
    try {
        const unexpected = findUnexpectedKeys(req.body, [
            'name',
            'fullName',
            'email',
            'username',
            'password',
            'phone',
            'confirmPassword',
        ]);
        const rawName = String(req.body?.fullName || req.body?.name || '').replace(/\s+/g, ' ').trim();
        const email = normalizeEmail(req.body?.email);
        const password = typeof req.body?.password === 'string' ? req.body.password : '';
        const phoneRaw = String(req.body?.phone || '').trim();
        const username = req.body?.username ? String(req.body.username).trim() : undefined;

        const fieldErrors = collectErrors({
            name: validateFullName(rawName),
            email: validateEmail(email),
            password: validatePassword(password, { enforceStrongLength: true }),
            phone: phoneRaw ? validateIndianPhone(phoneRaw, { required: false }) : null,
            username: username ? validateUsername(username, { required: false }) : null,
        });
        if (unexpected.includes('role') || unexpected.includes('isApproved') || unexpected.includes('isAdmin')) {
            fieldErrors.body = 'Protected account fields cannot be supplied during registration.';
        }
        if (Object.keys(fieldErrors).length > 0) {
            return sendValidationError(res, fieldErrors);
        }

        const normalizedPhone = phoneRaw ? formatIndianPhoneE164(phoneRaw) : '';

        const userExists = await User.findOne({ email }).select('_id').lean();
        if (userExists) {
            return sendValidationError(
                res,
                { email: 'An account with this email already exists. Please sign in or use a different email.' },
                'Email already registered.',
                409
            );
        }

        if (username) {
            const usernameExists = await User.findOne({ username }).select('_id').lean();
            if (usernameExists) {
                return sendValidationError(
                    res,
                    { username: `The username "${username}" is already taken. Please choose a different username.` },
                    'Username unavailable.',
                    409
                );
            }
        }

        // Security: public registration ALWAYS creates a customer (never trusts req.body.role)
        const user = await User.create({
            name: rawName,
            fullName: rawName,
            email,
            username,
            password,
            phone: normalizedPhone,
            role: 'customer',
            activeMode: 'customer',
            isActive: true,
        });

        const sessionTokens = await createLoginSession(User, user._id, req.headers['user-agent']);
        await ensureUserServiceOtp(User, user._id);
        setRefreshCookie(res, sessionTokens.refreshToken, sessionTokens.refreshExpiresAt);
        return res.status(201).json(formatAuthUser(user, sessionTokens));
    } catch (error) {
        if (error?.code === 11000) {
            return res.status(400).json({ message: 'Email or username is already registered.' });
        }
        console.error('registerUser error:', error.message);
        return res.status(500).json({ message: 'Registration failed. Please try again.' });
    }
};

// @desc    Auth user & get token
// @route   POST /api/auth/login
// @access  Public
export const loginUser = async (req, res) => {
    try {
        const identifier = String(req.body?.email || '').trim();
        const password = typeof req.body?.password === 'string' ? req.body.password : '';

        const fieldErrors = collectErrors({
            email: !identifier
                ? 'Email or username is required.'
                : identifier.length > FIELD_LIMITS.EMAIL_MAX
                ? `Email or username must be at most ${FIELD_LIMITS.EMAIL_MAX} characters.`
                : null,
            // Do not block legacy existing passwords shorter than 12 chars on login; enforce max length only
            password: validatePassword(password, { enforceStrongLength: false }),
        });
        if (Object.keys(fieldErrors).length > 0) {
            return sendValidationError(res, fieldErrors);
        }

        const user = await User.findOne({
            $or: [{ email: identifier.toLowerCase() }, { username: identifier }],
        });

        if (!user || !(await user.matchPassword(password))) {
            return res.status(401).json({ message: 'Invalid email or password' });
        }
        if (user.isBanned || user.isActive === false) {
            return res.status(403).json({ message: 'Your account is currently disabled.' });
        }

        const sessionTokens = await createLoginSession(User, user._id, req.headers['user-agent']);
        await ensureUserServiceOtp(User, user._id);
        setRefreshCookie(res, sessionTokens.refreshToken, sessionTokens.refreshExpiresAt);
        return res.json(formatAuthUser(user, sessionTokens));
    } catch (error) {
        console.error('loginUser error:', error.message);
        return res.status(500).json({ message: 'Login failed. Please try again.' });
    }
};

// @desc    Rotate refresh token and issue a fresh short-lived access token bound to the same session
// @route   POST /api/auth/refresh
// @access  Public (authenticated by opaque rotating refresh token)
export const refreshAccessToken = async (req, res) => {
    try {
        const rawRefresh = String(req.body?.refreshToken || readRefreshCookie(req) || '').trim();
        if (!rawRefresh || rawRefresh.length < 32) {
            return res.status(401).json({
                code: 'AUTH_SESSION_REQUIRED',
                message: 'Refresh token required. Please sign in again.',
            });
        }

        const tokenHash = hashRefreshToken(rawRefresh);
        const user = await User.findOne({
            'loginSessions.refreshTokenHash': tokenHash,
        }).select('+loginSessions.refreshTokenHash');

        if (!user) {
            clearRefreshCookie(res);
            return res.status(401).json({
                code: 'AUTH_SESSION_REVOKED',
                message: 'Your session is invalid or revoked. Please sign in again.',
            });
        }

        if (user.isBanned || user.isActive === false) {
            clearRefreshCookie(res);
            return res.status(403).json({
                code: 'ACCOUNT_DISABLED',
                message: 'Your account is currently disabled.',
            });
        }

        const session = (user.loginSessions || []).find(
            (s) => s && safeCompareTokenHash(s.refreshTokenHash, tokenHash)
        );
        if (!session || session.revokedAt) {
            clearRefreshCookie(res);
            return res.status(401).json({
                code: 'AUTH_SESSION_REVOKED',
                message: 'Your session has been revoked. Please sign in again.',
            });
        }

        const now = new Date();
        const nowMs = now.getTime();
        if (isSessionExpiredByInactivity(session, nowMs)) {
            await User.updateOne(
                { _id: user._id, 'loginSessions.sessionId': session.sessionId },
                {
                    $set: {
                        'loginSessions.$.revokedAt': now,
                        'loginSessions.$.revokedReason': 'inactivity_expired',
                        'loginSessions.$.refreshTokenHash': '',
                    },
                }
            );
            disconnectSessionSockets(req.io, session.sessionId);
            await detachUserSubscriptions({
                userId: user._id,
                sessionId: session.sessionId,
            }).catch(() => {});
            clearRefreshCookie(res);
            return res.status(401).json({
                code: 'AUTH_SESSION_EXPIRED',
                message: 'Your session expired due to inactivity. Please sign in again.',
            });
        }

        // Atomic refresh rotation (replay-safe).
        // IMPORTANT: silent refresh NEVER extends `lastActiveAt` or `refreshExpiresAt`!
        const effectiveExpiryMs = getSessionEffectiveExpiryMs(session);
        const effectiveExpiry = effectiveExpiryMs > 0 ? new Date(effectiveExpiryMs) : session.refreshExpiresAt;
        const rotated = createSessionTokens(user._id, session.sessionId);
        const updated = await User.findOneAndUpdate(
            {
                _id: user._id,
                loginSessions: {
                    $elemMatch: {
                        sessionId: session.sessionId,
                        refreshTokenHash: tokenHash,
                        revokedAt: null,
                    },
                },
            },
            {
                $set: {
                    'loginSessions.$.refreshTokenHash': rotated.refreshTokenHash,
                    ...(effectiveExpiry ? { 'loginSessions.$.refreshExpiresAt': effectiveExpiry } : {}),
                },
            },
            { new: true }
        );

        if (!updated) {
            // Replay detected: revoke the compromised session immediately
            await User.updateOne(
                { _id: user._id, 'loginSessions.sessionId': session.sessionId },
                {
                    $set: {
                        'loginSessions.$.revokedAt': now,
                        'loginSessions.$.revokedReason': 'refresh_replay_detected',
                        'loginSessions.$.refreshTokenHash': '',
                    },
                }
            );
            disconnectSessionSockets(req.io, session.sessionId);
            clearRefreshCookie(res);
            return res.status(401).json({
                code: 'AUTH_SESSION_REVOKED',
                message: 'Session invalidated for security. Please sign in again.',
            });
        }

        setRefreshCookie(res, rotated.refreshToken, effectiveExpiry);
        return res.json({
            token: rotated.token,
            refreshToken: rotated.refreshToken,
            sessionId: session.sessionId,
            user: serializeSelfUser(updated),
        });
    } catch (error) {
        console.error('refreshAccessToken error:', error.message);
        return res.status(500).json({ message: 'Unable to refresh session.' });
    }
};

// @desc    Get current user profile
// @route   GET /api/auth/profile
// @access  Private
export const getUserProfile = async (req, res) => {
    try {
        const user = await User.findById(req.user._id);
        if (!user) {
            return res.status(404).json({ message: 'User not found' });
        }
        return res.json(serializeSelfUser(user));
    } catch {
        return res.status(500).json({ message: 'Unable to load profile.' });
    }
};

// @desc    Become a provider on the same user account (never creates duplicate account or admin role)
// @route   POST /api/auth/become-provider
// @access  Private
export const applyToBeProvider = async (req, res) => {
    try {
        if (!req.user?._id) {
            return res.status(401).json({ message: 'Not authorized' });
        }

        const user = await User.findById(req.user._id);
        if (!user) {
            return res.status(404).json({ message: 'User not found' });
        }
        if (user.role === 'admin') {
            return res.status(400).json({ message: 'Admin accounts cannot convert via provider onboarding.' });
        }
        // Prevent legacy instant role-escalation: applicants must go through
        // the verified 3-step /api/provider-applications workflow and admin approval.
        return res.status(403).json({
            code: 'USE_PROVIDER_APPLICATION_WORKFLOW',
            message: 'Please complete the 3-step Become a Provider application for admin verification.',
        });
    } catch (error) {
        console.error('applyToBeProvider error:', error.message);
        return res.status(500).json({ message: 'Could not complete provider onboarding.' });
    }
};

// @desc    Switch between customer and provider modes on the same account (never allows admin)
// @route   PUT /api/auth/mode
// @access  Private
export const switchActiveMode = async (req, res) => {
    try {
        const mode = String(req.body?.mode || '').trim().toLowerCase();
        if (!['customer', 'provider'].includes(mode)) {
            return res.status(400).json({ message: 'Mode must be customer or provider.' });
        }

        const user = await User.findById(req.user._id);
        if (!user) return res.status(404).json({ message: 'User not found' });

        if (mode === 'provider' && (user.role !== 'provider' || !user.providerDetails?.isApproved)) {
            return res.status(403).json({
                message: 'Complete Become a Provider onboarding and wait for admin approval before switching to provider mode.',
            });
        }

        user.activeMode = mode;
        await user.save();
        return res.json({ activeMode: user.activeMode, user: formatAuthUser(user) });
    } catch (error) {
        console.error('switchActiveMode error:', error.message);
        return res.status(500).json({ message: 'Unable to switch mode.' });
    }
};

// @desc    Forgot Password - Send hashed expiring OTP
// @route   POST /api/auth/forgot-password
// @access  Public
export const forgotPassword = async (req, res) => {
    try {
        const identifier = String(req.body?.email || '').trim();
        if (!identifier) {
            return res.status(400).json({ message: 'Email or username is required.' });
        }

        const user = await User.findOne({
            $or: [{ email: identifier.toLowerCase() }, { username: identifier }],
        }).select('+otp +otpExpiry +otpAttempts +otpLastSentAt');

        // Always return the same generic response — never reveal account existence or email address
        if (!user || user.isBanned || user.isActive === false) {
            return res.status(200).json({ message: GENERIC_FORGOT_PASSWORD_MESSAGE });
        }

        const nowMs = Date.now();
        if (user.otpLastSentAt) {
            const elapsedMs = nowMs - new Date(user.otpLastSentAt).getTime();
            if (elapsedMs >= 0 && elapsedMs < RESET_OTP_COOLDOWN_MS) {
                return res.status(200).json({ message: GENERIC_FORGOT_PASSWORD_MESSAGE });
            }
        }

        const otp = generateSixDigitOtp();
        const expiryMs = nowMs + RESET_OTP_TTL_MS;
        user.otp = hashBoundOtp(otp, `reset:${user._id}`);
        user.otpExpiry = new Date(expiryMs);
        user.otpAttempts = 0;
        user.otpLastSentAt = new Date(nowMs);
        await user.save();

        const emailHtml = `
            <h2>Password Reset Request</h2>
            <p>Your 6-digit OTP for password reset is:</p>
            <h1 style="background: #f3f4f6; padding: 10px; display: inline-block; letter-spacing: 5px; color: #000000;">${otp}</h1>
            <p>This OTP will expire in 10 minutes. If you did not request this, you can safely ignore this email.</p>
        `;

        await sendEmail({
            to: user.email,
            subject: 'Password Reset OTP - SkillNear',
            htmlContent: emailHtml,
            idempotencyKey: `otp-${user._id}-${expiryMs}`,
        }).catch((err) => {
            console.error('forgotPassword email warning:', err.message);
        });

        return res.status(200).json({ message: GENERIC_FORGOT_PASSWORD_MESSAGE });
    } catch (error) {
        console.error('forgotPassword error:', error.message);
        return res.status(500).json({ message: 'Could not process password reset request.' });
    }
};

// @desc    Verify keyed hashed OTP (attempt-limited, single-use) and reset password
// @route   POST /api/auth/reset-password
// @access  Public
export const resetPassword = async (req, res) => {
    try {
        const identifier = String(req.body?.email || '').trim();
        const otp = String(req.body?.otp || '').trim();
        const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

        const fieldErrors = collectErrors({
            email: !identifier ? 'Email or username is required.' : null,
            otp: validateOtp(otp, FIELD_LIMITS.OTP_DIGITS),
            newPassword: validatePassword(newPassword, { enforceStrongLength: true }),
        });
        if (Object.keys(fieldErrors).length > 0) {
            return sendValidationError(res, fieldErrors);
        }

        const user = await User.findOne({
            $or: [{ email: identifier.toLowerCase() }, { username: identifier }],
        }).select('+otp +otpExpiry +otpAttempts +otpLastSentAt');

        if (!user || !user.otp || !user.otpExpiry) {
            return res.status(400).json({ message: 'Invalid or expired OTP. Request a new code.' });
        }
        if (user.otpExpiry.getTime() < Date.now()) {
            user.otp = undefined;
            user.otpExpiry = undefined;
            user.otpAttempts = 0;
            user.otpLastSentAt = undefined;
            await user.save();
            return res.status(400).json({ message: 'OTP has expired. Request a new code.' });
        }
        if ((user.otpAttempts || 0) >= MAX_OTP_ATTEMPTS) {
            return res.status(429).json({ message: 'Too many invalid OTP attempts. Request a new code.' });
        }

        if (!verifyBoundOtpHash(otp, user.otp, `reset:${user._id}`)) {
            user.otpAttempts = (user.otpAttempts || 0) + 1;
            await user.save();
            return res.status(400).json({ message: 'Invalid or expired OTP. Request a new code.' });
        }

        const now = new Date();
        user.password = newPassword;
        user.passwordChangedAt = now;
        user.otp = undefined;
        user.otpExpiry = undefined;
        user.otpAttempts = 0;
        user.otpLastSentAt = undefined;
        // Revoke ALL prior sessions on password reset
        if (Array.isArray(user.loginSessions)) {
            for (const s of user.loginSessions) {
                if (s && !s.revokedAt) {
                    s.revokedAt = now;
                    s.revokedReason = 'password_reset';
                    s.refreshTokenHash = '';
                }
            }
            user.markModified('loginSessions');
        }
        await user.save();
        disconnectUserSockets(req.io, user._id);
        await detachUserSubscriptions({ userId: user._id }).catch(() => {});
        clearRefreshCookie(res);

        // Notify user safely of sensitive password change (never includes secrets)
        if (user.email) {
            sendEmail({
                to: user.email,
                subject: 'Your SkillNear password was changed',
                htmlContent:
                    '<p>Your SkillNear account password was just reset. All previous devices were signed out. If you did not do this, contact support immediately.</p>',
                idempotencyKey: `pw-reset-notify-${user._id}-${now.getTime()}`,
            }).catch(() => {});
        }
        await dispatchNotification({
            io: req.io,
            recipientId: user._id,
            appType: 'CUSTOMER',
            type: 'security_alert',
            title: 'Password changed',
            message: 'Your password was reset and all previous sessions were signed out.',
            link: '/account',
            eventId: `pw-reset-${user._id}-${now.getTime()}`,
        }).catch(() => {});

        return res.json({ message: 'Password reset completely successful. Please sign in again.' });
    } catch (error) {
        console.error('resetPassword error:', error.message);
        return res.status(500).json({ message: 'Could not reset password.' });
    }
};

// @desc    Logout current device, revoke its server-side session, disconnect its sockets, & detach push subscriptions
// @route   POST /api/auth/logout
// @access  Private
export const logoutUser = async (req, res) => {
    try {
        const now = new Date();
        if (req.sessionId) {
            await User.updateOne(
                { _id: req.user._id, 'loginSessions.sessionId': req.sessionId },
                {
                    $set: {
                        'loginSessions.$.revokedAt': now,
                        'loginSessions.$.revokedReason': 'user_logout',
                        'loginSessions.$.refreshTokenHash': '',
                    },
                }
            );
            disconnectSessionSockets(req.io, req.sessionId);
        }

        const installationId = String(req.body?.installationId || '').trim();
        const appType = String(req.body?.appType || '').toUpperCase();
        const endpoint = String(req.body?.endpoint || '').trim();
        if (installationId || endpoint || appType || req.sessionId) {
            await detachUserSubscriptions({
                userId: req.user._id,
                sessionId: req.sessionId || '',
                installationId,
                appType: ['CUSTOMER', 'PROVIDER'].includes(appType) ? appType : '',
                endpoint,
            });
        }
        clearRefreshCookie(res);
        return res.json({ message: 'Logged out successfully.' });
    } catch (error) {
        console.error('logoutUser error:', error.message);
        return res.status(500).json({ message: 'Logout completed with warnings.' });
    }
};
