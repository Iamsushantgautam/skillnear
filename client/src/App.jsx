import React, { useEffect, useRef, useState, lazy, Suspense } from 'react';
import { BrowserRouter as Router, Routes, Route, Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { Toaster, toast } from 'react-hot-toast';
import ScrollToTop from './components/ScrollToTop';
import Navbar from './components/navbar/Navbar';
import ServiceModeNav from './components/navbar/ServiceModeNav';
import Footer from './components/Footer';
import CartDrawer from './components/cart/CartDrawer';
import ReplaceCartModal from './components/cart/ReplaceCartModal';
import BottomNavigation from './components/layout/BottomNavigation';
import ActiveBookingPill from './components/booking/ActiveBookingPill';
import ProtectedRoute from './components/ProtectedRoute';
import ErrorBoundary from './components/ErrorBoundary';
import PageLoader from './components/PageLoader';
import ProviderLocationTracker from './components/ProviderLocationTracker';
import NotificationBubble from './components/notifications/NotificationBubble';
import OfflineBanner from './components/pwa/OfflineBanner';
import AppLaunchSplash from './components/pwa/AppLaunchSplash';
import PullToRefresh from './components/pwa/PullToRefresh';
import RouteSeoManager from './components/seo/RouteSeoManager';
import { BookingStatusProvider } from './context/BookingStatusProvider';
import Home from './pages/home/Home';
import useAuthStore from './store/useAuthStore';
import useCartStore, { computeCartSummary } from './store/useCartStore';
import { getCategoryPath } from './utils/catalog';
import useNotificationStore from './store/useNotificationStore';
import useChatUnreadStore from './store/useChatUnreadStore';
import { acquireSocket, releaseSocket } from './utils/socket';
import {
  registerAppServiceWorker,
  applyServiceWorkerUpdate,
  useIsStandaloneApp,
} from './utils/pwa';
import { isSupportedCity, isSupportedPincode } from './config/launchCity';
import api from './utils/api';
import './App.css';

const Login = lazy(() => import('./pages/auth/Login'));
const Register = lazy(() => import('./pages/auth/Register'));
const ServiceOptionsPage = lazy(() => import('./pages/catalog/ServiceOptionsPage'));
const LegacyServiceRedirect = lazy(() => import('./components/services/LegacyServiceRedirect'));
const BookingFlow = lazy(() => import('./pages/booking/BookingFlow'));
const ProviderFindingPage = lazy(() => import('./pages/booking/ProviderFindingPage'));
const Dashboard = lazy(() => import('./pages/common/LegacyDashboardRedirect'));
const AccountPage = lazy(() => import('./pages/account/AccountPage'));
const Chat = lazy(() => import('./pages/booking/Chat'));
const ForgotPassword = lazy(() => import('./pages/auth/ForgotPassword'));
const ShopFinder = lazy(() => import('./pages/catalog/ShopFinder'));
const PublicProfile = lazy(() => import('./pages/profile/PublicProfile'));
const About = lazy(() => import('./pages/company/About'));
const Founder = lazy(() => import('./pages/company/Founder'));
const Contact = lazy(() => import('./pages/company/Contact'));
const PrivacyPolicy = lazy(() => import('./pages/legal/PrivacyPolicy'));
const AdditionalPolicy = lazy(() => import('./pages/legal/AdditionalPolicy'));
const Terms = lazy(() => import('./pages/legal/Terms'));
const HowItWorks = lazy(() => import('./pages/company/HowItWorks'));
const SuccessStories = lazy(() => import('./pages/company/SuccessStories'));
const ProviderGuidelines = lazy(() => import('./pages/legal/ProviderGuidelines'));
const Invoice = lazy(() => import('./pages/booking/Invoice'));
const BookingDetailsPage = lazy(() => import('./pages/booking/BookingDetailsPage'));
const FindProvidersHome = lazy(() => import('./pages/providers/FindProvidersHome'));
const ProviderListingPage = lazy(() => import('./pages/providers/ProviderListingPage'));
const ProviderProfilePage = lazy(() => import('./pages/providers/ProviderProfilePage'));
const ProviderBookingPage = lazy(() => import('./pages/providers/ProviderBookingPage'));
const BookingsPage = lazy(() => import('./pages/providers/BookingsPage'));
const BecomeProviderPage = lazy(() => import('./pages/providers/BecomeProviderPage'));

const LegacyCartRedirect = () => {
  const navigate = useNavigate();
  const items = useCartStore((s) => s.items);
  const openDrawer = useCartStore((s) => s.openDrawer);
  const redirectedRef = useRef(false);

  useEffect(() => {
    if (redirectedRef.current) return;
    redirectedRef.current = true;
    const summary = computeCartSummary(items);
    const firstItem = items[0];
    const categoryLabel = summary.activeCategory || firstItem?.category || '';
    const target = categoryLabel
      ? getCategoryPath(categoryLabel)
      : firstItem?.categoryId
        ? getCategoryPath(firstItem.categoryId)
        : '/';
    navigate(target, { replace: true });
    openDrawer();
  }, [items, navigate, openDrawer]);

  return null;
};

const NotFound = () => (
  <div className="container" style={{ padding: '80px 20px', textAlign: 'center' }}>
    <h1 style={{ fontSize: '2rem', fontWeight: 700, marginBottom: '12px' }}>Page not found</h1>
    <p style={{ color: 'var(--text-muted)', marginBottom: '24px' }}>
      The page you requested does not exist or may have moved.
    </p>
    <Link to="/" className="btn-primary">Back to home</Link>
  </div>
);

function MainLayout() {
  const { user, userLocation, setLocation, updateUserInfo } = useAuthStore();
  const location = useLocation();
  const navigate = useNavigate();
  const isStandalone = useIsStandaloneApp();
  const geoRef = useRef({
    city: userLocation?.city,
    locality: userLocation?.locality,
    pincode: userLocation?.pincode,
    hasToken: Boolean(user?.token),
    userId: user?._id || '',
  });

  useEffect(() => {
    geoRef.current = {
      city: userLocation?.city,
      locality: userLocation?.locality,
      pincode: userLocation?.pincode,
      hasToken: Boolean(user?.token),
      userId: user?._id || '',
    };
  }, [userLocation?.city, userLocation?.locality, userLocation?.pincode, user?.token, user?._id]);

  // Automatically capture real GPS coordinates on site visit and after login,
  // saving to geoCoordinates + locationHistory without overwriting the saved primary address.
  useEffect(() => {
    if (!navigator.geolocation) return undefined;
    const visitKey = `sn_visit_gps_${user?._id || 'guest'}`;
    try {
      const lastRecorded = Number(sessionStorage.getItem(visitKey) || 0);
      if (lastRecorded && Date.now() - lastRecorded < 5 * 60 * 1000) {
        return undefined;
      }
    } catch {
      /* ignore sessionStorage errors */
    }

    const controller = new AbortController();
    let cancelled = false;

    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        if (cancelled) return;
        const { latitude, longitude } = pos.coords;
        if (
          !Number.isFinite(latitude) ||
          !Number.isFinite(longitude) ||
          (Math.abs(latitude) < 0.0001 && Math.abs(longitude) < 0.0001)
        ) {
          return;
        }

        let city = '';
        let state = '';
        let locality = '';
        let pincode = '';

        try {
          const res = await fetch(
            `https://nominatim.openstreetmap.org/reverse?format=json&lat=${latitude}&lon=${longitude}&zoom=18&addressdetails=1`,
            { signal: controller.signal }
          );
          if (res.ok) {
            const data = await res.json();
            if (!cancelled && data?.address) {
              city = data.address.city || data.address.town || data.address.village || '';
              state = data.address.state || '';
              locality =
                data.address.suburb ||
                data.address.neighbourhood ||
                data.address.quarter ||
                data.address.city_district ||
                '';
              pincode = data.address.postcode || '';
            }
          }
        } catch {
          /* still record raw GPS coordinates even if reverse geocoding times out */
        }
        if (cancelled) return;

        const inLucknow = isSupportedCity(city) || isSupportedPincode(pincode);
        const safePin = isSupportedPincode(pincode) ? pincode : '';

        if (inLucknow) {
          const changedLocality =
            (safePin && safePin !== geoRef.current.pincode) ||
            (locality && locality !== geoRef.current.locality);
          setLocation({
            city: 'Lucknow',
            state: 'Uttar Pradesh',
            locality: locality || geoRef.current.locality || '',
            pincode: safePin || geoRef.current.pincode || '',
            lat: latitude,
            lng: longitude,
          });
          if (changedLocality && !geoRef.current.locality) {
            toast.success(`Location set to ${locality ? `${locality}, ` : ''}Lucknow`);
          }
        }

        if (geoRef.current.hasToken) {
          try {
            const { data: syncRes } = await api.put('/api/users/location', {
              lat: latitude,
              lng: longitude,
              locality,
              city: city || (inLucknow ? 'Lucknow' : ''),
              state: state || (inLucknow ? 'Uttar Pradesh' : ''),
              pincode: safePin || pincode,
              historyOnly: true,
            });
            try {
              sessionStorage.setItem(visitKey, String(Date.now()));
            } catch {
              /* ignore */
            }
            if (syncRes?.geoCoordinates || syncRes?.locationHistory) {
              updateUserInfo({
                geoCoordinates: syncRes.geoCoordinates,
                locationHistory: syncRes.locationHistory,
              });
            }
          } catch {
            /* keep local location even if remote sync fails */
          }
        }
      },
      () => {
        /* user declined or geolocation unavailable */
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
    );

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [setLocation, updateUserInfo, user?._id, user?.token]);

  const isCheckoutRoute =
    location.pathname === '/checkout' ||
    location.pathname.startsWith('/book/');
  const isAuthModalRoute =
    location.pathname === '/login' ||
    location.pathname === '/register' ||
    location.pathname === '/forgot-password';
  const backgroundLocation = isAuthModalRoute
    ? (location.state?.backgroundLocation || { pathname: '/' })
    : location;

  const closeAuthModal = () => {
    navigate(backgroundLocation, { replace: true });
  };

  return (
    <>
      <Navbar />
      <PullToRefresh hasFixedHeader={location.pathname === '/'} />
      <main
        className={`main-content${isStandalone ? ' main-content--standalone' : ''}${
          isCheckoutRoute ? ' main-content--checkout' : ''
        }`}
      >
        <Suspense fallback={<PageLoader />}>
          <Routes location={backgroundLocation}>
            <Route path="/" element={<Home />} />
            <Route path="/shops" element={<ShopFinder />} />
            <Route path="/categories/:categoryId" element={<ServiceOptionsPage />} />
            <Route path="/services/:id" element={<LegacyServiceRedirect />} />
            <Route path="/providers" element={<FindProvidersHome />} />
            <Route path="/providers/category/:categorySlug" element={<ProviderListingPage />} />
            <Route path="/providers/:providerId" element={<ProviderProfilePage />} />
            <Route path="/provider-booking/:providerId" element={<ProtectedRoute><ProviderBookingPage /></ProtectedRoute>} />
            <Route path="/become-a-provider" element={<ProtectedRoute><BecomeProviderPage /></ProtectedRoute>} />
            <Route path="/bookings" element={<ProtectedRoute><BookingsPage /></ProtectedRoute>} />
            <Route path="/account" element={<ProtectedRoute><AccountPage /></ProtectedRoute>} />
            <Route path="/account/favorites" element={<NotFound />} />
            <Route path="/account/favorites/*" element={<NotFound />} />
            <Route path="/account/:section" element={<ProtectedRoute><AccountPage /></ProtectedRoute>} />
            <Route path="/account/:section/:itemId" element={<ProtectedRoute><AccountPage /></ProtectedRoute>} />
            <Route path="/cart" element={<LegacyCartRedirect />} />
            <Route path="/checkout" element={<ProtectedRoute><BookingFlow /></ProtectedRoute>} />
            <Route path="/book/:id" element={<BookingFlow />} />
            <Route path="/u/:username" element={<PublicProfile />} />
            <Route path="/about" element={<About />} />
            <Route path="/founder" element={<Founder />} />
            <Route path="/contact" element={<Contact />} />
            <Route path="/privacy" element={<PrivacyPolicy />} />
            <Route path="/terms" element={<Terms />} />
            <Route path="/cookie-policy" element={<AdditionalPolicy policy="cookie-policy" />} />
            <Route path="/cancellation-refund-policy" element={<AdditionalPolicy policy="cancellation-refund-policy" />} />
            <Route path="/payment-policy" element={<Navigate to="/cancellation-refund-policy" replace />} />
            <Route path="/safety-verification-policy" element={<AdditionalPolicy policy="safety-verification-policy" />} />
            <Route path="/grievance-policy" element={<AdditionalPolicy policy="grievance-policy" />} />
            <Route path="/data-deletion-policy" element={<Navigate to="/privacy#account-data-deletion" replace />} />
            <Route path="/how-it-works" element={<HowItWorks />} />
            <Route path="/success-stories" element={<SuccessStories />} />
            <Route path="/provider-guidelines" element={<ProviderGuidelines />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </Suspense>
      </main>
      {isAuthModalRoute && (
        <Suspense fallback={null}>
          {location.pathname === '/login' ? (
            <Login onClose={closeAuthModal} />
          ) : location.pathname === '/register' ? (
            <Register onClose={closeAuthModal} />
          ) : (
            <ForgotPassword onClose={closeAuthModal} />
          )}
        </Suspense>
      )}
      <CartDrawer />
      <ReplaceCartModal />
      <ActiveBookingPill />
      {!isCheckoutRoute && <BottomNavigation />}
      {!isCheckoutRoute && <ServiceModeNav />}
      {!isStandalone && !isCheckoutRoute && <Footer />}
    </>
  );
}

function CustomerPwaBridge() {
  const navigate = useNavigate();
  const addNotification = useNotificationStore((s) => s.addNotification);
  const [swUpdateReg, setSwUpdateReg] = useState(null);

  useEffect(() => {
    registerAppServiceWorker('CUSTOMER', {
      onPushEvent: (payload) => {
        if (payload) {
          addNotification(payload, { appType: 'CUSTOMER', showBubble: true });
        }
      },
      onUpdateAvailable: (reg) => setSwUpdateReg(reg),
    });
  }, [addNotification]);

  const handleRefresh = () => {
    if (swUpdateReg?.waiting) {
      const started = applyServiceWorkerUpdate(swUpdateReg);
      setSwUpdateReg(null);
      if (!started) window.location.reload();
    }
  };

  return (
    <>
      <OfflineBanner />
      <NotificationBubble
        onNavigate={(link) => {
          if (link.startsWith('/provider-app')) {
            window.location.assign(link);
          } else {
            navigate(link);
          }
        }}
      />
      {swUpdateReg && (
        <div
          role="status"
          style={{
            position: 'fixed',
            bottom: 72,
            left: 16,
            right: 16,
            maxWidth: 400,
            margin: '0 auto',
            zIndex: 900,
            background: '#0f0f0f',
            color: '#fff',
            padding: '10px 14px',
            borderRadius: 10,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            fontSize: 13,
          }}
        >
          <span>New SkillNear update available</span>
          <button
            type="button"
            className="sn-offline-banner__btn"
            onClick={handleRefresh}
          >
            Refresh
          </button>
        </div>
      )}
    </>
  );
}

function App() {
  const userToken = useAuthStore((s) => s.user?.token);
  const refreshProfile = useAuthStore((s) => s.refreshProfile);
  const applyRemoteProfileUpdate = useAuthStore((s) => s.applyRemoteProfileUpdate);
  const applyRemoteAddressUpdate = useAuthStore((s) => s.applyRemoteAddressUpdate);
  const user = useAuthStore((s) => s.user);
  const startChatListening = useChatUnreadStore((s) => s.startListening);
  const stopChatListening = useChatUnreadStore((s) => s.stopListening);
  const clearBookingUnread = useChatUnreadStore((s) => s.clearBookingUnread);
  const addNotification = useNotificationStore((s) => s.addNotification);

  useEffect(() => {
    if (!userToken || !user?._id) {
      stopChatListening();
      return undefined;
    }
    startChatListening(user, { appType: 'CUSTOMER' });
    const socket = acquireSocket(user._id, userToken);
    if (!socket) return () => stopChatListening();

    const onChatNotification = (evt) => {
      if (!evt || evt.appType !== 'CUSTOMER') return;
      const openId = useChatUnreadStore.getState().activeOpenBookingId;
      if (openId && String(openId) === String(evt.bookingId)) return;
      addNotification(
        {
          _id: evt.eventId || `chat-${evt.messageId}`,
          eventId: evt.eventId,
          appType: 'CUSTOMER',
          type: 'new_message',
          title: evt.title || 'New message from your service provider',
          message: 'Tap to open your booking chat.',
          link: evt.link || `/chat?booking=${evt.bookingId}`,
          createdAt: evt.createdAt,
        },
        { appType: 'CUSTOMER', showBubble: true }
      );
    };
    const onChatRead = (evt) => {
      if (evt?.bookingId && String(evt.readerId) === String(user._id)) {
        clearBookingUnread(evt.bookingId);
      }
    };
    const onCartUpdated = (evt) => {
      if (!evt || String(evt.userId) !== String(user._id)) return;
      useCartStore.getState().applyServerCart(evt, { userId: user._id });
    };
    const onProfileUpdated = (evt) => {
      if (!evt || String(evt.userId) !== String(user._id)) return;
      applyRemoteProfileUpdate(evt);
    };
    const onAddressUpdated = (evt) => {
      if (!evt || String(evt.userId) !== String(user._id)) return;
      applyRemoteAddressUpdate(evt);
    };
    const onReconnect = () => {
      refreshProfile();
      useCartStore.getState().syncFromServer();
    };

    socket.on('chatNotification', onChatNotification);
    socket.on('chatRead', onChatRead);
    socket.on('cartUpdated', onCartUpdated);
    socket.on('profileUpdated', onProfileUpdated);
    socket.on('addressUpdated', onAddressUpdated);
    socket.on('connect', onReconnect);
    return () => {
      socket.off('chatNotification', onChatNotification);
      socket.off('chatRead', onChatRead);
      socket.off('cartUpdated', onCartUpdated);
      socket.off('profileUpdated', onProfileUpdated);
      socket.off('addressUpdated', onAddressUpdated);
      socket.off('connect', onReconnect);
      releaseSocket();
      stopChatListening();
    };
  }, [
    userToken,
    user,
    startChatListening,
    stopChatListening,
    clearBookingUnread,
    addNotification,
    applyRemoteProfileUpdate,
    applyRemoteAddressUpdate,
    refreshProfile,
  ]);

  // Cross-device hydration on login, launch, focus, visibility return, and network reconnect
  useEffect(() => {
    if (!userToken) return undefined;
    const controller = new AbortController();
    refreshProfile(controller.signal);
    useCartStore.getState().syncFromServer({ force: true });

    const resyncAll = () => {
      if (document.visibilityState === 'hidden') return;
      refreshProfile();
      useCartStore.getState().syncFromServer();
    };
    const onOnline = () => {
      refreshProfile();
      useCartStore.getState().syncFromServer();
    };

    window.addEventListener('focus', resyncAll);
    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', resyncAll);
    return () => {
      controller.abort();
      window.removeEventListener('focus', resyncAll);
      window.removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', resyncAll);
    };
  }, [userToken, refreshProfile]);

  return (
    <ErrorBoundary>
      <AppLaunchSplash appType="CUSTOMER" />
      <Router>
        <BookingStatusProvider>
          <ScrollToTop />
          <RouteSeoManager />
          <CustomerPwaBridge />
          <div className="app-container">
            <Toaster position="top-center" reverseOrder={false} />
            <ProviderLocationTracker />
            <Suspense fallback={<PageLoader />}>
              <Routes>
                <Route path="/finding/:bookingId" element={<ProtectedRoute><ProviderFindingPage /></ProtectedRoute>} />
                <Route path="/chat" element={<ProtectedRoute><Chat /></ProtectedRoute>} />
                <Route path="/chat/:bookingId" element={<ProtectedRoute><Chat /></ProtectedRoute>} />
                <Route path="/invoice/:id" element={<ProtectedRoute><Invoice /></ProtectedRoute>} />
                <Route path="/bookings/:id" element={<ProtectedRoute><BookingDetailsPage /></ProtectedRoute>} />
                <Route path="/dashboard" element={<Dashboard />} />
                <Route path="/dashboard/*" element={<Dashboard />} />
                <Route path="/*" element={<MainLayout />} />
              </Routes>
            </Suspense>
          </div>
        </BookingStatusProvider>
      </Router>
    </ErrorBoundary>
  );
}

export default App;
