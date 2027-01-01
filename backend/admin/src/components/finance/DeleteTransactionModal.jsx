import React, { useEffect, useState, useRef } from 'react';
import api from '../../utils/api';
import { formatAdminApiError } from '../../utils/adminErrors';
import Modal from '../Modal';
import Button from '../Button';
import Dropdown from '../Dropdown';
import StatusBadge from '../StatusBadge';
import { LoadingState, ErrorBanner } from '../Feedback';
import { FieldError } from '../FormField';
import { formatInr } from './financeFormat';

const makeOpId = (sourceType, id) =>
  `txdel-${String(sourceType || '').toLowerCase()}-${String(id || '')}-${Date.now()}`;

const MODE_LABELS = {
  VERIFIED_REFUND: 'Verified refund (funds returned to payer)',
  VERIFIED_RECOVERY: 'Verified recovery (bank/UPI bounce or clawback)',
  AUTHORIZED_CORRECTION: 'Authorized financial correction (audit record)',
};

const DeleteTransactionModal = ({ sourceType, transactionId, onClose, onDeleted }) => {
  const [preview, setPreview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [submitError, setSubmitError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [confirmationMode, setConfirmationMode] = useState('');
  const [externalReference, setExternalReference] = useState('');
  const [initiateRefund, setInitiateRefund] = useState(false);
  const [returnToBalance, setReturnToBalance] = useState(false);
  const [reason, setReason] = useState('');
  const opIdRef = useRef(makeOpId(sourceType, transactionId));

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError('');
    api
      .get(`/api/admin/billing/transactions/${encodeURIComponent(sourceType)}/${encodeURIComponent(transactionId)}/deletion-preview`)
      .then(({ data }) => {
        if (cancelled) return;
        setPreview(data);
        const firstMode = Array.isArray(data?.allowedConfirmationModes)
          ? data.allowedConfirmationModes[0] || ''
          : '';
        setConfirmationMode(firstMode);
        setInitiateRefund(Boolean(firstMode === 'VERIFIED_REFUND' && data?.canInitiateGatewayRefund));
        setReturnToBalance(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setLoadError(formatAdminApiError(err, 'Could not inspect transaction deletion impact.'));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [sourceType, transactionId]);

  const handleConfirm = async (e) => {
    e.preventDefault();
    if (!preview || submitting) return;
    setSubmitError('');

    const needsLongReason = preview.requiresConfirmation && preview.sourceType !== 'LEDGER_ADJUSTMENT';
    const minLen = needsLongReason ? 10 : preview.sourceType === 'LEDGER_ADJUSTMENT' ? 5 : 0;
    if (reason.trim().length < minLen) {
      setSubmitError(`Provide an audit reason (minimum ${minLen} characters).`);
      return;
    }
    if (confirmationMode === 'VERIFIED_REFUND' && !initiateRefund && !externalReference.trim()) {
      setSubmitError('Provide the verified refund reference ID, or choose to initiate a Razorpay refund.');
      return;
    }
    if (confirmationMode === 'VERIFIED_RECOVERY' && !externalReference.trim()) {
      setSubmitError('Provide the verified bank/UPI recovery reference ID.');
      return;
    }

    setSubmitting(true);
    try {
      const { data } = await api.delete(
        `/api/admin/billing/transactions/${encodeURIComponent(preview.sourceType)}/${encodeURIComponent(preview.id)}`,
        {
          data: {
            reason: reason.trim(),
            confirmationMode,
            externalReference: externalReference.trim(),
            initiateRefund: Boolean(confirmationMode === 'VERIFIED_REFUND' && initiateRefund),
            returnToBalance: Boolean(confirmationMode === 'VERIFIED_RECOVERY' || returnToBalance),
            operationId: opIdRef.current,
          },
        }
      );
      await onDeleted?.(data);
    } catch (err) {
      setSubmitError(formatAdminApiError(err, 'Transaction could not be removed safely.'));
    } finally {
      setSubmitting(false);
    }
  };

  const impact = preview?.impact || {};

  return (
    <Modal title="Remove / Reverse Transaction" onClose={onClose} size="lg">
      {loading ? (
        <LoadingState label="Checking linked ledger entries and balance impact…" />
      ) : loadError ? (
        <div className="page-stack">
          <ErrorBanner message={loadError} />
          <div className="modal-actions">
            <Button variant="ghost" onClick={onClose}>Close</Button>
          </div>
        </div>
      ) : preview ? (
        <form onSubmit={handleConfirm} className="auth-form" noValidate>
          <div className="fin-stmt-kpis" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }}>
            <div>
              <span>Type / Environment</span>
              <strong>{preview.sourceType.replace(/_/g, ' ')} · {preview.ledgerMode}</strong>
            </div>
            <div>
              <span>Amount</span>
              <strong className="num">{formatInr(preview.amountPaise)}</strong>
            </div>
            <div>
              <span>Reference</span>
              <strong className="mono">{preview.reference}</strong>
            </div>
            <div>
              <span>Status / Linked ledger rows</span>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 2 }}>
                <StatusBadge status={String(preview.status || '').toLowerCase()} label={preview.status} />
                <span style={{ fontSize: 12, color: '#52525b' }}>
                  {preview.linkedLedgerCount} linked row(s)
                </span>
              </div>
            </div>
          </div>

          <div className={`fin-anomaly${preview.hasBalanceImpact ? ' is-warning' : ''}`}>
            {preview.summaryMessage}
          </div>

          {(impact.duesRestorePaise > 0 ||
            impact.companyReceivedReducePaise > 0 ||
            impact.reservedPayoutReleasePaise > 0 ||
            impact.withdrawnPaidReducePaise > 0 ||
            impact.netEarningsDeltaPaise !== 0 ||
            impact.payoutBalanceDeltaPaise !== 0) && (
            <dl className="fin-kv-list" style={{ padding: '6px 0' }}>
              {impact.duesRestorePaise !== 0 && (
                <div>
                  <dt>Outstanding dues change</dt>
                  <dd className="num">{impact.duesRestorePaise > 0 ? '+' : ''}{formatInr(impact.duesRestorePaise)}</dd>
                </div>
              )}
              {impact.companyReceivedReducePaise !== 0 && (
                <div>
                  <dt>Paid to SkillNear change</dt>
                  <dd className="num">−{formatInr(impact.companyReceivedReducePaise)}</dd>
                </div>
              )}
              {impact.reservedPayoutReleasePaise > 0 && (
                <div>
                  <dt>Reserved payout released</dt>
                  <dd className="num">{formatInr(impact.reservedPayoutReleasePaise)}</dd>
                </div>
              )}
              {impact.withdrawnPaidReducePaise > 0 && (
                <div>
                  <dt>Paid withdrawal total change</dt>
                  <dd className="num">−{formatInr(impact.withdrawnPaidReducePaise)}</dd>
                </div>
              )}
              {impact.netEarningsDeltaPaise !== 0 && (
                <div>
                  <dt>Net earnings change</dt>
                  <dd className="num">{impact.netEarningsDeltaPaise > 0 ? '+' : ''}{formatInr(impact.netEarningsDeltaPaise)}</dd>
                </div>
              )}
              {impact.payoutBalanceDeltaPaise !== 0 && (
                <div>
                  <dt>Available payout change</dt>
                  <dd className="num">{impact.payoutBalanceDeltaPaise > 0 ? '+' : ''}{formatInr(impact.payoutBalanceDeltaPaise)}</dd>
                </div>
              )}
            </dl>
          )}

          {preview.alreadyDeleted && (
            <div className="fin-anomaly">
              This transaction is already deleted/reversed. Running cleanup again is a safe no-op.
            </div>
          )}

          {!preview.alreadyDeleted && preview.allowedConfirmationModes?.length > 0 && (
            <div className="form-field">
              <label className="form-label">Reversal authorization mode</label>
              <Dropdown
                value={confirmationMode}
                onChange={(val) => {
                  setConfirmationMode(val);
                  setInitiateRefund(Boolean(val === 'VERIFIED_REFUND' && preview.canInitiateGatewayRefund));
                  setReturnToBalance(false);
                  setSubmitError('');
                }}
                options={preview.allowedConfirmationModes.map((m) => ({
                  value: m,
                  label: MODE_LABELS[m] || m,
                }))}
              />
            </div>
          )}

          {!preview.alreadyDeleted && confirmationMode === 'VERIFIED_REFUND' && preview.canInitiateGatewayRefund && (
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
              <input
                type="checkbox"
                checked={initiateRefund}
                onChange={(e) => setInitiateRefund(e.target.checked)}
              />
              Initiate official Razorpay refund before reversing ledger
            </label>
          )}

          {!preview.alreadyDeleted &&
            ((confirmationMode === 'VERIFIED_REFUND' && !initiateRefund) ||
              confirmationMode === 'VERIFIED_RECOVERY') && (
              <div className="form-field">
                <label htmlFor="tx-del-ref" className="form-label">
                  {confirmationMode === 'VERIFIED_REFUND'
                    ? 'Verified refund reference ID'
                    : 'Verified bank / UPI recovery reference ID'}
                </label>
                <input
                  id="tx-del-ref"
                  type="text"
                  className="input-field mono"
                  placeholder="Gateway refund ID or UTR reference"
                  value={externalReference}
                  onChange={(e) => setExternalReference(e.target.value)}
                />
              </div>
            )}

          {!preview.alreadyDeleted &&
            preview.sourceType === 'WITHDRAWAL' &&
            confirmationMode === 'AUTHORIZED_CORRECTION' && (
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
                <input
                  type="checkbox"
                  checked={returnToBalance}
                  onChange={(e) => setReturnToBalance(e.target.checked)}
                />
                Return funds to provider&apos;s withdrawable balance (only if funds were NOT actually paid out)
              </label>
            )}

          {!preview.alreadyDeleted && (
            <div className="form-field">
              <label htmlFor="tx-del-reason" className="form-label">
                Audit reason{preview.requiresConfirmation ? ' (required)' : ' (optional)'}
              </label>
              <input
                id="tx-del-reason"
                type="text"
                className="input-field"
                placeholder={
                  preview.requiresConfirmation
                    ? 'Explain why this transaction is reversed (min 10 chars)'
                    : 'Optional note stored in Finance Audit'
                }
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </div>
          )}

          {submitError && <FieldError error={submitError} />}

          <div className="modal-actions">
            <Button variant="ghost" onClick={onClose}>Cancel</Button>
            {!preview.alreadyDeleted && (
              <Button type="submit" variant="danger" loading={submitting} disabled={submitting}>
                {preview.hasBalanceImpact ? 'Reverse & Remove' : 'Remove Transaction'}
              </Button>
            )}
          </div>
        </form>
      ) : null}
    </Modal>
  );
};

export default DeleteTransactionModal;
