import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { getCategoryPath, stripLocationQueryParams } from '../src/utils/catalog.js';

test('getCategoryPath produces location-independent category URLs while preserving service deep links', () => {
  assert.equal(getCategoryPath('cleaning'), '/categories/cleaning');
  assert.equal(getCategoryPath('Cleaning', '', '226010'), '/categories/cleaning');
  assert.equal(getCategoryPath('home-repairs', 'srv123'), '/categories/home-repairs?service=srv123');
  assert.equal(getCategoryPath(''), '/');
});

test('stripLocationQueryParams strips legacy PIN/city/coordinate params and keeps unrelated params', () => {
  const input = new URLSearchParams(
    'pincode=226010&pin=226010&city=Lucknow&location=Gomti%20Nagar&lat=26.85&lng=80.99&latitude=26.85&longitude=80.99&service=abc123&tab=faq'
  );
  const { next, changed } = stripLocationQueryParams(input);
  assert.equal(changed, true);
  assert.equal(next.toString(), 'service=abc123&tab=faq');

  const clean = new URLSearchParams('service=abc123');
  const unchanged = stripLocationQueryParams(clean);
  assert.equal(unchanged.changed, false);
  assert.equal(unchanged.next.toString(), 'service=abc123');
});

test('client navigation and catalog helpers do not append pincode query strings to category links', () => {
  const files = [
    'src/utils/catalog.js',
    'src/utils/heroMedia.js',
    'src/utils/serviceArtwork.js',
    'src/components/navbar/Navbar.jsx',
    'src/components/services/ServiceCategoryGrid.jsx',
    'src/components/home/HomepageHero.jsx',
    'src/pages/home/Home.jsx',
    'src/pages/catalog/ServiceOptionsPage.jsx',
  ];
  for (const rel of files) {
    const src = fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');
    assert.equal(
      /\?pincode=|params\.set\(['"]pincode['"]|searchParams\.get\(['"]pincode['"]/i.test(src),
      false,
      `Found location/pincode URL usage in ${rel}`
    );
  }
});
