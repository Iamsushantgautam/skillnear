import React, { useEffect, useState, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { FileSpreadsheet, History, RefreshCw, Trash2 } from 'lucide-react';
import api from '../../utils/api';
import { formatAdminApiError } from '../../utils/adminErrors';
import { formatDateTime } from '../../utils/istTime';
import { confirmAction, showToast } from '../../components/DialogProvider';
import PageHeader from '../../components/PageHeader';
import Button from '../../components/Button';
import Dropdown from '../../components/Dropdown';
import StatusBadge from '../../components/StatusBadge';
import { LoadingState, EmptyState, ErrorBanner } from '../../components/Feedback';
import { useFinanceMode } from '../../components/finance/FinanceContext';
import FinanceFilterBar from '../../components/finance/FinanceFilterBar';
import AdminDataTable, { AdminRowActions } from '../../components/AdminDataTable';
import DeleteTransactionModal from '../../components/finance/DeleteTransactionModal';
import { formatInr, formatShortId, formatSourceLabel } from '../../components/finance/financeFormat';

const FinanceAuditPage = () => {
  const { mode } = useFinanceMode();
  const [searchParams] = useSearchParams();
  const [tab, setTab] = useState('ledger');
  const [search, setSearch] = useState(() => searchParams.get('search') || '');
  const [bucket, setBucket] = useState('');
  const [method, setMethod] = useState('ALL');
  const [entityType, setEntityType] = useState('ALL');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [includeDeleted, setIncludeDeleted] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);

  const [entries, setEntries] = useState([]);
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [reconciling, setReconciling] = useState(false);
  const [error, setError] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      if (tab === 'ledger') {
        const { data } = await api.get('/api/admin/billing/transactions', {
          params: {
            mode,
            bucket: bucket || undefined,
            paymentMethod: method !== 'ALL' ? method : undefined,
            search: search || undefined,
            startDate: startDate || undefined,
            endDate: endDate || undefined,
            includeDeleted: includeDeleted ? 'true' : undefined,
            limit: 100,
          },
        });
        setEntries(data.entries || []);
      } else {
        const { data } = await api.get('/api/admin/billing/audit-logs', {
          params: {
            entityType: entityType !== 'ALL' ? entityType : undefined,
            search: search || undefined,
            startDate: startDate || undefined,
            endDate: endDate || undefined,
            limit: 100,
          },
        });
        setLogs(data.logs || []);
      }
    } catch (err) {
      setError(formatAdminApiError(err, 'Could not load audit records.'));
    } finally {
      setLoading(false);
    }
  }, [tab, mode, bucket, method, entityType, search, startDate, endDate, includeDeleted]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleReconcile = async () => {
    await confirmAction({
      title: `Reconcile ${mode} ledger`,
      message:
        'Scan for missing immutable booking, online collection, settlement, or withdrawal entries and backfill them safely without modifying or deleting existing records.',
      targetLabel: `Environment: ${mode}`,
      confirmLabel: 'Run reconciliation',
      onConfirm: async () => {
        setReconciling(true);
        try {
          const { data } = await api.post('/api/admin/billing/reconcile', { mode });
          showToast({
            message: `Done: ${data.bookingsReconciled || 0} booking(s), ${data.onlineCollectionsBackfilled || 0} online collection(s), ${data.settlementsReconciled || 0} settlement(s), ${data.withdrawalsReconciled || 0} withdrawal(s).`,
            tone: 'success',
          });
          await loadData();
        } finally {
          setReconciling(false);
        }
      },
    });
  };

  const hasFilters = Boolean(search || bucket || method !== 'ALL' || entityType !== 'ALL' || startDate || endDate || includeDeleted);

  return (
    <div className="page-stack">
      <PageHeader
        title="Finance Audit"
        description="Immutable ledger events, reconciliation history, and billing audit logs in one centralized view."
        actions={
          <Button
            size="sm"
            variant="outline"
            loading={reconciling}
            disabled={reconciling}
            icon={<RefreshCw size={14} />}
            onClick={handleReconcile}
          >
            Reconcile Ledger
          </Button>
        }
      />

      {error && <ErrorBanner message={error} onRetry={loadData} />}

      <div className="tab-row" role="tablist" aria-label="Audit views">
        <Button
          variant="tab"
          role="tab"
          aria-selected={tab === 'ledger'}
          active={tab === 'ledger'}
          onClick={() => setTab('ledger')}
        >
          Ledger Events
        </Button>
        <Button
          variant="tab"
          role="tab"
          aria-selected={tab === 'logs'}
          active={tab === 'logs'}
          onClick={() => setTab('logs')}
        >
          Audit &amp; Reconciliation Logs
        </Button>
      </div>

      <section className="section-block">
        <FinanceFilterBar
          compactFilters
          search={search}
          onSearchChange={setSearch}
          searchPlaceholder={
            tab === 'ledger'
              ? 'Search booking ID, service ID, reference, event'
              : 'Search action, entity ID, reason, actor'
          }
          startDate={startDate}
          onStartDateChange={setStartDate}
          endDate={endDate}
          onEndDateChange={setEndDate}
          hasActiveFilters={hasFilters}
          onClear={() => {
            setSearch('');
            setBucket('');
            setMethod('ALL');
            setEntityType('ALL');
            setStartDate('');
            setEndDate('');
            setIncludeDeleted(false);
          }}
          filters={
            tab === 'ledger' ? (
              <>
                <Dropdown
                  value={bucket || 'ALL'}
                  onChange={(val) => setBucket(val === 'ALL' ? '' : val)}
                  options={[
                    { value: 'ALL', label: 'All buckets' },
                    { value: 'CASH_COLLECTED', label: 'Cash collected' },
                    { value: 'ONLINE_COLLECTED', label: 'Online collected' },
                    { value: 'NET_EARNINGS', label: 'Net earnings' },
                    { value: 'COMPANY_DUES', label: 'Company dues' },
                    { value: 'ONLINE_PAYOUT', label: 'Online payout' },
                    { value: 'SETTLEMENT_PAID', label: 'Settlement paid' },
                    { value: 'WITHDRAWALS_PAID', label: 'Withdrawals paid' },
                  ]}
                />
                <Dropdown
                  value={method}
                  onChange={setMethod}
                  options={[
                    { value: 'ALL', label: 'All source types' },
                    { value: 'CASH', label: 'Cash' },
                    { value: 'ONLINE', label: 'Online' },
                    { value: 'SETTLEMENT', label: 'Settlement' },
                    { value: 'WITHDRAWAL', label: 'Withdrawal' },
                  ]}
                />
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5, color: '#52525b', whiteSpace: 'nowrap' }}>
                  <input
                    type="checkbox"
                    checked={includeDeleted}
                    onChange={(e) => setIncludeDeleted(e.target.checked)}
                  />
                  Show deleted / reversed
                </label>
              </>
            ) : (
              <Dropdown
                value={entityType}
                onChange={setEntityType}
                options={[
                  { value: 'ALL', label: 'All entities' },
                  { value: 'LEDGER', label: 'Ledger reconciliation' },
                  { value: 'WITHDRAWAL', label: 'Withdrawal' },
                  { value: 'TRANSACTION_DELETION', label: 'Transaction deletion' },
                  { value: 'BILLING_RULE', label: 'Billing rule' },
                  { value: 'BILLING_SETTINGS', label: 'Settings' },
                  { value: 'PROVIDER_SETTLEMENT', label: 'Settlement' },
                  { value: 'REFUND', label: 'Refund' },
                  { value: 'BOOKING', label: 'Booking' },
                  { value: 'REMINDER', label: 'Reminder' },
                ]}
              />
            )
          }
        />

        {loading ? (
          <LoadingState label="Loading audit records…" />
        ) : tab === 'ledger' ? (
          entries.length === 0 ? (
            <EmptyState
              icon={<FileSpreadsheet size={26} strokeWidth={1.5} />}
              title="No ledger events found"
              description="Adjust filters or run ledger reconciliation."
            />
          ) : (
            <AdminDataTable label="Ledger events">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Event / Bucket</th>
                    <th>Source</th>
                    <th>Provider</th>
                    <th>Related ID / Ref</th>
                    <th className="is-right">Amount</th>
                    <th>Status</th>
                    <th className="is-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {entries.map((e) => {
                    // Remove the parent transaction, never an isolated system ledger row.
                    // Booking-linked rows and reversal evidence remain protected.
                    const target = e.bookingId || e.isReversal || e.hiddenFromActive
                      ? null
                      : e.settlementId
                        ? { sourceType: 'SETTLEMENT', id: e.settlementId }
                        : e.withdrawalId
                          ? { sourceType: 'WITHDRAWAL', id: e.withdrawalId }
                          : e.entryType === 'ADMIN_ADJUSTMENT'
                            ? { sourceType: 'LEDGER_ADJUSTMENT', id: e._id }
                            : null;
                    return (
                    <tr key={e._id} style={e.hiddenFromActive ? { opacity: 0.68 } : undefined}>
                      <td className="num text-muted">{formatDateTime(e.createdAt)}</td>
                      <td>
                        <div className="entity-cell__title">{e.entryType.replace(/_/g, ' ')}</div>
                        <span className="entity-cell__sub">{e.bucket} · {e.direction}</span>
                        {e.notes && <div className="entity-cell__sub">{e.notes}</div>}
                      </td>
                      <td>
                        <div>{e.method}</div>
                        <span className="entity-cell__sub">{formatSourceLabel(e.source)}</span>
                      </td>
                      <td>{e.providerId?.fullName || e.providerId?.name || 'Provider'}</td>
                      <td className="mono">
                        <div>
                          {e.serviceId ||
                            (e.bookingId ? `BKG:${formatShortId(e.bookingId)}` : '') ||
                            (e.settlementId ? `STL:${formatShortId(e.settlementId)}` : '') ||
                            (e.withdrawalId ? `WD:${formatShortId(e.withdrawalId)}` : '—')}
                        </div>
                        {e.withdrawalReference && <div className="entity-cell__sub" style={{ overflowWrap: 'anywhere' }}>{e.withdrawalReference}</div>}
                        {e.transactionRef && (
                          <span className="entity-cell__sub">{formatShortId(e.transactionRef, 14)}</span>
                        )}
                      </td>
                      <td className="num is-right text-strong">{formatInr(e.amountPaise)}</td>
                      <td>
                        <StatusBadge
                          status={e.status === 'REVERSED' ? 'rejected' : e.status === 'RESERVED' ? 'pending' : 'paid'}
                          label={e.hiddenFromActive && e.status !== 'REVERSED' ? 'Removed' : e.status}
                        />
                      </td>
                      <td className="is-right">
                        {target ? (
                          <AdminRowActions label="Ledger transaction actions" items={[
                            { label: 'Delete / reverse transaction', icon: <Trash2 size={14} />, danger: true,
                              onClick: () => setDeleteTarget(target) },
                          ]} />
                        ) : <span className="text-muted" title="Booking-linked or protected audit record">—</span>}
                      </td>
                    </tr>
                    );
                  })}
                </tbody>
            </AdminDataTable>
          )
        ) : logs.length === 0 ? (
          <EmptyState
            icon={<History size={26} strokeWidth={1.5} />}
            title="No audit log entries"
            description="Every rule update, reconciliation, refund, and adjustment is logged here."
          />
        ) : (
          <AdminDataTable label="Audit and reconciliation logs">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Action</th>
                  <th>Entity / ID</th>
                  <th>Actor</th>
                  <th>Reason</th>
                </tr>
              </thead>
              <tbody>
                {logs.map((log) => (
                  <tr key={log._id}>
                    <td className="num text-muted">{formatDateTime(log.createdAt)}</td>
                    <td className="mono">{log.action}</td>
                    <td>
                      <div>{log.entityType}</div>
                      <span className="entity-cell__sub mono">{formatShortId(log.entityId, 12)}</span>
                    </td>
                    <td>{log.actorId?.fullName || log.actorId?.name || log.actorRole}</td>
                    <td className="text-muted">{log.reason || '—'}</td>
                  </tr>
                ))}
              </tbody>
          </AdminDataTable>
        )}
      </section>

      {deleteTarget && (
        <DeleteTransactionModal
          sourceType={deleteTarget.sourceType}
          transactionId={deleteTarget.id}
          onClose={() => setDeleteTarget(null)}
          onDeleted={async () => {
            showToast({ message: 'Transaction removed from active views and balances synchronized.', tone: 'success' });
            setDeleteTarget(null);
            await loadData();
          }}
        />
      )}
    </div>
  );
};

export default FinanceAuditPage;
