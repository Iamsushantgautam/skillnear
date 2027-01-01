import test from 'node:test';
import assert from 'node:assert/strict';
import {
    POST_ASSIGNMENT_CANCELLATION_REASONS,
    validatePostAssignmentCancellationReason,
    resolveCancellationReasonDisplay,
    CUSTOM_REASON_MAX_LENGTH,
} from '../utils/cancellationReasons.js';
import { serializeBookingForProviderRequest, serializeBooking } from '../utils/bookingSerializer.js';
import Booking from '../models/Booking.js';

test('Booking.cancellationDetails is hidden by default (select: false)', () => {
    const path = Booking.schema.path('cancellationDetails');
    assert.ok(path);
    assert.equal(path.options.select, false);
});

test('validatePostAssignmentCancellationReason accepts all 5 suggested reasons and enforces Other text', () => {
    assert.equal(POST_ASSIGNMENT_CANCELLATION_REASONS.length, 5);
    assert.equal(validatePostAssignmentCancellationReason({}).valid, false);
    assert.equal(validatePostAssignmentCancellationReason({ reasonCode: 'UNKNOWN' }).valid, false);

    const plans = validatePostAssignmentCancellationReason({ reasonCode: 'PLANS_CHANGED' });
    assert.equal(plans.valid, true);
    assert.equal(plans.reasonLabel, 'Plans have changed');
    assert.equal(plans.customReason, '');

    const missingOther = validatePostAssignmentCancellationReason({ reasonCode: 'OTHER', customReason: '  ' });
    assert.equal(missingOther.valid, false);
    assert.equal(missingOther.code, 'CUSTOM_REASON_REQUIRED');

    const tooLong = validatePostAssignmentCancellationReason({
        reasonCode: 'OTHER',
        customReason: 'a'.repeat(CUSTOM_REASON_MAX_LENGTH + 1),
    });
    assert.equal(tooLong.valid, false);
    assert.equal(tooLong.code, 'CUSTOM_REASON_TOO_LONG');

    const validOther = validatePostAssignmentCancellationReason({
        reasonCode: 'OTHER',
        customReason: 'Emergency came up at home',
    });
    assert.equal(validOther.valid, true);
    assert.equal(validOther.reasonLabel, 'Other');
    assert.equal(validOther.customReason, 'Emergency came up at home');
});

test('booking serializers never expose private cancellationDetails to providers or customers', () => {
    const doc = {
        _id: '6900000000000000000000aa',
        status: 'cancelled',
        serviceOrderId: '1234567890123456',
        totalPrice: 200,
        subtotal: 200,
        cancellationReason: 'CUSTOMER_CANCELLED',
        rejectionReason: 'Cancelled by customer.',
        cancellationDetails: {
            reasonCode: 'OTHER',
            reasonLabel: 'Other',
            customReason: 'Private customer note',
        },
        items: [],
    };
    const provView = serializeBookingForProviderRequest(doc);
    assert.equal('cancellationDetails' in provView, false);
    assert.equal(provView.cancellationReason, undefined);

    const custView = serializeBooking(doc);
    assert.equal('cancellationDetails' in custView, false);
});

test('resolveCancellationReasonDisplay returns exact owner reason or system label and empty string for older bookings', () => {
    assert.equal(
        resolveCancellationReasonDisplay({
            cancellationDetails: {
                reasonCode: 'PLANS_CHANGED',
                reasonLabel: 'Plans have changed',
                customReason: '',
            },
            cancellationReason: 'CUSTOMER_CANCELLED',
        }),
        'Plans have changed'
    );
    assert.equal(
        resolveCancellationReasonDisplay({
            cancellationDetails: {
                reasonCode: 'OTHER',
                reasonLabel: 'Other',
                customReason: 'Travelling out of town',
            },
            cancellationReason: 'CUSTOMER_CANCELLED',
        }),
        'Travelling out of town'
    );
    assert.equal(
        resolveCancellationReasonDisplay({
            cancellationDetails: null,
            cancellationReason: 'NO_PROVIDER_FOUND',
        }),
        'No provider found within the search window'
    );
    assert.equal(
        resolveCancellationReasonDisplay({
            cancellationDetails: null,
            cancellationReason: 'CUSTOMER_CANCELLED',
        }),
        ''
    );
    assert.equal(
        resolveCancellationReasonDisplay({
            cancellationDetails: null,
            cancellationReason: '',
        }),
        ''
    );
});
