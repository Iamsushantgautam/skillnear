/**
 * Single source of truth for canonical SkillNear routes across both interfaces:
 * - Customer UI (scope `/`, desktop/mobile browser & installed Customer PWA)
 * - Provider UI (scope `/provider-app/`, desktop/mobile browser & installed Provider PWA)
 *
 * Legacy `/dashboard` routes are strictly redirect-only via resolveLegacyDashboardTarget().
 */

export const CUSTOMER_ROUTES = Object.freeze({
  HOME: '/',
  BOOKINGS: '/bookings',
  BOOKING_DETAIL: (id) => `/bookings/${id}`,
  INVOICE: (id) => `/invoice/${id}`,
  CHAT: (bookingId) => (bookingId ? `/chat?booking=${encodeURIComponent(bookingId)}` : '/bookings'),
  FINDING: (bookingId) => `/finding/${bookingId}`,
  CHECKOUT: '/checkout',
  SHOPS: '/shops',
  PROVIDERS: '/providers',
  BECOME_PROVIDER: '/become-a-provider',
  ACCOUNT: '/account',
  ACCOUNT_PROFILE: '/account/profile',
  ACCOUNT_ADDRESSES: '/account/addresses',
  ACCOUNT_PAYMENTS: '/account/payments',
  ACCOUNT_REVIEWS: '/account/reviews',
  ACCOUNT_FAVORITES: '/account/favorites',
  ACCOUNT_SHOPS: '/account/shops',
  ACCOUNT_SHOPS_NEW: '/account/shops/new',
  ACCOUNT_NOTIFICATIONS: '/account/notifications',
  ACCOUNT_DEVICES: '/account/devices',
  ACCOUNT_SUPPORT: '/account/support',
  PUBLIC_PROFILE: (username) => `/u/${encodeURIComponent(username)}`,
});

// Router-relative paths inside ProviderApp (basename="/provider-app")
export const PROVIDER_APP_PATHS = Object.freeze({
  HOME: '/',
  JOBS: '/jobs',
  JOB_REQUESTS: '/jobs?status=pending',
  JOB_HISTORY: '/job-history',
  JOB_DETAIL: (id) => `/jobs/${id}`,
  INVOICE: (id) => `/invoice/${id}`,
  EARNINGS: '/earnings',
  SETTLEMENT: '/earnings?section=settlement',
  MESSAGES: (bookingId) =>
    bookingId ? `/messages?booking=${encodeURIComponent(bookingId)}` : '/jobs',
  ACCOUNT: '/account',
  ACCOUNT_PROFILE: '/account/profile',
  ACCOUNT_MY_BOOKINGS: '/account/my-bookings',
  ACCOUNT_SERVICES: '/account/services',
  ACCOUNT_SHOPS: '/account/shops',
  ACCOUNT_SHOPS_NEW: '/account/shops/new',
  ACCOUNT_LOCALITIES: '/account/localities',
  ACCOUNT_VERIFICATION: '/account/verification',
  ACCOUNT_REVIEWS: '/account/reviews',
  ACCOUNT_NOTIFICATIONS: '/account/notifications',
  ACCOUNT_DEVICES: '/account/devices',
  ACCOUNT_SUPPORT: '/account/support',
  INSTALL: '/install',
});

// Full document URLs when navigating INTO /provider-app/ from Customer UI or backend links
export const PROVIDER_URLS = Object.freeze({
  HOME: '/provider-app/',
  JOBS: '/provider-app/jobs',
  JOB_REQUESTS: '/provider-app/jobs?status=pending',
  JOB_HISTORY: '/provider-app/job-history',
  JOB_DETAIL: (id) => `/provider-app/jobs/${id}`,
  INVOICE: (id) => `/provider-app/invoice/${id}`,
  EARNINGS: '/provider-app/earnings',
  SETTLEMENT: '/provider-app/earnings?section=settlement',
  MESSAGES: (bookingId) =>
    bookingId ? `/provider-app/messages?booking=${encodeURIComponent(bookingId)}` : '/provider-app/jobs',
  ACCOUNT: '/provider-app/account',
  ACCOUNT_PROFILE: '/provider-app/account/profile',
  ACCOUNT_MY_BOOKINGS: '/provider-app/account/my-bookings',
  ACCOUNT_SERVICES: '/provider-app/account/services',
  ACCOUNT_SHOPS: '/provider-app/account/shops',
  ACCOUNT_SHOPS_NEW: '/provider-app/account/shops/new',
  ACCOUNT_LOCALITIES: '/provider-app/account/localities',
  ACCOUNT_VERIFICATION: '/provider-app/account/verification',
  ACCOUNT_REVIEWS: '/provider-app/account/reviews',
  ACCOUNT_NOTIFICATIONS: '/provider-app/account/notifications',
  ACCOUNT_DEVICES: '/provider-app/account/devices',
  ACCOUNT_SUPPORT: '/provider-app/account/support',
  INSTALL: '/provider-app/install',
});

export const DESKTOP_BREAKPOINT_PX = 1024;
export const DESKTOP_MEDIA_QUERY = `(min-width: ${DESKTOP_BREAKPOINT_PX}px)`;

export function isApprovedProviderUser(user) {
  return Boolean(user && user.role === 'provider' && user.providerDetails?.isApproved);
}

/**
 * Centralized destination resolver for the customer-facing Profile icon/button.
 * Priority:
 *   1. Non-approved / customer accounts -> `/account` (any device or mode)
 *   2. Installed customer PWA (standalone) -> `/account` (overrides desktop viewport)
 *   3. Approved provider on desktop browser (>= 1024px) -> `/provider-app/`
 *   4. Approved provider on mobile browser (< 1024px) -> `/account`
 */
export function resolveProfileIconDestination({
  user = null,
  isDesktop = false,
  isStandalonePwa = false,
} = {}) {
  if (!isApprovedProviderUser(user)) {
    return { path: CUSTOMER_ROUTES.ACCOUNT, fullDocument: false };
  }
  if (isStandalonePwa) {
    return { path: CUSTOMER_ROUTES.ACCOUNT, fullDocument: false };
  }
  if (isDesktop) {
    return { path: PROVIDER_URLS.HOME, fullDocument: true };
  }
  return { path: CUSTOMER_ROUTES.ACCOUNT, fullDocument: false };
}

/**
 * Resolves any legacy `/dashboard?tab=...` URL to its canonical Customer or Provider route.
 * Returns `{ path, fullDocument }` where `fullDocument: true` indicates crossing between
 * `/` (Customer SPA) and `/provider-app/` (Provider SPA) so the right manifest/SW loads.
 */
export function resolveLegacyDashboardTarget(search = '', user = null) {
  const params = new URLSearchParams(String(search || '').startsWith('?') ? search : `?${search}`);
  const tab = String(params.get('tab') || 'overview').trim().toLowerCase();
  const section = String(params.get('section') || '').trim().toLowerCase();
  const status = String(params.get('status') || '').trim().toLowerCase();
  const approvedProvider = isApprovedProviderUser(user);

  // Bookings & onboarding always belong to their canonical customer-facing routes
  if (tab === 'bookings') {
    const qs = status ? `?status=${encodeURIComponent(status)}` : '';
    return { path: `${CUSTOMER_ROUTES.BOOKINGS}${qs}`, fullDocument: false };
  }
  if (tab === 'become_provider') {
    return { path: CUSTOMER_ROUTES.BECOME_PROVIDER, fullDocument: false };
  }

  // Approved providers never land in the customer-only /account shell
  if (approvedProvider) {
    if (tab === 'requests') {
      const qs = status ? `?status=${encodeURIComponent(status)}` : '?status=pending';
      return { path: `${PROVIDER_URLS.JOBS}${qs}`, fullDocument: true };
    }
    if (tab === 'services' || tab === 'mygigs' || tab === 'add-gig' || tab === 'hourly_offerings') {
      return { path: PROVIDER_URLS.ACCOUNT_SERVICES, fullDocument: true };
    }
    if (tab === 'payments') {
      return {
        path: section === 'settlement' ? PROVIDER_URLS.SETTLEMENT : PROVIDER_URLS.EARNINGS,
        fullDocument: true,
      };
    }
    if (tab === 'profile') {
      return { path: PROVIDER_URLS.ACCOUNT_PROFILE, fullDocument: true };
    }
    if (tab === 'reviews') {
      return { path: PROVIDER_URLS.ACCOUNT_REVIEWS, fullDocument: true };
    }
    if (tab === 'help') {
      return { path: PROVIDER_URLS.ACCOUNT_SUPPORT, fullDocument: true };
    }
    if (tab === 'notifications') {
      return { path: PROVIDER_URLS.ACCOUNT_NOTIFICATIONS, fullDocument: true };
    }
    if (tab === 'login_devices') {
      return { path: PROVIDER_URLS.ACCOUNT_DEVICES, fullDocument: true };
    }
    return { path: PROVIDER_URLS.HOME, fullDocument: true };
  }

  // Customers (and approved providers browsing in customer mode) land in canonical Customer Account
  switch (tab) {
    case 'profile':
      return { path: CUSTOMER_ROUTES.ACCOUNT_PROFILE, fullDocument: false };
    case 'addresses':
      return { path: CUSTOMER_ROUTES.ACCOUNT_ADDRESSES, fullDocument: false };
    case 'payments':
      return { path: CUSTOMER_ROUTES.ACCOUNT_PAYMENTS, fullDocument: false };
    case 'reviews':
      return { path: CUSTOMER_ROUTES.ACCOUNT_REVIEWS, fullDocument: false };
    case 'favorites':
      return { path: CUSTOMER_ROUTES.ACCOUNT_FAVORITES, fullDocument: false };
    case 'notifications':
      return { path: CUSTOMER_ROUTES.ACCOUNT_NOTIFICATIONS, fullDocument: false };
    case 'login_devices':
      return { path: CUSTOMER_ROUTES.ACCOUNT_DEVICES, fullDocument: false };
    case 'help':
      return { path: CUSTOMER_ROUTES.ACCOUNT_SUPPORT, fullDocument: false };
    case 'requests':
    case 'services':
    case 'mygigs':
    case 'add-gig':
    case 'hourly_offerings':
      return { path: CUSTOMER_ROUTES.BECOME_PROVIDER, fullDocument: false };
    default:
      return { path: CUSTOMER_ROUTES.ACCOUNT, fullDocument: false };
  }
}

/**
 * Navigates safely within the current SPA or performs a full document transition
 * when crossing between `/` (Customer) and `/provider-app/` (Provider).
 */
export function navigateToAppTarget(navigate, target, { replace = false } = {}) {
  const path = typeof target === 'string' ? target : target?.path || '/';
  const isProviderPath = path === '/provider-app' || path.startsWith('/provider-app/');
  const currentlyInProvider =
    typeof window !== 'undefined' &&
    (window.location.pathname === '/provider-app' ||
      window.location.pathname.startsWith('/provider-app/'));

  if (isProviderPath !== currentlyInProvider) {
    if (typeof window !== 'undefined') {
      if (replace) window.location.replace(path);
      else window.location.assign(path);
    }
    return;
  }

  const routerPath =
    currentlyInProvider && path.startsWith('/provider-app')
      ? path.replace(/^\/provider-app/, '') || '/'
      : path;
  navigate(routerPath, { replace });
}
