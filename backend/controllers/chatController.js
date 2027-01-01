import Booking from '../models/Booking.js';
import BookingMessage from '../models/BookingMessage.js';
import { dispatchNotification } from '../services/pushNotificationService.js';
import {
    BOOKING_CHANNEL_TYPE,
    isStreamConfigured,
    syncStreamUser,
    generateStreamUserToken,
    isBookingParticipant,
    ensureBookingChannel,
    buildBookingReference,
    getIdString,
    verifyStreamWebhookSignature,
    extractBookingIdFromStreamChannel,
} from '../services/streamChatService.js';
import { FIELD_LIMITS } from '../utils/validationRules.js';

export const ACTIVE_ORDER_CHAT_STATUSES = new Set([
    'confirmed',
    'in_progress',
    'revision_requested',
]);

export const ENDED_ORDER_CHAT_STATUSES = new Set([
    'delivered',
    'completed',
    'cancelled',
]);

/**
 * Pure access rule for order chat:
 * - Only booking customer and assigned provider may access active chats.
 * - Once the service ends (delivered/completed/cancelled), chat is hidden from
 *   both customer and provider while retained persistently for admins.
 */
export const evaluateOrderChatAccess = (booking, userId, userRole = 'customer') => {
    if (!booking) return { allowed: false, status: 404, code: 'NOT_FOUND', message: 'Booking not found.' };
    if (userRole === 'admin') return { allowed: true, isAdminView: true };

    if (!isBookingParticipant(booking, userId)) {
        return {
            allowed: false,
            status: 403,
            code: 'CHAT_FORBIDDEN',
            message: 'Only the booking customer and assigned provider can access this chat.',
        };
    }

    if (booking.status === 'pending') {
        return {
            allowed: false,
            status: 409,
            code: 'CHAT_LOCKED_PENDING_BOOKING',
            message: 'Order chat opens once a provider accepts this booking.',
        };
    }

    if (ENDED_ORDER_CHAT_STATUSES.has(booking.status)) {
        return {
            allowed: false,
            status: 403,
            code: 'CHAT_HIDDEN_AFTER_SERVICE_END',
            hidden: true,
            message: 'This conversation is hidden because the service has ended.',
        };
    }

    if (!ACTIVE_ORDER_CHAT_STATUSES.has(booking.status)) {
        return {
            allowed: false,
            status: 403,
            code: 'CHAT_UNAVAILABLE',
            message: 'Order chat is not active for this booking.',
        };
    }

    return { allowed: true, isAdminView: false };
};

const formatParty = (person) => {
    if (!person) return null;
    return {
        _id: getIdString(person),
        name: person.fullName || person.name || 'SkillNear User',
        avatar: person.profileImage || person.avatar || '',
    };
};

const formatMessage = (msg) => ({
    _id: String(msg._id),
    bookingId: String(msg.bookingId),
    senderId: getIdString(msg.senderId),
    senderRole: msg.senderRole,
    senderName:
        (msg.senderId && typeof msg.senderId === 'object'
            ? msg.senderId.fullName || msg.senderId.name
            : '') || (msg.senderRole === 'provider' ? 'Provider' : 'Customer'),
    senderAvatar:
        (msg.senderId && typeof msg.senderId === 'object'
            ? msg.senderId.profileImage || msg.senderId.avatar
            : '') || '',
    text: msg.text,
    createdAt: msg.createdAt,
});

// @desc    Public check whether chat service is available
// @route   GET /api/chat/status
// @access  Public
export const getChatStatus = (req, res) => {
    res.json({
        configured: true,
        streamConfigured: isStreamConfigured(),
        mode: 'order_db_socket',
        channelType: BOOKING_CHANNEL_TYPE,
    });
};

// @desc    Mint a short-lived Stream Chat token strictly for the authenticated user (legacy Stream support)
// @route   POST /api/chat/token
// @access  Private
export const createChatToken = async (req, res) => {
    try {
        if (!isStreamConfigured()) {
            return res.status(503).json({
                code: 'STREAM_NOT_CONFIGURED',
                message: 'Stream Chat is not configured on the server.',
            });
        }

        const userId = getIdString(req.user._id);
        const syncedUser = await syncStreamUser(req.user);
        const { token, expiresAt, apiKey } = generateStreamUserToken(userId);

        res.json({ apiKey, token, expiresAt, user: syncedUser });
    } catch (error) {
        res.status(error.statusCode || 500).json({
            message: error.message || 'Could not initialize chat session.',
        });
    }
};

// @desc    List ONLY currently active order conversations for customer/provider (hides ended orders)
// @route   GET /api/chat/channels
// @access  Private
export const getMyChatChannels = async (req, res) => {
    try {
        const userId = getIdString(req.user._id);
        const bookings = await Booking.find({
            $or: [{ user: userId }, { provider: userId }],
            status: { $in: [...ACTIVE_ORDER_CHAT_STATUSES] },
        })
            .populate('user', 'name fullName avatar profileImage')
            .populate('provider', 'name fullName avatar profileImage')
            .populate({
                path: 'service',
                select: 'title category categoryId',
                populate: { path: 'categoryId', select: 'name slug image' },
            })
            .sort({ updatedAt: -1 });

        const channels = bookings.map((booking) => {
            const isCustomer = getIdString(booking.user) === userId;
            const catName = booking.service?.categoryId?.name || booking.service?.category || '';
            return {
                bookingId: String(booking._id),
                reference: buildBookingReference(booking._id),
                status: booking.status,
                readOnly: false,
                serviceTitle: catName || booking.service?.title || 'Order chat',
                otherParty: formatParty(isCustomer ? booking.provider : booking.user),
                updatedAt: booking.updatedAt,
            };
        });

        res.json({ configured: true, channels });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Get active 1-to-1 order messages strictly for booking customer & assigned provider
// @route   GET /api/chat/bookings/:bookingId/messages
// @access  Private (Customer or Assigned Provider only; hidden after service end)
export const getBookingMessages = async (req, res) => {
    try {
        const { bookingId } = req.params;
        if (!/^[a-f0-9]{24}$/i.test(String(bookingId || ''))) {
            return res.status(400).json({ message: 'Invalid booking ID.' });
        }

        const booking = await Booking.findById(bookingId)
            .populate('user', 'name fullName avatar profileImage')
            .populate('provider', 'name fullName avatar profileImage')
            .populate({
                path: 'service',
                select: 'title category categoryId',
                populate: { path: 'categoryId', select: 'name slug image' },
            });

        const access = evaluateOrderChatAccess(booking, req.user._id, 'customer');
        if (!access.allowed) {
            return res.status(access.status).json({
                code: access.code,
                hidden: Boolean(access.hidden),
                message: access.message,
                bookingStatus: booking?.status || null,
            });
        }

        const messages = await BookingMessage.find({ bookingId: booking._id })
            .populate('senderId', 'name fullName avatar profileImage')
            .sort({ createdAt: 1 })
            .limit(500)
            .lean();

        const userId = getIdString(req.user._id);
        const isCustomer = getIdString(booking.user) === userId;
        const catName = booking.service?.categoryId?.name || booking.service?.category || '';

        return res.json({
            booking: {
                _id: String(booking._id),
                reference: buildBookingReference(booking._id),
                status: booking.status,
                categoryName: catName || booking.service?.title || 'Order',
                myRole: isCustomer ? 'customer' : 'provider',
            },
            otherParty: formatParty(isCustomer ? booking.provider : booking.user),
            messages: messages.map(formatMessage),
        });
    } catch (error) {
        return res.status(500).json({ message: 'Unable to load order chat.' });
    }
};

// @desc    Send a message strictly between booking customer & assigned provider (persisted in MongoDB)
// @route   POST /api/chat/bookings/:bookingId/messages
// @access  Private (Customer or Assigned Provider only; blocked after service end)
export const sendBookingMessage = async (req, res) => {
    try {
        const { bookingId } = req.params;
        if (!/^[a-f0-9]{24}$/i.test(String(bookingId || ''))) {
            return res.status(400).json({ message: 'Invalid booking ID.' });
        }

        const text = String(req.body?.text || '').trim();
        if (!text) {
            return res.status(400).json({ message: 'Message cannot be empty.' });
        }
        if (text.length > FIELD_LIMITS.CHAT_MESSAGE_MAX) {
            return res.status(400).json({
                message: `Message must be at most ${FIELD_LIMITS.CHAT_MESSAGE_MAX} characters.`,
            });
        }

        const booking = await Booking.findById(bookingId)
            .populate('user', 'name fullName avatar profileImage')
            .populate('provider', 'name fullName avatar profileImage');

        const access = evaluateOrderChatAccess(booking, req.user._id, 'customer');
        if (!access.allowed) {
            return res.status(access.status).json({
                code: access.code,
                hidden: Boolean(access.hidden),
                message: access.message,
                bookingStatus: booking?.status || null,
            });
        }

        const userId = getIdString(req.user._id);
        const customerId = getIdString(booking.user);
        const providerId = getIdString(booking.provider);
        const senderRole = userId === customerId ? 'customer' : 'provider';

        const created = await BookingMessage.create({
            bookingId: booking._id,
            senderId: req.user._id,
            senderRole,
            text,
        });

        const populated = await BookingMessage.findById(created._id)
            .populate('senderId', 'name fullName avatar profileImage')
            .lean();
        const payload = formatMessage(populated);

        // Sync ONLY the booking's customer and assigned provider — never any other user
        if (req.io) {
            req.io.to(customerId).emit('orderChatMessage', payload);
            req.io.to(providerId).emit('orderChatMessage', payload);
        }

        // Route push notification strictly to the opposite participant's matching app
        const recipientId = senderRole === 'customer' ? providerId : customerId;
        const recipientAppType = senderRole === 'customer' ? 'PROVIDER' : 'CUSTOMER';
        const deepLink =
            recipientAppType === 'PROVIDER'
                ? `/provider-app/messages?booking=${booking._id}`
                : `/chat?booking=${booking._id}`;
        await dispatchNotification({
            io: req.io,
            recipientId,
            senderId: req.user._id,
            appType: recipientAppType,
            type: 'new_message',
            title: senderRole === 'customer' ? 'New customer message' : 'New provider message',
            message: 'You received a new message about your active booking.',
            pushTitle: senderRole === 'customer' ? 'New customer message' : 'New provider message',
            pushBody: 'Open SkillNear to read and reply.',
            link: deepLink,
            tag: `chat-${booking._id}`,
            eventId: `chat-msg-${created._id}`,
            relatedEntityId: String(booking._id),
            relatedEntityType: 'booking',
        });

        return res.status(201).json({ message: payload });
    } catch (error) {
        return res.status(500).json({ message: 'Unable to send message.' });
    }
};

// @desc    Admin-only full message history (includes chats hidden after service end)
// @route   GET /api/chat/admin/bookings/:bookingId/messages
// @access  Private/Admin
export const getAdminBookingMessages = async (req, res) => {
    try {
        const { bookingId } = req.params;
        if (!/^[a-f0-9]{24}$/i.test(String(bookingId || ''))) {
            return res.status(400).json({ message: 'Invalid booking ID.' });
        }

        const booking = await Booking.findById(bookingId)
            .populate('user', 'name fullName email phone avatar profileImage')
            .populate('provider', 'name fullName email phone avatar profileImage')
            .populate({
                path: 'service',
                select: 'title category categoryId',
                populate: { path: 'categoryId', select: 'name slug image' },
            })
            .lean();

        if (!booking) {
            return res.status(404).json({ message: 'Booking not found.' });
        }

        const messages = await BookingMessage.find({ bookingId: booking._id })
            .populate('senderId', 'name fullName avatar profileImage')
            .sort({ createdAt: 1 })
            .lean();

        const catName = booking.service?.categoryId?.name || booking.service?.category || '';
        return res.json({
            booking: {
                _id: String(booking._id),
                reference: buildBookingReference(booking._id),
                status: booking.status,
                categoryName: catName || booking.service?.title || 'Order',
                hiddenFromParticipants: ENDED_ORDER_CHAT_STATUSES.has(booking.status),
            },
            customer: formatParty(booking.user),
            provider: formatParty(booking.provider),
            messages: messages.map(formatMessage),
        });
    } catch (error) {
        return res.status(500).json({ message: 'Unable to load admin booking chat.' });
    }
};

// @desc    Legacy Stream channel endpoint (strictly enforces participant & active-only rules)
// @route   GET /api/chat/bookings/:bookingId
// @access  Private
export const getBookingChatChannel = async (req, res) => {
    try {
        const { bookingId } = req.params;
        if (!/^[a-f0-9]{24}$/i.test(String(bookingId || ''))) {
            return res.status(400).json({ message: 'Invalid booking ID.' });
        }

        const booking = await Booking.findById(bookingId)
            .populate('user', 'name avatar')
            .populate('provider', 'name avatar')
            .populate('service', 'title category');

        const access = evaluateOrderChatAccess(booking, req.user._id, 'customer');
        if (!access.allowed) {
            return res.status(access.status).json({
                code: access.code,
                hidden: Boolean(access.hidden),
                message: access.message,
                bookingStatus: booking?.status || null,
            });
        }

        if (!isStreamConfigured()) {
            return res.status(503).json({
                code: 'STREAM_NOT_CONFIGURED',
                message: 'Stream Chat is not configured on the server.',
            });
        }

        const ensured = await ensureBookingChannel(booking, { bestEffort: false });
        if (!ensured) {
            return res.status(503).json({
                message: 'Booking chat channel could not be prepared. Please try again.',
            });
        }

        const isCustomer = getIdString(booking.user) === getIdString(req.user._id);
        res.json({
            channelType: ensured.channelType,
            channelId: ensured.channelId,
            cid: ensured.cid,
            readOnly: false,
            booking: {
                _id: String(booking._id),
                reference: buildBookingReference(booking._id),
                status: booking.status,
                serviceTitle: booking.service?.title || 'Service Booking',
                otherParty: formatParty(isCustomer ? booking.provider : booking.user),
            },
        });
    } catch (error) {
        res.status(500).json({ message: error.message || 'Failed to open booking chat.' });
    }
};

// @desc    Verified Stream webhook for real-time Web Push & unread sync (no DB message duplication)
// @route   POST /api/chat/webhooks/stream
// @access  Public (HMAC-SHA256 x-signature verified)
export const handleStreamWebhook = async (req, res) => {
    try {
        const signature = req.get('x-signature') || '';
        const rawBody = req.rawBody || '';
        if (!verifyStreamWebhookSignature(rawBody, signature)) {
            return res.status(401).json({
                success: false,
                code: 'INVALID_STREAM_SIGNATURE',
                message: 'Invalid webhook signature.',
            });
        }

        const event = req.body || {};
        const eventType = String(event.type || '');
        const channel = event.channel || {};
        const channelType = String(channel.type || event.channel_type || '');

        if (channelType && channelType !== BOOKING_CHANNEL_TYPE) {
            return res.json({ received: true, ignored: 'non_booking_channel' });
        }

        const bookingId = extractBookingIdFromStreamChannel(channel);
        if (!bookingId) {
            return res.json({ received: true, ignored: 'no_booking_id' });
        }

        if (eventType === 'message.read') {
            const readerId = getIdString(event.user?.id || event.user_id);
            if (req.io && readerId) {
                req.io.to(readerId).emit('chatRead', {
                    bookingId,
                    readerId,
                    lastReadAt: event.created_at || new Date().toISOString(),
                });
            }
            return res.json({ received: true, processed: 'message.read' });
        }

        if (eventType !== 'message.new') {
            return res.json({ received: true, ignored: eventType || 'unknown' });
        }

        const message = event.message || {};
        const messageId = String(message.id || '').trim();
        const senderId = getIdString(message.user?.id || event.user?.id);
        if (!messageId || !senderId) {
            return res.json({ received: true, ignored: 'missing_message_identity' });
        }

        const booking = await Booking.findById(bookingId)
            .select('_id user provider status')
            .lean();
        if (!booking || !ACTIVE_ORDER_CHAT_STATUSES.has(booking.status)) {
            return res.json({ received: true, ignored: 'booking_inactive' });
        }
        if (!isBookingParticipant(booking, senderId)) {
            return res.json({ received: true, ignored: 'unauthorized_sender' });
        }

        const customerId = getIdString(booking.user);
        const providerId = getIdString(booking.provider);
        const recipientId = senderId === customerId ? providerId : customerId;
        if (!recipientId || recipientId === senderId) {
            return res.json({ received: true, ignored: 'no_recipient' });
        }

        // Respect muted channels reported in Stream webhook member metadata
        const members = Array.isArray(event.members) ? event.members : Array.isArray(channel.members) ? channel.members : [];
        const recipientMember = members.find((m) => getIdString(m.user_id || m.user?.id) === recipientId);
        if (recipientMember?.muted === true || recipientMember?.notifications_muted === true) {
            return res.json({ received: true, ignored: 'channel_muted' });
        }

        const recipientAppType = senderId === customerId ? 'PROVIDER' : 'CUSTOMER';
        const isFromProvider = recipientAppType === 'CUSTOMER';
        const deepLink =
            recipientAppType === 'PROVIDER'
                ? `/provider-app/messages?booking=${bookingId}`
                : `/chat?booking=${bookingId}`;
        const safeTitle = isFromProvider
            ? 'New message from your service provider'
            : 'New message from your customer';
        const safeBody = 'Open SkillNear to read and reply.';
        const eventId = `stream-msg-${messageId}`;

        await dispatchNotification({
            io: req.io,
            recipientId,
            senderId,
            appType: recipientAppType,
            type: 'new_message',
            title: safeTitle,
            message: safeBody,
            pushTitle: safeTitle,
            pushBody: safeBody,
            link: deepLink,
            tag: `chat-${bookingId}`,
            eventId,
            relatedEntityId: bookingId,
            relatedEntityType: 'booking',
        });

        if (req.io) {
            req.io.to(recipientId).emit('chatNotification', {
                eventId,
                bookingId,
                messageId,
                senderId,
                appType: recipientAppType,
                title: safeTitle,
                link: deepLink,
                createdAt: message.created_at || event.created_at || new Date().toISOString(),
            });
        }

        return res.json({ received: true, processed: 'message.new', eventId });
    } catch (error) {
        console.error('[StreamWebhook] error:', error.message);
        return res.status(500).json({ received: false, message: 'Webhook error' });
    }
};
