import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  resolveAsset,
  getAssetRegistryStatus,
  MISSING_ASSET_PLACEHOLDER,
} from '../src/utils/assetResolver.js';

const walkCode = (dir) => {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkCode(full));
    else if (/\.(js|jsx|mjs)$/.test(entry.name)) out.push(full);
  }
  return out;
};

test('zero fragile static ES imports from client/src/assets remain anywhere in client/src', () => {
  const files = walkCode(path.resolve(process.cwd(), 'src'));
  const offenders = [];
  for (const f of files) {
    const content = fs.readFileSync(f, 'utf8');
    if (/(?:from|import)\s+['"][^'"]*assets\//.test(content)) {
      offenders.push(path.relative(process.cwd(), f));
    }
  }
  assert.deepEqual(offenders, [], `Found static asset imports: ${offenders.join(', ')}`);
});

test('resolveAsset resolves stable IDs with cache hash, keeps Cloudinary/external URLs unchanged, and falls back safely', () => {
  const acUrl = resolveAsset('ast_44c40b604eb3');
  assert.match(acUrl, /^\/project-assets\/AC%20Service%20and%20Repair\/air-conditioner\.webp\?v=[a-f0-9]{8}$/);

  const status = getAssetRegistryStatus('ast_44c40b604eb3');
  assert.equal(status.managed, true);
  assert.equal(status.status, 'active');

  const cloudUrl = 'https://res.cloudinary.com/demo/image/upload/v123/sample.webp';
  assert.equal(resolveAsset(cloudUrl), cloudUrl);

  const extUrl = 'https://example.com/banner.png';
  assert.equal(resolveAsset(extUrl), extUrl);

  assert.equal(resolveAsset('ast_nonexistent_id'), MISSING_ASSET_PLACEHOLDER);
  assert.equal(resolveAsset(''), '');
});
