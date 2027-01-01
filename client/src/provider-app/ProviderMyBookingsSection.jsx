import React, { useCallback, useEffect, useState } from 'react';
import { ShoppingBag } from 'lucide-react';
import api from '../utils/api';
import { CUSTOMER_ROUTES } from '../utils/routes';
import BookedServiceCard from '../components/booking/BookedServiceCard';
import BookingStatusFilterBar from '../components/booking/BookingStatusFilterBar';
import { LoadingBoundary } from '../components/ui/Skeleton';

const PAGE_LIMIT = 10;

const ProviderMyBookingsSection = ({ currentUserId = '' }) => {
  const [filter, setFilter] = useState('all');
  const [bookings, setBookings] = useState([]);
  const [counts, setCounts] = useState(null);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');

  const loadBookings = useCallback(
    async (targetFilter, targetPage = 1, { append = false } = {}) => {
      if (append) {
        setLoadingMore(true);
      } else {
        setLoading(true);
      }
      setError('');

      try {
        const params = new URLSearchParams();
        params.set('withMeta', '1');
        params.set('page', String(targetPage));
        params.set('limit', String(PAGE_LIMIT));
        if (targetFilter && targetFilter !== 'all') {
          params.set('status', targetFilter);
        }
        const { data } = await api.get(`/api/bookings/mybookings?${params.toString()}`);
        const list = Array.isArray(data?.bookings) ? data.bookings : [];

        // Defense-in-depth: keep strictly personal customer bookings owned by the logged-in user
        const personalOnly = currentUserId
          ? list.filter((b) => {
              const ownerId = String(b?.user?._id || b?.user || '');
              return !ownerId || ownerId === String(currentUserId);
            })
          : list;

        setBookings((prev) => {
          if (!append) return personalOnly;
          const seen = new Set(prev.map((item) => String(item._id)));
          return [...prev, ...personalOnly.filter((item) => !seen.has(String(item._id)))];
        });
        setCounts(data?.counts || null);
        setPage(Number(data?.page || targetPage));
        setTotalPages(Math.max(1, Number(data?.totalPages || 1)));
      } catch (err) {
        setError(err?.response?.data?.message || 'Unable to load your bookings right now.');
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [currentUserId]
  );

  useEffect(() => {
    loadBookings(filter, 1, { append: false });
  }, [filter, loadBookings]);

  return (
    <section aria-label="My personal bookings" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div>
        <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: '#0f0f0f' }}>
          My Bookings
        </h2>
        <p style={{ margin: '4px 0 0', fontSize: 13, color: '#545454' }}>
          Services you personally booked as a customer.
        </p>
      </div>

      <BookingStatusFilterBar
        value={filter}
        counts={counts}
        onChange={setFilter}
        ariaLabel="Filter my bookings by status"
      />

      {error && !loading && bookings.length === 0 ? (
        <div className="pa-empty">
          <div style={{ marginBottom: 10 }}>{error}</div>
          <button
            type="button"
            className="pa-btn pa-btn--outline"
            onClick={() => loadBookings(filter, 1, { append: false })}
          >
            Retry
          </button>
        </div>
      ) : loading && bookings.length === 0 ? (
        <LoadingBoundary
          loading
          label="Loading personal bookings"
          style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
        >
          <BookedServiceCard loading />
          <BookedServiceCard loading />
        </LoadingBoundary>
      ) : bookings.length === 0 ? (
        <div className="pa-empty" style={{ padding: '36px 20px' }}>
          <ShoppingBag size={26} style={{ marginBottom: 8, opacity: 0.45 }} aria-hidden="true" />
          <div style={{ fontWeight: 600, color: '#0f0f0f', marginBottom: 4 }}>
            {filter === 'all' ? 'No personal bookings yet' : 'No bookings in this status'}
          </div>
          <div style={{ fontSize: 13, marginBottom: 14 }}>
            {filter === 'all'
              ? 'Bookings you place in the SkillNear Customer App will appear here.'
              : 'Try another filter or view all of your personal bookings.'}
          </div>
          {filter === 'all' ? (
            <a
              href={CUSTOMER_ROUTES.HOME}
              className="pa-btn pa-btn--outline"
              style={{ textDecoration: 'none', display: 'inline-flex' }}
            >
              Browse Services
            </a>
          ) : (
            <button
              type="button"
              className="pa-btn pa-btn--outline"
              onClick={() => setFilter('all')}
            >
              Show all bookings
            </button>
          )}
        </div>
      ) : (
        <>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {bookings.map((booking) => (
              <BookedServiceCard
                key={booking._id}
                booking={booking}
                mode="customer"
                onViewDetails={(item) =>
                  window.location.assign(CUSTOMER_ROUTES.BOOKING_DETAIL(item._id))
                }
                onViewInvoice={(id) =>
                  window.location.assign(CUSTOMER_ROUTES.INVOICE(id))
                }
              />
            ))}
          </div>

          {error && (
            <div className="pa-empty" style={{ padding: '12px 14px', fontSize: 13 }}>
              {error}
            </div>
          )}

          {page < totalPages && (
            <button
              type="button"
              className="pa-btn pa-btn--outline"
              disabled={loadingMore}
              onClick={() => loadBookings(filter, page + 1, { append: true })}
            >
              {loadingMore ? 'Loading…' : 'Load more'}
            </button>
          )}
        </>
      )}
    </section>
  );
};

export default ProviderMyBookingsSection;
