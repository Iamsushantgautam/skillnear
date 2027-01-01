import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDeviceInfo } from '../utils/deviceInfo.js';

test('parseDeviceInfo detects desktop, mobile, and tablet user agents accurately', () => {
  const winChrome = parseDeviceInfo(
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
  );
  assert.equal(winChrome.deviceName, 'Chrome on Windows');
  assert.equal(winChrome.deviceType, 'desktop');

  const winEdge = parseDeviceInfo(
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0'
  );
  assert.equal(winEdge.deviceName, 'Edge on Windows');
  assert.equal(winEdge.deviceType, 'desktop');

  const iphoneSafari = parseDeviceInfo(
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
  );
  assert.equal(iphoneSafari.deviceName, 'Safari on iPhone');
  assert.equal(iphoneSafari.deviceType, 'mobile');

  const androidChrome = parseDeviceInfo(
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36'
  );
  assert.equal(androidChrome.deviceName, 'Chrome on Android');
  assert.equal(androidChrome.deviceType, 'mobile');

  const ipad = parseDeviceInfo(
    'Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Version/17.5 Mobile/15E148 Safari/604.1'
  );
  assert.equal(ipad.deviceName, 'Safari on iPad');
  assert.equal(ipad.deviceType, 'tablet');

  const fallback = parseDeviceInfo('');
  assert.equal(fallback.deviceName, 'Browser');
  assert.equal(fallback.deviceType, 'desktop');
});
