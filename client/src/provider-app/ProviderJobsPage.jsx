import React, { useEffect, useMemo, useState, useCallback } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import api from '../utils/api';
import {
  buildStatusCounts,
  getFilterLabel,
  matchesBookingStatusFilter,
  resolveFilterKeyFromQuery,
} from '../utils/bookingStatus';
import { PROVIDER_APP_PATHS } from '../utils/routes';
import BookingStatusFilterBar from '../components/booking/BookingStatusFilterBar';
import IncomingRequestCard from './IncomingRequestCard';
import ProviderJobCard from './ProviderJobCard';
import { LoadingBoundary } from '../components/ui/Skeleton';

const ACTIVE_STATUS_SET = new Set(['pending', 'confirmed', 'in_progress', 'revision_requested']);

const ACTIVE_JOB_FILTERS = Object.freeze([
  Object.freeze({ key: 'all', label: 'All' }),
  Object.freeze({ key: 'pending', label: 'Requested' }),
  Object.freeze({ key: 'confirmed', label: 'Confirmed' }),
  Object.freeze({ key: 'in_progress', label: 'In Progress' }),
]);

const ProviderJobsPage = ({
  refreshVersion = 0,
  isOnline,
  networkOnline,
  busyBookingId,
  onAcceptRequest,
  onDeclineRequest,
  onOfferExpired,
  onAckBookings,
  onOpenJob,
  wrapClassName = 'pa-main',
}) => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const rawFilter = resolveFilterKeyFromQuery(
    searchParams.get('status') || searchParams.get('filter'),
    'all'
  );
  const isCompletedDeepLink = rawFilter === 'completed';
  const filter =
    rawFilter === 'cancelled' || rawFilter === 'completed' ? 'all' : rawFilter;

  const [bookings, setBookings] = useState([]);
  const [expiredIds, setExpiredIds] = useState(() => new Set());
  const [statusCounts, setStatusCounts] = useState(null);
  const [loadedKey, setLoadedKey] = useState('');
  const [error, setError] = useState('');
  const [retryCount, setRetryCount] = useState(0);

  const handleCardExpire = useCallback(
    (expiredBooking) => {
      const id = String(expiredBooking?._id || '');
      if (!id) return;
      setExpiredIds((prev) => {
        if (prev.has(id)) return prev;
        const next = new Set(prev);
        next.add(id);
        return next;
      });
      setStatusCounts((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          pending: Math.max(0, Number(prev.pending || 0) - 1),
          all: Math.max(0, Number(prev.all || 0) - 1),
        };
      });
      onOfferExpired?.(expiredBooking);
    },
    [onOfferExpired]
  );

  const reqKey = `${filter}:${refreshVersion}:${retryCount}`;
  const isFilterSwitch = !loadedKey.startsWith(`${filter}:`);
  const loading = loadedKey !== reqKey && (isFilterSwitch || bookings.length === 0);

  const selectFilter = useCallback(
    (key) => {
      const next = new URLSearchParams(searchParams);
      next.delete('filter');
      if (key && key !== 'all') next.set('status', key);
      else next.delete('status');
      setSearchParams(next, { replace: true });
    },
    [searchParams, setSearchParams]
  );

  useEffect(() => {
    if (isCompletedDeepLink) return undefined;
    const controller = new AbortController();
    const params = new URLSearchParams();
    params.set('withMeta', '1');
    params.set('scope', 'active');
    if (filter !== 'all') params.set('status', filter);
    api
      .get(`/api/bookings/provider?${params.toString()}`, { signal: controller.signal })
      .then((res) => {
        if (controller.signal.aborted) return;
        const payload = res.data;
        const list = Array.isArray(payload)
          ? payload
          : Array.isArray(payload?.bookings)
          ? payload.bookings
          : [];
        setBookings(list);
        setStatusCounts(Array.isArray(payload) ? null : payload?.counts || null);
        setError('');
        setLoadedKey(reqKey);
        onAckBookings?.(list);
      })
      .catch((err) => {
        if (controller.signal.aborted || err?.code === 'ERR_CANCELED') return;
        setError(err?.response?.data?.message || 'Unable to load jobs right now.');
        setLoadedKey(reqKey);
      });
    return () => controller.abort();
  }, [filter, reqKey, onAckBookings, isCompletedDeepLink]);

  const activeBookings = useMemo(() => {
    return bookings
      .filter((b) => {
        const st = String(b?.status || '').toLowerCase();
        if (!ACTIVE_STATUS_SET.has(st)) return false;
        if (!matchesBookingStatusFilter(b, filter)) return false;
        if (st === 'pending' && expiredIds.has(String(b._id))) return false;
        return true;
      })
      .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
  }, [bookings, filter, expiredIds]);

  const visibleStatusCounts = filter === 'all' && !loading && !error
    ? buildStatusCounts(activeBookings)
    : statusCounts;

  const requestedJobs = useMemo(
    () => activeBookings.filter((b) => String(b.status || '').toLowerCase() === 'pending'),
    [activeBookings]
  );

  const confirmedActiveJobs = useMemo(
    () =>
      activeBookings.filter((b) =>
        ['confirmed', 'in_progress', 'revision_requested'].includes(
          String(b.status || '').toLowerCase()
        )
      ),
    [activeBookings]
  );

  if (isCompletedDeepLink) {
    return <Navigate to={PROVIDER_APP_PATHS.JOB_HISTORY} replace />;
  }

  const activeFilterLabel = getFilterLabel(filter);

  const handleOpenJob = (job) => {
    if (onOpenJob) {
      onOpenJob(job);
      return;
    }
    navigate(`/jobs/${job._id}`);
  };

  return (
    <div className={wrapClassName}>
      <BookingStatusFilterBar
        value={filter}
        counts={visibleStatusCounts}
        filters={ACTIVE_JOB_FILTERS}
        onChange={selectFilter}
        ariaLabel="Filter active jobs by status"
      />

      {error && !loading ? (
        <div className="pa-empty">
          <div style={{ marginBottom: 8 }}>{error}</div>
          <button
            type="button"
            className="pa-btn pa-btn--outline"
            onClick={() => setRetryCount((c) => c + 1)}
          >
            Retry
          </button>
        </div>
      ) : loading ? (
        <LoadingBoundary
          loading
          label="Loading active jobs"
          style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
        >
          <ProviderJobCard loading />
          <ProviderJobCard loading />
        </LoadingBoundary>
      ) : activeBookings.length === 0 ? (
        <div className="pa-empty">
          <div>
            {filter === 'all'
              ? 'No requested or active jobs right now.'
              : `No ${activeFilterLabel.toLowerCase()} jobs right now.`}
          </div>
          {filter !== 'all' && (
            <button
              type="button"
              className="pa-btn pa-btn--outline"
              style={{ marginTop: 10 }}
              onClick={() => selectFilter('all')}
            >
              Show all active jobs
            </button>
          )}
        </div>
      ) : filter === 'all' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          {requestedJobs.length > 0 && (
            <section aria-label="Requested jobs" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div className="pa-section-head">
                <h2 className="pa-section-title">Requested Jobs ({requestedJobs.length})</h2>
              </div>
              {requestedJobs.map((b) => (
                <IncomingRequestCard
                  key={b._id}
                  booking={b}
                  showBookingValue
                  disabled={!networkOnline || !isOnline || busyBookingId === b._id}
                  onAccept={onAcceptRequest}
                  onDecline={onDeclineRequest}
                  onExpire={handleCardExpire}
                  onOpen={handleOpenJob}
                />
              ))}
            </section>
          )}

          {confirmedActiveJobs.length > 0 && (
            <section aria-label="Confirmed and active jobs" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div className="pa-section-head">
                <h2 className="pa-section-title">Confirmed / Active Jobs ({confirmedActiveJobs.length})</h2>
              </div>
              {confirmedActiveJobs.map((b) => (
                <ProviderJobCard
                  key={b._id}
                  booking={b}
                  showBookingValue
                  onOpen={handleOpenJob}
                />
              ))}
            </section>
          )}
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {activeBookings.map((b) => {
            if (b.status === 'pending') {
              return (
                <IncomingRequestCard
                  key={b._id}
                  booking={b}
                  showBookingValue
                  disabled={!networkOnline || !isOnline || busyBookingId === b._id}
                  onAccept={onAcceptRequest}
                  onDecline={onDeclineRequest}
                  onExpire={handleCardExpire}
                  onOpen={handleOpenJob}
                />
              );
            }
            return (
              <ProviderJobCard
                key={b._id}
                booking={b}
                  showBookingValue
                onOpen={handleOpenJob}
              />
            );
          })}
        </div>
      )}
    </div>
  );
};

export default ProviderJobsPage;
