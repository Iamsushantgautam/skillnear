import React, { useEffect, useState, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Trash2, Wallet } from 'lucide-react';
import api from '../../utils/api';
import { formatAdminApiError } from '../../utils/adminErrors';
import { formatDateTime } from '../../utils/istTime';
import { showToast } from '../../components/DialogProvider';
import PageHeader from '../../components/PageHeader';
import Button from '../../components/Button';
import StatusBadge from '../../components/StatusBadge';
import Modal from '../../components/Modal';
import { LoadingState, EmptyState, ErrorBanner } from '../../components/Feedback';
import { FieldError } from '../../components/FormField';
import { useFinanceMode } from '../../components/finance/FinanceContext';
import FinanceFilterBar from '../../components/finance/FinanceFilterBar';
import AdminDataTable, { AdminRowActions } from '../../components/AdminDataTable';
import DeleteTransactionModal from '../../components/finance/DeleteTransactionModal';
import { formatInr, formatShortId } from '../../components/finance/financeFormat';

const STATUS_TABS = [
  { key: 'all', label: 'All' },
  { key: 'pending', label: 'Pending' },
  { key: 'approved', label: 'Approved' },
  { key: 'processing', label: 'Processing' },
  { key: 'paid', label: 'Paid' },
  { key: 'rejected', label: 'Rejected' },
  { key: 'reversed', label: 'Reversed' },
];

const WithdrawalsPage = () => {
  const { mode } = useFinanceMode();
  const [searchParams] = useSearchParams();
  const [statusTab, setStatusTab] = useState(() =>
    String(searchParams.get('status') || 'all').toLowerCase()
  );
  const [search, setSearch] = useState('');
  const [withdrawals, setWithdrawals] = useState([]);
  const [counts, setCounts] = useState({ all: 0, pending: 0, approved: 0, processing: 0, paid: 0, rejected: 0, cancelled: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [payModal, setPayModal] = useState(null);
  const [payRef, setPayRef] = useState('');
  const [rejectModal, setRejectModal] = useState(null);
  const [rejectReason, setRejectReason] = useState('');
  const [modalError, setModalError] = useState('');
  const [saving, setSaving] = useState(false);
  const [deleteId, setDeleteId] = useState('');

  const loadWithdrawals = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const { data } = await api.get('/api/admin/withdrawals', {
        params: {
          mode,
          status: statusTab,
          search: search || undefined,
          envelope: 'true',
        },
      });
      setWithdrawals(Array.isArray(data?.withdrawals) ? data.withdrawals : []);
      if (data?.counts) setCounts(data.counts);
    } catch (err) {
      setError(formatAdminApiError(err, 'Could not load withdrawals.'));
    } finally {
      setLoading(false);
    }
  }, [mode, statusTab, search]);

  useEffect(() => {
    loadWithdrawals();
  }, [loadWithdrawals]);

  const updateStatus = async (id, status, extra = {}) => {
    setSaving(true);
    setError('');
    try {
      await api.put(`/api/admin/withdrawals/${id}`, { status, ...extra });
      showToast({ message: `Withdrawal marked ${status}.`, tone: 'success' });
      setPayModal(null);
      setRejectModal(null);
      setPayRef('');
      setRejectReason('');
      setModalError('');
      await loadWithdrawals();
    } catch (err) {
      const msg = formatAdminApiError(err, 'Could not update withdrawal status.');
      if (payModal || rejectModal) setModalError(msg);
      else setError(msg);
    } finally {
      setSaving(false);
    }
  };

  const getCount = (key) => {
    if (key === 'reversed') return counts.cancelled || 0;
    return counts[key] || 0;
  };

  return (
    <div className="page-stack">
      <PageHeader
        title="Withdrawals"
        description="Manage provider payout requests with atomic reservation, approval, payment reference recording, and rejection/cancellation reversal."
      />

      {error && <ErrorBanner message={error} onRetry={loadWithdrawals} />}

      <div className="tab-row" role="tablist" aria-label="Withdrawal statuses">
        {STATUS_TABS.map((t) => (
          <Button
            key={t.key}
            variant="tab"
            role="tab"
            aria-selected={statusTab === t.key}
            active={statusTab === t.key}
            count={getCount(t.key)}
            countAlert={t.key === 'pending' && getCount('pending') > 0}
            onClick={() => setStatusTab(t.key)}
          >
            {t.label}
          </Button>
        ))}
      </div>

      <section className="section-block">
        <FinanceFilterBar
          search={search}
          onSearchChange={setSearch}
          searchPlaceholder="Search provider, request ID, method, payout reference"
          hasActiveFilters={Boolean(search)}
          onClear={() => setSearch('')}
        />

        {loading ? (
          <LoadingState label="Loading withdrawals…" />
        ) : withdrawals.length === 0 ? (
          <EmptyState
            icon={<Wallet size={26} strokeWidth={1.5} />}
            title="No withdrawal requests"
            description="No requests match the selected status or search query."
          />
        ) : (
          <AdminDataTable label="Provider withdrawals">
              <thead>
                <tr>
                  <th>Provider</th>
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
                  const statusLabel = w.status === 'cancelled' ? 'Reversed' : undefined;
                  return (
                    <tr key={w._id}>
                      <td className="cell-primary">
                        <div className="entity-cell__text">
                          <span className="entity-cell__title">
                            {w.user?.fullName || w.user?.name || w.providerId?.fullName || w.providerId?.name || 'Provider'}
                          </span>
                          <span className="entity-cell__sub mono">
                            #{formatShortId(w._id)} · {w.user?.email || w.providerId?.email || '—'}
                          </span>
                        </div>
                      </td>
                      <td className="num is-right text-strong">{formatInr(paise)}</td>
                      <td>
                        <div>{w.method || w.payoutMethodReference || '—'}</div>
                        <span className="entity-cell__sub">{w.details || '—'}</span>
                      </td>
                      <td className="mono text-muted">
                        <div style={{ overflowWrap: 'anywhere' }}>{w.referenceId || w.transactionReference || '-'}</div>
                        {w.referenceId && w.transactionReference && <span className="entity-cell__sub">UTR: {w.transactionReference}</span>}
                        {w.rejectionReason && (
                          <span className="entity-cell__sub" style={{ fontFamily: 'inherit' }}>
                            {w.rejectionReason}
                          </span>
                        )}
                      </td>
                      <td className="num text-muted">{formatDateTime(w.processedAt || w.createdAt)}</td>
                      <td>
                        <StatusBadge status={w.status} label={statusLabel} />
                      </td>
                      <td className="is-right">
                        <AdminRowActions label="Withdrawal actions" items={[
                          ['pending','processing'].includes(w.status) && { label: 'Approve', onClick: () => updateStatus(w._id, 'approved') },
                          w.status === 'pending' && { label: 'Process', onClick: () => updateStatus(w._id, 'processing') },
                          ['approved','processing'].includes(w.status) && { label: 'Mark Paid', onClick: () => {
                            setPayModal(w); setPayRef(''); setModalError('');
                          }},
                          ['pending','approved','processing'].includes(w.status) && { label: 'Reject', danger: true, onClick: () => {
                            setRejectModal(w); setRejectReason(''); setModalError('');
                          }},
                          !w.isDeleted && !w.hiddenFromActive && { label: 'Delete / reverse withdrawal', icon: <Trash2 size={15} />, danger: true,
                            onClick: () => setDeleteId(w._id) },
                        ]} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
          </AdminDataTable>
        )}
      </section>

      {payModal && (
        <Modal title="Mark withdrawal paid" onClose={() => setPayModal(null)}>
          <form
            className="auth-form"
            onSubmit={(e) => {
              e.preventDefault();
              updateStatus(payModal._id, 'paid', { transactionReference: payRef.trim() });
            }}
          >
            <div className="form-field">
              <label htmlFor="wd-pay-ref" className="form-label">Payout / UTR reference (optional)</label>
              <input
                id="wd-pay-ref"
                type="text"
                className="input-field mono"
                placeholder="e.g. UTR123456789"
                value={payRef}
                onChange={(e) => setPayRef(e.target.value)}
              />
            </div>
            {modalError && <FieldError error={modalError} />}
            <div className="modal-actions">
              <Button variant="ghost" onClick={() => setPayModal(null)}>Cancel</Button>
              <Button type="submit" variant="primary" loading={saving}>Confirm Paid</Button>
            </div>
          </form>
        </Modal>
      )}

      {rejectModal && (
        <Modal title="Reject withdrawal" onClose={() => setRejectModal(null)}>
          <form
            className="auth-form"
            onSubmit={(e) => {
              e.preventDefault();
              updateStatus(rejectModal._id, 'rejected', {
                rejectionReason: rejectReason.trim() || 'Rejected by admin',
              });
            }}
          >
            <div className="form-field">
              <label htmlFor="wd-rej-reason" className="form-label">Rejection reason</label>
              <input
                id="wd-rej-reason"
                type="text"
                className="input-field"
                placeholder="Reserved balance returns automatically to provider"
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
              />
            </div>
            {modalError && <FieldError error={modalError} />}
            <div className="modal-actions">
              <Button variant="ghost" onClick={() => setRejectModal(null)}>Cancel</Button>
              <Button type="submit" variant="danger" loading={saving}>Reject &amp; Reverse</Button>
            </div>
          </form>
        </Modal>
      )}

      {deleteId && (
        <DeleteTransactionModal
          sourceType="WITHDRAWAL"
          transactionId={deleteId}
          onClose={() => setDeleteId('')}
          onDeleted={async () => {
            showToast({ message: 'Withdrawal updated and balances synchronized.', tone: 'success' });
            setDeleteId('');
            await loadWithdrawals();
          }}
        />
      )}
    </div>
  );
};

export default WithdrawalsPage;
