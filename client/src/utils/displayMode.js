/**
 * Pure display-mode detection utility for SkillNear Customer & Provider PWAs.
 * Detects actual launch mode via `matchMedia('(display-mode: standalone)')`
 * and iOS `navigator.standalone === true` — never device width, user agent,
 * or mere installability.
 */

export const isStandaloneDisplayMode = (win = typeof window !== 'undefined' ? window : undefined) => {
  if (!win) return false;
  return Boolean(
    win.matchMedia?.('(display-mode: standalone)')?.matches ||
    win.navigator?.standalone === true
  );
};

export const getDisplayModeName = (win = typeof window !== 'undefined' ? window : undefined) =>
  isStandaloneDisplayMode(win) ? 'standalone' : 'browser';

const getShownMap = (win) => {
  if (!win) return null;
  if (!win.__SN_LAUNCH_SPLASH_SHOWN__ || typeof win.__SN_LAUNCH_SPLASH_SHOWN__ !== 'object') {
    win.__SN_LAUNCH_SPLASH_SHOWN__ = {};
  }
  return win.__SN_LAUNCH_SPLASH_SHOWN__;
};

/**
 * Returns true once per full document load or browser reload (in both browser
 * and installed standalone PWA modes). Uses a per-document in-memory flag on
 * `window` instead of `sessionStorage`, so browser reloads replay the splash
 * while normal SPA route navigations never replay it.
 */
export const shouldShowLaunchSplash = (
  appType = 'CUSTOMER',
  win = typeof window !== 'undefined' ? window : undefined
) => {
  if (!win) return false;
  const normalized = String(appType || 'CUSTOMER').toUpperCase();
  const shownMap = getShownMap(win);
  return !shownMap?.[normalized];
};

export const markLaunchSplashShown = (
  appType = 'CUSTOMER',
  win = typeof window !== 'undefined' ? window : undefined
) => {
  const normalized = String(appType || 'CUSTOMER').toUpperCase();
  const shownMap = getShownMap(win);
  if (shownMap) {
    shownMap[normalized] = true;
  }
};

/**
 * Returns true if either the inline HTML boot splash claimed THIS document load
 * (allowing seamless handoff without StrictMode double-mount loss) or this
 * document load has not yet played the splash animation.
 */
export const shouldRenderSplashForBoot = (
  appType = 'CUSTOMER',
  win = typeof window !== 'undefined' ? window : undefined
) => {
  if (!win) return false;
  const normalized = String(appType || 'CUSTOMER').toUpperCase();
  if (win.__SN_BOOT_ACTIVE_APP__ === normalized) return true;
  return shouldShowLaunchSplash(normalized, win);
};

/**
 * Caps total Map Ripple hold duration starting from when the HTML boot frame painted
 * so slow JS downloads never stack on top of a full 1.5s custom splash.
 */
export const computeRemainingSplashMs = ({
  bootTimeMs = 0,
  nowMs = Date.now(),
  targetDurationMs = 1520,
  minVisibleMs = 450,
} = {}) => {
  const start = Number(bootTimeMs);
  if (!Number.isFinite(start) || start <= 0) return targetDurationMs;
  const elapsed = Math.max(0, Number(nowMs) - start);
  return Math.max(minVisibleMs, targetDurationMs - elapsed);
};

const SENSITIVE_ROUTE_PATTERNS = [
  /^\/checkout(?:$|\/)/i,
  /^\/finding(?:$|\/)/i,
  /^\/chat(?:$|\/)/i,
  /^\/become-a-provider(?:$|\/)/i,
  /^\/bookings\/[a-f0-9]{24}/i,
  /^\/provider-app\/messages(?:$|\/)/i,
  /^\/provider-app\/jobs\/[a-f0-9]{24}/i,
  /^\/payments?(?:$|\/)/i,
  /^\/provider-app\/earnings(?:$|\/)/i,
];

/**
 * Returns false on active checkout, booking, OTP, payment, chat, or form flows
 * so automatic service-worker updates never interrupt user actions or unsaved work.
 */
export const isSafePathForAutoReload = (pathname = '/') => {
  const clean = String(pathname || '/').split('?')[0].split('#')[0];
  return !SENSITIVE_ROUTE_PATTERNS.some((re) => re.test(clean));
};
