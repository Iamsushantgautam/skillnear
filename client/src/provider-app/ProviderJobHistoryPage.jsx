import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { History } from 'lucide-react';
import api from '../utils/api';
import ProviderJobCard from './ProviderJobCard';
import { LoadingBoundary } from '../components/ui/Skeleton';

const PAGE_LIMIT = 10;

const ProviderJobHistoryPage = ({ refreshVersion = 0, onOpenJob }) => {
  const navigate = useNavigate();
  const [jobs, setJobs] = useState([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');

  const fetchHistory = useCallback(async (targetPage = 1, { append = false } = {}) => {
    if (append) {
      setLoadingMore(true);
    } else {
      setLoading(true);
    }
    setError('');

    try {
      const { data } = await api.get(
        `/api/bookings/provider?scope=history&page=${targetPage}&limit=${PAGE_LIMIT}&withMeta=1`
      );
      const rawList = Array.isArray(data?.bookings) ? data.bookings : [];
      // Defense-in-depth: strictly display completed jobs only
      const completedOnly = rawList.filter((b) =>
        ['completed', 'delivered'].includes(String(b?.status || '').toLowerCase())
      );

      setJobs((prev) => {
        if (!append) return completedOnly;
        const seen = new Set(prev.map((item) => String(item._id)));
        return [...prev, ...completedOnly.filter((item) => !seen.has(String(item._id)))];
      });
      setPage(Number(data?.page || targetPage));
      setTotalPages(Math.max(1, Number(data?.totalPages || 1)));
      setTotal(Math.max(0, Number(data?.total ?? completedOnly.length)));
    } catch (err) {
      setError(err?.response?.data?.message || 'Unable to load job history right now.');
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }, []);

  useEffect(() => {
    fetchHistory(1, { append: false });
  }, [fetchHistory, refreshVersion]);

  const handleOpenJob = (job) => {
    if (onOpenJob) {
      onOpenJob(job);
      return;
    }
    navigate(`/jobs/${job._id}`, { state: { fromHistory: true } });
  };

  return (
    <div className="pa-main">
      <div className="pa-section-head">
        <h2 className="pa-section-title" style={{ fontSize: 18 }}>
          Job History{!loading && total > 0 ? ` (${total})` : ''}
        </h2>
      </div>

      {error && !loading && jobs.length === 0 ? (
        <div className="pa-empty">
          <div style={{ marginBottom: 10 }}>{error}</div>
          <button
            type="button"
            className="pa-btn pa-btn--outline"
            onClick={() => fetchHistory(1, { append: false })}
          >
            Retry
          </button>
        </div>
      ) : loading && jobs.length === 0 ? (
        <LoadingBoundary
          loading
          label="Loading job history"
          style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
        >
          <ProviderJobCard loading />
          <ProviderJobCard loading />
        </LoadingBoundary>
      ) : jobs.length === 0 ? (
        <div className="pa-empty" style={{ padding: '36px 20px' }}>
          <History size={26} style={{ marginBottom: 8, opacity: 0.45 }} aria-hidden="true" />
          <div style={{ fontWeight: 600, color: '#0f0f0f', marginBottom: 4 }}>
            No completed jobs yet
          </div>
          <div style={{ fontSize: 13 }}>
            Jobs you finish will move here automatically from active Jobs.
          </div>
        </div>
      ) : (
        <>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {jobs.map((job) => (
              <ProviderJobCard
                key={job._id}
                booking={job}
                showPaymentStatus
                onOpen={handleOpenJob}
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
              onClick={() => fetchHistory(page + 1, { append: true })}
            >
              {loadingMore ? 'Loading…' : 'Load more'}
            </button>
          )}
        </>
      )}
    </div>
  );
};

export default ProviderJobHistoryPage;
