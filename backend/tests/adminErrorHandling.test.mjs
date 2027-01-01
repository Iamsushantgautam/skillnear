import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatAdminApiError,
  extractAdminFieldErrors,
  buildErrorSummary,
  normalizeNestedFieldKey,
} from '../admin/src/utils/adminErrors.js';
import {
  validateSubServicesInput,
  validateCatalogServiceInput,
} from '../utils/catalogHelpers.js';

test('formatAdminApiError handles HTTP codes, rate limits, timeouts, and strips secrets', () => {
  assert.match(
    formatAdminApiError({ code: 'ECONNABORTED', message: 'timeout of 30000ms exceeded' }),
    /timed out/i
  );
  assert.match(formatAdminApiError({ message: 'Network Error' }), /reach the server/i);
  assert.match(
    formatAdminApiError({
      response: { status: 401, data: { code: 'AUTH_SESSION_EXPIRED', message: '' } },
    }),
    /session expired/i
  );
  assert.match(
    formatAdminApiError({ response: { status: 403, data: {} } }),
    /permission/i
  );
  assert.match(
    formatAdminApiError({ response: { status: 404, data: {} } }),
    /could not be found/i
  );
  assert.match(
    formatAdminApiError({
      response: { status: 409, data: { message: 'Category slug already exists.' } },
    }),
    /slug already exists/i
  );
  assert.match(
    formatAdminApiError({ response: { status: 413, data: {} } }),
    /too large/i
  );
  assert.match(
    formatAdminApiError({
      response: { status: 429, headers: { 'retry-after': '12' }, data: {} },
    }),
    /12s/i
  );

  // Strip Mongo URI, Bearer token, and stack traces
  const origConsoleError = console.error;
  console.error = () => {};
  try {
    const uriMsg = formatAdminApiError({
      response: {
        status: 500,
        data: { message: 'Failed connecting to mongodb+srv://user:pass@cluster.local/db' },
      },
      config: { method: 'post', url: '/api/admin/catalog/services' },
    });
    assert.doesNotMatch(uriMsg, /mongodb|pass/i);
    assert.match(uriMsg, /server error/i);

    const tokenMsg = formatAdminApiError({
      response: {
        status: 500,
        data: { message: 'Error with Bearer eyJhbGciOiJIUzI1NiJ9.abc.def' },
      },
      config: { method: 'get', url: '/api/admin/users' },
    });
    assert.doesNotMatch(tokenMsg, /Bearer|eyJ/i);

    const stackMsg = formatAdminApiError({
      response: {
        status: 500,
        data: { message: 'Boom at createService (/app/controllers/foo.js:12:4)' },
      },
      config: { method: 'post', url: '/api/admin/catalog/services' },
    });
    assert.doesNotMatch(stackMsg, /foo\.js:12:4/i);
  } finally {
    console.error = origConsoleError;
  }
});

test('extractAdminFieldErrors normalizes nested dot/bracket keys and builds summary', () => {
  assert.equal(normalizeNestedFieldKey('images[0]'), 'image');
  assert.equal(normalizeNestedFieldKey('images.1'), 'secondaryImage');
  assert.equal(
    normalizeNestedFieldKey('subServices[0].variants[2].price'),
    'subServices.0.variants.2.price'
  );

  const err = {
    response: {
      status: 400,
      data: {
        message: 'Validation failed',
        errors: {
          description: 'Description is required.',
          'images.0': 'Invalid primary image path.',
          'subServices[0].variants[1].price': 'Price must be non-negative.',
        },
      },
    },
  };
  const parsed = extractAdminFieldErrors(err, {
    fieldLabels: { description: 'Description', image: 'Primary image' },
  });
  assert.equal(parsed.fieldErrors.description, 'Description is required.');
  assert.equal(parsed.fieldErrors.image, 'Invalid primary image path.');
  assert.equal(
    parsed.fieldErrors['subServices.0.variants.1.price'],
    'Price must be non-negative.'
  );
  assert.match(parsed.summary, /3 fields/i);
  assert.match(buildErrorSummary({ title: 'Title required.' }), /Title required\./);
});

test('validateSubServicesInput & validateCatalogServiceInput emit granular field errors', () => {
  const validCatId = '507f1f77bcf86cd799439011';

  // Missing description and base price without priced sub-services
  const missingRes = validateCatalogServiceInput(
    {
      categoryId: validCatId,
      title: 'Pipe Repair',
      description: '',
      price: '',
      image: 'C:\\Users\\foo\\bar.png',
      secondaryImage: '/src/assets/foo.png',
    },
    { partial: false }
  );
  assert.equal(missingRes.isValid, false);
  assert.ok(missingRes.errors.description);
  assert.ok(missingRes.errors.price);
  assert.ok(missingRes.errors.image);
  assert.ok(missingRes.errors.secondaryImage);

  // Priced sub-service derives base price instead of failing on empty base price
  const derivedRes = validateCatalogServiceInput(
    {
      categoryId: validCatId,
      title: 'Door Services',
      description: 'Complete door repair',
      price: '',
      subServices: [
        {
          title: 'Door',
          price: '',
          variants: [
            { title: 'Minor door repair', price: 179 },
            { title: 'Major door repair', price: 299 },
          ],
        },
      ],
    },
    { partial: false }
  );
  assert.equal(derivedRes.isValid, true);
  assert.equal(derivedRes.data.price, 179);

  // Nested variant & duplicate sibling errors return exact fieldErrors map
  const nestedRes = validateSubServicesInput([
    {
      title: 'Tap',
      price: -10,
      image: 'public/images/bad.png',
      variants: [
        { title: 'Small', price: 100 },
        { title: 'Small', price: -5 },
      ],
    },
  ]);
  assert.ok(nestedRes.error);
  assert.ok(nestedRes.fieldErrors['subServices.0.price']);
  assert.ok(nestedRes.fieldErrors['subServices.0.image']);
  assert.ok(nestedRes.fieldErrors['subServices.0.variants.1.title']);
  assert.ok(nestedRes.fieldErrors['subServices.0.variants.1.price']);
});
