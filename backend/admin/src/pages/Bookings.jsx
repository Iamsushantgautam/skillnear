import React, { useState, useEffect, useCallback } from 'react';
import api from '../utils/api';
import { formatAdminApiError } from '../utils/adminErrors';
import { formatBookingDate, formatDateTime, computeDisplayDuration } from '../utils/istTime';
import { resolveItemLeafName, resolveItemCategory } from '../../../utils/itemName';
import useAuthStore from '../store/useAuthStore';
import { Search, Calendar, Trash2, Edit, Save, MessageSquare, Archive, AlertTriangle, ShieldCheck } from 'lucide-react';
import PageHeader from '../components/PageHeader';
import Button from '../components/Button';
import Dropdown from '../components/Dropdown';
import Avatar from '../components/Avatar';
import StatusBadge, {
  getBookingStatusBadge,
  isBookingPaymentConfirmed,
} from '../components/StatusBadge';
import Modal from '../components/Modal';
import { LoadingState, EmptyState, ErrorBanner } from '../components/Feedback';
import { LoadingBoundary, SkeletonTableRows } from '../components/Skeleton';

const STATUS_TABS = [
  { key: 'all', label: 'All' },
  { key: 'pending', label: 'Pending' },
  { key: 'confirmed', label: 'Confirmed' },
  { key: 'in_progress', label: 'In progress' },
  { key: 'delivered', label: 'Awaiting payment' },
  { key: 'completed', label: 'Completed' },
  { key: 'cancelled', label: 'Cancelled' },
  { key: 'archived', label: 'Archived' },
];

const isProviderAssigned = (booking) => {
  if (!booking?.provider) return false;
  if (booking.provider.role === 'admin') return false;
  if (booking.acceptedAt) return true;
  if (
    ['confirmed', 'in_progress', 'delivered', 'completed', 'revision_requested'].includes(
      booking.status
    )
  ) {
    return true;
  }
  return booking.bookingMode === 'HOURLY_PROVIDER';
};

const getAssignedProviderName = (booking) =>
  booking?.provider?.fullName || booking?.provider?.name || '';

const Bookings = () => {
  const { user } = useAuthStore();
  const [bookingsList, setBookingsList] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [actionError, setActionError] = useState(null);
  const [activeTab, setActiveTab] = useState('all');
  const [searchTerm, setSearchTerm] = useState('');

  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [editingBooking, setEditingBooking] = useState(null);
  const [saving, setSaving] = useState(false);
  const [chatModal, setChatModal] = useState(null);
  const [chatLoading, setChatLoading] = useState(false);
  const [integrity, setIntegrity] = useState(null);
  const [actionModal, setActionModal] = useState(null);
  const [depLoading, setDepLoading] = useState(false);
  const [depSubmitting, setDepSubmitting] = useState(false);
  const [actionReason, setActionReason] = useState('');
  const [actionNotice, setActionNotice] = useState(null);
  const [voidInvoiceFlag, setVoidInvoiceFlag] = useState(false);
  const [reverseLedgerFlag, setReverseLedgerFlag] = useState(false);
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [eligibleProviderList, setEligibleProviderList] = useState([]);
  const [assignProviderId, setAssignProviderId] = useState('');
  const [assignBusy, setAssignBusy] = useState(false);
  const [assignError, setAssignError] = useState('');
  const [bulkModalOpen, setBulkModalOpen] = useState(false);
  const [bulkReason, setBulkReason] = useState('');
  const [bulkSubmitting, setBulkSubmitting] = useState(false);
  const [bulkSummary, setBulkSummary] = useState(null);
  const [utrModal, setUtrModal] = useState(null);
  const [utrBankConfirmed, setUtrBankConfirmed] = useState(false);
  const [utrRejectReason, setUtrRejectReason] = useState('');
  const [utrBusy, setUtrBusy] = useState(false);
  const [utrError, setUtrError] = useState('');

  const handleVerifyBookingUtr = async () => {
    if (!utrModal || utrBusy) return;
    if (!utrBankConfirmed) {
      setUtrError('Confirm that you checked the actual bank credit and exact amount.');
      return;
    }
    setUtrBusy(true);
    setUtrError('');
    try {
      const amountPaise = Number(utrModal.totalPricePaise) > 0
        ? Math.round(Number(utrModal.totalPricePaise))
        : Math.round(Number(utrModal.totalPrice || 0) * 100);
      await api.post(`/api/admin/billing/bookings/${utrModal._id}/verify-utr`, {
        bankReceiptConfirmed: true,
        utrNumber: utrModal.utrNumber,
        verifiedAmountPaise: amountPaise,
      });
      setActionNotice(`Direct UPI payment verified for UTR ${utrModal.utrNumber} and marked Paid.`);
      setUtrModal(null);
      setUtrBankConfirmed(false);
      await fetchBookings();
    } catch (err) {
      setUtrError(formatAdminApiError(err, 'Could not verify UTR.'));
    } finally {
      setUtrBusy(false);
    }
  };

  const handleRejectBookingUtr = async () => {
    if (!utrModal || utrBusy) return;
    if (utrRejectReason.trim().length < 5) {
      setUtrError('Enter a rejection reason (min 5 characters).');
      return;
    }
    setUtrBusy(true);
    setUtrError('');
    try {
      await api.post(`/api/admin/billing/bookings/${utrModal._id}/reject-utr`, {
        reason: utrRejectReason.trim(),
      });
      setActionNotice(`UTR ${utrModal.utrNumber} rejected. Customer/provider can submit a corrected reference.`);
      setUtrModal(null);
      setUtrRejectReason('');
      await fetchBookings();
    } catch (err) {
      setUtrError(formatAdminApiError(err, 'Could not reject UTR.'));
    } finally {
      setUtrBusy(false);
    }
  };
  const [editForm, setEditForm] = useState({
    date: '',
    timeSlot: '',
    totalPrice: '',
    status: '',
    paymentMode: '',
  });

  const fetchBookings = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [bookRes, intRes] = await Promise.all([
        api.get('/api/bookings/all', { params: { includeArchived: true } }),
        api.get('/api/bookings/integrity').catch(() => ({ data: null })),
      ]);
      setBookingsList(Array.isArray(bookRes.data) ? bookRes.data : []);
      if (intRes?.data) setIntegrity(intRes.data);
    } catch (err) {
      setError(formatAdminApiError(err, 'Could not load bookings.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (user) fetchBookings();
  }, [user, fetchBookings]);

  const openDeleteOrArchiveModal = async (booking) => {
    setActionError(null);
    setActionReason('');
    setVoidInvoiceFlag(false);
    setReverseLedgerFlag(false);
    setDepLoading(true);
    setActionModal({ booking, deps: null });
    try {
      const { data } = await api.get(`/api/bookings/${booking._id}/dependencies`);
      setActionModal({ booking, deps: data });
    } catch (err) {
      setActionError(formatAdminApiError(err, 'Could not inspect booking dependencies.'));
      setActionModal(null);
    } finally {
      setDepLoading(false);
    }
  };

  const handleConfirmSafeDelete = async () => {
    if (!actionModal?.booking) return;
    setDepSubmitting(true);
    setActionError(null);
    setActionNotice(null);
    try {
      const { data, status } = await api.delete(`/api/bookings/${actionModal.booking._id}`, {
        data: { reason: actionReason.trim() || 'Admin booking deletion' },
      });
      setActionModal(null);
      if (status === 202 || data?.deletionStatus === 'REFUND_PENDING') {
        setActionNotice(
          data?.message ||
            'Refund pending verification — deletion will finalize automatically once confirmed.'
        );
      } else {
        setActionNotice(data?.message || 'Booking deleted and linked financial effects reversed.');
      }
      await fetchBookings();
    } catch (err) {
      setActionError(formatAdminApiError(err, 'Could not delete booking.'));
      await fetchBookings().catch(() => {});
    } finally {
      setDepSubmitting(false);
    }
  };

  const handleConfirmArchive = async () => {
    if (!actionModal?.booking) return;
    if (actionReason.trim().length < 5) {
      setActionError('Enter an audit reason (minimum 5 characters) before archiving.');
      return;
    }
    setDepSubmitting(true);
    setActionError(null);
    try {
      await api.post(`/api/bookings/${actionModal.booking._id}/archive`, {
        reason: actionReason.trim(),
        voidInvoice: voidInvoiceFlag,
        reverseLedger: reverseLedgerFlag,
      });
      setActionModal(null);
      await fetchBookings();
    } catch (err) {
      setActionError(formatAdminApiError(err, 'Could not archive booking.'));
    } finally {
      setDepSubmitting(false);
    }
  };

  const handleEditClick = (booking) => {
    setEditingBooking(booking);
    setEditForm({
      date: booking.date ? new Date(booking.date).toISOString().split('T')[0] : '',
      timeSlot: booking.timeSlot || '',
      totalPrice: booking.totalPrice || '',
      status: booking.status || '',
      paymentMode: booking.paymentMode || '',
    });
    setAssignProviderId(String(booking?.provider?._id || booking?.provider || ''));
    setAssignError('');
    api
      .get('/api/admin/providers')
      .then(({ data }) => {
        const rows = Array.isArray(data?.providers) ? data.providers : Array.isArray(data) ? data : [];
        setEligibleProviderList(rows.filter((p) => p && p.role === 'provider'));
      })
      .catch((err) => {
        setEligibleProviderList([]);
        setAssignError(formatAdminApiError(err, 'Could not load eligible providers.'));
      });
    setIsEditModalOpen(true);
  };

  const handleUpdate = async (e) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setActionError(null);
    try {
      await api.put(`/api/bookings/${editingBooking._id}`, editForm);
      setIsEditModalOpen(false);
      await fetchBookings();
    } catch (err) {
      setActionError(formatAdminApiError(err, 'Could not update booking.'));
    } finally {
      setSaving(false);
    }
  };

  const activeBookings = bookingsList.filter((b) => !b.isArchived);
  const archivedBookings = bookingsList.filter((b) => b.isArchived);

  const getList = () => {
    let list =
      activeTab === 'archived'
        ? archivedBookings
        : activeTab === 'all'
        ? activeBookings
        : activeTab === 'delivered'
        ? activeBookings.filter(
            (b) =>
              b.status === 'delivered' ||
              (b.status === 'completed' && !isBookingPaymentConfirmed(b))
          )
        : activeTab === 'completed'
        ? activeBookings.filter(
            (b) => b.status === 'completed' && isBookingPaymentConfirmed(b)
          )
        : activeBookings.filter((b) => b.status === activeTab);
    if (searchTerm.trim()) {
      const q = searchTerm.toLowerCase();
      list = list.filter(
        (b) =>
          b.service?.title?.toLowerCase().includes(q) ||
          (Array.isArray(b.items) &&
            b.items.some((item) =>
              resolveItemLeafName(item, '').toLowerCase().includes(q)
            )) ||
          b.user?.name?.toLowerCase().includes(q) ||
          (isProviderAssigned(b) && getAssignedProviderName(b).toLowerCase().includes(q)) ||
          b._id?.toLowerCase().includes(q) ||
          String(b.serviceOrderId || '').toLowerCase().includes(q)
      );
    }
    return list;
  };

  const displayList = getList();
  const selectableList = displayList.filter((b) => !b.isArchived);
  const allVisibleSelected =
    selectableList.length > 0 && selectableList.every((b) => selectedIds.has(b._id));

  const toggleSelectOne = (id) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAllVisible = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        selectableList.forEach((b) => next.delete(b._id));
      } else {
        selectableList.slice(0, 200).forEach((b) => next.add(b._id));
      }
      return next;
    });
  };

  const handleSelectFirst = (count = 150) => {
    const batch = selectableList.slice(0, count).map((b) => b._id);
    setSelectedIds(new Set(batch));
    setBulkSummary(null);
  };

  const clearSelection = () => {
    setSelectedIds(new Set());
  };

  const handleConfirmBulkDelete = async () => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    setBulkSubmitting(true);
    setActionError(null);
    setBulkSummary(null);
    try {
      const { data } = await api.post('/api/bookings/bulk-delete', {
        bookingIds: ids,
        reason: bulkReason.trim() || 'Admin bulk cleanup of unpaid bookings',
      });
      setBulkModalOpen(false);
      setBulkReason('');
      setSelectedIds(new Set());
      setBulkSummary(data);
      await fetchBookings();
    } catch (err) {
      setActionError(formatAdminApiError(err, 'Bulk delete failed.'));
    } finally {
      setBulkSubmitting(false);
    }
  };

  return (
    <div className="page-stack">
      <PageHeader
        title="Bookings"
        description="Monitor and update service bookings across the platform."
      />

      {error && <ErrorBanner message={error} onRetry={fetchBookings} />}
      {actionError && <ErrorBanner message={actionError} />}
      {actionNotice && (
        <div
          role="status"
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
            padding: '10px 14px',
            borderRadius: 8,
            border: '1px solid var(--color-rule)',
            background: '#f7f7f7',
            fontSize: 13,
            color: '#111111',
          }}
        >
          <span>{actionNotice}</span>
          <Button variant="ghost" onClick={() => setActionNotice(null)}>
            Dismiss
          </Button>
        </div>
      )}

      {bulkSummary && (
        <div
          role="status"
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
            padding: '10px 14px',
            borderRadius: 8,
            border: '1px solid var(--color-rule)',
            background: '#f7f7f7',
            fontSize: 13,
            color: '#111111',
          }}
        >
          <span>
            <strong>Bulk delete complete:</strong> Deleted {bulkSummary.deletedCount} booking(s)
            {bulkSummary.pendingRefundCount > 0
              ? ` · ${bulkSummary.pendingRefundCount} refund(s) pending verification`
              : ''}
            {bulkSummary.skippedCount > 0
              ? ` · Skipped ${bulkSummary.skippedCount} (failed or unavailable).`
              : '.'}
          </span>
          <Button variant="ghost" onClick={() => setBulkSummary(null)}>
            Dismiss
          </Button>
        </div>
      )}

      {integrity?.hasOrphans && (
        <div
          role="alert"
          style={{
            display: 'flex',
            gap: 10,
            alignItems: 'flex-start',
            padding: '12px 14px',
            borderRadius: 8,
            border: '1px solid #d4d4d4',
            background: '#f7f7f7',
            fontSize: 13,
            color: '#111111',
          }}
        >
          <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
          <span>
            <strong>Data integrity alert:</strong> Orphaned records referencing deleted bookings detected —{' '}
            {integrity.orphans.ledgerEntries} ledger entries, {integrity.orphans.invoices} invoice(s),{' '}
            {integrity.orphans.messages} chat messages, {integrity.orphans.notifications} notifications.
            Ledger delta: ₹{(Number(integrity.orphanFinancialImpact?.companyDuesAccruedPaise || 0) / 100).toFixed(2)} dues /
            ₹{(Number(integrity.orphanFinancialImpact?.netEarningsPaise || 0) / 100).toFixed(2)} net earnings.
            Run the backup-enabled reconciliation dry-run before cleanup.
          </span>
        </div>
      )}

      <section className="metric-strip" aria-label="Booking totals">
        <div className="metric-item">
          <span className="metric-item__label">Active bookings</span>
          <span className="metric-item__value metric-item__value--accent">
            {loading ? '—' : activeBookings.length}
          </span>
        </div>
        <div className="metric-item">
          <span className="metric-item__label">Pending</span>
          <span className="metric-item__value metric-item__value--warning">
            {loading ? '—' : activeBookings.filter((b) => b.status === 'pending').length}
          </span>
        </div>
        <div className="metric-item">
          <span className="metric-item__label">Confirmed</span>
          <span className="metric-item__value">
            {loading ? '—' : activeBookings.filter((b) => b.status === 'confirmed').length}
          </span>
        </div>
        <div className="metric-item">
          <span className="metric-item__label">Completed</span>
          <span className="metric-item__value metric-item__value--success">
            {loading
              ? '—'
              : activeBookings.filter(
                  (b) => b.status === 'completed' && isBookingPaymentConfirmed(b)
                ).length}
          </span>
        </div>
      </section>

      <section className="section-block">
        <div className="toolbar">
          <div className="tab-row" role="tablist" aria-label="Booking status filters">
            {STATUS_TABS.map((tab) => (
              <Button
                key={tab.key}
                variant="tab"
                role="tab"
                aria-selected={activeTab === tab.key}
                active={activeTab === tab.key}
                onClick={() => setActiveTab(tab.key)}
              >
                {tab.label}
              </Button>
            ))}
          </div>

          <div className="search-wrap">
            <Search size={16} strokeWidth={1.5} className="search-wrap__icon" aria-hidden="true" />
            <label htmlFor="bookings-search" className="visually-hidden">Search bookings</label>
            <input
              id="bookings-search"
              type="search"
              placeholder="Search ID, customer, or service"
              className="input-field input-field--search"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>
        </div>

        {activeTab !== 'archived' && selectableList.length > 0 && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: 10,
              padding: '10px 12px',
              marginBottom: 12,
              borderRadius: 8,
              border: '1px solid var(--color-rule)',
              background: '#f7f7f7',
              fontSize: 13,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <Button
                variant="secondary"
                onClick={() => handleSelectFirst(150)}
              >
                Select {Math.min(150, selectableList.length)}
              </Button>
              {selectedIds.size > 0 && (
                <>
                  <span style={{ fontWeight: 600 }}>
                    {selectedIds.size} selected
                  </span>
                  <Button variant="ghost" onClick={clearSelection}>
                    Clear
                  </Button>
                </>
              )}
            </div>

            {selectedIds.size > 0 && (
              <Button
                variant="primary"
                onClick={() => {
                  setBulkReason('');
                  setActionError(null);
                  setBulkModalOpen(true);
                }}
                icon={<Trash2 size={15} strokeWidth={1.5} />}
              >
                Delete selected ({selectedIds.size})
              </Button>
            )}
          </div>
        )}

        {loading ? (
          <LoadingBoundary loading label="Loading bookings…" className="table-wrap">
            <table className="ledger-table">
              <thead>
                <tr>
                  {activeTab !== 'archived' && <th style={{ width: 38 }} />}
                  <th>Booking</th>
                  <th>Service</th>
                  <th>Customer</th>
                  <th>Provider</th>
                  <th>Schedule</th>
                  <th>Amount</th>
                  <th>Status</th>
                  <th className="is-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                <SkeletonTableRows columns={activeTab !== 'archived' ? 9 : 8} rows={6} />
              </tbody>
            </table>
          </LoadingBoundary>
        ) : displayList.length === 0 ? (
          <EmptyState
            icon={<Calendar size={28} strokeWidth={1.5} />}
            title="No bookings found"
            description="Try a different status filter or search term."
          />
        ) : (
          <div className="table-wrap">
            <table className="ledger-table">
              <thead>
                <tr>
                  {activeTab !== 'archived' && (
                    <th style={{ width: 38 }}>
                      <input
                        type="checkbox"
                        aria-label="Select all visible bookings"
                        checked={allVisibleSelected}
                        onChange={toggleSelectAllVisible}
                        disabled={selectableList.length === 0}
                      />
                    </th>
                  )}
                  <th>Booking</th>
                  <th>Service</th>
                  <th>Customer</th>
                  <th>Provider</th>
                  <th>Schedule</th>
                  <th>Amount</th>
                  <th>Status</th>
                  <th className="is-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {displayList.map((b) => (
                  <tr key={b._id}>
                    {activeTab !== 'archived' && (
                      <td>
                        <input
                          type="checkbox"
                          aria-label={`Select booking ${b._id.slice(-8).toUpperCase()}`}
                          checked={selectedIds.has(b._id)}
                          disabled={Boolean(b.isArchived)}
                          onChange={() => toggleSelectOne(b._id)}
                        />
                      </td>
                    )}
                    <td className="cell-primary mono text-muted">
                      #{b._id.slice(-8).toUpperCase()}
                    </td>
                    <td data-label="Service">
                      {(() => {
                        const rawItems = Array.isArray(b.items) ? b.items : [];
                        const primary = rawItems[0] || null;
                        const leafTitle = primary
                          ? resolveItemLeafName(primary, b.service?.title || 'Unavailable')
                          : b.variantTitleSnapshot || b.serviceTitleSnapshot || b.service?.title || 'Unavailable';
                        const catLabel = resolveItemCategory(primary, b, '—');
                        return (
                          <div className="entity-cell__text">
                            <span className="entity-cell__sub">{catLabel}</span>
                            <span className="entity-cell__title">
                              {leafTitle}
                              {rawItems.length > 1 ? ` +${rawItems.length - 1} more` : ''}
                            </span>
                          </div>
                        );
                      })()}
                    </td>
                    <td data-label="Customer">
                      <div className="entity-cell">
                        <Avatar src={b.user?.avatar} name={b.user?.name || 'Customer'} size={28} radius="full" />
                        <div className="entity-cell__text">
                          <span className="entity-cell__title">{b.user?.name || 'Unknown'}</span>
                          <span className="entity-cell__sub">{b.user?.phone || '—'}</span>
                        </div>
                      </div>
                    </td>
                    <td data-label="Provider">
                      {isProviderAssigned(b) ? (
                        <div className="entity-cell__text">
                          <span className="entity-cell__title">{getAssignedProviderName(b) || 'Provider'}</span>
                          <span
                            className="entity-cell__sub"
                            style={{ fontWeight: 600, color: '#0f6b48' }}
                          >
                            Assigned
                          </span>
                        </div>
                      ) : (
                        <div className="entity-cell__text">
                          <span style={{ color: '#6b7280', fontWeight: 500 }}>Not assigned</span>
                          <span className="entity-cell__sub">
                            {b.status === 'cancelled'
                              ? 'Cancelled before acceptance'
                              : b.expiredAt
                              ? 'Offer expired'
                              : 'Waiting for provider'}
                          </span>
                        </div>
                      )}
                    </td>
                    <td data-label="Schedule">
                      <div className="entity-cell__text">
                        <span className="num">
                          {b.date ? formatBookingDate(b.date) : '—'}
                        </span>
                        <span className="entity-cell__sub">{b.timeSlot || '—'}</span>
                        {(() => {
                          const startAt = b.duration?.actualStartedAt || b.serviceOtpVerifiedAt || b.startedAt;
                          const endAt = b.duration?.actualCompletedAt || b.completedAt;
                          if (!startAt) return null;
                          const dur = endAt ? computeDisplayDuration(startAt, endAt) : null;
                          return (
                            <span className="entity-cell__sub">
                              Started {formatDateTime(startAt)}
                              {endAt
                                ? ` · ${isBookingPaymentConfirmed(b) ? 'Completed' : 'Finished'} ${formatDateTime(endAt)}`
                                : ''}
                              {dur ? ` · ${dur.label}` : ''}
                            </span>
                          );
                        })()}
                      </div>
                    </td>
                    <td data-label="Amount">
                      <div className="entity-cell__text">
                        <span className="num text-strong">₹{(b.totalPrice || 0).toLocaleString('en-IN')}</span>
                        <span className="entity-cell__sub">
                          {b.isDemoPayment && b.demoPaymentStatus === 'paid'
                            ? 'Historical Test'
                            : b.paymentStatus === 'paid'
                            ? `Paid · ${b.paymentMode || b.paymentMethod || 'Recorded'}`
                            : b.utrStatus === 'PENDING_VERIFICATION'
                            ? `Pending Verification${b.utrNumber ? ` · UTR ${b.utrNumber}` : ''}`
                            : 'Payment Pending'}
                        </span>
                      </div>
                    </td>
                    <td data-label="Status">
                      <div className="entity-cell__text" style={{ gap: 4 }}>
                        <StatusBadge {...getBookingStatusBadge(b)} />
                        {b.deletionStatus === 'REFUND_PENDING' && (
                          <span style={{ fontSize: 11, fontWeight: 600, color: '#92400e' }}>
                            Refund Pending
                          </span>
                        )}
                        {b.deletionStatus === 'REFUND_FAILED' && (
                          <span style={{ fontSize: 11, fontWeight: 600, color: '#991b1b' }}>
                            Refund Failed
                          </span>
                        )}
                      </div>
                    </td>
                    <td data-label="Actions" className="is-right">
                      <div className="row-actions">
                        {!b.isArchived && b.paymentStatus !== 'paid' && b.utrStatus === 'PENDING_VERIFICATION' && b.utrNumber && (
                          <Button
                            size="sm"
                            variant="primary"
                            title="Verify or reject submitted UPI UTR"
                            onClick={() => {
                              setUtrModal(b);
                              setUtrBankConfirmed(false);
                              setUtrRejectReason('');
                              setUtrError('');
                            }}
                            icon={<ShieldCheck size={14} strokeWidth={1.6} />}
                          >
                            Verify UTR
                          </Button>
                        )}
                        <Button
                          variant="icon"
                          title="View order chat"
                          onClick={async () => {
                            setChatLoading(true);
                            setChatModal({ booking: b, messages: [], customer: b.user, provider: b.provider, hiddenFromParticipants: ['delivered', 'completed', 'cancelled'].includes(b.status) });
                            try {
                              const { data } = await api.get(`/api/chat/admin/bookings/${b._id}/messages`);
                              setChatModal(data);
                            } catch (err) {
                              setActionError(formatAdminApiError(err, 'Could not load order chat.'));
                              setChatModal(null);
                            } finally {
                              setChatLoading(false);
                            }
                          }}
                          icon={<MessageSquare size={16} strokeWidth={1.5} />}
                        />
                        {!b.isArchived && (
                          <>
                            <Button
                              variant="icon"
                              title="Edit booking"
                              onClick={() => handleEditClick(b)}
                              icon={<Edit size={16} strokeWidth={1.5} />}
                            />
                            <Button
                              variant="icon"
                              className="sn-btn--icon-danger"
                              title="Delete or archive booking"
                              onClick={() => openDeleteOrArchiveModal(b)}
                              icon={b.paymentStatus === 'paid' || b.invoiceIssued ? <Archive size={16} strokeWidth={1.5} /> : <Trash2 size={16} strokeWidth={1.5} />}
                            />
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {isEditModalOpen && (
        <Modal
          title="Edit booking"
          size="lg"
          onClose={() => setIsEditModalOpen(false)}
        >
          <form onSubmit={handleUpdate} className="auth-form">
            {editingBooking?.status === 'cancelled' && editingBooking?.cancellationDetails?.reasonLabel && (
              <div
                style={{
                  padding: '12px 14px',
                  borderRadius: 10,
                  border: '1px solid #fecaca',
                  backgroundColor: '#fef2f2',
                  color: '#7f1d1d',
                  fontSize: 13,
                  lineHeight: 1.5,
                  marginBottom: 14,
                }}
              >
                <div style={{ fontWeight: 700, marginBottom: 4 }}>
                  Admin-only customer cancellation details
                </div>
                <div>
                  <strong>Reason:</strong> {editingBooking.cancellationDetails.reasonLabel}
                </div>
                {editingBooking.cancellationDetails.customReason && (
                  <div>
                    <strong>Custom note:</strong> {editingBooking.cancellationDetails.customReason}
                  </div>
                )}
                <div>
                  <strong>Cancelled by:</strong>{' '}
                  {editingBooking.cancellationDetails.cancelledBy?.fullName ||
                    editingBooking.cancellationDetails.cancelledBy?.name ||
                    editingBooking.user?.name ||
                    'Customer'}
                  {(editingBooking.cancellationDetails.cancelledBy?._id ||
                    (typeof editingBooking.cancellationDetails.cancelledBy === 'string'
                      ? editingBooking.cancellationDetails.cancelledBy
                      : '')) && (
                    <>
                      {' '}
                      <span className="mono" style={{ fontSize: 12 }}>
                        (
                        {editingBooking.cancellationDetails.cancelledBy?._id ||
                          editingBooking.cancellationDetails.cancelledBy}
                        )
                      </span>
                    </>
                  )}
                  {editingBooking.cancellationDetails.wasAssigned ? ' · after provider assignment' : ''}
                </div>
                {editingBooking.cancellationDetails.cancelledAt && (
                  <div>
                    <strong>Cancelled at:</strong>{' '}
                    {formatDateTime(editingBooking.cancellationDetails.cancelledAt)}
                  </div>
                )}
              </div>
            )}
            <div className="form-grid-2">
              <div className="form-field">
                <label htmlFor="booking-date" className="form-label">Booking date</label>
                <input
                  id="booking-date"
                  type="date"
                  className="input-field"
                  value={editForm.date}
                  onChange={(e) => setEditForm({ ...editForm, date: e.target.value })}
                  required
                />
              </div>
              <div className="form-field">
                <label htmlFor="booking-slot" className="form-label">Time slot</label>
                <input
                  id="booking-slot"
                  type="text"
                  className="input-field"
                  placeholder="09:00 AM - 11:00 AM"
                  value={editForm.timeSlot}
                  onChange={(e) => setEditForm({ ...editForm, timeSlot: e.target.value })}
                  required
                />
              </div>
            </div>

            <div className="form-grid-2">
              <div className="form-field">
                <label htmlFor="booking-price" className="form-label">Total price (₹)</label>
                <input
                  id="booking-price"
                  type="number"
                  className="input-field num"
                  value={editForm.totalPrice}
                  onChange={(e) => setEditForm({ ...editForm, totalPrice: e.target.value })}
                  required
                />
              </div>
              <div className="form-field">
                <label htmlFor="booking-status" className="form-label">Status</label>
                <Dropdown
                  id="booking-status"
                  value={editForm.status}
                  onChange={(val) => setEditForm({ ...editForm, status: val })}
                  options={[
                    { value: 'pending', label: 'Pending' },
                    { value: 'confirmed', label: 'Confirmed' },
                    { value: 'in_progress', label: 'In progress' },
                    { value: 'delivered', label: 'Awaiting payment' },
                    { value: 'completed', label: 'Completed' },
                    { value: 'cancelled', label: 'Cancelled' },
                    { value: 'revision_requested', label: 'Revision requested' },
                  ]}
                />
              </div>
            </div>

            <div className="form-field">
              <label htmlFor="booking-payment-mode" className="form-label">Payment mode</label>
              <Dropdown
                id="booking-payment-mode"
                value={editForm.paymentMode}
                placeholder="Not selected"
                onChange={(val) => setEditForm({ ...editForm, paymentMode: val })}
                options={[
                  { value: '', label: 'Not selected' },
                  { value: 'Pending', label: 'Pending' },
                  { value: 'Online', label: 'Online' },
                  { value: 'Cash', label: 'Cash' },
                ]}
              />
            </div>

            {editingBooking?.assignedProfessionSnapshot?.name && (
              <div style={{ fontSize: 12.5, color: '#202020', background: '#f0f1f3', padding: '8px 12px', borderRadius: 10 }}>
                <strong>Assigned profession snapshot:</strong> {editingBooking.assignedProfessionSnapshot.name}
              </div>
            )}

            {editingBooking && !['completed', 'delivered', 'cancelled'].includes(editingBooking.status) && (
              <div
                style={{
                  padding: 12,
                  borderRadius: 12,
                  border: '1px solid #e2e3e6',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                }}
              >
                <span className="form-label" style={{ margin: 0 }}>
                  Manual assign / reassign provider (strict eligibility check)
                </span>
                {assignError && <div style={{ fontSize: 12, color: '#b91c1c' }}>{assignError}</div>}
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                  <div style={{ flex: '1 1 220px' }}>
                    <Dropdown
                      ariaLabel="Select provider to assign"
                      value={assignProviderId}
                      placeholder="Select verified provider"
                      options={eligibleProviderList.map((p) => ({
                        value: String(p._id),
                        label: `${p.fullName || p.name || p.email || p._id}${p.providerDetails?.isApproved ? '' : ' (Unapproved)'}`,
                      }))}
                      onChange={(val) => {
                        setAssignProviderId(val);
                        setAssignError('');
                      }}
                    />
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    loading={assignBusy}
                    disabled={!assignProviderId}
                    onClick={async () => {
                      setAssignBusy(true);
                      setAssignError('');
                      try {
                        await api.post(`/api/admin/bookings/${encodeURIComponent(editingBooking._id)}/assign-provider`, {
                          providerId: assignProviderId,
                        });
                        setIsEditModalOpen(false);
                        await fetchBookings();
                      } catch (err) {
                        setAssignError(formatAdminApiError(err, 'Selected provider is not eligible for this booking.'));
                      } finally {
                        setAssignBusy(false);
                      }
                    }}
                  >
                    Assign provider
                  </Button>
                </div>
              </div>
            )}

            <div className="modal-actions">
              <Button variant="ghost" onClick={() => setIsEditModalOpen(false)}>
                Cancel
              </Button>
              <Button
                type="submit"
                variant="primary"
                loading={saving}
                icon={<Save size={16} strokeWidth={1.5} />}
              >
                Save changes
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {chatModal && (
        <Modal
          title={`Order chat ${chatModal.booking?.reference || `#${String(chatModal.booking?._id || '').slice(-8).toUpperCase()}`}`}
          size="lg"
          onClose={() => setChatModal(null)}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12, color: 'var(--color-ink-muted)', flexWrap: 'wrap', gap: 8 }}>
              <span>
                Customer: <strong>{chatModal.customer?.name || 'Customer'}</strong> · Provider: <strong>{chatModal.provider?.name || 'Provider'}</strong>
              </span>
              <StatusBadge
                status={chatModal.booking?.status || 'pending'}
                label={chatModal.booking?.hiddenFromParticipants ? `${chatModal.booking.status} (hidden from users)` : chatModal.booking?.status}
              />
            </div>

            {chatLoading ? (
              <LoadingState label="Loading messages…" />
            ) : (chatModal.messages || []).length === 0 ? (
              <p style={{ margin: '16px 0', fontSize: 13, color: 'var(--color-ink-muted)' }}>
                No messages recorded for this order.
              </p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 380, overflowY: 'auto', padding: 12, background: 'var(--color-surface-subtle, #f7f7f7)', borderRadius: 8, border: '1px solid var(--color-rule)' }}>
                {chatModal.messages.map((m) => (
                  <div
                    key={m._id}
                    style={{
                      alignSelf: m.senderRole === 'provider' ? 'flex-end' : 'flex-start',
                      maxWidth: '80%',
                      background: m.senderRole === 'provider' ? '#111111' : '#ffffff',
                      color: m.senderRole === 'provider' ? '#ffffff' : '#111111',
                      border: m.senderRole === 'provider' ? 'none' : '1px solid var(--color-rule)',
                      borderRadius: 10,
                      padding: '8px 12px',
                      fontSize: 13,
                    }}
                  >
                    <div style={{ fontSize: 11, opacity: 0.72, marginBottom: 2 }}>
                      {m.senderName} ({m.senderRole}) · {formatDateTime(m.createdAt)}
                    </div>
                    <div style={{ whiteSpace: 'pre-wrap' }}>{m.text}</div>
                  </div>
                ))}
              </div>
            )}

            <div className="modal-actions">
              <Button variant="ghost" onClick={() => setChatModal(null)}>
                Close
              </Button>
            </div>
          </div>
        </Modal>
      )}

      {actionModal && (
        <Modal
          title={
            actionModal.deps?.canHardDelete
              ? 'Delete booking'
              : 'Delete & reverse financial booking'
          }
          size="md"
          onClose={() => !depSubmitting && setActionModal(null)}
        >
          {depLoading || !actionModal.deps ? (
            <LoadingState label="Checking linked records…" />
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14, fontSize: 13 }}>
              <p style={{ margin: 0, color: '#333333' }}>
                {actionModal.deps.canHardDelete
                  ? 'Deleting removes this booking from active views along with its exclusive messages, reviews, and notifications, and writes an audit record.'
                  : 'Delete & Reverse hides linked ledger/invoice entries from active views and reverses only this booking’s earnings and dues. Pending refunds remain visible until verified.'}
              </p>

              <div
                style={{
                  padding: 12,
                  borderRadius: 8,
                  border: '1px solid var(--color-rule)',
                  background: '#f7f7f7',
                  display: 'grid',
                  gridTemplateColumns: '1fr 1fr',
                  gap: 8,
                }}
              >
                <span>Invoices: <strong>{actionModal.deps.counts.invoices}</strong></span>
                <span>Ledger entries: <strong>{actionModal.deps.counts.ledgerEntries}</strong></span>
                <span>Messages: <strong>{actionModal.deps.counts.messages}</strong></span>
                <span>Notifications: <strong>{actionModal.deps.counts.notifications}</strong></span>
              </div>

              {!actionModal.deps.canHardDelete && actionModal.deps.reasons?.length > 0 && (
                <ul style={{ margin: 0, paddingLeft: 18, color: '#555555' }}>
                  {actionModal.deps.reasons.map((r) => (
                    <li key={r}>{r}</li>
                  ))}
                </ul>
              )}

              <div className="form-field">
                <label htmlFor="booking-action-reason" className="form-label">
                  Audit reason {actionModal.deps.canHardDelete ? '(optional)' : '(required, min 5 chars)'}
                </label>
                <textarea
                  id="booking-action-reason"
                  rows={3}
                  className="input-field"
                  style={{
                    width: '100%',
                    height: 84,
                    minHeight: 84,
                    maxHeight: 84,
                    resize: 'none',
                    padding: '10px 12px',
                    boxSizing: 'border-box',
                  }}
                  placeholder="Describe why this booking is being removed or archived"
                  value={actionReason}
                  onChange={(e) => setActionReason(e.target.value)}
                />
              </div>

              {!actionModal.deps.canHardDelete && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {actionModal.deps.counts.invoices > 0 && (
                    <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={voidInvoiceFlag}
                        onChange={(e) => setVoidInvoiceFlag(e.target.checked)}
                      />
                      Void linked invoice record(s) (keeps record preserved for audit)
                    </label>
                  )}
                  {actionModal.deps.counts.ledgerEntries > 0 && (
                    <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={reverseLedgerFlag}
                        onChange={(e) => setReverseLedgerFlag(e.target.checked)}
                      />
                      Post immutable reversing ledger entries (updates provider dues/earnings)
                    </label>
                  )}
                </div>
              )}

              <div className="modal-actions">
                <Button variant="ghost" onClick={() => setActionModal(null)} disabled={depSubmitting}>
                  Cancel
                </Button>
                {!actionModal.deps.canHardDelete && (
                  <Button
                    variant="outline"
                    loading={depSubmitting}
                    onClick={handleConfirmArchive}
                    icon={<Archive size={15} strokeWidth={1.5} />}
                  >
                    Archive only
                  </Button>
                )}
                <Button
                  variant="primary"
                  loading={depSubmitting}
                  onClick={handleConfirmSafeDelete}
                  icon={<Trash2 size={15} strokeWidth={1.5} />}
                >
                  {actionModal.deps.canHardDelete ? 'Delete booking' : 'Delete & Reverse'}
                </Button>
              </div>
            </div>
          )}
        </Modal>
      )}
      {bulkModalOpen && (
        <Modal
          title={`Delete ${selectedIds.size} selected booking${selectedIds.size === 1 ? '' : 's'}`}
          size="md"
          onClose={() => !bulkSubmitting && setBulkModalOpen(false)}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14, fontSize: 13 }}>
            <p style={{ margin: 0, color: '#333333' }}>
              Each selected booking will go through the unified Delete &amp; Reverse workflow:
              pending QR orders are expired, linked invoices and ledger entries are hidden from
              active views, and financial effects are reversed atomically. Bookings with pending
              refunds remain visible until confirmed.
            </p>

            <div className="form-field">
              <label htmlFor="bulk-booking-reason" className="form-label">
                Audit reason (optional)
              </label>
              <textarea
                id="bulk-booking-reason"
                rows={3}
                className="input-field"
                style={{
                  width: '100%',
                  height: 84,
                  minHeight: 84,
                  maxHeight: 84,
                  resize: 'none',
                  padding: '10px 12px',
                  boxSizing: 'border-box',
                }}
                placeholder="Describe why these bookings are being removed"
                value={bulkReason}
                onChange={(e) => setBulkReason(e.target.value)}
              />
            </div>

            <div className="modal-actions">
              <Button variant="ghost" onClick={() => setBulkModalOpen(false)} disabled={bulkSubmitting}>
                Cancel
              </Button>
              <Button
                variant="primary"
                loading={bulkSubmitting}
                onClick={handleConfirmBulkDelete}
                icon={<Trash2 size={15} strokeWidth={1.5} />}
              >
                Delete {selectedIds.size} booking{selectedIds.size === 1 ? '' : 's'}
              </Button>
            </div>
          </div>
        </Modal>
      )}
      {utrModal && (
        <Modal
          title="Verify Direct UPI Payment"
          size="md"
          onClose={() => !utrBusy && setUtrModal(null)}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14, fontSize: 13 }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, padding: 12, borderRadius: 8, border: '1px solid var(--color-rule)', background: '#f7f7f7' }}>
              <div>
                <div className="entity-cell__sub">Booking / Order</div>
                <strong className="mono">{utrModal.serviceOrderId || String(utrModal._id).slice(-8).toUpperCase()}</strong>
              </div>
              <div>
                <div className="entity-cell__sub">Expected Amount</div>
                <strong className="num">₹{(Number(utrModal.totalPrice || 0)).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>
              </div>
              <div>
                <div className="entity-cell__sub">Submitted UTR</div>
                <strong className="mono">{utrModal.utrNumber}</strong>
              </div>
              <div>
                <div className="entity-cell__sub">Payee UPI ID</div>
                <strong className="mono">{utrModal.upiVpa || '—'}</strong>
              </div>
            </div>

            <label style={{ display: 'flex', alignItems: 'flex-start', gap: 8, fontSize: 13 }}>
              <input
                type="checkbox"
                checked={utrBankConfirmed}
                onChange={(e) => { setUtrBankConfirmed(e.target.checked); if (utrError) setUtrError(''); }}
              />
              <span>
                I confirm that I verified receipt of{' '}
                <strong>₹{(Number(utrModal.totalPrice || 0)).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>{' '}
                for UTR <strong className="mono">{utrModal.utrNumber}</strong> in the company bank statement.
              </span>
            </label>

            <div className="form-field">
              <label htmlFor="bk-utr-reject-reason" className="form-label">Rejection reason (only if rejecting)</label>
              <input
                id="bk-utr-reject-reason"
                type="text"
                className="input-field"
                placeholder="e.g. UTR not found in bank statement"
                value={utrRejectReason}
                onChange={(e) => { setUtrRejectReason(e.target.value); if (utrError) setUtrError(''); }}
              />
            </div>

            {utrError && <ErrorBanner message={utrError} />}

            <div className="modal-actions" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
              <Button variant="danger" loading={utrBusy} disabled={utrBusy} onClick={handleRejectBookingUtr}>
                Reject UTR
              </Button>
              <div style={{ display: 'flex', gap: 8 }}>
                <Button variant="ghost" disabled={utrBusy} onClick={() => setUtrModal(null)}>
                  Cancel
                </Button>
                <Button variant="primary" loading={utrBusy} disabled={utrBusy || !utrBankConfirmed} onClick={handleVerifyBookingUtr}>
                  Approve &amp; Mark Paid
                </Button>
              </div>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
};

export default Bookings;
