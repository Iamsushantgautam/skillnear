import React, { useState, useEffect, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { ArrowLeft, RefreshCcw, Trash2, Wallet } from 'lucide-react';
import api from '../utils/api';
import { formatAdminApiError } from '../utils/adminErrors';
import { formatDateTime } from '../utils/istTime';
import { showToast } from '../components/DialogProvider';
import PageHeader from '../components/PageHeader';
import Button from '../components/Button';
import Dropdown from '../components/Dropdown';
import StatusBadge from '../components/StatusBadge';
import { LoadingState, EmptyState, ErrorBanner } from '../components/Feedback';
import FinanceSummaryGrid from '../components/finance/FinanceSummaryGrid';
import FinanceFilterBar from '../components/finance/FinanceFilterBar';
import { useConfiguredFinanceMode } from '../components/finance/FinanceContext';
import CustomerPaymentsTable from '../components/finance/CustomerPaymentsTable';
import DeleteTransactionModal from '../components/finance/DeleteTransactionModal';
import { formatInr, formatShortId } from '../components/finance/financeFormat';

const UserTransactions = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const [userName, setUserName] = useState('');
  const { mode, error: gatewayError, retry: retryGateway } = useConfiguredFinanceMode();
  const [tab, setTab] = useState('payments');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');

  const [payments, setPayments] = useState([]);
  const [summary, setSummary] = useState(null);
  const [withdrawals, setWithdrawals] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [deleteWdId, setDeleteWdId] = useState('');

  const loadData = useCallback(async () => {
    if (!mode) return;
    setLoading(true);
    setError('');
    try {
      const [userRes, payRes, wdRes] = await Promise.all([
        api.get(`/api/admin/users/${id}/full-details`).catch(() => ({ data: null })),
        api.get('/api/admin/billing/customer-payments', {
          params: {
            userId: id,
            mode,
            status: statusFilter !== 'all' ? statusFilter : undefined,
            search: search || undefined,
            limit: 100,
          },
        }),
        api.get('/api/admin/withdrawals', {
          params: { userId: id, mode, search: search || undefined, envelope: 'true' },
        }),
      ]);
      if (userRes?.data?.user) {
        setUserName(userRes.data.user.fullName || userRes.data.user.name || '');
      }
      setPayments(Array.isArray(payRes.data?.payments) ? payRes.data.payments : []);
      setSummary(payRes.data?.summary || null);
      setWithdrawals(Array.isArray(wdRes.data?.withdrawals) ? wdRes.data.withdrawals : []);
    } catch (err) {
      setError(formatAdminApiError(err, 'Could not load payment history.'));
    } finally {
      setLoading(false);
    }
  }, [id, mode, statusFilter, search]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const totalWithdrawnPaise = withdrawals
    .filter((w) => w.status === 'paid' || w.status === 'successful')
    .reduce(
      (acc, w) =>
        acc +
        (Number.isFinite(w.amountPaise) && w.amountPaise > 0
          ? w.amountPaise
          : Math.round(Number(w.amount || 0) * 100)),
      0
    );

  return (
    <div className="page-stack">
      <PageHeader
        title="Payment History"
        description={
          userName
            ? `Canonical booking payment & withdrawal records for ${userName}.`
            : 'Canonical booking payment & withdrawal records for this account.'
        }
        back={
          <Button
            variant="ghost"
            size="sm"
            onClick={() => navigate(`/users/${id}`)}
            icon={<ArrowLeft size={16} strokeWidth={1.5} />}
          >
            Back to profile
          </Button>
        }
        actions={
          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            <Button
              variant="secondary"
              size="sm"
              loading={loading}
              onClick={loadData}
              icon={<RefreshCcw size={15} strokeWidth={1.5} />}
            >
              Sync
            </Button>
          </div>
        }
      />

      {gatewayError && <ErrorBanner message={gatewayError} onRetry={retryGateway} />}
      {error && <ErrorBanner message={error} onRetry={loadData} />}

      {summary && (
        <FinanceSummaryGrid
          columns={3}
          label="Account payment totals"
          items={[
            {
              key: 'paid',
              label: 'Total Paid',
              value: formatInr(summary.paidVolumePaise),
              sub: `Cash ${formatInr(summary.cashPaidPaise)} · Online ${formatInr(summary.onlinePaidPaise)}`,
              tone: 'success',
            },
            {
              key: 'pending',
              label: 'Pending',
              value: formatInr(summary.pendingVolumePaise),
              sub: 'Unpaid / open bookings',
              tone: summary.pendingVolumePaise > 0 ? 'warning' : undefined,
            },
            {
              key: 'withdrawn',
              label: 'Withdrawn Paid',
              value: formatInr(totalWithdrawnPaise),
              sub: `${withdrawals.length} withdrawal request${withdrawals.length === 1 ? '' : 's'}`,
            },
          ]}
        />
      )}

      <div className="tab-row" role="tablist" aria-label="Account finance tabs">
        <Button
          variant="tab"
          role="tab"
          aria-selected={tab === 'payments'}
          active={tab === 'payments'}
          count={payments.length}
          onClick={() => setTab('payments')}
        >
          Customer Payments
        </Button>
        <Button
          variant="tab"
          role="tab"
          aria-selected={tab === 'withdrawals'}
          active={tab === 'withdrawals'}
          count={withdrawals.length}
          onClick={() => setTab('withdrawals')}
        >
          Withdrawals
        </Button>
      </div>

      <section className="section-block">
        <FinanceFilterBar
          search={search}
          onSearchChange={setSearch}
          searchPlaceholder="Search booking ID, invoice, reference, method"
          hasActiveFilters={Boolean(search || statusFilter !== 'all')}
          onClear={() => {
            setSearch('');
            setStatusFilter('all');
          }}
          filters={
            tab === 'payments' ? (
              <Dropdown
                value={statusFilter}
                onChange={setStatusFilter}
                options={[
                  { value: 'all', label: 'All statuses' },
                  { value: 'paid', label: 'Paid' },
                  { value: 'pending', label: 'Pending' },
                  { value: 'failed', label: 'Failed' },
                  { value: 'refunded', label: 'Refunded' },
                ]}
              />
            ) : null
          }
        />

        {loading ? (
          <LoadingState label="Loading payment history…" />
        ) : tab === 'payments' ? (
          <CustomerPaymentsTable payments={payments} onRefresh={loadData} compact />
        ) : withdrawals.length === 0 ? (
          <EmptyState
            icon={<Wallet size={26} strokeWidth={1.5} />}
            title="No withdrawals"
            description="No withdrawal requests recorded for this user in the selected environment."
          />
        ) : (
          <div className="table-wrap">
            <table className="ledger-table">
              <thead>
                <tr>
                  <th>Request ID</th>
                  <th className="is-right">Amount</th>
                  <th>Method / Details</th>
                  <th>Reference</th>
                  <th>Date</th>
                  <th>Status</th>
                  <th className="is-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {withdrawals.map((w) => {
                  const paise =
                    Number.isFinite(w.amountPaise) && w.amountPaise > 0
                      ? w.amountPaise
                      : Math.round(Number(w.amount || 0) * 100);
                  return (
                    <tr key={w._id}>
                      <td className="mono">#{formatShortId(w._id)}</td>
                      <td className="num is-right text-strong">{formatInr(paise)}</td>
                      <td>
                        <div>{w.method || '—'}</div>
                        <span className="entity-cell__sub">{w.details || '—'}</span>
                      </td>
                      <td className="mono text-muted">{w.transactionReference || '—'}</td>
                      <td className="num text-muted">{formatDateTime(w.createdAt)}</td>
                      <td>
                        <StatusBadge
                          status={w.status}
                          label={w.status === 'cancelled' ? 'Reversed' : undefined}
                        />
                      </td>
                      <td className="is-right">
                        <Button
                          variant="icon"
                          className="sn-btn--icon-danger"
                          title="Remove / reverse withdrawal"
                          icon={<Trash2 size={15} />}
                          onClick={() => setDeleteWdId(w._id)}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {deleteWdId && (
        <DeleteTransactionModal
          sourceType="WITHDRAWAL"
          transactionId={deleteWdId}
          onClose={() => setDeleteWdId('')}
          onDeleted={async () => {
            showToast({ message: 'Withdrawal updated and balances synchronized.', tone: 'success' });
            setDeleteWdId('');
            await loadData();
          }}
        />
      )}
    </div>
  );
};

export default UserTransactions;

