import React, { useEffect, useState } from 'react';
import { ChevronRight, Clock, Briefcase, Calendar } from 'lucide-react';
import {
  formatPaymentModeLabel,
  resolveBookingAmountDisplay,
  resolveBookingCategoryImage,
} from '../utils/bookingStatus';
import { formatBookingDate, formatDateTime, getServiceTimingState } from '../utils/bookingTime';
import { getServiceOrderId } from '../utils/bookingIds';
import { resolveItemLeafName } from '../utils/itemName';
import { formatMoney } from '../utils/serviceOptions';
import { BookingStatusText, PaymentStatusText } from '../components/booking/BookingStatusText';
import { SkeletonIcon, SkeletonMedia, SkeletonText } from '../components/ui/Skeleton';
import { useSkeleton } from '../hooks/useSkeleton';

const ProviderJobCard = ({ booking = null, onOpen, showPaymentStatus = false, showBookingValue = false, loading }) => {
  const isLoading = useSkeleton(loading);
  const initialTiming = getServiceTimingState(booking || {});
  const isOngoing = !isLoading && initialTiming.state === 'in_progress';
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [failedCatImg, setFailedCatImg] = useState('');

  useEffect(() => {
    if (!isOngoing) return undefined;
    const timer = window.setInterval(() => setNowMs(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, [isOngoing]);

  if (isLoading) {
    return (
      <div className="pa-req-card pa-req-card--quiet sn-skel-card--loading" style={{ width: '100%' }} aria-hidden="true">
        <div className="pa-req-top" style={{ alignItems: 'center' }}>
          <SkeletonMedia loading width={52} height={52} radius={10} className="pa-req-img" />
          <div className="pa-req-info" style={{ gap: 6, display: 'flex', flexDirection: 'column' }}>
            <SkeletonText loading width="52%" height={15} />
            <SkeletonText loading width="34%" height={11} />
            <SkeletonText loading width="68%" height={12} />
            <SkeletonText loading width="44%" height={12} />
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
            <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 5 }}>
              <SkeletonText loading width={56} height={15} />
              <SkeletonText loading width={46} height={11} />
            </span>
            <SkeletonIcon loading size={16} />
          </div>
        </div>
        <div className="pa-job-timing">
          <span className="pa-job-timing__row">
            <SkeletonIcon loading size={13} />
            <SkeletonText loading width="38%" height={12} />
          </span>
          <span className="pa-job-timing__row">
            <SkeletonIcon loading size={13} />
            <SkeletonText loading width="48%" height={12} />
          </span>
        </div>
      </div>
    );
  }

  if (!booking?._id) return null;

  const timing = isOngoing ? getServiceTimingState(booking, nowMs) : initialTiming;
  const displayAmount = resolveBookingAmountDisplay(booking, showBookingValue ? 'customer' : 'provider');
  const categoryName =
    booking.category?.name ||
    booking.service?.categoryId?.name ||
    booking.service?.category ||
    booking.serviceTitleSnapshot ||
    'Service Job';
  const rawItems = Array.isArray(booking.items) ? booking.items : [];
  const rawCategoryImage = resolveBookingCategoryImage(booking);
  const categoryImage = rawCategoryImage && rawCategoryImage !== failedCatImg ? rawCategoryImage : '';
  const publicServiceId = booking.serviceId || getServiceOrderId(booking);
  const paymentModeLabel = formatPaymentModeLabel(booking);
  const paymentStatus = String(
    booking.paymentSummary?.status || booking.paymentStatus || ''
  ).toLowerCase();

  const itemNames = rawItems
    .map((item) => resolveItemLeafName(item, ''))
    .filter(Boolean);
  const uniqueItems = [...new Set(itemNames)];
  const serviceSummary =
    uniqueItems.length > 0
      ? uniqueItems.slice(0, 2).join(' · ') +
        (uniqueItems.length > 2 ? ` +${uniqueItems.length - 2} more` : '')
      : '';

  return (
    <button
      type="button"
      className="pa-req-card pa-req-card--quiet"
      style={{ width: '100%', textAlign: 'left', cursor: 'pointer' }}
      onClick={() => onOpen(booking)}
    >
      <div className="pa-req-top" style={{ alignItems: 'center' }}>
        {categoryImage && (
          <img
            src={categoryImage}
            alt={categoryName}
            width={52}
            height={52}
            loading="lazy"
            className="pa-req-img"
            onError={() => setFailedCatImg(categoryImage)}
          />
        )}

        <div className="pa-req-info">
          <h3 className="pa-req-title">{categoryName}</h3>
          {publicServiceId && (
            <div className="bs-card__service-id">ID: {publicServiceId}</div>
          )}
          <div className="bs-card__meta-inline">
            <BookingStatusText status={booking.status} booking={booking} />
            <span className="bs-dot" aria-hidden="true">·</span>
            <span className="bs-card__model">
              {booking.bookingMode === 'HOURLY_PROVIDER' ? 'Hourly' : 'Fixed Price'}
              {paymentModeLabel ? ` · ${paymentModeLabel}` : ''}
            </span>
          </div>
          {serviceSummary && (
            <div className="pa-req-meta" style={{ color: '#374151' }}>
              {serviceSummary}
            </div>
          )}
          <div className="pa-req-meta">
            <span>{booking.customerName || booking.user?.name || 'Customer'}</span>
            <span>· {booking.address?.locality || booking.address?.city || 'Lucknow'}</span>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
          <span style={{ textAlign: 'right' }}>
            {displayAmount.amount !== null ? (
              <span style={{ display: 'block', fontWeight: 700, fontSize: 15, fontVariantNumeric: 'tabular-nums' }}>
                {formatMoney(displayAmount.amount, displayAmount.currency)}
              </span>
            ) : (
              <span style={{ display: 'block', fontWeight: 600, fontSize: 12.5, color: '#666666' }}>
                Calculating
              </span>
            )}
            {displayAmount.isEstimated && (
              <span style={{ display: 'block', fontSize: 10.5, color: '#666666' }}>
                {displayAmount.label}
              </span>
            )}
            {showPaymentStatus && paymentStatus && (
              <span style={{ display: 'block', marginTop: 2 }}>
                <PaymentStatusText booking={booking} status={paymentStatus} />
              </span>
            )}
          </span>
          <ChevronRight size={17} color="#666666" aria-hidden="true" />
        </div>
      </div>

      <div className="pa-job-timing">
        {(booking.completedAt || booking.date || booking.createdAt) && (
          <span className="pa-job-timing__row">
            <Calendar size={13} aria-hidden="true" />
            <span>{formatBookingDate(booking.completedAt || booking.date || booking.createdAt)}</span>
          </span>
        )}
        {timing.state === 'not_started' && (
          <span className="pa-job-timing__row">
            <Clock size={13} aria-hidden="true" />
            <span>Not started</span>
          </span>
        )}
        {timing.startedAt && (
          <span className="pa-job-timing__row">
            <Clock size={13} aria-hidden="true" />
            <span>Service started: {formatDateTime(timing.startedAt)}</span>
          </span>
        )}
        {timing.completedAt && (
          <span className="pa-job-timing__row">
            <Clock size={13} aria-hidden="true" />
            <span>
              {paymentStatus === 'paid' || paymentStatus === 'refunded'
                ? 'Service completed'
                : 'Service finished'}
              : {formatDateTime(timing.completedAt)}
            </span>
          </span>
        )}
        {timing.state === 'in_progress' && timing.durationLabel && (
          <span className="pa-job-timing__row pa-job-timing__row--strong">
            <Clock size={13} aria-hidden="true" />
            <span>Elapsed: {timing.durationLabel}</span>
          </span>
        )}
        {timing.state === 'completed' && timing.durationLabel && (
          <span className="pa-job-timing__row pa-job-timing__row--strong">
            <Clock size={13} aria-hidden="true" />
            <span>Total duration: {timing.durationLabel}</span>
          </span>
        )}
      </div>
    </button>
  );
};

export default ProviderJobCard;
