import { Resend } from 'resend';

const SIMPLE_EMAIL_RE = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
const NAMED_EMAIL_RE = /^[^<>]+<\s*[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+\s*>$/;

let resendInstance = null;
let cachedApiKey = '';

const extractAddress = (value = '') => {
    const trimmed = String(value || '').trim();
    const match = trimmed.match(/<([^>]+)>/);
    return match ? match[1].trim() : trimmed;
};

export const isValidEmailAddress = (value) => {
    const addr = extractAddress(value);
    return SIMPLE_EMAIL_RE.test(addr);
};

export const isValidFromHeader = (value) => {
    const trimmed = String(value || '').trim();
    if (!trimmed) return false;
    if (/YOUR_VERIFIED_DOMAIN|your_verified_domain|example\.com/i.test(trimmed)) return false;
    return SIMPLE_EMAIL_RE.test(trimmed) || NAMED_EMAIL_RE.test(trimmed);
};

/**
 * Reuses the existing backend ADMIN_EMAIL configuration strictly as the
 * recipient for admin notifications (never hardcoded, never assumed as sender).
 */
export const getAdminEmail = () => {
    const raw = String(process.env.ADMIN_EMAIL || '').trim();
    return isValidEmailAddress(raw) ? raw : '';
};

export const getResendFrom = () => {
    const raw = String(process.env.RESEND_FROM || '').trim();
    return isValidFromHeader(raw) ? raw : '';
};

export const isEmailConfigured = () => {
    const apiKey = String(process.env.RESEND_API_KEY || '').trim();
    return Boolean(apiKey && getResendFrom());
};

const getResendClient = () => {
    const apiKey = String(process.env.RESEND_API_KEY || '').trim();
    if (!apiKey) return null;
    if (!resendInstance || cachedApiKey !== apiKey) {
        resendInstance = new Resend(apiKey);
        cachedApiKey = apiKey;
    }
    return resendInstance;
};

const normalizeRecipients = (to) => {
    const list = Array.isArray(to) ? to : [to];
    return list
        .map((item) => String(item || '').trim())
        .filter((item) => isValidEmailAddress(item));
};

export const validateEmailPayload = ({ to, subject, htmlContent, html, text }) => {
    const recipients = normalizeRecipients(to);
    if (recipients.length === 0) {
        return { valid: false, code: 'INVALID_RECIPIENT', error: 'A valid recipient email address is required.' };
    }
    const cleanSubject = String(subject || '').trim();
    if (!cleanSubject) {
        return { valid: false, code: 'MISSING_SUBJECT', error: 'Email subject is required.' };
    }
    const bodyHtml = html ?? htmlContent;
    const hasHtml = typeof bodyHtml === 'string' && bodyHtml.trim().length > 0;
    const hasText = typeof text === 'string' && text.trim().length > 0;
    if (!hasHtml && !hasText) {
        return { valid: false, code: 'MISSING_BODY', error: 'Email HTML or text content is required.' };
    }
    return {
        valid: true,
        recipients,
        subject: cleanSubject,
        html: hasHtml ? bodyHtml : undefined,
        text: hasText ? text : undefined,
    };
};

/**
 * Centralized Resend email sender used by all SkillNear backend email flows.
 * Returns { accepted: true, id } when Resend accepts the request (not a delivery guarantee)
 * or { accepted: false, code, error } on validation/config/API failures.
 * Never logs secrets, OTPs, or email body contents.
 */
export const sendEmail = async ({
    to,
    subject,
    htmlContent,
    html,
    text,
    replyTo,
    idempotencyKey,
    _client,
} = {}) => {
    const validation = validateEmailPayload({ to, subject, htmlContent, html, text });
    if (!validation.valid) {
        console.error(`[Email] Rejected before send (${validation.code}).`);
        return { accepted: false, code: validation.code, error: validation.error };
    }

    const from = getResendFrom();
    const apiKey = String(process.env.RESEND_API_KEY || '').trim();
    if (!_client && !apiKey) {
        console.error('[Email] RESEND_API_KEY is not configured.');
        return {
            accepted: false,
            code: 'EMAIL_NOT_CONFIGURED',
            error: 'Email service is not configured on the server.',
        };
    }
    if (!from) {
        console.error('[Email] RESEND_FROM is missing or not set to a verified sender domain.');
        return {
            accepted: false,
            code: 'INVALID_SENDER',
            error: 'Email sender address (RESEND_FROM) must be set to a Resend-verified domain.',
        };
    }

    const payload = {
        from,
        to: validation.recipients,
        subject: validation.subject,
    };
    if (validation.html) payload.html = validation.html;
    if (validation.text) payload.text = validation.text;
    if (replyTo && isValidEmailAddress(replyTo)) {
        payload.replyTo = String(replyTo).trim();
    }

    const requestOptions =
        typeof idempotencyKey === 'string' && idempotencyKey.trim().length > 0
            ? { idempotencyKey: idempotencyKey.trim().slice(0, 256) }
            : undefined;

    try {
        const client = _client || getResendClient();
        const response = await client.emails.send(payload, requestOptions);

        if (response?.error) {
            const errName = response.error.name || 'RESEND_API_ERROR';
            const errMessage = response.error.message || 'Email provider rejected the request.';
            console.error(`[Email] Resend API error (${errName}): ${errMessage}`);
            return {
                accepted: false,
                code: errName,
                error: errMessage,
            };
        }

        const messageId = response?.data?.id || null;
        if (!messageId) {
            console.error('[Email] Resend returned an unexpected empty response.');
            return {
                accepted: false,
                code: 'EMPTY_RESPONSE',
                error: 'Email provider did not return a message ID.',
            };
        }

        console.log(`[Email] Send request accepted by Resend (id=${messageId}).`);
        return { accepted: true, id: messageId };
    } catch (error) {
        const message = error?.message || 'Unexpected email service error.';
        console.error(`[Email] Send request failed: ${message}`);
        return {
            accepted: false,
            code: 'EMAIL_SEND_FAILED',
            error: message,
        };
    }
};

/**
 * Sends an admin notification using ADMIN_EMAIL strictly as the recipient.
 */
export const sendAdminAlert = async ({
    subject,
    htmlContent,
    html,
    text,
    replyTo,
    idempotencyKey,
    _client,
} = {}) => {
    const adminEmail = getAdminEmail();
    if (!adminEmail) {
        console.error('[Email] ADMIN_EMAIL is not configured for admin alerts.');
        return {
            accepted: false,
            code: 'ADMIN_EMAIL_NOT_CONFIGURED',
            error: 'ADMIN_EMAIL is not configured on the server.',
        };
    }
    return sendEmail({
        to: adminEmail,
        subject,
        htmlContent,
        html,
        text,
        replyTo,
        idempotencyKey,
        _client,
    });
};

export default sendEmail;
