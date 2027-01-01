import React, { useEffect, useState, useMemo, useCallback } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import api from '../../utils/api';
import useAuthStore from '../../store/useAuthStore';
import { acquireSocket, releaseSocket } from '../../utils/socket';
import {
  BOOKING_STATUS_FILTERS,
  getFilterLabel,
  matchesBookingStatusFilter,
  resolveFilterKeyFromQuery,
} from '../../utils/bookingStatus';
import Button from '../ui/Button';
import FilterSheet, { FilterTriggerButton } from '../ui/FilterSheet';
import BookedServiceCard from './BookedServiceCard';
import RateServiceModal from './RateServiceModal';
import EmptyState from '../ui/EmptyState';
import ErrorState from '../ui/ErrorState';
import Dropdown from '../ui/Dropdown';
import { LoadingBoundary } from '../ui/Skeleton';
import '../../styles/Dashboard.css';
import '../../styles/MobileApp.css';
import '../../styles/ProviderMarketplace.css';

/**
 * Single unified Booking Orders view shared across:
 * - /bookings (bottom navigation & direct links)
 * - Dashboard Desktop "My Bookings" tab
 * - Dashboard Mobile "My Bookings" screen
 */
const UnifiedBookingsView = ({
  initialBookings = null,
  initialLoading = false,
  showPageHeader = true,
  filterOpen: externalFilterOpen,
  onFilterOpenChange,
  onActiveFilterCountChange,
  onCountsChange,
}) => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const userId = useAuthStore((s) => s.user?._id || '');

  const statusTab = resolveFilterKeyFromQuery(
    searchParams.get('status') || searchParams.get('filter'),
    'all'
  );
  const modeFilter = ['FIXED_PRICE', 'HOURLY_PROVIDER'].includes(searchParams.get('mode'))
    ? searchParams.get('mode')
    : 'ALL';

  const [bookings, setBookings] = useState(
    Array.isArray(initialBookings) ? initialBookings : []
  );
  const [retryCount, setRetryCount] = useState(0);
  const [loadedKey, setLoadedKey] = useState('');
  const [error, setError] = useState('');
  const [internalFilterOpen, setInternalFilterOpen] = useState(false);
  const [draftStatus, setDraftStatus] = useState(statusTab);
  const [draftMode, setDraftMode] = useState(modeFilter);
  const [ratingBooking, setRatingBooking] = useState(null);

  const isControlledFilter = typeof externalFilterOpen === 'boolean';
  const filterOpen = isControlledFilter ? externalFilterOpen : internalFilterOpen;
  const setFilterOpen = (next) => {
    if (onFilterOpenChange) onFilterOpenChange(next);
    else setInternalFilterOpen(next);
  };

  const updateUrlFilters = useCallback(
    (nextStatus, nextMode = modeFilter) => {
      const next = new URLSearchParams(searchParams);
      next.delete('filter');
      if (nextStatus && nextStatus !== 'all') next.set('status', nextStatus);
      else next.delete('status');
      if (nextMode && nextMode !== 'ALL') next.set('mode', nextMode);
      else next.delete('mode');
      setSearchParams(next, { replace: true });
    },
    [modeFilter, searchParams, setSearchParams]
  );

  const filterScope = `${statusTab}:${modeFilter}`;
  const reqKey = `${filterScope}:${retryCount}`;
  const isFilterSwitch = !loadedKey.startsWith(`${filterScope}:`);
  const loading = loadedKey !== reqKey && (initialLoading || isFilterSwitch || bookings.length === 0);
  const activeFilterCount = (statusTab !== 'all' ? 1 : 0) + (modeFilter !== 'ALL' ? 1 : 0);

  useEffect(() => {
    onActiveFilterCountChange?.(activeFilterCount);
  }, [activeFilterCount, onActiveFilterCountChange]);

  const openFilters = () => {
    setDraftStatus(statusTab);
    setDraftMode(modeFilter);
    setFilterOpen(true);
  };

  const closeFilters = () => {
    setDraftStatus(statusTab);
    setDraftMode(modeFilter);
    setFilterOpen(false);
  };

  const applyFilters = () => {
    updateUrlFilters(draftStatus, draftMode);
    setFilterOpen(false);
  };

  const resetFilters = () => {
    setDraftStatus('all');
    setDraftMode('ALL');
    updateUrlFilters('all', 'ALL');
    setFilterOpen(false);
  };

  const buildQueryString = useCallback(
    (status = statusTab, mode = modeFilter) => {
      const params = new URLSearchParams();
      params.set('withMeta', '1');
      if (status && status !== 'all') params.set('status', status);
      if (mode && mode !== 'ALL') params.set('mode', mode);
      return `?${params.toString()}`;
    },
    [statusTab, modeFilter]
  );

  useEffect(() => {
    const controller = new AbortController();
    api
      .get(`/api/bookings/mybookings${buildQueryString(statusTab, modeFilter)}`, {
        signal: controller.signal,
      })
      .then((res) => {
        if (controller.signal.aborted) return;
        const payload = res.data;
        if (Array.isArray(payload)) {
          setBookings(payload);
          onCountsChange?.(null);
        } else {
          setBookings(Array.isArray(payload?.bookings) ? payload.bookings : []);
          onCountsChange?.(payload?.counts || null);
        }
        setError('');
        setLoadedKey(reqKey);
      })
      .catch((err) => {
        if (controller.signal.aborted || err?.code === 'ERR_CANCELED') return;
        setError(err?.response?.data?.message || 'Unable to load bookings.');
        setLoadedKey(reqKey);
      });
    return () => controller.abort();
  }, [statusTab, modeFilter, reqKey, buildQueryString, onCountsChange]);

  // Real-time Socket.IO refresh across all booking orders surfaces
  useEffect(() => {
    if (!userId) return undefined;
    const socket = acquireSocket(userId);
    if (!socket) return undefined;
    let timer = null;

    const triggerRefresh = () => {
      if (timer) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        api
          .get(`/api/bookings/mybookings${buildQueryString(statusTab, modeFilter)}`)
          .then((res) => {
            const payload = res.data;
            if (Array.isArray(payload)) {
              setBookings(payload);
            } else {
              setBookings(Array.isArray(payload?.bookings) ? payload.bookings : []);
              if (payload?.counts) {
                onCountsChange?.(payload.counts);
              }
            }
          })
          .catch(() => {});
      }, 300);
    };

    socket.on('bookingUpdate', triggerRefresh);
    socket.on('bookingAccepted', triggerRefresh);
    socket.on('bookingCancelled', triggerRefresh);
    socket.on('bookingDeleted', triggerRefresh);
    socket.on('bookingArchived', triggerRefresh);

    return () => {
      if (timer) window.clearTimeout(timer);
      socket.off('bookingUpdate', triggerRefresh);
      socket.off('bookingAccepted', triggerRefresh);
      socket.off('bookingCancelled', triggerRefresh);
      socket.off('bookingDeleted', triggerRefresh);
      socket.off('bookingArchived', triggerRefresh);
      releaseSocket();
    };
  }, [userId, statusTab, modeFilter, buildQueryString, onCountsChange]);

  const filtered = useMemo(() => {
    return (bookings || [])
      .filter((b) => matchesBookingStatusFilter(b, statusTab))
      .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
  }, [bookings, statusTab]);

  const activeFilterLabel = getFilterLabel(statusTab);

  return (
    <div className="dash-stack">
      {showPageHeader && (
        <header className="dash-page-header" style={{ alignItems: 'center' }}>
          <div>
            <p className="dash-eyebrow">Account</p>
            <h1 className="dash-title">Service Booked</h1>
            <p className="dash-subtitle">
              Fixed-price service orders and hourly provider bookings in one place.
            </p>
          </div>
          <FilterTriggerButton
            activeCount={activeFilterCount}
            aria-expanded={filterOpen}
            onClick={openFilters}
          />
        </header>
      )}

      <FilterSheet
        isOpen={filterOpen}
        onClose={closeFilters}
        title="Filter bookings"
        activeCount={activeFilterCount}
        onReset={resetFilters}
        onApply={applyFilters}
        resetLabel="Reset"
        applyLabel="Apply filters"
      >
        <div className="sn-filter-field">
          <span className="sn-filter-label">Status</span>
          <div className="sn-filter-chips" role="group" aria-label="Booking status">
            {BOOKING_STATUS_FILTERS.map((t) => (
              <button
                key={t.key}
                type="button"
                aria-pressed={draftStatus === t.key}
                className={`sn-filter-chip${draftStatus === t.key ? ' is-active' : ''}`}
                onClick={() => setDraftStatus(t.key)}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        <div className="sn-filter-field">
          <label htmlFor="bk-mode" className="sn-filter-label">
            Booking mode
          </label>
          <Dropdown
            id="bk-mode"
            value={draftMode}
            onChange={(val) => setDraftMode(val)}
            options={[
              { value: 'ALL', label: 'All booking modes' },
              { value: 'FIXED_PRICE', label: 'Fixed-price services' },
              { value: 'HOURLY_PROVIDER', label: 'Hourly providers' },
            ]}
          />
        </div>
      </FilterSheet>

      {error && !loading ? (
        <ErrorState
          title="Could not load bookings"
          message={error}
          onRetry={() => setRetryCount((c) => c + 1)}
        />
      ) : loading ? (
        <LoadingBoundary loading label="Loading bookings" className="dash-booking-list">
          {[1, 2, 3].map((i) => (
            <BookedServiceCard key={i} loading />
          ))}
        </LoadingBoundary>
      ) : filtered.length === 0 ? (
        <EmptyState
          title={
            statusTab === 'all'
              ? 'No bookings found'
              : `No ${activeFilterLabel.toLowerCase()} bookings`
          }
          description={
            statusTab === 'all'
              ? 'Book a fixed-price service or choose an hourly professional.'
              : 'Try switching to another status filter to view your other bookings.'
          }
          action={
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
              {statusTab !== 'all' ? (
                <Button variant="primary" size="sm" onClick={() => updateUrlFilters('all', modeFilter)}>
                  Show all bookings
                </Button>
              ) : (
                <>
                  <Button variant="primary" size="sm" onClick={() => navigate('/')}>
                    Book a service
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => navigate('/providers')}>
                    Find a provider
                  </Button>
                </>
              )}
            </div>
          }
        />
      ) : (
        <div className="dash-booking-list">
          {filtered.map((b) => (
            <BookedServiceCard
              key={b._id}
              booking={b}
              mode="customer"
              onViewDetails={(booking) => navigate(`/bookings/${booking._id}`)}
              onViewInvoice={(id) => navigate(`/invoice/${id}`)}
              onRate={(booking) => setRatingBooking(booking)}
            />
          ))}
        </div>
      )}

      <RateServiceModal
        isOpen={Boolean(ratingBooking)}
        onClose={() => setRatingBooking(null)}
        booking={ratingBooking}
        onSubmitted={() => setRetryCount((c) => c + 1)}
      />
    </div>
  );
};

export default UnifiedBookingsView;
