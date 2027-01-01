import test from 'node:test';
import assert from 'node:assert/strict';
import {
    PLATFORM_COMMISSION_RATE,
    computeProviderEarnings,
    serializeBooking,
    serializeBookingForProviderRequest,
} from '../utils/bookingSerializer.js';

const FORBIDDEN_TOP_LEVEL_KEYS = [
    'subtotal',
    'subtotalPaise',
    'tax',
    'taxPaise',
    'taxRate',
    'platformFee',
    'platformFeePaise',
    'discount',
    'discountPaise',
    'totalPrice',
    'totalPricePaise',
    'amountPaidPaise',
    'refundedPaise',
    'hourlyRateInPaise',
    'paymentSummary',
    'serviceOtpHash',
    'serviceOtpEncrypted',
    'serviceOtpExpiry',
    'serviceOtpAttempts',
    'notifiedProviders',
    'declinedProviders',
];

test('computeProviderEarnings deducts 10% commission from pre-tax subtotal in integer paise', () => {
    const fixed = {
        bookingMode: 'FIXED_PRICE',
        status: 'pending',
        subtotal: 200,
        subtotalPaise: 20000,
        tax: 10,
        taxPaise: 1000,
        platformFeePaise: 0,
        totalPrice: 210,
        totalPricePaise: 21000,
        currency: 'INR',
    };
    const out = computeProviderEarnings(fixed);
    assert.equal(PLATFORM_COMMISSION_RATE, 0.1);
    assert.equal(out.grossServicePaise, 20000);
    assert.equal(out.commissionPaise, 2000);
    assert.equal(out.amountPaise, 18000);
    assert.equal(out.amount, 180);
    assert.equal(out.isEstimated, false);
    assert.equal(out.label, 'Your Earnings');
});

test('computeProviderEarnings marks hourly bookings as estimated until completed', () => {
    const baseHourly = {
        bookingMode: 'HOURLY_PROVIDER',
        subtotalPaise: 70000,
        platformFeePaise: 0,
        taxPaise: 3500,
        totalPricePaise: 73500,
        currency: 'INR',
    };

    const pendingOut = computeProviderEarnings({ ...baseHourly, status: 'pending' });
    assert.equal(pendingOut.amountPaise, 63000);
    assert.equal(pendingOut.amount, 630);
    assert.equal(pendingOut.isEstimated, true);
    assert.equal(pendingOut.label, 'Estimated Earnings');

    const confirmedOut = computeProviderEarnings({ ...baseHourly, status: 'confirmed' });
    assert.equal(confirmedOut.isEstimated, true);

    const completedOut = computeProviderEarnings({ ...baseHourly, status: 'completed' });
    assert.equal(completedOut.isEstimated, false);
    assert.equal(completedOut.label, 'Your Earnings');
    assert.equal(completedOut.amountPaise, 63000);
});

test('computeProviderEarnings safely derives gross service amount when legacy subtotalPaise is missing', () => {
    const legacy = {
        bookingMode: 'FIXED_PRICE',
        status: 'completed',
        totalPricePaise: 52500,
        taxPaise: 2500,
        platformFeePaise: 0,
    };
    const out = computeProviderEarnings(legacy);
    assert.equal(out.grossServicePaise, 50000);
    assert.equal(out.amountPaise, 45000);
    assert.equal(out.amount, 450);
});

test('serializeBookingForProviderRequest strips all customer billing fields and pre-acceptance PII', () => {
    const booking = {
        _id: '660000000000000000000001',
        serviceOrderId: '8492061735624810',
        bookingMode: 'FIXED_PRICE',
        status: 'pending',
        service: {
            _id: '660000000000000000000010',
            title: 'Tap Repair',
            category: 'Plumbers',
            price: 199,
            images: ['/tap.png'],
            categoryId: {
                _id: '660000000000000000000020',
                name: 'Plumbers',
                slug: 'plumbers',
                image: '/plumbers.png',
            },
        },
        items: [
            {
                serviceItemId: '8492061735624810-01',
                service: '660000000000000000000010',
                serviceTitle: 'Tap & Mixer',
                variantId: 'var1',
                variantName: 'Tap Repair',
                unitPrice: 149,
                unitPricePaise: 14900,
                quantity: 2,
                lineTotal: 298,
                lineTotalPaise: 29800,
                duration: '45 min',
            },
        ],
        subtotal: 298,
        subtotalPaise: 29800,
        tax: 14.9,
        taxPaise: 1490,
        taxRate: 0.05,
        platformFeePaise: 0,
        discountPaise: 500,
        totalPrice: 312.9,
        totalPricePaise: 31290,
        amountPaidPaise: 0,
        refundedPaise: 0,
        hourlyRateInPaise: 35000,
        serviceOtpHash: 'secret-hash',
        serviceOtpEncrypted: 'secret-enc',
        notifiedProviders: ['p1', 'p2'],
        declinedProviders: ['p3'],
        customerName: 'Aarav Sharma',
        customerPhone: '+919876543210',
        user: { _id: 'u1', name: 'Aarav Sharma', phone: '+919876543210' },
        address: {
            street: 'Flat 402, Secret Tower',
            landmark: 'Near Metro',
            locality: 'Gomti Nagar',
            city: 'Lucknow',
            state: 'Uttar Pradesh',
            pincode: '226010',
            googleMapLink: 'https://maps.google.com/?q=26.85,80.99',
            lat: 26.85,
            lng: 80.99,
        },
        date: '2026-12-30T10:00:00.000Z',
        timeSlot: '10:00 AM',
        notes: 'Please bring a spare washer.',
        currency: 'INR',
    };

    const provDto = serializeBookingForProviderRequest(booking, { distanceKm: 2.4 });

    assert.equal(provDto.serviceId, '8492061735624810');
    assert.equal(provDto.status, 'pending');
    assert.equal(provDto.bookingValuePaise, 31290);
    assert.equal(provDto.bookingMode, 'FIXED_PRICE');
    assert.equal(provDto.notes, 'Please bring a spare washer.');
    assert.equal(provDto.distanceKm, 2.4);
    assert.equal(provDto.isRedacted, true);
    assert.equal(provDto.customerName, 'Nearby Customer');
    assert.equal(provDto.customerPhone, '');
    assert.equal(provDto.address.street, undefined);
    assert.equal(provDto.address.landmark, undefined);
    assert.equal(provDto.address.googleMapLink, undefined);
    assert.equal(provDto.address.lat, undefined);
    assert.equal(provDto.address.locality, 'Gomti Nagar');
    assert.equal(provDto.service.price, undefined);

    for (const key of FORBIDDEN_TOP_LEVEL_KEYS) {
        assert.equal(Object.prototype.hasOwnProperty.call(provDto, key), false, `Forbidden key leaked: ${key}`);
    }

    // Provider items carry only title/variant/qty/duration — never prices
    assert.equal(provDto.items.length, 1);
    assert.equal(provDto.items[0].serviceTitle, 'Tap & Mixer');
    assert.equal(provDto.items[0].variantName, 'Tap Repair');
    assert.equal(provDto.items[0].quantity, 2);
    assert.equal(provDto.items[0].unitPrice, undefined);
    assert.equal(provDto.items[0].unitPricePaise, undefined);
    assert.equal(provDto.items[0].lineTotal, undefined);
    assert.equal(provDto.items[0].lineTotalPaise, undefined);

    // Provider earnings object carries only safe display fields (no commission breakdown)
    assert.deepEqual(Object.keys(provDto.providerEarnings).sort(), [
        'amount',
        'amountPaise',
        'currency',
        'isEstimated',
        'label',
    ]);
    assert.equal(provDto.providerEarnings.amountPaise, 26820); // 29800 - 10% (2980)
    assert.equal(provDto.providerEarnings.amount, 268.2);
    assert.equal(provDto.providerEarnings.isEstimated, false);

    // Customer serializer retains full billing breakdown
    const custDto = serializeBooking(booking);
    assert.equal(custDto.paymentSummary.totalPaise, 31290);
    assert.equal(custDto.paymentSummary.subtotalPaise, 29800);
    assert.equal(custDto.paymentSummary.taxPaise, 1490);
    assert.equal(custDto.items[0].unitPricePaise, 14900);
});

test('serializeBookingForProviderRequest reveals exact address after acceptance and hides phone after completion', () => {
    const base = {
        _id: '660000000000000000000002',
        serviceOrderId: '1234567890123456',
        bookingMode: 'HOURLY_PROVIDER',
        subtotalPaise: 50000,
        taxPaise: 2500,
        totalPricePaise: 52500,
        customerName: 'Riya Verma',
        customerPhone: '+919999888877',
        user: { _id: 'u2', name: 'Riya Verma', phone: '+919999888877' },
        address: {
            street: '22 Park Road',
            locality: 'Hazratganj',
            city: 'Lucknow',
            state: 'Uttar Pradesh',
            pincode: '226001',
            lat: 26.85,
            lng: 80.94,
        },
        items: [],
    };

    const pendingHourly = serializeBookingForProviderRequest({ ...base, status: 'pending' });
    assert.equal(pendingHourly.isRedacted, true);
    assert.equal(pendingHourly.address.street, undefined);
    assert.equal(pendingHourly.customerPhone, '');
    assert.equal(pendingHourly.providerEarnings.isEstimated, true);

    const acceptedHourly = serializeBookingForProviderRequest({ ...base, status: 'confirmed' });
    assert.equal(acceptedHourly.isRedacted, false);
    assert.equal(acceptedHourly.address.street, '22 Park Road');
    assert.equal(acceptedHourly.customerPhone, '+919999888877');
    assert.equal(acceptedHourly.providerEarnings.isEstimated, true);

    const completedHourly = serializeBookingForProviderRequest({ ...base, status: 'completed' });
    assert.equal(completedHourly.customerPhone, '');
    assert.equal(completedHourly.user.phone, undefined);
    assert.equal(completedHourly.providerEarnings.isEstimated, false);
});
