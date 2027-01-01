import React from 'react';
import { Store } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { HomeIcon, BookingsIcon, ProvidersIcon, ProfileIcon } from '../ui/icons';
import useAuthStore from '../../store/useAuthStore';
import useIsDesktopViewport from '../../hooks/useIsDesktopViewport';
import { useIsStandaloneApp } from '../../utils/pwa';
import { CUSTOMER_ROUTES, resolveProfileIconDestination } from '../../utils/routes';
import { getUserAvatarSrc, getUserDisplayName, createInitialsAvatar } from '../../utils/userProfile';

const BottomNavigation = ({ alwaysVisible = false }) => {
  const { pathname } = useLocation();
  const user = useAuthStore((s) => s.user);
  const isDesktop = useIsDesktopViewport();
  const isStandalonePwa = useIsStandaloneApp();
  const profileDest = resolveProfileIconDestination({
    user,
    isDesktop,
    isStandalonePwa,
  });

  const isHomeActive =
    pathname === '/' ||
    pathname.startsWith('/categories') ||
    pathname.startsWith('/checkout') ||
    pathname.startsWith('/book/');
  const isShopsActive = pathname === CUSTOMER_ROUTES.SHOPS || pathname.startsWith(CUSTOMER_ROUTES.SHOPS + '/');
  const isBookingsActive = pathname.startsWith('/bookings');
  const isProvidersActive =
    pathname.startsWith('/providers') || pathname.startsWith('/provider-booking');
  const isAccountActive =
    pathname.startsWith('/account') || pathname.startsWith('/become-a-provider');

  const mainItems = [
    {
      to: CUSTOMER_ROUTES.HOME,
      label: 'Home',
      icon: HomeIcon,
      match: isHomeActive,
      ariaLabel: 'Home',
    },
    {
      to: CUSTOMER_ROUTES.BOOKINGS,
      label: 'Bookings',
      icon: BookingsIcon,
      match: isBookingsActive,
      ariaLabel: 'Bookings',
    },
    {
      to: CUSTOMER_ROUTES.PROVIDERS,
      label: 'Providers',
      icon: ProvidersIcon,
      match: isProvidersActive,
      ariaLabel: 'Providers',
    },
    {
      to: CUSTOMER_ROUTES.SHOPS,
      label: 'Shops',
      icon: Store,
      match: isShopsActive,
      ariaLabel: 'Shops',
    },
  ];

  const fullProfileName = user ? getUserDisplayName(user) : 'Profile';

  return (
    <nav
      className={`sn-bottom-nav${alwaysVisible ? ' sn-bottom-nav--tablet' : ''}`}
      aria-label="Mobile navigation"
    >
      <div className="sn-bottom-nav__row">
        <div className="sn-bottom-nav__pill" role="group" aria-label="Main sections">
          {mainItems.map((item) => {
            const Icon = item.icon;
            return (
              <Link
                key={item.label}
                to={item.to}
                className={`sn-bottom-nav__link${item.match ? ' is-active' : ''}`}
                aria-current={item.match ? 'page' : undefined}
                aria-label={item.ariaLabel}
              >
                <span className="sn-bottom-nav__icon-wrap">
                  <Icon size={19} strokeWidth={item.match ? 2.2 : 1.8} aria-hidden="true" />
                </span>
                <span className="sn-bottom-nav__label">{item.label}</span>
              </Link>
            );
          })}
        </div>

        {profileDest.fullDocument ? (
          <a
            href={profileDest.path}
            className="sn-bottom-nav__profile-pill"
            aria-label={`Open Provider App (${fullProfileName})`}
          >
            {user ? (
              <img
                src={getUserAvatarSrc(user)}
                alt={fullProfileName}
                width={40}
                height={40}
                className="sn-bottom-nav__avatar"
                onError={(e) => {
                  e.currentTarget.src = createInitialsAvatar(fullProfileName);
                }}
              />
            ) : (
              <ProfileIcon size={21} strokeWidth={1.8} aria-hidden="true" />
            )}
          </a>
        ) : (
          <Link
            to={profileDest.path}
            className={`sn-bottom-nav__profile-pill${isAccountActive ? ' is-active' : ''}`}
            aria-current={isAccountActive ? 'page' : undefined}
            aria-label={`Profile (${fullProfileName})`}
          >
            {user ? (
              <img
                src={getUserAvatarSrc(user)}
                alt={fullProfileName}
                width={40}
                height={40}
                className={`sn-bottom-nav__avatar${isAccountActive ? ' is-active' : ''}`}
                onError={(e) => {
                  e.currentTarget.src = createInitialsAvatar(fullProfileName);
                }}
              />
            ) : (
              <ProfileIcon size={21} strokeWidth={isAccountActive ? 2.2 : 1.8} aria-hidden="true" />
            )}
          </Link>
        )}
      </div>
    </nav>
  );
};

export default BottomNavigation;
