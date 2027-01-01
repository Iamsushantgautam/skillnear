import crypto from 'node:crypto';
import { StreamClient } from '@stream-io/node-sdk';
import Booking from '../models/Booking.js';

export const BOOKING_CHANNEL_TYPE = 'booking';
export const TOKEN_VALIDITY_SECONDS = 3600; // Short-lived 1 hour user token

export const CHAT_UNLOCKED_STATUSES = new Set([
    'confirmed',
    'in_progress',
    'delivered',
    'revision_requested',
    'completed',
]);

export const CHAT_READONLY_STATUSES = new Set(['cancelled']);

export const BOOKING_CHANNEL_GRANTS = {
    guest: [],
    anonymous: [],
    user: [],
    channel_member: [
        'add-links',
        'create-attachment',
        'create-message',
        'create-message-mark',
        'create-reaction',
        'create-reply',
        'flag-message',
        'mute-channel',
        'read-channel',
        'read-channel-members',
        'upload-attachment',
    ],
};

let clientInstance = null;
let cachedKey = '';
let cachedSecret = '';
let channelTypeReady = false;
let channelTypePromise = null;

export const isStreamConfigured = () => {
    const key = String(process.env.STREAM_API_KEY || '').trim();
    const secret = String(process.env.STREAM_API_SECRET || '').trim();
    return Boolean(key && secret);
};

/**
 * Verifies Stream webhook HMAC-SHA256 x-signature against raw request body.
 */
export const verifyStreamWebhookSignature = (rawBody, signature, secretOverride = '') => {
    const secret = String(secretOverride || process.env.STREAM_API_SECRET || '').trim();
    const sig = String(signature || '').trim();
    if (!secret || !rawBody || !sig) return false;
    const expected = crypto
        .createHmac('sha256', secret)
        .update(typeof rawBody === 'string' ? rawBody : String(rawBody))
        .digest('hex');
    if (expected.length !== sig.length) return false;
    try {
        return crypto.timingSafeEqual(Buffer.from(expected, 'utf8'), Buffer.from(sig, 'utf8'));
    } catch {
        return false;
    }
};

export const extractBookingIdFromStreamChannel = (channel = {}) => {
    const customId = String(channel?.custom?.booking_id || '').trim();
    if (/^[a-f0-9]{24}$/i.test(customId)) return customId;
    const cid = String(channel?.id || channel?.cid || '').replace(/^booking:/i, '');
    const match = cid.match(/^booking-([a-f0-9]{24})$/i);
    return match ? match[1] : '';
};

export const getStreamClient = () => {
    if (!isStreamConfigured()) return null;
    const key = String(process.env.STREAM_API_KEY).trim();
    const secret = String(process.env.STREAM_API_SECRET).trim();

    if (!clientInstance || cachedKey !== key || cachedSecret !== secret) {
        clientInstance = new StreamClient(key, secret, { timeout: 10000 });
        cachedKey = key;
        cachedSecret = secret;
        channelTypeReady = false;
        channelTypePromise = null;
    }
    return clientInstance;
};

export const isSafeHttpUrl = (value) => {
    if (typeof value !== 'string' || !value.trim()) return false;
    try {
        const parsed = new URL(value.trim());
        return parsed.protocol === 'https:' || parsed.protocol === 'http:';
    } catch {
        return false;
    }
};

export const getDeterministicChannelId = (bookingId) => {
    const clean = String(bookingId || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
    if (!clean) throw new Error('Invalid bookingId for Stream channel');
    return `booking-${clean}`.slice(0, 64);
};

export const getIdString = (entity) => {
    if (!entity) return '';
    if (typeof entity === 'string') return entity.trim();
    if (entity._id) return String(entity._id).trim();
    return String(entity).trim();
};

export const isBookingParticipant = (booking, userId) => {
    const target = getIdString(userId);
    if (!booking || !target) return false;
    const customerId = getIdString(booking.user);
    const providerId = getIdString(booking.provider);
    return target === customerId || target === providerId;
};

export const sanitizeStreamUser = (userDoc) => {
    const id = getIdString(userDoc);
    if (!id) throw new Error('User ID is required for Stream sync');
    const name = String(userDoc?.name || 'SkillNear User').trim().slice(0, 80);
    const userPayload = {
        id,
        role: 'user',
        name,
    };
    if (isSafeHttpUrl(userDoc?.avatar)) {
        userPayload.image = userDoc.avatar.trim();
    }
    return userPayload;
};

export const buildBookingReference = (bookingId) => {
    const str = String(bookingId || '').trim();
    return str ? `#${str.slice(-8).toUpperCase()}` : '#BOOKING';
};

export const ensureBookingChannelType = async () => {
    const client = getStreamClient();
    if (!client) return false;
    if (channelTypeReady) return true;
    if (channelTypePromise) return channelTypePromise;

    channelTypePromise = (async () => {
        const config = {
            automod: 'disabled',
            automod_behavior: 'flag',
            max_message_length: 2000,
            connect_events: true,
            read_events: true,
            typing_events: true,
            replies: true,
            reactions: true,
            uploads: true,
            mutes: true,
            push_notifications: false,
            commands: [],
            grants: BOOKING_CHANNEL_GRANTS,
        };

        try {
            const listRes = await client.chat.listChannelTypes();
            const exists = Boolean(listRes?.channel_types?.[BOOKING_CHANNEL_TYPE]);

            if (!exists) {
                await client.chat.createChannelType({
                    name: BOOKING_CHANNEL_TYPE,
                    ...config,
                });
            } else {
                await client.chat.updateChannelType({
                    name: BOOKING_CHANNEL_TYPE,
                    ...config,
                });
            }
            channelTypeReady = true;
            return true;
        } catch (err) {
            channelTypePromise = null;
            throw err;
        }
    })();

    return channelTypePromise;
};

export const syncStreamUser = async (userDoc) => {
    const client = getStreamClient();
    if (!client) return null;
    const sanitized = sanitizeStreamUser(userDoc);
    await client.upsertUsers([sanitized]);
    return sanitized;
};

export const generateStreamUserToken = (userId, validitySeconds = TOKEN_VALIDITY_SECONDS) => {
    const client = getStreamClient();
    if (!client) {
        const err = new Error('Stream Chat is not configured on the server.');
        err.statusCode = 503;
        throw err;
    }
    const cleanId = getIdString(userId);
    if (!cleanId) {
        const err = new Error('Authenticated user ID is required.');
        err.statusCode = 401;
        throw err;
    }
    const iat = Math.floor(Date.now() / 1000) - 5;
    const exp = iat + validitySeconds;
    const token = client.generateUserToken({
        user_id: cleanId,
        iat,
        exp,
    });
    return {
        token,
        expiresAt: new Date(exp * 1000).toISOString(),
        apiKey: String(process.env.STREAM_API_KEY).trim(),
    };
};

const hydrateBooking = async (bookingOrId) => {
    const id = getIdString(bookingOrId);
    if (!id) return null;
    return Booking.findById(id)
        .populate('user', 'name avatar')
        .populate('provider', 'name avatar')
        .populate('service', 'title category');
};

/**
 * Idempotently creates or updates the private booking chat channel for an
 * accepted booking and guarantees ONLY the current customer and assigned
 * provider are members. Never throws out of booking lifecycle hooks when
 * called with { bestEffort: true }.
 */
export const ensureBookingChannel = async (bookingOrId, { bestEffort = false } = {}) => {
    if (!isStreamConfigured()) return null;

    try {
        const booking = await hydrateBooking(bookingOrId);
        if (!booking) return null;

        const customerId = getIdString(booking.user);
        const providerId = getIdString(booking.provider);
        if (!customerId || !providerId) {
            throw new Error('Booking is missing customer or assigned provider.');
        }

        const isUnlocked = CHAT_UNLOCKED_STATUSES.has(booking.status);
        const isCancelled = CHAT_READONLY_STATUSES.has(booking.status);
        if (!isUnlocked && !isCancelled) {
            return null;
        }

        const client = getStreamClient();
        await ensureBookingChannelType();

        // Sync only minimal public fields (id, name, optional image)
        await client.upsertUsers([
            sanitizeStreamUser(booking.user),
            sanitizeStreamUser(booking.provider),
        ]);

        const channelId = booking.streamChannelId || getDeterministicChannelId(booking._id);
        const reference = buildBookingReference(booking._id);
        const serviceTitle = String(booking.service?.title || 'Service Booking').trim();
        const channel = client.chat.channel(BOOKING_CHANNEL_TYPE, channelId);

        const state = await channel.getOrCreate({
            data: {
                created_by_id: providerId,
                name: `${serviceTitle} (${reference})`,
                members: [{ user_id: customerId }, { user_id: providerId }],
                frozen: isCancelled,
                custom: {
                    booking_id: String(booking._id),
                    booking_reference: reference,
                    booking_status: booking.status,
                    service_title: serviceTitle,
                    customer_id: customerId,
                    provider_id: providerId,
                },
            },
        });

        // Reconcile membership strictly so reassigned/stale providers never retain access
        const currentMembers = (state?.members || [])
            .map((m) => getIdString(m.user_id || m.user))
            .filter(Boolean);
        const allowedSet = new Set([customerId, providerId]);
        const toRemove = currentMembers.filter((id) => !allowedSet.has(id));
        const toAdd = [customerId, providerId]
            .filter((id) => !currentMembers.includes(id))
            .map((user_id) => ({ user_id }));

        const updatePayload = {
            data: {
                frozen: isCancelled,
                custom: {
                    booking_id: String(booking._id),
                    booking_reference: reference,
                    booking_status: booking.status,
                    service_title: serviceTitle,
                    customer_id: customerId,
                    provider_id: providerId,
                },
            },
        };
        if (toRemove.length > 0) updatePayload.remove_members = toRemove;
        if (toAdd.length > 0) updatePayload.add_members = toAdd;

        await channel.update(updatePayload);

        if (
            booking.streamChannelId !== channelId ||
            booking.streamChannelType !== BOOKING_CHANNEL_TYPE ||
            !booking.streamChatEnabled ||
            booking.streamChatSyncError
        ) {
            await Booking.findByIdAndUpdate(booking._id, {
                $set: {
                    streamChannelType: BOOKING_CHANNEL_TYPE,
                    streamChannelId: channelId,
                    streamChatEnabled: true,
                    streamChatSyncError: '',
                },
            });
        }

        return {
            channelType: BOOKING_CHANNEL_TYPE,
            channelId,
            cid: `${BOOKING_CHANNEL_TYPE}:${channelId}`,
            readOnly: isCancelled,
            booking,
        };
    } catch (error) {
        const message = String(error?.message || 'Stream sync failed').slice(0, 200);
        console.error('[StreamChat] ensureBookingChannel error:', message);
        try {
            const id = getIdString(bookingOrId);
            if (id) {
                await Booking.findByIdAndUpdate(id, { $set: { streamChatSyncError: message } });
            }
        } catch {
            /* never break caller */
        }
        if (bestEffort) return null;
        throw error;
    }
};

/**
 * Handles cancellation (freeze channel while retaining authorized history) and
 * provider reassignment (remove previous provider access and add new provider).
 */
export const revokeBookingChatAccess = async (
    bookingOrId,
    { previousProviderId = null, cancelled = false } = {}
) => {
    if (!isStreamConfigured()) return null;

    try {
        const booking = await hydrateBooking(bookingOrId);
        if (!booking || !booking.streamChannelId) return null;

        const client = getStreamClient();
        const channel = client.chat.channel(
            booking.streamChannelType || BOOKING_CHANNEL_TYPE,
            booking.streamChannelId
        );

        const customerId = getIdString(booking.user);
        const providerId = getIdString(booking.provider);
        const prevId = getIdString(previousProviderId);
        const reference = buildBookingReference(booking._id);
        const serviceTitle = String(booking.service?.title || 'Service Booking').trim();

        const updatePayload = {
            data: {
                frozen: Boolean(cancelled || booking.status === 'cancelled'),
                custom: {
                    booking_id: String(booking._id),
                    booking_reference: reference,
                    booking_status: booking.status,
                    service_title: serviceTitle,
                    customer_id: customerId,
                    provider_id: providerId,
                },
            },
        };

        if (prevId && prevId !== providerId && prevId !== customerId) {
            updatePayload.remove_members = [prevId];
            await client.upsertUsers([sanitizeStreamUser(booking.provider)]);
            updatePayload.add_members = [{ user_id: providerId }];
        }

        await channel.update(updatePayload);
        await channel.updateChannelPartial({
            set: {
                frozen: Boolean(cancelled || booking.status === 'cancelled'),
            },
        });
        return true;
    } catch (error) {
        console.error('[StreamChat] revokeBookingChatAccess error:', error?.message || error);
        return null;
    }
};
