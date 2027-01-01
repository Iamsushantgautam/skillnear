import crypto from 'node:crypto';
import Booking from '../models/Booking.js';
import SupportThread from '../models/SupportThread.js';
import SupportMessage from '../models/SupportMessage.js';
import { dispatchNotification } from '../services/pushNotificationService.js';
import { resolveSupportIssue, SUPPORT_MESSAGE_MAX_LENGTH } from '../utils/supportIssues.js';
import { isValidObjectId } from '../utils/security.js';

export const ADMIN_SUPPORT_ROOM = 'admin:support';

// In-process SSE subscribers for the Admin Help Center (zero extra deps, matches MatchingMonitor)
const adminSseClients = new Set();

const broadcastAdminSse = (eventName, payload) => {
    const chunk = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const res of adminSseClients) {
        try {
            res.write(chunk);
        } catch {
            adminSseClients.delete(res);
        }
    }
};

export const generateTicketNumber = () =>
    `SUP-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

const getIdStr = (val) => {
    if (!val) return '';
    if (typeof val === 'string') return val;
    if (val._id) return String(val._id);
    return String(val);
};

/**
 * Pure access guard for booking-specific customer support chat.
 * Strictly private between the booking owner (booking.user) and authorized admins.
 * Providers (including the assigned provider) and other customers are ALWAYS denied.
 */
export const evaluateSupportAccess = (booking, userId, userRole = 'user') => {
    if (!booking) {
        return { allowed: false, status: 404, code: 'BOOKING_NOT_FOUND', message: 'Booking not found.' };
    }
    const viewerId = getIdStr(userId);
    const ownerId = getIdStr(booking.user);
    if (userRole === 'admin') {
        return { allowed: true, isAdmin: true, isOwner: ownerId === viewerId };
    }
    if (!viewerId || !ownerId || viewerId !== ownerId) {
        return {
            allowed: false,
            status: 403,
            code: 'SUPPORT_FORBIDDEN',
            message: 'Support chat for this booking is private to the booking owner and SkillNear support.',
        };
    }
    return { allowed: true, isAdmin: false, isOwner: true };
};

export const evaluateTicketAccess = (thread, userId, userRole = 'user') => {
    if (!thread) {
        return { allowed: false, status: 404, code: 'TICKET_NOT_FOUND', message: 'Support ticket not found.' };
    }
    const viewerId = getIdStr(userId);
    const ownerId = getIdStr(thread.customerId);
    if (userRole === 'admin') {
        return { allowed: true, isAdmin: true, isOwner: ownerId === viewerId };
    }
    if (!viewerId || !ownerId || viewerId !== ownerId) {
        return {
            allowed: false,
            status: 403,
            code: 'SUPPORT_FORBIDDEN',
            message: 'This support ticket is private to the ticket owner and SkillNear support.',
        };
    }
    return { allowed: true, isAdmin: false, isOwner: true };
};

// Safe booking reference summary — NEVER exposes OTPs, payment secrets, or provider-internal billingSnapshot
const formatBookingSummary = (booking) => {
    if (!booking) return null;
    const catName =
        (booking.service?.categoryId && typeof booking.service.categoryId === 'object'
            ? booking.service.categoryId.name
            : '') ||
        booking.service?.category ||
        booking.serviceTitleSnapshot ||
        booking.service?.title ||
        'Service booking';
    return {
        _id: String(booking._id),
        serviceOrderId: String(booking.serviceOrderId || ''),
        categoryName: catName,
        status: String(booking.status || 'pending'),
        date: booking.date || booking.createdAt || null,
        timeSlot: String(booking.timeSlot || ''),
        totalPricePaise: Number.isFinite(Number(booking.totalPricePaise))
            ? Number(booking.totalPricePaise)
            : Math.round(Number(booking.totalPrice || 0) * 100),
        paymentStatus: String(booking.paymentStatus || 'pending').toLowerCase(),
        currency: booking.currency || 'INR',
    };
};

const formatSupportMessage = (msg) => ({
    _id: String(msg._id),
    threadId: String(msg.threadId),
    bookingId: msg.bookingId ? String(msg.bookingId) : null,
    senderId: getIdStr(msg.senderId),
    senderRole: msg.senderRole,
    senderName:
        msg.senderRole === 'admin'
            ? 'SkillNear Support'
            : (msg.senderId && typeof msg.senderId === 'object'
                  ? msg.senderId.fullName || msg.senderId.name
                  : '') || 'Customer',
    text: msg.text,
    createdAt: msg.createdAt,
});

const formatSupportThread = (thread, { includeCustomer = false } = {}) => {
    if (!thread) return null;
    const bookingObj =
        thread.bookingId && typeof thread.bookingId === 'object' ? thread.bookingId : null;
    const customerObj =
        thread.customerId && typeof thread.customerId === 'object' ? thread.customerId : null;
    const result = {
        _id: String(thread._id),
        ticketNumber: String(thread.ticketNumber || `SUP-${String(thread._id).slice(-6).toUpperCase()}`),
        bookingId: bookingObj ? String(bookingObj._id) : thread.bookingId ? getIdStr(thread.bookingId) : null,
        customerId: customerObj ? String(customerObj._id) : getIdStr(thread.customerId),
        subject: String(thread.subject || ''),
        issueCode: String(thread.issueCode || ''),
        issueLabel: String(thread.issueLabel || ''),
        status: thread.status === 'resolved' ? 'resolved' : 'open',
        lastMessageText: String(thread.lastMessageText || ''),
        lastMessageSenderRole: String(thread.lastMessageSenderRole || ''),
        lastMessageAt: thread.lastMessageAt || thread.updatedAt || thread.createdAt || null,
        unreadForAdmin: Math.max(0, Number(thread.unreadForAdmin || 0)),
        unreadForCustomer: Math.max(0, Number(thread.unreadForCustomer || 0)),
        resolvedAt: thread.resolvedAt || null,
        createdAt: thread.createdAt || null,
        updatedAt: thread.updatedAt || null,
        booking: bookingObj ? formatBookingSummary(bookingObj) : null,
    };
    if (includeCustomer) {
        result.customer = customerObj
            ? {
                  _id: String(customerObj._id),
                  name: customerObj.fullName || customerObj.name || 'Customer',
                  email: customerObj.email || '',
                  phone: customerObj.phone || '',
                  avatar: customerObj.profileImage || customerObj.avatar || '',
              }
            : null;
    }
    return result;
};

const BOOKING_REF_POPULATE = {
    path: 'service',
    select: 'title category categoryId',
    populate: { path: 'categoryId', select: 'name slug image' },
};

const THREAD_POPULATE_BOOKING = {
    path: 'bookingId',
    select: 'serviceOrderId service serviceTitleSnapshot status date timeSlot totalPrice totalPricePaise paymentStatus currency',
    populate: BOOKING_REF_POPULATE,
};

const loadUnreadSummary = async () => {
    const agg = await SupportThread.aggregate([
        { $match: { unreadForAdmin: { $gt: 0 } } },
        {
            $group: {
                _id: null,
                unreadThreads: { $sum: 1 },
                unreadMessages: { $sum: '$unreadForAdmin' },
            },
        },
    ]);
    return {
        unreadThreads: Number(agg?.[0]?.unreadThreads || 0),
        unreadMessages: Number(agg?.[0]?.unreadMessages || 0),
    };
};

const appendCustomerMessageToThread = async ({
    io,
    threadId,
    bookingId,
    customerId,
    text,
    pickedIssue = null,
    subject = '',
}) => {
    const now = new Date();
    const setFields = {
        status: 'open',
        resolvedAt: null,
        resolvedBy: null,
        lastMessageText: text,
        lastMessageSenderRole: 'customer',
        lastMessageAt: now,
    };
    if (pickedIssue) {
        setFields.issueCode = pickedIssue.code;
        setFields.issueLabel = pickedIssue.label;
    }
    if (subject) {
        setFields.subject = subject;
    }

    await SupportThread.updateOne(
        { _id: threadId },
        {
            $set: setFields,
            $inc: { unreadForAdmin: 1 },
        }
    );

    const createdMsg = await SupportMessage.create({
        threadId,
        bookingId: bookingId || null,
        senderId: customerId,
        senderRole: 'customer',
        text,
    });

    const [populatedMsg, threadDoc] = await Promise.all([
        SupportMessage.findById(createdMsg._id).populate('senderId', 'name fullName').lean(),
        SupportThread.findById(threadId)
            .populate('customerId', 'name fullName email phone avatar profileImage')
            .populate(THREAD_POPULATE_BOOKING)
            .lean(),
    ]);

    const formattedMsg = formatSupportMessage(populatedMsg);
    const customerThreadPayload = formatSupportThread(threadDoc);
    const adminThreadPayload = formatSupportThread(threadDoc, { includeCustomer: true });

    if (io) {
        io.to(String(customerId)).emit('supportMessage', formattedMsg);
        io.to(String(customerId)).emit('supportThreadUpdated', customerThreadPayload);
    }
    broadcastAdminSse('supportMessage', formattedMsg);
    broadcastAdminSse('supportThreadUpdated', adminThreadPayload);
    loadUnreadSummary()
        .then((summary) => broadcastAdminSse('supportUnread', summary))
        .catch(() => {});

    return { thread: customerThreadPayload, message: formattedMsg };
};

// ── Customer Endpoints (/api/support/...) ──

export const getMySupportThreads = async (req, res) => {
    try {
        const threads = await SupportThread.find({ customerId: req.user._id })
            .populate(THREAD_POPULATE_BOOKING)
            .sort({ lastMessageAt: -1, updatedAt: -1 })
            .lean();

        return res.json({
            threads: threads.map((t) => formatSupportThread(t)),
        });
    } catch {
        return res.status(500).json({ message: 'Unable to load support conversations.' });
    }
};

export const createSupportTicket = async (req, res) => {
    try {
        const pickedIssue = resolveSupportIssue(req.body?.issueCode);
        if (!pickedIssue) {
            return res.status(400).json({
                code: 'ISSUE_REQUIRED',
                message: 'Please select an issue category.',
            });
        }

        const subject = String(req.body?.subject || '').trim();
        if (subject.length < 3 || subject.length > 120) {
            return res.status(400).json({
                code: 'SUBJECT_INVALID',
                message: 'Subject must be between 3 and 120 characters.',
            });
        }

        const description = String(req.body?.description || req.body?.text || '').trim();
        if (description.length < 3) {
            return res.status(400).json({
                code: 'DESCRIPTION_REQUIRED',
                message: 'Please describe your issue (at least 3 characters).',
            });
        }
        if (description.length > SUPPORT_MESSAGE_MAX_LENGTH) {
            return res.status(400).json({
                code: 'DESCRIPTION_TOO_LONG',
                message: `Description must be ${SUPPORT_MESSAGE_MAX_LENGTH} characters or fewer.`,
            });
        }

        const customerId = String(req.user._id);
        const clientRequestId = String(req.body?.clientRequestId || '').trim().slice(0, 120);

        // Idempotency guard against rapid clicks / network retries
        if (clientRequestId) {
            const existingByReq = await SupportThread.findOne({ customerId, clientRequestId })
                .populate(THREAD_POPULATE_BOOKING)
                .lean();
            if (existingByReq) {
                const existingMsgs = await SupportMessage.find({ threadId: existingByReq._id })
                    .populate('senderId', 'name fullName')
                    .sort({ createdAt: 1 })
                    .lean();
                return res.json({
                    thread: formatSupportThread(existingByReq),
                    message: existingMsgs[existingMsgs.length - 1]
                        ? formatSupportMessage(existingMsgs[existingMsgs.length - 1])
                        : null,
                    reused: true,
                });
            }
        }

        let linkedBooking = null;
        const rawBookingId = String(req.body?.bookingId || '').trim();
        if (rawBookingId) {
            if (!isValidObjectId(rawBookingId)) {
                return res.status(400).json({ code: 'INVALID_BOOKING_ID', message: 'Invalid booking selected.' });
            }
            linkedBooking = await Booking.findById(rawBookingId)
                .select('user serviceOrderId service serviceTitleSnapshot status date timeSlot totalPrice totalPricePaise paymentStatus currency')
                .populate(BOOKING_REF_POPULATE)
                .lean();
            const access = evaluateSupportAccess(linkedBooking, req.user._id, 'customer');
            if (!access.allowed || !access.isOwner) {
                return res.status(access.status === 404 ? 404 : 403).json({
                    code: access.code,
                    message: access.message,
                });
            }
        }

        // If linked to a booking and a thread already exists, reuse & append rather than duplicating
        if (linkedBooking) {
            const existingThread = await SupportThread.findOne({
                bookingId: linkedBooking._id,
                customerId,
            }).lean();
            if (existingThread) {
                const result = await appendCustomerMessageToThread({
                    io: req.io,
                    threadId: existingThread._id,
                    bookingId: linkedBooking._id,
                    customerId: req.user._id,
                    text: description,
                    pickedIssue,
                    subject: existingThread.subject || subject,
                });
                return res.status(200).json({ ...result, reused: true });
            }
        }

        const now = new Date();
        const createdThread = await SupportThread.create({
            ticketNumber: generateTicketNumber(),
            bookingId: linkedBooking ? linkedBooking._id : null,
            customerId: req.user._id,
            clientRequestId,
            subject,
            issueCode: pickedIssue.code,
            issueLabel: pickedIssue.label,
            status: 'open',
            lastMessageText: description,
            lastMessageSenderRole: 'customer',
            lastMessageAt: now,
            unreadForAdmin: 1,
            unreadForCustomer: 0,
        });

        const createdMsg = await SupportMessage.create({
            threadId: createdThread._id,
            bookingId: linkedBooking ? linkedBooking._id : null,
            senderId: req.user._id,
            senderRole: 'customer',
            text: description,
        });

        const [populatedMsg, threadDoc] = await Promise.all([
            SupportMessage.findById(createdMsg._id).populate('senderId', 'name fullName').lean(),
            SupportThread.findById(createdThread._id)
                .populate('customerId', 'name fullName email phone avatar profileImage')
                .populate(THREAD_POPULATE_BOOKING)
                .lean(),
        ]);

        const formattedMsg = formatSupportMessage(populatedMsg);
        const customerPayload = formatSupportThread(threadDoc);
        const adminPayload = formatSupportThread(threadDoc, { includeCustomer: true });

        if (req.io) {
            req.io.to(customerId).emit('supportMessage', formattedMsg);
            req.io.to(customerId).emit('supportThreadUpdated', customerPayload);
        }
        broadcastAdminSse('supportMessage', formattedMsg);
        broadcastAdminSse('supportThreadUpdated', adminPayload);
        loadUnreadSummary()
            .then((summary) => broadcastAdminSse('supportUnread', summary))
            .catch(() => {});

        return res.status(201).json({
            thread: customerPayload,
            message: formattedMsg,
            reused: false,
        });
    } catch (error) {
        if (error?.code === 11000) {
            return res.status(409).json({
                code: 'DUPLICATE_TICKET',
                message: 'A ticket for this request is already being created. Please refresh.',
            });
        }
        return res.status(500).json({ message: 'Unable to create support ticket.' });
    }
};

export const getCustomerSupportThreadById = async (req, res) => {
    try {
        const { threadId } = req.params;
        if (!isValidObjectId(threadId)) {
            return res.status(400).json({ message: 'Invalid ticket ID.' });
        }

        const thread = await SupportThread.findById(threadId)
            .populate(THREAD_POPULATE_BOOKING)
            .lean();

        const access = evaluateTicketAccess(thread, req.user._id, req.user.role);
        if (!access.allowed) {
            return res.status(access.status).json({ code: access.code, message: access.message });
        }

        const messages = await SupportMessage.find({ threadId: thread._id })
            .populate('senderId', 'name fullName')
            .sort({ createdAt: 1 })
            .lean();

        if (access.isOwner && Number(thread.unreadForCustomer || 0) > 0) {
            await SupportThread.updateOne(
                { _id: thread._id },
                { $set: { unreadForCustomer: 0 } }
            );
            thread.unreadForCustomer = 0;
        }

        const formatted = formatSupportThread(thread);
        return res.json({
            booking: formatted.booking || null,
            thread: formatted,
            messages: messages.map(formatSupportMessage),
        });
    } catch {
        return res.status(500).json({ message: 'Unable to load support ticket.' });
    }
};

export const sendCustomerSupportThreadMessage = async (req, res) => {
    try {
        const { threadId } = req.params;
        if (!isValidObjectId(threadId)) {
            return res.status(400).json({ message: 'Invalid ticket ID.' });
        }

        const rawText = String(req.body?.text || '').trim();
        if (!rawText) {
            return res.status(400).json({ code: 'MESSAGE_REQUIRED', message: 'Please enter a message.' });
        }
        if (rawText.length > SUPPORT_MESSAGE_MAX_LENGTH) {
            return res.status(400).json({
                code: 'MESSAGE_TOO_LONG',
                message: `Message must be ${SUPPORT_MESSAGE_MAX_LENGTH} characters or fewer.`,
            });
        }

        const thread = await SupportThread.findById(threadId).lean();
        const access = evaluateTicketAccess(thread, req.user._id, 'customer');
        if (!access.allowed || !access.isOwner) {
            return res.status(access.status === 404 ? 404 : 403).json({
                code: access.code,
                message: access.message,
            });
        }

        const pickedIssue = resolveSupportIssue(req.body?.issueCode);
        const result = await appendCustomerMessageToThread({
            io: req.io,
            threadId: thread._id,
            bookingId: thread.bookingId || null,
            customerId: req.user._id,
            text: rawText,
            pickedIssue,
        });

        return res.status(201).json(result);
    } catch {
        return res.status(500).json({ message: 'Unable to send support message.' });
    }
};

export const getCustomerBookingSupport = async (req, res) => {
    try {
        const { bookingId } = req.params;
        if (!isValidObjectId(bookingId)) {
            return res.status(400).json({ message: 'Invalid booking ID.' });
        }

        const booking = await Booking.findById(bookingId)
            .select('user serviceOrderId service serviceTitleSnapshot status date timeSlot totalPrice totalPricePaise paymentStatus currency')
            .populate(BOOKING_REF_POPULATE)
            .lean();

        const access = evaluateSupportAccess(booking, req.user._id, req.user.role);
        if (!access.allowed) {
            return res.status(access.status).json({ code: access.code, message: access.message });
        }

        const customerId = getIdStr(booking.user);
        const thread = await SupportThread.findOne({ bookingId: booking._id, customerId }).lean();
        let messages = [];
        if (thread) {
            messages = await SupportMessage.find({ threadId: thread._id })
                .populate('senderId', 'name fullName')
                .sort({ createdAt: 1 })
                .lean();
            if (access.isOwner && Number(thread.unreadForCustomer || 0) > 0) {
                await SupportThread.updateOne(
                    { _id: thread._id },
                    { $set: { unreadForCustomer: 0 } }
                );
                thread.unreadForCustomer = 0;
            }
        }

        return res.json({
            booking: formatBookingSummary(booking),
            thread: thread ? formatSupportThread(thread) : null,
            messages: messages.map(formatSupportMessage),
        });
    } catch {
        return res.status(500).json({ message: 'Unable to load booking support chat.' });
    }
};

export const sendCustomerSupportMessage = async (req, res) => {
    try {
        const { bookingId } = req.params;
        if (!isValidObjectId(bookingId)) {
            return res.status(400).json({ message: 'Invalid booking ID.' });
        }

        const rawText = String(req.body?.text || '').trim();
        if (!rawText) {
            return res.status(400).json({ code: 'MESSAGE_REQUIRED', message: 'Please enter a message.' });
        }
        if (rawText.length > SUPPORT_MESSAGE_MAX_LENGTH) {
            return res.status(400).json({
                code: 'MESSAGE_TOO_LONG',
                message: `Message must be ${SUPPORT_MESSAGE_MAX_LENGTH} characters or fewer.`,
            });
        }

        const booking = await Booking.findById(bookingId)
            .select('user serviceOrderId service serviceTitleSnapshot status date timeSlot totalPrice totalPricePaise paymentStatus currency')
            .populate(BOOKING_REF_POPULATE)
            .lean();

        const access = evaluateSupportAccess(booking, req.user._id, 'customer');
        if (!access.allowed || !access.isOwner) {
            return res.status(403).json({
                code: 'SUPPORT_FORBIDDEN',
                message: 'Only the booking owner can send messages in this support thread.',
            });
        }

        const customerId = getIdStr(booking.user);
        const existingThread = await SupportThread.findOne({ bookingId: booking._id, customerId }).lean();
        const pickedIssue = resolveSupportIssue(req.body?.issueCode);

        if (!existingThread && !pickedIssue) {
            return res.status(400).json({
                code: 'ISSUE_REQUIRED',
                message: 'Please select an issue option before sending your message.',
            });
        }

        if (existingThread) {
            const result = await appendCustomerMessageToThread({
                io: req.io,
                threadId: existingThread._id,
                bookingId: booking._id,
                customerId: req.user._id,
                text: rawText,
                pickedIssue,
            });
            return res.status(201).json(result);
        }

        // Atomic single-thread upsert per (bookingId, customerId) — safe under rapid clicks / retries
        const now = new Date();
        const thread = await SupportThread.findOneAndUpdate(
            { bookingId: booking._id, customerId },
            {
                $set: {
                    status: 'open',
                    resolvedAt: null,
                    resolvedBy: null,
                    lastMessageText: rawText,
                    lastMessageSenderRole: 'customer',
                    lastMessageAt: now,
                    issueCode: pickedIssue.code,
                    issueLabel: pickedIssue.label,
                },
                $inc: { unreadForAdmin: 1 },
                $setOnInsert: {
                    ticketNumber: generateTicketNumber(),
                    bookingId: booking._id,
                    customerId,
                    subject: pickedIssue.label,
                    unreadForCustomer: 0,
                },
            },
            { upsert: true, new: true, setDefaultsOnInsert: true }
        );

        const createdMsg = await SupportMessage.create({
            threadId: thread._id,
            bookingId: booking._id,
            senderId: req.user._id,
            senderRole: 'customer',
            text: rawText,
        });

        const [populatedMsg, threadDoc] = await Promise.all([
            SupportMessage.findById(createdMsg._id).populate('senderId', 'name fullName').lean(),
            SupportThread.findById(thread._id)
                .populate('customerId', 'name fullName email phone avatar profileImage')
                .populate(THREAD_POPULATE_BOOKING)
                .lean(),
        ]);

        const formattedMsg = formatSupportMessage(populatedMsg);
        const customerThreadPayload = formatSupportThread(threadDoc);
        const adminThreadPayload = formatSupportThread(threadDoc, { includeCustomer: true });

        if (req.io) {
            req.io.to(customerId).emit('supportMessage', formattedMsg);
            req.io.to(customerId).emit('supportThreadUpdated', customerThreadPayload);
        }
        broadcastAdminSse('supportMessage', formattedMsg);
        broadcastAdminSse('supportThreadUpdated', adminThreadPayload);
        loadUnreadSummary()
            .then((summary) => broadcastAdminSse('supportUnread', summary))
            .catch(() => {});

        return res.status(201).json({
            thread: customerThreadPayload,
            message: formattedMsg,
        });
    } catch (error) {
        if (error?.code === 11000) {
            return res.status(409).json({
                code: 'THREAD_CONFLICT',
                message: 'Support thread is being initialized. Please retry sending.',
            });
        }
        return res.status(500).json({ message: 'Unable to send support message.' });
    }
};

// ── Admin Help Center Endpoints (/api/admin/support/...) ──

export const streamAdminSupport = (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();
    res.write(': connected\n\n');
    adminSseClients.add(res);

    const keepAlive = setInterval(() => {
        try {
            res.write(': ping\n\n');
        } catch {
            clearInterval(keepAlive);
            adminSseClients.delete(res);
        }
    }, 25000);

    req.on('close', () => {
        clearInterval(keepAlive);
        adminSseClients.delete(res);
    });
};

export const getAdminSupportUnreadCount = async (_req, res) => {
    try {
        const summary = await loadUnreadSummary();
        return res.json(summary);
    } catch {
        return res.status(500).json({ message: 'Unable to load support unread count.' });
    }
};

export const listAdminSupportThreads = async (req, res) => {
    try {
        const rawStatus = String(req.query.status || 'all').trim().toLowerCase();
        const filter = {};
        if (rawStatus === 'open' || rawStatus === 'resolved') {
            filter.status = rawStatus;
        }

        const threads = await SupportThread.find(filter)
            .populate('customerId', 'name fullName email phone avatar profileImage')
            .populate(THREAD_POPULATE_BOOKING)
            .sort({ lastMessageAt: -1, updatedAt: -1 })
            .lean();

        const search = String(req.query.search || '').trim().toLowerCase();
        const formatted = threads
            .map((t) => formatSupportThread(t, { includeCustomer: true }))
            .filter((t) => {
                if (!search) return true;
                const haystack = [
                    t.ticketNumber,
                    t.subject,
                    t.booking?.serviceOrderId,
                    t.booking?.categoryName,
                    t.customer?.name,
                    t.customer?.email,
                    t.issueLabel,
                    t.lastMessageText,
                ]
                    .filter(Boolean)
                    .join(' ')
                    .toLowerCase();
                return haystack.includes(search);
            });

        const unread = await loadUnreadSummary();
        return res.json({
            threads: formatted,
            unreadThreads: unread.unreadThreads,
            unreadMessages: unread.unreadMessages,
        });
    } catch {
        return res.status(500).json({ message: 'Unable to load support threads.' });
    }
};

export const getAdminSupportThread = async (req, res) => {
    try {
        const { threadId } = req.params;
        if (!isValidObjectId(threadId)) {
            return res.status(400).json({ message: 'Invalid thread ID.' });
        }

        const thread = await SupportThread.findById(threadId)
            .populate('customerId', 'name fullName email phone avatar profileImage')
            .populate(THREAD_POPULATE_BOOKING)
            .lean();

        if (!thread) {
            return res.status(404).json({ message: 'Support conversation not found.' });
        }

        if (Number(thread.unreadForAdmin || 0) > 0) {
            await SupportThread.updateOne(
                { _id: thread._id },
                { $set: { unreadForAdmin: 0 } }
            );
            thread.unreadForAdmin = 0;
            loadUnreadSummary()
                .then((summary) => broadcastAdminSse('supportUnread', summary))
                .catch(() => {});
        }

        const messages = await SupportMessage.find({ threadId: thread._id })
            .populate('senderId', 'name fullName')
            .sort({ createdAt: 1 })
            .lean();

        return res.json({
            thread: formatSupportThread(thread, { includeCustomer: true }),
            messages: messages.map(formatSupportMessage),
        });
    } catch {
        return res.status(500).json({ message: 'Unable to load support conversation.' });
    }
};

export const sendAdminSupportReply = async (req, res) => {
    try {
        const { threadId } = req.params;
        if (!isValidObjectId(threadId)) {
            return res.status(400).json({ message: 'Invalid thread ID.' });
        }

        const rawText = String(req.body?.text || '').trim();
        if (!rawText) {
            return res.status(400).json({ message: 'Please enter a reply message.' });
        }
        if (rawText.length > SUPPORT_MESSAGE_MAX_LENGTH) {
            return res.status(400).json({
                message: `Reply must be ${SUPPORT_MESSAGE_MAX_LENGTH} characters or fewer.`,
            });
        }

        const existing = await SupportThread.findById(threadId).lean();
        if (!existing) {
            return res.status(404).json({ message: 'Support conversation not found.' });
        }

        const now = new Date();
        const createdMsg = await SupportMessage.create({
            threadId: existing._id,
            bookingId: existing.bookingId || null,
            senderId: req.user._id,
            senderRole: 'admin',
            text: rawText,
        });

        await SupportThread.updateOne(
            { _id: existing._id },
            {
                $set: {
                    lastMessageText: rawText,
                    lastMessageSenderRole: 'admin',
                    lastMessageAt: now,
                    unreadForAdmin: 0,
                },
                $inc: { unreadForCustomer: 1 },
            }
        );

        const [populatedMsg, threadDoc] = await Promise.all([
            SupportMessage.findById(createdMsg._id).populate('senderId', 'name fullName').lean(),
            SupportThread.findById(existing._id)
                .populate('customerId', 'name fullName email phone avatar profileImage')
                .populate(THREAD_POPULATE_BOOKING)
                .lean(),
        ]);

        const formattedMsg = formatSupportMessage(populatedMsg);
        const customerId = getIdStr(existing.customerId);
        const customerThreadPayload = formatSupportThread(threadDoc);
        const adminThreadPayload = formatSupportThread(threadDoc, { includeCustomer: true });

        if (req.io && customerId) {
            req.io.to(customerId).emit('supportMessage', formattedMsg);
            req.io.to(customerId).emit('supportThreadUpdated', customerThreadPayload);
        }
        broadcastAdminSse('supportMessage', formattedMsg);
        broadcastAdminSse('supportThreadUpdated', adminThreadPayload);
        loadUnreadSummary()
            .then((summary) => broadcastAdminSse('supportUnread', summary))
            .catch(() => {});

        if (customerId) {
            const link = existing.bookingId
                ? `/account/support?booking=${existing.bookingId}`
                : `/account/support?ticket=${existing._id}`;
            await dispatchNotification({
                io: req.io,
                recipientId: customerId,
                senderId: req.user._id,
                appType: 'CUSTOMER',
                type: 'new_message',
                title: 'SkillNear Support replied',
                message: 'You have a new reply regarding your support ticket.',
                pushTitle: 'SkillNear Support replied',
                pushBody: 'Open SkillNear Help Center to read your reply.',
                link,
                tag: `support-${existing._id}`,
                eventId: `support-reply-${createdMsg._id}`,
                relatedEntityId: String(existing._id),
                relatedEntityType: 'support',
            });
        }

        return res.status(201).json({
            thread: adminThreadPayload,
            message: formattedMsg,
        });
    } catch {
        return res.status(500).json({ message: 'Unable to send reply.' });
    }
};

export const updateAdminSupportThreadStatus = async (req, res) => {
    try {
        const { threadId } = req.params;
        if (!isValidObjectId(threadId)) {
            return res.status(400).json({ message: 'Invalid thread ID.' });
        }

        const nextStatus = String(req.body?.status || '').trim().toLowerCase();
        if (!['open', 'resolved'].includes(nextStatus)) {
            return res.status(400).json({ message: 'Status must be open or resolved.' });
        }

        const now = new Date();
        const updated = await SupportThread.findByIdAndUpdate(
            threadId,
            {
                $set: {
                    status: nextStatus,
                    resolvedAt: nextStatus === 'resolved' ? now : null,
                    resolvedBy: nextStatus === 'resolved' ? req.user._id : null,
                },
            },
            { new: true }
        )
            .populate('customerId', 'name fullName email phone avatar profileImage')
            .populate(THREAD_POPULATE_BOOKING)
            .lean();

        if (!updated) {
            return res.status(404).json({ message: 'Support conversation not found.' });
        }

        const customerId = getIdStr(updated.customerId);
        const customerPayload = formatSupportThread(updated);
        const adminPayload = formatSupportThread(updated, { includeCustomer: true });

        if (req.io && customerId) {
            req.io.to(customerId).emit('supportThreadUpdated', customerPayload);
        }
        broadcastAdminSse('supportThreadUpdated', adminPayload);

        return res.json({ thread: adminPayload });
    } catch {
        return res.status(500).json({ message: 'Unable to update support thread status.' });
    }
};
