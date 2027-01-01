import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { resolvePreferredServiceImage } from '../src/utils/serviceImages.js';

const read = (rel) => fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');

test('resolvePreferredServiceImage enforces secondary -> primary -> empty strictly', () => {
  // Both present -> secondary first
  assert.equal(
    resolvePreferredServiceImage({ image: '/p.png', secondaryImage: '/s.png' }),
    '/s.png'
  );
  // Secondary fails -> falls back to same item's primary
  assert.equal(
    resolvePreferredServiceImage({ image: '/p.png', secondaryImage: '/s.png' }, ['/s.png']),
    '/p.png'
  );
  // Primary only -> primary
  assert.equal(
    resolvePreferredServiceImage({ image: '/p.png', secondaryImage: '' }),
    '/p.png'
  );
  // Secondary only -> secondary
  assert.equal(
    resolvePreferredServiceImage({ image: '', secondaryImage: '/s.png' }),
    '/s.png'
  );
  // Neither exists or both failed -> empty string (hide image completely)
  assert.equal(resolvePreferredServiceImage({ image: '', secondaryImage: '' }), '');
  assert.equal(
    resolvePreferredServiceImage({ image: '/p.png', secondaryImage: '/s.png' }, ['/s.png', '/p.png']),
    ''
  );
});

test('provider onboarding API returns secondaryImage at every catalog level', () => {
  const apiSrc = read('../backend/controllers/providerApplicationController.js');
  const secondaryMatches = apiSrc.match(/secondaryImage:\s*String\(/g) || [];
  assert.equal(secondaryMatches.length, 4, 'Expected secondaryImage on service, subService, nested variant, and flat variant');
});

test('StepServicesPricing and ProviderCatalogSelector share strict per-item image priority with zero parent fallbacks', () => {
  const stepSrc = read('src/components/providerOnboarding/StepServicesPricing.jsx');
  const selectorSrc = read('src/components/dashboard/ProviderCatalogSelector.jsx');

  assert.match(stepSrc, /import \{ resolvePreferredServiceImage \} from '\.\.\/\.\.\/utils\/serviceImages'/);
  assert.match(stepSrc, /const ProviderItemImage =/);
  assert.doesNotMatch(stepSrc, /image:\s*v\.image\s*\|\|\s*meta\.groupImg/);
  assert.doesNotMatch(stepSrc, /image:\s*sub\.image\s*\|\|\s*meta\.groupImg/);
  assert.doesNotMatch(stepSrc, /image:\s*v\.image\s*\|\|\s*sub\.image/);
  assert.doesNotMatch(stepSrc, /items\[0\]\?\.image/);

  assert.doesNotMatch(selectorSrc, /matchedVar\.image\s*\|\|\s*matchedSub\.image/);
  assert.doesNotMatch(selectorSrc, /matchedSub\.image\s*\|\|\s*image/);
  assert.doesNotMatch(selectorSrc, /matchedVar\.image\s*\|\|\s*image/);
  assert.match(selectorSrc, /secondaryImage = String\(matchedVar\.secondaryImage/);
  assert.match(selectorSrc, /secondaryImage = String\(matchedSub\.secondaryImage/);
});
