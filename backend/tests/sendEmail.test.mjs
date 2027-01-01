import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
    sendEmail,
    sendAdminAlert,
    getAdminEmail,
    getResendFrom,
    isEmailConfigured,
} from '../utils/sendEmail.js';

const withEnv = (vars, fn) => {
    const saved = {};
    for (const [k, v] of Object.entries(vars)) {
        saved[k] = process.env[k];
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
    }
    return Promise.resolve()
        .then(fn)
        .finally(() => {
            for (const [k, v] of Object.entries(saved)) {
                if (v === undefined) delete process.env[k];
                else process.env[k] = v;
            }
        });
};

describe('Resend centralized email service', () => {
    it('rejects missing RESEND_API_KEY and placeholder RESEND_FROM without falling back to ADMIN_EMAIL', async () => {
        await withEnv(
            {
                RESEND_API_KEY: undefined,
                RESEND_FROM: 'SkillNear <notifications@YOUR_VERIFIED_DOMAIN>',
                ADMIN_EMAIL: 'admin@skillnear.test',
            },
            async () => {
                assert.equal(getAdminEmail(), 'admin@skillnear.test');
                assert.equal(getResendFrom(), '');
                assert.equal(isEmailConfigured(), false);

                const res = await sendEmail({
                    to: 'user@skillnear.test',
                    subject: 'Test',
                    htmlContent: '<p>Hello</p>',
                });
                assert.equal(res.accepted, false);
                assert.equal(res.code, 'EMAIL_NOT_CONFIGURED');
            }
        );

        await withEnv(
            {
                RESEND_API_KEY: 're_test_mock_key',
                RESEND_FROM: 'SkillNear <notifications@YOUR_VERIFIED_DOMAIN>',
                ADMIN_EMAIL: 'admin@skillnear.test',
            },
            async () => {
                const res = await sendEmail({
                    to: 'user@skillnear.test',
                    subject: 'Test',
                    htmlContent: '<p>Hello</p>',
                    _client: { emails: { send: async () => ({ data: { id: 'msg_1' }, error: null }) } },
                });
                assert.equal(res.accepted, false);
                assert.equal(res.code, 'INVALID_SENDER');
            }
        );
    });

    it('sends OTP / notification emails with dynamic recipient and idempotency key', async () => {
        const captured = [];
        const mockClient = {
            emails: {
                send: async (payload, options) => {
                    captured.push({ payload, options });
                    return { data: { id: 'email_123' }, error: null };
                },
            },
        };

        await withEnv(
            {
                RESEND_API_KEY: 're_test_mock_key',
                RESEND_FROM: 'SkillNear <notifications@mail.skillnear.in>',
                ADMIN_EMAIL: 'admin@skillnear.test',
            },
            async () => {
                const res = await sendEmail({
                    to: 'customer@example.org',
                    subject: 'Password Reset OTP - SkillNear',
                    htmlContent: '<p>Code</p>',
                    idempotencyKey: 'otp-u1-12345',
                    _client: mockClient,
                });
                assert.deepEqual(res, { accepted: true, id: 'email_123' });
                assert.equal(captured[0].payload.from, 'SkillNear <notifications@mail.skillnear.in>');
                assert.deepEqual(captured[0].payload.to, ['customer@example.org']);
                assert.deepEqual(captured[0].options, { idempotencyKey: 'otp-u1-12345' });
            }
        );
    });

    it('reuses ADMIN_EMAIL strictly as recipient for admin alerts, never as sender', async () => {
        let sentPayload = null;
        const mockClient = {
            emails: {
                send: async (payload) => {
                    sentPayload = payload;
                    return { data: { id: 'alert_1' }, error: null };
                },
            },
        };

        await withEnv(
            {
                RESEND_API_KEY: 're_test_mock_key',
                RESEND_FROM: 'SkillNear <notifications@mail.skillnear.in>',
                ADMIN_EMAIL: 'ops-admin@skillnear.in',
            },
            async () => {
                const res = await sendAdminAlert({
                    subject: 'New Contact Inquiry',
                    htmlContent: '<p>Alert</p>',
                    _client: mockClient,
                });
                assert.equal(res.accepted, true);
                assert.deepEqual(sentPayload.to, ['ops-admin@skillnear.in']);
                assert.equal(sentPayload.from, 'SkillNear <notifications@mail.skillnear.in>');
            }
        );
    });

    it('handles Resend API error responses, empty responses, and exceptions cleanly', async () => {
        await withEnv(
            {
                RESEND_API_KEY: 're_test_mock_key',
                RESEND_FROM: 'SkillNear <notifications@mail.skillnear.in>',
            },
            async () => {
                const apiErr = await sendEmail({
                    to: 'provider@example.org',
                    subject: 'New Message',
                    htmlContent: '<p>Hi</p>',
                    _client: {
                        emails: {
                            send: async () => ({
                                data: null,
                                error: { name: 'validation_error', message: 'Domain not verified' },
                            }),
                        },
                    },
                });
                assert.equal(apiErr.accepted, false);
                assert.equal(apiErr.code, 'validation_error');

                const emptyRes = await sendEmail({
                    to: 'provider@example.org',
                    subject: 'New Message',
                    htmlContent: '<p>Hi</p>',
                    _client: { emails: { send: async () => ({ data: {}, error: null }) } },
                });
                assert.equal(emptyRes.accepted, false);
                assert.equal(emptyRes.code, 'EMPTY_RESPONSE');

                const thrown = await sendEmail({
                    to: 'provider@example.org',
                    subject: 'New Message',
                    htmlContent: '<p>Hi</p>',
                    _client: {
                        emails: {
                            send: async () => {
                                throw new Error('Network timeout');
                            },
                        },
                    },
                });
                assert.equal(thrown.accepted, false);
                assert.equal(thrown.code, 'EMAIL_SEND_FAILED');
            }
        );
    });

    it('validates recipient, subject, and body before calling Resend', async () => {
        await withEnv(
            {
                RESEND_API_KEY: 're_test_mock_key',
                RESEND_FROM: 'SkillNear <notifications@mail.skillnear.in>',
            },
            async () => {
                let called = false;
                const mockClient = {
                    emails: {
                        send: async () => {
                            called = true;
                            return { data: { id: 'x' }, error: null };
                        },
                    },
                };
                const r1 = await sendEmail({ to: 'not-an-email', subject: 'S', html: '<p>1</p>', _client: mockClient });
                const r2 = await sendEmail({ to: 'a@b.co', subject: '', html: '<p>1</p>', _client: mockClient });
                const r3 = await sendEmail({ to: 'a@b.co', subject: 'S', html: '', _client: mockClient });
                assert.equal(called, false);
                assert.equal(r1.code, 'INVALID_RECIPIENT');
                assert.equal(r2.code, 'MISSING_SUBJECT');
                assert.equal(r3.code, 'MISSING_BODY');
            }
        );
    });
});
