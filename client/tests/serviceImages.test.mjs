import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_ITEM_IMAGE_POLICY,
  getItemImagePolicy,
  setItemImagePolicy,
  resetItemImagePolicy,
  subscribeItemImagePolicy,
  normalizeItemImageFields,
  buildItemImagePayload,
  getBookingItemImageSource,
  getServiceImageCandidates,
  resolvePreferredServiceImage,
} from '../src/utils/serviceImages.js';
import { extractServiceHierarchy, buildHomeCategoryCards } from '../src/utils/homeCatalog.js';

test('default global policy is secondary -> primary -> empty', () => {
  resetItemImagePolicy();
  assert.deepEqual(DEFAULT_ITEM_IMAGE_POLICY, ['secondary', 'primary']);
  assert.deepEqual(getItemImagePolicy(), ['secondary', 'primary']);
  const item = { image: '/primary.webp', secondaryImage: '/secondary.webp' };
  assert.deepEqual(getServiceImageCandidates(item), ['/secondary.webp', '/primary.webp']);
  assert.equal(resolvePreferredServiceImage(item), '/secondary.webp');
});

test('supports secondary-only, primary-only, missing, broken secondary, and broken primary', () => {
  resetItemImagePolicy();
  assert.equal(
    resolvePreferredServiceImage({ image: '', secondaryImage: '/secondary-only.webp' }),
    '/secondary-only.webp'
  );
  assert.equal(
    resolvePreferredServiceImage({ image: '/primary-only.webp', secondaryImage: '' }),
    '/primary-only.webp'
  );
  assert.equal(resolvePreferredServiceImage({ image: '', secondaryImage: '' }), '');
  assert.equal(
    resolvePreferredServiceImage({ image: '/primary.webp', secondaryImage: '/broken-sec.webp' }, [
      '/broken-sec.webp',
    ]),
    '/primary.webp'
  );
  assert.equal(
    resolvePreferredServiceImage({ image: '/broken-pri.webp', secondaryImage: '/broken-sec.webp' }, [
      '/broken-sec.webp',
      '/broken-pri.webp',
    ]),
    ''
  );
  assert.equal(
    resolvePreferredServiceImage({ image: '/broken-pri.webp', secondaryImage: '' }, ['/broken-pri.webp']),
    ''
  );
});

test('changing the centralized policy updates all connected consumers and notifies subscribers', () => {
  let notifications = 0;
  const unsub = subscribeItemImagePolicy(() => {
    notifications += 1;
  });
  try {
    const item = { image: '/primary.webp', secondaryImage: '/secondary.webp' };
    setItemImagePolicy(['primary', 'secondary']);
    assert.equal(notifications, 1);
    assert.equal(resolvePreferredServiceImage(item), '/primary.webp');
    assert.deepEqual(getServiceImageCandidates(item), ['/primary.webp', '/secondary.webp']);
    assert.equal(buildItemImagePayload(item).serviceImage, '/primary.webp');

    // Empty policy hides every image everywhere
    setItemImagePolicy([]);
    assert.equal(notifications, 2);
    assert.equal(resolvePreferredServiceImage(item), '');

    resetItemImagePolicy();
    assert.equal(notifications, 3);
    assert.equal(resolvePreferredServiceImage(item), '/secondary.webp');
  } finally {
    unsub();
    resetItemImagePolicy();
  }
});

test('normalizeItemImageFields handles every item shape without copying parent/category images', () => {
  assert.deepEqual(
    normalizeItemImageFields({
      image: '/resolved-sec.webp',
      primaryImage: '/real-pri.webp',
      secondaryImage: '/real-sec.webp',
    }),
    { image: '/real-pri.webp', secondaryImage: '/real-sec.webp' }
  );
  assert.deepEqual(
    normalizeItemImageFields({
      serviceImage: '/cart-pri.webp',
      serviceSecondaryImage: '/cart-sec.webp',
    }),
    { image: '/cart-pri.webp', secondaryImage: '/cart-sec.webp' }
  );
  assert.deepEqual(
    normalizeItemImageFields({
      images: ['/srv-pri.webp', '/srv-sec.webp'],
    }),
    { image: '/srv-pri.webp', secondaryImage: '/srv-sec.webp' }
  );
  assert.deepEqual(
    normalizeItemImageFields({
      image: '/parent-cover.webp',
      primaryImage: '',
      secondaryImage: '',
    }),
    { image: '', secondaryImage: '' }
  );
  assert.deepEqual(
    normalizeItemImageFields({ parentImage: '/washbasin.webp', categoryImage: '/cat.webp' }),
    { image: '', secondaryImage: '' }
  );
  assert.deepEqual(normalizeItemImageFields(null), { image: '', secondaryImage: '' });
});

test('getBookingItemImageSource selects booked item over service and never reads category images', () => {
  const withItems = {
    service: {
      images: ['/srv-pri.webp'],
      secondaryImage: '/srv-sec.webp',
      categoryId: { image: '/cat-cover.webp' },
    },
    items: [{ image: '/item-pri.webp', secondaryImage: '/item-sec.webp' }],
  };
  assert.equal(resolvePreferredServiceImage(getBookingItemImageSource(withItems)), '/item-sec.webp');

  const withEmptyItem = {
    service: {
      images: ['/srv-pri.webp'],
      secondaryImage: '/srv-sec.webp',
      categoryId: { image: '/cat-cover.webp' },
    },
    items: [{ image: '', secondaryImage: '' }],
  };
  assert.equal(resolvePreferredServiceImage(getBookingItemImageSource(withEmptyItem)), '');

  const standaloneBooking = {
    service: {
      images: ['/srv-pri.webp'],
      secondaryImage: '',
      categoryId: { image: '/cat-cover.webp' },
    },
    items: [],
  };
  assert.equal(resolvePreferredServiceImage(getBookingItemImageSource(standaloneBooking)), '/srv-pri.webp');
});

test('deduplicates identical primary and secondary URLs', () => {
  const item = { image: '/same.webp', secondaryImage: '/same.webp' };
  assert.deepEqual(getServiceImageCandidates(item), ['/same.webp']);
  assert.equal(resolvePreferredServiceImage(item, ['/same.webp']), '');
});

test('extractServiceHierarchy and buildHomeCategoryCards never copy parent/child images across levels', () => {
  const srv = {
    _id: 'srv1',
    title: 'Plumbing Group',
    category: 'Plumbers',
    images: ['/group-pri.webp'],
    secondaryImage: '',
    subServices: [
      {
        _id: 'sub1',
        title: 'Basin Sub',
        image: '/sub-pri.webp',
        secondaryImage: '/sub-sec.webp',
        variants: [
          {
            _id: 'var1',
            title: 'Variant Without Images',
            price: 199,
            image: '',
            secondaryImage: '',
          },
          {
            _id: 'var2',
            title: 'Variant With Primary Only',
            price: 299,
            image: '/var-pri.webp',
            secondaryImage: '',
          },
        ],
      },
    ],
  };

  const hierarchy = extractServiceHierarchy(srv);
  const vEmpty = hierarchy.subServices[0].variants.find((v) => v.variantId === 'var1');
  const vPri = hierarchy.subServices[0].variants.find((v) => v.variantId === 'var2');
  assert.equal(vEmpty.image, '');
  assert.equal(vEmpty.secondaryImage, '');
  assert.equal(vPri.image, '/var-pri.webp');
  assert.equal(vPri.secondaryImage, '');

  const cards = buildHomeCategoryCards(
    [srv],
    [{ categoryId: 'plumbers', name: 'Plumbers', slug: 'plumbers', image: '/cat-cover.webp' }],
    { categoryMatcher: /plumb/ }
  );
  assert.equal(cards.length, 1);
  assert.equal(cards[0].secondaryImage, '');
  assert.equal(cards[0].primaryImage, '/group-pri.webp');
  assert.equal(cards[0].image, '/group-pri.webp');
});
