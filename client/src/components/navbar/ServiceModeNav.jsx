import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Store } from 'lucide-react';
import { ServicesIcon, ProvidersIcon } from '../ui/icons';
import { CUSTOMER_ROUTES } from '../../utils/routes';
import './ServiceModeNav.css';

const MODE_ITEMS = [
  {
    key: 'services',
    label: 'Services',
    to: CUSTOMER_ROUTES.HOME,
    icon: ServicesIcon,
    isActive: (pathname) =>
      pathname === '/' ||
      pathname.startsWith('/categories') ||
      pathname.startsWith('/services'),
  },
  {
    key: 'manual',
    label: 'Manual Pickup',
    to: CUSTOMER_ROUTES.PROVIDERS,
    icon: ProvidersIcon,
    isActive: (pathname) =>
      pathname === '/providers' ||
      pathname.startsWith('/providers/') ||
      pathname.startsWith('/provider-booking'),
  },
  {
    key: 'shops',
    label: 'Nearby Shops',
    to: CUSTOMER_ROUTES.SHOPS,
    icon: Store,
    isActive: (pathname) =>
      pathname === '/shops' || pathname.startsWith('/shops/'),
  },
];

/**
 * Single floating desktop bottom dock for global service mode switching
 * (Services | Manual Pickup | Nearby Shops). Hidden below 1024px so mobile
 * navigation remains untouched with no duplicate bottom bars.
 */
const ServiceModeNav = () => {
  const { pathname } = useLocation();

  return (
    <div className="sn-mode-nav-bar">
      <nav className="sn-mode-nav" aria-label="Service modes">
        {MODE_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = item.isActive(pathname);
          return (
            <Link
              key={item.key}
              to={item.to}
              className={`sn-mode-nav__tab${active ? ' is-active' : ''}`}
              aria-current={active ? 'page' : undefined}
            >
              <Icon size={19} strokeWidth={active ? 2.25 : 1.65} aria-hidden="true" />
              <span className="sn-mode-nav__label">{item.label}</span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
};

export default ServiceModeNav;
