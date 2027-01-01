import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveRouteSeo } from '../src/utils/seo.js';

test('resolveRouteSeo marks public routes indexable with unique titles and canonical URLs', () => {
  const home = resolveRouteSeo('/', 'https://skillnear.vercel.app');
  assert.equal(home.robots, 'index, follow');
  assert.equal(home.canonical, 'https://skillnear.vercel.app/');
  assert.ok(home.title.includes('SkillNear'));

  const cat = resolveRouteSeo('/categories/plumbers/', 'https://skillnear.vercel.app');
  assert.equal(cat.robots, 'index, follow');
  assert.equal(cat.canonical, 'https://skillnear.vercel.app/categories/plumbers');
  assert.ok(cat.title.includes('Plumbers'));

  const providers = resolveRouteSeo('/providers/category/electrician', 'https://skillnear.vercel.app');
  assert.equal(providers.robots, 'index, follow');
  assert.ok(providers.title.includes('Electrician'));
});

test('resolveRouteSeo marks private, auth, chat, checkout, and admin routes noindex', () => {
  const privatePaths = [
    '/dashboard',
    '/dashboard?tab=bookings',
    '/chat/660000000000000000000001',
    '/checkout',
    '/cart',
    '/finding/660000000000000000000001',
    '/bookings',
    '/bookings/660000000000000000000001',
    '/invoice/660000000000000000000001',
    '/login',
    '/register',
    '/forgot-password',
    '/provider-app/',
    '/admin',
  ];
  for (const p of privatePaths) {
    const meta = resolveRouteSeo(p, 'https://skillnear.vercel.app');
    assert.equal(meta.robots, 'noindex, nofollow', `Expected noindex for ${p}`);
  }
});
