import test from 'node:test';
import assert from 'node:assert/strict';
import {
    ADMIN_MATCH_MONITOR_ROOM,
    mergeOffersForTrace,
    serializeTraceForAdmin,
    emitAdminMatchUpdate,
} from '../services/matchMonitorService.js';
import { resolveProviderCoordinateMeta } from '../services/providerMatchingService.js';
import { admin as adminMiddleware } from '../middleware/authMiddleware.js';

test('mergeOffersForTrace deduplicates distinct providers across retries and preserves RECEIVED/DECLINED status', () => {
    const t0 = new Date('2026-12-29T14:00:00.000Z');
    const t1 = new Date('2026-12-29T14:02:00.000Z');

    const first = mergeOffersForTrace({
        existingOffers: [],
        existingDistinctIds: [],
        matchedProviders: [
            {
                providerId: 'prov-1',
                providerName: 'Ramesh Plumber',
                categoryName: 'Plumbers',
                locality: 'Gomti Nagar',
                pincode: '226010',
                distanceKm: 2.3,
                coordinates: { lat: 26.85, lng: 80.99 },
                coordinateSource: 'DEMO_VIRTUAL',
            },
            {
                providerId: 'prov-2',
                providerName: 'Suresh Plumber',
                categoryName: 'Plumbers',
                locality: 'Indira Nagar',
                pincode: '226016',
                distanceKm: 4.1,
                coordinates: { lat: 26.88, lng: 80.98 },
                coordinateSource: 'CONFIGURED_SERVICE_AREA',
            },
        ],
        notifiedProviderIds: ['prov-1', 'prov-2'],
        now: t0,
    });

    assert.equal(first.totalUniqueOffers, 2);
    assert.deepEqual(first.distinctOfferedProviderIds, ['prov-1', 'prov-2']);
    assert.equal(first.offers[0].status, 'OFFER_CREATED');
    assert.equal(first.offers[0].acknowledgedAt, null);

    // Simulate prov-1 acknowledging receipt and prov-2 declining
    first.offers[0].status = 'RECEIVED';
    first.offers[0].acknowledgedAt = t1;
    first.offers[1].status = 'DECLINED';
    first.offers[1].declinedAt = t1;

    // Retry matching with prov-1, prov-2, and a new prov-3
    const retried = mergeOffersForTrace({
        existingOffers: first.offers,
        existingDistinctIds: first.distinctOfferedProviderIds,
        matchedProviders: [
            { providerId: 'prov-1', providerName: 'Ramesh Plumber', distanceKm: 2.3 },
            { providerId: 'prov-2', providerName: 'Suresh Plumber', distanceKm: 4.1 },
            {
                providerId: 'prov-3',
                providerName: 'Mahesh Plumber',
                distanceKm: 7.5,
                coordinates: { lat: 26.89, lng: 80.94 },
                coordinateSource: 'LAST_KNOWN_GPS',
            },
        ],
        notifiedProviderIds: ['prov-1', 'prov-2', 'prov-3'],
        now: t1,
    });

    assert.equal(retried.totalUniqueOffers, 3);
    const p1 = retried.offers.find((o) => o.providerId === 'prov-1');
    const p2 = retried.offers.find((o) => o.providerId === 'prov-2');
    const p3 = retried.offers.find((o) => o.providerId === 'prov-3');
    assert.equal(p1.status, 'RECEIVED');
    assert.equal(p1.attempts, 2);
    assert.equal(p2.status, 'DECLINED');
    assert.equal(p3.status, 'OFFER_CREATED');
    assert.equal(p3.attempts, 1);
});

test('serializeTraceForAdmin hides full offered list after ACCEPTED unless includeDiagnostics=true', () => {
    const trace = {
        _id: 'trace-1',
        bookingId: '507f1f77bcf86cd799439011',
        serviceOrderId: '8492061735624810',
        customerLabel: 'Amit Verma',
        categoryName: 'Plumbers',
        locality: 'Gomti Nagar',
        city: 'Lucknow',
        pincode: '226010',
        searchRadiusKm: 15,
        matchStatus: 'ACCEPTED',
        startedAt: new Date('2026-12-29T15:00:00.000Z'),
        acceptedAt: new Date('2026-12-29T15:01:20.000Z'),
        distinctOfferedProviderIds: ['p1', 'p2', 'p3'],
        totalUniqueOffers: 3,
        offers: [
            { providerId: 'p1', providerName: 'P1', status: 'ACCEPTED', distanceKm: 2.1, coordinateSource: 'DEMO_VIRTUAL' },
            { providerId: 'p2', providerName: 'P2', status: 'CLOSED', distanceKm: 4.5, coordinateSource: 'DEMO_VIRTUAL' },
            { providerId: 'p3', providerName: 'P3', status: 'DECLINED', distanceKm: 6.2, coordinateSource: 'DEMO_VIRTUAL' },
        ],
        excludedCandidates: [
            { providerId: 'e1', providerName: 'Electrician X', categoryName: 'Electrician', reasons: ['SERVICE_MISMATCH'] },
        ],
        acceptedSummary: {
            providerId: 'p1',
            providerName: 'P1',
            distanceKm: 2.1,
            acceptedAt: new Date('2026-12-29T15:01:20.000Z'),
            uniqueProvidersOffered: 3,
            searchRadiusKm: 15,
        },
        events: [{ eventId: 'ev1', type: 'PROVIDER_ACCEPTED', providerId: 'p1', at: new Date('2026-12-29T15:01:20.000Z') }],
    };

    const normalView = serializeTraceForAdmin(trace, { includeDiagnostics: false });
    assert.equal(normalView.matchStatus, 'ACCEPTED');
    assert.equal(normalView.offers, undefined);
    assert.equal(normalView.excludedCandidates, undefined);
    assert.equal(normalView.events, undefined);
    assert.equal(normalView.acceptedSummary.providerName, 'P1');
    assert.equal(normalView.acceptedSummary.uniqueProvidersOffered, 3);
    assert.equal(normalView.acceptedSummary.distanceKm, 2.1);
    assert.equal(normalView.acceptedSummary.searchRadiusKm, 15);

    const auditView = serializeTraceForAdmin(trace, { includeDiagnostics: true });
    assert.equal(auditView.offers.length, 3);
    assert.equal(auditView.excludedCandidates.length, 1);
    assert.equal(auditView.events.length, 1);
});

test('serializeTraceForAdmin retains offers while SEARCHING and flags demo virtual coordinates', () => {
    const trace = {
        _id: 'trace-2',
        bookingId: '507f1f77bcf86cd799439012',
        serviceOrderId: '1122334455667788',
        matchStatus: 'SEARCHING',
        distinctOfferedProviderIds: ['p1'],
        totalUniqueOffers: 1,
        offers: [
            {
                providerId: 'p1',
                providerName: 'Demo Plumber',
                status: 'SENT',
                sentAt: new Date('2026-12-29T15:00:05.000Z'),
                acknowledgedAt: null,
                coordinateSource: 'DEMO_VIRTUAL',
                coordinates: { lat: 26.85, lng: 80.99 },
                distanceKm: 1.8,
            },
        ],
    };

    const view = serializeTraceForAdmin(trace);
    assert.equal(view.offers.length, 1);
    assert.equal(view.offers[0].status, 'SENT');
    assert.equal(view.offers[0].acknowledgedAt, null);
    assert.equal(view.hasVirtualDemoCoords, true);
});

test('resolveProviderCoordinateMeta distinguishes DEMO_VIRTUAL, CONFIGURED_SERVICE_AREA, LAST_KNOWN_GPS, and UNAVAILABLE', () => {
    const customerAddr = { lat: 26.85, lng: 80.99 };

    const demoMeta = resolveProviderCoordinateMeta(
        {
            username: 'demo_plumber_gomti_01',
            email: 'demo_plumber_gomti_01@demo.skillnear.test',
            providerDetails: {
                isDemo: true,
                serviceLocations: [{ locality: 'Gomti Nagar', pincode: '226010', coordinates: { coordinates: [80.995, 26.852] } }],
            },
        },
        customerAddr
    );
    assert.equal(demoMeta.coordinateSource, 'DEMO_VIRTUAL');
    assert.equal(demoMeta.locality, 'Gomti Nagar');
    assert.ok(demoMeta.distanceKm !== null && demoMeta.distanceKm < 2);

    const areaMeta = resolveProviderCoordinateMeta(
        {
            username: 'real_plumber',
            email: 'real@example.com',
            providerDetails: {
                serviceLocations: [{ locality: 'Aliganj', pincode: '226020', coordinates: { coordinates: [80.94, 26.89] } }],
            },
        },
        customerAddr
    );
    assert.equal(areaMeta.coordinateSource, 'CONFIGURED_SERVICE_AREA');

    const gpsMeta = resolveProviderCoordinateMeta(
        {
            username: 'gps_plumber',
            email: 'gps@example.com',
            address: { locality: 'Hazratganj', pincode: '226001' },
            geoCoordinates: { coordinates: [80.946, 26.846] },
        },
        customerAddr
    );
    assert.equal(gpsMeta.coordinateSource, 'LAST_KNOWN_GPS');

    const unavailMeta = resolveProviderCoordinateMeta(
        {
            username: 'noc_plumber',
            email: 'noc@example.com',
            address: { locality: 'Lucknow', pincode: '226001' },
        },
        customerAddr
    );
    assert.equal(unavailMeta.coordinateSource, 'UNAVAILABLE');
    assert.deepEqual(unavailMeta.coordinates, { lat: null, lng: null });
});

test('emitAdminMatchUpdate emits strictly to ADMIN_MATCH_MONITOR_ROOM and never globally', () => {
    const roomsEmitted = [];
    let globalEmitCalled = false;
    const mockIo = {
        emit: () => {
            globalEmitCalled = true;
        },
        to: (room) => ({
            emit: (eventName, payload) => {
                roomsEmitted.push({ room, eventName, payload });
            },
        }),
    };

    emitAdminMatchUpdate(mockIo, {
        _id: 't1',
        bookingId: 'b1',
        matchStatus: 'SEARCHING',
        distinctOfferedProviderIds: ['p1'],
        totalUniqueOffers: 1,
        offers: [{ providerId: 'p1', status: 'SENT' }],
    });

    assert.equal(globalEmitCalled, false);
    assert.equal(roomsEmitted.length, 1);
    assert.equal(roomsEmitted[0].room, ADMIN_MATCH_MONITOR_ROOM);
    assert.equal(roomsEmitted[0].eventName, 'matchMonitorUpdate');
});

test('admin middleware blocks customer and provider roles from matching monitor endpoints', () => {
    const makeRes = () => {
        const res = { statusCode: 200, body: null };
        res.status = (code) => {
            res.statusCode = code;
            return res;
        };
        res.json = (body) => {
            res.body = body;
            return res;
        };
        return res;
    };

    let nextCalled = false;
    const custRes = makeRes();
    adminMiddleware({ user: { role: 'customer' } }, custRes, () => {
        nextCalled = true;
    });
    assert.equal(nextCalled, false);
    assert.equal(custRes.statusCode, 403);
    assert.equal(custRes.body.code, 'FORBIDDEN_ROLE');

    const provRes = makeRes();
    adminMiddleware({ user: { role: 'provider' } }, provRes, () => {
        nextCalled = true;
    });
    assert.equal(nextCalled, false);
    assert.equal(provRes.statusCode, 403);

    const adminRes = makeRes();
    adminMiddleware({ user: { role: 'admin' } }, adminRes, () => {
        nextCalled = true;
    });
    assert.equal(nextCalled, true);
});
