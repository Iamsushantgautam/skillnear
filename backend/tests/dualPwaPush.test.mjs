import test from 'node:test';
import assert from 'node:assert/strict';
import {
    haversineDistanceKm,
    isProviderEligibleForItems,
    isProviderLocationEligible,
    sanitizeBookingForProvider,
} from '../utils/bookingEligibility.js';
import {
    sanitizePushText,
    normalizeSafeAppLink,
    buildSafePushPayload,
} from '../services/pushNotificationService.js';

test('isProviderEligibleForItems matches approved canonical service IDs and blocks unrelated/unoffered/unapproved', () => {
    const CAT_PLUMB = '660000000000000000000001';
    const CAT_ELEC = '660000000000000000000002';
    const SRV_1 = '770000000000000000000001';
    const SRV_2 = '770000000000000000000002';
    const SRV_9 = '770000000000000000000009';

    const plumber = {
        role: 'provider',
        isBanned: false,
        providerDetails: {
            isApproved: true,
            availability: true,
            selectedCategories: ['plumbers'],
            selectedCategoryIds: [CAT_PLUMB],
            selectedServices: [SRV_1],
            selectedOptions: [],
        },
    };
    const electrician = {
        role: 'provider',
        isBanned: false,
        providerDetails: {
            isApproved: true,
            availability: true,
            selectedCategories: ['electricians'],
            selectedCategoryIds: [CAT_ELEC],
            selectedServices: [SRV_2],
            selectedOptions: [],
        },
    };
    const pendingPlumber = {
        ...plumber,
        providerDetails: { ...plumber.providerDetails, isApproved: false },
    };

    const services = new Map([
        [SRV_1, { category: 'Plumbers', categoryId: { _id: CAT_PLUMB, slug: 'plumbers' } }],
        [SRV_9, { category: 'Plumbers', categoryId: { _id: CAT_PLUMB, slug: 'plumbers' } }],
    ]);

    assert.equal(
        isProviderEligibleForItems(plumber, [{ service: SRV_1, categoryId: CAT_PLUMB, variantId: 'base' }], services),
        true
    );
    // Same category but unoffered service MUST be excluded
    assert.equal(
        isProviderEligibleForItems(plumber, [{ service: SRV_9, categoryId: CAT_PLUMB, variantId: 'base' }], services),
        false
    );
    assert.equal(
        isProviderEligibleForItems(electrician, [{ service: SRV_1, categoryId: CAT_PLUMB, variantId: 'base' }], services),
        false
    );
    assert.equal(
        isProviderEligibleForItems(pendingPlumber, [{ service: SRV_1, categoryId: CAT_PLUMB, variantId: 'base' }], services),
        false
    );
    assert.equal(
        isProviderEligibleForItems(pendingPlumber, [{ service: 'srv9', variantId: 'base' }], services),
        false
    );
});

test('isProviderLocationEligible handles pincode, supportedPincodes, city, and radius', () => {
    const provider = {
        address: { city: 'Lucknow', pincode: '226010' },
        geoCoordinates: { coordinates: [80.99, 26.85] },
        providerDetails: { supportedPincodes: ['226001'] },
    };
    assert.equal(isProviderLocationEligible(provider, { city: 'Lucknow', pincode: '226001' }), true);
    assert.equal(isProviderLocationEligible(provider, { city: 'Delhi', pincode: '110001' }), false);
    assert.ok(haversineDistanceKm(26.85, 80.99, 26.86, 81.0) < 5);
    assert.equal(haversineDistanceKm(0, 0, 26.85, 80.99), null);
});

test('sanitizeBookingForProvider redacts private address, name, phone, and OTP on unassigned pending requests', () => {
    const pending = {
        _id: 'b1',
        status: 'pending',
        bookingMode: 'FIXED_PRICE',
        customerName: 'Aarav Sharma',
        customerPhone: '+919876543210',
        serviceOtpHash: 'secret-hash',
        serviceOtpEncrypted: 'secret-enc',
        user: { _id: 'u1', name: 'Aarav', phone: '+919876543210' },
        address: {
            street: 'Flat 402, Secret Tower',
            locality: 'Gomti Nagar',
            city: 'Lucknow',
            state: 'Uttar Pradesh',
            pincode: '226010',
            googleMapLink: 'https://maps.google.com/?q=1,2',
            lat: 26.85,
            lng: 80.99,
        },
    };
    const out = sanitizeBookingForProvider(pending, { lat: 26.86, lng: 81.0 });
    assert.equal(out.customerName, 'Nearby Customer');
    assert.equal(out.customerPhone, '');
    assert.equal(out.address.street, undefined);
    assert.equal(out.address.googleMapLink, undefined);
    assert.equal(out.address.locality, 'Gomti Nagar');
    assert.equal(out.serviceOtpHash, undefined);
    assert.equal(out.serviceOtpEncrypted, undefined);
    assert.equal(out.isRedacted, true);
    assert.equal(typeof out.distanceKm, 'number');
});

test('push payload helpers enforce lock-screen privacy and app-specific safe deep links', () => {
    const redacted = sanitizePushText('Call +919876543210 with OTP 123456 now');
    assert.ok(!redacted.includes('9876543210'));
    assert.ok(!redacted.includes('123456'));

    assert.equal(normalizeSafeAppLink('/provider-app/jobs/123', 'PROVIDER'), '/provider-app/jobs/123');
    assert.equal(normalizeSafeAppLink('/bookings', 'PROVIDER'), '/provider-app/');
    assert.equal(normalizeSafeAppLink('/provider-app/jobs/123', 'CUSTOMER'), '/');
    assert.equal(normalizeSafeAppLink('https://evil.example', 'CUSTOMER'), '/');

    const payload = buildSafePushPayload({
        notification: { _id: 'n1', eventId: 'evt-1', type: 'booking_request', title: 'New request', message: 'Near Gomti Nagar' },
        appType: 'PROVIDER',
        link: '/provider-app/jobs/abc',
        unreadCount: 3,
    });
    assert.equal(payload.appType, 'PROVIDER');
    assert.equal(payload.unreadCount, 3);
    assert.equal(payload.link, '/provider-app/jobs/abc');
});
