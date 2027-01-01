import User from '../models/User.js';
import Service from '../models/Service.js';
import Category from '../models/Category.js';
import Notification from '../models/Notification.js';
import ProviderProfession from '../models/ProviderProfession.js';
import { slugifyCategory, resolveCatalogOfferingSelection } from '../utils/catalogHelpers.js';
import { normalizeIdList, hasApprovedRoleForOffering } from '../utils/professionHelpers.js';
import {
    validateCategoryConsultations,
    buildCategoryEligibleProfessionMap,
} from '../utils/providerApplicationHelpers.js';
import { disconnectSessionSockets, disconnectUserSockets } from '../utils/deviceInfo.js';
import { isSessionExpiredByInactivity } from '../utils/generateToken.js';
import {
    PUBLIC_PROVIDER_SELECT,
    serializePublicProvider,
    serializeSelfUser,
    serializeAdminUser,
    serializeLoginSession,
} from '../utils/userSerializer.js';
import {
    isValidObjectId,
    generateSixDigitOtp,
    hashBoundOtp,
    verifyBoundOtpHash,
} from '../utils/security.js';
import sendEmail from '../utils/sendEmail.js';
import { ensureUserServiceOtp, setUserServiceOtp } from '../utils/userServiceOtp.js';
import {
    detachUserSubscriptions,
    dispatchNotification,
} from '../services/pushNotificationService.js';
import Booking from '../models/Booking.js';
import {
    FIELD_LIMITS,
    formatIndianPhoneE164,
    normalizeIndianPhone,
    validateFullName,
    validateEmail,
    validateIndianPhone,
    validateUsername,
    validatePassword,
    validatePincode,
    validateTextLength,
    collectErrors,
} from '../utils/validationRules.js';
import { sendValidationError } from '../middleware/validationMiddleware.js';

const emitUserSyncEvent = (io, userId, eventName, payload) => {
    if (!io || !userId) return;
    io.to(String(userId)).emit(eventName, payload);
};

const bumpProfileVersion = (user) => {
    const next = Math.max(1, Number(user.profileVersion || 0) + 1);
    user.profileVersion = next;
    return next;
};

const parseValidCoords = (rawLat, rawLng) => {
    if (
        rawLat === null || rawLat === undefined || rawLat === '' ||
        rawLng === null || rawLng === undefined || rawLng === ''
    ) {
        return null;
    }
    const lat = Number(rawLat);
    const lng = Number(rawLng);
    if (
        !Number.isFinite(lat) || !Number.isFinite(lng) ||
        Math.abs(lat) > 90 || Math.abs(lng) > 180 ||
        (Math.abs(lat) < 0.0001 && Math.abs(lng) < 0.0001)
    ) {
        return null;
    }
    return { lat, lng };
};

// @desc    Update user location
// @route   PUT /api/users/location
// @access  Private
export const updateLocation = async (req, res) => {
    try {
        const user = await User.findById(req.user._id);
        if (user) {
            const { lat, lng, pincode, city, state, locality, street, historyOnly } = req.body;
            const validCoords = parseValidCoords(lat, lng);

            if (validCoords) {
                user.geoCoordinates = {
                    type: 'Point',
                    coordinates: [validCoords.lng, validCoords.lat],
                };
                user.markModified('geoCoordinates');
            }

            // Preserve user's chosen primary address on background visit GPS pings
            if (!historyOnly) {
                const existingAddr = user.address?.toObject?.() || user.address || {};
                user.address = {
                    ...existingAddr,
                    ...(street ? { street: String(street).trim() } : {}),
                    ...(locality ? { locality: String(locality).trim() } : {}),
                    pincode: pincode ? String(pincode).replace(/\D/g, '').slice(0, 6) : existingAddr.pincode,
                    city: city ? String(city).trim() : existingAddr.city,
                    state: state ? String(state).trim() : existingAddr.state,
                    country: existingAddr.country || 'India',
                };
                user.markModified('address');
            }

            // Maintain movement history — never persist 0,0 / null coordinates as fake GPS pings
            if (validCoords) {
                user.locationHistory = Array.isArray(user.locationHistory) ? user.locationHistory : [];
                const lastPing = user.locationHistory[user.locationHistory.length - 1];
                const lastTs = lastPing?.timestamp ? new Date(lastPing.timestamp).getTime() : 0;
                const isRecentSameSpot =
                    Boolean(historyOnly) &&
                    lastPing &&
                    Date.now() - lastTs < 2 * 60 * 1000 &&
                    Math.abs(Number(lastPing.latitude) - validCoords.lat) < 0.0002 &&
                    Math.abs(Number(lastPing.longitude) - validCoords.lng) < 0.0002;

                const resolvedAddressText = [locality, city, state, pincode]
                    .map((v) => String(v || '').trim())
                    .filter(Boolean)
                    .join(', ');

                if (isRecentSameSpot) {
                    lastPing.timestamp = new Date();
                    if (resolvedAddressText && !lastPing.address) {
                        lastPing.address = resolvedAddressText;
                    }
                } else {
                    user.locationHistory.push({
                        latitude: validCoords.lat,
                        longitude: validCoords.lng,
                        address: resolvedAddressText,
                        city: String(city || '').trim(),
                        state: String(state || '').trim(),
                        pincode: String(pincode || '').trim(),
                        timestamp: new Date(),
                    });
                    if (user.locationHistory.length > 50) {
                        user.locationHistory.shift();
                    }
                }
                user.markModified('locationHistory');
            }

            await user.save();

            // Broadcast live location strictly to customers of this provider's active en-route confirmed bookings
            if (validCoords && user.role === 'provider' && req.io) {
                const activeConfirmed = await Booking.find({
                    provider: user._id,
                    status: 'confirmed',
                    serviceOtpVerifiedAt: null,
                    isArchived: { $ne: true },
                })
                    .select('_id user')
                    .lean()
                    .catch(() => []);
                const updatedAt = new Date().toISOString();
                for (const active of activeConfirmed) {
                    if (!active?.user) continue;
                    req.io.to(String(active.user)).emit('providerLocationUpdated', {
                        bookingId: String(active._id),
                        lat: validCoords.lat,
                        lng: validCoords.lng,
                        updatedAt,
                    });
                }
            }

            res.json({
                message: 'Location updated successfully',
                location: user.address,
                address: user.address,
                geoCoordinates: user.geoCoordinates,
                locationHistory: Array.isArray(user.locationHistory) ? user.locationHistory.slice(-10) : [],
            });
        } else {
            res.status(404).json({ message: 'User not found' });
        }
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Get all users (Admin only)
// @route   GET /api/users
// @access  Private/Admin
export const getUsers = async (req, res) => {
    try {
        // Use aggregate to safely populate services in one query
        const usersList = await User.aggregate([
            {
                $lookup: {
                    from: 'services',
                    localField: '_id',
                    foreignField: 'provider',
                    as: 'services',
                },
            },
            {
                $addFields: {
                    gigCount: { $size: '$services' },
                },
            },
            {
                $project: {
                    password: 0,
                    otp: 0,
                    otpExpiry: 0,
                    otpAttempts: 0,
                    serviceOtpHash: 0,
                    serviceOtpEncrypted: 0,
                    'loginSessions.refreshTokenHash': 0,
                },
            },
        ]);

        res.json(usersList);
    } catch (error) {
        console.error('getUsers error:', error.message);
        res.status(500).json({ message: 'Unable to load users.' });
    }
};

// @desc    Get user by ID (strict explicit allowlist: owner/admin get private view; others only approved public provider fields)
// @route   GET /api/users/:id
// @access  Public (provider allowlist) / Private (owner or admin)
export const getUserById = async (req, res) => {
    try {
        const targetId = String(req.params.id || '').trim();
        if (!isValidObjectId(targetId)) {
            return res.status(404).json({ message: 'User not found' });
        }

        const requesterId = req.user?._id ? String(req.user._id) : '';
        const isOwner = Boolean(requesterId && requesterId === targetId);
        const isAdmin = req.user?.role === 'admin';

        if (isOwner || isAdmin) {
            const user = await User.findById(targetId).select(
                '-password -otp -otpExpiry -otpAttempts -serviceOtpHash -serviceOtpEncrypted -loginSessions.refreshTokenHash'
            );
            if (!user) {
                return res.status(404).json({ message: 'User not found' });
            }
            return res.json(isAdmin && !isOwner ? serializeAdminUser(user) : serializeSelfUser(user));
        }

        // Anonymous or unrelated user: strict public provider allowlist only
        const user = await User.findById(targetId).select(PUBLIC_PROVIDER_SELECT).lean();
        const publicProfile = serializePublicProvider(user);
        if (!publicProfile) {
            return res.status(404).json({ message: 'User not found' });
        }
        return res.json(publicProfile);
    } catch {
        return res.status(500).json({ message: 'Unable to load user profile.' });
    }
};

// @desc    Update user profile
// @route   PUT /api/users/profile
// @access  Private
export const updateUserProfile = async (req, res) => {
    try {
        const user = await User.findById(req.user._id).select(
            '+pendingEmailOtpHash +pendingEmailOtpExpiry +pendingEmailOtpAttempts +pendingEmailOtpLastSentAt'
        );

        if (user) {
            const fieldErrors = collectErrors({
                name: req.body.name !== undefined ? validateFullName(req.body.name) : null,
                email: req.body.email !== undefined ? validateEmail(req.body.email) : null,
                phone: req.body.phone !== undefined && req.body.phone !== ''
                    ? validateIndianPhone(req.body.phone, { required: false })
                    : null,
                username: req.body.username !== undefined && String(req.body.username).trim() !== ''
                    ? validateUsername(req.body.username)
                    : null,
                password: req.body.password !== undefined && req.body.password !== ''
                    ? validatePassword(req.body.password, { enforceStrongLength: true })
                    : null,
                'address.street': req.body.address?.street
                    ? validateTextLength(req.body.address.street, { label: 'Address line', max: FIELD_LIMITS.ADDRESS_LINE_MAX })
                    : null,
                'address.landmark': req.body.address?.landmark
                    ? validateTextLength(req.body.address.landmark, { label: 'Landmark', max: FIELD_LIMITS.LANDMARK_MAX })
                    : null,
                'address.pincode': req.body.address?.pincode
                    ? validatePincode(req.body.address.pincode, { required: false })
                    : null,
            });
            if (Object.keys(fieldErrors).length > 0) {
                return sendValidationError(res, fieldErrors);
            }

            const nextEmail = typeof req.body.email === 'string' && req.body.email.trim()
                ? req.body.email.trim().toLowerCase()
                : '';
            const changingEmail = Boolean(nextEmail && nextEmail !== String(user.email || '').toLowerCase());
            const changingPassword = Boolean(req.body.password);

            if (changingEmail || changingPassword) {
                const currentPassword =
                    typeof req.body.currentPassword === 'string' ? req.body.currentPassword : '';
                if (!currentPassword) {
                    return res.status(401).json({
                        code: 'REAUTH_REQUIRED',
                        message: 'Enter your current password to confirm this change.',
                    });
                }
                const matches = await user.matchPassword(currentPassword);
                if (!matches) {
                    return res.status(401).json({
                        code: 'INVALID_CURRENT_PASSWORD',
                        message: 'Current password is incorrect.',
                    });
                }
            }

            if (req.body.name !== undefined) {
                const cleanName = String(req.body.name).replace(/\s+/g, ' ').trim();
                user.name = cleanName;
                user.fullName = cleanName;
            }
            let emailVerificationRequired = false;
            let requestedPendingEmail = '';
            if (changingEmail) {
                const emailOwner = await User.findOne({ email: nextEmail, _id: { $ne: user._id } }).select('_id').lean();
                if (emailOwner) {
                    return sendValidationError(res, { email: 'This email address is already in use.' });
                }
                const nowMs = Date.now();
                if (user.pendingEmailOtpLastSentAt) {
                    const elapsedMs = nowMs - new Date(user.pendingEmailOtpLastSentAt).getTime();
                    if (elapsedMs >= 0 && elapsedMs < 60 * 1000) {
                        const waitSec = Math.max(1, Math.ceil((60 * 1000 - elapsedMs) / 1000));
                        return res.status(429).json({
                            code: 'EMAIL_OTP_COOLDOWN',
                            message: `Please wait ${waitSec}s before requesting another email verification code.`,
                        });
                    }
                }
                const emailOtp = generateSixDigitOtp();
                user.pendingEmail = nextEmail;
                user.pendingEmailOtpHash = hashBoundOtp(emailOtp, `email-change:${user._id}:${nextEmail}`);
                user.pendingEmailOtpExpiry = new Date(nowMs + 10 * 60 * 1000);
                user.pendingEmailOtpAttempts = 0;
                user.pendingEmailOtpLastSentAt = new Date(nowMs);
                emailVerificationRequired = true;
                requestedPendingEmail = nextEmail;

                sendEmail({
                    to: nextEmail,
                    subject: 'Verify your new SkillNear email',
                    htmlContent: `<p>Your 6-digit verification code to confirm this new email address is:</p><h2>${emailOtp}</h2><p>This code expires in 10 minutes.</p>`,
                    idempotencyKey: `email-change-${user._id}-${nowMs}`,
                }).catch((err) => {
                    console.error('email change OTP warning:', err.message);
                });
            }
            if (req.body.phone !== undefined && req.body.phone !== '') {
                user.phone = formatIndianPhoneE164(req.body.phone);
            }
            
            // Only update username if it's provided and different (ignore empty strings)
            if (req.body.username && req.body.username.trim() !== "" && req.body.username !== user.username) {
                const usernameExists = await User.findOne({ username: req.body.username });
                if (usernameExists && usernameExists._id.toString() !== user._id.toString()) {
                    return res.status(400).json({ message: 'Username is already taken' });
                }
                user.username = req.body.username;
            }
            // Update avatar & profileImage alias together
            if (req.body.avatar || req.body.profileImage) {
                const nextAvatar = String(req.body.avatar || req.body.profileImage).trim();
                user.avatar = nextAvatar;
                user.profileImage = nextAvatar;
            }

            if (req.body.address) {
                const existingAddr = user.address?.toObject?.() || user.address || {};
                const nextAddr = { ...existingAddr, ...req.body.address };
                user.address = nextAddr;
                user.markModified('address');

                const addrCoords = parseValidCoords(
                    req.body.lat ?? req.body.address.lat,
                    req.body.lng ?? req.body.address.lng
                );
                if (addrCoords) {
                    user.geoCoordinates = {
                        type: 'Point',
                        coordinates: [addrCoords.lng, addrCoords.lat],
                    };
                    user.markModified('geoCoordinates');
                }

                // Track address history
                user.addressHistory = Array.isArray(user.addressHistory) ? user.addressHistory : [];
                const newEntry = {
                    street: nextAddr.street || '',
                    floor: nextAddr.floor || '',
                    landmark: nextAddr.landmark || '',
                    locality: nextAddr.locality || '',
                    city: nextAddr.city || '',
                    state: nextAddr.state || '',
                    pincode: nextAddr.pincode || nextAddr.zipCode || '',
                    country: nextAddr.country || 'India',
                    label: nextAddr.label || 'Updated Profile',
                    lat: addrCoords ? addrCoords.lat : null,
                    lng: addrCoords ? addrCoords.lng : null,
                    timestamp: new Date(),
                };

                // Only add if it's different from the last one to avoid spam
                const lastEntry = user.addressHistory[user.addressHistory.length - 1];
                const isDifferent =
                    !lastEntry ||
                    lastEntry.street !== newEntry.street ||
                    lastEntry.locality !== newEntry.locality ||
                    lastEntry.pincode !== newEntry.pincode ||
                    lastEntry.city !== newEntry.city;

                if (isDifferent) {
                    user.addressHistory.push(newEntry);
                    user.markModified('addressHistory');
                }
            }

            const revokedOtherSessionIds = [];
            if (req.body.password) {
                const pwNow = new Date();
                user.password = req.body.password;
                user.passwordChangedAt = pwNow;
                // Revoke all other sessions on password change while preserving current verified session
                if (Array.isArray(user.loginSessions)) {
                    for (const s of user.loginSessions) {
                        if (s && !s.revokedAt && s.sessionId !== req.sessionId) {
                            s.revokedAt = pwNow;
                            s.revokedReason = 'password_changed';
                            s.refreshTokenHash = '';
                            revokedOtherSessionIds.push(s.sessionId);
                        }
                    }
                    user.markModified('loginSessions');
                }
            }

            if (req.body.providerDetails && typeof req.body.providerDetails === 'object') {
                // Allowlist editable provider fields; never permit self-approval or forging ratings/verification
                const allowedProviderFields = [
                    'title',
                    'about',
                    'experience',
                    'skills',
                    'providerType',
                    'availability',
                    'serviceAreas',
                    'shopDetails',
                ];
                const existingPd = user.providerDetails?.toObject?.() || user.providerDetails || {};
                const sanitizedUpdates = {};
                for (const field of allowedProviderFields) {
                    if (Object.prototype.hasOwnProperty.call(req.body.providerDetails, field)) {
                        sanitizedUpdates[field] = req.body.providerDetails[field];
                    }
                }
                user.providerDetails = {
                    ...existingPd,
                    ...sanitizedUpdates,
                };
                user.markModified('providerDetails');
            }

            bumpProfileVersion(user);
            const updatedUser = await user.save();

            for (const sid of revokedOtherSessionIds) {
                disconnectSessionSockets(req.io, sid);
            }

            if (changingPassword) {
                const pwChangedAt = new Date().toISOString();
                if (user.email) {
                    sendEmail({
                        to: user.email,
                        subject: 'Your SkillNear password was changed',
                        htmlContent:
                            '<p>Your SkillNear account password was just changed. All other active devices were signed out. If you did not do this, reset your password immediately.</p>',
                        idempotencyKey: `pw-change-${updatedUser._id}-${pwChangedAt}`,
                    }).catch(() => {});
                }
                dispatchNotification({
                    io: req.io,
                    recipientId: updatedUser._id,
                    appType: 'CUSTOMER',
                    type: 'security_alert',
                    title: 'Password updated',
                    message: 'Your password was changed and other active sessions were signed out.',
                    link: '/account',
                    eventId: `pw-change-${updatedUser._id}-${Date.now()}`,
                }).catch(() => {});
            }

            const responsePayload = {
                _id: updatedUser._id,
                name: updatedUser.fullName || updatedUser.name,
                fullName: updatedUser.fullName || updatedUser.name,
                email: updatedUser.email,
                pendingEmail: updatedUser.pendingEmail || '',
                phone: updatedUser.phone,
                avatar: updatedUser.profileImage || updatedUser.avatar || '',
                profileImage: updatedUser.profileImage || updatedUser.avatar || '',
                username: updatedUser.username,
                role: updatedUser.role,
                activeMode: updatedUser.activeMode || (updatedUser.role === 'provider' ? 'provider' : 'customer'),
                isEmailVerified: Boolean(updatedUser.isEmailVerified),
                address: updatedUser.address || null,
                addresses: updatedUser.addresses || [],
                profileVersion: Number(updatedUser.profileVersion || 1),
                geoCoordinates: updatedUser.geoCoordinates || null,
                locationHistory: Array.isArray(updatedUser.locationHistory)
                    ? updatedUser.locationHistory.slice(-5)
                    : [],
                providerDetails: updatedUser.providerDetails,
                favorites: updatedUser.favorites || [],
                createdAt: updatedUser.createdAt,
                ...(emailVerificationRequired
                    ? {
                          emailVerificationRequired: true,
                          pendingEmail: requestedPendingEmail,
                          message:
                              'A verification code was sent to your new email. Your current email stays active until verified.',
                      }
                    : {}),
            };

            emitUserSyncEvent(req.io, updatedUser._id, 'profileUpdated', {
                userId: String(updatedUser._id),
                profileVersion: responsePayload.profileVersion,
                user: responsePayload,
            });

            res.json({
                ...responsePayload,
                token: req.headers.authorization?.split(' ')[1], // return same token
            });
        } else {
            res.status(404).json({ message: 'User not found' });
        }
    } catch (error) {
        if (error.code === 11000) {
            res.status(400).json({ message: 'Username or email is already taken' });
        } else {
            res.status(500).json({ message: 'Unable to update profile.' });
        }
    }
};

// @desc    Verify OTP sent to new pending email before replacing old verified email
// @route   POST /api/users/profile/confirm-email
// @access  Private
export const confirmEmailChange = async (req, res) => {
    try {
        const otp = String(req.body?.otp || '').trim();
        if (!/^\d{6}$/.test(otp)) {
            return sendValidationError(res, { otp: 'Enter a valid 6-digit verification code.' });
        }
        const user = await User.findById(req.user._id).select(
            '+pendingEmailOtpHash +pendingEmailOtpExpiry +pendingEmailOtpAttempts +pendingEmailOtpLastSentAt'
        );
        if (!user || !user.pendingEmail || !user.pendingEmailOtpHash || !user.pendingEmailOtpExpiry) {
            return res.status(400).json({ message: 'No pending email change request found.' });
        }
        if (new Date(user.pendingEmailOtpExpiry).getTime() <= Date.now()) {
            user.pendingEmail = '';
            user.pendingEmailOtpHash = undefined;
            user.pendingEmailOtpExpiry = undefined;
            user.pendingEmailOtpAttempts = 0;
            user.pendingEmailOtpLastSentAt = undefined;
            await user.save();
            return res.status(400).json({ message: 'Verification code expired. Please request the change again.' });
        }
        if ((user.pendingEmailOtpAttempts || 0) >= 5) {
            return res.status(429).json({ message: 'Too many invalid attempts. Request a new email change.' });
        }
        const ok = verifyBoundOtpHash(
            otp,
            user.pendingEmailOtpHash,
            `email-change:${user._id}:${user.pendingEmail}`
        );
        if (!ok) {
            user.pendingEmailOtpAttempts = (user.pendingEmailOtpAttempts || 0) + 1;
            await user.save();
            return res.status(400).json({ message: 'Invalid verification code.' });
        }

        const taken = await User.findOne({ email: user.pendingEmail, _id: { $ne: user._id } })
            .select('_id')
            .lean();
        if (taken) {
            return res.status(409).json({ message: 'This email address is already registered to another account.' });
        }

        const previousEmail = user.email;
        const confirmedEmail = user.pendingEmail;
        user.email = confirmedEmail;
        user.isEmailVerified = true;
        user.pendingEmail = '';
        user.pendingEmailOtpHash = undefined;
        user.pendingEmailOtpExpiry = undefined;
        user.pendingEmailOtpAttempts = 0;
        user.pendingEmailOtpLastSentAt = undefined;
        bumpProfileVersion(user);
        await user.save();

        if (previousEmail) {
            sendEmail({
                to: previousEmail,
                subject: 'Your SkillNear email address was changed',
                htmlContent:
                    '<p>The verified email address on your SkillNear account was just updated. If you did not authorize this, contact support immediately.</p>',
                idempotencyKey: `email-changed-notify-${user._id}-${Date.now()}`,
            }).catch(() => {});
        }
        await dispatchNotification({
            io: req.io,
            recipientId: user._id,
            appType: 'CUSTOMER',
            type: 'security_alert',
            title: 'Email address updated',
            message: 'Your new email address has been verified and saved.',
            link: '/account',
            eventId: `email-changed-${user._id}-${Date.now()}`,
        }).catch(() => {});

        return res.json({
            message: 'Email address verified and updated.',
            user: serializeSelfUser(user),
        });
    } catch {
        return res.status(500).json({ message: 'Unable to confirm email change.' });
    }
};

// @desc    Add a saved address to user profile
// @route   POST /api/users/addresses
// @access  Private
export const addUserAddress = async (req, res) => {
    try {
        const user = await User.findById(req.user._id);
        if (!user) {
            return res.status(404).json({ message: 'User not found' });
        }

        const label = String(req.body?.label || 'Home').trim().slice(0, 40) || 'Home';
        const street = String(req.body?.street || '').trim();
        const floor = String(req.body?.floor || '').trim().slice(0, 60);
        const landmark = String(req.body?.landmark || '').trim().slice(0, 140);
        const locality = String(req.body?.locality || '').trim();
        const city = String(req.body?.city || 'Lucknow').trim();
        const state = String(req.body?.state || 'Uttar Pradesh').trim();
        const pincode = String(req.body?.pincode || '').replace(/\D/g, '').slice(0, 6);
        const receiverName = String(req.body?.receiverName || '').trim().slice(0, 80);
        const rawReceiverPhone = String(req.body?.receiverPhone || '').trim();
        const receiverPhoneDigits = rawReceiverPhone ? normalizeIndianPhone(rawReceiverPhone) : '';
        const receiverPhone = receiverPhoneDigits;
        const instructions = String(req.body?.instructions || '').trim().slice(0, 240);
        const validCoords = parseValidCoords(req.body?.lat, req.body?.lng);

        const fieldErrors = collectErrors({
            street: !street
                ? 'Street address is required.'
                : validateTextLength(street, { label: 'Street address', max: FIELD_LIMITS.ADDRESS_LINE_MAX }),
            locality: locality
                ? validateTextLength(locality, { label: 'Locality', max: 100 })
                : null,
            pincode: validatePincode(pincode, { required: true }),
            receiverPhone:
                rawReceiverPhone && !/^\d{10}$/.test(receiverPhoneDigits)
                    ? 'Receiver phone must be a 10-digit mobile number.'
                    : null,
        });
        if (Object.keys(fieldErrors).length > 0) {
            return sendValidationError(res, fieldErrors);
        }

        user.addresses = Array.isArray(user.addresses) ? user.addresses : [];
        if (user.addresses.length >= 10) {
            return res.status(400).json({ message: 'Maximum of 10 saved addresses allowed.' });
        }

        const entry = {
            label,
            street,
            floor,
            landmark,
            locality,
            city,
            state,
            pincode,
            country: 'India',
            receiverName,
            receiverPhone,
            instructions,
            lat: validCoords ? validCoords.lat : null,
            lng: validCoords ? validCoords.lng : null,
            isDefault: user.addresses.length === 0,
            timestamp: new Date(),
        };
        user.addresses.push(entry);
        user.markModified('addresses');

        user.addressHistory = Array.isArray(user.addressHistory) ? user.addressHistory : [];
        user.addressHistory.push(entry);
        user.markModified('addressHistory');

        if (!user.address?.street || user.addresses.length === 1) {
            user.address = { street, locality, city, state, pincode, country: 'India' };
            user.markModified('address');
        }

        if (validCoords) {
            user.geoCoordinates = {
                type: 'Point',
                coordinates: [validCoords.lng, validCoords.lat],
            };
            user.markModified('geoCoordinates');

            user.locationHistory = Array.isArray(user.locationHistory) ? user.locationHistory : [];
            user.locationHistory.push({
                latitude: validCoords.lat,
                longitude: validCoords.lng,
                address: [street, landmark, locality, city, state, pincode].filter(Boolean).join(', '),
                city,
                state,
                pincode,
                timestamp: new Date(),
            });
            if (user.locationHistory.length > 50) {
                user.locationHistory.shift();
            }
            user.markModified('locationHistory');
        }

        bumpProfileVersion(user);
        await user.save();

        const addrPayload = {
            userId: String(user._id),
            profileVersion: Number(user.profileVersion || 1),
            addresses: user.addresses,
            address: user.address,
            addressHistory: user.addressHistory,
            geoCoordinates: user.geoCoordinates,
            locationHistory: Array.isArray(user.locationHistory) ? user.locationHistory.slice(-10) : [],
        };
        emitUserSyncEvent(req.io, user._id, 'addressUpdated', {
            userId: addrPayload.userId,
            profileVersion: addrPayload.profileVersion,
            addresses: addrPayload.addresses,
            address: addrPayload.address,
        });

        return res.status(201).json(addrPayload);
    } catch (error) {
        return res.status(500).json({ message: error.message });
    }
};

// @desc    Update a saved address on user profile
// @route   PUT /api/users/addresses/:addressId
// @access  Private
export const updateUserAddress = async (req, res) => {
    try {
        const user = await User.findById(req.user._id);
        if (!user) {
            return res.status(404).json({ message: 'User not found' });
        }

        const addressId = String(req.params.addressId || '').trim();
        user.addresses = Array.isArray(user.addresses) ? user.addresses : [];
        const target = user.addresses.find((addr) => String(addr._id) === addressId);
        if (!target) {
            return res.status(404).json({ message: 'Saved address not found.' });
        }

        const prevStreet = String(target.street || '').trim().toLowerCase();
        const prevPincode = String(target.pincode || '').trim();
        const prevLat = target.lat;
        const prevLng = target.lng;
        const primaryAddr = user.address?.toObject?.() || user.address || {};
        const matchedPrimary =
            prevStreet &&
            String(primaryAddr.street || '').trim().toLowerCase() === prevStreet &&
            String(primaryAddr.pincode || '').trim() === prevPincode;
        const wasCurrent = Boolean(target.isDefault) || matchedPrimary || user.addresses.length === 1;

        const label = String(req.body?.label ?? target.label ?? 'Home').trim().slice(0, 40) || 'Home';
        const street = String(req.body?.street ?? target.street ?? '').trim();
        const floor = String(req.body?.floor ?? target.floor ?? '').trim().slice(0, 60);
        const landmark = String(req.body?.landmark ?? target.landmark ?? '').trim().slice(0, 140);
        const locality = String(req.body?.locality ?? target.locality ?? '').trim();
        const city = String(req.body?.city ?? target.city ?? 'Lucknow').trim() || 'Lucknow';
        const state = String(req.body?.state ?? target.state ?? 'Uttar Pradesh').trim() || 'Uttar Pradesh';
        const pincode = String(req.body?.pincode ?? target.pincode ?? '').replace(/\D/g, '').slice(0, 6);
        const receiverName = String(req.body?.receiverName ?? target.receiverName ?? '').trim().slice(0, 80);
        const rawReceiverPhone =
            req.body?.receiverPhone !== undefined
                ? String(req.body.receiverPhone || '').trim()
                : String(target.receiverPhone || '').trim();
        const receiverPhoneDigits = rawReceiverPhone ? normalizeIndianPhone(rawReceiverPhone) : '';
        const instructions = String(req.body?.instructions ?? target.instructions ?? '').trim().slice(0, 240);
        const incomingCoords =
            req.body?.lat !== undefined || req.body?.lng !== undefined
                ? parseValidCoords(req.body?.lat, req.body?.lng)
                : parseValidCoords(target.lat, target.lng);

        const fieldErrors = collectErrors({
            street: !street
                ? 'Street address is required.'
                : validateTextLength(street, { label: 'Street address', max: FIELD_LIMITS.ADDRESS_LINE_MAX }),
            locality: locality
                ? validateTextLength(locality, { label: 'Locality', max: 100 })
                : null,
            pincode: validatePincode(pincode, { required: true }),
            receiverPhone:
                rawReceiverPhone && !/^\d{10}$/.test(receiverPhoneDigits)
                    ? 'Receiver phone must be a 10-digit mobile number.'
                    : null,
        });
        if (Object.keys(fieldErrors).length > 0) {
            return sendValidationError(res, fieldErrors);
        }

        if (req.body?.isDefault === true) {
            user.addresses.forEach((addr) => {
                addr.isDefault = String(addr._id) === addressId;
            });
        }

        target.label = label;
        target.street = street;
        target.floor = floor;
        target.landmark = landmark;
        target.locality = locality;
        target.city = city;
        target.state = state;
        target.pincode = pincode;
        target.country = 'India';
        target.receiverName = receiverName;
        target.receiverPhone = receiverPhoneDigits;
        target.instructions = instructions;
        if (incomingCoords) {
            target.lat = incomingCoords.lat;
            target.lng = incomingCoords.lng;
        }
        target.timestamp = new Date();
        user.markModified('addresses');

        const coordsChanged =
            incomingCoords &&
            (Number(prevLat) !== incomingCoords.lat || Number(prevLng) !== incomingCoords.lng);
        const addressChanged =
            street.toLowerCase() !== prevStreet || pincode !== prevPincode || Boolean(coordsChanged);

        if (addressChanged) {
            user.addressHistory = Array.isArray(user.addressHistory) ? user.addressHistory : [];
            user.addressHistory.push({
                label,
                street,
                floor,
                landmark,
                locality,
                city,
                state,
                pincode,
                country: 'India',
                receiverName,
                receiverPhone: receiverPhoneDigits,
                instructions,
                lat: incomingCoords ? incomingCoords.lat : target.lat,
                lng: incomingCoords ? incomingCoords.lng : target.lng,
                timestamp: new Date(),
            });
            user.markModified('addressHistory');
        }

        const shouldSyncPrimary = req.body?.isDefault === true || wasCurrent;
        if (shouldSyncPrimary) {
            user.address = { street, locality, city, state, pincode, country: 'India' };
            user.markModified('address');
            if (incomingCoords) {
                user.geoCoordinates = {
                    type: 'Point',
                    coordinates: [incomingCoords.lng, incomingCoords.lat],
                };
                user.markModified('geoCoordinates');
                user.locationHistory = Array.isArray(user.locationHistory) ? user.locationHistory : [];
                user.locationHistory.push({
                    latitude: incomingCoords.lat,
                    longitude: incomingCoords.lng,
                    address: [street, landmark, locality, city, state, pincode].filter(Boolean).join(', '),
                    city,
                    state,
                    pincode,
                    timestamp: new Date(),
                });
                if (user.locationHistory.length > 50) {
                    user.locationHistory.shift();
                }
                user.markModified('locationHistory');
            }
        }

        bumpProfileVersion(user);
        await user.save();

        const updatedAddrPayload = {
            userId: String(user._id),
            profileVersion: Number(user.profileVersion || 1),
            addresses: user.addresses,
            address: user.address,
            addressHistory: user.addressHistory,
            geoCoordinates: user.geoCoordinates,
            locationHistory: Array.isArray(user.locationHistory) ? user.locationHistory.slice(-10) : [],
        };
        emitUserSyncEvent(req.io, user._id, 'addressUpdated', {
            userId: updatedAddrPayload.userId,
            profileVersion: updatedAddrPayload.profileVersion,
            addresses: updatedAddrPayload.addresses,
            address: updatedAddrPayload.address,
        });

        return res.json(updatedAddrPayload);
    } catch (error) {
        return res.status(500).json({ message: error.message });
    }
};

// @desc    Delete a saved address from user profile
// @route   DELETE /api/users/addresses/:addressId
// @access  Private
export const deleteUserAddress = async (req, res) => {
    try {
        const user = await User.findById(req.user._id);
        if (!user) {
            return res.status(404).json({ message: 'User not found' });
        }
        const addressId = String(req.params.addressId || '').trim();
        const existingList = Array.isArray(user.addresses) ? user.addresses : [];
        const removed = existingList.find((addr) => String(addr._id) === addressId);
        if (!removed) {
            return res.status(404).json({ message: 'Saved address not found.' });
        }

        const primaryAddr = user.address?.toObject?.() || user.address || {};
        const wasCurrent =
            Boolean(removed.isDefault) ||
            (removed.street &&
                String(primaryAddr.street || '').trim().toLowerCase() === String(removed.street || '').trim().toLowerCase() &&
                String(primaryAddr.pincode || '').trim() === String(removed.pincode || '').trim());

        user.addresses = existingList.filter((addr) => String(addr._id) !== addressId);

        if (wasCurrent && user.addresses.length > 0) {
            const next = user.addresses[0];
            next.isDefault = true;
            user.address = {
                street: next.street || '',
                locality: next.locality || '',
                city: next.city || 'Lucknow',
                state: next.state || 'Uttar Pradesh',
                pincode: next.pincode || '',
                country: next.country || 'India',
            };
            user.markModified('address');
            const nextCoords = parseValidCoords(next.lat, next.lng);
            if (nextCoords) {
                user.geoCoordinates = {
                    type: 'Point',
                    coordinates: [nextCoords.lng, nextCoords.lat],
                };
                user.markModified('geoCoordinates');
            }
        }
        user.markModified('addresses');

        bumpProfileVersion(user);
        await user.save();

        const deletedAddrPayload = {
            userId: String(user._id),
            profileVersion: Number(user.profileVersion || 1),
            addresses: user.addresses,
            address: user.address,
            geoCoordinates: user.geoCoordinates,
        };
        emitUserSyncEvent(req.io, user._id, 'addressUpdated', {
            userId: deletedAddrPayload.userId,
            profileVersion: deletedAddrPayload.profileVersion,
            addresses: deletedAddrPayload.addresses,
            address: deletedAddrPayload.address,
        });

        return res.json(deletedAddrPayload);
    } catch (error) {
        return res.status(500).json({ message: error.message });
    }
};

// @desc    Get logged-in user's persistent 6-digit service start OTP (auto-creates default once)
// @route   GET /api/users/service-otp
// @access  Private
export const getMyServiceStartOtp = async (req, res) => {
    try {
        const result = await ensureUserServiceOtp(User, req.user._id);
        return res.json({ serviceStartOtp: result.otp });
    } catch (error) {
        return res.status(500).json({ message: 'Unable to load service start OTP.' });
    }
};

// @desc    Update logged-in user's persistent 6-digit service start OTP
// @route   PUT /api/users/service-otp
// @access  Private
export const updateMyServiceStartOtp = async (req, res) => {
    try {
        const raw = String(req.body?.serviceStartOtp || req.body?.otp || '').trim();
        if (!/^\d{6}$/.test(raw)) {
            return sendValidationError(res, {
                serviceStartOtp: 'Service start OTP must be exactly 6 digits.',
            });
        }
        const result = await setUserServiceOtp(User, Booking, req.user._id, raw);
        if (result.error) {
            return sendValidationError(res, { serviceStartOtp: result.error });
        }
        return res.json({
            serviceStartOtp: result.otp,
            message: 'Service start OTP updated.',
        });
    } catch (error) {
        return res.status(500).json({ message: 'Unable to update service start OTP.' });
    }
};

// @desc    Get user login device history
// @route   GET /api/users/sessions
// @access  Private
export const getUserLoginSessions = async (req, res) => {
    try {
        const user = await User.findById(req.user._id).select('loginSessions').lean();
        if (!user) {
            return res.status(404).json({ message: 'User not found' });
        }

        const nowMs = Date.now();
        const active = (Array.isArray(user.loginSessions) ? user.loginSessions : [])
            .filter(
                (entry) =>
                    entry &&
                    !entry.revokedAt &&
                    entry.sessionId &&
                    !isSessionExpiredByInactivity(entry, nowMs)
            )
            .sort((a, b) => new Date(b.lastActiveAt || b.loggedInAt || 0) - new Date(a.lastActiveAt || a.loggedInAt || 0))
            .map((entry) => serializeLoginSession(entry, req.sessionId))
            .filter(Boolean);

        return res.json({ sessions: active });
    } catch {
        return res.status(500).json({ message: 'Unable to load login sessions.' });
    }
};

// @desc    Revoke a single login session/device without logging out other devices
// @route   DELETE /api/users/sessions/:sessionId
// @access  Private
export const removeUserLoginSession = async (req, res) => {
    try {
        const user = await User.findById(req.user._id);
        if (!user) {
            return res.status(404).json({ message: 'User not found' });
        }
        const targetParam = String(req.params.sessionId || '').trim();
        const now = new Date();
        let revokedSid = '';
        let revokedSubId = '';

        user.loginSessions = Array.isArray(user.loginSessions) ? user.loginSessions : [];
        for (const s of user.loginSessions) {
            if (!s) continue;
            if (String(s._id) === targetParam || String(s.sessionId) === targetParam) {
                revokedSid = String(s.sessionId || '');
                revokedSubId = String(s._id || '');
                s.revokedAt = now;
                s.revokedReason = 'device_removed';
                s.refreshTokenHash = '';
                break;
            }
        }
        if (!revokedSid && !revokedSubId) {
            return res.status(404).json({ message: 'Session not found' });
        }
        user.markModified('loginSessions');
        await user.save();

        if (revokedSid) {
            disconnectSessionSockets(req.io, revokedSid);
        }
        await detachUserSubscriptions({
            userId: req.user._id,
            sessionId: revokedSid || revokedSubId,
        }).catch(() => {});

        const sessions = user.loginSessions
            .filter(
                (s) =>
                    s &&
                    !s.revokedAt &&
                    s.sessionId &&
                    !isSessionExpiredByInactivity(s, now.getTime())
            )
            .sort((a, b) => new Date(b.lastActiveAt || b.loggedInAt || 0) - new Date(a.lastActiveAt || a.loggedInAt || 0))
            .map((s) => serializeLoginSession(s, req.sessionId))
            .filter(Boolean);

        return res.json({ sessions, revokedSessionId: revokedSid });
    } catch {
        return res.status(500).json({ message: 'Unable to remove device session.' });
    }
};

// @desc    Approve or Block service provider (Admin only)
// @route   PUT /api/users/:id/provider-status
// @access  Private/Admin
export const updateProviderStatus = async (req, res) => {
    try {
        const { isApproved } = req.body;
        const user = await User.findById(req.params.id);

        if (user) {
            if (user.role === 'provider') {
                user.providerDetails.isApproved = isApproved;
                const updatedUser = await user.save();
                res.json(serializeAdminUser(updatedUser));
            } else {
                res.status(400).json({ message: 'User is not a provider' });
            }
        } else {
            res.status(404).json({ message: 'User not found' });
        }
    } catch {
        res.status(500).json({ message: 'Unable to update provider status.' });
    }
};

// @desc    Delete user
// @route   DELETE /api/users/:id
// @access  Private/Admin
export const deleteUser = async (req, res) => {
    try {
        const user = await User.findById(req.params.id);

        if (user) {
            // Delete all services/gigs attached to this user
            await Service.deleteMany({ provider: user._id });

            // Delete the user
            await user.deleteOne();
            res.json({ message: 'User removed, their gigs were also deleted.' });
        } else {
            res.status(404).json({ message: 'User not found' });
        }
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Update user specific details
// @route   PUT /api/users/:id
// @access  Private/Admin
export const updateUser = async (req, res) => {
    try {
        const user = await User.findById(req.params.id);

        if (user) {
            user.name = req.body.name || user.name;
            user.email = req.body.email || user.email;
            user.role = req.body.role || user.role;
            if (req.body.phone !== undefined) {
                const phoneRaw = String(req.body.phone ?? '').trim();
                if (!phoneRaw) {
                    user.phone = '';
                } else {
                    const digits = normalizeIndianPhone(phoneRaw);
                    if (!/^\d{10}$/.test(digits)) {
                        return res.status(400).json({ message: 'Phone number must be exactly 10 digits.' });
                    }
                    user.phone = formatIndianPhoneE164(digits) || `+91${digits}`;
                }
            }

            if (req.body.password) {
                const pwNow = new Date();
                user.password = req.body.password;
                user.passwordChangedAt = pwNow;
                if (Array.isArray(user.loginSessions)) {
                    for (const s of user.loginSessions) {
                        if (s && !s.revokedAt) {
                            s.revokedAt = pwNow;
                            s.revokedReason = 'admin_password_reset';
                            s.refreshTokenHash = '';
                        }
                    }
                    user.markModified('loginSessions');
                }
            }

            const updatedUser = await user.save();
            if (req.body.password) {
                disconnectUserSockets(req.io, updatedUser._id);
            }
            res.json({
                _id: updatedUser._id,
                name: updatedUser.name,
                email: updatedUser.email,
                role: updatedUser.role,
                phone: updatedUser.phone,
            });
        } else {
            res.status(404).json({ message: 'User not found' });
        }
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Get all active shops (strict public provider allowlist)
// @route   GET /api/users/shops
// @access  Public
export const getShops = async (req, res) => {
    try {
        const shops = await User.find({
            role: 'provider',
            isBanned: { $ne: true },
            isActive: { $ne: false },
            'providerDetails.providerType': 'Shop',
            'providerDetails.isApproved': true,
        })
            .select(PUBLIC_PROVIDER_SELECT)
            .lean();

        res.json(shops.map(serializePublicProvider).filter(Boolean));
    } catch {
        res.status(500).json({ message: 'Unable to load shops.' });
    }
};

export const getPublicProfileByUsername = async (req, res) => {
    try {
        const usernameQuery = String(req.params.username || '').trim();
        if (!usernameQuery) {
            return res.status(404).json({ message: 'Provider profile not found' });
        }
        const user = await User.findOne({
            username: { $regex: new RegExp(`^${usernameQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') },
        })
            .select(PUBLIC_PROVIDER_SELECT)
            .lean();

        const publicProfile = serializePublicProvider(user);
        if (!publicProfile) {
            return res.status(404).json({ message: 'Provider profile not found' });
        }

        const services = await Service.find({
            provider: user._id,
            isApproved: true,
            isActive: { $ne: false },
            isDeleted: { $ne: true },
        }).select('_id title slug category categoryId description price duration images secondaryImage rating numReviews businessType isConsultation');

        res.json({
            user: publicProfile,
            services,
        });
    } catch {
        res.status(500).json({ message: 'Unable to load provider profile.' });
    }
};

// @desc    Toggle favorite service
// @route   POST /api/users/favorites/:serviceId
// @access  Private
export const toggleFavorite = async (req, res) => {
    try {
        const user = await User.findById(req.user._id);
        const serviceId = req.params.serviceId;

        // Check if service exists
        const serviceExists = await Service.findById(serviceId);
        if (!serviceExists) {
            return res.status(404).json({ message: 'Service not found' });
        }

        if (!user) {
            return res.status(404).json({ message: 'User not found' });
        }

        if (!user.favorites) {
            user.favorites = [];
        }

        const isFavorite = user.favorites.some(id => id.toString() === serviceId);

        if (isFavorite) {
            user.favorites = user.favorites.filter(id => id.toString() !== serviceId);
        } else {
            user.favorites.push(serviceId);
        }

        await user.save();
        res.json({ message: isFavorite ? 'Removed from favorites' : 'Added to favorites', favorites: user.favorites });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Get user favorite services
// @route   GET /api/users/favorites
// @access  Private
export const getFavorites = async (req, res) => {
    try {
        const user = await User.findById(req.user._id).populate({
            path: 'favorites',
            populate: {
                path: 'provider',
                select: 'name avatar'
            }
        });

        if (!user) {
            return res.status(404).json({ message: 'User not found' });
        }

        res.json(user.favorites);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Get current provider's selected service categories & catalog options
// @route   GET /api/users/provider/catalog-selection
// @access  Private/Provider
export const getProviderCatalogSelection = async (req, res) => {
    try {
        const user = await User.findById(req.user._id).select('role providerDetails');
        if (!user) return res.status(404).json({ message: 'User not found' });
        if (user.role !== 'provider' && user.role !== 'admin') {
            return res.status(403).json({ message: 'Provider account required.' });
        }

        const pd = user.providerDetails || {};
        res.json({
            selectedCategories: Array.isArray(pd.selectedCategories) ? pd.selectedCategories : [],
            selectedServices: Array.isArray(pd.selectedServices) ? pd.selectedServices.map(String) : [],
            selectedOptions: Array.isArray(pd.selectedOptions)
                ? pd.selectedOptions.map((o) => ({
                    serviceId: o.service ? String(o.service) : '',
                    variantId: o.variantId || 'base',
                    variantName: o.variantName || '',
                }))
                : [],
        });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Save provider's selected existing categories and service options (strictly catalog-validated)
// @route   PUT /api/users/provider/catalog-selection
// @access  Private/Provider
export const updateProviderCatalogSelection = async (req, res) => {
    try {
        const user = await User.findById(req.user._id);
        if (!user) return res.status(404).json({ message: 'User not found' });
        if (user.role !== 'provider' && user.role !== 'admin') {
            return res.status(403).json({ message: 'Provider account required.' });
        }

        const rawCategories = Array.isArray(req.body.selectedCategories) ? req.body.selectedCategories : [];
        const rawOptions = Array.isArray(req.body.selectedOptions) ? req.body.selectedOptions : [];

        // Fetch active approved catalog categories & services (including 4-level subServices & variants)
        const [categoryDocs, catalogServices] = await Promise.all([
            Category.find({ isActive: { $ne: false } }).select('_id name slug isActive').lean(),
            Service.find({
                isActive: { $ne: false },
                isApproved: { $ne: false },
                isDeleted: { $ne: true },
                businessType: { $ne: 'shop' },
            })
                .select('_id category categoryId title subServices variants plans businessType shopDetails isActive isApproved isDeleted')
                .lean(),
        ]);

        const catBySlug = new Map(
            categoryDocs
                .map((cat) => [cat.slug || slugifyCategory(cat.name), cat])
                .filter(([slug]) => Boolean(slug))
        );

        const cleanCategories = [];
        for (const rawCat of rawCategories) {
            const slug = slugifyCategory(rawCat);
            if (!slug || !catBySlug.has(slug)) {
                return res.status(400).json({
                    code: 'INVALID_CATEGORY',
                    message: `Category "${String(rawCat || '').trim() || '(empty)'}" does not exist or is inactive in the catalog.`,
                });
            }
            if (!cleanCategories.includes(slug)) {
                cleanCategories.push(slug);
            }
        }


        const cleanOptions = [];
        const seenOptionKeys = new Set();
        const selectedServiceIdSet = new Set();

        for (const item of rawOptions) {
            const serviceId = String(item?.serviceId || item?.service || '').trim();
            const variantId = String(item?.variantId || 'base').trim();
            const resolved = resolveCatalogOfferingSelection(
                {
                    categorySlug: item?.categorySlug || "",
                    serviceId,
                    subServiceId: item?.subServiceId || '',
                    variantId,
                },
                {
                    categories: categoryDocs,
                    services: catalogServices,
                    allowParentGroupBase: true,
                    allowLegacyPlans: true,
                    matchCompositeVariantKey: true,
                }
            );
            if (!resolved.valid) {
                return res.status(400).json({
                    code: resolved.code || 'INVALID_OFFERING',
                    message: resolved.error,
                });
            }

            const key = `${String(resolved.service._id)}::${resolved.variantId}`;
            if (seenOptionKeys.has(key)) continue;
            seenOptionKeys.add(key);

            cleanOptions.push({
                service: resolved.service._id,
                variantId: resolved.variantId,
                variantName: resolved.canonicalTitle,
            });
            selectedServiceIdSet.add(String(resolved.service._id));

            if (resolved.categorySlug && !cleanCategories.includes(resolved.categorySlug)) {
                cleanCategories.push(resolved.categorySlug);
            }
        }

        user.providerDetails = {
            ...(user.providerDetails?.toObject?.() || user.providerDetails || {}),
            selectedCategories: cleanCategories,
            selectedCategoryIds: cleanCategories.map((slug) => catBySlug.get(slug)?._id).filter(Boolean),
            selectedServices: Array.from(selectedServiceIdSet),
            selectedOptions: cleanOptions,
        };
        user.markModified('providerDetails');
        await user.save();

        res.json({
            message: 'Service categories and options updated.',
            selectedCategories: cleanCategories,
            selectedServices: Array.from(selectedServiceIdSet),
            selectedOptions: cleanOptions.map((o) => ({
                serviceId: String(o.service),
                variantId: o.variantId,
                variantName: o.variantName,
            })),
            providerDetails: user.providerDetails,
        });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

const normalizeConsultationDto = (c = {}, profNameById = new Map()) => {
    const profId = c?.professionId ? String(c.professionId._id || c.professionId) : '';
    return {
        categoryId: c?.categoryId ? String(c.categoryId._id || c.categoryId) : '',
        categorySlug: String(c?.categorySlug || '').toLowerCase(),
        categoryName: String(c?.categoryName || '').trim(),
        professionId: profId,
        professionName:
            String(c?.professionName || '').trim() ||
            (profId && profNameById.get(profId)) ||
            '',
        enabled: c?.enabled !== false,
        feeInPaise: Math.max(0, Math.round(Number(c?.feeInPaise || 0))),
        description: String(c?.description || '').trim(),
    };
};

const hydrateLegacyCategoryCards = (
    pd = {},
    categoryBySlug = new Map(),
    serviceById = new Map(),
    profNameById = new Map()
) => {
    const existing = Array.isArray(pd.categoryRequests) ? pd.categoryRequests : [];
    const bySlug = new Map(existing.map((r) => [String(r.categorySlug || '').toLowerCase(), r]));

    // Preserve previously verified legacy selectedCategories as approved cards
    const selectedCats = Array.isArray(pd.selectedCategories) ? pd.selectedCategories : [];
    const selectedSrvs = Array.isArray(pd.selectedServices) ? pd.selectedServices.map(String) : [];
    const selectedOpts = Array.isArray(pd.selectedOptions) ? pd.selectedOptions : [];

    for (const rawSlug of selectedCats) {
        const slug = String(rawSlug || '').toLowerCase();
        if (!slug || bySlug.has(slug)) continue;
        const cat = categoryBySlug.get(slug);
        const matchedSrvs = selectedSrvs.filter((sid) => {
            const s = serviceById.get(sid);
            return s && slugifyCategory(s.category || s.categoryId?.slug || '') === slug;
        });
        const matchedOpts = selectedOpts.filter((o) => {
            const s = serviceById.get(String(o.service || ''));
            return s && slugifyCategory(s.category || s.categoryId?.slug || '') === slug;
        });
        bySlug.set(slug, {
            categoryId: cat?._id || null,
            categorySlug: slug,
            categoryName: cat?.name || slug,
            categoryImage: cat?.image || '',
            selectedServices: matchedSrvs,
            selectedOptions: matchedOpts.map((o) => ({
                serviceId: String(o.service),
                subServiceId: o.subServiceId || '',
                variantId: o.variantId || 'base',
                variantName: o.variantName || '',
            })),
            categoryConsultations: Array.isArray(pd.categoryConsultations)
                ? pd.categoryConsultations.filter(
                      (c) =>
                          c &&
                          c.enabled !== false &&
                          String(c.categorySlug || '').toLowerCase() === slug
                  )
                : [],
            status: pd.isApproved ? 'approved' : 'pending',
            rejectionReason: '',
            requestedAt: null,
        });
    }

    return [...bySlug.values()].map((r) => {
        const slug = String(r.categorySlug || '').toLowerCase();
        const cat = categoryBySlug.get(slug);
        return {
            categoryId: r.categoryId ? String(r.categoryId) : (cat?._id ? String(cat._id) : ''),
            categorySlug: slug,
            categoryName: r.categoryName || cat?.name || slug,
            categoryImage: cat?.image || r.categoryImage || '',
            selectedServices: (r.selectedServices || []).map(String),
            selectedOptions: (r.selectedOptions || []).map((o) => ({
                serviceId: String(o.serviceId || o.service || ''),
                subServiceId: o.subServiceId || '',
                variantId: o.variantId || 'base',
                variantName: o.variantName || '',
            })),
            categoryConsultations: Array.isArray(r.categoryConsultations)
                ? r.categoryConsultations
                      .filter((c) => c && c.enabled !== false)
                      .map((c) => normalizeConsultationDto(c, profNameById))
                : [],
            status: r.status || 'pending',
            rejectionReason: r.rejectionReason || '',
            requestedAt: r.requestedAt || null,
            reviewedAt: r.reviewedAt || null,
        };
    });
};

// @desc    Get provider's category cards and admin approval statuses
// @route   GET /api/users/provider/category-requests
// @access  Private/Provider
export const getProviderCategoryRequests = async (req, res) => {
    try {
        const [user, categories, services, professions] = await Promise.all([
            User.findById(req.user._id).select('role providerDetails').lean(),
            Category.find({}).select('_id name slug image isActive').lean(),
            Service.find({ isActive: true }).populate('categoryId', 'slug').select('_id title category categoryId').lean(),
            ProviderProfession.find({}).select('_id name').lean(),
        ]);
        if (!user) return res.status(404).json({ message: 'User not found' });
        const catBySlug = new Map(categories.map((c) => [String(c.slug || '').toLowerCase(), c]));
        const srvById = new Map(services.map((s) => [String(s._id), s]));
        const profNameById = new Map(professions.map((p) => [String(p._id), p.name]));
        const requests = hydrateLegacyCategoryCards(user.providerDetails || {}, catBySlug, srvById, profNameById);
        res.json({ requests });
    } catch {
        res.status(500).json({ message: 'Unable to load service category requests.' });
    }
};

// @desc    Submit ONE category + its services/variants for admin approval
// @route   POST /api/users/provider/category-requests
// @access  Private/Provider
export const submitProviderCategoryRequest = async (req, res) => {
    try {
        const rawCategory = String(req.body?.categoryId || req.body?.categorySlug || '').trim();
        const rawOptions = Array.isArray(req.body?.selectedOptions) ? req.body.selectedOptions : [];
        const rawConsultations = Array.isArray(req.body?.categoryConsultations)
            ? req.body.categoryConsultations
            : [];
        if (!rawCategory) {
            return res.status(400).json({ message: 'Select a category.' });
        }

        const user = await User.findById(req.user._id);
        if (!user) return res.status(404).json({ message: 'User not found' });

        const slugCandidate = slugifyCategory(rawCategory);
        const category = await Category.findOne({
            isActive: true,
            $or: [
                ...(/^[a-f0-9]{24}$/i.test(rawCategory) ? [{ _id: rawCategory }] : []),
                { slug: slugCandidate },
            ],
        }).lean();

        if (!category) {
            return res.status(404).json({ message: 'Selected category was not found or is inactive.' });
        }

        const existingPd = user.providerDetails?.toObject?.() || user.providerDetails || {};

        const [catServices, activeProfs] = await Promise.all([
            Service.find({
                isActive: { $ne: false },
                isApproved: { $ne: false },
                isDeleted: { $ne: true },
                businessType: { $ne: 'shop' },
                $or: [
                    { categoryId: category._id },
                    {
                        categoryId: null,
                        category: { $regex: `^${category.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, $options: 'i' },
                    },
                ],
            })
                .select('_id title category categoryId isConsultation eligibleProfessionIds subServices variants plans isActive isApproved isDeleted businessType')
                .lean(),
            ProviderProfession.find({ isActive: true }).select('_id name').lean(),
        ]);

        const activeProfSet = new Set(activeProfs.map((p) => String(p._id)));
        const profNameById = new Map(activeProfs.map((p) => [String(p._id), p.name]));
        const categoryEligibleProfessionIdsByCatId = buildCategoryEligibleProfessionMap(
            catServices.map((s) => ({ ...s, categoryId: s.categoryId || category._id })),
            activeProfSet
        );
        const approvedProfSet = new Set(normalizeIdList(existingPd.approvedProfessionIds).filter((id) => activeProfSet.has(id)));

        const consultCheck = validateCategoryConsultations(rawConsultations, {
            categories: [category],
            allowedCategoryId: category._id,
            activeProfessionIds: activeProfSet,
            providerApprovedProfessionIds: approvedProfSet,
            categoryEligibleProfessionIdsByCatId,
            professionNameById: profNameById,
            requireProfession: true,
            requireCategoryMapping: true,
        });
        if (!consultCheck.valid) {
            return res.status(400).json({
                code: consultCheck.code || 'INVALID_CONSULTATION',
                message: consultCheck.error || 'Invalid consultation configuration.',
            });
        }
        const cleanConsultations = consultCheck.consultations || [];

        if (rawOptions.length === 0 && cleanConsultations.length === 0) {
            return res.status(400).json({
                code: 'INVALID_OFFERING',
                message: 'Select at least one valid service, variant, or consultation from the catalog.',
            });
        }

        const cleanOptions = [];
        const serviceIdSet = new Set();
        const seen = new Set();

        for (const item of rawOptions) {
            const serviceId = String(item?.serviceId || item?.service || '').trim();
            const variantId = String(item?.variantId || 'base').trim();
            const resolved = resolveCatalogOfferingSelection(
                {
                    categoryId: String(category._id),
                    serviceId,
                    subServiceId: item?.subServiceId || '',
                    variantId,
                },
                {
                    categories: [category],
                    services: catServices,
                    allowParentGroupBase: true,
                    allowLegacyPlans: true,
                    matchCompositeVariantKey: true,
                }
            );
            if (!resolved.valid) {
                return res.status(400).json({
                    code: resolved.code || 'INVALID_OFFERING',
                    message: resolved.error,
                });
            }

            if (!hasApprovedRoleForOffering(resolved, approvedProfSet)) {
                return res.status(403).json({ code: "PROFESSION_NOT_APPROVED", message: "This service requires a matching approved professional role." });
            }

            const dedupKey = `${String(resolved.service._id)}::${resolved.subServiceId || ''}::${resolved.variantId}`;
            if (seen.has(dedupKey)) continue;
            seen.add(dedupKey);
            serviceIdSet.add(String(resolved.service._id));
            cleanOptions.push({
                service: resolved.service._id,
                subServiceId: resolved.subServiceId || '',
                variantId: resolved.variantId,
                variantName: resolved.canonicalTitle,
            });
        }

        const pd = user.providerDetails?.toObject?.() || user.providerDetails || {};
        const requests = Array.isArray(pd.categoryRequests) ? [...pd.categoryRequests] : [];
        const existingIdx = requests.findIndex(
            (r) => String(r.categorySlug || '').toLowerCase() === category.slug
        );

        const nextEntry = {
            categoryId: category._id,
            categorySlug: category.slug,
            categoryName: category.name,
            selectedServices: Array.from(serviceIdSet),
            selectedOptions: cleanOptions,
            ...(Array.isArray(req.body?.categoryConsultations)
                ? { categoryConsultations: cleanConsultations }
                : {}),
            status: 'pending',
            rejectionReason: '',
            requestedAt: new Date(),
            reviewedAt: undefined,
            reviewedBy: undefined,
        };

        if (existingIdx >= 0) {
            requests[existingIdx] = nextEntry;
        } else {
            requests.push(nextEntry);
        }

        // Remove from live verified categories until admin approves the new/updated submission
        const liveCats = (pd.selectedCategories || []).filter(
            (slug) => String(slug || '').toLowerCase() !== category.slug
        );
        const catServiceIds = new Set(catServices.map((s) => String(s._id)));
        const liveSrvs = (pd.selectedServices || []).filter((id) => !catServiceIds.has(String(id)));
        const liveOpts = (pd.selectedOptions || []).filter((o) => !catServiceIds.has(String(o.service || '')));

        user.providerDetails = {
            ...pd,
            selectedCategories: liveCats,
            selectedCategoryIds: (pd.selectedCategoryIds || []).filter((id) => String(id) !== String(category._id)),
            selectedServices: liveSrvs,
            selectedOptions: liveOpts,
            categoryRequests: requests,
        };
        user.markModified('providerDetails');
        await user.save();

        // Notify all admins of the pending category approval request
        const admins = await User.find({ role: 'admin' }).select('_id').lean();
        for (const adminUser of admins) {
            const notif = await Notification.create({
                recipient: adminUser._id,
                userId: adminUser._id,
                sender: user._id,
                type: 'service_update',
                title: 'New Provider Category Request',
                message: `${user.name} requested approval for ${category.name} (${cleanOptions.length} selections).`,
                relatedEntityId: String(user._id),
                relatedEntityType: 'provider',
                link: '/providers-moderation',
            });
            if (req.io) {
                req.io.to(String(adminUser._id)).emit('newNotification', notif);
            }
        }

        res.status(201).json({
            message: `${category.name} submitted for admin approval.`,
            request: nextEntry,
            providerDetails: user.providerDetails,
        });
    } catch (error) {
        console.error('submitProviderCategoryRequest error:', error.message);
        res.status(500).json({ message: 'Unable to submit category request.' });
    }
};

// @desc    Delete one provider category card / request
// @route   DELETE /api/users/provider/category-requests/:categorySlug
// @access  Private/Provider
export const deleteProviderCategoryRequest = async (req, res) => {
    try {
        const targetSlug = slugifyCategory(req.params.categorySlug || '');
        const user = await User.findById(req.user._id);
        if (!user) return res.status(404).json({ message: 'User not found' });

        const cat = await Category.findOne({ slug: targetSlug }).lean();
        const catServices = cat
            ? await Service.find({ categoryId: cat._id }).select('_id').lean()
            : [];
        const catServiceIds = new Set(catServices.map((s) => String(s._id)));

        const pd = user.providerDetails?.toObject?.() || user.providerDetails || {};
        user.providerDetails = {
            ...pd,
            categoryRequests: (pd.categoryRequests || []).filter(
                (r) => String(r.categorySlug || '').toLowerCase() !== targetSlug
            ),
            selectedCategories: (pd.selectedCategories || []).filter(
                (slug) => String(slug || '').toLowerCase() !== targetSlug
            ),
            selectedCategoryIds: (pd.selectedCategoryIds || []).filter((id) => !cat || String(id) !== String(cat._id)),
            selectedServices: (pd.selectedServices || []).filter((id) => !catServiceIds.has(String(id))),
            selectedOptions: (pd.selectedOptions || []).filter((o) => !catServiceIds.has(String(o.service || ''))),
        };
        user.markModified('providerDetails');
        await user.save();

        res.json({
            message: 'Category removed.',
            providerDetails: user.providerDetails,
        });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};
