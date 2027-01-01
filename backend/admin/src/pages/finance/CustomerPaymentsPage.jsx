import React, { useEffect, useState, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import api from '../../utils/api';
import { formatAdminApiError } from '../../utils/adminErrors';
import PageHeader from '../../components/PageHeader';
import Dropdown from '../../components/Dropdown';
import { LoadingState, ErrorBanner } from '../../components/Feedback';
import { useFinanceMode } from '../../components/finance/FinanceContext';
import FinanceSummaryGrid from '../../components/finance/FinanceSummaryGrid';
import FinanceFilterBar from '../../components/finance/FinanceFilterBar';
import CustomerPaymentsTable from '../../components/finance/CustomerPaymentsTable';
import { formatInr } from '../../components/finance/financeFormat';

const CustomerPaymentsPage = () => {
  const { mode } = useFinanceMode();
  const [searchParams] = useSearchParams();
  const [search, setSearch] = useState(() => searchParams.get('search') || '');
  const [method, setMethod] = useState(() => String(searchParams.get('method') || 'ALL').toUpperCase());
  const [status, setStatus] = useState(() => String(searchParams.get('status') || 'all').toLowerCase());
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  const [payments, setPayments] = useState([]);
  const [summary, setSummary] = useState(null);
  const [pagination, setPagination] = useState({ total: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadPayments = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const { data } = await api.get('/api/admin/billing/customer-payments', {
        params: {
          mode,
          search: search || undefined,
          paymentMethod: method !== 'ALL' ? method : undefined,
          status: status !== 'all' ? status : undefined,
          startDate: startDate || undefined,
          endDate: endDate || undefined,
          limit: 100,
        },
      });
      setPayments(Array.isArray(data.payments) ? data.payments : []);
      setSummary(data.summary || null);
      setPagination(data.pagination || { total: 0 });
    } catch (err) {
      setError(formatAdminApiError(err, 'Could not load customer payments.'));
    } finally {
      setLoading(false);
    }
  }, [mode, search, method, status, startDate, endDate]);

  useEffect(() => {
    loadPayments();
  }, [loadPayments]);

  const hasFilters = Boolean(search || method !== 'ALL' || status !== 'all' || startDate || endDate);

  return (
    <div className="page-stack">
      <PageHeader
        title="Customer Payments"
        description="Single authoritative booking payment list. Expand any row for breakdown, linked invoice, refund history, and actions."
      />

      {error && <ErrorBanner message={error} onRetry={loadPayments} />}

      {summary && (
        <>
          {(summary.pendingVerificationCount || 0) > 0 && status !== 'pending_verification' && (
            <div className="fin-anomaly is-warning" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
              <span>
                <strong>{summary.pendingVerificationCount} UPI payment{summary.pendingVerificationCount === 1 ? '' : 's'}</strong>{' '}
                ({formatInr(summary.pendingVerificationPaise)}) submitted a UTR and await manual bank verification.
              </span>
              <button
                type="button"
                className="fin-inline-link"
                style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontWeight: 700 }}
                onClick={() => setStatus('pending_verification')}
              >
                Show pending verifications →
              </button>
            </div>
          )}
          <FinanceSummaryGrid
            columns={4}
            label="Customer payment totals"
            items={[
              {
                key: 'pending-verification',
                label: 'Awaiting UTR Review',
                value: String(summary.pendingVerificationCount || 0),
                sub: formatInr(summary.pendingVerificationPaise || 0),
                tone: (summary.pendingVerificationCount || 0) > 0 ? 'warning' : undefined,
                onClick: () => setStatus((prev) => (prev === 'pending_verification' ? 'all' : 'pending_verification')),
              },
              {
                key: 'paid',
                label: 'Paid Volume',
                value: formatInr(summary.paidVolumePaise),
                sub: `Cash ${formatInr(summary.cashPaidPaise)} · Online ${formatInr(summary.onlinePaidPaise)}`,
                tone: 'success',
              },
              {
                key: 'pending',
                label: 'Pending Volume',
                value: formatInr(summary.pendingVolumePaise),
                sub: 'Unpaid / awaiting verification',
                tone: summary.pendingVolumePaise > 0 ? 'warning' : undefined,
              },
              {
                key: 'refunded',
                label: 'Refunded',
                value: formatInr(summary.refundedVolumePaise),
                sub: `Matching: ${pagination.total || summary.totalCount || 0}`,
              },
            ]}
          />
        </>
      )}

      <section className="section-block">
        <FinanceFilterBar
          compactFilters
          search={search}
          onSearchChange={setSearch}
          searchPlaceholder="Search booking ID, customer, provider, invoice, ref"
          startDate={startDate}
          onStartDateChange={setStartDate}
          endDate={endDate}
          onEndDateChange={setEndDate}
          hasActiveFilters={hasFilters}
          onClear={() => {
            setSearch('');
            setMethod('ALL');
            setStatus('all');
            setStartDate('');
            setEndDate('');
          }}
          filters={
            <>
              <Dropdown
                value={method}
                onChange={setMethod}
                options={[
                  { value: 'ALL', label: 'All methods' },
                  { value: 'CASH', label: 'Cash' },
                  { value: 'ONLINE', label: 'Online' },
                  { value: 'PENDING', label: 'Unselected' },
                ]}
              />
              <Dropdown
                value={status}
                onChange={setStatus}
                options={[
                  { value: 'all', label: 'All statuses' },
                  { value: 'pending_verification', label: 'Pending Verification (UTR)' },
                  { value: 'paid', label: 'Paid' },
                  { value: 'pending', label: 'Pending' },
                  { value: 'failed', label: 'Failed' },
                  { value: 'refunded', label: 'Refunded' },
                ]}
              />
            </>
          }
        />

        {loading ? (
          <LoadingState label="Loading customer payments…" />
        ) : (
          <CustomerPaymentsTable payments={payments} onRefresh={loadPayments} />
        )}
      </section>
    </div>
  );
};

export default CustomerPaymentsPage;
