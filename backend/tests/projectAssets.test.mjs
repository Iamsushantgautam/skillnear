import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  syncProjectAssets,
  resolveProjectAssetIssue,
  startProjectAssetsWatcher,
  buildAssetFolderTree,
  encodePublicPath,
  validateImageUrlOrPath,
  CLIENT_SRC_ASSETS_DIR,
  PUBLISHED_SRC_DIR,
} from '../utils/projectAssets.js';

test('encodePublicPath and validateImageUrlOrPath preserve spaces, &, brackets and block traversal', () => {
  const url = encodePublicPath('project-assets/SkillNear-Service-Icons(1)/Painting & Waterproofing/full home.png');
  assert.equal(
    url,
    '/project-assets/SkillNear-Service-Icons%281%29/Painting%20%26%20Waterproofing/full%20home.png'
  );
  assert.equal(validateImageUrlOrPath(url).valid, true);
  assert.equal(validateImageUrlOrPath('/project-assets/a(1)/test.webp').valid, true);
  assert.equal(validateImageUrlOrPath('/project-assets/../secret.png').valid, false);
  assert.equal(validateImageUrlOrPath('C:\\temp\\pic.png').valid, false);
  assert.equal(validateImageUrlOrPath('/public/images/a.png').valid, false);
  assert.equal(validateImageUrlOrPath('client/src/assets/a.png').valid, false);
  assert.equal(validateImageUrlOrPath('/project-assets/archive.zip').valid, false);
  assert.equal(validateImageUrlOrPath('//evil.example/x.png').valid, false);
});

test('syncProjectAssets keeps SkillNear-Service-Icons and SkillNear-Service-Icons(1) distinct and preserves PNG + WebP + existing published assets', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'sn-assets-'));
  try {
    const srcDir = path.join(tmpRoot, 'src-assets');
    const pubDir = path.join(tmpRoot, 'public');
    const publishedDir = path.join(pubDir, 'project-assets');
    const manifestPath = path.join(tmpRoot, 'manifest.json');

    const write = (p, content = 'img') => {
      fs.mkdirSync(path.dirname(p), { recursive: true });
      fs.writeFileSync(p, content);
    };

    // Distinct folders with exact punctuation, spaces, brackets, and sibling PNG/WebP
    write(path.join(srcDir, 'SkillNear-Service-Icons', 'PNG', 'tap.png'), 'png1');
    write(path.join(srcDir, 'SkillNear-Service-Icons', 'WebP', 'tap.webp'), 'webp1');
    write(path.join(srcDir, 'SkillNear-Service-Icons(1)', 'Painting & Waterproofing', 'wall.png'), 'wall');
    write(path.join(srcDir, 'SkillNear-Service-Icons(1)', 'archive.zip'), 'not-an-image');
    // Previously published file no longer in src/assets must NOT be deleted
    write(path.join(publishedDir, 'Legacy-Folder', 'kept.png'), 'legacy');
    write(path.join(pubDir, 'images', 'categories', 'plumbers.png'), 'cat');

    const result = syncProjectAssets({
      srcAssetsDir: srcDir,
      publicDir: pubDir,
      publishedSrcDir: publishedDir,
      manifestPath,
      registryPath: path.join(tmpRoot, 'assetRegistry.json'),
      clientRegistryPath: path.join(tmpRoot, 'clientAssetRegistry.json'),
      writeManifest: true,
    });

    const folderSet = new Set(result.assets.map((a) => a.folderPath));
    assert.ok(folderSet.has('src/assets/SkillNear-Service-Icons/PNG'));
    assert.ok(folderSet.has('src/assets/SkillNear-Service-Icons/WebP'));
    assert.ok(folderSet.has('src/assets/SkillNear-Service-Icons(1)/Painting & Waterproofing'));
    assert.ok(folderSet.has('src/assets/Legacy-Folder'));
    assert.ok(folderSet.has('public/images/categories'));

    // Both PNG and WebP must stay selectable
    assert.ok(result.assets.some((a) => a.url.endsWith('/SkillNear-Service-Icons/PNG/tap.png')));
    assert.ok(result.assets.some((a) => a.url.endsWith('/SkillNear-Service-Icons/WebP/tap.webp')));
    // Bracket & ampersand folder URL properly encoded
    assert.ok(
      result.assets.some(
        (a) =>
          a.url ===
          '/project-assets/SkillNear-Service-Icons%281%29/Painting%20%26%20Waterproofing/wall.png'
      )
    );
    // Zip file excluded
    assert.equal(result.assets.some((a) => a.filename.endsWith('.zip')), false);
    // Existing published asset preserved on disk
    assert.equal(fs.existsSync(path.join(publishedDir, 'Legacy-Folder', 'kept.png')), true);

    const tree = buildAssetFolderTree(result.assets);
    const srcRoot = tree.find((n) => n.name === 'src/assets');
    assert.ok(srcRoot);
    const icons1 = srcRoot.children.find((n) => n.name === 'SkillNear-Service-Icons');
    const icons2 = srcRoot.children.find((n) => n.name === 'SkillNear-Service-Icons(1)');
    assert.ok(icons1 && icons2);
    assert.equal(icons1.totalCount, 2);
    assert.equal(icons2.totalCount, 1);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('asset registry reconciles unique file/folder renames, in-place replacements, missing flags, ambiguous duplicates, and live watch events', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'sn-registry-'));
  let watcher = null;
  try {
    const srcDir = path.join(tmpRoot, 'src-assets');
    const pubDir = path.join(tmpRoot, 'public');
    const publishedDir = path.join(pubDir, 'project-assets');
    const manifestPath = path.join(tmpRoot, 'manifest.json');
    const registryPath = path.join(tmpRoot, 'assetRegistry.json');
    const clientRegPath = path.join(tmpRoot, 'clientAssetRegistry.json');

    const write = (p, content) => {
      fs.mkdirSync(path.dirname(p), { recursive: true });
      fs.writeFileSync(p, content);
    };
    const opts = {
      srcAssetsDir: srcDir,
      publicDir: pubDir,
      publishedSrcDir: publishedDir,
      manifestPath,
      registryPath,
      clientRegistryPath: clientRegPath,
      writeManifest: true,
    };

    write(path.join(srcDir, 'Nested', 'Alpha', 'unique-a.png'), 'unique-bytes-A');
    write(path.join(srcDir, 'Nested', 'Alpha', 'unique-b.webp'), 'unique-bytes-B');
    write(path.join(srcDir, 'Single', 'dup.png'), 'duplicate-content-xyz');
    write(path.join(srcDir, 'Single', 'gone.png'), 'soon-deleted');

    const r1 = syncProjectAssets(opts);
    assert.equal(r1.missingCount, 0);
    assert.equal(r1.ambiguousCount, 0);
    const idA = r1.registryAssets.find((a) => a.currentRelPath === 'Nested/Alpha/unique-a.png').assetId;
    const idB = r1.registryAssets.find((a) => a.currentRelPath === 'Nested/Alpha/unique-b.webp').assetId;
    const idDup = r1.registryAssets.find((a) => a.currentRelPath === 'Single/dup.png').assetId;
    const idGone = r1.registryAssets.find((a) => a.currentRelPath === 'Single/gone.png').assetId;
    const prevHashA = r1.registryAssets.find((a) => a.assetId === idA).sha256;

    // 1. Move/rename entire nested folder + rename file A inside it
    fs.mkdirSync(path.join(srcDir, 'MovedRoot'), { recursive: true });
    fs.renameSync(path.join(srcDir, 'Nested', 'Alpha'), path.join(srcDir, 'MovedRoot', 'Beta'));
    fs.renameSync(
      path.join(srcDir, 'MovedRoot', 'Beta', 'unique-a.png'),
      path.join(srcDir, 'MovedRoot', 'Beta', 'renamed-a.png')
    );

    // 2. Delete gone.png -> must flag missing (never delete registry entry)
    fs.unlinkSync(path.join(srcDir, 'Single', 'gone.png'));

    // 3. Duplicate content ambiguity -> move dup.png to two new copies; NEVER guess
    fs.unlinkSync(path.join(srcDir, 'Single', 'dup.png'));
    write(path.join(srcDir, 'Copy1', 'dup-one.png'), 'duplicate-content-xyz');
    write(path.join(srcDir, 'Copy2', 'dup-two.png'), 'duplicate-content-xyz');

    const r2 = syncProjectAssets(opts);
    const movedA = r2.registryAssets.find((a) => a.assetId === idA);
    const movedB = r2.registryAssets.find((a) => a.assetId === idB);
    const gone = r2.registryAssets.find((a) => a.assetId === idGone);
    const dup = r2.registryAssets.find((a) => a.assetId === idDup);

    assert.equal(movedA.status, 'active');
    assert.equal(movedA.currentRelPath, 'MovedRoot/Beta/renamed-a.png');
    assert.ok(movedA.aliases.includes('Nested/Alpha/unique-a.png'));
    assert.equal(movedB.status, 'active');
    assert.equal(movedB.currentRelPath, 'MovedRoot/Beta/unique-b.webp');
    assert.equal(gone.status, 'missing');
    assert.equal(dup.status, 'ambiguous');
    assert.equal(dup.candidates.length, 2);

    // 4. Client registry maps old alias -> stable ID -> new URL
    const clientReg = JSON.parse(fs.readFileSync(clientRegPath, 'utf8'));
    assert.equal(clientReg.aliasToId['Nested/Alpha/unique-a.png'], idA);
    assert.equal(clientReg.assetsById[idA].url, '/project-assets/MovedRoot/Beta/renamed-a.png');

    // 5. Explicit admin resolution resolves ambiguity while preserving assetId
    const resolved = resolveProjectAssetIssue({
      ...opts,
      assetId: idDup,
      targetRelPath: 'Copy1/dup-one.png',
      targetUrl: '/project-assets/Copy1/dup-one.png',
    });
    assert.equal(resolved.ok, true);
    assert.equal(resolved.asset.assetId, idDup);
    assert.equal(resolved.asset.status, 'active');
    assert.equal(resolved.asset.currentRelPath, 'Copy1/dup-one.png');

    // 6. In-place replacement updates hash/version while preserving assetId
    await new Promise((r) => setTimeout(r, 20));
    write(path.join(srcDir, 'MovedRoot', 'Beta', 'renamed-a.png'), 'replaced-content-A-v2');
    const r3 = syncProjectAssets(opts);
    const replacedA = r3.registryAssets.find((a) => a.assetId === idA);
    assert.equal(replacedA.assetId, idA);
    assert.notEqual(replacedA.sha256, prevHashA);
    assert.equal(replacedA.version, replacedA.sha256.slice(0, 8));

    // 7. Recursive watcher detects live rename automatically
    let syncedByWatch = false;
    watcher = startProjectAssetsWatcher({
      ...opts,
      debounceMs: 80,
      onSync() {
        syncedByWatch = true;
      },
    });
    fs.renameSync(
      path.join(srcDir, 'MovedRoot', 'Beta', 'unique-b.webp'),
      path.join(srcDir, 'MovedRoot', 'Beta', 'unique-b-live.webp')
    );
    for (let i = 0; i < 20 && !syncedByWatch; i += 1) {
      await new Promise((r) => setTimeout(r, 100));
    }
    assert.equal(syncedByWatch, true, 'Watcher should reconcile live rename automatically');
    const clientRegLive = JSON.parse(fs.readFileSync(clientRegPath, 'utf8'));
    assert.equal(clientRegLive.assetsById[idB].relPath, 'MovedRoot/Beta/unique-b-live.webp');
  } finally {
    watcher?.close();
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('real repo assets sync cleanly with zero missing/ambiguous entries and preserve exact folder names', () => {
  const result = syncProjectAssets({ writeManifest: true });
  const folders = new Set(result.assets.map((a) => a.folderPath));
  const expectedFolders = [
    'src/assets/Appliance Repair',
    'src/assets/AC Service and Repair',
    'src/assets/Carpenter',
    'src/assets/Cleaning',
    'src/assets/Electrician',
    'src/assets/Painting & Waterproofing',
    'src/assets/Home-Repairs-and-Upgrades-Images',
    'src/assets/Salon-at-Home-Images',
    'src/assets/SkillNear-Service-Icons',
    'src/assets/SkillNear-Spotlight-Banners',
  ];
  for (const expected of expectedFolders) {
    assert.ok(folders.has(expected), `Missing expected folder: ${expected}`);
  }
  assert.equal(result.missingCount, 0);
  assert.equal(result.ambiguousCount, 0);
  assert.equal(fs.existsSync(PUBLISHED_SRC_DIR), true);
  assert.equal(fs.existsSync(CLIENT_SRC_ASSETS_DIR), true);
  assert.equal(result.assets.some((a) => a.filename.toLowerCase().endsWith('.zip')), false);
});
