import React, { useCallback, useEffect, useState } from 'react';
import { Banknote, CreditCard, CheckCircle2, RefreshCw, AlertCircle, Clock, Copy } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../../utils/api';
import { formatMoney } from '../../utils/serviceOptions';
import SlideToConfirmBooking from './SlideToConfirmBooking';

const formatCountdown = (expiresAtIso, nowMs) => {
  if (!expiresAtIso) return '';
  const diffSec = Math.max(0, Math.floor((new Date(expiresAtIso).getTime() - nowMs) / 1000));
  const mins = Math.floor(diffSec / 60);
  const secs = diffSec % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
};

/**
 * Post-completion payment collection panel shown strictly to the assigned provider
 * (or admin) after service status is completed/delivered.
 *
 * - Cash: confirmation checkbox + Slide to Mark as Paid
 * - Online: Direct UPI QR (from backend UPI_MERCHANT_VPA) + exact locked payable amount
 *   + UTR submission. Payment remains Pending Verification until an admin verifies the
 *   actual bank credit and exact amount.
 */
const CollectPaymentPanel = ({ booking, networkOnline = true, onUpdated }) => {
  const bookingId = booking?._id;
  const rawStatus = String(booking?.status || '').toLowerCase();
  const isCompleted = rawStatus === 'completed' || rawStatus === 'delivered';

  const [state, setState] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [mode, setMode] = useState('cash'); // 'cash' | 'online'
  const [cashConfirmed, setCashConfirmed] = useState(false);
  const [utrInput, setUtrInput] = useState('');
  const [utrError, setUtrError] = useState('');
  const [generatingQr, setGeneratingQr] = useState(false);
  const [settling, setSettling] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const loadState = useCallback(async () => {
    if (!bookingId || !isCompleted) return;
    setError('');
    try {
      const { data } = await api.get(`/api/bookings/${bookingId}/collection`);
      setState(data);
      if (data?.utrStatus === 'PENDING_VERIFICATION' && data?.paymentMode === 'Online') {
        setMode('online');
      }
    } catch (err) {
      setError(err?.response?.data?.message || 'Unable to load payment collection details.');
    } finally {
      setLoading(false);
    }
  }, [bookingId, isCompleted]);

  useEffect(() => {
    if (!bookingId || !isCompleted) return undefined;
    setLoading(true);
    loadState();

    const onFocus = () => loadState();
    const onOnline = () => loadState();
    window.addEventListener('focus', onFocus);
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('online', onOnline);
    };
  }, [bookingId, isCompleted, loadState]);

  const activeQr = state?.qr || null;
  const isQrExpiredLocal =
    Boolean(activeQr?.expiresAt) &&
    new Date(activeQr.expiresAt).getTime() <= nowMs &&
    activeQr?.status !== 'verified';
  const qrStatus = isQrExpiredLocal ? 'expired' : activeQr?.status || '';

  const shouldTick =
    Boolean(activeQr?.expiresAt) &&
    activeQr.status === 'pending' &&
    !state?.isSettled &&
    state?.utrStatus !== 'PENDING_VERIFICATION';

  useEffect(() => {
    if (!shouldTick) return undefined;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [shouldTick]);

  const handleGenerateQr = useCallback(
    async (forceNew = false) => {
      if (!bookingId || generatingQr || settling || !networkOnline) return;
      setGeneratingQr(true);
      setError('');
      try {
        const { data } = await api.post(`/api/bookings/${bookingId}/collection/qr`, { forceNew });
        setState((prev) => ({ ...(prev || {}), qr: data.qr, upiVpa: data.qr?.upiVpa || prev?.upiVpa || '', upiConfigured: true }));
        setNowMs(Date.now());
      } catch (err) {
        const msg = err?.response?.data?.message || 'Could not generate Direct UPI QR code.';
        setError(msg);
      } finally {
        setGeneratingQr(false);
      }
    },
    [bookingId, generatingQr, settling, networkOnline]
  );

  // Automatically load the Direct UPI QR when Online is selected and company UPI is configured
  useEffect(() => {
    if (
      mode !== 'online' ||
      !isCompleted ||
      !state ||
      state.isSettled ||
      state.utrStatus === 'PENDING_VERIFICATION' ||
      !state.otpVerified ||
      !state.upiConfigured
    ) {
      return;
    }
    if (!activeQr || qrStatus === 'expired' || qrStatus === 'failed') {
      if (!generatingQr && !error && networkOnline) {
        handleGenerateQr(false);
      }
    }
  }, [mode, isCompleted, state, activeQr, qrStatus, generatingQr, error, networkOnline, handleGenerateQr]);

  const handleCopyVpa = async (vpa) => {
    if (!vpa) return;
    try {
      await navigator.clipboard.writeText(vpa);
      toast.success('UPI ID copied.');
    } catch {
      toast.error('Could not copy UPI ID.');
    }
  };

  const handleSubmitUtr = async (e) => {
    e.preventDefault();
    if (!bookingId || settling || !networkOnline) return;
    const cleaned = String(utrInput || '').trim().toUpperCase();
    if (!/^[A-Z0-9]{6,35}$/.test(cleaned)) {
      setUtrError('Enter a valid UTR / RRN (6 to 35 letters or digits).');
      return;
    }
    setSettling(true);
    setUtrError('');
    setError('');
    try {
      const { data } = await api.post(`/api/bookings/${bookingId}/collection/utr`, {
        utrNumber: cleaned,
      });
      toast.success(
        data?.alreadySubmitted
          ? 'This UTR is already awaiting admin verification.'
          : 'UTR submitted. Payment stays pending until admin verifies bank credit.'
      );
      setUtrInput('');
      await loadState();
      onUpdated?.();
    } catch (err) {
      const msg = err?.response?.data?.message || 'Could not submit UTR reference.';
      setUtrError(msg);
      toast.error(msg);
    } finally {
      setSettling(false);
    }
  };

  const handleConfirmCash = async () => {
    if (!bookingId || !cashConfirmed || settling || !networkOnline) return;
    setSettling(true);
    setError('');
    try {
      await api.post(`/api/bookings/${bookingId}/confirm-cash-payment`, {
        cashReceivedConfirmed: true,
      });
      toast.success('Cash payment confirmed and settled.');
      await loadState();
      onUpdated?.();
    } catch (err) {
      const msg = err?.response?.data?.message || 'Could not confirm cash payment.';
      setError(msg);
      toast.error(msg);
    } finally {
      setSettling(false);
    }
  };

  if (!isCompleted) return null;

  if (loading && !state) {
    return (
      <section className="pa-card" aria-label="Collect payment" style={{ gap: 8 }}>
        <h3 style={{ margin: 0, fontSize: 15, fontWeight: 700 }}>Collect Payment</h3>
        <p style={{ margin: 0, fontSize: 13, color: '#666970' }}>Loading final payable amount…</p>
      </section>
    );
  }

  if (state?.isSettled) {
    const refText = state.paymentReference || state.utrNumber || '';
    const earnings = state.earnings || null;
    const currency = state.currency || 'INR';

    return (
      <section
        className="pa-card"
        aria-label="Payment status"
        style={{
          borderColor: '#bbf7d0',
          background: '#f0fdf4',
          gap: 10,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <CheckCircle2 size={18} color="#166534" aria-hidden="true" />
            <h3 style={{ margin: 0, fontSize: 15, fontWeight: 700, color: '#166534' }}>
              Paid
            </h3>
          </div>
          {state.paymentMode && state.paymentMode !== 'Pending' && (
            <span style={{ fontSize: 12, fontWeight: 600, color: '#166534' }}>
              {state.paymentMode}
            </span>
          )}
        </div>

        <p style={{ margin: 0, fontSize: 13, color: '#444444', overflowWrap: 'anywhere' }}>
          {`Verified via ${state.paymentMode || state.paymentMethod || 'recorded payment'}${refText ? ` · Ref: ${refText}` : ''}.`}
        </p>

        {earnings && (
          <div
            style={{
              borderTop: '1px solid #bbf7d0',
              paddingTop: 8,
              display: 'flex',
              flexDirection: 'column',
              gap: 4,
              fontSize: 12.5,
              color: '#1f2937',
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>Your Net Earnings</span>
              <strong>{formatMoney(earnings.netEarningsPaise / 100, currency)}</strong>
            </div>
            {earnings.companyChargesPaise > 0 && (
              <div style={{ display: 'flex', justifyContent: 'space-between', color: '#4b5563' }}>
                <span>Company Charges</span>
                <span>{formatMoney(earnings.companyChargesPaise / 100, currency)}</span>
              </div>
            )}
            {earnings.priorDueOffsetPaise > 0 && (
              <div style={{ display: 'flex', justifyContent: 'space-between', color: '#4b5563' }}>
                <span>Prior Dues Recovered</span>
                <span>{formatMoney(earnings.priorDueOffsetPaise / 100, currency)}</span>
              </div>
            )}
            {earnings.onlinePayoutCreditedPaise > 0 && (
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>Credited to Payout Balance</span>
                <strong>{formatMoney(earnings.onlinePayoutCreditedPaise / 100, currency)}</strong>
              </div>
            )}
          </div>
        )}
      </section>
    );
  }

  const amountPaise = Number(state?.amountDuePaise || 0);
  const formattedAmount = formatMoney(amountPaise / 100, state?.currency || 'INR');
  const otpMissing = state && !state.otpVerified;
  const upiConfigured = Boolean(state?.upiConfigured);
  const isUtrPending = state?.utrStatus === 'PENDING_VERIFICATION' && Boolean(state?.utrNumber);
  const isUtrRejected = state?.utrStatus === 'REJECTED';
  const displayVpa = activeQr?.upiVpa || state?.upiVpa || '';

  return (
    <section className="pa-card" aria-label="Collect payment" style={{ gap: 12 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 12 }}>
        <div>
          <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: '#111111' }}>Collect Payment</h3>
          <span style={{ fontSize: 12, color: '#b45309', fontWeight: 600 }}>
            {isUtrPending ? 'Pending Admin Verification' : 'Payment Pending'}
          </span>
        </div>
        <strong style={{ fontSize: 20, fontWeight: 800, fontVariantNumeric: 'tabular-nums', color: '#000000' }}>
          {formattedAmount}
        </strong>
      </div>

      {otpMissing && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, color: '#991b1b' }}>
          <AlertCircle size={15} aria-hidden="true" />
          <span>Service Start PIN must be verified before collecting payment.</span>
        </div>
      )}

      {error && (
        <div role="alert" style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, color: '#991b1b' }}>
          <AlertCircle size={15} aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      <div
        role="tablist"
        aria-label="Collection method"
        style={{
          display: 'grid',
          gridTemplateColumns: '1fr 1fr',
          gap: 8,
          background: '#f0f1f3',
          padding: 4,
          borderRadius: 12,
        }}
      >
        {[
          { key: 'cash', label: 'Cash', icon: <Banknote size={15} aria-hidden="true" /> },
          { key: 'online', label: 'Online (UPI)', icon: <CreditCard size={15} aria-hidden="true" /> },
        ].map(({ key, label, icon }) => {
          const active = mode === key;
          return (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={active}
              disabled={settling || isUtrPending}
              onClick={() => {
                setMode(key);
                setError('');
                setUtrError('');
              }}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 6,
                minHeight: 38,
                border: 'none',
                borderRadius: 9,
                background: active ? '#000000' : 'transparent',
                color: active ? '#ffffff' : '#202020',
                fontSize: 13.5,
                fontWeight: 600,
                cursor: isUtrPending ? 'not-allowed' : 'pointer',
              }}
            >
              {icon}
              {label}
            </button>
          );
        })}
      </div>

      {mode === 'cash' && !isUtrPending ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <label
            style={{
              display: 'flex',
              alignItems: 'flex-start',
              gap: 10,
              fontSize: 13,
              lineHeight: 1.4,
              color: '#202020',
              cursor: otpMissing ? 'not-allowed' : 'pointer',
            }}
          >
            <input
              type="checkbox"
              checked={cashConfirmed}
              disabled={Boolean(otpMissing || settling)}
              onChange={(e) => setCashConfirmed(e.target.checked)}
              style={{ marginTop: 2, accentColor: '#000000', width: 16, height: 16 }}
            />
            <span>
              I confirm I have actually received <strong>{formattedAmount}</strong> in cash from the customer.
            </span>
          </label>

          <SlideToConfirmBooking
            label="Slide to Mark as Paid"
            loadingLabel="Recording payment…"
            disabledLabel={
              !networkOnline
                ? 'Offline — reconnect to confirm'
                : otpMissing
                ? 'Start PIN required'
                : 'Confirm cash received to continue'
            }
            disabled={!cashConfirmed || Boolean(otpMissing) || settling || !networkOnline}
            loading={settling}
            onConfirm={handleConfirmCash}
          />
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {isUtrPending ? (
            <div
              role="status"
              style={{
                padding: '12px 14px',
                borderRadius: 10,
                border: '1px solid #fcd34d',
                background: '#fffbeb',
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
                fontSize: 13,
                color: '#92400e',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700 }}>
                <Clock size={15} aria-hidden="true" />
                Awaiting admin bank verification
              </div>
              <div>
                Submitted UTR: <strong style={{ fontFamily: 'monospace' }}>{state.utrNumber}</strong>
              </div>
              <div style={{ fontSize: 12 }}>
                Payment remains pending until an admin confirms receipt of <strong>{formattedAmount}</strong> in SkillNear&apos;s bank account.
              </div>
            </div>
          ) : !upiConfigured ? (
            <p style={{ margin: 0, fontSize: 13, color: '#991b1b' }}>
              Direct UPI is unavailable because the company UPI ID (<code>UPI_MERCHANT_VPA</code>) is not configured on the server. Collect Cash instead or contact an administrator.
            </p>
          ) : (
            <>
              {isUtrRejected && state?.utrRejectionReason && (
                <div
                  role="alert"
                  style={{
                    padding: '10px 12px',
                    borderRadius: 8,
                    border: '1px solid #fecaca',
                    background: '#fef2f2',
                    fontSize: 12.5,
                    color: '#991b1b',
                  }}
                >
                  <strong>Previous UTR rejected:</strong> {state.utrRejectionReason}. Check the transfer and submit the correct UTR below.
                </div>
              )}

              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
                {generatingQr ? (
                  <p style={{ margin: '18px 0', fontSize: 13, color: '#666970' }}>
                    Generating booking UPI QR…
                  </p>
                ) : activeQr?.imageUrl && qrStatus !== 'expired' ? (
                  <img
                    src={activeQr.imageUrl}
                    alt={`UPI QR for ${formattedAmount}`}
                    width={212}
                    height={212}
                    style={{
                      width: 212,
                      height: 212,
                      borderRadius: 12,
                      border: '1px solid #e2e3e6',
                      background: '#ffffff',
                      padding: 8,
                    }}
                  />
                ) : (
                  <button
                    type="button"
                    className="pa-btn pa-btn--outline"
                    disabled={generatingQr || settling || Boolean(otpMissing) || !networkOnline}
                    onClick={() => handleGenerateQr(true)}
                  >
                    <RefreshCw size={14} aria-hidden="true" />
                    Refresh UPI QR
                  </button>
                )}

                <div style={{ fontSize: 12.5, color: '#444444', textAlign: 'center', display: 'flex', flexDirection: 'column', gap: 3 }}>
                  <div>
                    Payable: <strong>{formattedAmount}</strong> · Ref:{' '}
                    <strong>{activeQr?.ref || state?.serviceOrderId || bookingId}</strong>
                  </div>
                  {displayVpa && (
                    <div style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
                      <span>
                        UPI ID: <strong style={{ fontFamily: 'monospace' }}>{displayVpa}</strong>
                      </span>
                      <button
                        type="button"
                        onClick={() => handleCopyVpa(displayVpa)}
                        aria-label="Copy UPI ID"
                        style={{
                          border: 'none',
                          background: 'transparent',
                          padding: 2,
                          cursor: 'pointer',
                          color: '#111111',
                          display: 'inline-flex',
                        }}
                      >
                        <Copy size={13} aria-hidden="true" />
                      </button>
                    </div>
                  )}
                  {activeQr?.expiresAt && qrStatus === 'pending' && (
                    <div
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 4,
                        color: '#666970',
                        marginTop: 2,
                      }}
                    >
                      <Clock size={12} aria-hidden="true" />
                      <span>Expires in {formatCountdown(activeQr.expiresAt, nowMs)}</span>
                    </div>
                  )}
                </div>
              </div>

              <form onSubmit={handleSubmitUtr} noValidate style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <label htmlFor={`utr-${bookingId}`} style={{ fontSize: 13, fontWeight: 600, color: '#111111' }}>
                  Enter UTR / UPI Transaction Reference
                </label>
                <input
                  id={`utr-${bookingId}`}
                  type="text"
                  className="pf-input"
                  autoComplete="off"
                  placeholder="e.g. 412345678901"
                  value={utrInput}
                  disabled={Boolean(otpMissing || settling || !networkOnline)}
                  onChange={(e) => {
                    setUtrInput(e.target.value.toUpperCase());
                    if (utrError) setUtrError('');
                  }}
                />
                {utrError && (
                  <p role="alert" style={{ margin: 0, fontSize: 12, color: '#b91c1c' }}>
                    {utrError}
                  </p>
                )}
                <button
                  type="submit"
                  className="pa-btn pa-btn--primary"
                  disabled={Boolean(otpMissing || settling || !networkOnline || !utrInput.trim())}
                >
                  {settling ? 'Submitting…' : 'Submit UTR for Verification'}
                </button>
                <p style={{ margin: 0, fontSize: 11.5, color: '#666970' }}>
                  Payment stays pending until an admin confirms receipt of {formattedAmount} in the company bank account.
                </p>
              </form>
            </>
          )}
        </div>
      )}
    </section>
  );
};

export default CollectPaymentPanel;
