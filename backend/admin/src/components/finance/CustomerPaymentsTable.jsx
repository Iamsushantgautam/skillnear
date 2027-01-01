import React, { useState } from 'react';
import { ChevronDown, ChevronRight, CreditCard, ShieldCheck, XCircle } from 'lucide-react';
import { Link } from 'react-router-dom';
import api from '../../utils/api';
import { formatDateTime } from '../../utils/istTime';
import { formatAdminApiError } from '../../utils/adminErrors';
import { confirmAction, showToast } from '../DialogProvider';
import { FieldError } from '../FormField';
import Button from '../Button';
import Modal from '../Modal';
import AdminDataTable, { AdminRowActions } from '../AdminDataTable';
import StatusBadge from '../StatusBadge';
import { EmptyState } from '../Feedback';
import { formatInr, formatShortId, formatSourceLabel } from './financeFormat';

const LegacyTableShell = ({ children }) => <div className="table-wrap"><table className="ledger-table">{children}</table></div>;

const CustomerPaymentsTable = ({
  payments = [],
  onRefresh,
  compact = false,
}) => {
  const [expandedId, setExpandedId] = useState('');
  const [refundTargetId, setRefundTargetId] = useState('');
  const [refundAmount, setRefundAmount] = useState('');
  const [refundReason, setRefundReason] = useState('');
  const [refundError, setRefundError] = useState('');
  const [refundSaving, setRefundSaving] = useState(false);

  const [utrVerifyTarget, setUtrVerifyTarget] = useState(null);
  const [utrBankConfirmed, setUtrBankConfirmed] = useState(false);
  const [utrModalError, setUtrModalError] = useState('');
  const [utrSubmitting, setUtrSubmitting] = useState(false);

  const [utrRejectTarget, setUtrRejectTarget] = useState(null);
  const [utrRejectReason, setUtrRejectReason] = useState('');

  const handleVerifyUtrSubmit = async (e) => {
    e.preventDefault();
    if (!utrVerifyTarget || utrSubmitting) return;
    if (!utrBankConfirmed) {
      setUtrModalError('Confirm that you checked the actual bank credit and exact amount.');
      return;
    }
    setUtrSubmitting(true);
    setUtrModalError('');
    try {
      await api.post(`/api/admin/billing/bookings/${utrVerifyTarget.bookingId}/verify-utr`, {
        bankReceiptConfirmed: true,
        utrNumber: utrVerifyTarget.utrNumber,
        verifiedAmountPaise: utrVerifyTarget.grossAmountPaise,
      });
      showToast({ message: 'Direct UPI payment verified and marked Paid.', tone: 'success' });
      setUtrVerifyTarget(null);
      setUtrBankConfirmed(false);
      await onRefresh?.();
    } catch (err) {
      setUtrModalError(formatAdminApiError(err, 'Could not verify UTR.'));
    } finally {
      setUtrSubmitting(false);
    }
  };

  const handleRejectUtrSubmit = async (e) => {
    e.preventDefault();
    if (!utrRejectTarget || utrSubmitting) return;
    if (utrRejectReason.trim().length < 5) {
      setUtrModalError('Provide a rejection reason (min 5 characters).');
      return;
    }
    setUtrSubmitting(true);
    setUtrModalError('');
    try {
      await api.post(`/api/admin/billing/bookings/${utrRejectTarget.bookingId}/reject-utr`, {
        reason: utrRejectReason.trim(),
      });
      showToast({ message: 'UTR rejected. Customer/provider can submit a corrected UTR.', tone: 'success' });
      setUtrRejectTarget(null);
      setUtrRejectReason('');
      await onRefresh?.();
    } catch (err) {
      setUtrModalError(formatAdminApiError(err, 'Could not reject UTR.'));
    } finally {
      setUtrSubmitting(false);
    }
  };

  const toggleExpand = (id) => {
    setExpandedId((prev) => (prev === id ? '' : id));
    setRefundTargetId('');
    setRefundError('');
  };

  const handleApproveCash = async (row) => {
    await confirmAction({
      title: 'Confirm cash payment received',
      message: 'Mark this cash booking as paid and synchronize the provider ledger?',
      targetLabel: `#${row.serviceOrderId || formatShortId(row.bookingId)} · ${formatInr(row.grossAmountPaise)}`,
      confirmLabel: 'Confirm paid',
      onConfirm: async () => {
        await api.put(`/api/bookings/${row.bookingId}`, { paymentStatus: 'paid' });
        showToast({ message: 'Cash payment marked as paid.', tone: 'success' });
        await onRefresh?.();
      },
    });
  };

  const handleRecordRefund = async (e, row) => {
    e.preventDefault();
    const maxRefundable = Math.max(0, (row.grossAmountPaise - row.refundedPaise) / 100);
    const num = Number(refundAmount);
    if (!Number.isFinite(num) || num <= 0 || num > maxRefundable) {
      setRefundError(`Enter an amount between ₹0.01 and ₹${maxRefundable.toFixed(2)}.`);
      return;
    }
    if (refundReason.trim().length < 5) {
      setRefundError('Provide a clear audit reason (min 5 characters).');
      return;
    }
    setRefundSaving(true);
    setRefundError('');
    try {
      await api.post(`/api/admin/billing/bookings/${row.bookingId}/refund`, {
        amountInr: num,
        reason: refundReason.trim(),
      });
      showToast({ message: 'Refund adjustment recorded.', tone: 'success' });
      setRefundTargetId('');
      setRefundAmount('');
      setRefundReason('');
      await onRefresh?.();
    } catch (err) {
      setRefundError(formatAdminApiError(err, 'Could not record refund.'));
    } finally {
      setRefundSaving(false);
    }
  };

  if (payments.length === 0) {
    return (
      <EmptyState
        icon={<CreditCard size={26} strokeWidth={1.5} />}
        title="No matching customer payments"
        description="Adjust your search, method, status, or date filters."
      />
    );
  }

  const TableShell = compact ? LegacyTableShell : AdminDataTable;
  return (
    <>
    <TableShell label="Customer payments">
        <thead>
          <tr>
            <th style={{ width: 32 }} aria-label="Expand" />
            <th>Booking / Order</th>
            {!compact && <th>Customer</th>}
            <th>Provider</th>
            <th className="is-right">Gross</th>
            <th>Method / Source</th>
            <th>Reference</th>
            <th>Status</th>
            <th>Date</th>
            {!compact && <th className="is-right">Actions</th>}
          </tr>
        </thead>
        <tbody>
          {payments.map((row) => {
            const isOpen = expandedId === row.bookingId;
            return (
              <React.Fragment key={row.bookingId}>
                <tr
                  className={`fin-expand-row${isOpen ? ' is-open' : ''}`}
                  onClick={() => toggleExpand(row.bookingId)}
                  role="button"
                  tabIndex={0}
                  aria-expanded={isOpen}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      toggleExpand(row.bookingId);
                    }
                  }}
                >
                  <td>
                    {isOpen ? (
                      <ChevronDown size={15} strokeWidth={1.7} aria-hidden="true" />
                    ) : (
                      <ChevronRight size={15} strokeWidth={1.7} aria-hidden="true" />
                    )}
                  </td>
                  <td className="cell-primary">
                    <div className="entity-cell__text">
                      <span className="entity-cell__title mono">
                        {row.serviceOrderId || `#${formatShortId(row.bookingId)}`}
                      </span>
                      <span className="entity-cell__sub">{row.serviceTitle}</span>
                    </div>
                  </td>
                  {!compact && (
                    <td data-label="Customer">
                      <div className="entity-cell__text">
                        <span className="entity-cell__title">{row.customer?.name || 'Customer'}</span>
                        {row.customer?.email && (
                          <span className="entity-cell__sub">{row.customer.email}</span>
                        )}
                      </div>
                    </td>
                  )}
                  <td data-label="Provider">
                    <div className="entity-cell__text">
                      <span className="entity-cell__title">{row.provider?.name || 'Provider'}</span>
                      {row.provider?.email && (
                        <span className="entity-cell__sub">{row.provider.email}</span>
                      )}
                    </div>
                  </td>
                  <td data-label="Gross" className="num is-right text-strong">
                    <div>{formatInr(row.grossAmountPaise)}</div>
                    {row.refundedPaise > 0 && (
                      <span className="entity-cell__sub">−{formatInr(row.refundedPaise)} refunded</span>
                    )}
                  </td>
                  <td data-label="Method">
                    <div className="entity-cell__text">
                      <span className="entity-cell__title">{row.paymentMethod}</span>
                      <span className="entity-cell__sub">{formatSourceLabel(row.source)}</span>
                    </div>
                  </td>
                  <td data-label="Reference" className="mono text-muted">
                    {row.paymentReference ? formatShortId(row.paymentReference, 14) : '—'}
                  </td>
                  <td data-label="Status">
                    <div className="entity-cell__text" style={{ gap: 2 }}>
                      <StatusBadge
                        status={row.paymentStatus}
                        label={
                          row.paymentStatus === 'paid'
                            ? 'Paid'
                            : row.utrStatus === 'PENDING_VERIFICATION'
                            ? 'Pending Verification'
                            : undefined
                        }
                      />
                      {row.utrStatus === 'PENDING_VERIFICATION' && row.utrNumber && (
                        <span className="entity-cell__sub mono" style={{ fontSize: 11 }}>
                          UTR: {row.utrNumber}
                        </span>
                      )}
                    </div>
                  </td>
                  <td data-label="Date" className="num text-muted">
                    {row.date ? formatDateTime(row.date) : '—'}
                  </td>
                  {!compact && <td className="is-right" onClick={event => event.stopPropagation()}>
                    <div className="row-actions" style={{ justifyContent: 'flex-end', alignItems: 'center', gap: 6 }}>
                      {row.canVerifyUtr && (
                        <Button
                          size="sm"
                          variant="primary"
                          icon={<ShieldCheck size={13} />}
                          onClick={() => {
                            setUtrVerifyTarget(row);
                            setUtrBankConfirmed(false);
                            setUtrModalError('');
                          }}
                        >
                          Verify UTR
                        </Button>
                      )}
                      <AdminRowActions label="Payment actions" items={[
                        { label: isOpen ? 'Hide details' : 'View details', onClick: () => toggleExpand(row.bookingId) },
                        row.canVerifyUtr && { label: 'Verify UTR', icon: <ShieldCheck size={14} />, onClick: () => {
                          setUtrVerifyTarget(row); setUtrBankConfirmed(false); setUtrModalError('');
                        }},
                        row.canVerifyUtr && { label: 'Reject UTR', icon: <XCircle size={14} />, danger: true, onClick: () => {
                          setUtrRejectTarget(row); setUtrRejectReason(''); setUtrModalError('');
                        }},
                        row.canApproveCash && { label: 'Confirm cash paid', icon: <ShieldCheck size={14} />, onClick: () => handleApproveCash(row) },
                        row.canRefund && { label: 'Record refund', onClick: () => {
                          setExpandedId(row.bookingId); setRefundTargetId(row.bookingId);
                          setRefundAmount(((row.grossAmountPaise - row.refundedPaise) / 100).toFixed(2));
                          setRefundReason(''); setRefundError('');
                        }},
                      ]} />
                    </div>
                  </td>}
                </tr>

                {isOpen && (
                  <tr className="fin-detail-row">
                    <td colSpan={compact ? 8 : 10}>
                      <div className="fin-detail-grid">
                        <div className="fin-detail-col">
                          <h4 className="fin-detail-heading">Payment breakdown</h4>
                          <dl className="fin-kv-list">
                            <div>
                              <dt>Subtotal</dt>
                              <dd className="num">{formatInr(row.subtotalPaise)}</dd>
                            </div>
                            {row.discountPaise > 0 && (
                              <div>
                                <dt>Discount</dt>
                                <dd className="num">−{formatInr(row.discountPaise)}</dd>
                              </div>
                            )}
                            {row.breakdown ? (
                              <>
                                <div>
                                  <dt>Provider net earnings</dt>
                                  <dd className="num">{formatInr(row.breakdown.netEarningsPaise)}</dd>
                                </div>
                                <div>
                                  <dt>Commission &amp; fees</dt>
                                  <dd className="num">{formatInr(row.breakdown.commissionAndFeesPaise)}</dd>
                                </div>
                                <div>
                                  <dt>Taxes (in company due)</dt>
                                  <dd className="num">{formatInr(row.breakdown.taxesInCompanyDuePaise)}</dd>
                                </div>
                                {row.breakdown.taxesOutsideDuePaise > 0 && (
                                  <div>
                                    <dt>Taxes (outside due)</dt>
                                    <dd className="num">{formatInr(row.breakdown.taxesOutsideDuePaise)}</dd>
                                  </div>
                                )}
                                {row.breakdown.otherChargesOutsideDuePaise > 0 && (
                                  <div>
                                    <dt>Other customer charges</dt>
                                    <dd className="num">{formatInr(row.breakdown.otherChargesOutsideDuePaise)}</dd>
                                  </div>
                                )}
                                {row.breakdown.roundingOrUnclassifiedPaise !== 0 && (
                                  <div>
                                    <dt>Rounding / unclassified</dt>
                                    <dd className="num">{formatInr(row.breakdown.roundingOrUnclassifiedPaise)}</dd>
                                  </div>
                                )}
                              </>
                            ) : (
                              <div>
                                <dt>Taxes &amp; fees</dt>
                                <dd className="num">{formatInr(row.taxPaise + row.platformFeePaise)}</dd>
                              </div>
                            )}
                            <div className="fin-kv-total">
                              <dt>Gross total</dt>
                              <dd className="num">{formatInr(row.grossAmountPaise)}</dd>
                            </div>
                          </dl>
                        </div>

                        <div className="fin-detail-col">
                          <h4 className="fin-detail-heading">Invoice &amp; references</h4>
                          <dl className="fin-kv-list">
                            <div>
                              <dt>Booking ID</dt>
                              <dd className="mono">{row.bookingId}</dd>
                            </div>
                            {row.utrNumber && (
                              <div>
                                <dt>UPI UTR</dt>
                                <dd className="mono">{row.utrNumber}</dd>
                              </div>
                            )}
                            {row.upiVpa && (
                              <div>
                                <dt>Payee UPI ID</dt>
                                <dd className="mono">{row.upiVpa}</dd>
                              </div>
                            )}
                            {row.paymentReference && row.paymentReference !== row.utrNumber && (
                              <div>
                                <dt>Payment ref</dt>
                                <dd className="mono">{row.paymentReference}</dd>
                              </div>
                            )}
                            {row.gatewayOrderId && (
                              <div>
                                <dt>Gateway order</dt>
                                <dd className="mono">{row.gatewayOrderId}</dd>
                              </div>
                            )}
                            <div>
                              <dt>Invoice</dt>
                              <dd>
                                {row.invoice ? (
                                  <span className="mono">
                                    {row.invoice.invoiceNumber} ({row.invoice.status})
                                  </span>
                                ) : (
                                  'Not issued'
                                )}
                              </dd>
                            </div>
                            <div>
                              <dt>Booking status</dt>
                              <dd style={{ textTransform: 'capitalize' }}>
                                {row.bookingStatus.replace(/_/g, ' ')}
                              </dd>
                            </div>
                          </dl>
                          <div className="fin-detail-links">
                            {row.provider?._id && (
                              <Link
                                to={`/finance/settlements?providerId=${row.provider._id}&mode=${row.ledgerMode}`}
                                className="fin-inline-link"
                                onClick={(e) => e.stopPropagation()}
                              >
                                Provider statement
                              </Link>
                            )}
                            <Link
                              to={`/finance/audit?search=${encodeURIComponent(row.serviceOrderId || row.bookingId)}&mode=${row.ledgerMode}`}
                              className="fin-inline-link"
                              onClick={(e) => e.stopPropagation()}
                            >
                              View audit entries
                            </Link>
                          </div>
                        </div>

                        <div className="fin-detail-col">
                          <h4 className="fin-detail-heading">Refunds &amp; actions</h4>
                          {row.refundEntries?.length > 0 ? (
                            <ul className="fin-refund-list">
                              {row.refundEntries.map((r) => (
                                <li key={r._id}>
                                  <strong className="num">{formatInr(r.amountPaise)}</strong>
                                  <span> · {formatDateTime(r.createdAt)}</span>
                                  {r.transactionRef && <span className="mono"> · {r.transactionRef}</span>}
                                  {r.notes && <div className="entity-cell__sub">{r.notes}</div>}
                                </li>
                              ))}
                            </ul>
                          ) : (
                            <p className="entity-cell__sub" style={{ margin: '0 0 10px' }}>
                              No refund adjustments recorded for this booking.
                            </p>
                          )}

                          {compact && <div className="row-actions" style={{ justifyContent: 'flex-start', flexWrap: 'wrap' }}>
                            {row.canApproveCash && (
                              <Button
                                size="sm"
                                variant="success"
                                icon={<ShieldCheck size={14} />}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleApproveCash(row);
                                }}
                              >
                                Confirm cash paid
                              </Button>
                            )}
                            {row.canRefund && refundTargetId !== row.bookingId && (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setRefundTargetId(row.bookingId);
                                  setRefundAmount(
                                    ((row.grossAmountPaise - row.refundedPaise) / 100).toFixed(2)
                                  );
                                  setRefundReason('');
                                  setRefundError('');
                                }}
                              >
                                Record refund
                              </Button>
                            )}
                          </div>}

                          {refundTargetId === row.bookingId && (
                            <form
                              onSubmit={(e) => handleRecordRefund(e, row)}
                              onClick={(e) => e.stopPropagation()}
                              className="fin-refund-form"
                              noValidate
                            >
                              <div className="form-field">
                                <label className="form-label" htmlFor={`rf-amt-${row.bookingId}`}>
                                  Refund amount (₹)
                                </label>
                                <input
                                  id={`rf-amt-${row.bookingId}`}
                                  type="number"
                                  step="0.01"
                                  min="0.01"
                                  className="input-field num"
                                  value={refundAmount}
                                  onChange={(e) => setRefundAmount(e.target.value)}
                                />
                              </div>
                              <div className="form-field">
                                <label className="form-label" htmlFor={`rf-rsn-${row.bookingId}`}>
                                  Audit reason
                                </label>
                                <input
                                  id={`rf-rsn-${row.bookingId}`}
                                  type="text"
                                  className="input-field"
                                  placeholder="Reason (min 5 characters)"
                                  value={refundReason}
                                  onChange={(e) => setRefundReason(e.target.value)}
                                />
                              </div>
                              {refundError && <FieldError error={refundError} />}
                              <div className="row-actions" style={{ justifyContent: 'flex-start' }}>
                                <Button size="sm" type="submit" variant="primary" loading={refundSaving}>
                                  Save refund
                                </Button>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  onClick={() => setRefundTargetId('')}
                                >
                                  Cancel
                                </Button>
                              </div>
                            </form>
                          )}
                        </div>
                      </div>
                    </td>
                  </tr>
                )}
              </React.Fragment>
            );
          })}
        </tbody>
    </TableShell>

    {utrVerifyTarget && (
      <Modal
        title="Verify Direct UPI Payment"
        onClose={() => { if (!utrSubmitting) { setUtrVerifyTarget(null); setUtrModalError(''); } }}
      >
        <form onSubmit={handleVerifyUtrSubmit} className="auth-form" noValidate>
          <dl className="fin-kv-list">
            <div>
              <dt>Booking</dt>
              <dd className="mono">{utrVerifyTarget.serviceOrderId || formatShortId(utrVerifyTarget.bookingId)}</dd>
            </div>
            <div>
              <dt>Submitted UTR</dt>
              <dd className="mono text-strong">{utrVerifyTarget.utrNumber}</dd>
            </div>
            {utrVerifyTarget.upiVpa && (
              <div>
                <dt>Payee UPI ID</dt>
                <dd className="mono">{utrVerifyTarget.upiVpa}</dd>
              </div>
            )}
            <div>
              <dt>Expected Amount</dt>
              <dd className="num text-strong">{formatInr(utrVerifyTarget.grossAmountPaise)}</dd>
            </div>
          </dl>
          <label style={{ display: 'flex', alignItems: 'flex-start', gap: 8, fontSize: 13 }}>
            <input
              type="checkbox"
              checked={utrBankConfirmed}
              onChange={(e) => { setUtrBankConfirmed(e.target.checked); if (utrModalError) setUtrModalError(''); }}
            />
            <span>
              I confirm that I verified receipt of <strong>{formatInr(utrVerifyTarget.grossAmountPaise)}</strong> for UTR <strong className="mono">{utrVerifyTarget.utrNumber}</strong> in the company bank statement.
            </span>
          </label>
          {utrModalError && <FieldError error={utrModalError} />}
          <div className="modal-actions">
            <Button variant="ghost" onClick={() => setUtrVerifyTarget(null)}>Cancel</Button>
            <Button type="submit" variant="primary" loading={utrSubmitting} disabled={!utrBankConfirmed || utrSubmitting}>
              Approve &amp; Mark Paid
            </Button>
          </div>
        </form>
      </Modal>
    )}

    {utrRejectTarget && (
      <Modal
        title="Reject Submitted UTR"
        onClose={() => { if (!utrSubmitting) { setUtrRejectTarget(null); setUtrModalError(''); } }}
      >
        <form onSubmit={handleRejectUtrSubmit} className="auth-form" noValidate>
          <p className="entity-cell__sub" style={{ margin: 0 }}>
            Rejecting UTR <strong className="mono">{utrRejectTarget.utrNumber}</strong> keeps the booking pending so the customer or provider can submit a corrected reference.
          </p>
          <div className="form-field">
            <label htmlFor="cp-utr-reject-reason" className="form-label">Rejection reason</label>
            <input
              id="cp-utr-reject-reason"
              type="text"
              className="input-field"
              placeholder="e.g. UTR not found in bank statement"
              value={utrRejectReason}
              onChange={(e) => { setUtrRejectReason(e.target.value); if (utrModalError) setUtrModalError(''); }}
            />
          </div>
          {utrModalError && <FieldError error={utrModalError} />}
          <div className="modal-actions">
            <Button variant="ghost" onClick={() => setUtrRejectTarget(null)}>Cancel</Button>
            <Button type="submit" variant="danger" loading={utrSubmitting} disabled={utrSubmitting}>
              Reject UTR
            </Button>
          </div>
        </form>
      </Modal>
    )}
    </>
  );
};

export default CustomerPaymentsTable;
