import test from 'node:test';
import assert from 'node:assert/strict';
import {
    MAX_COVER_BANNER_IMAGES,
    MAX_PROCESS_IMAGES,
    buildCoverBanner,
    buildPublicDetailSections,
    normalizeBannerSlides,
    validateServiceDetailInput,
} from '../utils/serviceDetailHelpers.js';

test('coverBanner supports 0, 1, and multiple ordered slides with captions and rejects unsafe URLs', () => {
    // 0 slides -> disabled even when flag is true
    const emptyRes = buildCoverBanner({ coverBanner: { enabled: true, images: [] } });
    assert.equal(emptyRes.enabled, false);
    assert.equal(emptyRes.images.length, 0);

    // 1 slide while enabled: false -> disabled
    const offRes = buildCoverBanner({
        coverBanner: {
            enabled: false,
            images: [{ url: '/images/cover.webp', alt: 'Cover', title: 'Fast fix', displayOrder: 0 }],
        },
    });
    assert.equal(offRes.enabled, false);
    assert.equal(offRes.images.length, 1);

    // Multiple ordered slides with captions
    const multi = validateServiceDetailInput({
        coverBanner: {
            enabled: true,
            images: [
                { url: 'https://cdn.example.com/2.jpg', title: 'Second', description: 'Desc 2', alt: 'Alt 2', displayOrder: 2 },
                { url: 'https://cdn.example.com/1.jpg', title: 'First', description: 'Desc 1', alt: 'Alt 1', displayOrder: 0 },
            ],
        },
    });
    assert.equal(multi.isValid, true);
    assert.equal(multi.data.coverBanner.enabled, true);
    assert.deepEqual(multi.data.coverBanner.images.map((s) => s.title), ['First', 'Second']);
    assert.deepEqual(multi.data.coverBanner.images.map((s) => s.displayOrder), [0, 1]);

    // Unsafe URL rejected
    const bad = validateServiceDetailInput({
        coverBanner: {
            enabled: true,
            images: [{ url: 'javascript:alert(1)', alt: 'bad' }],
        },
    });
    assert.equal(bad.isValid, false);
    assert.ok(bad.errors['coverBanner.images.0.url']);

    // Over max count rejected
    const tooMany = validateServiceDetailInput({
        coverBanner: {
            enabled: true,
            images: Array.from({ length: MAX_COVER_BANNER_IMAGES + 1 }, (_, i) => ({
                url: `https://cdn.example.com/${i}.jpg`,
            })),
        },
    });
    assert.equal(tooMany.isValid, false);
    assert.ok(tooMany.errors['coverBanner.images']);
});

test('howItWorks images backfill legacy single image, stay independent from steps, and clear when removed', () => {
    // Legacy single image backfills into images[0] without data loss
    const backfilled = normalizeBannerSlides([], '/images/legacy-process.webp');
    assert.equal(backfilled.length, 1);
    assert.equal(backfilled[0].url, '/images/legacy-process.webp');

    const legacySections = buildPublicDetailSections({
        howItWorks: {
            visible: true,
            title: 'Working Process',
            displayOrder: 1,
            image: '/images/legacy-process.webp',
            imagesEnabled: true,
            images: [],
            steps: [{ title: 'Inspect', description: 'Check unit', displayOrder: 0 }],
        },
    });
    assert.equal(legacySections.length, 1);
    assert.equal(legacySections[0].steps.length, 1);
    assert.equal(legacySections[0].images.length, 1);
    assert.equal(legacySections[0].images[0].url, '/images/legacy-process.webp');

    // Disabling imagesEnabled hides gallery while keeping steps intact
    const stepsOnly = buildPublicDetailSections({
        howItWorks: {
            visible: true,
            title: 'Working Process',
            displayOrder: 1,
            image: '/images/legacy-process.webp',
            imagesEnabled: false,
            images: [{ url: 'https://cdn.example.com/p1.jpg', displayOrder: 0 }],
            steps: [{ title: 'Inspect', description: 'Check unit', displayOrder: 0 }],
        },
    });
    assert.equal(stepsOnly.length, 1);
    assert.equal(stepsOnly[0].steps.length, 1);
    assert.equal(stepsOnly[0].images.length, 0);

    // Explicit empty images[] clears legacy image so deleted slides stay hidden
    const cleared = validateServiceDetailInput({
        howItWorks: {
            visible: true,
            title: 'Working Process',
            image: '/images/legacy-process.webp',
            imagesEnabled: true,
            images: [],
            steps: [{ title: 'Step 1', description: 'Do work' }],
        },
    });
    assert.equal(cleared.isValid, true);
    assert.equal(cleared.data.howItWorks.images.length, 0);
    assert.equal(cleared.data.howItWorks.image, '');

    // Over max process images rejected
    const tooManyProcess = validateServiceDetailInput({
        howItWorks: {
            images: Array.from({ length: MAX_PROCESS_IMAGES + 1 }, (_, i) => ({
                url: `https://cdn.example.com/p${i}.jpg`,
            })),
        },
    });
    assert.equal(tooManyProcess.isValid, false);
    assert.ok(tooManyProcess.errors['howItWorks.images']);
});
