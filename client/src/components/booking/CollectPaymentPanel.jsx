import React, { useCallback, useEffect, useState } from 'react';
import { Banknote, CreditCard, CheckCircle2, RefreshCw, AlertCircle, Clock } from 'lucide-react';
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
 * Compact post-completion payment collection panel shown strictly to the assigned provider
 * (or admin) after service status is completed/delivered.
 *
 * Supports:
 * - Cash (confirmation checkbox + Slide to Mark as Paid)
 * - Online (booking-specific UPI QR + exact payable amount + Payment Collected tick + Slide to Mark as Paid)
 *
 * Razorpay Checkout is intentionally NOT opened here — it remains exclusively in
 * ProviderPaymentsView for the provider's Pay to SkillNear settlement flow.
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
  const [onlineCollectedConfirmed, setOnlineCollectedConfirmed] = useState(false);
  const [generatingQr, setGeneratingQr] = useState(false);
  const [settling, setSettling] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const loadState = useCallback(async () => {
    if (!bookingId || !isCompleted) return;
    setError('');
    try {
      const { data } = await api.get(`/api/bookings/${bookingId}/collection`);
      setState(data);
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
    !state?.isSettled;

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
        setState((prev) => ({ ...(prev || {}), qr: data.qr }));
        setNowMs(Date.now());
      } catch (err) {
        const msg = err?.response?.data?.message || 'Could not generate booking UPI QR code.';
        setError(msg);
      } finally {
        setGeneratingQr(false);
      }
    },
    [bookingId, generatingQr, settling, networkOnline]
  );

  // Automatically load/display the booking-specific UPI QR when Online is selected
  useEffect(() => {
    if (
      mode !== 'online' ||
      !isCompleted ||
      !state ||
      state.isSettled ||
      !state.otpVerified ||
      !state.simulatedOnlineCollectionEnabled
    ) {
      return;
    }
    if (!activeQr || qrStatus === 'expired' || qrStatus === 'failed') {
      if (!generatingQr && !error && networkOnline) {
        handleGenerateQr(false);
      }
    }
  }, [mode, isCompleted, state, activeQr, qrStatus, generatingQr, error, networkOnline, handleGenerateQr]);

  const handleConfirmOnlineCollected = async () => {
    if (!bookingId || !onlineCollectedConfirmed || settling || !networkOnline) return;
    setSettling(true);
    setError('');
    try {
      const { data } = await api.post(`/api/bookings/${bookingId}/collection/mark-paid`, {
        paymentCollectedConfirmed: true,
      });
      toast.success(
        data?.alreadyPaid
          ? 'Payment was already recorded.'
          : 'Online payment marked as Paid.'
      );
      setState((prev) => ({
        ...(prev || {}),
        isSettled: true,
        paymentMode: 'Online',
        paymentMethod: 'upi',
        isDemoPayment: Boolean(data?.isSimulated),
        demoPaymentStatus: data?.isSimulated ? 'paid' : prev?.demoPaymentStatus || '',
        demoPaymentReceiptId: data?.record?.paymentReference || prev?.demoPaymentReceiptId || '',
        paymentConfirmationSource: data?.record?.confirmationSource || '',
        earnings: data?.earnings || prev?.earnings || null,
      }));
      await loadState();
      onUpdated?.();
    } catch (err) {
      const msg = err?.response?.data?.message || 'Could not record online payment.';
      setError(msg);
      toast.error(msg);
      await loadState();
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
    const isSimulatedPaid = Boolean(state.isDemoPayment && state.demoPaymentStatus === 'paid');
    const refText = isSimulatedPaid ? state.demoPaymentReceiptId : state.paymentReference;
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
          {isSimulatedPaid
            ? `Recorded in development mode (isolated from live payouts).${refText ? ` Ref: ${refText}` : ''}`
            : `Settled via ${state.paymentMode || state.paymentMethod || 'recorded payment'}${refText ? ` · Ref: ${refText}` : ''}.`}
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
                <span>Company Charges Retained</span>
                <span>{formatMoney(earnings.companyChargesPaise / 100, currency)}</span>
              </div>
            )}
            {earnings.priorDueOffsetPaise > 0 && (
              <div style={{ display: 'flex', justifyContent: 'space-between', color: '#4b5563' }}>
                <span>Prior Dues Recovered</span>
                <span>{formatMoney(earnings.priorDueOffsetPaise / 100, currency)}</span>
              </div>
            )}
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>Credited to Payout Balance</span>
              <strong>{formatMoney(earnings.onlinePayoutCreditedPaise / 100, currency)}</strong>
            </div>
          </div>
        )}
      </section>
    );
  }

  const amountPaise = Number(state?.amountDuePaise || 0);
  const formattedAmount = formatMoney(amountPaise / 100, state?.currency || 'INR');
  const otpMissing = state && !state.otpVerified;
  const simOnlineEnabled = Boolean(state?.simulatedOnlineCollectionEnabled);

  return (
    <section className="pa-card" aria-label="Collect payment" style={{ gap: 12 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 12 }}>
        <div>
          <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: '#111111' }}>Collect Payment</h3>
          <span style={{ fontSize: 12, color: '#b45309', fontWeight: 600 }}>Payment Pending</span>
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
          { key: 'online', label: 'Online', icon: <CreditCard size={15} aria-hidden="true" /> },
        ].map(({ key, label, icon }) => {
          const active = mode === key;
          return (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={active}
              disabled={settling}
              onClick={() => {
                setMode(key);
                setError('');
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
                cursor: 'pointer',
              }}
            >
              {icon}
              {label}
            </button>
          );
        })}
      </div>

      {mode === 'cash' ? (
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
          {!simOnlineEnabled ? (
            <p style={{ margin: 0, fontSize: 13, color: '#666970' }}>
              Direct online payment confirmation is unavailable in production until verified bank/gateway confirmation is enabled. Please collect Cash instead.
            </p>
          ) : (
            <>
              <div
                style={{
                  fontSize: 11.5,
                  fontWeight: 600,
                  color: '#92400e',
                  background: '#fffbeb',
                  border: '1px solid #fcd34d',
                  borderRadius: 8,
                  padding: '6px 10px',
                  textAlign: 'center',
                }}
              >
                Development UPI QR — simulated confirmation (isolated from live payouts)
              </div>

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

                <div style={{ fontSize: 12.5, color: '#444444', textAlign: 'center' }}>
                  <div>
                    Payable: <strong>{formattedAmount}</strong> · Ref:{' '}
                    <strong>{activeQr?.ref || state?.serviceOrderId || bookingId}</strong>
                  </div>
                  {activeQr?.expiresAt && qrStatus === 'pending' && (
                    <div
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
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
                  checked={onlineCollectedConfirmed}
                  disabled={Boolean(otpMissing || settling)}
                  onChange={(e) => setOnlineCollectedConfirmed(e.target.checked)}
                  style={{ marginTop: 2, accentColor: '#000000', width: 16, height: 16 }}
                />
                <span>
                  <strong>Payment Collected</strong> — I confirm <strong>{formattedAmount}</strong> was received online via UPI.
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
                    : 'Tick Payment Collected to continue'
                }
                disabled={!onlineCollectedConfirmed || Boolean(otpMissing) || settling || !networkOnline}
                loading={settling}
                onConfirm={handleConfirmOnlineCollected}
              />
            </>
          )}
        </div>
      )}
    </section>
  );
};

export default CollectPaymentPanel;
