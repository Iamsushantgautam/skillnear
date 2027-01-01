import React from 'react';
import {
  User,
  MapPin,
  BadgeCheck,
  Wallet,
  Star,
  MonitorSmartphone,
  Bell,
  HelpCircle,
  Shield,
  FileText,
  ExternalLink,
  LogOut,
  ChevronRight,
  ShoppingBag,
  Store,
} from 'lucide-react';
import { ServicesIcon, JobsIcon } from '../ui/icons';
import { getUserAvatarSrc, getUserDisplayName, createInitialsAvatar } from '../../utils/userProfile';
import { CUSTOMER_ROUTES, PROVIDER_URLS } from '../../utils/routes';
import { useProviderProfessionsSync } from '../../store/useProviderProfessionsStore';
import '../../provider-app/ProviderApp.css';

/**
 * Shared provider account identity card + grouped list menu used in:
 * - Provider App (`/provider-app/account`) with in-app callbacks
 * - Customer App mobile (`/account` when signed in as an approved provider) with full-doc links into `/provider-app/`
 */
const ProviderAccountMenu = ({
  user,
  context = 'provider', // 'provider' | 'customer'
  onOpenSection,
  onOpenJobs,
  onOpenEarnings,
  onOpenMyBookings,
  onLogout,
}) => {
  const isProviderContext = context === 'provider';
  const displayName = getUserDisplayName(user);
  const avatar = getUserAvatarSrc(user);
  const { approvedProfessions } = useProviderProfessionsSync(
    user,
    Boolean(user?._id && user?.role === 'provider')
  );

  const primaryProf = approvedProfessions[0]?.name || '';
  const extraProfs = approvedProfessions.slice(1).map((p) => p.name).filter(Boolean);

  const renderRow = (Icon, label, { onClick, href, external = false, danger = false } = {}) => {
    if (href) {
      return (
        <a key={label} href={href} className="pa-menu-row">
          <span className="pa-menu-row__left">
            <Icon size={19} aria-hidden="true" />
            <span>{label}</span>
          </span>
          {external ? (
            <ExternalLink size={16} color="#666666" aria-hidden="true" />
          ) : (
            <ChevronRight size={16} color="#666666" aria-hidden="true" />
          )}
        </a>
      );
    }

    return (
      <button
        key={label}
        type="button"
        className={`pa-menu-row${danger ? ' pa-menu-row--danger' : ''}`}
        onClick={onClick}
      >
        <span className="pa-menu-row__left">
          <Icon size={19} aria-hidden="true" />
          <span>{label}</span>
        </span>
        {!danger && <ChevronRight size={16} color="#666666" aria-hidden="true" />}
      </button>
    );
  };

  const sectionLink = (sectionKey, fullUrl) =>
    onOpenSection
      ? { onClick: () => onOpenSection(sectionKey) }
      : { href: fullUrl };

  const jobsLink =
    onOpenJobs
      ? { onClick: onOpenJobs }
      : { href: PROVIDER_URLS.JOBS };

  const earningsLink =
    onOpenEarnings
      ? { onClick: onOpenEarnings }
      : { href: PROVIDER_URLS.EARNINGS };

  return (
    <>
      <section className="pa-card" aria-label="Provider identity">
        <div className="pa-greeting-row">
          <div className="pa-greeting-user">
            <img
              src={avatar}
              alt={displayName}
              width={52}
              height={52}
              className="pa-avatar"
              onError={(e) => {
                e.currentTarget.src = createInitialsAvatar(displayName);
              }}
            />
            <div className="pa-greeting-text">
              <h2 className="pa-greeting-name">{displayName}</h2>
              {user?.email && (
                <div className="pa-greeting-meta pa-greeting-email" title={user.email}>
                  {user.email}
                </div>
              )}
              <div className="pa-greeting-meta">
                <BadgeCheck size={14} color="#0f6b48" aria-hidden="true" />
                <span>{primaryProf || 'SkillNear Provider'}</span>
                {extraProfs.length > 0 && (
                  <span style={{ color: '#666970' }}>
                    · {extraProfs.length === 1 ? extraProfs[0] : `+${extraProfs.length} more`}
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>
      </section>

      <div className="pa-account-grid">
        <div className="pa-menu-list">
          {renderRow(User, 'Manage Profile', sectionLink('profile', PROVIDER_URLS.ACCOUNT_PROFILE))}
          {isProviderContext &&
            typeof onOpenMyBookings === 'function' &&
            renderRow(ShoppingBag, 'My Bookings', { onClick: onOpenMyBookings })}
          {renderRow(JobsIcon, 'Jobs', jobsLink)}
          {renderRow(ServicesIcon, 'My Services & Pricing', sectionLink('services', PROVIDER_URLS.ACCOUNT_SERVICES))}
          {renderRow(Store, 'My Shop Listings', sectionLink('shops', PROVIDER_URLS.ACCOUNT_SHOPS))}
          {renderRow(MapPin, 'Service Localities', sectionLink('localities', PROVIDER_URLS.ACCOUNT_LOCALITIES))}
          {renderRow(BadgeCheck, 'Verification & Approved PDF', sectionLink('verification', PROVIDER_URLS.ACCOUNT_VERIFICATION))}
          {renderRow(Wallet, 'Earnings & Withdrawals', earningsLink)}
          {renderRow(Star, 'Reviews', sectionLink('reviews', PROVIDER_URLS.ACCOUNT_REVIEWS))}
        </div>

        <div className="pa-account-col">
          <div className="pa-menu-list">
            {renderRow(Bell, 'Notifications & Alerts', sectionLink('notifications', PROVIDER_URLS.ACCOUNT_NOTIFICATIONS))}
            {renderRow(MonitorSmartphone, 'Login Devices', sectionLink('devices', PROVIDER_URLS.ACCOUNT_DEVICES))}
            {renderRow(HelpCircle, 'Help & Support', sectionLink(isProviderContext ? 'help' : 'support', PROVIDER_URLS.ACCOUNT_SUPPORT))}
            {isProviderContext
              ? renderRow(ExternalLink, 'Open Customer App', { href: CUSTOMER_ROUTES.HOME, external: true })
              : renderRow(ExternalLink, 'Open Provider App', { href: PROVIDER_URLS.HOME, external: true })}
            {renderRow(LogOut, 'Log out', { onClick: onLogout, danger: true })}
          </div>

          <div className="pa-menu-list" aria-label="Policies">
            {renderRow(Shield, 'Privacy Policy', { href: '/privacy', external: true })}
            {renderRow(FileText, 'Terms of Service', { href: '/terms', external: true })}
          </div>
        </div>
      </div>
    </>
  );
};

export default ProviderAccountMenu;
