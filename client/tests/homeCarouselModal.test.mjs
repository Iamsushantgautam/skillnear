import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

test('Home carousels open ServiceDetailsDialog for the clicked item instead of SubServicesDrawer', () => {
  const src = fs.readFileSync(path.resolve(process.cwd(), 'src/pages/home/Home.jsx'), 'utf8');
  assert.doesNotMatch(src, /SubServicesDrawer/);
  assert.doesNotMatch(src, /actionMode:\s*'drawer'/);
  assert.match(src, /import ServiceDetailsDialog from '\.\.\/\.\.\/components\/catalog\/ServiceDetailsDialog'/);
  assert.match(src, /<ServiceDetailsDialog/);
  assert.match(src, /detailsTarget/);
  assert.match(src, /onSelectItem=\{handleOpenCarouselItem\}/);
  assert.match(src, /onPrimaryAction=\{handleAddDirectFromModal\}/);
});
