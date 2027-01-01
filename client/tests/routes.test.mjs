import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CUSTOMER_ROUTES,
  PROVIDER_URLS,
  PROVIDER_APP_PATHS,
  isApprovedProviderUser,
  resolveLegacyDashboardTarget,
  resolveProfileIconDestination,
} from '../src/utils/routes.js';

const customerUser = { _id: 'c1', role: 'customer', activeMode: 'customer' };
const pendingApplicant = {
  _id: 'p0',
  role: 'provider',
  providerDetails: { isApproved: false },
};
const approvedProvider = {
  _id: 'p1',
  role: 'provider',
  activeMode: 'provider',
  providerDetails: { isApproved: true },
};
const approvedProviderInCustomerMode = {
  _id: 'p2',
  role: 'provider',
  activeMode: 'customer',
  providerDetails: { isApproved: true },
};

test('isApprovedProviderUser requires role=provider and providerDetails.isApproved=true', () => {
  assert.equal(isApprovedProviderUser(customerUser), false);
  assert.equal(isApprovedProviderUser(pendingApplicant), false);
  assert.equal(isApprovedProviderUser(approvedProvider), true);
  assert.equal(isApprovedProviderUser(null), false);
});

test('approved providers redirect legacy /dashboard tabs into canonical Provider UI', () => {
  assert.deepEqual(resolveLegacyDashboardTarget('?tab=profile', approvedProvider), {
    path: PROVIDER_URLS.ACCOUNT_PROFILE,
    fullDocument: true,
  });
  assert.deepEqual(resolveLegacyDashboardTarget('?tab=services', approvedProvider), {
    path: PROVIDER_URLS.ACCOUNT_SERVICES,
    fullDocument: true,
  });
  assert.deepEqual(resolveLegacyDashboardTarget('?tab=hourly_offerings', approvedProvider), {
    path: PROVIDER_URLS.ACCOUNT_SERVICES,
    fullDocument: true,
  });
  assert.deepEqual(resolveLegacyDashboardTarget('?tab=requests', approvedProvider), {
    path: '/provider-app/jobs?status=pending',
    fullDocument: true,
  });
  assert.deepEqual(
    resolveLegacyDashboardTarget('?tab=payments&section=settlement', approvedProvider),
    { path: PROVIDER_URLS.SETTLEMENT, fullDocument: true }
  );
  assert.deepEqual(resolveLegacyDashboardTarget('?tab=reviews', approvedProvider), {
    path: PROVIDER_URLS.ACCOUNT_REVIEWS,
    fullDocument: true,
  });
  assert.deepEqual(resolveLegacyDashboardTarget('?tab=help', approvedProvider), {
    path: PROVIDER_URLS.ACCOUNT_SUPPORT,
    fullDocument: true,
  });
  assert.deepEqual(resolveLegacyDashboardTarget('?tab=notifications', approvedProvider), {
    path: PROVIDER_URLS.ACCOUNT_NOTIFICATIONS,
    fullDocument: true,
  });
  assert.deepEqual(resolveLegacyDashboardTarget('?tab=login_devices', approvedProvider), {
    path: PROVIDER_URLS.ACCOUNT_DEVICES,
    fullDocument: true,
  });
  assert.deepEqual(resolveLegacyDashboardTarget('', approvedProvider), {
    path: PROVIDER_URLS.HOME,
    fullDocument: true,
  });
  // Own bookings & onboarding stay in canonical customer routes
  assert.deepEqual(resolveLegacyDashboardTarget('?tab=bookings', approvedProvider), {
    path: CUSTOMER_ROUTES.BOOKINGS,
    fullDocument: false,
  });
  assert.deepEqual(resolveLegacyDashboardTarget('?tab=bookings&status=completed', approvedProvider), {
    path: '/bookings?status=completed',
    fullDocument: false,
  });
});

test('customers and pending applicants stay inside canonical Customer UI', () => {
  assert.deepEqual(resolveLegacyDashboardTarget('', customerUser), {
    path: CUSTOMER_ROUTES.ACCOUNT,
    fullDocument: false,
  });
  assert.deepEqual(resolveLegacyDashboardTarget('?tab=profile', customerUser), {
    path: CUSTOMER_ROUTES.ACCOUNT_PROFILE,
    fullDocument: false,
  });
  assert.deepEqual(resolveLegacyDashboardTarget('?tab=addresses', customerUser), {
    path: CUSTOMER_ROUTES.ACCOUNT_ADDRESSES,
    fullDocument: false,
  });
  assert.deepEqual(resolveLegacyDashboardTarget('?tab=bookings', customerUser), {
    path: CUSTOMER_ROUTES.BOOKINGS,
    fullDocument: false,
  });
  assert.deepEqual(resolveLegacyDashboardTarget('?tab=payments', customerUser), {
    path: CUSTOMER_ROUTES.ACCOUNT_PAYMENTS,
    fullDocument: false,
  });
  assert.deepEqual(resolveLegacyDashboardTarget('?tab=reviews', customerUser), {
    path: CUSTOMER_ROUTES.ACCOUNT_REVIEWS,
    fullDocument: false,
  });
  assert.deepEqual(resolveLegacyDashboardTarget('?tab=favorites', customerUser), {
    path: CUSTOMER_ROUTES.ACCOUNT_FAVORITES,
    fullDocument: false,
  });
  assert.deepEqual(resolveLegacyDashboardTarget('?tab=notifications', customerUser), {
    path: CUSTOMER_ROUTES.ACCOUNT_NOTIFICATIONS,
    fullDocument: false,
  });
  assert.deepEqual(resolveLegacyDashboardTarget('?tab=login_devices', customerUser), {
    path: CUSTOMER_ROUTES.ACCOUNT_DEVICES,
    fullDocument: false,
  });
  assert.deepEqual(resolveLegacyDashboardTarget('?tab=help', customerUser), {
    path: CUSTOMER_ROUTES.ACCOUNT_SUPPORT,
    fullDocument: false,
  });
  assert.deepEqual(resolveLegacyDashboardTarget('?tab=requests', pendingApplicant), {
    path: CUSTOMER_ROUTES.BECOME_PROVIDER,
    fullDocument: false,
  });
  assert.deepEqual(resolveLegacyDashboardTarget('?tab=services', pendingApplicant), {
    path: CUSTOMER_ROUTES.BECOME_PROVIDER,
    fullDocument: false,
  });
  assert.deepEqual(resolveLegacyDashboardTarget('?tab=profile', approvedProviderInCustomerMode), {
    path: PROVIDER_URLS.ACCOUNT_PROFILE,
    fullDocument: true,
  });
  assert.deepEqual(resolveLegacyDashboardTarget('?tab=addresses', approvedProviderInCustomerMode), {
    path: PROVIDER_URLS.HOME,
    fullDocument: true,
  });
  // Explicit settlement deep link always routes approved providers to Provider Earnings
  assert.deepEqual(
    resolveLegacyDashboardTarget('?tab=payments&section=settlement', approvedProviderInCustomerMode),
    { path: PROVIDER_URLS.SETTLEMENT, fullDocument: true }
  );
  // Consistency check: Provider URLs prefix basename-relative paths cleanly
  assert.equal(PROVIDER_URLS.ACCOUNT_PROFILE, `/provider-app${PROVIDER_APP_PATHS.ACCOUNT_PROFILE}`);
});

test('resolveProfileIconDestination enforces role, viewport, and installed PWA priority rules', () => {
  // Customer -> always /account across every device & mode
  for (const isDesktop of [false, true]) {
    for (const isStandalonePwa of [false, true]) {
      assert.deepEqual(
        resolveProfileIconDestination({ user: customerUser, isDesktop, isStandalonePwa }),
        { path: CUSTOMER_ROUTES.ACCOUNT, fullDocument: false }
      );
      assert.deepEqual(
        resolveProfileIconDestination({ user: pendingApplicant, isDesktop, isStandalonePwa }),
        { path: CUSTOMER_ROUTES.ACCOUNT, fullDocument: false }
      );
      assert.deepEqual(
        resolveProfileIconDestination({ user: null, isDesktop, isStandalonePwa }),
        { path: CUSTOMER_ROUTES.ACCOUNT, fullDocument: false }
      );
    }
  }

  // Approved provider on desktop browser -> Provider App dashboard
  assert.deepEqual(
    resolveProfileIconDestination({
      user: approvedProvider,
      isDesktop: true,
      isStandalonePwa: false,
    }),
    { path: PROVIDER_URLS.HOME, fullDocument: true }
  );

  // Approved provider on mobile browser -> /account
  assert.deepEqual(
    resolveProfileIconDestination({
      user: approvedProvider,
      isDesktop: false,
      isStandalonePwa: false,
    }),
    { path: CUSTOMER_ROUTES.ACCOUNT, fullDocument: false }
  );

  // Approved provider in installed customer PWA -> /account (overrides desktop viewport)
  assert.deepEqual(
    resolveProfileIconDestination({
      user: approvedProvider,
      isDesktop: true,
      isStandalonePwa: true,
    }),
    { path: CUSTOMER_ROUTES.ACCOUNT, fullDocument: false }
  );
  assert.deepEqual(
    resolveProfileIconDestination({
      user: approvedProvider,
      isDesktop: false,
      isStandalonePwa: true,
    }),
    { path: CUSTOMER_ROUTES.ACCOUNT, fullDocument: false }
  );
});
