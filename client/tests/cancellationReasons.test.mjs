import test from 'node:test';
import assert from 'node:assert/strict';
import {
  POST_ASSIGNMENT_CANCELLATION_REASONS,
  validatePostAssignmentCancellationReason,
} from '../src/utils/cancellationReasons.js';

test('client cancellation reasons match required labels and enforce Other custom text', () => {
  assert.deepEqual(
    POST_ASSIGNMENT_CANCELLATION_REASONS.map((r) => r.label),
    [
      'Plans have changed',
      'Provider is taking too long',
      'Booked by mistake',
      'Service no longer required',
      'Other',
    ]
  );

  assert.equal(validatePostAssignmentCancellationReason({ reasonCode: '' }).valid, false);
  assert.equal(validatePostAssignmentCancellationReason({ reasonCode: 'BOOKED_BY_MISTAKE' }).valid, true);
  assert.equal(validatePostAssignmentCancellationReason({ reasonCode: 'OTHER', customReason: 'x' }).valid, false);
  assert.equal(
    validatePostAssignmentCancellationReason({ reasonCode: 'OTHER', customReason: 'Leaving town' }).valid,
    true
  );
});
