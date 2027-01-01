import test from 'node:test';
import assert from 'node:assert/strict';
import { clearFieldError, extractApiFieldErrors } from '../src/utils/formErrors.js';

test('clearFieldError removes only the corrected field and preserves others', () => {
  const initial = { name: 'Required', phone: 'Enter 10 digits', email: 'Invalid email' };
  const after = clearFieldError(initial, 'phone');
  assert.deepEqual(after, { name: 'Required', email: 'Invalid email' });
  assert.deepEqual(clearFieldError(after, 'missing'), after);
});

test('extractApiFieldErrors keeps network, 5xx, 401, and 403 errors as formError', () => {
  assert.deepEqual(extractApiFieldErrors(new Error('Network down'), { fallbackMessage: 'Offline' }), {
    fieldErrors: {},
    formError: 'Offline',
  });
  assert.deepEqual(
    extractApiFieldErrors({ response: { status: 500, data: { message: 'Server error' } } }),
    { fieldErrors: {}, formError: 'Server error' }
  );
  assert.deepEqual(
    extractApiFieldErrors({ response: { status: 401, data: { message: 'Unauthorized' } } }),
    { fieldErrors: {}, formError: 'Unauthorized' }
  );
  assert.deepEqual(
    extractApiFieldErrors({ response: { status: 403, data: { message: 'Forbidden' } } }),
    { fieldErrors: {}, formError: 'Forbidden' }
  );
});

test('extractApiFieldErrors maps structured errors with aliasMap and supports multiple simultaneous errors', () => {
  const result = extractApiFieldErrors(
    {
      response: {
        status: 400,
        data: {
          message: 'Validation failed',
          errors: {
            email: 'Enter a valid email address.',
            phone: 'Enter a valid 10-digit Indian mobile number.',
          },
        },
      },
    },
    { aliasMap: { email: 'identifier' } }
  );

  assert.deepEqual(result, {
    fieldErrors: {
      identifier: 'Enter a valid email address.',
      phone: 'Enter a valid 10-digit Indian mobile number.',
    },
    formError: '',
  });
});

test('extractApiFieldErrors falls back to messageMatchers when backend sends a single message string', () => {
  const result = extractApiFieldErrors(
    {
      response: {
        status: 400,
        data: { message: 'Enter a valid 10-digit Indian mobile number.' },
      },
    },
    {
      messageMatchers: [{ field: 'publicPhone', pattern: /phone|mobile/i }],
    }
  );
  assert.deepEqual(result, {
    fieldErrors: { publicPhone: 'Enter a valid 10-digit Indian mobile number.' },
    formError: '',
  });

  const unmatched = extractApiFieldErrors(
    { response: { status: 400, data: { message: 'Conflict occurred.' } } },
    { messageMatchers: [{ field: 'publicPhone', pattern: /phone|mobile/i }] }
  );
  assert.deepEqual(unmatched, {
    fieldErrors: {},
    formError: 'Conflict occurred.',
  });
});
