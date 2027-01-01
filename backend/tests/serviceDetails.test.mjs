import test from 'node:test';
import assert from 'node:assert/strict';
import {
    validateServiceDetailInput,
    buildDetailGallery,
    buildPublicDetailSections,
} from '../utils/serviceDetailHelpers.js';

test('validateServiceDetailInput orders gallery, enforces single cover, rejects unsafe URLs', () => {
    const valid = validateServiceDetailInput({
        displayDescription: 'Detailed inspection & repair',
        galleryImages: [
            { url: 'https://example.com/a.jpg', alt: 'A', isCover: false, displayOrder: 2 },
            { url: 'https://example.com/b.jpg', alt: 'B', isCover: true, displayOrder: 0 },
        ],
        howItWorks: {
            visible: true,
            title: 'Our process',
            displayOrder: 2,
            steps: [
                { title: 'Book slot', description: 'Pick a time', displayOrder: 1 },
                { title: 'Inspection', description: 'Assess issue', image: 'https://example.com/step.jpg', displayOrder: 0 },
            ],
        },
        ourPromises: {
            visible: true,
            title: 'Assurances',
            displayOrder: 1,
            items: [{ title: 'Transparent pricing', icon: 'wallet' }],
        },
        faqs: {
            visible: true,
            items: [{ question: 'Do I pay upfront?', answer: 'No, pay after confirmation.' }],
        },
    });

    assert.equal(valid.isValid, true);
    assert.equal(valid.data.galleryImages.length, 2);
    assert.equal(valid.data.galleryImages[0].url, 'https://example.com/b.jpg');
    assert.equal(valid.data.galleryImages[0].isCover, true);
    assert.equal(valid.data.galleryImages[1].isCover, false);
    assert.equal(valid.data.howItWorks.steps[0].title, 'Inspection');
    assert.equal(valid.data.ourPromises.items[0].icon, 'wallet');

    const bad = validateServiceDetailInput({
        galleryImages: [{ url: 'javascript:alert(1)' }],
        faqs: { items: [{ question: 'Missing answer', answer: '' }] },
    });
    assert.equal(bad.isValid, false);
    assert.ok(bad.errors['galleryImages.0']);
    assert.ok(bad.errors['faqs.items.0']);
});

test('buildDetailGallery prefers admin gallery, falls back to secondary->primary, or empty', () => {
    const withGallery = buildDetailGallery(
        {
            galleryImages: [
                { url: 'https://example.com/2.jpg', isCover: false, displayOrder: 0 },
                { url: 'https://example.com/1.jpg', isCover: true, displayOrder: 1 },
            ],
        },
        { title: 'Tap', image: 'https://example.com/p.jpg', secondaryImage: 'https://example.com/s.jpg' }
    );
    assert.deepEqual(withGallery.map((g) => g.url), ['https://example.com/1.jpg', 'https://example.com/2.jpg']);

    const fallback = buildDetailGallery(null, {
        title: 'Tap',
        image: 'https://example.com/p.jpg',
        secondaryImage: 'https://example.com/s.jpg',
    });
    assert.deepEqual(fallback.map((g) => g.url), ['https://example.com/s.jpg', 'https://example.com/p.jpg']);

    const empty = buildDetailGallery(null, { title: 'No image', image: '', secondaryImage: '' });
    assert.deepEqual(empty, []);
});

test('buildPublicDetailSections omits hidden/empty sections and respects displayOrder without fake data', () => {
    const sections = buildPublicDetailSections(
        {
            howItWorks: {
                visible: true,
                title: 'Process',
                displayOrder: 3,
                steps: [{ title: 'Step 1', description: 'Inspect', displayOrder: 0 }],
            },
            topTechnicians: {
                visible: true,
                title: 'Technicians',
                displayOrder: 1,
                headline: '',
                description: '',
                image: '',
                showEligibleProviders: true,
            },
            ourPromises: {
                visible: false,
                title: 'Hidden',
                displayOrder: 0,
                items: [{ title: 'Should hide' }],
            },
            faqs: {
                visible: true,
                title: 'FAQs',
                displayOrder: 2,
                items: [],
            },
            reviews: {
                visible: true,
                title: 'Reviews',
                displayOrder: 4,
            },
        },
        { eligibleProviders: [], reviews: [] }
    );

    // Only howItWorks has content and is visible; topTechnicians has no image, ourPromises is hidden, faqs & reviews empty
    assert.deepEqual(sections.map((s) => s.key), ['howItWorks']);

    // Even with headline/description/providers, topTechnicians stays hidden when no image is uploaded
    const noImg = buildPublicDetailSections(
        {
            topTechnicians: {
                visible: true,
                title: 'Top technicians',
                displayOrder: 0,
                headline: 'Verified experts',
                description: 'Background checked',
                image: '',
                showEligibleProviders: true,
            },
        },
        { eligibleProviders: [{ _id: 'p1', name: 'Ravi' }], reviews: [] }
    );
    assert.deepEqual(noImg, []);

    // When an admin uploads a technician graphic and leaves it visible, emit image-only (no profiles/cards)
    const ordered = buildPublicDetailSections(
        {
            howItWorks: { visible: true, title: 'Process', displayOrder: 2, steps: [{ title: 'S1', displayOrder: 0 }] },
            topTechnicians: {
                visible: true,
                title: 'Top technicians',
                displayOrder: 0,
                headline: 'Ignored legacy text',
                description: 'Ignored legacy desc',
                image: 'https://example.com/tech.jpg',
                showEligibleProviders: true,
            },
            ourPromises: { visible: true, title: 'Promises', displayOrder: 1, items: [{ title: 'P1', displayOrder: 0 }] },
            reviews: { visible: true, title: 'Reviews', displayOrder: 3 },
        },
        { eligibleProviders: [{ _id: 'p1', name: 'Ravi' }], reviews: [{ _id: 'r1', rating: 5, comment: 'Great' }] }
    );
    assert.deepEqual(ordered.map((s) => s.key), ['topTechnicians', 'ourPromises', 'howItWorks', 'reviews']);
    assert.deepEqual(ordered[0], {
        key: 'topTechnicians',
        title: 'Top technicians',
        displayOrder: 0,
        image: 'https://example.com/tech.jpg',
    });
});
