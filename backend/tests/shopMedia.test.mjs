import test from 'node:test';
import assert from 'node:assert/strict';
import {
    SHOP_MAX_IMAGES,
    SHOP_MAX_IMAGE_BYTES,
    SHOP_MAX_TOTAL_BYTES,
    SHOP_IMAGE_MAX_EDGE_PX,
    validateShopImagesInput,
} from '../utils/shopMedia.js';

test('shop media defaults enforce 5 photos, 2 MB/file, 10 MB total, 1600px max edge', () => {
    assert.equal(SHOP_MAX_IMAGES, 5);
    assert.equal(SHOP_MAX_IMAGE_BYTES, 2 * 1024 * 1024);
    assert.equal(SHOP_MAX_TOTAL_BYTES, 10 * 1024 * 1024);
    assert.equal(SHOP_IMAGE_MAX_EDGE_PX, 1600);
});

test('validateShopImagesInput supports 0 photos and legacy single image string', () => {
    assert.deepEqual(validateShopImagesInput({}), { images: [], code: null, error: null });
    assert.deepEqual(validateShopImagesInput({ images: [] }), { images: [], code: null, error: null });
    assert.deepEqual(validateShopImagesInput({ image: 'https://cdn.example.com/old.webp' }), {
        images: ['https://cdn.example.com/old.webp'],
        code: null,
        error: null,
    });
});

test('validateShopImagesInput preserves order and applies coverIndex / coverImage', () => {
    const urls = [
        'https://cdn.example.com/a.webp',
        'https://cdn.example.com/b.webp',
        'https://cdn.example.com/c.webp',
    ];
    assert.deepEqual(validateShopImagesInput({ images: urls, coverIndex: 2 }).images, [
        'https://cdn.example.com/c.webp',
        'https://cdn.example.com/a.webp',
        'https://cdn.example.com/b.webp',
    ]);
    assert.deepEqual(
        validateShopImagesInput({ images: urls, coverImage: 'https://cdn.example.com/b.webp' }).images,
        [
            'https://cdn.example.com/b.webp',
            'https://cdn.example.com/a.webp',
            'https://cdn.example.com/c.webp',
        ]
    );
});

test('validateShopImagesInput rejects more than 5 photos and unsafe URLs', () => {
    const six = Array.from({ length: 6 }, (_, i) => `https://cdn.example.com/${i}.webp`);
    const tooMany = validateShopImagesInput({ images: six });
    assert.equal(tooMany.code, 'TOO_MANY_IMAGES');

    for (const bad of ['javascript:alert(1)', '//evil.com/x.png', '/images/../secret.png']) {
        const res = validateShopImagesInput({ images: [bad] });
        assert.equal(res.code, 'INVALID_IMAGE_URL');
    }
});

test('validateShopImagesInput deduplicates duplicate URLs cleanly', () => {
    const res = validateShopImagesInput({
        images: [
            'https://cdn.example.com/a.webp',
            'https://cdn.example.com/a.webp',
            'https://cdn.example.com/b.webp',
        ],
    });
    assert.equal(res.error, null);
    assert.deepEqual(res.images, [
        'https://cdn.example.com/a.webp',
        'https://cdn.example.com/b.webp',
    ]);
});
