import React, { useEffect, useState, useCallback, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import api from '../utils/api';
import ProviderPaymentsView from '../components/finance/ProviderPaymentsView';
import Dropdown from '../components/ui/Dropdown';
import { FieldError } from '../components/ui/FormField';
import { clearFieldError, extractApiFieldErrors, focusFirstInvalidField } from '../utils/formErrors';

const WITHDRAW_FIELD_IDS = {
  amount: 'pw-amount',
  method: 'pw-method',
  details: 'pw-details',
};

const makeIdempotencyKey = () =>
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? `wd-${crypto.randomUUID()}`
    : `wd-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

const ProviderEarningsPage = ({ networkOnline = true, onReturnToRequests, wrapClassName = 'pa-main' }) => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const highlightSettlement = searchParams.get('section') === 'settlement';

  const [withdrawals, setWithdrawals] = useState([]);
  const [withdrawalsLoading, setWithdrawalsLoading] = useState(true);
  const [showWithdraw, setShowWithdraw] = useState(false);
  const [availableOnline, setAvailableOnline] = useState(0);
  const [withdrawLedgerMode, setWithdrawLedgerMode] = useState('LIVE');
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState('Bank Transfer');
  const [details, setDetails] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [refreshSignal, setRefreshSignal] = useState(0);
  const idempotencyKeyRef = useRef('');

  const loadWithdrawals = useCallback(async () => {
    setWithdrawalsLoading(true);
    try {
      const { data } = await api.get('/api/withdrawals/my');
      setWithdrawals(Array.isArray(data) ? data : []);
    } catch {
      /* keep prior state */
    } finally {
      setWithdrawalsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadWithdrawals();
  }, [loadWithdrawals]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;
    const numeric = Number(amount);
    const nextErrors = {};
    if (!Number.isFinite(numeric) || numeric <= 0) {
      nextErrors.amount = 'Enter a valid withdrawal amount.';
    } else if (numeric > availableOnline) {
      nextErrors.amount = 'Amount exceeds your available online payout balance.';
    }
    if (!details.trim()) {
      nextErrors.details = 'Provide your bank or UPI payout details.';
    }
    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      setFormError('');
      focusFirstInvalidField(nextErrors, WITHDRAW_FIELD_IDS);
      return;
    }
    setFieldErrors({});
    setFormError('');
    setSubmitting(true);
    try {
      if (!idempotencyKeyRef.current) {
        idempotencyKeyRef.current = makeIdempotencyKey();
      }
      await api.post('/api/withdrawals', {
        amount: numeric,
        expectedLedgerMode: withdrawLedgerMode,
        method,
        details: details.trim(),
        idempotencyKey: idempotencyKeyRef.current,
      });
      toast.success('Withdrawal request submitted.');
      idempotencyKeyRef.current = '';
      setAmount('');
      setDetails('');
      setShowWithdraw(false);
      await loadWithdrawals();
      setRefreshSignal((s) => s + 1);
    } catch (err) {
      const mapped = extractApiFieldErrors(err, {
        fallbackMessage: 'Unable to submit withdrawal.',
        messageMatchers: [
          { field: 'amount', pattern: /amount|balance|insufficient/i },
          { field: 'details', pattern: /detail|upi|bank|account/i },
          { field: 'method', pattern: /method/i },
        ],
      });
      setFieldErrors(mapped.fieldErrors);
      setFormError(mapped.formError);
      if (Object.keys(mapped.fieldErrors).length > 0) {
        focusFirstInvalidField(mapped.fieldErrors, WITHDRAW_FIELD_IDS);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelWithdrawal = async (withdrawalId) => {
    try {
      await api.post(`/api/withdrawals/${withdrawalId}/cancel`);
      toast.success('Withdrawal cancelled and amount returned to your balance.');
      await loadWithdrawals();
      setRefreshSignal((s) => s + 1);
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Unable to cancel withdrawal.');
    }
  };

  return (
    <div className={wrapClassName}>
      <ProviderPaymentsView
        networkOnline={networkOnline}
        withdrawals={withdrawals}
        withdrawalsLoading={withdrawalsLoading}
        onRefreshWithdrawals={loadWithdrawals}
        highlightSettlement={highlightSettlement}
        refreshSignal={refreshSignal}
        onCancelWithdrawal={handleCancelWithdrawal}
        onOpenWithdraw={(maxOnline, mode) => {
          setWithdrawLedgerMode(mode);
          idempotencyKeyRef.current = makeIdempotencyKey();
          setAvailableOnline(maxOnline);
          setAmount('');
          setFieldErrors({});
          setFormError('');
          setShowWithdraw(true);
        }}
        onReturnToRequests={onReturnToRequests || (() => navigate('/jobs?status=pending'))}
      />

      {showWithdraw && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Request withdrawal"
          className="pf-modal-backdrop"
        >
          <form onSubmit={handleSubmit} className="pf-modal" noValidate>
            <h3 style={{ margin: 0, fontSize: 17, fontWeight: 700 }}>
              Request withdrawal
            </h3>
            <p style={{ margin: 0, fontSize: 12.5, color: '#52525b' }}>
              Available online payout balance: ₹{Number(availableOnline || 0).toFixed(2)}
            </p>
            {withdrawLedgerMode === 'TEST' && <p style={{ margin: 0, fontSize: 12.5, color: '#52525b' }}>This request uses the test ledger; no real funds will be transferred.</p>}
            {formError && <p className="sn-field-error" role="alert">{formError}</p>}
            <label htmlFor="pw-amount" style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 }}>
              Amount (INR)
              <input
                id="pw-amount"
                type="number"
                step="0.01"
                min="1"
                max={availableOnline || undefined}
                aria-invalid={Boolean(fieldErrors.amount)}
                aria-describedby={fieldErrors.amount ? 'pw-amount-err' : undefined}
                className={`pf-input${fieldErrors.amount ? ' is-invalid' : ''}`}
                value={amount}
                onChange={(e) => {
                  setAmount(e.target.value);
                  setFieldErrors((prev) => clearFieldError(prev, 'amount'));
                }}
                required
              />
              <FieldError id="pw-amount-err" error={fieldErrors.amount} />
            </label>
            <label htmlFor="pw-method" style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 }}>
              Method
              <Dropdown
                id="pw-method"
                value={method}
                error={fieldErrors.method}
                onChange={(val) => {
                  setMethod(val);
                  setFieldErrors((prev) => clearFieldError(prev, 'method'));
                }}
                options={['Bank Transfer', 'UPI', 'Wallet']}
              />
            </label>
            <label htmlFor="pw-details" style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 }}>
              Payout details
              <input
                id="pw-details"
                type="text"
                aria-invalid={Boolean(fieldErrors.details)}
                aria-describedby={fieldErrors.details ? 'pw-details-err' : undefined}
                className={`pf-input${fieldErrors.details ? ' is-invalid' : ''}`}
                placeholder="UPI ID or bank account reference"
                value={details}
                onChange={(e) => {
                  setDetails(e.target.value);
                  setFieldErrors((prev) => clearFieldError(prev, 'details'));
                }}
                required
              />
              <FieldError id="pw-details-err" error={fieldErrors.details} />
            </label>
            <div className="pa-req-actions">
              <button
                type="button"
                className="pa-btn pa-btn--outline"
                onClick={() => {
                  idempotencyKeyRef.current = '';
                  setShowWithdraw(false);
                }}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="pa-btn pa-btn--primary"
                disabled={submitting || !networkOnline}
              >
                {submitting ? 'Submitting…' : 'Submit'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

export default ProviderEarningsPage;
