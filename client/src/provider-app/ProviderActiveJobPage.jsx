import React, { useEffect, useState, useCallback } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, KeyRound, CheckCircle2, Clock } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../utils/api';
import useChatUnreadStore from '../store/useChatUnreadStore';
import ProviderRequestDetails from '../components/booking/ProviderRequestDetails';
import CollectPaymentPanel from '../components/booking/CollectPaymentPanel';
import ProviderJobCard from './ProviderJobCard';
import { LoadingBoundary } from '../components/ui/Skeleton';
import { FieldError } from '../components/ui/FormField';
import { extractApiFieldErrors, focusFirstInvalidField } from '../utils/formErrors';

const ProviderActiveJobPage = ({
  bookingId: bookingIdProp,
  networkOnline,
  isOnline,
  onAcceptRequest,
  onDeclineRequest,
  onChanged,
  onBack,
  onChat,
  wrapClassName = 'pa-main',
}) => {
  const { bookingId: paramBookingId } = useParams();
  const bookingId = bookingIdProp || paramBookingId;
  const navigate = useNavigate();
  const location = useLocation();
  const [booking, setBooking] = useState(null);
  const cameFromHistory =
    Boolean(location.state?.fromHistory) ||
    ['completed', 'delivered'].includes(String(booking?.status || '').toLowerCase());
  const backLabel = cameFromHistory ? 'Back to Job History' : 'Back to jobs';
  const handleBack = () => {
    if (onBack) {
      onBack();
      return;
    }
    navigate(cameFromHistory ? '/job-history' : '/jobs');
  };
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [isExpired, setIsExpired] = useState(false);
  const [otpInput, setOtpInput] = useState('');
  const [otpError, setOtpError] = useState('');
  const [verifyingOtp, setVerifyingOtp] = useState(false);
  const [showEndSheet, setShowEndSheet] = useState(false);
  const [busyAction, setBusyAction] = useState(false);
  const chatUnreadCount = useChatUnreadStore((s) =>
    Number(s.unreadByBooking?.[String(bookingId || '')] || 0)
  );

  const loadBooking = useCallback(async () => {
    if (!bookingId) return;
    setLoading(true);
    setError('');
    setIsExpired(false);
    try {
      const { data } = await api.get(`/api/bookings/${bookingId}`);
      setBooking(data);
    } catch (err) {
      const code = err?.response?.data?.code;
      if (err?.response?.status === 410 || code === 'OFFER_EXPIRED') {
        setIsExpired(true);
        setBooking(null);
        setError(err?.response?.data?.message || 'This service request has expired.');
      } else {
        setError(err?.response?.data?.message || 'Unable to load this booking.');
      }
    } finally {
      setLoading(false);
    }
  }, [bookingId]);

  useEffect(() => {
    loadBooking();
  }, [loadBooking]);

  const handleVerifyOtp = async (e) => {
    e.preventDefault();
    const clean = otpInput.replace(/\D/g, '');
    if (clean.length !== 6) {
      const msg = 'Enter the customer’s 6-digit Service Start PIN.';
      setOtpError(msg);
      focusFirstInvalidField({ otp: msg }, { otp: 'pa-start-otp-input' });
      return;
    }
    setOtpError('');
    setVerifyingOtp(true);
    try {
      await api.post(`/api/bookings/${bookingId}/otp/verify`, { otp: clean });
      toast.success('PIN verified. Service started!');
      setOtpInput('');
      await loadBooking();
      onChanged?.();
    } catch (err) {
      const mapped = extractApiFieldErrors(err, {
        fallbackMessage: 'Invalid OTP.',
        messageMatchers: [{ field: 'otp', pattern: /otp|pin|code|digit|mismatch|invalid/i }],
      });
      const msg = mapped.fieldErrors.otp || mapped.formError || 'Invalid OTP.';
      setOtpError(msg);
      focusFirstInvalidField({ otp: msg }, { otp: 'pa-start-otp-input' });
    } finally {
      setVerifyingOtp(false);
    }
  };

  const handleEndService = async () => {
    if (!booking || busyAction) return;
    setBusyAction(true);
    try {
      await api.put(`/api/bookings/${booking._id}/status`, {
        status: 'completed',
      });
      toast.success('Service finished. Collect payment below to complete this booking.');
      setShowEndSheet(false);
      await loadBooking();
      onChanged?.();
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Could not update booking.');
    } finally {
      setBusyAction(false);
    }
  };

  if (loading && !booking) {
    return (
      <LoadingBoundary loading label="Loading job details" className={wrapClassName}>
        <ProviderJobCard loading />
      </LoadingBoundary>
    );
  }

  if (error || !booking) {
    return (
      <div className={wrapClassName}>
        <button type="button" className="pa-btn pa-btn--outline" onClick={handleBack}>
          <ArrowLeft size={16} aria-hidden="true" />
          {backLabel}
        </button>
        <div className="pa-empty" style={{ padding: '32px 18px' }}>
          {isExpired && (
            <Clock size={26} color="#666666" style={{ marginBottom: 8 }} aria-hidden="true" />
          )}
          <div style={{ fontWeight: isExpired ? 700 : 500, color: isExpired ? '#0f0f0f' : '#666666' }}>
            {isExpired ? 'Request expired' : error || 'Booking not found.'}
          </div>
          {isExpired && (
            <div style={{ fontSize: 13, marginTop: 4, color: '#666666' }}>
              {error || 'This service request is no longer available to accept.'}
            </div>
          )}
        </div>
      </div>
    );
  }

  const isCompletedBooking = ['completed', 'delivered'].includes(
    String(booking.status || '').toLowerCase()
  );

  return (
    <div className={wrapClassName}>
      <button
        type="button"
        className="pa-section-link"
        style={{ display: 'inline-flex', alignItems: 'center', gap: 6, textDecoration: 'none', padding: '4px 0' }}
        onClick={handleBack}
      >
        <ArrowLeft size={16} aria-hidden="true" />
        {backLabel}
      </button>

      <ProviderRequestDetails
        booking={booking}
        acceptDisabled={!networkOnline || !isOnline || busyAction}
        declineDisabled={!networkOnline || busyAction}
        onAccept={
          booking.status === 'pending'
            ? async (b) => {
                setBusyAction(true);
                const accepted = await onAcceptRequest?.(b);
                if (accepted !== false) {
                  await loadBooking();
                }
                setBusyAction(false);
              }
            : undefined
        }
        onDecline={
          booking.status === 'pending'
            ? async (b) => {
                setBusyAction(true);
                await onDeclineRequest?.(b);
                setBusyAction(false);
                handleBack();
              }
            : undefined
        }
        chatUnreadCount={chatUnreadCount}
        onChat={() => {
          if (onChat) {
            onChat(booking);
            return;
          }
          navigate(`/messages?booking=${booking._id}`, {
            state: { from: `/jobs/${booking._id}` },
          });
        }}
      />

      {booking.status === 'confirmed' && (
        <section className="pa-card">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <KeyRound size={17} aria-hidden="true" />
            <h3 style={{ margin: 0, fontSize: 15, fontWeight: 700 }}>Enter customer Service Start PIN</h3>
          </div>
          <p style={{ margin: 0, fontSize: 13, color: '#545454' }}>
            Ask the customer for their 6-digit Service Start PIN when you arrive to begin this service.
          </p>
          <form onSubmit={handleVerifyOtp} className="pa-otp-box" noValidate>
            <input
              id="pa-start-otp-input"
              type="text"
              inputMode="numeric"
              maxLength={6}
              placeholder="000000"
              aria-label="6-digit customer Service Start PIN"
              aria-invalid={Boolean(otpError)}
              aria-describedby={otpError ? 'pa-start-otp-err' : undefined}
              className={`pa-otp-input${otpError ? ' is-invalid' : ''}`}
              value={otpInput}
              onChange={(e) => {
                setOtpInput(e.target.value.replace(/\D/g, '').slice(0, 6));
                if (otpError) setOtpError('');
              }}
            />
            <button
              type="submit"
              className="pa-btn pa-btn--primary"
              disabled={!networkOnline || verifyingOtp}
            >
              {verifyingOtp ? 'Verifying…' : 'Start'}
            </button>
          </form>
          <FieldError id="pa-start-otp-err" error={otpError} />
        </section>
      )}

      {['in_progress', 'revision_requested'].includes(booking.status) && (
        <button
          type="button"
          className="pa-btn pa-btn--success"
          disabled={!networkOnline || busyAction}
          onClick={() => setShowEndSheet(true)}
        >
          <CheckCircle2 size={17} aria-hidden="true" />
          Service end
        </button>
      )}

      {isCompletedBooking && (
        <CollectPaymentPanel
          booking={booking}
          networkOnline={networkOnline}
          onUpdated={() => {
            loadBooking();
            onChanged?.();
          }}
        />
      )}

      {showEndSheet && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Finish service and collect payment"
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 100,
            background: 'rgba(0,0,0,0.45)',
            display: 'flex',
            alignItems: 'flex-end',
            justifyContent: 'center',
            padding: 12,
          }}
        >
          <div className="pa-card" style={{ width: '100%', maxWidth: 460 }}>
            <h3 style={{ margin: 0, fontSize: 17, fontWeight: 700 }}>Finish service &amp; collect payment?</h3>
            <p style={{ margin: 0, fontSize: 13, color: '#545454' }}>
              After finishing the job, collect payment via Cash or Online UPI QR. The booking will be marked Completed once payment is confirmed.
            </p>
            <button
              type="button"
              className="pa-btn pa-btn--primary"
              disabled={busyAction || !networkOnline}
              onClick={handleEndService}
            >
              {busyAction ? 'Finishing…' : 'Finish & Collect Payment'}
            </button>
            <button
              type="button"
              className="pa-btn pa-btn--outline"
              onClick={() => setShowEndSheet(false)}
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default ProviderActiveJobPage;
