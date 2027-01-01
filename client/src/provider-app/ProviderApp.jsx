import React, { useEffect, useState, useCallback, useRef } from 'react';
import {
  BrowserRouter as Router,
  Routes,
  Navigate,
  Route,
  Link,
  useLocation,
  useNavigate,
  useSearchParams,
} from 'react-router-dom';
import { Toaster, toast } from 'react-hot-toast';
import { ShieldAlert } from 'lucide-react';
import {
  HomeIcon,
  JobsIcon,
  EarningsIcon,
  ProfileIcon,
  NotificationsIcon,
} from '../components/ui/icons';
import BrandLogo from '../components/ui/BrandLogo';
import { ExternalLink, LogOut, History } from 'lucide-react';
import { getUserAvatarSrc, getUserDisplayName, createInitialsAvatar } from '../utils/userProfile';
import {
  CUSTOMER_ROUTES,
  PROVIDER_APP_PATHS,
  resolveLegacyDashboardTarget,
} from '../utils/routes';
import useAuthStore from '../store/useAuthStore';
import useNotificationStore from '../store/useNotificationStore';
import useChatUnreadStore from '../store/useChatUnreadStore';
import { useProviderProfessionsSync } from '../store/useProviderProfessionsStore';
import api from '../utils/api';
import { acquireSocket, releaseSocket } from '../utils/socket';
import {
  registerAppServiceWorker,
  applyServiceWorkerUpdate,
  useOnlineStatus,
  useIsStandaloneApp,
} from '../utils/pwa';
import { isSettlementRequiredError } from '../utils/settlementErrors';
import { formatBookingEligibilityError } from '../utils/bookingMatchState';
import { captureCurrentProviderLocation } from '../utils/providerGps';
import ProviderLocationTracker from '../components/ProviderLocationTracker';
import NotificationBubble from '../components/notifications/NotificationBubble';
import OfflineBanner from '../components/pwa/OfflineBanner';
import AppLaunchSplash from '../components/pwa/AppLaunchSplash';
import ChatLayout from '../components/chat/ChatLayout';
import ProviderHomePage from './ProviderHomePage';
import ProviderJobsPage from './ProviderJobsPage';
import ProviderJobHistoryPage from './ProviderJobHistoryPage';
import ProviderActiveJobPage from './ProviderActiveJobPage';
import ProviderEarningsPage from './ProviderEarningsPage';
import ProviderAccountPage from './ProviderAccountPage';
import ProviderInstallPage from './ProviderInstallPage';
import Invoice from '../pages/booking/Invoice';
import { FieldError } from '../components/ui/FormField';
import { clearFieldError, focusFirstInvalidField } from '../utils/formErrors';
import './ProviderApp.css';

function ProviderLoginScreen() {
  const login = useAuthStore((s) => s.login);
  const loading = useAuthStore((s) => s.loading);
  const error = useAuthStore((s) => s.error);
  const fieldErrors = useAuthStore((s) => s.fieldErrors);
  const clearError = useAuthStore((s) => s.clearError);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [localErrors, setLocalErrors] = useState({});

  const mergedErrors = { ...(fieldErrors || {}), ...localErrors };
  const hasFieldErrors = Object.keys(fieldErrors || {}).length > 0;

  const handleSubmit = async (e) => {
    e.preventDefault();
    const nextErrors = {};
    if (!email.trim()) nextErrors.email = 'Email or username is required.';
    if (!password) nextErrors.password = 'Password is required.';
    if (Object.keys(nextErrors).length > 0) {
      setLocalErrors(nextErrors);
      focusFirstInvalidField(nextErrors, { email: 'pa-login-email', password: 'pa-login-password' });
      return;
    }
    setLocalErrors({});
    await login(email.trim(), password);
  };

  return (
    <main className="pa-install-wrap">
      <form onSubmit={handleSubmit} className="pa-install-box" style={{ textAlign: 'left' }} noValidate>
        <div style={{ textAlign: 'center' }}>
          <BrandLogo
            size={68}
            alt="SkillNear Provider"
            className="pa-install-icon"
            style={{ marginInline: 'auto' }}
          />
          <h1 style={{ margin: '12px 0 4px', fontSize: 22, fontWeight: 700 }}>
            SkillNear Provider
          </h1>
          <p style={{ margin: 0, fontSize: 13.5, color: '#545454' }}>
            Sign in with your approved partner account.
          </p>
        </div>

        {error && !hasFieldErrors && (
          <div role="alert" style={{ padding: '10px 12px', background: '#fef2f2', color: '#b91c1c', borderRadius: 8, fontSize: 13 }}>
            {error}
          </div>
        )}

        <label htmlFor="pa-login-email" style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 13, fontWeight: 600 }}>
          Email or username
          <input
            id="pa-login-email"
            type="text"
            aria-invalid={Boolean(mergedErrors.email)}
            aria-describedby={mergedErrors.email ? 'pa-login-email-err' : undefined}
            className={`pa-login-field${mergedErrors.email ? ' is-invalid' : ''}`}
            autoComplete="username"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              setLocalErrors((prev) => clearFieldError(prev, 'email'));
              if (error) clearError?.();
            }}
            required
          />
          <FieldError id="pa-login-email-err" error={mergedErrors.email} />
        </label>

        <label htmlFor="pa-login-password" style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 13, fontWeight: 600 }}>
          Password
          <input
            id="pa-login-password"
            type="password"
            aria-invalid={Boolean(mergedErrors.password)}
            aria-describedby={mergedErrors.password ? 'pa-login-password-err' : undefined}
            className={`pa-login-field${mergedErrors.password ? ' is-invalid' : ''}`}
            autoComplete="current-password"
            value={password}
            onChange={(e) => {
              setPassword(e.target.value);
              setLocalErrors((prev) => clearFieldError(prev, 'password'));
              if (error) clearError?.();
            }}
            required
          />
          <FieldError id="pa-login-password-err" error={mergedErrors.password} />
        </label>

        <button type="submit" className="pa-btn pa-btn--primary" disabled={loading}>
          {loading ? 'Signing in…' : 'Sign in'}
        </button>

        <a href="/" className="pa-btn pa-btn--outline">
          Go to SkillNear Customer App
        </a>
      </form>
    </main>
  );
}

function ProviderPendingGate({ user, onLogout }) {
  const [appStatus, setAppStatus] = useState(null);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    api
      .get('/api/provider-applications/me')
      .then(({ data }) => setAppStatus(data?.application || null))
      .catch(() => setAppStatus(null))
      .finally(() => setChecking(false));
  }, []);

  return (
    <main className="pa-install-wrap">
      <div className="pa-install-box">
        <ShieldAlert size={42} color="#0f0f0f" style={{ margin: '0 auto' }} aria-hidden="true" />
        <h1 style={{ margin: 0, fontSize: 21, fontWeight: 700 }}>
          Provider approval required
        </h1>
        <p style={{ margin: 0, fontSize: 14, color: '#545454', lineHeight: 1.5 }}>
          {checking
            ? 'Checking your application status…'
            : appStatus?.status
            ? `Your application (${appStatus.applicationNumber || 'pending'}) is currently ${appStatus.status.replace('_', ' ')}. Access unlocks once an admin approves it.`
            : 'SkillNear Provider is available only to admin-approved service professionals. Apply from your customer account first.'}
        </p>
        <div style={{ fontSize: 12.5, color: '#666666' }}>Signed in as {user?.email}</div>
        <a href="/become-a-provider" className="pa-btn pa-btn--primary">
          {appStatus?.status ? 'View Application Status' : 'Become a Provider'}
        </a>
        <a href="/" className="pa-btn pa-btn--outline">
          Back to Customer App
        </a>
        <button type="button" className="pa-btn pa-btn--danger" onClick={onLogout}>
          Log out
        </button>
      </div>
    </main>
  );
}

function ProviderMessagesView({ user }) {
  const [searchParams] = useSearchParams();
  const bookingId = searchParams.get('booking') || '';
  if (!bookingId) {
    return <Navigate to="/jobs" replace />;
  }
  return <ChatLayout user={user} bookingId={bookingId} role="provider" />;
}

function ProviderShell() {
  const { user, logout, refreshProfile, updateUserInfo } = useAuthStore();
  const { unreadCount, fetchNotifications, addNotification, setUnreadCount } =
    useNotificationStore();
  const location = useLocation();
  const navigate = useNavigate();
  const networkOnline = useOnlineStatus();
  const isStandalone = useIsStandaloneApp();

  const [summaryData, setSummaryData] = useState(null);
  const [jobsRefreshVersion, setJobsRefreshVersion] = useState(0);
  const [loading, setLoading] = useState(true);
  const [togglingAvailability, setTogglingAvailability] = useState(false);
  const [busyBookingId, setBusyBookingId] = useState('');
  const [swUpdateReg, setSwUpdateReg] = useState(null);
  const ackedBookingIdsRef = useRef(new Set());

  const isApprovedProvider =
    user?.role === 'provider' && Boolean(user?.providerDetails?.isApproved);
  const { professionLabel } = useProviderProfessionsSync(user, isApprovedProvider);
  const isOnline =
    summaryData?.provider?.availability ??
    user?.providerDetails?.availability !== false;

  const acknowledgePendingBookings = useCallback((items = []) => {
    if (!Array.isArray(items)) return;
    for (const item of items) {
      const id = String(item?._id || '');
      if (!id || item?.status !== 'pending') continue;
      if (ackedBookingIdsRef.current.has(id)) continue;
      ackedBookingIdsRef.current.add(id);
      api.post(`/api/bookings/${id}/ack`, { eventId: `client-ack-${id}` }).catch(() => {
        ackedBookingIdsRef.current.delete(id);
      });
    }
  }, []);

  const loadPartnerData = useCallback(async () => {
    if (!user?.token || !isApprovedProvider) return;
    try {
      const sumRes = await api.get('/api/provider/dashboard-summary');
      const nextSummary = sumRes.data || null;
      setSummaryData(nextSummary);
      setJobsRefreshVersion((v) => v + 1);
      acknowledgePendingBookings(nextSummary?.incomingRequests);
    } catch {
      /* retain previous state during brief offline blips */
    } finally {
      setLoading(false);
    }
  }, [user?.token, isApprovedProvider, acknowledgePendingBookings]);

  useEffect(() => {
    registerAppServiceWorker('PROVIDER', {
      onPushEvent: (payload) => {
        if (payload) {
          addNotification(payload, { appType: 'PROVIDER', showBubble: true });
          loadPartnerData();
        }
      },
      onUpdateAvailable: (reg) => setSwUpdateReg(reg),
    });
  }, [addNotification, loadPartnerData]);

  useEffect(() => {
    if (!user?.token) return;
    refreshProfile();
  }, [user?.token, refreshProfile]);

  const handleOfferExpired = useCallback(
    (expiredBooking) => {
      const id = String(expiredBooking?._id || expiredBooking?.bookingId || '');
      if (!id) return;
      setSummaryData((prev) => {
        if (!prev) return prev;
        const nextIncoming = Array.isArray(prev.incomingRequests)
          ? prev.incomingRequests.filter((r) => String(r?._id) !== id)
          : [];
        return {
          ...prev,
          incomingRequests: nextIncoming,
          summary: {
            ...prev.summary,
            pendingRequests: Math.max(0, Number(prev.summary?.pendingRequests || 0) - 1),
          },
        };
      });
      useNotificationStore.getState().removeBookingRequestNotification(id, 'PROVIDER');
      setJobsRefreshVersion((v) => v + 1);
      loadPartnerData();
    },
    [loadPartnerData]
  );

  useEffect(() => {
    if (!user?.token || !isApprovedProvider) return undefined;
    loadPartnerData();
    fetchNotifications('PROVIDER');
    useChatUnreadStore.getState().startListening(user, { appType: 'PROVIDER' });

    const socket = acquireSocket(user._id);
    if (!socket) return () => useChatUnreadStore.getState().stopListening();

    const onBookingUpdate = () => loadPartnerData();
    const onBookingExpired = (evt) => {
      handleOfferExpired(evt);
    };
    const onNewNotification = (notif) => {
      addNotification(notif, { appType: 'PROVIDER', showBubble: true });
      loadPartnerData();
    };
    const onChatNotification = (evt) => {
      if (!evt || evt.appType !== 'PROVIDER') return;
      const openId = useChatUnreadStore.getState().activeOpenBookingId;
      if (openId && String(openId) === String(evt.bookingId)) return;
      addNotification(
        {
          _id: evt.eventId || `chat-${evt.messageId}`,
          eventId: evt.eventId,
          appType: 'PROVIDER',
          type: 'new_message',
          title: evt.title || 'New message from your customer',
          message: 'Tap to open your booking chat.',
          link: evt.link || `/provider-app/messages?booking=${evt.bookingId}`,
          createdAt: evt.createdAt,
        },
        { appType: 'PROVIDER', showBubble: true }
      );
    };
    const onChatRead = (evt) => {
      if (evt?.bookingId && String(evt.readerId) === String(user._id)) {
        useChatUnreadStore.getState().clearBookingUnread(evt.bookingId);
      }
    };
    const onBadgeUpdate = (evt) => {
      if (evt?.appType === 'PROVIDER') {
        setUnreadCount(evt.unreadCount, 'PROVIDER');
        if (evt.listCleared) fetchNotifications('PROVIDER');
      }
    };

    socket.on('bookingUpdate', onBookingUpdate);
    socket.on('bookingAccepted', onBookingUpdate);
    socket.on('bookingCancelled', onBookingUpdate);
    socket.on('bookingClaimed', onBookingUpdate);
    socket.on('bookingExpired', onBookingExpired);
    socket.on('bookingDeleted', onBookingUpdate);
    socket.on('bookingArchived', onBookingUpdate);
    socket.on('settlementUpdated', onBookingUpdate);
    socket.on('billingSettingsUpdated', onBookingUpdate);
    socket.on('newNotification', onNewNotification);
    socket.on('chatNotification', onChatNotification);
    socket.on('chatRead', onChatRead);
    socket.on('notificationBadgeUpdate', onBadgeUpdate);

    return () => {
      socket.off('bookingUpdate', onBookingUpdate);
      socket.off('bookingAccepted', onBookingUpdate);
      socket.off('bookingCancelled', onBookingUpdate);
      socket.off('bookingClaimed', onBookingUpdate);
      socket.off('bookingExpired', onBookingExpired);
      socket.off('bookingDeleted', onBookingUpdate);
      socket.off('bookingArchived', onBookingUpdate);
      socket.off('settlementUpdated', onBookingUpdate);
      socket.off('billingSettingsUpdated', onBookingUpdate);
      socket.off('newNotification', onNewNotification);
      socket.off('chatNotification', onChatNotification);
      socket.off('chatRead', onChatRead);
      socket.off('notificationBadgeUpdate', onBadgeUpdate);
      releaseSocket();
      useChatUnreadStore.getState().stopListening();
    };
  }, [user, isApprovedProvider, loadPartnerData, handleOfferExpired, fetchNotifications, addNotification, setUnreadCount]);

  const handleToggleAvailability = async () => {
    if (!networkOnline || togglingAvailability) return;
    const next = !isOnline;
    setTogglingAvailability(true);
    try {
      const { data } = await api.put('/api/provider/settings', { availability: next });
      setSummaryData((prev) =>
        prev ? { ...prev, provider: { ...prev.provider, availability: next } } : prev
      );
      if (data?.providerDetails) {
        updateUserInfo({ providerDetails: data.providerDetails });
      }
      toast.success(next ? 'You are now Online.' : 'You are now Offline.');
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Could not update availability.');
    } finally {
      setTogglingAvailability(false);
    }
  };

  const handleAcceptRequest = async (booking) => {
    if (!networkOnline || !booking?._id) return;
    setBusyBookingId(booking._id);
    try {
      const endpoint =
        booking.bookingMode === 'HOURLY_PROVIDER'
          ? `/api/provider-bookings/${booking._id}/accept`
          : `/api/bookings/${booking._id}/accept`;
      const providerLocation = await captureCurrentProviderLocation();
      await api.post(endpoint, providerLocation ? { providerLocation } : {});
      toast.success('Job accepted!');
      await loadPartnerData();
      navigate(`/jobs/${booking._id}`);
      return true;
    } catch (err) {
      if (isSettlementRequiredError(err)) {
        toast.error(err?.response?.data?.message || 'Clear your outstanding dues to accept new bookings.');
        navigate('/earnings?section=settlement');
        return false;
      }
      if (err?.response?.data?.code === 'OFFER_EXPIRED') {
        toast.error('This request has expired and can no longer be accepted.');
        handleOfferExpired(booking);
        return false;
      }
      toast.error(
        formatBookingEligibilityError(err, 'Could not accept this request.')
      );
      await loadPartnerData();
      return false;
    } finally {
      setBusyBookingId('');
    }
  };

  const handleDeclineRequest = async (booking) => {
    if (!networkOnline || !booking?._id) return;
    setBusyBookingId(booking._id);
    try {
      if (booking.bookingMode === 'HOURLY_PROVIDER') {
        await api.post(`/api/provider-bookings/${booking._id}/reject`, {});
      } else {
        await api.post(`/api/bookings/${booking._id}/decline`, {});
      }
      toast.success('Request declined.');
      await loadPartnerData();
    } catch (err) {
      if (err?.response?.data?.code === 'OFFER_EXPIRED') {
        toast.error('This request has already expired.');
        handleOfferExpired(booking);
        return;
      }
      toast.error(err?.response?.data?.message || 'Could not decline this request.');
    } finally {
      setBusyBookingId('');
    }
  };

  const handleApplySwUpdate = () => {
    if (swUpdateReg?.waiting) {
      const started = applyServiceWorkerUpdate(swUpdateReg);
      setSwUpdateReg(null);
      if (!started) window.location.reload();
    }
  };

  // Dedicated install entry stays accessible regardless of login state
  if (location.pathname === '/install') {
    return <ProviderInstallPage />;
  }

  if (!user) {
    return <ProviderLoginScreen />;
  }

  if (!isApprovedProvider) {
    return <ProviderPendingGate user={user} onLogout={logout} />;
  }

  // Dedicated full-screen chat inside Provider PWA (no header, no bottom nav)
  if (location.pathname.startsWith('/messages')) {
    return (
      <>
        <OfflineBanner onRetry={loadPartnerData} />
        <Routes>
          <Route path="/messages" element={<ProviderMessagesView user={user} />} />
          <Route path="/messages/:bookingId" element={<ProviderMessagesView user={user} />} />
        </Routes>
      </>
    );
  }

  const displayName = getUserDisplayName(user);
  const avatarSrc = getUserAvatarSrc(user);
  const pendingCount = Number(summaryData?.summary?.pendingRequests || 0);
  const navItems = [
    { to: PROVIDER_APP_PATHS.HOME, label: 'Home', icon: HomeIcon, active: location.pathname === '/' },
    { to: PROVIDER_APP_PATHS.JOBS, label: 'Jobs', icon: JobsIcon, active: location.pathname.startsWith('/jobs'), badge: pendingCount },
    { to: PROVIDER_APP_PATHS.JOB_HISTORY, label: 'Job History', icon: History, active: location.pathname.startsWith('/job-history') },
    { to: PROVIDER_APP_PATHS.EARNINGS, label: 'Earnings', icon: EarningsIcon, active: location.pathname.startsWith('/earnings') },
    { to: PROVIDER_APP_PATHS.ACCOUNT, label: 'Account', icon: ProfileIcon, active: location.pathname.startsWith('/account') },
  ];

  const handleNotificationNavigate = (rawLink) => {
    const linkStr = String(rawLink || '').trim();
    if (!linkStr) return;
    if (linkStr.startsWith('/dashboard')) {
      const qs = linkStr.includes('?') ? linkStr.slice(linkStr.indexOf('?')) : '';
      const resolved = resolveLegacyDashboardTarget(qs, user);
      if (resolved.path.startsWith('/provider-app')) {
        navigate(resolved.path.replace(/^\/provider-app/, '') || '/');
      } else {
        window.location.assign(resolved.path);
      }
      return;
    }
    const clean = linkStr.startsWith('/provider-app')
      ? linkStr.replace(/^\/provider-app/, '') || '/'
      : linkStr;
    if (clean.startsWith('/') && !clean.startsWith('/jobs') && !clean.startsWith('/job-history') && !clean.startsWith('/earnings') && !clean.startsWith('/account') && !clean.startsWith('/messages') && !clean.startsWith('/invoice') && clean !== '/') {
      window.location.assign(clean);
      return;
    }
    navigate(clean);
  };

  return (
    <div className={`pa-shell${isStandalone ? ' is-standalone' : ''}`}>
      <OfflineBanner onRetry={loadPartnerData} />
      <NotificationBubble onNavigate={handleNotificationNavigate} />
      <ProviderLocationTracker />

      {/* Desktop persistent left rail (hidden on mobile; bottom nav takes over < 1024px) */}
      <aside className="pa-sidebar" aria-label="Provider sidebar navigation">
        <div className="pa-sidebar__brand">
          <BrandLogo
            size={32}
            surface="dark"
            ariaHidden
            className="pa-header__logo"
          />
          <div>
            <div className="pa-sidebar__title">SkillNear</div>
            <div className="pa-sidebar__sub">Provider</div>
          </div>
        </div>

        <nav className="pa-sidebar__nav" aria-label="Primary provider sections">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <Link
                key={item.label}
                to={item.to}
                className={`pa-sidebar__link${item.active ? ' is-active' : ''}`}
                aria-current={item.active ? 'page' : undefined}
              >
                <span className="pa-sidebar__link-left">
                  <Icon size={18} strokeWidth={item.active ? 2.2 : 1.75} aria-hidden="true" />
                  <span>{item.label}</span>
                </span>
                {item.badge > 0 && (
                  <span className="pa-sidebar__badge">
                    {item.badge > 99 ? '99+' : item.badge}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>

        <div className="pa-sidebar__footer">
          <a href={CUSTOMER_ROUTES.HOME} className="pa-sidebar__link">
            <span className="pa-sidebar__link-left">
              <ExternalLink size={17} aria-hidden="true" />
              <span>Customer App</span>
            </span>
          </a>
          <button
            type="button"
            className="pa-sidebar__link pa-sidebar__link--danger"
            onClick={logout}
          >
            <span className="pa-sidebar__link-left">
              <LogOut size={17} aria-hidden="true" />
              <span>Log out</span>
            </span>
          </button>

          <Link to={PROVIDER_APP_PATHS.ACCOUNT_PROFILE} className="pa-sidebar__user">
            <img
              src={avatarSrc}
              alt={displayName}
              width={36}
              height={36}
              className="pa-sidebar__avatar"
              onError={(e) => {
                e.currentTarget.src = createInitialsAvatar(displayName);
              }}
            />
            <span className="pa-sidebar__user-text">
              <span className="pa-sidebar__user-name">{displayName}</span>
              <span className="pa-sidebar__user-role">{professionLabel || 'Verified partner'}</span>
            </span>
          </Link>
        </div>
      </aside>

      <div className="pa-workspace">
      <header className={`pa-header${isStandalone ? ' pa-header--standalone' : ''}`}>
        <div className="pa-header__brand">
          <BrandLogo
            size={30}
            surface="dark"
            ariaHidden
            className="pa-header__logo"
          />
          <h1 className="pa-header__title">SkillNear Provider</h1>
        </div>
        <div className="pa-header__actions">
          <button
            type="button"
            className="pa-icon-btn"
            aria-label={unreadCount > 0 ? `${unreadCount} unread notifications` : 'Notifications'}
            onClick={() => navigate(PROVIDER_APP_PATHS.ACCOUNT_NOTIFICATIONS)}
          >
            <NotificationsIcon size={19} aria-hidden="true" />
            {unreadCount > 0 && (
              <span className="pa-icon-btn__badge">{unreadCount > 99 ? '99+' : unreadCount}</span>
            )}
          </button>
        </div>
      </header>

      <main style={{ flex: 1 }}>
        <Routes>
          <Route
            path="/"
            element={
              <ProviderHomePage
                user={user}
                professionLabel={professionLabel}
                summaryData={summaryData}
                loading={loading}
                isOnline={isOnline}
                togglingAvailability={togglingAvailability}
                onToggleAvailability={handleToggleAvailability}
                onAcceptRequest={handleAcceptRequest}
                onDeclineRequest={handleDeclineRequest}
                onOfferExpired={handleOfferExpired}
                busyBookingId={busyBookingId}
                networkOnline={networkOnline}
              />
            }
          />
          <Route
            path="/jobs"
            element={
              <ProviderJobsPage
                refreshVersion={jobsRefreshVersion}
                isOnline={isOnline}
                networkOnline={networkOnline}
                busyBookingId={busyBookingId}
                onAcceptRequest={handleAcceptRequest}
                onDeclineRequest={handleDeclineRequest}
                onOfferExpired={handleOfferExpired}
                onAckBookings={acknowledgePendingBookings}
              />
            }
          />
          <Route
            path="/job-history"
            element={<ProviderJobHistoryPage refreshVersion={jobsRefreshVersion} />}
          />
          <Route
            path="/jobs/:bookingId"
            element={
              <ProviderActiveJobPage
                networkOnline={networkOnline}
                isOnline={isOnline}
                onAcceptRequest={handleAcceptRequest}
                onDeclineRequest={handleDeclineRequest}
                onChanged={loadPartnerData}
              />
            }
          />
          <Route path="/invoice/:id" element={<Invoice />} />
          <Route path="/earnings" element={<ProviderEarningsPage networkOnline={networkOnline} />} />
          <Route path="/messages" element={<ProviderMessagesView user={user} />} />
          <Route path="/account" element={<ProviderAccountPage user={user} onLogout={logout} />} />
          <Route path="/account/:section" element={<ProviderAccountPage user={user} onLogout={logout} />} />
          <Route path="/account/:section/:itemId" element={<ProviderAccountPage user={user} onLogout={logout} />} />
          <Route
            path="*"
            element={
              <div className="pa-main">
                <div className="pa-empty" style={{ padding: '48px 20px' }}>
                  <h2 style={{ margin: '0 0 8px', fontSize: 18, fontWeight: 700, color: '#0f0f0f' }}>
                    Page not found
                  </h2>
                  <p style={{ margin: '0 0 18px', fontSize: 13.5, color: '#545454' }}>
                    This provider page does not exist or may have moved.
                  </p>
                  <Link to={PROVIDER_APP_PATHS.HOME} className="pa-btn pa-btn--primary" style={{ textDecoration: 'none' }}>
                    Back to Provider Home
                  </Link>
                </div>
              </div>
            }
          />
        </Routes>
      </main>
      </div>

      {swUpdateReg && (
        <div className="pa-sw-toast" role="status">
          <span>New update available</span>
          <button
            type="button"
            className="sn-offline-banner__btn"
            onClick={handleApplySwUpdate}
          >
            Refresh
          </button>
        </div>
      )}

      <nav className="pa-bottom-nav" aria-label="Provider navigation">
        <div className="pa-bottom-nav__grid">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <Link
                key={item.label}
                to={item.to}
                className={`pa-bottom-nav__link${item.active ? ' is-active' : ''}`}
                aria-current={item.active ? 'page' : undefined}
              >
                <Icon size={20} strokeWidth={item.active ? 2.2 : 1.75} aria-hidden="true" />
                <span>{item.label}</span>
                {item.badge > 0 && (
                  <span className="pa-bottom-nav__badge">{item.badge > 99 ? '99+' : item.badge}</span>
                )}
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}

export default function ProviderApp() {
  return (
    <>
      <AppLaunchSplash appType="PROVIDER" />
      <Router basename="/provider-app">
        <Toaster position="top-center" />
        <ProviderShell />
      </Router>
    </>
  );
}
