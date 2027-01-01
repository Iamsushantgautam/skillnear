import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { extractServiceHierarchy, buildHomeCategoryCards } from '../src/utils/homeCatalog.js';
import { getSelectableOptions } from '../src/utils/serviceOptions.js';

const read = (rel) => fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');

test('homeCatalog hides inactive sub-services, emptied parents, and emptied variant groups with no Coming soon fallback', () => {
  const allInactiveSubs = {
    _id: 's1',
    title: 'Bath Fittings',
    category: 'Plumbers',
    isActive: true,
    subServices: [
      { _id: 'sub1', title: 'Hidden Shower', isActive: false, price: 299, variants: [] },
    ],
  };
  const h1 = extractServiceHierarchy(allInactiveSubs);
  assert.equal(h1.hasActiveSelectable, false);
  assert.equal(h1.subServices.length, 0);
  assert.equal(
    buildHomeCategoryCards([allInactiveSubs], [{ slug: 'plumbers', name: 'Plumbers' }], {
      categoryMatcher: /plumber/i,
    }).length,
    0
  );

  const subWithInactiveVars = {
    _id: 's2',
    title: 'AC Service',
    category: 'AC Repair',
    isActive: true,
    subServices: [
      {
        _id: 'sub2',
        title: 'Gas Fill',
        isActive: true,
        isAvailable: true,
        price: 500,
        variants: [{ _id: 'v1', title: 'R32', price: 1200, isActive: false, isAvailable: true }],
      },
      {
        _id: 'sub3',
        title: 'Filter Clean',
        isActive: true,
        isAvailable: true,
        price: 399,
        variants: [],
      },
    ],
  };
  const h2 = extractServiceHierarchy(subWithInactiveVars);
  assert.equal(h2.hasActiveSelectable, true);
  assert.deepEqual(
    h2.subServices.map((s) => s.title),
    ['Filter Clean']
  );

  const flatAllInactiveVars = {
    _id: 's3',
    title: 'Old Flat Service',
    category: 'Plumbers',
    isActive: true,
    price: 250,
    variants: [{ _id: 'fv1', name: 'Disabled', price: 250, isAvailable: false }],
  };
  assert.equal(extractServiceHierarchy(flatAllInactiveVars).hasActiveSelectable, false);
  assert.equal(getSelectableOptions(flatAllInactiveVars).length, 0);

  const standalone = {
    _id: 's4',
    title: 'Quick Inspection',
    category: 'Plumbers',
    isActive: true,
    price: 149,
    subServices: [],
    variants: [],
  };
  assert.equal(extractServiceHierarchy(standalone).hasActiveSelectable, true);
  assert.equal(extractServiceHierarchy(standalone).lowestPrice, 149);
});

test('provider selectors, drawer, and shelf drop preview/Coming soon fallbacks and refresh stale catalog', () => {
  const drawerSrc = read('src/components/services/SubServicesDrawer.jsx');
  const sectionSrc = read('src/components/services/ServiceSection.jsx');
  const selectorSrc = read('src/components/dashboard/ProviderCatalogSelector.jsx');
  const stepSrc = read('src/components/providerOnboarding/StepServicesPricing.jsx');

  assert.doesNotMatch(drawerSrc, /hierarchy\.previewMode/);
  assert.doesNotMatch(sectionSrc, /· Coming soon/);
  assert.match(selectorSrc, /forceFresh:\s*true/);
  assert.match(stepSrc, /kind:\s*'empty'/);
  assert.match(stepSrc, /selectableCategories/);
});
