import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveItemLeafName, resolveItemCategory } from '../src/utils/itemName.js';

test('resolveItemLeafName returns exact leaf names without concatenation or string splitting', () => {
  assert.equal(
    resolveItemLeafName({
      category: 'Plumbers',
      serviceTitle: 'Bath Fittings',
      subServiceTitle: 'Bath Accessory Installation',
      variantId: 'base',
      variantName: 'Bath Accessory Installation',
      leafName: 'Bath Accessory Installation',
    }),
    'Bath Accessory Installation'
  );

  assert.equal(
    resolveItemLeafName({
      category: 'Plumbers',
      serviceTitle: 'Bath Fittings',
      subServiceTitle: 'Shower Installation',
      variantId: 'v-ceiling',
      variantTitle: 'Ceiling Mounted',
      variantName: 'Ceiling Mounted',
      leafName: 'Ceiling Mounted',
    }),
    'Ceiling Mounted'
  );

  // Generic placeholder falls back cleanly to serviceTitle for leaf-less services
  assert.equal(
    resolveItemLeafName({
      serviceTitle: 'AC Check',
      variantId: 'base',
      variantName: 'Standard service',
    }),
    'AC Check'
  );

  // Does not split legacy concatenated strings to guess names
  assert.equal(
    resolveItemLeafName({
      serviceTitle: 'Bath Fittings',
      variantId: 'v-legacy',
      variantName: 'Shower Installation — Ceiling Mounted',
    }),
    'Shower Installation — Ceiling Mounted'
  );
});

test('resolveItemCategory prioritizes structured category metadata', () => {
  assert.equal(
    resolveItemCategory({ category: 'Plumbers', serviceTitle: 'Bath Fittings' }),
    'Plumbers'
  );
  assert.equal(
    resolveItemCategory({}, { service: { categoryId: { name: 'Electricians' } } }),
    'Electricians'
  );
  assert.equal(resolveItemCategory({}, {}, 'Fallback'), 'Fallback');
});
