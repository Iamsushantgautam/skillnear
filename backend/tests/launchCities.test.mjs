import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_LAUNCH_CITY,
  SUPPORTED_CITIES,
  LUCKNOW_LOCALITIES,
  isSupportedCity,
  isSupportedPincode,
  isServiceInLaunchCity,
} from '../config/launchCities.js';

describe('launchCities configuration (Lucknow only)', () => {
  it('sets Lucknow as default and sole active launch city', () => {
    assert.equal(DEFAULT_LAUNCH_CITY.city, 'Lucknow');
    assert.deepEqual(SUPPORTED_CITIES, ['Lucknow']);
    assert.ok(LUCKNOW_LOCALITIES.length >= 10);
  });

  it('supports Lucknow and 226xxx pincodes while excluding Kanpur and Sitapur', () => {
    assert.equal(isSupportedCity('Lucknow'), true);
    assert.equal(isSupportedCity('lucknow'), true);
    assert.equal(isSupportedCity('Kanpur'), false);
    assert.equal(isSupportedCity('Sitapur'), false);
    assert.equal(isSupportedCity('All of India'), false);

    assert.equal(isSupportedPincode('226001'), true);
    assert.equal(isSupportedPincode('226010'), true);
    assert.equal(isSupportedPincode('226201'), true);
    assert.equal(isSupportedPincode('208001'), false); // Kanpur
    assert.equal(isSupportedPincode('261001'), false); // Sitapur
  });

  it('matches services by city, 226xxx zipCode, or coveragePincodes', () => {
    assert.equal(isServiceInLaunchCity({ location: { city: 'Lucknow' } }), true);
    assert.equal(isServiceInLaunchCity({ location: { zipCode: '226010' } }), true);
    assert.equal(isServiceInLaunchCity({ coveragePincodes: ['226016'] }), true);
    assert.equal(isServiceInLaunchCity({ location: { city: 'Kanpur', zipCode: '208001' } }), false);
    assert.equal(isServiceInLaunchCity({ location: {} }), false);
  });
});
