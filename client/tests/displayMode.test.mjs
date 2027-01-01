import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isStandaloneDisplayMode,
  getDisplayModeName,
  shouldShowLaunchSplash,
  shouldRenderSplashForBoot,
  markLaunchSplashShown,
  computeRemainingSplashMs,
  isSafePathForAutoReload,
} from '../src/utils/displayMode.js';

test('display-mode detection: normal browser vs standalone PWA vs iOS standalone', () => {
  // Normal desktop/mobile browser
  const browserWin = {
    matchMedia: () => ({ matches: false }),
    navigator: { standalone: false },
  };
  assert.equal(isStandaloneDisplayMode(browserWin), false);
  assert.equal(getDisplayModeName(browserWin), 'browser');

  // Installed standalone PWA (Chrome / Edge / Android / desktop)
  const standaloneWin = {
    matchMedia: (q) => ({ matches: q === '(display-mode: standalone)' }),
    navigator: { standalone: false },
  };
  assert.equal(isStandaloneDisplayMode(standaloneWin), true);
  assert.equal(getDisplayModeName(standaloneWin), 'standalone');

  // iOS Safari Add to Home Screen standalone mode
  const iosWin = {
    matchMedia: () => ({ matches: false }),
    navigator: { standalone: true },
  };
  assert.equal(isStandaloneDisplayMode(iosWin), true);
  assert.equal(getDisplayModeName(iosWin), 'standalone');

  // SSR / missing window safely treated as browser
  assert.equal(isStandaloneDisplayMode(undefined), false);
  assert.equal(getDisplayModeName(undefined), 'browser');

  // Same installed website opened in browser tab again returns false
  assert.equal(
    isStandaloneDisplayMode({
      matchMedia: (q) => ({ matches: q === '(display-mode: browser)' }),
      navigator: { standalone: false },
    }),
    false
  );
});

test('launch splash plays once per document load in both browser and standalone mode', () => {
  const browserWin = {
    matchMedia: () => ({ matches: false }),
    navigator: { standalone: false },
  };
  assert.equal(shouldShowLaunchSplash('CUSTOMER', browserWin), true);
  assert.equal(shouldShowLaunchSplash('PROVIDER', browserWin), true);

  // Within the same document (SPA navigation), CUSTOMER does not replay; PROVIDER stays isolated
  markLaunchSplashShown('CUSTOMER', browserWin);
  assert.equal(shouldShowLaunchSplash('CUSTOMER', browserWin), false);
  assert.equal(shouldShowLaunchSplash('PROVIDER', browserWin), true);

  // Full browser reload creates a fresh window object, so splash plays once again
  const reloadedWin = {
    matchMedia: () => ({ matches: false }),
    navigator: { standalone: false },
  };
  assert.equal(shouldShowLaunchSplash('CUSTOMER', reloadedWin), true);

  const pwaWin = {
    matchMedia: (q) => ({ matches: q === '(display-mode: standalone)' }),
    navigator: { standalone: false },
  };
  assert.equal(shouldShowLaunchSplash('CUSTOMER', pwaWin), true);
  markLaunchSplashShown('CUSTOMER', pwaWin);
  assert.equal(shouldShowLaunchSplash('CUSTOMER', pwaWin), false);
  markLaunchSplashShown('PROVIDER', pwaWin);
  assert.equal(shouldShowLaunchSplash('PROVIDER', pwaWin), false);
});

test('automatic SW reload blocks active payment, booking, OTP, chat, and form routes', () => {
  assert.equal(isSafePathForAutoReload('/'), true);
  assert.equal(isSafePathForAutoReload('/providers'), true);
  assert.equal(isSafePathForAutoReload('/services/plumbers'), true);
  assert.equal(isSafePathForAutoReload('/provider-app/'), true);

  assert.equal(isSafePathForAutoReload('/checkout'), false);
  assert.equal(isSafePathForAutoReload('/finding/660000000000000000000001'), false);
  assert.equal(isSafePathForAutoReload('/chat/660000000000000000000001'), false);
  assert.equal(isSafePathForAutoReload('/become-a-provider'), false);
  assert.equal(isSafePathForAutoReload('/bookings/660000000000000000000001'), false);
  assert.equal(isSafePathForAutoReload('/provider-app/messages?booking=1'), false);
  assert.equal(isSafePathForAutoReload('/provider-app/jobs/660000000000000000000001'), false);
  assert.equal(isSafePathForAutoReload('/payments'), false);
  assert.equal(isSafePathForAutoReload('/provider-app/earnings'), false);
});

test('HTML boot handoff flag & remaining splash duration avoid double-wait and StrictMode loss', () => {
  const win = {
    matchMedia: (q) => ({ matches: q === '(display-mode: standalone)' }),
    navigator: { standalone: false },
    __SN_BOOT_ACTIVE_APP__: 'CUSTOMER',
  };

  // Even after markLaunchSplashShown sets the per-document flag, active boot handoff keeps CUSTOMER mounted
  markLaunchSplashShown('CUSTOMER', win);
  assert.equal(shouldShowLaunchSplash('CUSTOMER', win), false);
  assert.equal(shouldRenderSplashForBoot('CUSTOMER', win), true);
  assert.equal(shouldRenderSplashForBoot('PROVIDER', win), true);

  // Provider already shown without active boot flag does NOT replay
  markLaunchSplashShown('PROVIDER', win);
  assert.equal(shouldRenderSplashForBoot('PROVIDER', win), false);

  // Elapsed HTML boot time subtracts cleanly from target duration with safe floor
  assert.equal(
    computeRemainingSplashMs({ bootTimeMs: 1000, nowMs: 1400, targetDurationMs: 1520, minVisibleMs: 480 }),
    1120
  );
  assert.equal(
    computeRemainingSplashMs({ bootTimeMs: 1000, nowMs: 2600, targetDurationMs: 1520, minVisibleMs: 480 }),
    480
  );
  assert.equal(
    computeRemainingSplashMs({ bootTimeMs: 0, nowMs: 2600, targetDurationMs: 1520, minVisibleMs: 480 }),
    1520
  );
});
