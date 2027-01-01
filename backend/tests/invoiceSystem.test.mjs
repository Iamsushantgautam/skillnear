import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
    serializeBooking,
    getActualDurationMinutes,
    parseDurationTextToMinutes,
} from '../utils/bookingSerializer.js';
import {
    isBookingEligibleForInvoice,
    buildInvoiceSnapshotFromBooking,
    issueInvoiceForBooking,
    enrichInvoiceForDisplay,
} from '../services/invoiceService.js';
import { generateInvoicePdfBuffer } from '../utils/invoicePdfGenerator.js';

describe('bookingSerializer & invoice system', () => {
    it('distinguishes completed+unpaid from paid, strips OTP secrets, and computes real durations only', () => {
        const booking = {
            _id: '67f000000000000000000001',
            serviceOrderId: '8492061735624810',
            status: 'completed',
            paymentStatus: 'unpaid',
            paymentMethod: 'cash_on_delivery',
            subtotal: 348,
            tax: 17.4,
            totalPrice: 365.4,
            serviceOtpHash: 'secret-hash',
            serviceOtpEncrypted: 'secret-enc',
            items: [
                {
                    serviceTitle: 'Tap & Mixer',
                    variantName: 'Tap Repair',
                    quantity: 1,
                    unitPrice: 149,
                    lineTotal: 149,
                    duration: '45 min',
                },
            ],
        };

        const out = serializeBooking(booking);
        assert.equal(out.serviceId, '8492061735624810');
        assert.equal(out.serviceOtpHash, undefined);
        assert.equal(out.serviceOtpEncrypted, undefined);
        assert.equal(out.paymentSummary.status, 'unpaid');
        assert.equal(out.paymentSummary.amountPaidPaise, 0);
        assert.equal(out.paymentSummary.outstandingPaise, 36540);
        assert.equal(out.duration.actualMinutes, null); // never fabricated
        assert.equal(out.duration.estimatedMinutes, 45);
        assert.equal(out.invoiceIssued, false);
        assert.equal(parseDurationTextToMinutes('1 hr 30 min'), 90);
        assert.equal(
            getActualDurationMinutes({
                serviceOtpVerifiedAt: '2026-12-29T10:00:00Z',
                completedAt: '2026-12-29T11:30:00Z',
            }),
            90
        );
    });

    it('issues one sequential invoice idempotently and builds accurate paise snapshot', async () => {
        const invoices = new Map();
        const counterState = { seq: 0 };
        const fakeBooking = {
            _id: 'bk-100',
            serviceOrderId: '8492061735624810',
            user: { _id: 'u1', name: 'Asha', email: 'asha@example.com' },
            provider: { _id: 'p1', name: 'Rohan' },
            service: { title: 'Plumbers', categoryId: { name: 'Plumbers' } },
            bookingMode: 'FIXED_PRICE',
            status: 'completed',
            paymentStatus: 'paid',
            paymentMode: 'Cash',
            subtotal: 348,
            subtotalPaise: 34800,
            tax: 17.4,
            taxPaise: 1740,
            totalPrice: 365.4,
            totalPricePaise: 36540,
            date: new Date('2026-12-29T09:00:00Z'),
            serviceOtpVerifiedAt: new Date('2026-12-29T10:00:00Z'),
            completedAt: new Date('2026-12-29T11:05:00Z'),
            address: { locality: 'Madiyanva', city: 'Lucknow', pincode: '226001' },
            items: [
                {
                    serviceItemId: '8492061735624810-01',
                    serviceTitle: 'Tap & Mixer',
                    variantName: 'Tap Repair',
                    quantity: 1,
                    unitPrice: 149,
                    lineTotal: 149,
                },
                {
                    serviceItemId: '8492061735624810-02',
                    serviceTitle: 'Toilet',
                    variantName: 'Flush Tank Repair',
                    quantity: 1,
                    unitPrice: 199,
                    lineTotal: 199,
                },
            ],
        };

        assert.equal(isBookingEligibleForInvoice({ status: 'pending', paymentStatus: 'pending' }), false);
        assert.equal(isBookingEligibleForInvoice(fakeBooking), true);

        const models = {
            BookingModel: {
                exists: async () => false,
                updateOne: async () => ({ matchedCount: 1 }),
            },
            CounterModel: {
                findOneAndUpdate: async () => {
                    counterState.seq += 1;
                    return { seq: counterState.seq };
                },
            },
            InvoiceModel: {
                findOne: async ({ bookingId }) => invoices.get(bookingId) || null,
                create: async (doc) => {
                    const created = { _id: `inv-${doc.bookingId}`, ...doc };
                    invoices.set(doc.bookingId, created);
                    return created;
                },
            },
        };

        const first = await issueInvoiceForBooking(fakeBooking, models);
        const second = await issueInvoiceForBooking(fakeBooking, models);
        assert.equal(first.invoiceNumber, 'INV-2026-000001');
        assert.equal(second.invoiceNumber, 'INV-2026-000001');
        assert.equal(counterState.seq, 1);
        assert.equal(first.serviceId, '8492061735624810');
        assert.equal(first.items.length, 2);
        assert.equal(first.actualDurationMinutes, 65);
        assert.equal(first.outstandingPaise, 0);

        const snap = buildInvoiceSnapshotFromBooking(fakeBooking, 'INV-2026-000001');
        assert.equal(snap.totalDuePaise, 36540);
    });

    it('generates a valid multi-page A4 black-and-white PDF with repeated table headers', () => {
        const items = Array.from({ length: 24 }, (_, idx) => ({
            serviceItemId: `8492061735624810-${String(idx + 1).padStart(2, '0')}`,
            title: `Detailed Plumbing Maintenance Service Item Number ${idx + 1} With Long Description`,
            variant: 'Standard Variant',
            quantity: 1,
            unitRatePaise: 15000,
            durationLabel: '30 min',
            amountPaise: 15000,
        }));

        const pdf = generateInvoicePdfBuffer({
            invoiceNumber: 'INV-2026-000001',
            serviceId: '8492061735624810',
            issuedAt: '2026-12-29T12:00:00Z',
            issuer: { businessName: 'SkillNear', supportEmail: 'support@skillnear.in', address: 'Lucknow, UP' },
            customerSnapshot: { name: 'Asha Verma', email: 'asha@example.com', address: 'Madiyanva, Lucknow, 226001' },
            providerSnapshot: { name: 'Rohan Sharma' },
            categoryName: 'Plumbers',
            bookingMode: 'FIXED_PRICE',
            serviceDate: '2026-12-29T09:00:00Z',
            actualDurationMinutes: 90,
            items,
            subtotalPaise: 360000,
            discountPaise: 10000,
            platformFeePaise: 5000,
            taxPaise: 17500,
            totalDuePaise: 372500,
            amountPaidPaise: 300000,
            outstandingPaise: 72500,
            refundedPaise: 0,
            paymentMethod: 'Online',
            paymentStatus: 'unpaid',
            paymentReference: 'PAY-REF-9912',
        });

        const text = pdf.toString('latin1');
        assert.ok(text.startsWith('%PDF-1.4'));
        assert.ok(text.includes('%%EOF'));
        assert.ok(text.includes('INV-2026-000001'));
        assert.ok(text.includes('8492061735624810'));
        const countMatch = text.match(/\/Count (\d+)/);
        const pageCount = countMatch ? Number(countMatch[1]) : 0;
        assert.ok(pageCount >= 2, `Expected multi-page PDF, got ${pageCount} page(s)`);
        assert.ok(text.includes(`Page 1 of ${pageCount}`));
        assert.ok(text.includes(`Page 2 of ${pageCount}`));
        assert.ok(text.includes(`Page ${pageCount} of ${pageCount}`));
        // Repeated header on continuation page(s)
        assert.equal((text.match(/ITEM \/ VARIANT/g) || []).length >= 2, true);
    });

    it('enrichInvoiceForDisplay resolves legacy parent title to booked leaf name, category, and thumbnail without mutating stored snapshot', () => {
        const storedInvoice = {
            invoiceNumber: 'INV-2026-000042',
            serviceId: '8492061735624810',
            categoryName: 'Carpenters',
            currency: 'INR',
            subtotalPaise: 24900,
            taxPaise: 2490,
            totalDuePaise: 27390,
            amountPaidPaise: 27390,
            paymentMethod: 'Online',
            paymentStatus: 'paid',
            items: [
                {
                    serviceItemId: '8492061735624810-01',
                    title: 'Door', // legacy parent name
                    variant: '',
                    quantity: 2,
                    unitRatePaise: 12450,
                    durationMinutes: 60,
                    durationLabel: '1 hr',
                    amountPaise: 24900,
                },
            ],
            feeBreakdown: [],
        };
        const booking = {
            service: {
                title: 'Door',
                category: 'Carpenters',
                categoryId: { name: 'Carpenters', image: 'https://cdn.example.com/carpenter.png' },
            },
            items: [
                {
                    serviceItemId: '8492061735624810-01',
                    serviceTitle: 'Door',
                    variantName: 'Minor wooden door repair',
                    leafName: 'Minor wooden door repair',
                    category: 'Carpenters',
                },
            ],
            billingSnapshot: {
                customerFeeBreakdown: [
                    { ruleKey: 'default-customer-tax', label: 'Platform Fee & Tax (10%)', type: 'TAX', taxInclusion: 'EXCLUSIVE', amountPaise: 2490 },
                ],
            },
        };

        const enriched = enrichInvoiceForDisplay(storedInvoice, booking);
        assert.equal(storedInvoice.items[0].title, 'Door'); // original untouched
        assert.equal(enriched.items[0].title, 'Minor wooden door repair');
        assert.equal(enriched.items[0].leafName, 'Minor wooden door repair');
        assert.equal(enriched.items[0].category, 'Carpenters');
        assert.equal(enriched.items[0].serviceImage, 'https://cdn.example.com/carpenter.png');
        assert.equal(enriched.items[0].unitRatePaise, 12450);
        assert.equal(enriched.items[0].quantity, 2);
        assert.equal(enriched.items[0].amountPaise, 24900);
        assert.equal(enriched.feeBreakdown.length, 1);

        const pdf = generateInvoicePdfBuffer(enriched).toString('latin1');
        assert.ok(pdf.includes('Minor wooden door repair'));
        assert.ok(pdf.includes('Carpenters'));
        assert.ok(pdf.includes('8492061735624810-01'));
        assert.ok(pdf.includes('Platform Fee & Tax'));
        assert.equal(pdf.includes('(10%)'), false);
    });

    it('enrichInvoiceForDisplay resolves distinct Major/Minor leaf names from Service catalog when older booking snapshot stored only parent title Door', () => {
        const storedInvoice = {
            invoiceNumber: 'INV-2026-000043',
            serviceId: '8492061735624811',
            categoryName: 'Carpenters',
            currency: 'INR',
            subtotalPaise: 44800,
            taxPaise: 4480,
            totalDuePaise: 49280,
            amountPaidPaise: 49280,
            paymentMethod: 'Cash',
            paymentStatus: 'paid',
            items: [
                { serviceItemId: '8492061735624811-01', title: 'Door', quantity: 1, unitRatePaise: 24900, amountPaise: 24900 },
                { serviceItemId: '8492061735624811-02', title: 'Door', quantity: 1, unitRatePaise: 19900, amountPaise: 19900 },
            ],
            feeBreakdown: [
                { ruleKey: 'default-customer-tax', label: 'Platform Fee & Tax (10%)', type: 'TAX', taxInclusion: 'EXCLUSIVE', amountPaise: 4480 },
            ],
        };
        const booking = {
            service: { _id: 'srv-door', title: 'Door', category: 'Carpenters', categoryId: { name: 'Carpenters' } },
            items: [
                { serviceItemId: '8492061735624811-01', service: 'srv-door', serviceTitle: 'Door', subServiceId: 'sub-repair', variantId: 'var-major', variantName: 'Door' },
                { serviceItemId: '8492061735624811-02', service: 'srv-door', serviceTitle: 'Door', subServiceId: 'sub-repair', variantId: 'var-minor', variantName: 'Door' },
            ],
        };
        const serviceDocsById = new Map([
            [
                'srv-door',
                {
                    _id: 'srv-door',
                    title: 'Door',
                    subServices: [
                        {
                            _id: 'sub-repair',
                            title: 'Wooden door repair',
                            variants: [
                                { _id: 'var-major', title: 'Major wooden door repair' },
                                { _id: 'var-minor', title: 'Minor wooden door repair' },
                            ],
                        },
                    ],
                },
            ],
        ]);

        const enriched = enrichInvoiceForDisplay(storedInvoice, booking, serviceDocsById);
        assert.equal(enriched.items[0].leafName, 'Major wooden door repair');
        assert.equal(enriched.items[1].leafName, 'Minor wooden door repair');
        assert.equal(enriched.items[0].unitRatePaise, 24900);
        assert.equal(enriched.items[1].unitRatePaise, 19900);
        assert.equal(storedInvoice.items[0].title, 'Door');

        const pdf = generateInvoicePdfBuffer(enriched).toString('latin1');
        assert.ok(pdf.includes('Major wooden door repair'));
        assert.ok(pdf.includes('Minor wooden door repair'));
        assert.equal(pdf.includes('(10%)'), false);
    });

    it('resolves exact leaf names when subServiceTitle (not serviceTitle) is Door and subServiceId is omitted', () => {
        const storedInvoice = {
            invoiceNumber: 'INV-2026-000044',
            serviceId: '8492061735624812',
            categoryName: 'Carpenters',
            currency: 'INR',
            subtotalPaise: 47800,
            taxPaise: 4780,
            totalDuePaise: 52580,
            amountPaidPaise: 52580,
            paymentMethod: 'Cash',
            paymentStatus: 'paid',
            items: [
                { serviceItemId: '8492061735624812-01', title: 'Door', quantity: 1, unitRatePaise: 29900, amountPaise: 29900 },
                { serviceItemId: '8492061735624812-02', title: 'Door', quantity: 1, unitRatePaise: 17900, amountPaise: 17900 },
            ],
            feeBreakdown: [
                { ruleKey: 'default-customer-tax', label: 'Platform Fee & Tax (10%)', type: 'TAX', taxInclusion: 'EXCLUSIVE', amountPaise: 4780 },
            ],
        };
        const booking = {
            service: { _id: 'srv-wood', title: 'Doors & Windows', category: 'Carpenters', categoryId: { name: 'Carpenters' } },
            items: [
                // Case A: subServiceTitle="Door", leafName="Door", variantId points to nested variant with empty subServiceId
                { serviceItemId: '8492061735624812-01', service: 'srv-wood', serviceTitle: 'Doors & Windows', subServiceTitle: 'Door', subServiceId: '', variantId: 'var-major', leafName: 'Door', variantName: 'Door' },
                // Case B: variantTitle holds real leaf name even though leafName wrongly mirrored subServiceTitle="Door"
                { serviceItemId: '8492061735624812-02', service: 'srv-wood', serviceTitle: 'Doors & Windows', subServiceTitle: 'Door', subServiceId: 'sub-door', variantId: 'var-minor', leafName: 'Door', variantTitle: 'Minor wooden door repair', variantName: 'Door' },
            ],
        };
        const serviceDocsById = new Map([
            [
                'srv-wood',
                {
                    _id: 'srv-wood',
                    title: 'Doors & Windows',
                    subServices: [
                        {
                            _id: 'sub-door',
                            title: 'Door',
                            variants: [
                                { _id: 'var-major', title: 'Major wooden door repair' },
                                { _id: 'var-minor', title: 'Minor wooden door repair' },
                            ],
                        },
                    ],
                },
            ],
        ]);

        const enriched = enrichInvoiceForDisplay(storedInvoice, booking, serviceDocsById);
        assert.equal(enriched.items[0].leafName, 'Major wooden door repair');
        assert.equal(enriched.items[0].unitRatePaise, 29900);
        assert.equal(enriched.items[1].leafName, 'Minor wooden door repair');
        assert.equal(enriched.items[1].unitRatePaise, 17900);

        // New invoice snapshot creation also resolves & persists exact leaf names + IDs
        const createdSnap = buildInvoiceSnapshotFromBooking(booking, 'INV-2026-000045', serviceDocsById);
        assert.equal(createdSnap.items[0].leafName, 'Major wooden door repair');
        assert.equal(createdSnap.items[0].title, 'Major wooden door repair');
        assert.equal(createdSnap.items[0].variantId, 'var-major');
        assert.equal(createdSnap.items[1].leafName, 'Minor wooden door repair');
        assert.equal(createdSnap.items[1].title, 'Minor wooden door repair');
        assert.equal(createdSnap.items[1].subServiceId, 'sub-door');
        assert.equal(createdSnap.items[1].variantId, 'var-minor');

        const pdf = generateInvoicePdfBuffer(enriched).toString('latin1');
        assert.ok(pdf.includes('Major wooden door repair'));
        assert.ok(pdf.includes('Minor wooden door repair'));
        assert.ok(pdf.includes('Carpenters'));
        assert.equal(pdf.includes('(10%)'), false);
    });
});
