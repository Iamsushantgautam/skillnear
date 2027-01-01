import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
    detectMimeByMagicBytes,
    validateUploadBuffer,
    maskDocumentId,
    encryptDocumentBuffer,
    decryptDocumentBuffer,
} from '../utils/documentVault.js';
import {
    normalizeAndValidateLocations,
    validateAndPriceOfferings,
    validateCategoryConsultations,
    validateWeeklySchedule,
    validateDocumentChecklist,
    sanitizeApplicationForApplicant,
} from '../utils/providerApplicationHelpers.js';
import { resolveCatalogOfferingSelection } from '../utils/catalogHelpers.js';
import { generateApprovedApplicationPdf } from '../utils/applicationPdf.js';

const PDF_MAGIC = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n');
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
const JPG_MAGIC = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);
const WEBP_MAGIC = Buffer.from([0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50]);

describe('documentVault security helpers', () => {
    test('detects genuine PDF, PNG, JPEG, and WebP magic bytes and rejects spoofed files', () => {
        assert.equal(detectMimeByMagicBytes(PDF_MAGIC), 'application/pdf');
        assert.equal(detectMimeByMagicBytes(PNG_MAGIC), 'image/png');
        assert.equal(detectMimeByMagicBytes(JPG_MAGIC), 'image/jpeg');
        assert.equal(detectMimeByMagicBytes(WEBP_MAGIC), 'image/webp');
        assert.equal(detectMimeByMagicBytes(Buffer.from('<html><script>alert(1)</script></html>')), null);

        const spoof = validateUploadBuffer(Buffer.from('not really a pdf document at all'), 'application/pdf');
        assert.equal(spoof.valid, false);
        assert.equal(spoof.code, 'INVALID_MIME');

        const mismatch = validateUploadBuffer(PNG_MAGIC, 'application/pdf');
        assert.equal(mismatch.valid, false);
        assert.equal(mismatch.code, 'MIME_MISMATCH');

        const tooBig = validateUploadBuffer(Buffer.concat([PDF_MAGIC, Buffer.alloc(1024)]), 'application/pdf', 100);
        assert.equal(tooBig.valid, false);
        assert.equal(tooBig.code, 'FILE_TOO_LARGE');

        const validPdf = validateUploadBuffer(PDF_MAGIC, 'application/pdf');
        assert.equal(validPdf.valid, true);
        assert.equal(validPdf.mimeType, 'application/pdf');
    });

    test('masks Aadhaar, PAN, Driving Licence, and Voter ID identifiers', () => {
        assert.equal(maskDocumentId('aadhaar', '1234 5678 9012'), 'XXXX-XXXX-9012');
        assert.equal(maskDocumentId('pan', 'ABCDE1234F'), 'XXXXXX234F');
        assert.equal(maskDocumentId('driving_licence', 'UP3220190012345'), 'XXXXXXXX2345');
        assert.equal(maskDocumentId('voter_id', 'ABC1234567'), 'XXXXXX4567');
        assert.equal(maskDocumentId('aadhaar', ''), '');
    });

    test('encrypts and decrypts document buffers with AES-256-GCM and rejects tampering', () => {
        const key = crypto.randomBytes(32);
        const secretBytes = Buffer.from('%PDF-1.4 sensitive test payload');
        const encrypted = encryptDocumentBuffer(secretBytes, key);
        assert.notDeepEqual(encrypted, secretBytes);
        assert.ok(!encrypted.includes(Buffer.from('sensitive')));

        const decrypted = decryptDocumentBuffer(encrypted, key);
        assert.deepEqual(decrypted, secretBytes);

        // Flip one byte in ciphertext
        const tampered = Buffer.from(encrypted);
        tampered[tampered.length - 1] ^= 0xff;
        assert.throws(() => decryptDocumentBuffer(tampered, key));
    });
});

describe('providerApplicationHelpers validation & gating', () => {
    test('validates Lucknow PIN codes and blocks unsupported cities or invalid PINs', () => {
        const ok = normalizeAndValidateLocations([
            { state: 'Uttar Pradesh', city: 'Lucknow', pincode: '226010', localityName: 'Gomti Nagar', radiusKm: 8 },
        ]);
        assert.equal(ok.valid, true);
        assert.equal(ok.locations.length, 1);
        assert.equal(ok.locations[0].localityId, 'lucknow-226010-gomti-nagar');
        assert.equal(ok.locations[0].coordinates.type, 'Point');

        const badPin = normalizeAndValidateLocations([{ city: 'Lucknow', pincode: '2260', localityName: 'Gomti Nagar' }]);
        assert.equal(badPin.valid, false);

        const kanpur = normalizeAndValidateLocations([{ city: 'Kanpur', pincode: '208001', localityName: 'Swaroop Nagar' }]);
        assert.equal(kanpur.valid, false);
    });

    test('validates 4-level catalog offerings, enforces read-only fixed prices, and rejects archived services', () => {
        const categories = [{ _id: 'cat1', slug: 'plumbers', title: 'Plumbers', isActive: true }];
        const services = [
            {
                _id: 'srv1',
                categoryId: 'cat1',
                title: 'Bath Fittings',
                isActive: true,
                subServices: [
                    {
                        _id: 'sub1',
                        title: 'Shower Installation',
                        isActive: true,
                        variants: [
                            { _id: 'var1', title: 'Ceiling Mounted', priceInPaise: 20900, isActive: true },
                            { _id: 'var2', title: 'Old Archived Variant', priceInPaise: 9900, isActive: false },
                        ],
                    },
                ],
            },
            { _id: 'srvArchived', categoryId: 'cat1', title: 'Legacy Service', isActive: false },
        ];

        const ok = validateAndPriceOfferings(
            [
                {
                    categoryId: 'cat1',
                    serviceGroupId: 'srv1',
                    subServiceId: 'sub1',
                    variantId: 'var1',
                    bookingMode: 'BOTH',
                    fixedPriceInPaise: 100, // tampered by client — must be overridden by DB 20900
                    proposedFixedPriceInPaise: 24900,
                    hourlyRateInPaise: 35000,
                },
            ],
            { categories, services, allowedLocalityIds: ['lucknow-226010-gomti-nagar'] }
        );
        assert.equal(ok.valid, true);
        assert.equal(ok.offerings[0].fixedPriceInPaise, 20900);
        assert.equal(ok.offerings[0].proposedFixedPriceInPaise, 24900);
        assert.equal(ok.offerings[0].hourlyRateInPaise, 35000);

        const archivedSrv = validateAndPriceOfferings(
            [{ categoryId: 'cat1', serviceGroupId: 'srvArchived', bookingMode: 'FIXED_PRICE' }],
            { categories, services }
        );
        assert.equal(archivedSrv.valid, false);

        const archivedVar = validateAndPriceOfferings(
            [{ categoryId: 'cat1', serviceGroupId: 'srv1', subServiceId: 'sub1', variantId: 'var2', bookingMode: 'FIXED_PRICE' }],
            { categories, services }
        );
        assert.equal(archivedVar.valid, false);

        const tooLowRate = validateAndPriceOfferings(
            [{ categoryId: 'cat1', serviceGroupId: 'srv1', subServiceId: 'sub1', variantId: 'var1', bookingMode: 'HOURLY_PROVIDER', hourlyRateInPaise: 2000 }],
            { categories, services }
        );
        assert.equal(tooLowRate.valid, false);

        const multiCat = validateAndPriceOfferings(
            [
                { categoryId: 'cat1', serviceGroupId: 'srv1', subServiceId: 'sub1', variantId: 'var1', bookingMode: 'FIXED_PRICE' },
                { categoryId: 'cat2', serviceGroupId: 'srv2', bookingMode: 'FIXED_PRICE' },
            ],
            {
                categories: [
                    ...categories,
                    { _id: 'cat2', slug: 'electricians', title: 'Electricians', isActive: true },
                ],
                services: [
                    ...services,
                    { _id: 'srv2', categoryId: 'cat2', title: 'Fans', price: 199, isActive: true },
                ],
            }
        );
        assert.equal(multiCat.valid, true);
        assert.deepEqual(new Set(multiCat.offerings.map((o) => String(o.categoryId))), new Set(["cat1", "cat2"]));
    });

    test('resolveCatalogOfferingSelection rejects non-DB, inactive, unapproved, and mismatched hierarchy entries', () => {
        const categories = [
            { _id: 'cat1', slug: 'carpenters', name: 'Carpenters', isActive: true },
            { _id: 'cat2', slug: 'plumbers', name: 'Plumbers', isActive: true },
            { _id: 'catOff', slug: 'disabled', name: 'Disabled', isActive: false },
        ];
        const services = [
            {
                _id: 'srvDoor',
                categoryId: 'cat1',
                title: 'Door',
                isActive: true,
                isApproved: true,
                subServices: [
                    {
                        _id: 'subMinor',
                        slug: 'minor-door',
                        title: 'Minor wooden door repair',
                        isActive: true,
                        variants: [
                            { _id: 'varHinge', slug: 'hinge', title: 'Hinge adjustment', priceInPaise: 19900, isActive: true, isAvailable: true },
                            { _id: 'varOff', slug: 'old', title: 'Removed', priceInPaise: 9900, isActive: true, isAvailable: false },
                        ],
                    },
                    {
                        _id: 'subNoVar',
                        slug: 'clothes-hanger',
                        title: 'Clothes hanger',
                        isActive: true,
                        priceInPaise: 14900,
                        variants: [],
                    },
                    {
                        _id: 'subOff',
                        slug: 'inactive-sub',
                        title: 'Inactive sub',
                        isActive: false,
                        variants: [],
                    },
                ],
            },
            {
                _id: 'srvFlat',
                categoryId: 'cat2',
                title: 'Pipe Repair',
                isActive: true,
                isApproved: true,
                variants: [
                    { _id: 'f1', name: 'Small leak', priceInPaise: 25000, isActive: true, isAvailable: true },
                ],
            },
            {
                _id: 'srvStandalone',
                categoryId: 'cat2',
                title: 'Inspection',
                isActive: true,
                isApproved: true,
                priceInPaise: 9900,
            },
            {
                _id: 'srvUnapproved',
                categoryId: 'cat1',
                title: 'Pending Service',
                isActive: true,
                isApproved: false,
            },
            {
                _id: 'srvDisabledCat',
                categoryId: 'catOff',
                title: 'Orphaned Service',
                isActive: true,
                isApproved: true,
            },
        ];

        // Unknown / unapproved / disabled-category service
        assert.equal(resolveCatalogOfferingSelection({ categoryId: 'cat1', serviceGroupId: 'srvFake' }, { categories, services }).code, 'INVALID_SERVICE');
        assert.equal(resolveCatalogOfferingSelection({ categoryId: 'cat1', serviceGroupId: 'srvUnapproved' }, { categories, services }).code, 'INVALID_SERVICE');
        assert.equal(resolveCatalogOfferingSelection({ categoryId: 'catOff', serviceGroupId: 'srvDisabledCat' }, { categories, services }).code, 'INVALID_CATEGORY');

        // Category mismatch between caller and DB
        assert.equal(resolveCatalogOfferingSelection({ categoryId: 'cat2', serviceGroupId: 'srvDoor', subServiceId: 'subNoVar', variantId: 'base' }, { categories, services }).code, 'CATEGORY_MISMATCH');

        // Strict onboarding/hourly mode: cannot skip sub-service or variant
        assert.equal(resolveCatalogOfferingSelection({ categoryId: 'cat1', serviceGroupId: 'srvDoor', subServiceId: '', variantId: 'base' }, { categories, services }).code, 'INVALID_SUB_SERVICE');
        assert.equal(resolveCatalogOfferingSelection({ categoryId: 'cat1', serviceGroupId: 'srvDoor', subServiceId: 'subMinor', variantId: 'base' }, { categories, services }).code, 'INVALID_VARIANT');
        assert.equal(resolveCatalogOfferingSelection({ categoryId: 'cat1', serviceGroupId: 'srvDoor', subServiceId: 'subMinor', variantId: 'fakeVar' }, { categories, services }).code, 'INVALID_VARIANT');
        assert.equal(resolveCatalogOfferingSelection({ categoryId: 'cat1', serviceGroupId: 'srvDoor', subServiceId: 'subMinor', variantId: 'varOff' }, { categories, services }).code, 'INVALID_VARIANT');
        assert.equal(resolveCatalogOfferingSelection({ categoryId: 'cat1', serviceGroupId: 'srvDoor', subServiceId: 'subOff', variantId: 'base' }, { categories, services }).code, 'INVALID_SUB_SERVICE');
        assert.equal(resolveCatalogOfferingSelection({ categoryId: 'cat1', serviceGroupId: 'srvDoor', subServiceId: 'subNoVar', variantId: 'madeUpVar' }, { categories, services }).code, 'INVALID_VARIANT');

        // Flat variants & standalone service reject bogus subServiceId/variantId
        assert.equal(resolveCatalogOfferingSelection({ categoryId: 'cat2', serviceGroupId: 'srvFlat', variantId: 'base' }, { categories, services }).code, 'INVALID_VARIANT');
        assert.equal(resolveCatalogOfferingSelection({ categoryId: 'cat2', serviceGroupId: 'srvFlat', subServiceId: 'fake', variantId: 'f1' }, { categories, services }).code, 'INVALID_SUB_SERVICE');
        assert.equal(resolveCatalogOfferingSelection({ categoryId: 'cat2', serviceGroupId: 'srvStandalone', subServiceId: 'fake' }, { categories, services }).code, 'INVALID_SUB_SERVICE');
        assert.equal(resolveCatalogOfferingSelection({ categoryId: 'cat2', serviceGroupId: 'srvStandalone', variantId: 'fake' }, { categories, services }).code, 'INVALID_VARIANT');

        // Valid strict DB selections succeed with canonical titles and DB prices
        const okVar = resolveCatalogOfferingSelection(
            { categoryId: 'cat1', serviceGroupId: 'srvDoor', subServiceId: 'subMinor', variantId: 'varHinge' },
            { categories, services }
        );
        assert.equal(okVar.valid, true);
        assert.equal(okVar.fixedPriceInPaise, 19900);
        assert.equal(okVar.canonicalTitle, 'Minor wooden door repair — Hinge adjustment');

        const okSub = resolveCatalogOfferingSelection(
            { categoryId: 'cat1', serviceGroupId: 'srvDoor', subServiceId: 'subNoVar', variantId: '' },
            { categories, services }
        );
        assert.equal(okSub.valid, true);
        assert.equal(okSub.variantId, 'base');
        assert.equal(okSub.fixedPriceInPaise, 14900);

        // Composite selector mode (ProviderCatalogSelector)
        const okComp = resolveCatalogOfferingSelection(
            { categoryId: 'cat1', serviceId: 'srvDoor', variantId: 'subMinor::varHinge' },
            { categories, services, allowParentGroupBase: true, matchCompositeVariantKey: true }
        );
        assert.equal(okComp.valid, true);
        assert.equal(okComp.canonicalTitle, 'Minor wooden door repair — Hinge adjustment');

        const okCompBase = resolveCatalogOfferingSelection(
            { categoryId: 'cat1', serviceId: 'srvDoor', variantId: 'base' },
            { categories, services, allowParentGroupBase: true, matchCompositeVariantKey: true }
        );
        assert.equal(okCompBase.valid, true);

        const badCompParentWithVars = resolveCatalogOfferingSelection(
            { categoryId: 'cat1', serviceId: 'srvDoor', variantId: 'subMinor' },
            { categories, services, allowParentGroupBase: true, matchCompositeVariantKey: true }
        );
        assert.equal(badCompParentWithVars.valid, false);

        const badCompFake = resolveCatalogOfferingSelection(
            { categoryId: 'cat1', serviceId: 'srvDoor', variantId: 'fake-custom-variant' },
            { categories, services, allowParentGroupBase: true, matchCompositeVariantKey: true }
        );
        assert.equal(badCompFake.valid, false);
    });

    test('validates category consultations and weekly working schedule', () => {
        const categories = [
            { _id: 'cat1', slug: 'plumbers', title: 'Plumbers', isActive: true },
            { _id: 'cat2', slug: 'electricians', title: 'Electricians', isActive: true },
        ];
        const cOk = validateCategoryConsultations(
            [{ categoryId: 'cat1', enabled: true, feeInPaise: 9900, description: 'On-site inspection' }],
            { categories, allowedCategoryId: 'cat1' }
        );
        assert.equal(cOk.valid, true);
        assert.equal(cOk.consultations[0].feeInPaise, 9900);

        const cMismatch = validateCategoryConsultations(
            [{ categoryId: 'cat2', enabled: true, feeInPaise: 9900 }],
            { categories, allowedCategoryId: 'cat1' }
        );
        assert.equal(cMismatch.valid, false);

        const cIdSlugMismatch = validateCategoryConsultations(
            [{ categoryId: 'cat1', categorySlug: 'electricians', enabled: true, feeInPaise: 9900 }],
            { categories }
        );
        assert.equal(cIdSlugMismatch.valid, false);

        const cFakeCat = validateCategoryConsultations(
            [{ categoryId: 'catFake', categorySlug: 'plumbers', enabled: true, feeInPaise: 9900 }],
            { categories }
        );
        assert.equal(cFakeCat.valid, false);

        const cMulti = validateCategoryConsultations(
            [
                { categoryId: 'cat1', enabled: true, feeInPaise: 9900 },
                { categoryId: 'cat2', enabled: true, feeInPaise: 9900 },
            ],
            { categories }
        );
        assert.equal(cMulti.valid, false);

        const cBad = validateCategoryConsultations(
            [{ categoryId: 'cat1', enabled: true, feeInPaise: -50 }],
            { categories }
        );
        assert.equal(cBad.valid, false);

        const sOk = validateWeeklySchedule([
            { dayOfWeek: 1, isAvailable: true, startHour: '09:00', endHour: '18:00' },
            { dayOfWeek: 2, isAvailable: true, startHour: '10:00', endHour: '19:00' },
            { dayOfWeek: 3, isAvailable: false, startHour: '09:00', endHour: '18:00' },
            { dayOfWeek: 4, isAvailable: false, startHour: '09:00', endHour: '18:00' },
            { dayOfWeek: 5, isAvailable: false, startHour: '09:00', endHour: '18:00' },
            { dayOfWeek: 6, isAvailable: false, startHour: '09:00', endHour: '18:00' },
            { dayOfWeek: 0, isAvailable: false, startHour: '09:00', endHour: '18:00' },
        ]);
        assert.equal(sOk.valid, true);
        assert.equal(sOk.schedule.length, 7);

        const sBadOrder = validateWeeklySchedule([
            { dayOfWeek: 1, isAvailable: true, startHour: '18:00', endHour: '09:00' },
        ]);
        assert.equal(sBadOrder.valid, false);

        const sNone = validateWeeklySchedule([0, 1, 2, 3, 4, 5, 6].map((d) => ({ dayOfWeek: d, isAvailable: false })));
        assert.equal(sNone.valid, false);
    });

    test('accepts any one configured identity document rather than requiring all types', () => {
        const cfg = { requireIdentityDocument: true, acceptedIdentityDocTypes: ['aadhaar', 'pan', 'driving_licence'] };
        assert.equal(validateDocumentChecklist([], cfg).valid, false);
        assert.equal(validateDocumentChecklist([{ docType: 'skill_certificate' }], cfg).valid, false);
        assert.equal(validateDocumentChecklist([{ docType: 'driving_licence' }], cfg).valid, true);
    });

    test('hides full preview & PDF while pending/under review and strips storageKey always', () => {
        const raw = {
            _id: 'app1',
            applicationNumber: 'SN-APP-2026-ABCDEF',
            revision: 1,
            status: 'PENDING_REVIEW',
            personalDetails: { fullName: 'Ravi Verma', email: 'ravi@example.com' },
            documents: [{ _id: 'd1', docType: 'aadhaar', maskedId: 'XXXX-XXXX-9012', storageKey: 'secret.enc', mimeType: 'application/pdf', originalName: 'id.pdf', sizeBytes: 1234 }],
            selectedOfferings: [{ categoryName: 'Plumbers', serviceGroupTitle: 'Bath Fittings' }],
            submittedAt: new Date(),
        };

        const pendingView = sanitizeApplicationForApplicant(raw);
        assert.equal(pendingView.previewHidden, true);
        assert.equal(pendingView.canDownloadPdf, false);
        assert.equal(pendingView.personalDetails, undefined);
        assert.equal(pendingView.documents, undefined);

        const approvedView = sanitizeApplicationForApplicant({
            ...raw,
            status: 'APPROVED',
            approvalDate: new Date(),
        });
        assert.equal(approvedView.canDownloadPdf, true);
        assert.equal(approvedView.documents[0].storageKey, undefined);
        assert.equal(approvedView.documents[0].maskedId, 'XXXX-XXXX-9012');
    });
});

describe('generateApprovedApplicationPdf', () => {
    test('produces valid PDF 1.4 with application summary and excludes raw identity numbers', () => {
        const pdf = generateApprovedApplicationPdf({
            applicationNumber: 'SN-APP-2026-TEST01',
            revision: 2,
            submittedAt: '2026-12-20T10:00:00.000Z',
            approvalDate: '2026-12-29T10:00:00.000Z',
            personalDetails: {
                fullName: 'Ravi Verma',
                email: 'ravi@example.com',
                phone: '9876543210',
            },
            professionalDetails: {
                title: 'Certified Plumber',
                experienceYears: 6,
                description: 'Bathroom fitting and shower installation specialist in Lucknow.',
            },
            serviceLocations: [
                { localityName: 'Gomti Nagar', city: 'Lucknow', state: 'Uttar Pradesh', pincode: '226010', radiusKm: 8 },
            ],
            selectedOfferings: [
                {
                    categoryName: 'Plumbers',
                    serviceGroupTitle: 'Bath Fittings',
                    subServiceTitle: 'Shower Installation',
                    variantTitle: 'Ceiling Mounted',
                    bookingMode: 'BOTH',
                    fixedPriceInPaise: 20900,
                    hourlyRateInPaise: 35000,
                },
            ],
            documents: [
                { docType: 'aadhaar', label: 'Aadhaar Card', maskedId: 'XXXX-XXXX-9012', verificationStatus: 'verified' },
            ],
        });

        const text = pdf.toString('latin1');
        assert.ok(text.startsWith('%PDF-1.4'));
        assert.ok(text.includes('xref'));
        assert.ok(text.includes('%%EOF'));
        assert.ok(text.includes('SN-APP-2026-TEST01'));
        assert.ok(text.includes('Shower Installation'));
        assert.ok(text.includes('INR 209/service'));
        assert.ok(text.includes('INR 350/hour'));
        assert.ok(text.includes('XXXX-XXXX-9012'));
    });
});
