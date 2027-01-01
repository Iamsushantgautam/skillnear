import test from 'node:test';
import assert from 'node:assert/strict';
import {
    parseValidProviderCoords,
    extractProviderLocationFromDoc,
    persistAndResolveAcceptLocation,
} from '../utils/providerLocation.js';

test('parseValidProviderCoords rejects invalid, zero-zero, and out-of-range coordinates', () => {
    assert.equal(parseValidProviderCoords(null), null);
    assert.equal(parseValidProviderCoords({ lat: 0, lng: 0 }), null);
    assert.equal(parseValidProviderCoords({ lat: 95, lng: 80 }), null);
    assert.equal(parseValidProviderCoords({ lat: 26.85, lng: 190 }), null);
    const valid = parseValidProviderCoords({ lat: 26.8467, lng: 80.9462, timestamp: '2026-12-30T10:00:00.000Z' });
    assert.equal(valid.lat, 26.8467);
    assert.equal(valid.lng, 80.9462);
    assert.equal(valid.updatedAt, '2026-12-30T10:00:00.000Z');
});

test('extractProviderLocationFromDoc reads GeoJSON [lng, lat] order accurately', () => {
    const out = extractProviderLocationFromDoc({
        geoCoordinates: { type: 'Point', coordinates: [80.9462, 26.8467] },
        locationHistory: [{ timestamp: '2026-12-30T10:05:00.000Z' }],
    });
    assert.deepEqual(out, {
        lat: 26.8467,
        lng: 80.9462,
        updatedAt: '2026-12-30T10:05:00.000Z',
    });
});

test('persistAndResolveAcceptLocation stores [lng, lat] in GeoJSON and falls back safely when missing', async () => {
    let savedUpdate = null;
    const mockUserModel = {
        async updateOne(filter, update) {
            savedUpdate = { filter, update };
        },
        findById() {
            return {
                select() {
                    return {
                        lean: async () => ({
                            geoCoordinates: { type: 'Point', coordinates: [80.95, 26.85] },
                            locationHistory: [{ timestamp: '2026-12-30T09:59:00.000Z' }],
                        }),
                    };
                },
            };
        },
    };

    const persisted = await persistAndResolveAcceptLocation({
        UserModel: mockUserModel,
        providerId: 'prov-1',
        incomingLocation: { lat: 26.8467, lng: 80.9462, timestamp: '2026-12-30T10:00:00.000Z' },
    });
    assert.equal(persisted.lat, 26.8467);
    assert.equal(persisted.lng, 80.9462);
    assert.deepEqual(savedUpdate.update.$set.geoCoordinates.coordinates, [80.9462, 26.8467]);

    const fallback = await persistAndResolveAcceptLocation({
        UserModel: mockUserModel,
        providerId: 'prov-1',
        incomingLocation: null,
    });
    assert.deepEqual(fallback, {
        lat: 26.85,
        lng: 80.95,
        updatedAt: '2026-12-30T09:59:00.000Z',
    });
});
