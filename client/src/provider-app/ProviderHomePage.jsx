import React from 'react';
import { useNavigate } from 'react-router-dom';
import { BadgeCheck, Calendar, ChevronRight, Briefcase } from 'lucide-react';
import { formatMoney } from '../utils/serviceOptions';
import {
  formatBookingStatusLabel,
  resolveBookingAmountDisplay,
} from '../utils/bookingStatus';
import { getUserAvatarSrc, getUserDisplayName, createInitialsAvatar } from '../utils/userProfile';
import StatusBadge from '../components/dashboard/shared/StatusBadge';
import IncomingRequestCard from './IncomingRequestCard';
import ProviderJobCard from './ProviderJobCard';
import { LoadingBoundary } from '../components/ui/Skeleton';

const ProviderHomePage = ({
  user,
  professionLabel = '',
  summaryData,
  loading,
  isOnline,
  togglingAvailability,
  onToggleAvailability,
  onAcceptRequest,
  onDeclineRequest,
  onOfferExpired,
  busyBookingId,
  networkOnline,
}) => {
  const navigate = useNavigate();
  const displayName = getUserDisplayName(user);
  const avatar = getUserAvatarSrc(user);
  const summary = summaryData?.summary || {
    todayEarnings: 0,
    completedToday: 0,
    pendingRequests: 0,
  };
  const incomingRequests = summaryData?.incomingRequests || [];
  const activeJob = summaryData?.activeJob || null;
  const upcomingBookings = summaryData?.upcomingBookings || [];

  return (
    <div className="pa-main">
      {/* Greeting & Online/Offline toggle */}
      <section className="pa-card" aria-label="Partner availability">
        <div className="pa-greeting-row">
          <div className="pa-greeting-user">
            <img
              src={avatar}
              alt={displayName}
              width={46}
              height={46}
              className="pa-avatar"
              onError={(e) => {
                e.currentTarget.src = createInitialsAvatar(displayName);
              }}
            />
            <div style={{ minWidth: 0 }}>
              <h2 className="pa-greeting-name">Hi, {displayName.split(' ')[0]}</h2>
              <div className="pa-greeting-meta">
                <BadgeCheck size={14} color="#0f6b48" aria-hidden="true" />
                <span>{professionLabel || 'Verified partner'}</span>
              </div>
            </div>
          </div>

          <button
            type="button"
            className={`pa-toggle${isOnline ? ' is-online' : ''}`}
            disabled={togglingAvailability || !networkOnline}
            aria-pressed={isOnline}
            onClick={onToggleAvailability}
          >
            <span className="pa-toggle__dot" aria-hidden="true" />
            {togglingAvailability ? 'Saving…' : isOnline ? 'Online' : 'Offline'}
          </button>
        </div>
        {!isOnline && (
          <p style={{ margin: 0, fontSize: 12.5, color: '#666666' }}>
            You are offline. Turn Online to accept new nearby requests.
          </p>
        )}
      </section>

      {/* Real daily KPIs */}
      <section className="pa-kpi-grid" aria-label="Today summary">
        <div className="pa-kpi">
          <span className="pa-kpi__label">Today earnings</span>
          <span className="pa-kpi__value">{formatMoney(summary.todayEarnings, 'INR')}</span>
        </div>
        <div className="pa-kpi">
          <span className="pa-kpi__label">Completed today</span>
          <span className="pa-kpi__value">{summary.completedToday}</span>
        </div>
        <div className="pa-kpi">
          <span className="pa-kpi__label">New requests</span>
          <span className="pa-kpi__value">{summary.pendingRequests}</span>
        </div>
      </section>

      {/* Active Job banner */}
      {activeJob && (
        <section aria-label="Current active job">
          <div className="pa-section-head">
            <h3 className="pa-section-title">Current job</h3>
            <button
              type="button"
              className="pa-section-link"
              onClick={() => navigate(`/jobs/${activeJob._id}`)}
            >
              Open job
            </button>
          </div>
          <button
            type="button"
            className="pa-card"
            style={{ width: '100%', textAlign: 'left', cursor: 'pointer', marginTop: 8 }}
            onClick={() => navigate(`/jobs/${activeJob._id}`)}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
              <div style={{ minWidth: 0 }}>
                <StatusBadge
                  status={activeJob.status === 'in_progress' || activeJob.status === 'revision_requested' ? 'info' : 'success'}
                  label={formatBookingStatusLabel(activeJob.status)}
                />
                <div style={{ fontSize: 15.5, fontWeight: 700, marginTop: 6 }}>
                  {activeJob.service?.categoryId?.name || activeJob.service?.category || activeJob.serviceTitleSnapshot || 'Active Booking'}
                </div>
                <div style={{ fontSize: 12.5, color: '#545454', marginTop: 2 }}>
                  {activeJob.customerName || activeJob.user?.name || 'Customer'} ·{' '}
                  {activeJob.address?.locality || activeJob.address?.city || 'Lucknow'}
                </div>
              </div>
              <ChevronRight size={18} color="#666666" aria-hidden="true" />
            </div>
          </button>
        </section>
      )}

      {/* Incoming nearby requests */}
      <section aria-label="New service requests">
        <div className="pa-section-head">
          <h3 className="pa-section-title">New requests</h3>
          {incomingRequests.length > 0 && (
            <button
              type="button"
              className="pa-section-link"
              onClick={() => navigate('/jobs?status=pending')}
            >
              View all
            </button>
          )}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 8 }}>
          {loading && !summaryData ? (
            <LoadingBoundary loading label="Loading incoming requests">
              <ProviderJobCard loading />
            </LoadingBoundary>
          ) : incomingRequests.length === 0 ? (
            <div className="pa-empty">
              <Briefcase size={22} style={{ marginBottom: 6, opacity: 0.5 }} aria-hidden="true" />
              <div>No new requests right now.</div>
              <div style={{ fontSize: 12, marginTop: 2 }}>
                Stay online to receive eligible jobs near your service areas.
              </div>
            </div>
          ) : (
            incomingRequests.map((req) => (
              <IncomingRequestCard
                key={req._id}
                booking={req}
                disabled={!networkOnline || !isOnline || busyBookingId === req._id}
                onAccept={onAcceptRequest}
                onDecline={onDeclineRequest}
                onExpire={onOfferExpired}
                onOpen={(b) => navigate(`/jobs/${b._id}`)}
              />
            ))
          )}
        </div>
      </section>

      {/* Upcoming confirmed bookings */}
      {upcomingBookings.length > 0 && (
        <section aria-label="Upcoming bookings">
          <div className="pa-section-head">
            <h3 className="pa-section-title">Upcoming</h3>
            <button
              type="button"
              className="pa-section-link"
              onClick={() => navigate('/jobs?status=confirmed')}
            >
              See all
            </button>
          </div>
          <div className="pa-menu-list" style={{ marginTop: 8 }}>
            {upcomingBookings.slice(0, 4).map((b) => {
              const bookingValue = resolveBookingAmountDisplay(b, 'customer');
              return (
                <button
                  key={b._id}
                  type="button"
                  className="pa-menu-row"
                  onClick={() => navigate(`/jobs/${b._id}`)}
                >
                  <span className="pa-menu-row__left">
                    <Calendar size={18} aria-hidden="true" />
                    <span style={{ minWidth: 0 }}>
                      <span style={{ display: 'block', fontWeight: 600, fontSize: 14 }}>
                        {b.service?.categoryId?.name || b.service?.category || b.serviceTitleSnapshot || 'Scheduled job'}
                      </span>
                      <span style={{ display: 'block', fontSize: 12, color: '#666666' }}>
                        {b.timeSlot || 'Scheduled'} · {b.address?.locality || b.address?.city || 'Lucknow'}
                      </span>
                    </span>
                  </span>
                  <span style={{ fontWeight: 700, fontSize: 13.5, textAlign: 'right' }}>
                    {bookingValue.amount !== null
                      ? formatMoney(bookingValue.amount, bookingValue.currency)
                      : 'Calculating'}
                    {bookingValue.isEstimated && (
                      <span style={{ display: 'block', fontSize: 10.5, fontWeight: 500, color: '#666666', textAlign: 'right' }}>
                        Est. Total
                      </span>
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
};

export default ProviderHomePage;
