import React, { useEffect, useState, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Bell, CheckCircle2, Download, Eye, Sliders, Trash2, XCircle } from 'lucide-react';
import api from '../../utils/api';
import { formatAdminApiError } from '../../utils/adminErrors';
import { formatDateTime } from '../../utils/istTime';
import { showToast } from '../../components/DialogProvider';
import PageHeader from '../../components/PageHeader';
import Button from '../../components/Button';
import Dropdown from '../../components/Dropdown';
import StatusBadge from '../../components/StatusBadge';
import Modal from '../../components/Modal';
import { LoadingState, EmptyState, ErrorBanner } from '../../components/Feedback';
import { FieldError, clearFieldError, extractApiFieldErrors, focusFirstInvalidField } from '../../components/FormField';
import { useFinanceMode } from '../../components/finance/FinanceContext';
import FinanceFilterBar from '../../components/finance/FinanceFilterBar';
import AdminDataTable, { AdminRowActions } from '../../components/AdminDataTable';
import ProviderStatementDrawer from '../../components/finance/ProviderStatementDrawer';
import DeleteTransactionModal from '../../components/finance/DeleteTransactionModal';
import { formatInr, formatShortId } from '../../components/finance/financeFormat';

const ProviderSettlementsPage = () => {
  const { mode } = useFinanceMode();
  const [searchParams, setSearchParams] = useSearchParams();
  const [activeSubTab, setActiveSubTab] = useState(() =>
    searchParams.get('tab') === 'orders' ? 'orders' : 'balances'
  );
  const [search, setSearch] = useState('');
  const [methodFilter, setMethodFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState(() =>
    searchParams.get('tab') === 'orders'
      ? 'ALL'
      : String(searchParams.get('status') || 'ALL').toUpperCase()
  );
  const [orderStatusFilter, setOrderStatusFilter] = useState(() =>
    searchParams.get('tab') === 'orders'
      ? String(searchParams.get('status') || 'ALL').toUpperCase()
      : 'ALL'
  );
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  const [rows, setRows] = useState([]);
  const [overview, setOverview] = useState(null);
  const [pagination, setPagination] = useState({ total: 0 });
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Statement drawer & row actions
  const [statement, setStatement] = useState(null);
  const [statementLoading, setStatementLoading] = useState(false);
  const [statementOpen, setStatementOpen] = useState(false);

  const [adjustTarget, setAdjustTarget] = useState(null);
  const [adjustForm, setAdjustForm] = useState({
    bucket: 'COMPANY_DUES',
    direction: 'CREDIT',
    amountInr: '',
    reason: '',
  });
  const [adjustErrors, setAdjustErrors] = useState({});

  const [reconcileOrder, setReconcileOrder] = useState(null);
  const [reconcileRef, setReconcileRef] = useState('');
  const [reconcileBankConfirmed, setReconcileBankConfirmed] = useState(false);
  const [reconcileError, setReconcileError] = useState('');
  const [rejectOrder, setRejectOrder] = useState(null);
  const [rejectOrderReason, setRejectOrderReason] = useState('');
  const [rejectOrderError, setRejectOrderError] = useState('');
  const [deleteTarget, setDeleteTarget] = useState(null); // { sourceType, id }

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [provRes, stlRes] = await Promise.all([
        api.get('/api/admin/billing/providers', {
          params: {
            mode,
            search: search || undefined,
            paymentMethod: methodFilter !== 'ALL' ? methodFilter : undefined,
            status: statusFilter !== 'ALL' ? statusFilter : undefined,
            startDate: startDate || undefined,
            endDate: endDate || undefined,
            limit: 100,
          },
        }),
        api.get('/api/admin/billing/settlements', {
          params: {
            mode,
            status: orderStatusFilter !== 'ALL' ? orderStatusFilter : undefined,
            limit: 100,
          },
        }),
      ]);
      setRows(provRes.data.providers || []);
      setOverview(provRes.data.overview || null);
      setPagination(provRes.data.pagination || { total: 0 });
      setOrders(stlRes.data.settlements || []);
    } catch (err) {
      setError(formatAdminApiError(err, 'Could not load provider settlements.'));
    } finally {
      setLoading(false);
    }
  }, [mode, search, methodFilter, statusFilter, orderStatusFilter, startDate, endDate]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const openStatement = useCallback(
    async (providerId) => {
      if (!providerId) return;
      setStatementOpen(true);
      setStatementLoading(true);
      setStatement(null);
      try {
        const { data } = await api.get(`/api/admin/billing/providers/${providerId}/statement`, {
          params: {
            mode,
            startDate: startDate || undefined,
            endDate: endDate || undefined,
            paymentMethod: methodFilter !== 'ALL' ? methodFilter : undefined,
          },
        });
        setStatement(data);
      } catch (err) {
        setStatementOpen(false);
        setError(formatAdminApiError(err, 'Could not load provider statement.'));
      } finally {
        setStatementLoading(false);
      }
    },
    [mode, startDate, endDate, methodFilter]
  );

  useEffect(() => {
    const pid = searchParams.get('providerId');
    if (pid) {
      openStatement(pid);
      const next = new URLSearchParams(searchParams);
      next.delete('providerId');
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, setSearchParams, openStatement]);

  const handleExportCsv = async (providerId) => {
    try {
      const res = await api.get(`/api/admin/billing/providers/${providerId}/export`, {
        params: { mode },
        responseType: 'blob',
      });
      const url = URL.createObjectURL(res.data);
      const a = document.createElement('a');
      a.href = url;
      a.download = `provider-ledger-${mode.toLowerCase()}-${providerId}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(formatAdminApiError(err, 'Could not export CSV ledger.'));
    }
  };

  const handleRemind = async (providerId) => {
    try {
      await api.post(`/api/admin/billing/providers/${providerId}/remind`, {});
      showToast({ message: 'Settlement reminder sent.', tone: 'success' });
    } catch (err) {
      setError(formatAdminApiError(err, 'Failed to send reminder.'));
    }
  };

  const handleAdjustmentSubmit = async (e) => {
    e.preventDefault();
    if (!adjustTarget) return;
    const errs = {};
    const amt = Number(adjustForm.amountInr);
    if (!Number.isFinite(amt) || amt <= 0) errs.amountInr = 'Enter an amount greater than ₹0.';
    if (adjustForm.reason.trim().length < 5) errs.reason = 'Provide a clear reason (min 5 characters).';
    if (Object.keys(errs).length > 0) {
      setAdjustErrors(errs);
      focusFirstInvalidField(errs, { amountInr: 'ps-adj-amt', reason: 'ps-adj-reason' });
      return;
    }
    try {
      await api.post(`/api/admin/billing/providers/${adjustTarget.provider._id}/adjust`, {
        bucket: adjustForm.bucket,
        direction: adjustForm.direction,
        amountInr: amt,
        reason: adjustForm.reason.trim(),
      });
      showToast({ message: 'Audited ledger adjustment recorded.', tone: 'success' });
      setAdjustTarget(null);
      setAdjustForm({ bucket: 'COMPANY_DUES', direction: 'CREDIT', amountInr: '', reason: '' });
      setAdjustErrors({});
      await loadData();
      if (statementOpen && statement?.provider?._id === adjustTarget.provider._id) {
        await openStatement(adjustTarget.provider._id);
      }
    } catch (err) {
      const mapped = extractApiFieldErrors(err, { fallbackMessage: 'Adjustment failed.' });
      setAdjustErrors(mapped.fieldErrors);
      if (mapped.formError) setError(mapped.formError);
    }
  };

  const handleReconcileOrder = async (e) => {
    e.preventDefault();
    if (!reconcileOrder) return;
    const effectiveUtr = (reconcileRef || reconcileOrder.utrNumber || '').trim().toUpperCase();
    if (!effectiveUtr) {
      setReconcileError('Enter the verified bank UTR reference ID.');
      return;
    }
    if (!reconcileBankConfirmed) {
      setReconcileError('Confirm that you checked the actual bank credit and exact amount.');
      return;
    }
    try {
      await api.post(`/api/admin/billing/settlements/${reconcileOrder._id}/verify-utr`, {
        bankReceiptConfirmed: true,
        utrNumber: effectiveUtr,
        verifiedAmountPaise: reconcileOrder.amountPaise,
      });
      showToast({ message: 'Settlement verified and ledger updated.', tone: 'success' });
      setReconcileOrder(null);
      setReconcileRef('');
      setReconcileBankConfirmed(false);
      setReconcileError('');
      await loadData();
    } catch (err) {
      setReconcileError(formatAdminApiError(err, 'Verification failed.'));
    }
  };

  const handleRejectSettlementUtr = async (e) => {
    e.preventDefault();
    if (!rejectOrder) return;
    if (rejectOrderReason.trim().length < 5) {
      setRejectOrderError('Provide a rejection reason (min 5 characters).');
      return;
    }
    try {
      await api.post(`/api/admin/billing/settlements/${rejectOrder._id}/reject-utr`, {
        reason: rejectOrderReason.trim(),
      });
      showToast({ message: 'Settlement UTR rejected. Provider can resubmit.', tone: 'success' });
      setRejectOrder(null);
      setRejectOrderReason('');
      setRejectOrderError('');
      await loadData();
    } catch (err) {
      setRejectOrderError(formatAdminApiError(err, 'Rejection failed.'));
    }
  };

  const filteredOrders = orders.filter((o) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return [
      o.settlementNumber,
      o.providerId?.fullName,
      o.providerId?.name,
      o.providerId?.email,
      o.gatewayPaymentId,
      o.utrNumber,
      o.gatewayOrderId,
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase()
      .includes(q);
  });

  const hasFilters = Boolean(
    search ||
      methodFilter !== 'ALL' ||
      statusFilter !== 'ALL' ||
      orderStatusFilter !== 'ALL' ||
      startDate ||
      endDate
  );

  return (
    <div className="page-stack">
      <PageHeader
        title="Provider Settlements"
        description="Per-provider balances reconciled with Finance Overview, plus dedicated settlement payment orders."
      />

      {error && <ErrorBanner message={error} onRetry={loadData} />}

      <div className="tab-row" role="tablist" aria-label="Settlement views">
        <Button
          variant="tab"
          role="tab"
          aria-selected={activeSubTab === 'balances'}
          active={activeSubTab === 'balances'}
          count={pagination.total}
          onClick={() => setActiveSubTab('balances')}
        >
          Provider Balances
        </Button>
        <Button
          variant="tab"
          role="tab"
          aria-selected={activeSubTab === 'orders'}
          active={activeSubTab === 'orders'}
          count={orders.length}
          onClick={() => setActiveSubTab('orders')}
        >
          Settlement Orders
        </Button>
      </div>

      <section className="section-block">
        <FinanceFilterBar
          compactFilters
          search={search}
          onSearchChange={setSearch}
          searchPlaceholder={
            activeSubTab === 'balances'
              ? 'Search provider name, ID, email, phone'
              : 'Search settlement #, provider, payment ref'
          }
          startDate={activeSubTab === 'balances' ? startDate : undefined}
          onStartDateChange={activeSubTab === 'balances' ? setStartDate : undefined}
          endDate={activeSubTab === 'balances' ? endDate : undefined}
          onEndDateChange={activeSubTab === 'balances' ? setEndDate : undefined}
          hasActiveFilters={hasFilters}
          onClear={() => {
            setSearch('');
            setMethodFilter('ALL');
            setStatusFilter('ALL');
            setOrderStatusFilter('ALL');
            setStartDate('');
            setEndDate('');
          }}
          filters={
            activeSubTab === 'balances' ? (
              <>
                <Dropdown
                  value={methodFilter}
                  onChange={setMethodFilter}
                  options={[
                    { value: 'ALL', label: 'All methods' },
                    { value: 'CASH', label: 'Cash' },
                    { value: 'ONLINE', label: 'Online' },
                  ]}
                />
                <Dropdown
                  value={statusFilter}
                  onChange={setStatusFilter}
                  options={[
                    { value: 'ALL', label: 'All statuses' },
                    { value: 'OWING', label: 'Has dues' },
                    { value: 'CLEAR', label: 'Settled' },
                    { value: 'HAS_PAYOUT', label: 'Has payout' },
                    { value: 'PENDING_WITHDRAWAL', label: 'Pending withdrawal' },
                    { value: 'RESTRICTED', label: 'Paused' },
                    { value: 'ANOMALY', label: 'Needs review' },
                  ]}
                />
              </>
            ) : (
              <Dropdown
                value={orderStatusFilter}
                onChange={setOrderStatusFilter}
                options={[
                  { value: 'ALL', label: 'All order statuses' },
                  { value: 'PENDING_VERIFICATION', label: 'Pending Verification (UTR)' },
                  { value: 'CREATED', label: 'Created' },
                  { value: 'PENDING', label: 'Pending' },
                  { value: 'PAID', label: 'Paid' },
                  { value: 'FAILED', label: 'Failed' },
                  { value: 'CANCELLED', label: 'Cancelled' },
                  { value: 'EXPIRED', label: 'Expired' },
                ]}
              />
            )
          }
        />

        {loading ? (
          <LoadingState label="Loading settlements…" />
        ) : activeSubTab === 'balances' ? (
          rows.length === 0 ? (
            <EmptyState
              title="No matching providers"
              description="Adjust your search or filter selections."
            />
          ) : (
            <AdminDataTable label="Provider balances">
                <thead>
                  <tr>
                    <th>Provider</th>
                    <th className="is-right">Cash</th>
                    <th className="is-right">Online</th>
                    <th className="is-right">Total</th>
                    <th className="is-right">Net Earned</th>
                    <th className="is-right">Charges</th>
                    <th className="is-right">Paid to SkillNear</th>
                    <th className="is-right">Dues</th>
                    <th className="is-right">Available Payout</th>
                    <th>Status</th>
                    <th className="is-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr
                      key={row.provider._id}
                      className="fin-expand-row"
                      onClick={() => openStatement(row.provider._id)}
                    >
                      <td className="cell-primary">
                        <div className="entity-cell__text">
                          <span className="entity-cell__title">{row.provider.name}</span>
                          <span className="entity-cell__sub mono">
                            {formatShortId(row.provider._id)} · {row.provider.email || row.provider.phone}
                          </span>
                          {row.excessSettlementCreditsPaise > 0 && (
                            <span className="entity-cell__sub" style={{ color: '#92400e', fontWeight: 600 }}>
                              Excess credits: {formatInr(row.excessSettlementCreditsPaise)}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="num is-right">{formatInr(row.cashCollectedPaise)}</td>
                      <td className="num is-right">{formatInr(row.onlineCollectedPaise)}</td>
                      <td className="num is-right text-strong">{formatInr(row.totalCollectedPaise)}</td>
                      <td className="num is-right">{formatInr(row.netEarningsPaise)}</td>
                      <td className="num is-right">{formatInr(row.companyChargesEarnedPaise)}</td>
                      <td className="num is-right">{formatInr(row.companyAmountReceivedPaise)}</td>
                      <td className="num is-right text-strong">{formatInr(row.outstandingDuePaise)}</td>
                      <td className="num is-right">{formatInr(row.availableOnlineWithdrawalPaise)}</td>
                      <td>
                        <StatusBadge
                          status={row.restriction.isBlocked ? 'rejected' : row.restriction.isWarning ? 'pending' : 'paid'}
                          label={row.restriction.isBlocked ? 'PAUSED' : row.restriction.isWarning ? 'WARNING' : 'ACTIVE'}
                        />
                      </td>
                      <td className="is-right" onClick={(e) => e.stopPropagation()}>
                        <AdminRowActions label="Provider actions" items={[
                          { label: 'View statement', icon: <Eye size={15} />, onClick: () => openStatement(row.provider._id) },
                          { label: 'Adjust ledger', icon: <Sliders size={15} />, onClick: () => setAdjustTarget(row) },
                          row.outstandingDuePaise > 0 && { label: 'Send settlement reminder', icon: <Bell size={15} />, onClick: () => handleRemind(row.provider._id) },
                          { label: 'Export CSV ledger', icon: <Download size={15} />, onClick: () => handleExportCsv(row.provider._id) },
                        ]} />
                      </td>
                    </tr>
                  ))}
                </tbody>
                {overview && rows.length === overview.providerCount && (
                  <tfoot>
                    <tr style={{ fontWeight: 700, background: '#f8fafc' }}>
                      <td>Total ({overview.providerCount})</td>
                      <td className="num is-right">{formatInr(overview.totalCashCollectedPaise)}</td>
                      <td className="num is-right">{formatInr(overview.totalOnlineCollectedPaise)}</td>
                      <td className="num is-right">{formatInr(overview.totalCollectionPaise)}</td>
                      <td className="num is-right">{formatInr(overview.totalProviderNetEarningsPaise)}</td>
                      <td className="num is-right">{formatInr(overview.totalCompanyEarningsPaise)}</td>
                      <td className="num is-right">{formatInr(overview.companyAmountReceivedPaise)}</td>
                      <td className="num is-right">{formatInr(overview.totalOutstandingDuesPaise)}</td>
                      <td className="num is-right">{formatInr(overview.availableProviderPayoutsPaise)}</td>
                      <td colSpan={2} />
                    </tr>
                  </tfoot>
                )}
            </AdminDataTable>
          )
        ) : filteredOrders.length === 0 ? (
          <EmptyState
            title="No settlement orders found"
            description="Settlement orders appear when providers pay outstanding dues."
          />
        ) : (
          <AdminDataTable label="Settlement orders">
              <thead>
                <tr>
                  <th>Settlement ID</th>
                  <th>Provider</th>
                  <th className="is-right">Amount</th>
                  <th>Payment Reference</th>
                  <th className="is-right">Before → After</th>
                  <th>Status</th>
                  <th>Date</th>
                  <th className="is-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredOrders.map((s) => (
                  <tr key={s._id}>
                    <td className="mono">{s.settlementNumber}</td>
                    <td>{s.providerId?.fullName || s.providerId?.name || 'Provider'}</td>
                    <td className="num is-right text-strong">{formatInr(s.amountPaise)}</td>
                    <td className="mono text-muted">
                      {s.utrNumber || s.gatewayPaymentId || s.gatewayOrderId || (s.gateway === 'DIRECT_UPI' ? 'Direct UPI' : s.gateway)}
                    </td>
                    <td className="num is-right">
                      {formatInr(s.outstandingBeforePaise)} →{' '}
                      {s.outstandingAfterPaise !== null && s.outstandingAfterPaise !== undefined
                        ? formatInr(s.outstandingAfterPaise)
                        : '—'}
                    </td>
                    <td>
                      <StatusBadge
                        status={s.status === 'PAID' ? 'paid' : s.status === 'FAILED' ? 'rejected' : 'pending'}
                        label={s.utrStatus === 'PENDING_VERIFICATION' ? 'Pending Verification' : s.status}
                      />
                    </td>
                    <td className="num text-muted">{formatDateTime(s.paidAt || s.createdAt)}</td>
                    <td className="is-right">
                      <div className="row-actions" style={{ justifyContent: 'flex-end', alignItems: 'center', gap: 6 }}>
                        {s.utrStatus === 'PENDING_VERIFICATION' && s.status !== 'PAID' && (
                          <Button
                            size="sm"
                            variant="primary"
                            icon={<CheckCircle2 size={13} />}
                            onClick={() => {
                              setReconcileOrder(s);
                              setReconcileRef(s.utrNumber || '');
                              setReconcileBankConfirmed(false);
                              setReconcileError('');
                            }}
                          >
                            Verify UTR
                          </Button>
                        )}
                        <AdminRowActions label="Settlement actions" items={[
                          s.status !== 'PAID' && { label: s.utrNumber ? 'Verify UTR' : 'Verify bank receipt', icon: <CheckCircle2 size={14} />, onClick: () => {
                            setReconcileOrder(s); setReconcileRef(s.utrNumber || ''); setReconcileBankConfirmed(false); setReconcileError('');
                          }},
                          s.utrStatus === 'PENDING_VERIFICATION' && s.status !== 'PAID' && { label: 'Reject UTR', icon: <XCircle size={14} />, danger: true, onClick: () => {
                            setRejectOrder(s); setRejectOrderReason(''); setRejectOrderError('');
                          }},
                          { label: 'Remove / reverse settlement', icon: <Trash2 size={15} />, danger: true, onClick: () => setDeleteTarget({ sourceType: 'SETTLEMENT', id: s._id }) },
                        ]} />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
          </AdminDataTable>
        )}
      </section>

      {statementOpen && (
        <ProviderStatementDrawer
          statement={statement}
          loading={statementLoading}
          mode={mode}
          onClose={() => setStatementOpen(false)}
          onAdjust={(stmt) => setAdjustTarget({ provider: stmt.provider })}
          onRemind={handleRemind}
          onExportCsv={handleExportCsv}
          onDeleteSettlement={(id) => setDeleteTarget({ sourceType: 'SETTLEMENT', id })}
          onDeleteWithdrawal={(id) => setDeleteTarget({ sourceType: 'WITHDRAWAL', id })}
        />
      )}

      {deleteTarget && (
        <DeleteTransactionModal
          sourceType={deleteTarget.sourceType}
          transactionId={deleteTarget.id}
          onClose={() => setDeleteTarget(null)}
          onDeleted={async () => {
            showToast({ message: 'Transaction removed and balances synchronized.', tone: 'success' });
            const prevProviderId = statement?.provider?._id;
            setDeleteTarget(null);
            await loadData();
            if (statementOpen && prevProviderId) {
              await openStatement(prevProviderId);
            }
          }}
        />
      )}

      {adjustTarget && (
        <Modal
          title={`Adjust Ledger — ${adjustTarget.provider.name}`}
          onClose={() => {
            setAdjustTarget(null);
            setAdjustErrors({});
          }}
        >
          <form onSubmit={handleAdjustmentSubmit} className="auth-form" noValidate>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <div className="form-field">
                <label className="form-label">Bucket</label>
                <Dropdown
                  value={adjustForm.bucket}
                  onChange={(val) => setAdjustForm({ ...adjustForm, bucket: val })}
                  options={['COMPANY_DUES', 'ONLINE_PAYOUT', 'NET_EARNINGS', 'CASH_COLLECTED']}
                />
              </div>
              <div className="form-field">
                <label className="form-label">Direction</label>
                <Dropdown
                  value={adjustForm.direction}
                  onChange={(val) => setAdjustForm({ ...adjustForm, direction: val })}
                  options={[
                    { value: 'CREDIT', label: 'CREDIT (reduce due / add payout)' },
                    { value: 'DEBIT', label: 'DEBIT (increase due / deduct payout)' },
                  ]}
                />
              </div>
            </div>
            <div className="form-field">
              <label htmlFor="ps-adj-amt" className="form-label">Amount (₹)</label>
              <input
                id="ps-adj-amt"
                type="number"
                step="0.01"
                min="0.01"
                className={`input-field num${adjustErrors.amountInr ? ' is-invalid' : ''}`}
                value={adjustForm.amountInr}
                onChange={(e) => {
                  setAdjustForm({ ...adjustForm, amountInr: e.target.value });
                  setAdjustErrors((prev) => clearFieldError(prev, 'amountInr'));
                }}
              />
              <FieldError error={adjustErrors.amountInr} />
            </div>
            <div className="form-field">
              <label htmlFor="ps-adj-reason" className="form-label">Audit reason</label>
              <input
                id="ps-adj-reason"
                type="text"
                className={`input-field${adjustErrors.reason ? ' is-invalid' : ''}`}
                value={adjustForm.reason}
                onChange={(e) => {
                  setAdjustForm({ ...adjustForm, reason: e.target.value });
                  setAdjustErrors((prev) => clearFieldError(prev, 'reason'));
                }}
              />
              <FieldError error={adjustErrors.reason} />
            </div>
            <div className="modal-actions">
              <Button variant="ghost" onClick={() => setAdjustTarget(null)}>Cancel</Button>
              <Button type="submit" variant="primary">Record Adjustment</Button>
            </div>
          </form>
        </Modal>
      )}

      {reconcileOrder && (
        <Modal
          title={`Verify Settlement ${reconcileOrder.settlementNumber}`}
          onClose={() => {
            setReconcileOrder(null);
            setReconcileError('');
          }}
        >
          <form onSubmit={handleReconcileOrder} className="auth-form" noValidate>
            <dl className="fin-kv-list">
              <div>
                <dt>Provider</dt>
                <dd>{reconcileOrder.providerId?.fullName || reconcileOrder.providerId?.name || 'Provider'}</dd>
              </div>
              <div>
                <dt>Expected Amount</dt>
                <dd className="num text-strong">{formatInr(reconcileOrder.amountPaise)}</dd>
              </div>
              {reconcileOrder.upiVpa && (
                <div>
                  <dt>Payee UPI ID</dt>
                  <dd className="mono">{reconcileOrder.upiVpa}</dd>
                </div>
              )}
            </dl>
            <div className="form-field">
              <label htmlFor="ps-rec-ref" className="form-label">Verified UTR / Bank reference</label>
              <input
                id="ps-rec-ref"
                type="text"
                className={`input-field mono${reconcileError ? ' is-invalid' : ''}`}
                value={reconcileRef}
                onChange={(e) => {
                  setReconcileRef(e.target.value.toUpperCase());
                  if (reconcileError) setReconcileError('');
                }}
              />
            </div>
            <label style={{ display: 'flex', alignItems: 'flex-start', gap: 8, fontSize: 13 }}>
              <input
                type="checkbox"
                checked={reconcileBankConfirmed}
                onChange={(e) => { setReconcileBankConfirmed(e.target.checked); if (reconcileError) setReconcileError(''); }}
              />
              <span>
                I confirm that I verified receipt of <strong>{formatInr(reconcileOrder.amountPaise)}</strong> in the company bank account.
              </span>
            </label>
            <FieldError error={reconcileError} />
            <div className="modal-actions">
              <Button variant="ghost" onClick={() => setReconcileOrder(null)}>Cancel</Button>
              <Button type="submit" variant="primary" disabled={!reconcileBankConfirmed}>Mark Verified Paid</Button>
            </div>
          </form>
        </Modal>
      )}

      {rejectOrder && (
        <Modal
          title={`Reject UTR — ${rejectOrder.settlementNumber}`}
          onClose={() => {
            setRejectOrder(null);
            setRejectOrderError('');
          }}
        >
          <form onSubmit={handleRejectSettlementUtr} className="auth-form" noValidate>
            <p className="entity-cell__sub" style={{ margin: 0 }}>
              Rejecting UTR <strong className="mono">{rejectOrder.utrNumber}</strong> lets the provider submit a corrected reference. Dues will not change.
            </p>
            <div className="form-field">
              <label htmlFor="ps-rej-reason" className="form-label">Rejection reason</label>
              <input
                id="ps-rej-reason"
                type="text"
                className={`input-field${rejectOrderError ? ' is-invalid' : ''}`}
                placeholder="e.g. UTR not found in bank statement"
                value={rejectOrderReason}
                onChange={(e) => {
                  setRejectOrderReason(e.target.value);
                  if (rejectOrderError) setRejectOrderError('');
                }}
              />
              <FieldError error={rejectOrderError} />
            </div>
            <div className="modal-actions">
              <Button variant="ghost" onClick={() => setRejectOrder(null)}>Cancel</Button>
              <Button type="submit" variant="danger">Reject UTR</Button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
};

export default ProviderSettlementsPage;
