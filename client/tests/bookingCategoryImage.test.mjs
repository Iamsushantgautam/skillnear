import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveBookingCategoryImage } from '../src/utils/bookingStatus.js';
import { resolvePreferredServiceImage } from '../src/utils/serviceImages.js';

test('resolveBookingCategoryImage returns the category image for multi-item bookings and never an item image', () => {
  const plumbersBooking = {
    service: {
      title: 'Bath Fittings',
      category: 'Plumbers',
      images: ['/washbasin-pri.webp'],
      secondaryImage: '/washbasin-sec.webp',
      categoryId: { _id: 'cat-plumbers', name: 'Plumbers', slug: 'plumbers', image: '/plumbers-cat.webp' },
    },
    items: [
      {
        leafName: 'Washbasin Installation',
        image: '/washbasin-pri.webp',
        secondaryImage: '/washbasin-sec.webp',
      },
      {
        leafName: 'Waste Pipe Replacement',
        image: '/pipe-pri.webp',
        secondaryImage: '/pipe-sec.webp',
      },
    ],
  };

  assert.equal(resolveBookingCategoryImage(plumbersBooking), '/plumbers-cat.webp');

  // Electricians booking with multiple items displays Electricians category image
  const electriciansBooking = {
    category: { _id: 'cat-elec', name: 'Electricians', slug: 'electricians', image: '/electricians-cat.webp' },
    service: { title: 'Switches', images: ['/switch.webp'] },
    items: [
      { leafName: 'Switchboard repair', image: '/switch-pri.webp', secondaryImage: '/switch-sec.webp' },
      { leafName: 'Fan installation', image: '/fan-pri.webp', secondaryImage: '/fan-sec.webp' },
    ],
  };
  assert.equal(resolveBookingCategoryImage(electriciansBooking), '/electricians-cat.webp');

  // Individual item policy remains secondary -> primary -> empty
  assert.equal(resolvePreferredServiceImage(plumbersBooking.items[0]), '/washbasin-sec.webp');
  assert.equal(resolvePreferredServiceImage(electriciansBooking.items[1]), '/fan-sec.webp');
});

test('resolveBookingCategoryImage falls back to verified item categoryId reference, and hides when unavailable', () => {
  const fromItemCatRef = {
    service: null,
    items: [
      {
        leafName: 'Tap repair',
        image: '/tap.webp',
        service: {
          categoryId: { _id: 'cat-plumbers', name: 'Plumbers', image: '/plumbers-cat.webp' },
        },
      },
    ],
  };
  assert.equal(resolveBookingCategoryImage(fromItemCatRef), '/plumbers-cat.webp');

  // Missing category image MUST return '' (never item or parent service image!)
  const missingCatImg = {
    service: {
      title: 'Bath Fittings',
      images: ['/washbasin-pri.webp'],
      secondaryImage: '/washbasin-sec.webp',
      categoryId: { _id: 'cat-plumbers', name: 'Plumbers', image: '' },
    },
    items: [
      {
        leafName: 'Washbasin Installation',
        image: '/washbasin-pri.webp',
        secondaryImage: '/washbasin-sec.webp',
      },
    ],
  };
  assert.equal(resolveBookingCategoryImage(missingCatImg), '');
  assert.equal(resolveBookingCategoryImage(null), '');
});
