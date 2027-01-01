import React, { useEffect, useState, useCallback } from 'react';
import {
  Mail,
  Shield,
  FileText,
  ExternalLink,
  ArrowLeft,
  CheckCheck,
} from 'lucide-react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import api from '../utils/api';
import useNotificationStore from '../store/useNotificationStore';
import { formatDateTime } from '../utils/bookingTime';
import { CUSTOMER_ROUTES, PROVIDER_APP_PATHS } from '../utils/routes';
import useIsDesktopViewport from '../hooks/useIsDesktopViewport';
import NotificationSettingsPanel from '../components/notifications/NotificationSettingsPanel';
import ClearNotificationsButton from '../components/notifications/ClearNotificationsButton';
import ProfileEditorPanel from '../components/dashboard/profile/ProfileEditorPanel';
import ProfileLoginDevicesSection from '../components/dashboard/profile/ProfileLoginDevicesSection';
import ProviderServicesPage from './ProviderServicesPage';
import ProviderMyBookingsSection from './ProviderMyBookingsSection';
import MyShopListingsPanel from '../components/shops/MyShopListingsPanel';
import ProviderAccountMenu from '../components/provider/ProviderAccountMenu';
import {
  ProviderLocalitiesPanel,
  ProviderVerificationPanel,
} from '../components/provider/ProviderAccountSections';
import DesktopReviewsTab from '../components/dashboard/desktop/DesktopReviewsTab';
import DesktopHelpTab from '../components/dashboard/desktop/DesktopHelpTab';

const VALID_SECTIONS = new Set([
  'menu',
  'profile',
  'my-bookings',
  'services',
  'shops',
  'localities',
  'verification',
  'reviews',
  'notifications',
  'devices',
  'help',
  'support',
]);

const ProviderAccountPage = ({ user, onLogout }) => {
  const navigate = useNavigate();
  const { section: routeSection, itemId } = useParams();
  const [searchParams] = useSearchParams();
  const isDesktop = useIsDesktopViewport();
  const {
    notifications,
    unreadCount,
    loading: notifLoading,
    fetchNotifications,
    markOneAsRead,
    markAllAsRead,
  } = useNotificationStore();

  const rawSection = routeSection || searchParams.get('section') || 'menu';
  const normalizedSection = rawSection === 'support' ? 'help' : rawSection;
  const section = VALID_SECTIONS.has(normalizedSection) ? normalizedSection : 'menu';

  const openSection = useCallback(
    (nextSection) => {
      if (!nextSection || nextSection === 'menu') {
        navigate(PROVIDER_APP_PATHS.ACCOUNT);
        return;
      }
      if (nextSection === 'add-shop') {
        navigate(
          isDesktop
            ? PROVIDER_APP_PATHS.ACCOUNT_SHOPS_NEW
            : `${PROVIDER_APP_PATHS.ACCOUNT_SHOPS}?add=1`
        );
        return;
      }
      navigate(`${PROVIDER_APP_PATHS.ACCOUNT}/${encodeURIComponent(nextSection)}`);
    },
    [navigate, isDesktop]
  );

  const [application, setApplication] = useState(null);
  const [myReviews, setMyReviews] = useState([]);
  const [loadedReviewsSection, setLoadedReviewsSection] = useState(false);

  useEffect(() => {
    let active = true;
    if (section === 'menu' || section === 'verification') {
      api
        .get('/api/provider-applications/me')
        .then(({ data }) => {
          if (active) setApplication(data?.application || null);
        })
        .catch(() => {
          /* ignore if none */
        });
    }
    if (section === 'notifications') {
      fetchNotifications('PROVIDER');
    }
    return () => {
      active = false;
    };
  }, [section, fetchNotifications]);

  useEffect(() => {
    if (section !== 'reviews') return undefined;
    let active = true;
    api
      .get('/api/reviews/provider')
      .then(({ data }) => {
        if (active) setMyReviews(Array.isArray(data) ? data : []);
      })
      .catch(() => {
        if (active) setMyReviews([]);
      })
      .finally(() => {
        if (active) setLoadedReviewsSection(true);
      });
    return () => {
      active = false;
    };
  }, [section]);

  const reviewsLoading = section === 'reviews' && !loadedReviewsSection;

  if (section !== 'menu') {
    const showShopFormPage = section === 'shops' && Boolean(itemId);
    return (
      <div className="pa-main">
        {!showShopFormPage && (
          <button
            type="button"
            className="pa-section-link"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              textDecoration: 'none',
              alignSelf: 'flex-start',
              padding: '4px 0',
            }}
            onClick={() => openSection('menu')}
          >
            <ArrowLeft size={16} aria-hidden="true" />
            Back to Account
          </button>
        )}

        {section === 'profile' && (
          <ProfileEditorPanel
            user={user}
            appType="PROVIDER"
            onPreviewPublicProfile={(username) =>
              window.location.assign(CUSTOMER_ROUTES.PUBLIC_PROFILE(username))
            }
          />
        )}

        {section === 'my-bookings' && (
          <ProviderMyBookingsSection currentUserId={user?._id || ''} />
        )}

        {section === 'notifications' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
              <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>Notifications</h2>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
              <ClearNotificationsButton appType="PROVIDER" />
              {unreadCount > 0 && (
                <button
                  type="button"
                  className="pa-btn pa-btn--outline"
                  style={{ minHeight: 34, padding: '0 12px', fontSize: 12.5 }}
                  onClick={() => markAllAsRead('PROVIDER')}
                >
                  <CheckCheck size={14} aria-hidden="true" />
                  Mark read
                </button>
              )}
              </div>
            </div>
            <NotificationSettingsPanel appType="PROVIDER" />
            <div className="pa-menu-list">
              {notifLoading && notifications.length === 0 ? (
                <div className="pa-empty" style={{ border: 'none' }}>Loading notifications…</div>
              ) : notifications.length === 0 ? (
                <div className="pa-empty" style={{ border: 'none' }}>All caught up.</div>
              ) : (
                notifications.map((n, idx) => {
                  const hasLink = Boolean(n?.link && typeof n.link === 'string' && n.link.startsWith('/'));
                  const handleOpenNotification = async () => {
                    if (n?._id && !n.isRead) {
                      await markOneAsRead(n._id, 'PROVIDER');
                    }
                    if (!hasLink) return;
                    if (n.link.startsWith('/provider-app/')) {
                      navigate(n.link.slice('/provider-app'.length));
                    } else if (n.link === '/provider-app') {
                      navigate('/');
                    } else {
                      window.location.assign(n.link);
                    }
                  };

                  return (
                    <button
                      key={n._id || idx}
                      type="button"
                      onClick={handleOpenNotification}
                      style={{
                        width: '100%',
                        textAlign: 'left',
                        border: 'none',
                        padding: '12px 14px',
                        borderTop: idx === 0 ? 'none' : '1px solid #f0f0f2',
                        background: n.isRead ? '#ffffff' : '#f7f9fb',
                        cursor: hasLink || !n.isRead ? 'pointer' : 'default',
                        display: 'block',
                        fontFamily: 'inherit',
                      }}
                    >
                      <div style={{ fontWeight: 600, fontSize: 14, color: '#0f0f0f' }}>{n.title || 'Update'}</div>
                      {n.message && (
                        <div style={{ fontSize: 13, color: '#545454', marginTop: 2 }}>{n.message}</div>
                      )}
                      {n.createdAt && (
                        <div style={{ fontSize: 11.5, color: '#666666', marginTop: 4 }}>
                          {formatDateTime(n.createdAt)}
                        </div>
                      )}
                    </button>
                  );
                })
              )}
            </div>
          </div>
        )}

        {section === 'devices' && <ProfileLoginDevicesSection user={user} />}
        {section === 'services' && <ProviderServicesPage user={user} />}
        {section === 'shops' && (
          <MyShopListingsPanel
            basePath={PROVIDER_APP_PATHS.ACCOUNT_SHOPS}
            routeItemId={itemId || ''}
            autoOpenAdd={!itemId && searchParams.get('add') === '1'}
            onAutoOpenHandled={() => navigate(PROVIDER_APP_PATHS.ACCOUNT_SHOPS, { replace: true })}
          />
        )}

        {section === 'localities' && <ProviderLocalitiesPanel user={user} />}

        {section === 'verification' && <ProviderVerificationPanel application={application} />}

        {section === 'reviews' && (
          <DesktopReviewsTab
            myReviews={myReviews}
            myReviewsLoading={reviewsLoading}
            role="provider"
            navigate={(path) => {
              if (String(path).startsWith('/')) window.location.assign(path);
              else navigate(path);
            }}
          />
        )}

        {section === 'help' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <DesktopHelpTab />
            <div className="pa-menu-list">
              <a href="/contact" className="pa-menu-row">
                <span className="pa-menu-row__left">
                  <Mail size={19} aria-hidden="true" />
                  <span>Contact Support</span>
                </span>
                <ExternalLink size={16} color="#666666" aria-hidden="true" />
              </a>
              <a href="/privacy" className="pa-menu-row">
                <span className="pa-menu-row__left">
                  <Shield size={19} aria-hidden="true" />
                  <span>Privacy Policy</span>
                </span>
                <ExternalLink size={16} color="#666666" aria-hidden="true" />
              </a>
              <a href="/terms" className="pa-menu-row">
                <span className="pa-menu-row__left">
                  <FileText size={19} aria-hidden="true" />
                  <span>Terms of Service</span>
                </span>
                <ExternalLink size={16} color="#666666" aria-hidden="true" />
              </a>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="pa-main">
      <ProviderAccountMenu
        user={user}
        context="provider"
        onOpenSection={openSection}
        onOpenJobs={() => navigate(PROVIDER_APP_PATHS.JOBS)}
        onOpenEarnings={() => navigate(PROVIDER_APP_PATHS.EARNINGS)}
        onOpenMyBookings={() => openSection('my-bookings')}
        onLogout={onLogout}
      />
    </div>
  );
};

export default ProviderAccountPage;
