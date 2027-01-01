import React, { useState, useEffect, useCallback } from 'react';
import { RefreshCcw, ShoppingBag } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import api from '../utils/api';
import { formatAdminApiError } from '../utils/adminErrors';
import { formatDateTime } from '../utils/istTime';
import useAuthStore from '../store/useAuthStore';
import PageHeader from '../components/PageHeader';
import Button from '../components/Button';
import Avatar from '../components/Avatar';
import StatusBadge, { getBookingStatusBadge } from '../components/StatusBadge';
import { EmptyState, ErrorBanner } from '../components/Feedback';
import { LoadingBoundary, SkeletonMetricStrip, SkeletonTableRows } from '../components/Skeleton';

const Dashboard = () => {
  const { user } = useAuthStore();
  const navigate = useNavigate();
  const [analytics, setAnalytics] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const fetchAnalytics = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setError(null);
    try {
      const { data } = await api.get('/api/admin/analytics');
      setAnalytics(data);
    } catch (err) {
      setError(formatAdminApiError(err, 'Could not load platform analytics.'));
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    fetchAnalytics();
  }, [fetchAnalytics]);

  const recentBookings = analytics?.bookings?.recentBookings || [];
  const pendingProviders = analytics?.users?.pendingProviders || 0;
  const pendingServices = analytics?.services?.pendingServices || 0;
  const pendingTotal = pendingProviders + pendingServices;

  return (
    <div className="page-stack">
      <PageHeader
        title="Platform overview"
        description="Live operational totals pulled from the SkillNear database."
        actions={
          <Button
            variant="secondary"
            size="sm"
            loading={loading}
            onClick={fetchAnalytics}
            icon={<RefreshCcw size={15} strokeWidth={1.5} />}
          >
            Refresh
          </Button>
        }
      />

      {error && <ErrorBanner message={error} onRetry={fetchAnalytics} />}

      {loading && !analytics ? (
        <LoadingBoundary loading label="Loading platform totals…">
          <SkeletonMetricStrip
            labels={['Commission revenue', 'Total users', 'Active bookings', 'Pending approvals']}
          />
          <section className="section-block" style={{ marginTop: 18 }}>
            <div className="table-wrap">
              <table className="ledger-table">
                <thead>
                  <tr>
                    <th>Booking</th>
                    <th>Customer</th>
                    <th>Service</th>
                    <th>Status</th>
                    <th className="is-right">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  <SkeletonTableRows columns={5} rows={5} />
                </tbody>
              </table>
            </div>
          </section>
        </LoadingBoundary>
      ) : analytics ? (
        <>
          {analytics.integrity?.hasOrphans && (
            <div
              role="alert"
              style={{
                padding: '13px 16px',
                borderRadius: 14,
                border: '1px solid var(--color-rule)',
                background: 'var(--color-paper-2)',
                boxShadow: 'var(--shadow-card)',
                fontSize: 13.5,
                color: 'var(--color-ink)',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 12,
                flexWrap: 'wrap',
              }}
            >
              <span>
                <strong>Orphaned records detected:</strong> {analytics.integrity.orphans.ledgerEntries} ledger entries,{' '}
                {analytics.integrity.orphans.invoices} invoice(s), {analytics.integrity.orphans.messages} messages,{' '}
                {analytics.integrity.orphans.notifications} notifications reference missing bookings.
              </span>
              <Button variant="secondary" size="sm" onClick={() => navigate('/activity')}>
                Review bookings
              </Button>
            </div>
          )}

          <section className="metric-strip" aria-label="Primary platform figures">
            <div className="metric-item">
              <span className="metric-item__label">Commission revenue</span>
              <span className="metric-item__value metric-item__value--accent">
                ₹{Number(analytics.revenue || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}
              </span>
              <span className="metric-item__sub">
                {analytics.revenueSource === 'ledger' ? 'Immutable ledger' : '10% active completed'} · {analytics.bookings.totalBookings} active
                {analytics.bookings.archivedBookings > 0 ? `, ${analytics.bookings.archivedBookings} archived` : ''}
              </span>
            </div>

            <button
              type="button"
              className="metric-item metric-item--interactive"
              onClick={() => navigate('/users')}
            >
              <span className="metric-item__label">Total users</span>
              <span className="metric-item__value">
                {analytics.users.totalUsers.toLocaleString('en-IN')}
              </span>
              <span className="metric-item__sub">
                {analytics.users.customers} customers, {analytics.users.providers} providers
              </span>
            </button>

            <button
              type="button"
              className="metric-item metric-item--interactive"
              onClick={() => navigate('/services')}
            >
              <span className="metric-item__label">Live services</span>
              <span className="metric-item__value">
                {analytics.services.totalServices.toLocaleString('en-IN')}
              </span>
              <span className={`metric-item__sub${pendingServices > 0 ? ' metric-item__sub--alert' : ''}`}>
                {pendingServices} pending approval
              </span>
            </button>

            <button
              type="button"
              className="metric-item metric-item--interactive"
              onClick={() => navigate(pendingServices > pendingProviders ? '/services' : '/users')}
            >
              <span className="metric-item__label">Pending approvals</span>
              <span className={`metric-item__value${pendingTotal > 0 ? ' metric-item__value--warning' : ''}`}>
                {pendingTotal.toLocaleString('en-IN')}
              </span>
              <span className="metric-item__sub">
                {pendingProviders} providers, {pendingServices} listings
              </span>
            </button>
          </section>

          <section className="metric-strip metric-strip--3" aria-label="Account breakdown">
            <div className="metric-item">
              <span className="metric-item__label">Customers</span>
              <span className="metric-item__value">
                {analytics.users.customers.toLocaleString('en-IN')}
              </span>
            </div>
            <div className="metric-item">
              <span className="metric-item__label">Providers</span>
              <span className="metric-item__value">
                {analytics.users.providers.toLocaleString('en-IN')}
              </span>
            </div>
            <button
              type="button"
              className="metric-item metric-item--interactive"
              onClick={() => navigate('/users')}
            >
              <span className="metric-item__label">Awaiting provider review</span>
              <span className={`metric-item__value${pendingProviders > 0 ? ' metric-item__value--warning' : ''}`}>
                {pendingProviders.toLocaleString('en-IN')}
              </span>
            </button>
          </section>

          <section className="section-block" aria-labelledby="recent-bookings-heading">
            <div className="section-heading">
              <h2 id="recent-bookings-heading" className="section-heading__title">
                Recent bookings
              </h2>
              <div className="row-actions">
                <span className="section-heading__meta">
                  {analytics.bookings.totalBookings} total
                </span>
                <Button variant="ghost" size="sm" onClick={() => navigate('/activity')}>
                  View all
                </Button>
              </div>
            </div>

            {recentBookings.length === 0 ? (
              <EmptyState
                icon={<ShoppingBag size={28} strokeWidth={1.5} />}
                title="No bookings yet"
                description="Bookings created by customers will appear here."
              />
            ) : (
              <div className="table-wrap">
                <table className="ledger-table">
                  <thead>
                    <tr>
                      <th>Booking</th>
                      <th>Customer</th>
                      <th>Service</th>
                      <th>Amount</th>
                      <th>Date</th>
                      <th className="is-right">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {recentBookings.map((b) => (
                      <tr key={b._id}>
                        <td className="cell-primary mono text-muted">
                          #{b._id.toString().slice(-6).toUpperCase()}
                        </td>
                        <td data-label="Customer">
                          <div className="entity-cell">
                            <Avatar
                              src={b.customer?.avatar}
                              name={b.customer?.name || 'Customer'}
                              size={28}
                              radius="full"
                            />
                            <span className="text-strong">{b.customer?.name || 'Unknown'}</span>
                          </div>
                        </td>
                        <td data-label="Service">{b.service?.title || 'Unavailable'}</td>
                        <td data-label="Amount" className="num text-strong">
                          ₹{(b.totalPrice || 0).toLocaleString('en-IN')}
                        </td>
                        <td data-label="Date" className="num text-muted">
                          {formatDateTime(b.createdAt)}
                        </td>
                        <td data-label="Status" className="is-right">
                          <StatusBadge {...getBookingStatusBadge(b)} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      ) : null}
    </div>
  );
};

export default Dashboard;
