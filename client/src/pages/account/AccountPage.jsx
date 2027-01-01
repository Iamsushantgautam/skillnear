import React, { useEffect, useState, useCallback, useRef } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  User,
  MapPin,
  Calendar,
  CreditCard,
  BadgeCheck,
  Wallet,
  Star,
  Heart,
  Bell,
  MonitorSmartphone,
  HelpCircle,
  Mail,
  Shield,
  FileText,
  ExternalLink,
  ShieldAlert,
  LogOut,
  ArrowLeft,
  ChevronRight,
  CheckCheck,
  Briefcase,
  Plus,
  Store,
} from 'lucide-react';
import { ServicesIcon, JobsIcon } from '../../components/ui/icons';
import toast from 'react-hot-toast';
import api from '../../utils/api';
import useAuthStore from '../../store/useAuthStore';
import useNotificationStore from '../../store/useNotificationStore';
import useIsDesktopViewport from '../../hooks/useIsDesktopViewport';
import { useIsStandaloneApp, useOnlineStatus } from '../../utils/pwa';
import { acquireSocket, releaseSocket } from '../../utils/socket';
import { isSettlementRequiredError } from '../../utils/settlementErrors';
import { formatBookingEligibilityError } from '../../utils/bookingMatchState';
import { captureCurrentProviderLocation } from '../../utils/providerGps';
import {
  CUSTOMER_ROUTES,
  PROVIDER_URLS,
  isApprovedProviderUser,
  resolveProfileIconDestination,
} from '../../utils/routes';
import {
  getUserAvatarSrc,
  getUserDisplayName,
  createInitialsAvatar,
} from '../../utils/userProfile';
import { formatMoney } from '../../utils/serviceOptions';
import { formatDateTime } from '../../utils/bookingTime';
import {
  mapStatusToFilterBucket,
  resolveBookingPaymentDisplay,
} from '../../utils/bookingStatus';
import Button from '../../components/ui/Button';
import EmptyState from '../../components/ui/EmptyState';
import StatusBadge from '../../components/dashboard/shared/StatusBadge';
import UnifiedBookingsView from '../../components/booking/UnifiedBookingsView';
import ProfileEditorPanel from '../../components/dashboard/profile/ProfileEditorPanel';
import ProfileAddressesSection from '../../components/dashboard/profile/ProfileAddressesSection';
import ProfileLoginDevicesSection from '../../components/dashboard/profile/ProfileLoginDevicesSection';
import NotificationSettingsPanel from '../../components/notifications/NotificationSettingsPanel';
import ClearNotificationsButton from '../../components/notifications/ClearNotificationsButton';
import DesktopReviewsTab from '../../components/dashboard/desktop/DesktopReviewsTab';
import DesktopFavoritesTab from '../../components/dashboard/desktop/DesktopFavoritesTab';
import MyShopListingsPanel from '../../components/shops/MyShopListingsPanel';
import DesktopHelpTab from '../../components/dashboard/desktop/DesktopHelpTab';
import BookingSupportChat from '../../components/support/BookingSupportChat';
import CreateSupportTicketModal from '../../components/support/CreateSupportTicketModal';
import LogoutConfirmation from '../../components/mobile/LogoutConfirmation';
import ProviderAccountMenu from '../../components/provider/ProviderAccountMenu';
import {
  ProviderLocalitiesPanel,
  ProviderVerificationPanel,
} from '../../components/provider/ProviderAccountSections';
import ProviderServicesPage from '../../provider-app/ProviderServicesPage';
import ProviderEarningsPage from '../../provider-app/ProviderEarningsPage';
import ProviderJobsPage from '../../provider-app/ProviderJobsPage';
import ProviderActiveJobPage from '../../provider-app/ProviderActiveJobPage';
import '../../styles/Dashboard.css';
import './AccountPage.css';

const VALID_SECTIONS = new Set([
  'overview',
  'bookings',
  'profile',
  'addresses',
  'payments',
  'reviews',
  'favorites',
  'shops',
  'notifications',
  'devices',
  'support',
  'services',
  'jobs',
  'localities',
  'verification',
  'earnings',
]);

const PROVIDER_ONLY_SECTIONS = new Set([
  'services',
  'jobs',
  'localities',
  'verification',
  'earnings',
]);

const SECTION_META = {
  overview: { title: 'Account', desc: 'Your bookings, saved details, and quick links.' },
  bookings: { title: 'Service Booked', desc: 'Fixed-price service orders and hourly provider bookings in one place.' },
  profile: { title: 'Manage Profile', desc: 'Identity, contact details, photo, addresses, and Start OTP.' },
  addresses: { title: 'Saved Addresses', desc: 'Manage the Lucknow addresses used at checkout.' },
  payments: { title: 'Payment History', desc: 'Completed bookings and recorded payments.' },
  reviews: { title: 'My Reviews', desc: 'Ratings and feedback submitted for completed bookings.' },
  favorites: { title: 'Saved Services', desc: 'Bookmarked services from the SkillNear catalog.' },
  shops: { title: 'My Shop Listings', desc: 'Submit and track local shop listings for Nearby Shops.' },
  notifications: { title: 'Notifications', desc: 'Updates, alerts, and push preferences.' },
  devices: { title: 'Login Devices', desc: 'Devices signed in to your SkillNear account.' },
  support: { title: 'Help & Support', desc: 'Answers, legal links, and support contacts.' },
  jobs: { title: 'Jobs', desc: 'Incoming service requests, active jobs, and completed work.' },
  services: { title: 'My Services & Pricing', desc: 'Manage approved categories, hourly rates, and weekly hours.' },
  localities: { title: 'Service Localities', desc: 'Manage your supported Lucknow PIN codes and areas.' },
  verification: { title: 'Verification & Approved PDF', desc: 'Your approval status and approved application PDF.' },
  earnings: { title: 'Earnings & Withdrawals', desc: 'Track earnings, pending dues, settlements, and withdrawals.' },
};

/**
 * Single canonical responsive Customer Account experience across:
 * desktop browser, mobile browser, and installed Customer PWA.
 */
const AccountPage = ({ initialSection = 'overview' }) => {
  const { section: sectionParam, itemId } = useParams();
  const [searchParams] = useSearchParams();
  const supportBookingId = String(searchParams.get('booking') || '').trim();
  const supportTicketId = String(searchParams.get('ticket') || '').trim();
  const navigate = useNavigate();
  const { user, logout } = useAuthStore();
  const {
    notifications,
    unreadCount,
    loading: notifLoading,
    fetchNotifications,
    markAllAsRead,
  } = useNotificationStore();

  const isDesktopViewport = useIsDesktopViewport();
  const isStandalonePwa = useIsStandaloneApp();

  const isProviderRole = user?.role === 'provider';
  const isApprovedProvider = isApprovedProviderUser(user);
  const isBookingsRoute = initialSection === 'bookings' && !sectionParam;
  const accountDestination = resolveProfileIconDestination({
    user,
    isDesktop: isDesktopViewport,
    isStandalonePwa,
  });
  const shouldRedirectProviderToApp =
    !isBookingsRoute && isApprovedProvider && accountDestination.fullDocument;
  const resolvedInitial = VALID_SECTIONS.has(initialSection) ? initialSection : 'overview';
  const isRootAccount = !sectionParam && initialSection === 'overview';
  const rawSection =
    sectionParam && VALID_SECTIONS.has(sectionParam)
      ? sectionParam
      : isRootAccount && isDesktopViewport
        ? 'profile'
        : resolvedInitial;
  // Strictly separate roles: customers can never view provider-only sections
  const section =
    !isApprovedProvider && PROVIDER_ONLY_SECTIONS.has(rawSection)
      ? isDesktopViewport
        ? 'profile'
        : 'overview'
      : rawSection;
  // On mobile (< 1024px) root /account, approved providers see ProviderAccountMenu.
  // Any selected /account/:section edits right inside the Customer App / website without jumping to /provider-app/.
  // Unapproved provider-role accounts remain blocked on /account.
  const isShowProviderMobileMenu =
    isApprovedProvider && !isBookingsRoute && !isDesktopViewport && isRootAccount;
  const isRestrictedProviderView =
    isProviderRole &&
    !isBookingsRoute &&
    !isApprovedProvider;
  const displayName = getUserDisplayName(user);
  const avatarSrc = getUserAvatarSrc(user);
  const roleLabel = user?.role === 'admin' ? 'Admin' : 'Customer';

  const [bookings, setBookings] = useState([]);
  const [bookingCounts, setBookingCounts] = useState(null);
  const [bookingsLoading, setBookingsLoading] = useState(true);

  const [favorites, setFavorites] = useState([]);
  const [favoritesLoading, setFavoritesLoading] = useState(false);

  const [myReviews, setMyReviews] = useState([]);
  const [reviewsLoading, setReviewsLoading] = useState(false);
  const [editingReviewId, setEditingReviewId] = useState(null);
  const [editRating, setEditRating] = useState(0);
  const [editComment, setEditComment] = useState('');
  const [deleteConfirmId, setDeleteConfirmId] = useState('');

  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
  const [supportThreads, setSupportThreads] = useState([]);
  const [supportThreadsLoading, setSupportThreadsLoading] = useState(false);
  const [supportThreadsError, setSupportThreadsError] = useState('');
  const [supportReloadKey, setSupportReloadKey] = useState(0);
  const [ticketModalOpen, setTicketModalOpen] = useState(false);
  const [ticketInitialBookingId, setTicketInitialBookingId] = useState('');
  const [jobsRefreshVersion, setJobsRefreshVersion] = useState(0);
  const [busyJobId, setBusyJobId] = useState('');
  const ackedJobIdsRef = useRef(new Set());
  const networkOnline = useOnlineStatus();
  const isProviderOnline = user?.providerDetails?.availability !== false;

  const acknowledgePendingJobs = useCallback((items = []) => {
    if (!Array.isArray(items)) return;
    for (const item of items) {
      const id = String(item?._id || '');
      if (!id || item?.status !== 'pending') continue;
      if (ackedJobIdsRef.current.has(id)) continue;
      ackedJobIdsRef.current.add(id);
      api.post(`/api/bookings/${id}/ack`, { eventId: `client-ack-${id}` }).catch(() => {
        ackedJobIdsRef.current.delete(id);
      });
    }
  }, []);

  const handleJobOfferExpired = useCallback((expiredBooking) => {
    const id = String(expiredBooking?.bookingId || expiredBooking?._id || '');
    if (id) {
      useNotificationStore.getState().removeBookingRequestNotification(id, 'PROVIDER');
    }
    setJobsRefreshVersion((v) => v + 1);
  }, []);

  useEffect(() => {
    if (!user?.token || !user?._id || !isApprovedProvider || shouldRedirectProviderToApp || section !== 'jobs') {
      return undefined;
    }
    const socket = acquireSocket(user._id);
    if (!socket) return undefined;
    const onRefresh = () => setJobsRefreshVersion((v) => v + 1);
    const onExpired = (evt) => handleJobOfferExpired(evt);
    socket.on('bookingUpdate', onRefresh);
    socket.on('bookingAccepted', onRefresh);
    socket.on('bookingCancelled', onRefresh);
    socket.on('bookingClaimed', onRefresh);
    socket.on('bookingExpired', onExpired);
    socket.on('bookingDeleted', onRefresh);
    socket.on('bookingArchived', onRefresh);
    return () => {
      socket.off('bookingUpdate', onRefresh);
      socket.off('bookingAccepted', onRefresh);
      socket.off('bookingCancelled', onRefresh);
      socket.off('bookingClaimed', onRefresh);
      socket.off('bookingExpired', onExpired);
      socket.off('bookingDeleted', onRefresh);
      socket.off('bookingArchived', onRefresh);
      releaseSocket();
    };
  }, [user?.token, user?._id, isApprovedProvider, shouldRedirectProviderToApp, section, handleJobOfferExpired]);

  const handleAcceptJobRequest = useCallback(
    async (booking) => {
      if (!networkOnline || !booking?._id) return false;
      setBusyJobId(booking._id);
      try {
        const endpoint =
          booking.bookingMode === 'HOURLY_PROVIDER'
            ? `/api/provider-bookings/${booking._id}/accept`
            : `/api/bookings/${booking._id}/accept`;
        const providerLocation = await captureCurrentProviderLocation();
        await api.post(endpoint, providerLocation ? { providerLocation } : {});
        toast.success('Job accepted!');
        setJobsRefreshVersion((v) => v + 1);
        navigate(`/account/jobs/${booking._id}`);
        return true;
      } catch (err) {
        if (isSettlementRequiredError(err)) {
          toast.error(err?.response?.data?.message || 'Clear your outstanding dues to accept new bookings.');
          navigate('/account/earnings');
          return false;
        }
        if (err?.response?.data?.code === 'OFFER_EXPIRED') {
          toast.error('This request has expired and can no longer be accepted.');
          handleJobOfferExpired(booking);
          return false;
        }
        toast.error(
          formatBookingEligibilityError(err, 'Could not accept this request.')
        );
        setJobsRefreshVersion((v) => v + 1);
        return false;
      } finally {
        setBusyJobId('');
      }
    },
    [networkOnline, navigate, handleJobOfferExpired]
  );

  const handleDeclineJobRequest = useCallback(
    async (booking) => {
      if (!networkOnline || !booking?._id) return;
      setBusyJobId(booking._id);
      try {
        if (booking.bookingMode === 'HOURLY_PROVIDER') {
          await api.post(`/api/provider-bookings/${booking._id}/reject`, {});
        } else {
          await api.post(`/api/bookings/${booking._id}/decline`, {});
        }
        toast.success('Request declined.');
        setJobsRefreshVersion((v) => v + 1);
      } catch (err) {
        if (err?.response?.data?.code === 'OFFER_EXPIRED') {
          toast.error('This request has already expired.');
          handleJobOfferExpired(booking);
          return;
        }
        toast.error(err?.response?.data?.message || 'Could not decline this request.');
      } finally {
        setBusyJobId('');
      }
    },
    [networkOnline, handleJobOfferExpired]
  );

  useEffect(() => {
    if (!shouldRedirectProviderToApp) return;
    window.location.replace(accountDestination.path);
  }, [shouldRedirectProviderToApp, accountDestination.path]);

  const loadBookings = useCallback(async (signal) => {
    if (!user?.token || isRestrictedProviderView || shouldRedirectProviderToApp) return;
    setBookingsLoading(true);
    try {
      const { data } = await api.get('/api/bookings/mybookings?withMeta=1', { signal });
      if (Array.isArray(data)) {
        setBookings(data);
        setBookingCounts(null);
      } else {
        setBookings(Array.isArray(data?.bookings) ? data.bookings : []);
        setBookingCounts(data?.counts || null);
      }
    } catch (err) {
      if (err?.code !== 'ERR_CANCELED') {
        /* keep previous state */
      }
    } finally {
      setBookingsLoading(false);
    }
  }, [user?.token, isRestrictedProviderView, shouldRedirectProviderToApp]);

  useEffect(() => {
    if (!user?.token || isRestrictedProviderView || shouldRedirectProviderToApp) return undefined;
    const controller = new AbortController();
    if (section === 'overview' || section === 'profile' || section === 'payments') {
      loadBookings(controller.signal);
    }
    fetchNotifications(isApprovedProvider ? 'PROVIDER' : 'CUSTOMER');
    return () => controller.abort();
  }, [user?.token, isRestrictedProviderView, shouldRedirectProviderToApp, isApprovedProvider, section, loadBookings, fetchNotifications]);

  useEffect(() => {
    if (!user?.token || isRestrictedProviderView || section !== 'favorites') return undefined;
    const controller = new AbortController();
    setFavoritesLoading(true);
    api
      .get('/api/users/favorites', { signal: controller.signal })
      .then(({ data }) => setFavorites(Array.isArray(data) ? data : []))
      .catch(() => { })
      .finally(() => setFavoritesLoading(false));
    return () => controller.abort();
  }, [user?.token, isRestrictedProviderView, section]);

  const loadReviews = useCallback(async () => {
    if (!user?.token || isRestrictedProviderView) return;
    setReviewsLoading(true);
    try {
      const endpoint = isApprovedProvider ? '/api/reviews/provider' : '/api/reviews/me';
      const { data } = await api.get(endpoint);
      setMyReviews(Array.isArray(data) ? data : []);
    } catch {
      setMyReviews([]);
    } finally {
      setReviewsLoading(false);
    }
  }, [user?.token, isRestrictedProviderView, isApprovedProvider]);

  useEffect(() => {
    if (!isRestrictedProviderView && section === 'reviews') loadReviews();
  }, [isRestrictedProviderView, section, loadReviews]);

  useEffect(() => {
    if (!user?.token || section !== 'support' || supportBookingId || supportTicketId) return undefined;
    let active = true;
    setSupportThreadsLoading(true);
    setSupportThreadsError('');
    api
      .get('/api/support/my-threads')
      .then(({ data }) => {
        if (active) setSupportThreads(Array.isArray(data?.threads) ? data.threads : []);
      })
      .catch((err) => {
        if (!active) return;
        const status = err?.response?.status;
        const msg = err?.response?.data?.message;
        setSupportThreads([]);
        setSupportThreadsError(
          status === 404 && /route not found/i.test(String(msg || ''))
            ? 'Support API route is unavailable on the running server. Restart the backend server and retry.'
            : msg || 'Unable to load your support tickets right now.'
        );
      })
      .finally(() => {
        if (active) setSupportThreadsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [user?.token, section, supportBookingId, supportTicketId, supportReloadKey]);

  const openCreateTicket = useCallback((preselectBookingId = '') => {
    setTicketInitialBookingId(preselectBookingId || '');
    setTicketModalOpen(true);
  }, []);

  const handleDeleteReview = async (reviewId) => {
    if (deleteConfirmId !== reviewId) {
      setDeleteConfirmId(reviewId);
      toast('Tap Delete again to confirm removal.', { icon: '⚠️' });
      return;
    }
    try {
      await api.delete(`/api/reviews/${reviewId}`);
      toast.success('Review deleted.');
      setDeleteConfirmId('');
      loadReviews();
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Error deleting review.');
    }
  };

  const handleEditReview = (review) => {
    setEditingReviewId(review._id);
    setEditRating(review.rating);
    setEditComment(review.comment);
  };

  const handleUpdateReview = async (reviewId) => {
    if (!editComment.trim()) {
      toast.error('Comment cannot be empty.');
      return;
    }
    if (editRating < 1 || editRating > 5) {
      toast.error('Please select a rating.');
      return;
    }
    try {
      await api.put(`/api/reviews/${reviewId}`, {
        rating: editRating,
        comment: editComment.trim(),
      });
      toast.success('Review updated.');
      setEditingReviewId(null);
      loadReviews();
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Error updating review.');
    }
  };

  const completedBookings = bookings.filter(
    (b) => mapStatusToFilterBucket(b?.status) === 'completed'
  );
  const activeCount = bookingCounts
    ? bookingCounts.pending + bookingCounts.confirmed + bookingCounts.in_progress
    : bookings.filter((b) =>
      ['pending', 'confirmed', 'in_progress'].includes(mapStatusToFilterBucket(b?.status))
    ).length;
  const completedCount = bookingCounts?.completed ?? completedBookings.length;
  const totalSpent = completedBookings.reduce(
    (sum, b) =>
      sum +
      (Number.isFinite(Number(b?.paymentSummary?.totalPaise))
        ? Number(b.paymentSummary.totalPaise) / 100
        : Number(b?.totalPrice ?? b?.price ?? 0)),
    0
  );
  const recordedTransactions = bookings.filter(
    (b) => b?.paymentStatus === 'paid' || mapStatusToFilterBucket(b?.status) === 'completed'
  );

  const navItems = [
    { key: 'profile', label: 'Manage Profile', to: CUSTOMER_ROUTES.ACCOUNT_PROFILE, icon: User },
    { key: 'bookings', label: 'Service Booked', to: CUSTOMER_ROUTES.BOOKINGS, icon: Calendar, badge: activeCount },
    { key: 'addresses', label: 'Saved Addresses', to: CUSTOMER_ROUTES.ACCOUNT_ADDRESSES, icon: MapPin },
    { key: 'payments', label: 'Payment History', to: CUSTOMER_ROUTES.ACCOUNT_PAYMENTS, icon: CreditCard },
    { key: 'reviews', label: 'My Reviews', to: CUSTOMER_ROUTES.ACCOUNT_REVIEWS, icon: Star },
    { key: 'favorites', label: 'Saved Services', to: CUSTOMER_ROUTES.ACCOUNT_FAVORITES, icon: Heart },
    { key: 'shops', label: 'My Shop Listings', to: CUSTOMER_ROUTES.ACCOUNT_SHOPS, icon: Store },
    {
      key: 'add-shop',
      label: 'Add Shop',
      to: isDesktopViewport ? CUSTOMER_ROUTES.ACCOUNT_SHOPS_NEW : `${CUSTOMER_ROUTES.ACCOUNT_SHOPS}?add=1`,
      icon: Plus,
    },
    { key: 'notifications', label: 'Notifications', to: CUSTOMER_ROUTES.ACCOUNT_NOTIFICATIONS, icon: Bell, badge: unreadCount },
    { key: 'devices', label: 'Login Devices', to: CUSTOMER_ROUTES.ACCOUNT_DEVICES, icon: MonitorSmartphone },
    { key: 'support', label: 'Help & Support', to: CUSTOMER_ROUTES.ACCOUNT_SUPPORT, icon: HelpCircle },
    { key: 'become-provider', label: 'Become a Provider', to: CUSTOMER_ROUTES.BECOME_PROVIDER, icon: Briefcase },
  ];

  const providerPrimaryNav = [
    { key: 'profile', label: 'Manage Profile', to: CUSTOMER_ROUTES.ACCOUNT_PROFILE, icon: User },
    { key: 'jobs', label: 'Jobs', to: '/account/jobs', icon: JobsIcon },
    { key: 'services', label: 'My Services & Pricing', to: '/account/services', icon: ServicesIcon },
    { key: 'shops', label: 'My Shop Listings', to: CUSTOMER_ROUTES.ACCOUNT_SHOPS, icon: Store },
    {
      key: 'add-shop',
      label: 'Add Shop',
      to: isDesktopViewport ? CUSTOMER_ROUTES.ACCOUNT_SHOPS_NEW : `${CUSTOMER_ROUTES.ACCOUNT_SHOPS}?add=1`,
      icon: Plus,
    },
    { key: 'localities', label: 'Service Localities', to: '/account/localities', icon: MapPin },
    { key: 'verification', label: 'Verification & Approved PDF', to: '/account/verification', icon: BadgeCheck },
    { key: 'earnings', label: 'Earnings & Withdrawals', to: '/account/earnings', icon: Wallet },
    { key: 'reviews', label: 'Reviews', to: CUSTOMER_ROUTES.ACCOUNT_REVIEWS, icon: Star },
  ];

  const providerSecondaryNav = [
    { key: 'notifications', label: 'Notifications & Alerts', to: CUSTOMER_ROUTES.ACCOUNT_NOTIFICATIONS, icon: Bell, badge: unreadCount },
    { key: 'devices', label: 'Login Devices', to: CUSTOMER_ROUTES.ACCOUNT_DEVICES, icon: MonitorSmartphone },
    { key: 'support', label: 'Help & Support', to: CUSTOMER_ROUTES.ACCOUNT_SUPPORT, icon: HelpCircle },
    { key: 'contact', label: 'Contact Support', to: '/contact', icon: Mail },
    { key: 'privacy', label: 'Privacy Policy', to: '/privacy', icon: Shield },
    { key: 'terms', label: 'Terms of Service', to: '/terms', icon: FileText },
    { key: 'provider-app', label: 'Open Provider App', href: PROVIDER_URLS.HOME, icon: ExternalLink, external: true },
  ];

  const meta = SECTION_META[section] || SECTION_META.overview;

  const renderSection = () => {
    switch (section) {
      case 'bookings':
        return <UnifiedBookingsView onCountsChange={setBookingCounts} />;

      case 'profile':
        return (
          <ProfileEditorPanel
            user={user}
            appType={isApprovedProvider ? 'PROVIDER' : 'CUSTOMER'}
            onPreviewPublicProfile={(username) =>
              navigate(CUSTOMER_ROUTES.PUBLIC_PROFILE(username))
            }
          />
        );

      case 'jobs':
        return itemId ? (
          <ProviderActiveJobPage
            bookingId={itemId}
            wrapClassName="dash-stack"
            networkOnline={networkOnline}
            isOnline={isProviderOnline}
            onAcceptRequest={handleAcceptJobRequest}
            onDeclineRequest={handleDeclineJobRequest}
            onChanged={() => setJobsRefreshVersion((v) => v + 1)}
            onBack={() => navigate('/account/jobs')}
            onChat={(b) =>
              navigate(`/chat?booking=${b._id}`, {
                state: { from: `/account/jobs/${b._id}`, role: 'provider' },
              })
            }
          />
        ) : (
          <ProviderJobsPage
            wrapClassName="dash-stack"
            refreshVersion={jobsRefreshVersion}
            isOnline={isProviderOnline}
            networkOnline={networkOnline}
            busyBookingId={busyJobId}
            onAcceptRequest={handleAcceptJobRequest}
            onDeclineRequest={handleDeclineJobRequest}
            onOfferExpired={handleJobOfferExpired}
            onAckBookings={acknowledgePendingJobs}
            onOpenJob={(job) => navigate(`/account/jobs/${job._id}`)}
          />
        );

      case 'services':
        return <ProviderServicesPage user={user} />;

      case 'localities':
        return (
          <div className="dash-stack">
            <header className="dash-page-header">
              <div>
                <p className="dash-eyebrow">Partner Account</p>
                <h1 className="dash-title">{meta.title}</h1>
                <p className="dash-subtitle">{meta.desc}</p>
              </div>
            </header>
            <ProviderLocalitiesPanel user={user} />
          </div>
        );

      case 'verification':
        return (
          <div className="dash-stack">
            <header className="dash-page-header">
              <div>
                <p className="dash-eyebrow">Partner Account</p>
                <h1 className="dash-title">{meta.title}</h1>
                <p className="dash-subtitle">{meta.desc}</p>
              </div>
            </header>
            <ProviderVerificationPanel />
          </div>
        );

      case 'earnings':
        return (
          <div className="dash-stack">
            <ProviderEarningsPage
              wrapClassName="dash-stack"
              onReturnToRequests={() => window.location.assign(PROVIDER_URLS.JOB_REQUESTS)}
            />
          </div>
        );

      case 'addresses':
        return (
          <div className="dash-stack">
            <header className="dash-page-header">
              <div>
                <p className="dash-eyebrow">Account</p>
                <h1 className="dash-title">{meta.title}</h1>
                <p className="dash-subtitle">{meta.desc}</p>
              </div>
            </header>
            <ProfileAddressesSection user={user} />
          </div>
        );

      case 'payments':
        return (
          <div className="dash-stack">
            <header className="dash-page-header">
              <div>
                <p className="dash-eyebrow">Account</p>
                <h1 className="dash-title">{meta.title}</h1>
                <p className="dash-subtitle">{meta.desc}</p>
              </div>
            </header>
            <section className="sn-acc-kpi-grid" aria-label="Payment totals">
              <div className="sn-acc-kpi" style={{ cursor: 'default' }}>
                <span className="sn-acc-kpi__label">Total spent</span>
                <span className="sn-acc-kpi__value">{formatMoney(totalSpent, 'INR')}</span>
              </div>
              <div className="sn-acc-kpi" style={{ cursor: 'default' }}>
                <span className="sn-acc-kpi__label">Completed</span>
                <span className="sn-acc-kpi__value">{completedCount}</span>
              </div>
              <div className="sn-acc-kpi" style={{ cursor: 'default' }}>
                <span className="sn-acc-kpi__label">Active requests</span>
                <span className="sn-acc-kpi__value">{activeCount}</span>
              </div>
              <div className="sn-acc-kpi" style={{ cursor: 'default' }}>
                <span className="sn-acc-kpi__label">Recorded</span>
                <span className="sn-acc-kpi__value">{recordedTransactions.length}</span>
              </div>
            </section>
            <section className="dash-section dash-section--bordered" aria-label="Recent transactions">
              <h2 className="dash-section-title">Recent transactions</h2>
              <div className="dash-table-wrap">
                <table className="dash-table">
                  <thead>
                    <tr>
                      <th>Service</th>
                      <th>Method</th>
                      <th className="is-right">Amount</th>
                      <th className="is-right">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {bookingsLoading && bookings.length === 0 ? (
                      <tr>
                        <td colSpan="4" style={{ padding: '20px 0', color: '#666666' }}>
                          Loading transactions…
                        </td>
                      </tr>
                    ) : recordedTransactions.length === 0 ? (
                      <tr>
                        <td colSpan="4" style={{ padding: '20px 0', color: '#666666' }}>
                          No completed transactions yet.
                        </td>
                      </tr>
                    ) : (
                      recordedTransactions.slice(0, 20).map((tx) => {
                        const txPayment = resolveBookingPaymentDisplay(tx);
                        return (
                        <tr
                          key={tx._id}
                          style={{ cursor: 'pointer' }}
                          onClick={() => navigate(CUSTOMER_ROUTES.BOOKING_DETAIL(tx._id))}
                        >
                          <td>
                            <div style={{ fontWeight: 600 }}>
                              {tx?.service?.categoryId?.name ||
                                tx?.service?.title ||
                                tx?.serviceTitleSnapshot ||
                                'Service payment'}
                            </div>
                            <div style={{ fontSize: 12, color: '#666666' }}>
                              {tx?.createdAt ? formatDateTime(tx.createdAt) : 'Unavailable'}
                            </div>
                          </td>
                          <td>{tx.paymentMode || tx.paymentMethod || 'Online'}</td>
                          <td className="is-right" style={{ fontVariantNumeric: 'tabular-nums', fontWeight: 600 }}>
                            <span className={txPayment.strikethroughTotal ? 'bs-amount--struck' : undefined}>
                              {formatMoney(
                                Number.isFinite(Number(tx?.paymentSummary?.totalPaise))
                                  ? Number(tx.paymentSummary.totalPaise) / 100
                                  : Number(tx.totalPrice ?? tx.price ?? 0),
                                tx.currency || 'INR'
                              )}
                            </span>
                          </td>
                          <td className="is-right">
                            <StatusBadge
                              status={
                                txPayment.isCancelled
                                  ? txPayment.refundPending
                                    ? 'warning'
                                    : txPayment.noPaymentDue
                                      ? 'neutral'
                                      : 'info'
                                  : tx.paymentStatus === 'paid'
                                    ? 'paid'
                                    : 'pending'
                              }
                              label={
                                txPayment.isCancelled
                                  ? txPayment.label
                                  : tx.paymentStatus === 'paid'
                                    ? 'Paid'
                                    : 'Unpaid'
                              }
                            />
                          </td>
                        </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        );

      case 'reviews':
        return (
          <div className="dash-stack">
            <header className="dash-page-header">
              <div>
                <p className="dash-eyebrow">Account</p>
                <h1 className="dash-title">{meta.title}</h1>
                <p className="dash-subtitle">{meta.desc}</p>
              </div>
            </header>
            <DesktopReviewsTab
              myReviews={myReviews}
              myReviewsLoading={reviewsLoading}
              role={isApprovedProvider ? 'provider' : 'customer'}
              navigate={navigate}
              editingReviewId={editingReviewId}
              setEditingReviewId={setEditingReviewId}
              editRating={editRating}
              setEditRating={setEditRating}
              editComment={editComment}
              setEditComment={setEditComment}
              handleUpdateReview={handleUpdateReview}
              handleDeleteReview={handleDeleteReview}
              handleEditReview={handleEditReview}
            />
          </div>
        );

      case 'shops':
        return (
          <div className="dash-stack">
            <MyShopListingsPanel
              basePath={CUSTOMER_ROUTES.ACCOUNT_SHOPS}
              routeItemId={itemId || ''}
              autoOpenAdd={!itemId && searchParams.get('add') === '1'}
              onAutoOpenHandled={() => navigate(CUSTOMER_ROUTES.ACCOUNT_SHOPS, { replace: true })}
              eyebrow="Account"
              title={meta.title}
              subtitle={meta.desc}
            />
          </div>
        );

      case 'favorites':
        return (
          <div className="dash-stack">
            <header className="dash-page-header">
              <div>
                <p className="dash-eyebrow">Account</p>
                <h1 className="dash-title">{meta.title}</h1>
                <p className="dash-subtitle">{meta.desc}</p>
              </div>
            </header>
            <DesktopFavoritesTab
              favorites={favorites}
              favoritesLoading={favoritesLoading}
              navigate={navigate}
            />
          </div>
        );

      case 'notifications':
        return (
          <div className="dash-stack">
            <header className="dash-page-header" style={{ alignItems: 'center' }}>
              <div>
                <p className="dash-eyebrow">Account</p>
                <h1 className="dash-title">{meta.title}</h1>
                <p className="dash-subtitle">{meta.desc}</p>
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
              <ClearNotificationsButton appType={isApprovedProvider ? 'PROVIDER' : 'CUSTOMER'} />
              {unreadCount > 0 && (
                <Button
                  size="sm"
                  variant="outline"
                  icon={<CheckCheck size={15} aria-hidden="true" />}
                  onClick={() => markAllAsRead(isApprovedProvider ? 'PROVIDER' : 'CUSTOMER')}
                >
                  Mark all read
                </Button>
              )}
              </div>
            </header>
            <NotificationSettingsPanel appType={isApprovedProvider ? 'PROVIDER' : 'CUSTOMER'} />
            <div className="sn-acc-menu-list">
              {notifLoading && notifications.length === 0 ? (
                <div style={{ padding: 20, fontSize: 13.5, color: '#666666' }}>
                  Loading notifications…
                </div>
              ) : notifications.length === 0 ? (
                <EmptyState
                  title="All caught up"
                  description="Booking updates and alerts will appear here."
                />
              ) : (
                notifications.map((n, idx) => (
                  <div
                    key={n._id || idx}
                    className={`sn-acc-notif-row${n.isRead ? '' : ' is-unread'}`}
                  >
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontWeight: 600, fontSize: 14 }}>
                        {n.title || n.type || 'Notification'}
                      </div>
                      {n.message && (
                        <div style={{ fontSize: 13, color: '#545454', marginTop: 2 }}>
                          {n.message}
                        </div>
                      )}
                      {n.createdAt && (
                        <div style={{ fontSize: 11.5, color: '#666666', marginTop: 4 }}>
                          {formatDateTime(n.createdAt)}
                        </div>
                      )}
                    </div>
                    {!n.isRead && <span className="sn-acc-unread-dot" aria-label="Unread" />}
                  </div>
                ))
              )}
            </div>
          </div>
        );

      case 'devices':
        return (
          <div className="dash-stack">
            <header className="dash-page-header">
              <div>
                <p className="dash-eyebrow">Account</p>
                <h1 className="dash-title">{meta.title}</h1>
                <p className="dash-subtitle">{meta.desc}</p>
              </div>
            </header>
            <ProfileLoginDevicesSection user={user} />
          </div>
        );

      case 'support':
        if (supportBookingId || supportTicketId) {
          return (
            <>
              <BookingSupportChat
                bookingId={supportTicketId ? '' : supportBookingId}
                threadId={supportTicketId}
                user={user}
                onBack={() =>
                  navigate(
                    supportBookingId
                      ? CUSTOMER_ROUTES.BOOKING_DETAIL(supportBookingId)
                      : CUSTOMER_ROUTES.ACCOUNT_SUPPORT
                  )
                }
                onCreateTicket={() => openCreateTicket(supportBookingId)}
              />
              <CreateSupportTicketModal
                open={ticketModalOpen}
                initialBookingId={ticketInitialBookingId}
                onClose={() => setTicketModalOpen(false)}
                onCreated={(created) => {
                  setTicketModalOpen(false);
                  if (created?._id) {
                    navigate(`${CUSTOMER_ROUTES.ACCOUNT_SUPPORT}?ticket=${encodeURIComponent(created._id)}`);
                  }
                }}
              />
            </>
          );
        }
        return (
          <div className="dash-stack">
            <header className="dash-page-header" style={{ alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
              <div>
                <p className="dash-eyebrow">Account</p>
                <h1 className="dash-title">{meta.title}</h1>
                <p className="dash-subtitle">{meta.desc}</p>
              </div>
              <Button
                variant="primary"
                size="sm"
                icon={<Plus size={15} aria-hidden="true" />}
                onClick={() => openCreateTicket('')}
              >
                Create Support Ticket
              </Button>
            </header>
            <section className="bsup-threads-card" aria-label="Support tickets">
              <div className="bsup-threads-head">
                <h2 className="bsup-threads-head__title">Your support tickets</h2>
              </div>
              {supportThreadsLoading && supportThreads.length === 0 ? (
                <div className="bsup-threads-state">Loading support tickets…</div>
              ) : supportThreadsError ? (
                <div className="bsup-threads-state" role="alert">
                  <span style={{ color: '#991b1b' }}>{supportThreadsError}</span>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setSupportReloadKey((k) => k + 1)}
                  >
                    Retry
                  </Button>
                </div>
              ) : supportThreads.length === 0 ? (
                <div className="bsup-threads-state">
                  <span>No support tickets yet. Create one whenever you need help with a booking or your account.</span>
                </div>
              ) : (
                supportThreads.map((t) => (
                  <button
                    key={t._id}
                    type="button"
                    className="bsup-thread-row"
                    onClick={() =>
                      navigate(`${CUSTOMER_ROUTES.ACCOUNT_SUPPORT}?ticket=${encodeURIComponent(t._id)}`)
                    }
                  >
                    <span className="bsup-thread-row__meta">
                      <span className="bsup-thread-row__title">
                        {t.subject || t.booking?.categoryName || 'Support ticket'}
                      </span>
                      <span className="bsup-thread-row__sub">
                        {t.lastMessageText || t.issueLabel || 'Open conversation'}
                      </span>
                      <span className="bsup-thread-row__info">
                        {t.ticketNumber || 'Ticket'}
                        {t.issueLabel ? ` · ${t.issueLabel}` : ''}
                        {t.booking?.serviceOrderId ? ` · Booking ${t.booking.serviceOrderId}` : ''}
                        {t.lastMessageAt ? ` · ${formatDateTime(t.lastMessageAt)}` : ''}
                      </span>
                    </span>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                      <span className={`bsup-status-pill${t.status === 'resolved' ? ' is-resolved' : ''}`}>
                        {t.status === 'resolved' ? 'Resolved' : 'Open'}
                      </span>
                      {t.unreadForCustomer > 0 && (
                        <span className="bsup-unread-dot">{t.unreadForCustomer}</span>
                      )}
                      <ChevronRight size={16} color="#666666" aria-hidden="true" />
                    </span>
                  </button>
                ))
              )}
            </section>
            <DesktopHelpTab />
            <CreateSupportTicketModal
              open={ticketModalOpen}
              initialBookingId={ticketInitialBookingId}
              onClose={() => setTicketModalOpen(false)}
              onCreated={(created) => {
                setTicketModalOpen(false);
                setSupportReloadKey((k) => k + 1);
                if (created?._id) {
                  navigate(`${CUSTOMER_ROUTES.ACCOUNT_SUPPORT}?ticket=${encodeURIComponent(created._id)}`);
                }
              }}
            />
            <div className="sn-acc-menu-list">
              <Link to="/contact" className="sn-acc-menu-row">
                <span className="sn-acc-menu-row__left">
                  <Mail size={18} aria-hidden="true" />
                  <span>Contact Support</span>
                </span>
                <ChevronRight size={16} color="#666666" aria-hidden="true" />
              </Link>
              <Link to="/privacy" className="sn-acc-menu-row">
                <span className="sn-acc-menu-row__left">
                  <Shield size={18} aria-hidden="true" />
                  <span>Privacy Policy</span>
                </span>
                <ChevronRight size={16} color="#666666" aria-hidden="true" />
              </Link>
              <Link to="/terms" className="sn-acc-menu-row">
                <span className="sn-acc-menu-row__left">
                  <FileText size={18} aria-hidden="true" />
                  <span>Terms &amp; Conditions</span>
                </span>
                <ChevronRight size={16} color="#666666" aria-hidden="true" />
              </Link>
            </div>
          </div>
        );

      default:
        return (
          <div className="dash-stack">
            <section className="sn-acc-identity" aria-label="Account identity">
              <div className="sn-acc-identity__left">
                <img
                  src={avatarSrc}
                  alt={displayName}
                  width={56}
                  height={56}
                  className="sn-acc-avatar"
                  onError={(e) => {
                    e.currentTarget.src = createInitialsAvatar(displayName);
                  }}
                />
                <div className="sn-acc-identity__text">
                  <h1 className="sn-acc-name">{displayName}</h1>
                  {user?.email && <p className="sn-acc-meta">{user.email}</p>}
                  <p className="sn-acc-role">{roleLabel}</p>
                </div>
              </div>
            </section>

            {/* Mobile-only compact grouped menu (desktop uses persistent left rail) */}
            <div className="sn-acc-menu-wrap sn-acc-mobile-menu">
              <div className="sn-acc-menu-group">
                <p className="sn-acc-menu-label">Account</p>
                <div className="sn-acc-menu-list">
                  {navItems.map((item) => {
                    const Icon = item.icon;
                    return (
                      <Link key={item.key} to={item.to} className="sn-acc-menu-row">
                        <span className="sn-acc-menu-row__left">
                          <Icon size={18} aria-hidden="true" />
                          <span>{item.label}</span>
                        </span>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                          {item.badge > 0 && (
                            <span className="sn-acc-menu-row__badge">
                              {item.badge > 99 ? '99+' : item.badge}
                            </span>
                          )}
                          <ChevronRight size={16} color="#666666" aria-hidden="true" />
                        </span>
                      </Link>
                    );
                  })}
                </div>
              </div>

              <div className="sn-acc-menu-group">
                <p className="sn-acc-menu-label">Support &amp; More</p>
                <div className="sn-acc-menu-list">
                  <Link to="/contact" className="sn-acc-menu-row">
                    <span className="sn-acc-menu-row__left">
                      <Mail size={18} aria-hidden="true" />
                      <span>Contact Support</span>
                    </span>
                    <ChevronRight size={16} color="#666666" aria-hidden="true" />
                  </Link>
                  <Link to="/privacy" className="sn-acc-menu-row">
                    <span className="sn-acc-menu-row__left">
                      <Shield size={18} aria-hidden="true" />
                      <span>Privacy Policy</span>
                    </span>
                    <ChevronRight size={16} color="#666666" aria-hidden="true" />
                  </Link>
                  <Link to="/terms" className="sn-acc-menu-row">
                    <span className="sn-acc-menu-row__left">
                      <FileText size={18} aria-hidden="true" />
                      <span>Terms &amp; Conditions</span>
                    </span>
                    <ChevronRight size={16} color="#666666" aria-hidden="true" />
                  </Link>
                  <button
                    type="button"
                    className="sn-acc-menu-row sn-acc-menu-row--danger"
                    onClick={() => setShowLogoutConfirm(true)}
                  >
                    <span className="sn-acc-menu-row__left">
                      <LogOut size={18} aria-hidden="true" />
                      <span>Logout</span>
                    </span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
    }
  };

  if (shouldRedirectProviderToApp) {
    return (
      <div className="sn-acc-gate-wrap">
        <section className="sn-acc-gate-card" aria-label="Redirecting to SkillNear Provider">
          <h1 className="sn-acc-gate-title">Opening SkillNear Provider…</h1>
          <p className="sn-acc-gate-desc">
            Redirecting your provider account to the SkillNear Provider app.
          </p>
          <div className="sn-acc-gate-actions">
            <a href={accountDestination.path} className="sn-acc-gate-btn sn-acc-gate-btn--primary">
              <span>Open Provider App</span>
              <ExternalLink size={15} aria-hidden="true" />
            </a>
          </div>
        </section>
      </div>
    );
  }

  if (isShowProviderMobileMenu) {
    return (
      <div className="sn-pa-menu-wrap">
        <ProviderAccountMenu
          user={user}
          context="customer"
          onOpenSection={(nextSection) => {
            if (nextSection === 'add-shop') {
              navigate(
                isDesktopViewport
                  ? CUSTOMER_ROUTES.ACCOUNT_SHOPS_NEW
                  : `${CUSTOMER_ROUTES.ACCOUNT_SHOPS}?add=1`
              );
              return;
            }
            navigate(`/account/${encodeURIComponent(nextSection)}`);
          }}
          onOpenJobs={() => navigate('/account/jobs')}
          onOpenEarnings={() => navigate('/account/earnings')}
          onLogout={() => setShowLogoutConfirm(true)}
        />

        <LogoutConfirmation
          isOpen={showLogoutConfirm}
          onClose={() => setShowLogoutConfirm(false)}
          onConfirm={() => {
            setShowLogoutConfirm(false);
            logout();
            navigate(CUSTOMER_ROUTES.HOME, { replace: true });
          }}
        />
      </div>
    );
  }

  if (isRestrictedProviderView) {
    return (
      <div className="sn-acc-gate-wrap">
        <section className="sn-acc-gate-card" aria-label="Customer account restricted">
          <div className="sn-acc-gate-icon" aria-hidden="true">
            <ShieldAlert size={24} />
          </div>
          <h1 className="sn-acc-gate-title">Customer account unavailable</h1>
          <p className="sn-acc-gate-desc">
            This account page is only for customer accounts. Check your provider application status to continue.
          </p>
          {user?.email && (
            <p className="sn-acc-gate-meta">Signed in as {user.email}</p>
          )}
          <div className="sn-acc-gate-actions">
            <Link to={CUSTOMER_ROUTES.BECOME_PROVIDER} className="sn-acc-gate-btn sn-acc-gate-btn--primary">
              View Application Status
            </Link>
            <Link to={CUSTOMER_ROUTES.HOME} className="sn-acc-gate-btn sn-acc-gate-btn--outline">
              Back to Home
            </Link>
            <button
              type="button"
              className="sn-acc-gate-btn sn-acc-gate-btn--danger"
              onClick={() => setShowLogoutConfirm(true)}
            >
              Logout
            </button>
          </div>
        </section>

        <LogoutConfirmation
          isOpen={showLogoutConfirm}
          onClose={() => setShowLogoutConfirm(false)}
          onConfirm={() => {
            setShowLogoutConfirm(false);
            logout();
            navigate(CUSTOMER_ROUTES.HOME, { replace: true });
          }}
        />
      </div>
    );
  }

  if (isProviderRole && isBookingsRoute) {
    return (
      <div className="sn-acc-bookings-page">
        <UnifiedBookingsView />
      </div>
    );
  }

  return (
    <div className="sn-acc-shell">
      <aside className="sn-acc-sidebar" aria-label="Account navigation">
        <div className="sn-acc-nav-card">
          {isApprovedProvider ? (
            <>
              {providerPrimaryNav.map((item) => {
                const Icon = item.icon;
                const isActive = item.key === section;
                if (item.href) {
                  return (
                    <a key={item.key} href={item.href} className="sn-acc-nav-link">
                      <span className="sn-acc-nav-link__left">
                        <Icon size={17} aria-hidden="true" />
                        <span>{item.label}</span>
                      </span>
                      <ChevronRight size={14} color="#666666" aria-hidden="true" />
                    </a>
                  );
                }
                return (
                  <Link
                    key={item.key}
                    to={item.to}
                    className={`sn-acc-nav-link${isActive ? ' is-active' : ''}`}
                    aria-current={isActive ? 'page' : undefined}
                  >
                    <span className="sn-acc-nav-link__left">
                      <Icon size={17} aria-hidden="true" />
                      <span>{item.label}</span>
                    </span>
                  </Link>
                );
              })}

              <div className="sn-acc-nav-divider" />

              {providerSecondaryNav.map((item) => {
                const Icon = item.icon;
                const isActive = item.key === section;
                if (item.href) {
                  return (
                    <a key={item.key} href={item.href} className="sn-acc-nav-link">
                      <span className="sn-acc-nav-link__left">
                        <Icon size={17} aria-hidden="true" />
                        <span>{item.label}</span>
                      </span>
                      {item.external ? (
                        <ExternalLink size={14} color="#666666" aria-hidden="true" />
                      ) : (
                        <ChevronRight size={14} color="#666666" aria-hidden="true" />
                      )}
                    </a>
                  );
                }
                return (
                  <Link
                    key={item.key}
                    to={item.to}
                    className={`sn-acc-nav-link${isActive ? ' is-active' : ''}`}
                    aria-current={isActive ? 'page' : undefined}
                  >
                    <span className="sn-acc-nav-link__left">
                      <Icon size={17} aria-hidden="true" />
                      <span>{item.label}</span>
                    </span>
                    {item.badge > 0 && (
                      <span
                        className="sn-acc-menu-row__badge"
                        style={isActive ? { background: 'rgba(255,255,255,0.22)', color: '#fff' } : undefined}
                      >
                        {item.badge > 99 ? '99+' : item.badge}
                      </span>
                    )}
                  </Link>
                );
              })}
            </>
          ) : (
            navItems.map((item) => {
              const Icon = item.icon;
              const isActive = item.key === section;
              return (
                <Link
                  key={item.key}
                  to={item.to}
                  className={`sn-acc-nav-link${isActive ? ' is-active' : ''}`}
                  aria-current={isActive ? 'page' : undefined}
                >
                  <span className="sn-acc-nav-link__left">
                    <Icon size={17} aria-hidden="true" />
                    <span>{item.label}</span>
                  </span>
                  {item.badge > 0 && (
                    <span
                      className="sn-acc-menu-row__badge"
                      style={isActive ? { background: 'rgba(255,255,255,0.22)', color: '#fff' } : undefined}
                    >
                      {item.badge > 99 ? '99+' : item.badge}
                    </span>
                  )}
                </Link>
              );
            })
          )}

          <div className="sn-acc-nav-divider" />

          <button
            type="button"
            className="sn-acc-nav-link is-danger"
            onClick={() => setShowLogoutConfirm(true)}
          >
            <span className="sn-acc-nav-link__left">
              <LogOut size={17} aria-hidden="true" />
              <span>Log out</span>
            </span>
          </button>
        </div>
      </aside>

      <div className="sn-acc-main">
        {section !== 'overview' && !(section === 'jobs' && itemId) && (
          <button
            type="button"
            className="sn-acc-back"
            onClick={() => navigate(CUSTOMER_ROUTES.ACCOUNT)}
          >
            <ArrowLeft size={16} aria-hidden="true" />
            Back to Account
          </button>
        )}
        {renderSection()}
      </div>

      <LogoutConfirmation
        isOpen={showLogoutConfirm}
        onClose={() => setShowLogoutConfirm(false)}
        onConfirm={() => {
          setShowLogoutConfirm(false);
          logout();
          navigate(CUSTOMER_ROUTES.HOME, { replace: true });
        }}
      />
    </div>
  );
};

export default AccountPage;
