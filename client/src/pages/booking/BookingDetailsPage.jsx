import React, { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  Calendar,
  MapPin,
  User,
  Phone,
  FileText,
  MessageSquare,
  Star,
  HelpCircle,
  Radar,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../../utils/api';
import { isSettlementRequiredError } from '../../utils/settlementErrors';
import { formatBookingEligibilityError } from '../../utils/bookingMatchState';
import { captureCurrentProviderLocation } from '../../utils/providerGps';
import useAuthStore from '../../store/useAuthStore';
import useChatUnreadStore from '../../store/useChatUnreadStore';
import { formatDateTime, formatBookingDate } from '../../utils/bookingTime';
import { getServiceOrderId } from '../../utils/bookingIds';
import { LoadingBoundary, SkeletonMedia, SkeletonText } from '../../components/ui/Skeleton';
import {
  BookingStatusText,
  PaymentStatusText,
} from '../../components/booking/BookingStatusText';
import {
  formatBookingStatusLabel,
  resolveBookingCategoryImage,
} from '../../utils/bookingStatus';
import BookingItemList from '../../components/booking/BookingItemList';
import ServiceDurationSummary from '../../components/booking/ServiceDurationSummary';
import PaymentSummary from '../../components/booking/PaymentSummary';
import CollectPaymentPanel from '../../components/booking/CollectPaymentPanel';
import ProviderRequestDetails from '../../components/booking/ProviderRequestDetails';
import InvoiceDownloadButton from '../../components/booking/InvoiceDownloadButton';
import RateServiceModal from '../../components/booking/RateServiceModal';
import CancelRequestDialog from '../../components/booking/CancelRequestDialog';
import Button from '../../components/ui/Button';
import { usePullRefreshHandler } from '../../utils/pullRefresh';
import {
  CUSTOMER_ROUTES,
  PROVIDER_URLS,
  navigateToAppTarget,
} from '../../utils/routes';
import '../../styles/BookedServiceSystem.css';

const BookingDetailsPage = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const currentUserId = useAuthStore((s) => s.user?._id || '');
  const [booking, setBooking] = useState(null);
  const [loading, setLoading] = useState(true);
  const [cancelling, setCancelling] = useState(false);
  const [accepting, setAccepting] = useState(false);
  const [declining, setDeclining] = useState(false);
  const [ratingOpen, setRatingOpen] = useState(false);
  const [showCancelDialog, setShowCancelDialog] = useState(false);
  const [failedCatImg, setFailedCatImg] = useState('');
  const chatUnreadCount = useChatUnreadStore((s) =>
    Number(s.unreadByBooking?.[String(id || '')] || 0)
  );

  useEffect(() => {
    const controller = new AbortController();
    api
      .get(`/api/bookings/${id}`, { signal: controller.signal })
      .then((res) => {
        if (!controller.signal.aborted) setBooking(res.data);
      })
      .catch((err) => {
        if (controller.signal.aborted || err?.code === 'ERR_CANCELED') return;
        toast.error('Failed to load booking details');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [id]);

  usePullRefreshHandler(async () => {
    if (!id) return;
    try {
      const res = await api.get(`/api/bookings/${id}`);
      setBooking(res.data);
    } catch {
      /* keep current view intact if network fails during pull-to-refresh */
    }
  });

  const handleConfirmCancel = async ({ reasonCode = '', customReason = '' } = {}) => {
    if (!booking?._id || cancelling) return;
    setCancelling(true);
    try {
      const body = { reason: 'CUSTOMER_CANCELLED' };
      if (reasonCode) body.reasonCode = reasonCode;
      if (customReason) body.customReason = customReason;
      await api.post(`/api/bookings/${booking._id}/cancel`, body);
      setShowCancelDialog(false);
      toast.success('Booking cancelled.');
      const { data } = await api.get(`/api/bookings/${booking._id}`);
      setBooking(data);
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Could not cancel booking.');
    } finally {
      setCancelling(false);
    }
  };

  if (loading) {
    return (
      <LoadingBoundary loading label="Loading booking details" className="bs-page">
        <div className="bs-page__inner">
          <div className="bs-sheet" style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 18 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <SkeletonMedia loading width={48} height={48} radius={10} />
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 6 }}>
                <SkeletonText loading width="46%" height={18} />
                <SkeletonText loading width="32%" height={12} />
              </div>
              <SkeletonText loading width={72} height={18} />
            </div>
            <SkeletonText loading lines={3} width="92%" lastLineWidth="58%" height={13} gap={8} />
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <SkeletonText loading width="28%" height={12} />
              <SkeletonText loading lines={3} width="100%" lastLineWidth="72%" height={14} gap={10} />
            </div>
          </div>
        </div>
      </LoadingBoundary>
    );
  }

  if (!booking) {
    return (
      <div className="bs-page" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <div style={{ textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12 }}>
          <ShieldCheck size={42} color="#666666" strokeWidth={1.6} aria-hidden="true" />
          <h1 style={{ margin: 0, fontSize: '1.2rem', fontWeight: 700 }}>Booking not found</h1>
          <p className="bs-muted-note">
            This booking could not be loaded or you do not have permission to view it.
          </p>
          <Button variant="primary" size="sm" onClick={() => navigate(CUSTOMER_ROUTES.BOOKINGS)}>
            Back to Service Booked
          </Button>
        </div>
      </div>
    );
  }

  const handleProviderAccept = async (targetBooking) => {
    if (!targetBooking?._id || accepting) return;
    setAccepting(true);
    try {
      const endpoint =
        targetBooking.bookingMode === 'HOURLY_PROVIDER'
          ? `/api/provider-bookings/${targetBooking._id}/accept`
          : `/api/bookings/${targetBooking._id}/accept`;
      const providerLocation = await captureCurrentProviderLocation();
      await api.post(endpoint, providerLocation ? { providerLocation } : {});
      toast.success('Request accepted.');
      const { data } = await api.get(`/api/bookings/${targetBooking._id}`);
      setBooking(data);
    } catch (err) {
      if (isSettlementRequiredError(err)) {
        toast.error(err?.response?.data?.message || 'Clear your outstanding dues to accept new bookings.');
        navigateToAppTarget(navigate, PROVIDER_URLS.SETTLEMENT);
        return;
      }
      const errCode = err?.response?.data?.code;
      if (errCode === 'OFFER_EXPIRED') {
        toast.error('This request has expired and can no longer be accepted.');
        navigateToAppTarget(navigate, PROVIDER_URLS.JOB_REQUESTS);
        return;
      }
      toast.error(
        formatBookingEligibilityError(err, 'Could not accept this request.')
      );
      if (
        ['PROVIDER_NOT_ELIGIBLE', 'PROVIDER_NOT_AUTHORIZED', 'BOOKING_ALREADY_CLAIMED'].includes(
          errCode
        )
      ) {
        try {
          const { data } = await api.get(`/api/bookings/${targetBooking._id}`);
          setBooking(data);
        } catch {
          navigateToAppTarget(navigate, PROVIDER_URLS.JOB_REQUESTS);
        }
      }
    } finally {
      setAccepting(false);
    }
  };

  const handleProviderDecline = async (targetBooking) => {
    if (!targetBooking?._id || declining) return;
    setDeclining(true);
    try {
      if (targetBooking.bookingMode === 'HOURLY_PROVIDER') {
        await api.post(`/api/provider-bookings/${targetBooking._id}/reject`, {
          reason: 'Schedule unavailable',
        });
      } else {
        await api.post(`/api/bookings/${targetBooking._id}/decline`, {});
      }
      toast.success('Request declined.');
      navigateToAppTarget(navigate, PROVIDER_URLS.JOB_REQUESTS);
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Could not decline this request.');
    } finally {
      setDeclining(false);
    }
  };

  const customerId = String(booking.user?._id || booking.user || '');
  const isProviderViewer = Boolean(currentUserId && customerId && currentUserId !== customerId);
  const rawStatus = booking.status || 'pending';
  const status = rawStatus === 'delivered' ? 'completed' : rawStatus;
  const isPending = status === 'pending';
  const isActive = ['confirmed', 'in_progress'].includes(status);
  const isCompleted = status === 'completed';
  const isClosed = isCompleted || status === 'cancelled' || status === 'rejected';
  const isHourly = booking.bookingMode === 'HOURLY_PROVIDER';

  if (isProviderViewer) {
    return (
      <div className="bs-page">
        <div className="bs-page__inner">
          <div className="bs-toolbar no-print">
            <Button
              variant="outline"
              size="sm"
              icon={<ArrowLeft size={15} aria-hidden="true" />}
              onClick={() => navigateToAppTarget(navigate, PROVIDER_URLS.JOBS)}
            >
              Booking Requests
            </Button>
            <div className="bs-toolbar__actions">
              <Button
                variant="ghost"
                size="sm"
                icon={<HelpCircle size={14} aria-hidden="true" />}
                onClick={() => navigate('/contact')}
              >
                Support
              </Button>
            </div>
          </div>

          <ProviderRequestDetails
            booking={booking}
            acceptLoading={accepting}
            declineLoading={declining}
            onAccept={handleProviderAccept}
            onDecline={handleProviderDecline}
            chatUnreadCount={chatUnreadCount}
            onChat={() =>
              navigate(`/chat?booking=${booking._id}`, {
                state: { from: `/bookings/${booking._id}` },
              })
            }
            footer={
              isCompleted ? (
                <CollectPaymentPanel
                  booking={booking}
                  networkOnline={navigator.onLine}
                  onUpdated={() => {
                    api
                      .get(`/api/bookings/${id}`)
                      .then((res) => setBooking(res.data))
                      .catch(() => {});
                  }}
                />
              ) : null
            }
          />
        </div>
      </div>
    );
  }

  const categoryObj =
    booking.service?.categoryId && typeof booking.service.categoryId === 'object'
      ? booking.service.categoryId
      : null;
  const categoryName =
    categoryObj?.name || booking.service?.category || booking.serviceTitleSnapshot || 'Service booking';
  const rawCategoryImage = resolveBookingCategoryImage(booking);
  const categoryImage =
    rawCategoryImage && rawCategoryImage !== failedCatImg ? rawCategoryImage : '';
  const publicServiceId = booking.serviceId || getServiceOrderId(booking);
  const invoiceIssued = Boolean(booking.invoiceIssued || booking.invoiceId);
  const paymentStatus = String(
    booking.paymentSummary?.status || booking.paymentStatus || 'pending'
  ).toLowerCase();

  const counterpartyName = isProviderViewer
    ? booking.customerName || booking.user?.fullName || booking.user?.name || 'Customer'
    : booking.provider?.fullName || booking.provider?.name || '';
  const counterpartyPhone = isProviderViewer
    ? booking.customerPhone || booking.user?.phone || ''
    : booking.provider?.phone || '';
  const addressText =
    typeof booking.address === 'object'
      ? [
          booking.address?.street,
          booking.address?.locality,
          booking.address?.city,
          booking.address?.state,
          booking.address?.pincode || booking.address?.zipCode,
        ]
          .filter(Boolean)
          .join(', ')
      : String(booking.address || '');

  // Build real server timestamp timeline only (never fabricates entries)
  const rawHistory = Array.isArray(booking.statusHistory) ? booking.statusHistory : [];
  const isFinishedPaid = paymentStatus === 'paid' || paymentStatus === 'refunded';
  const utrStatusUpper = String(
    booking.utrStatus || booking.paymentSummary?.utrStatus || ''
  ).toUpperCase();
  const hideDuplicatePaymentStatus =
    isCompleted &&
    !isFinishedPaid &&
    utrStatusUpper !== 'REJECTED' &&
    paymentStatus !== 'failed';
  const timeline =
    rawHistory.length > 0
      ? rawHistory
      : [
          booking.createdAt ? { status: 'pending', at: booking.createdAt, note: 'Booking placed' } : null,
          booking.acceptedAt ? { status: 'confirmed', at: booking.acceptedAt, note: 'Provider accepted' } : null,
          (booking.serviceOtpVerifiedAt || booking.startedAt)
            ? { status: 'in_progress', at: booking.serviceOtpVerifiedAt || booking.startedAt, note: 'Service started' }
            : null,
          booking.completedAt
            ? {
                status: isFinishedPaid ? 'completed' : 'delivered',
                at: booking.completedAt,
                note: isFinishedPaid ? 'Service completed' : 'Service finished — awaiting payment',
              }
            : null,
          booking.cancelledAt ? { status: 'cancelled', at: booking.cancelledAt, note: 'Booking cancelled' } : null,
        ].filter(Boolean);

  return (
    <div className="bs-page">
      <div className="bs-page__inner">
        <div className="bs-toolbar no-print">
          <Button
            variant="outline"
            size="sm"
            icon={<ArrowLeft size={15} aria-hidden="true" />}
            onClick={() => navigate(CUSTOMER_ROUTES.BOOKINGS)}
          >
            Service Booked
          </Button>

          <div className="bs-toolbar__actions">
            {!isProviderViewer && status === 'confirmed' && booking.serviceStartOtp && (
              <span className="dash-otp-pill">PIN {booking.serviceStartOtp}</span>
            )}
            {isPending && !isHourly && !isProviderViewer && (
              <Button
                variant="outline"
                size="sm"
                icon={<Radar size={14} aria-hidden="true" />}
                onClick={() => navigate(`/finding/${booking._id}`)}
              >
                Track Request
              </Button>
            )}
            {isActive && (
              <Button
                variant="outline"
                size="sm"
                icon={<MessageSquare size={14} aria-hidden="true" />}
                onClick={() =>
                  navigate(`/chat?booking=${booking._id}`, {
                    state: { from: `/bookings/${booking._id}` },
                  })
                }
              >
                {chatUnreadCount > 0 ? `Chat (${chatUnreadCount > 99 ? '99+' : chatUnreadCount})` : 'Chat'}
              </Button>
            )}
            {isPending && !isProviderViewer && (
              <Button
                variant="danger"
                size="sm"
                loading={cancelling}
                icon={<XCircle size={14} aria-hidden="true" />}
                onClick={() => setShowCancelDialog(true)}
              >
                Cancel
              </Button>
            )}
            {invoiceIssued && (
              <>
                <Button
                  variant="outline"
                  size="sm"
                  icon={<FileText size={14} aria-hidden="true" />}
                  onClick={() => navigate(`/invoice/${booking._id}`)}
                >
                  View Invoice
                </Button>
                <InvoiceDownloadButton
                  bookingId={booking._id}
                  invoiceNumber={booking.invoiceNumber}
                />
              </>
            )}
            {!isProviderViewer && isCompleted && (
              <Button
                variant="accent-outline"
                size="sm"
                icon={<Star size={14} aria-hidden="true" />}
                onClick={() => setRatingOpen(true)}
              >
                Rate Service
              </Button>
            )}
            <Button
              variant="ghost"
              size="sm"
              icon={<HelpCircle size={14} aria-hidden="true" />}
              onClick={() =>
                navigate(
                  isProviderViewer
                    ? '/contact'
                    : `${CUSTOMER_ROUTES.ACCOUNT_SUPPORT}?booking=${encodeURIComponent(booking._id)}`
                )
              }
            >
              Support
            </Button>
          </div>
        </div>

        <article className="bs-sheet" aria-label="Booking details">
          {/* Booking Overview */}
          <header className="bs-sheet__head">
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 14, minWidth: 0 }}>
              {categoryImage && (
                <img
                  src={categoryImage}
                  alt={categoryName}
                  width={56}
                  height={56}
                  className="bs-card__media"
                  style={{ width: 56, height: 56 }}
                  onError={() => setFailedCatImg(categoryImage)}
                />
              )}
              <div style={{ minWidth: 0 }}>
                <h1 className="bs-card__category" style={{ fontSize: 19 }}>
                  {categoryName}
                </h1>
                {publicServiceId && (
                  <div className="bs-card__service-id" style={{ marginTop: 2 }}>
                    Service ID: {publicServiceId}
                  </div>
                )}
                <div className="bs-card__meta-inline" style={{ marginTop: 6 }}>
                  <BookingStatusText status={rawStatus} booking={booking} />
                  {!hideDuplicatePaymentStatus && (
                    <>
                      <span className="bs-dot" aria-hidden="true">·</span>
                      <PaymentStatusText booking={booking} status={paymentStatus} />
                    </>
                  )}
                  <span className="bs-dot" aria-hidden="true">·</span>
                  <span className="bs-card__model">
                    {isHourly ? 'Hourly Provider' : 'Fixed Price'}
                  </span>
                </div>
              </div>
            </div>
          </header>

          {/* Overview Details */}
          <section className="bs-sheet__section" aria-label="Booking overview">
            <h2 className="bs-section-title">Overview</h2>
            <dl className="bs-detail-list">
              <div className="bs-detail-row">
                <dt style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <Calendar size={13} aria-hidden="true" /> Scheduled date &amp; time
                </dt>
                <dd>
                  {formatBookingDate(booking.date || booking.createdAt)}
                  {booking.timeSlot ? ` · ${booking.timeSlot}` : ''}
                </dd>
              </div>
              {status === 'cancelled' && (booking.cancellationReasonDisplay || booking.cancellationReason || booking.rejectionReason) && (
                <div className="bs-detail-row">
                  <dt>Cancellation reason</dt>
                  <dd>
                    {booking.cancellationReasonDisplay ||
                      (booking.cancellationReason === 'NO_PROVIDER_FOUND'
                        ? 'No provider found within the search window'
                        : booking.rejectionReason || 'Cancelled by customer')}
                  </dd>
                </div>
              )}
              {addressText && (
                <div className="bs-detail-row">
                  <dt style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <MapPin size={13} aria-hidden="true" /> Service location
                  </dt>
                  <dd>{addressText}</dd>
                </div>
              )}
              {counterpartyName && (isProviderViewer || !isPending) && (
                <div className="bs-detail-row">
                  <dt style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <User size={13} aria-hidden="true" /> {isProviderViewer ? 'Customer' : 'Provider'}
                  </dt>
                  <dd>{counterpartyName}</dd>
                </div>
              )}
              {!isClosed && counterpartyPhone && (
                <div className="bs-detail-row">
                  <dt style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <Phone size={13} aria-hidden="true" /> Contact
                  </dt>
                  <dd>{counterpartyPhone}</dd>
                </div>
              )}
              {invoiceIssued && booking.invoiceNumber && (
                <div className="bs-detail-row">
                  <dt>Invoice ID</dt>
                  <dd>{booking.invoiceNumber}</dd>
                </div>
              )}
            </dl>
          </section>

          {/* Booked Items */}
          <section className="bs-sheet__section" aria-label="Booked items">
            <h2 className="bs-section-title">Booked items</h2>
            <BookingItemList booking={booking} />
          </section>

          {/* Service Duration */}
          <section className="bs-sheet__section" aria-label="Service duration">
            <h2 className="bs-section-title">Service duration</h2>
            <ServiceDurationSummary booking={booking} />
          </section>

          {/* Payment Summary */}
          <section className="bs-sheet__section" aria-label="Payment summary">
            <h2 className="bs-section-title">Payment summary</h2>
            <PaymentSummary booking={booking} />
          </section>

          {/* Progress History */}
          {timeline.length > 0 && (
            <section className="bs-sheet__section" aria-label="Booking progress history">
              <h2 className="bs-section-title">Progress history</h2>
              <ul className="bs-timeline">
                {timeline.map((step, idx) => (
                  <li key={`${step.status}-${step.at || idx}`} className="bs-timeline__item">
                    <div>
                      <div className="bs-timeline__label">
                        {formatBookingStatusLabel(step.status)}
                      </div>
                      {step.note && <div className="bs-timeline__note">{step.note}</div>}
                    </div>
                    <span className="bs-timeline__time">{formatDateTime(step.at)}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </article>
      </div>

      <CancelRequestDialog
        open={showCancelDialog}
        cancelling={cancelling}
        requireReason={booking?.status === 'confirmed'}
        onClose={() => setShowCancelDialog(false)}
        onConfirm={handleConfirmCancel}
      />

      <RateServiceModal
        isOpen={ratingOpen}
        onClose={() => setRatingOpen(false)}
        booking={booking}
        onSubmitted={async () => {
          try {
            const { data } = await api.get(`/api/bookings/${booking._id}`);
            setBooking(data);
          } catch {
            /* keep current booking state */
          }
        }}
      />
    </div>
  );
};

export default BookingDetailsPage;
