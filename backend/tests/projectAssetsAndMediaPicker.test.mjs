import test from 'node:test';
import assert from 'node:assert/strict';
import { v2 as cloudinary } from 'cloudinary';
import {
    validateImageUrlOrPath,
    getAllowlistedProjectAssets,
    resolveLocalAssetAlias,
} from '../utils/projectAssets.js';
import { isSafeAssetUrl } from '../utils/catalogHelpers.js';
import { getGlobalMedia, getProjectAssets } from '../controllers/adminController.js';

const makeRes = () => ({
    statusCode: 200,
    body: null,
    headers: {},
    set(k, v) { this.headers[k] = v; return this; },
    status(c) { this.statusCode = c; return this; },
    json(payload) { this.body = payload; return this; },
});

test('validateImageUrlOrPath and isSafeAssetUrl accept valid URLs/assets and block unsafe paths', () => {
    const valid = [
        '',
        'https://res.cloudinary.com/demo/image/upload/v1/skillnear/fan.webp',
        'https://cdn.example.com/photo',
        '/images/categories/plumbers.png',
        '/project-assets/catg/carpenter.png',
        '/about-story.png',
    ];
    for (const url of valid) {
        assert.equal(validateImageUrlOrPath(url).valid, true, `expected valid: ${url}`);
        assert.equal(isSafeAssetUrl(url), true, `expected isSafeAssetUrl true: ${url}`);
    }

    const invalid = [
        'C:\\Users\\admin\\fan.png',
        'D:/project/fan.png',
        '/public/images/fan.png',
        'public/images/fan.png',
        'src/assets/catg/carpenter.png',
        '/client/src/assets/catg/carpenter.png',
        '/images/../manifest.json',
        '..\\secret.png',
        '//evil.example/fan.png',
        'javascript:alert(1)',
        '/manifest.json',
        '/sw.js',
        '/robots.txt',
    ];
    for (const url of invalid) {
        assert.equal(validateImageUrlOrPath(url).valid, false, `expected invalid: ${url}`);
        assert.equal(isSafeAssetUrl(url), false, `expected isSafeAssetUrl false: ${url}`);
    }
});

test('getAllowlistedProjectAssets returns only safe image assets and supports search/folder filtering', () => {
    const payload = getAllowlistedProjectAssets();
    assert.ok(payload.assets.length > 50, `expected >50 project assets, got ${payload.assets.length}`);
    assert.ok(payload.folders.length >= 2);
    assert.ok(payload.customerOrigin.startsWith('http'));

    for (const item of payload.assets) {
        assert.match(item.url, /^\/.+\.(png|jpe?g|webp|svg|avif)$/i);
        assert.ok(!/^\/public\//i.test(item.url));
        assert.ok(!/src\/assets/i.test(item.url));
        assert.ok(!/^[a-z]:/i.test(item.url));
        assert.ok(!/manifest\.json|sw\.js|sitemap\.xml|robots\.txt/i.test(item.url));
    }

    const filtered = getAllowlistedProjectAssets({ search: 'plumbers' });
    assert.ok(filtered.assets.some((a) => a.url === '/project-assets/categories/plumbers.png'));

    assert.equal(resolveLocalAssetAlias('/images/categories/plumbers.png'), '/project-assets/categories/plumbers.png');
    const byFolder = getAllowlistedProjectAssets({ folder: filtered.assets[0].folder });
    assert.ok(byFolder.assets.length > 0);
    assert.ok(byFolder.assets.every((a) => a.folder === filtered.assets[0].folder));
});

test('getGlobalMedia supports scope=all, imagesOnly, folders, search, and never leaks secrets', async () => {
    const origResources = cloudinary.api.resources;
    const origFolders = cloudinary.api.root_folders;

    cloudinary.api.root_folders = async () => ({
        folders: [{ name: 'skillnear', path: 'skillnear' }, { name: 'banners', path: 'banners' }],
    });
    cloudinary.api.resources = async () => ({
        next_cursor: 'cursor-2',
        resources: [
            {
                asset_id: 'a1',
                public_id: 'skillnear/older-tap',
                secure_url: 'https://res.cloudinary.com/demo/image/upload/skillnear/older-tap.webp',
                folder: 'skillnear',
                resource_type: 'image',
                format: 'webp',
                bytes: 20480,
                width: 800,
                height: 600,
                created_at: '2026-01-01T10:00:00Z',
            },
            {
                asset_id: 'a2',
                public_id: 'banners/ac-hero',
                secure_url: 'https://res.cloudinary.com/demo/image/upload/banners/ac-hero.webp',
                asset_folder: 'banners',
                resource_type: 'image',
                format: 'webp',
                bytes: 40960,
                width: 1200,
                height: 600,
                created_at: '2026-02-01T10:00:00Z',
            },
            {
                asset_id: 'a3',
                public_id: 'skillnear/clip',
                secure_url: 'https://res.cloudinary.com/demo/video/upload/skillnear/clip.mp3',
                folder: 'skillnear',
                resource_type: 'video',
                format: 'mp3',
                bytes: 50000,
                created_at: '2026-03-01T10:00:00Z',
            },
        ],
    });

    try {
        const res = makeRes();
        await getGlobalMedia({ query: { scope: 'all', imagesOnly: 'true' } }, res);
        assert.equal(res.statusCode, 200);
        assert.equal(res.body.success, true);
        assert.equal(res.body.nextCursor, 'cursor-2');
        assert.deepEqual(res.body.resources.map((r) => r.public_id), [
            'banners/ac-hero',
            'skillnear/older-tap',
        ]); // newest first, video excluded
        assert.ok(res.body.folders.includes('banners'));
        assert.ok(res.body.folders.includes('skillnear'));
        const serialized = JSON.stringify(res.body);
        assert.ok(!serialized.includes('api_secret'));
        assert.ok(!serialized.includes('CLOUDINARY_API_SECRET'));

        const folderRes = makeRes();
        await getGlobalMedia({ query: { scope: 'all', imagesOnly: 'true', folder: 'banners', search: 'ac-hero' } }, folderRes);
        assert.deepEqual(folderRes.body.resources.map((r) => r.public_id), ['banners/ac-hero']);
    } finally {
        cloudinary.api.resources = origResources;
        cloudinary.api.root_folders = origFolders;
    }
});

test('getProjectAssets endpoint returns allowlisted manifest response', async () => {
    const res = makeRes();
    await getProjectAssets({ query: { search: 'carpenter' } }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.success, true);
    assert.ok(res.body.assets.length > 0);
});
