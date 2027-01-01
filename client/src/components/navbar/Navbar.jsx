import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { ShoppingBag } from 'lucide-react';
import useAuthStore from '../../store/useAuthStore';
import useNotificationStore from '../../store/useNotificationStore';
import useCartStore, { computeCartSummary } from '../../store/useCartStore';
import { acquireSocket, releaseSocket } from '../../utils/socket';
import { useIsStandaloneApp } from '../../utils/pwa';
import useIsDesktopViewport from '../../hooks/useIsDesktopViewport';
import { resolveProfileIconDestination } from '../../utils/routes';
import BrandLogo from '../ui/BrandLogo';

import LocationSelector from './LocationSelector';
import ServiceSearch from './ServiceSearch';
import LocationModal from './LocationModal';
import NotificationMenu from './NotificationMenu';
import ProfileDropdown from './ProfileDropdown';

import '../../styles/Navbar.css';
import '../../styles/ProviderMarketplace.css';

const Navbar = () => {
  const { user, logout, userLocation, setLocation, updateUserInfo } = useAuthStore();
  const { notifications, unreadCount, fetchNotifications, addNotification, setUnreadCount, markAllAsRead } =
    useNotificationStore();
  const cartItems = useCartStore((s) => s.items);
  const openCartDrawer = useCartStore((s) => s.openDrawer);
  const { itemCount } = computeCartSummary(cartItems);

  const navigate = useNavigate();
  const location = useLocation();

  const [showLocationModal, setShowLocationModal] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  const [showProfileMenu, setShowProfileMenu] = useState(false);
  const [searchKeyword, setSearchKeyword] = useState('');
  const [isScrolled, setIsScrolled] = useState(false);
  const isStandalone = useIsStandaloneApp();
  const isDesktop = useIsDesktopViewport();
  const profileDest = resolveProfileIconDestination({
    user,
    isDesktop,
    isStandalonePwa: isStandalone,
  });

  const isHomeRoute = location.pathname === '/';
  const isAccountRoute =
    location.pathname === '/account' ||
    location.pathname.startsWith('/account/') ||
    location.pathname === '/bookings' ||
    location.pathname.startsWith('/bookings/');
  const isCheckoutRoute =
    location.pathname === '/checkout' ||
    location.pathname.startsWith('/book/');

  useEffect(() => {
    if (!isHomeRoute) return undefined;
    const handleScroll = () => {
      setIsScrolled(window.scrollY > 16);
    };
    handleScroll();
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, [isHomeRoute]);

  const notificationRef = useRef(null);
  const profileMenuRef = useRef(null);

  useEffect(() => {
    if (!user?._id) return undefined;
    fetchNotifications('CUSTOMER');

    const socket = acquireSocket(user._id);
    if (!socket) return undefined;

    const handleNewNotification = (notif) => {
      addNotification(notif, { appType: 'CUSTOMER', showBubble: true });
    };
    const handleBadgeUpdate = (evt) => {
      if (evt?.appType === 'CUSTOMER') {
        setUnreadCount(evt.unreadCount, 'CUSTOMER');
        if (evt.listCleared) fetchNotifications('CUSTOMER');
      }
    };

    socket.on('newNotification', handleNewNotification);
    socket.on('notificationBadgeUpdate', handleBadgeUpdate);
    return () => {
      socket.off('newNotification', handleNewNotification);
      socket.off('notificationBadgeUpdate', handleBadgeUpdate);
      releaseSocket();
    };
  }, [user?._id, fetchNotifications, addNotification, setUnreadCount]);

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (notificationRef.current && !notificationRef.current.contains(event.target)) {
        setShowNotifications(false);
      }
      if (profileMenuRef.current && !profileMenuRef.current.contains(event.target)) {
        setShowProfileMenu(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Ensure only one header overlay is open at a time
  const handleOpenLocation = useCallback(() => {
    setShowNotifications(false);
    setShowProfileMenu(false);
    setShowLocationModal(true);
  }, []);

  const handleSetNotifications = useCallback((nextValue) => {
    setShowNotifications((prev) => {
      const resolved = typeof nextValue === 'function' ? nextValue(prev) : nextValue;
      if (resolved) {
        setShowProfileMenu(false);
        setShowLocationModal(false);
      }
      return resolved;
    });
  }, []);

  const handleSetProfileMenu = useCallback((nextValue) => {
    setShowProfileMenu((prev) => {
      const resolved = typeof nextValue === 'function' ? nextValue(prev) : nextValue;
      if (resolved) {
        setShowNotifications(false);
        setShowLocationModal(false);
      }
      return resolved;
    });
  }, []);

  const submitSearch = () => {
    const trimmed = searchKeyword.trim();
    if (!trimmed) {
      navigate('/');
      return;
    }
    const lower = trimmed.toLowerCase();
    const keywordMap = [
      { re: /plumb|tap|sink|toilet|shower|drain|pipe|tank|grout/, slug: 'plumbers' },
      { re: /electr|switch|fan|light|wiring|doorbell/, slug: 'electricians' },
      { re: /carpent|door|lock|furniture|shelf|drill/, slug: 'carpenters' },
      { re: /salon|spa|thread|wax|facial|manicure|pedicure|hair|massage/, slug: 'salon' },
      { re: /clean|sofa|bath|kitchen/, slug: 'cleaning' },
      { re: /\bac\b|cool|fridge|refrigerator|washing|geyser|chimney|tv|purifier|ro/, slug: 'ac-repair' },
      { re: /paint|waterproof|wall/, slug: 'painters' },
      { re: /tutor|math|coding|english/, slug: 'tutors' },
      { re: /grocer/, slug: 'groceries' },
    ];
    const matched = keywordMap.find((entry) => entry.re.test(lower));
    if (matched) {
      navigate(`/categories/${encodeURIComponent(matched.slug)}`);
    } else {
      navigate('/');
    }
  };

  const handleLogout = useCallback(() => {
    logout();
    navigate('/login', { replace: true });
  }, [logout, navigate]);

  return (
    <>
      <header
        className={`navbar-main${isHomeRoute ? ' is-hero-overlay' : ''}${
          isHomeRoute && isScrolled ? ' is-scrolled' : ''
        }${isStandalone ? ' is-standalone-app' : ''}${
          isAccountRoute ? ' is-account-route' : ''
        }${isCheckoutRoute ? ' is-checkout-route' : ''}`}
      >
        <div className="container navbar-container">
          <div className="nav-left">
            <Link to="/" className="navbar-logo skillnear-logo" aria-label="SkillNear home">
              <BrandLogo size={44} ariaHidden className="navbar-logo-img" />
              <span className="navbar-wordmark" aria-hidden="true">
                <span>Skill</span>
                <span>Near</span>
              </span>
            </Link>

            <div className="nav-search-group">
              <LocationSelector
                userLocation={userLocation}
                onClick={handleOpenLocation}
              />

              <ServiceSearch
                id="navbar-search-input"
                value={searchKeyword}
                onChange={setSearchKeyword}
                onSubmit={submitSearch}
                className="hide-on-mobile"
              />
            </div>
          </div>

          <nav className="nav-right" aria-label="Primary">
            <button
              type="button"
              className="nav-circle-btn"
              onClick={openCartDrawer}
              aria-label={`Open cart (${itemCount} ${itemCount === 1 ? 'item' : 'items'})`}
            >
              <ShoppingBag size={18} strokeWidth={1.9} aria-hidden="true" />
              {itemCount > 0 && <span className="notif-badge">{itemCount}</span>}
            </button>

            {user && (
              <NotificationMenu
                show={showNotifications}
                setShow={handleSetNotifications}
                notifications={notifications}
                unreadCount={unreadCount}
                markAllAsRead={markAllAsRead}
                user={user}
                navigate={navigate}
                notificationRef={notificationRef}
              />
            )}

            <ProfileDropdown
              show={showProfileMenu}
              setShow={handleSetProfileMenu}
              user={user}
              profileDest={profileDest}
              onLogout={handleLogout}
              menuRef={profileMenuRef}
            />
          </nav>
        </div>

        <div className="container nav-mobile-search show-on-mobile">
          <ServiceSearch
            id="mobile-nav-search"
            value={searchKeyword}
            onChange={setSearchKeyword}
            onSubmit={submitSearch}
            className="sn-service-search--mobile"
          />
        </div>
      </header>

      <LocationModal
        show={showLocationModal}
        onClose={() => setShowLocationModal(false)}
        user={user}
        userLocation={userLocation}
        setLocation={setLocation}
        updateUserInfo={updateUserInfo}
      />
    </>
  );
};

export default Navbar;
