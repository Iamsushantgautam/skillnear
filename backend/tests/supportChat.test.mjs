import test from 'node:test';
import assert from 'node:assert/strict';
import {
    evaluateSupportAccess,
    evaluateTicketAccess,
    generateTicketNumber,
} from '../controllers/supportController.js';
import { SUPPORT_ISSUE_OPTIONS, resolveSupportIssue } from '../utils/supportIssues.js';
import SupportThread from '../models/SupportThread.js';
import SupportMessage from '../models/SupportMessage.js';

test('SUPPORT_ISSUE_OPTIONS exposes all 7 exact customer issue labels', () => {
    assert.deepEqual(
        SUPPORT_ISSUE_OPTIONS.map((i) => i.label),
        [
            'Provider not arrived',
            'Service quality issue',
            'Invoice issue',
            'Payment or refund issue',
            'Cancellation issue',
            'Incorrect booking details',
            'Other issue',
        ]
    );
    assert.equal(resolveSupportIssue('INVOICE_ISSUE')?.label, 'Invoice issue');
    assert.equal(resolveSupportIssue('PAYMENT_OR_REFUND')?.label, 'Payment or refund issue');
    assert.equal(resolveSupportIssue('UNKNOWN_ISSUE'), null);
});

test('evaluateSupportAccess and evaluateTicketAccess restrict threads strictly to owner and admin', () => {
    const ownerId = '690000000000000000000001';
    const providerId = '690000000000000000000002';
    const otherCustomerId = '690000000000000000000003';
    const adminId = '690000000000000000000004';
    const booking = { _id: '6900000000000000000000aa', user: ownerId, provider: providerId };
    const thread = { _id: '6900000000000000000000bb', customerId: ownerId, bookingId: booking._id };

    assert.equal(evaluateSupportAccess(null, ownerId, 'user').status, 404);
    assert.equal(evaluateSupportAccess(booking, ownerId, 'user').allowed, true);
    assert.equal(evaluateSupportAccess(booking, ownerId, 'provider').allowed, true);
    assert.equal(evaluateSupportAccess(booking, adminId, 'admin').allowed, true);
    assert.equal(evaluateSupportAccess(booking, providerId, 'provider').status, 403);
    assert.equal(evaluateSupportAccess(booking, otherCustomerId, 'user').status, 403);

    assert.equal(evaluateTicketAccess(null, ownerId, 'user').status, 404);
    assert.equal(evaluateTicketAccess(thread, ownerId, 'user').allowed, true);
    assert.equal(evaluateTicketAccess(thread, adminId, 'admin').allowed, true);
    assert.equal(evaluateTicketAccess(thread, providerId, 'provider').status, 403);
    assert.equal(evaluateTicketAccess(thread, otherCustomerId, 'user').status, 403);
});

test('SupportThread enforces partial unique booking index, idempotency index, ticket format, and forbids provider senderRole', () => {
    const indexes = SupportThread.schema.indexes();
    const hasPartialBookingPair = indexes.some(
        ([spec, opts]) =>
            spec.bookingId === 1 &&
            spec.customerId === 1 &&
            opts?.unique === true &&
            opts?.partialFilterExpression?.bookingId?.$type === 'objectId'
    );
    assert.equal(hasPartialBookingPair, true);

    const hasIdempotencyIndex = indexes.some(
        ([spec, opts]) =>
            spec.customerId === 1 &&
            spec.clientRequestId === 1 &&
            opts?.unique === true
    );
    assert.equal(hasIdempotencyIndex, true);

    const ticketNo = generateTicketNumber();
    assert.match(ticketNo, /^SUP-[A-F0-9]{8}$/);

    const rolePath = SupportMessage.schema.path('senderRole');
    assert.deepEqual(rolePath.enumValues, ['customer', 'admin']);
});
