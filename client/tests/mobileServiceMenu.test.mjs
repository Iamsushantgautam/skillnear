import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

test('MobileServiceMenu reuses ServiceGroupTile, traps focus, restores focus, handles Escape/reduced motion, and has no hardcoded categories or limits', () => {
  const menuSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/catalog/MobileServiceMenu.jsx'),
    'utf8'
  );
  assert.match(menuSrc, /import ServiceGroupTile from '\.\/ServiceGroupTile'/);
  assert.match(menuSrc, /role="dialog"/);
  assert.match(menuSrc, /aria-modal="true"/);
  assert.match(menuSrc, /e\.key === 'Escape'/);
  assert.match(menuSrc, /e\.key === 'Tab'/);
  assert.match(menuSrc, /triggerRef\.current\?\.focus\(\)/);
  assert.match(menuSrc, /prefers-reduced-motion: reduce/);
  assert.match(menuSrc, /createPortal/);
  assert.match(menuSrc, /if \(orderedGroups\.length === 0\) return null/);
  // No artificial item limits or hardcoded categories/pincode
  assert.equal(/slice\(0,/.test(menuSrc), false);
  assert.equal(/pincode/i.test(menuSrc), false);
  // Consultation groups placed at end, preserving all groups
  assert.match(menuSrc, /\[\.\.\.regular, \.\.\.consultation\]/);
});

test('ServiceOptionsPage reuses handleSelectGroup, omits sidebar search, keeps desktop selector, and avoids duplicate mobile menu', () => {
  const pageSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/pages/catalog/ServiceOptionsPage.jsx'),
    'utf8'
  );
  assert.match(pageSrc, /className="cat-selector-desktop-only"/);
  assert.match(pageSrc, /<MobileServiceMenu/);
  assert.match(pageSrc, /hasCartBar=\{cartItems\.length > 0\}/);
  assert.match(pageSrc, /onSelectGroup=\{handleSelectGroup\}/);
  assert.match(pageSrc, /service-group-\$\{groupId\}/);
  assert.match(pageSrc, /setPendingScrollGroupId\(groupId\)/);
  assert.match(pageSrc, /serviceGroups\.map\(\(group\)/);
  assert.doesNotMatch(pageSrc, /category-options-search/);
  assert.doesNotMatch(pageSrc, /cat-left-search/);
  assert.doesNotMatch(pageSrc, /searchTerm/);
});

test('CategoryCatalog.css defines mobile-only floating menu, 3-column grid, dynamic cart-bar offset, safe-area inset, and reduced motion', () => {
  const css = fs.readFileSync(
    path.resolve(process.cwd(), 'src/styles/CategoryCatalog.css'),
    'utf8'
  );
  assert.match(css, /\.cat-float-trigger-wrap\s*\{\s*display:\s*none;/);
  assert.match(css, /\.cat-selector-desktop-only\s*\{\s*display:\s*none;/);
  assert.match(css, /\.cat-float-trigger-wrap\.has-cart\s*\{[\s\S]*?\+ 74px/);
  assert.match(css, /\.cat-float-grid\s*\{[\s\S]*?repeat\(3,\s*minmax\(0,\s*1fr\)\)/);
  assert.match(css, /env\(safe-area-inset-bottom\)/);
  assert.match(css, /prefers-reduced-motion:\s*reduce/);
});

test('ServiceGroupTile prevents label overlap and clipping across selector and mobile menu grids', () => {
  const css = fs.readFileSync(
    path.resolve(process.cwd(), 'src/styles/CategoryCatalog.css'),
    'utf8'
  );
  assert.match(css, /\.cat-selector__grid\s*\{[\s\S]*?align-items:\s*start;/);
  assert.match(css, /\.cat-float-grid\s*\{[\s\S]*?align-items:\s*start;/);
  assert.match(css, /\.cat-group-tile\s*\{[\s\S]*?min-width:\s*0;/);
  assert.match(css, /\.cat-group-tile__media\s*\{[\s\S]*?flex-shrink:\s*0;/);
  assert.match(css, /\.cat-group-tile__label\s*\{[\s\S]*?white-space:\s*normal;[\s\S]*?overflow-wrap:\s*anywhere;/);
  assert.doesNotMatch(css, /\.cat-group-tile__label\s*\{[^}]*-webkit-line-clamp/);
});
