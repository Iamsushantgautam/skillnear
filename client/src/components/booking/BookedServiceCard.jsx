import React, { useEffect, useState } from 'react';
import { Calendar, Clock, MapPin, User, FileText, Star } from 'lucide-react';
import Button from '../ui/Button';
import { BookingStatusText, PaymentStatusText } from './BookingStatusText';
import {
  formatPaymentModeLabel,
  mapStatusToFilterBucket,
  resolveBookingAmountDisplay,
  resolveBookingCategoryImage,
  resolveBookingPaymentDisplay,
} from '../../utils/bookingStatus';
import { formatMoney } from '../../utils/serviceOptions';
import { resolveItemLeafName } from '../../utils/itemName';
import {
  formatDateTime,
  formatBookingDate,
  getServiceTimingState,
} from '../../utils/bookingTime';
import { getServiceOrderId } from '../../utils/bookingIds';
import { SkeletonButton, SkeletonIcon, SkeletonMedia, SkeletonText } from '../ui/Skeleton';
import { useSkeleton } from '../../hooks/useSkeleton';
import '../../styles/BookedServiceSystem.css';

const formatCompactLocation = (address) => {
  if (!address) return '';
  if (typeof address === 'string') return address.trim();
  const locality = address.locality || '';
  const city = address.city || '';
  const pin = address.pincode || address.zipCode || '';
  return [locality || address.street, city, pin].filter(Boolean).join(', ');
};

/**
 * Compact, reusable BookedServiceCard across customer and provider booking history.
 * Full item list is intentionally omitted here and shown on BookingDetailsPage.
 */
const BookedServiceCard = ({
  booking = null,
  mode = 'customer', // 'customer' | 'provider'
  onViewDetails,
  onViewInvoice,
  onRate,
  extraActions = null,
  loading,
}) => {
  const isLoading = useSkeleton(loading);
  const initialTiming = getServiceTimingState(booking || {});
  const isOngoing = !isLoading && Boolean(booking?._id) && initialTiming.state === 'in_progress';
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [failedCatImg, setFailedCatImg] = useState('');
  useEffect(() => {
    if (!isOngoing) return undefined;
    const timer = window.setInterval(() => setNowMs(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, [isOngoing]);

  if (isLoading) {
    return (
      <article className="bs-card sn-skel-card--loading" aria-hidden="true">
        <div className="bs-card__body">
          <div className="bs-card__top">
            <div className="bs-card__left">
              <SkeletonMedia loading width={48} height={48} radius={10} className="bs-card__media" />
              <div className="bs-card__identity" style={{ display: 'flex', flexDirection: 'column', gap: 6, flex: 1 }}>
                <SkeletonText loading width="52%" height={15} />
                <SkeletonText loading width="36%" height={11} />
                <SkeletonText loading width="68%" height={12} />
              </div>
            </div>
            <div className="bs-card__right" style={{ alignItems: 'flex-end', gap: 5 }}>
              <SkeletonText loading width={64} height={16} />
              <SkeletonText loading width={48} height={11} />
            </div>
          </div>
          <div className="bs-card__rows" style={{ gap: 6 }}>
            <span className="bs-card__row">
              <SkeletonIcon loading size={13} />
              <SkeletonText loading width="42%" height={12} />
            </span>
            <span className="bs-card__row">
              <SkeletonIcon loading size={13} />
              <SkeletonText loading width="62%" height={12} />
            </span>
          </div>
        </div>
        <div className="bs-card__actions">
          <SkeletonButton loading width={104} height={34} />
        </div>
      </article>
    );
  }

  if (!booking || !booking._id) return null;

  const isProvider = mode === 'provider';
  const rawStatus = booking.status || '';
  const statusBucket = mapStatusToFilterBucket(rawStatus);
  const isCompleted = statusBucket === 'completed';

  const categoryObj =
    booking.service?.categoryId && typeof booking.service.categoryId === 'object'
      ? booking.service.categoryId
      : null;
  const categoryName =
    categoryObj?.name || booking.service?.category || booking.serviceTitleSnapshot || 'Service booking';
  const rawItems = Array.isArray(booking.items) ? booking.items : [];
  const rawCategoryImage = resolveBookingCategoryImage(booking);
  const categoryImage = rawCategoryImage && rawCategoryImage !== failedCatImg ? rawCategoryImage : '';

  const publicServiceId = booking.serviceId || getServiceOrderId(booking);
  const isHourly = booking.bookingMode === 'HOURLY_PROVIDER';
  const paymentMethod = formatPaymentModeLabel(booking);
  const paymentStatus = String(
    booking.paymentSummary?.status || booking.paymentStatus || 'pending'
  ).toLowerCase();
  const paymentDisplay = !isProvider ? resolveBookingPaymentDisplay(booking) : null;
  const cancellationChargeInr =
    paymentDisplay && paymentDisplay.cancellationFeePaise > 0
      ? paymentDisplay.cancellationFeePaise / 100
      : 0;

  const {
    amount: totalInr,
    currency: amountCurrency,
    label: amountLabel,
  } = resolveBookingAmountDisplay(booking, mode);

  const locationText = formatCompactLocation(booking.address);
  const counterpartyName = isProvider
    ? booking.customerName || booking.user?.fullName || booking.user?.name || ''
    : booking.provider?.fullName || booking.provider?.name || '';
  const hasAssignedProvider =
    Boolean(counterpartyName) && (isProvider || statusBucket !== 'pending');
  const timing = isOngoing ? getServiceTimingState(booking, nowMs) : initialTiming;
  const invoiceIssued = Boolean(booking.invoiceIssued || booking.invoiceId);
  const existingReview = booking.review && Number(booking.review.rating) > 0 ? booking.review : null;
  const canRate = !isProvider && isCompleted && !existingReview && typeof onRate === 'function';
  const bookedItems = rawItems
    .map((item, idx) => {
      const name = resolveItemLeafName(item, '');
      if (!name) return null;
      return {
        key: item?.serviceItemId || `${item?.service || idx}-${item?.variantId || idx}`,
        name,
        qty: Math.max(1, Number(item?.quantity || 1)),
      };
    })
    .filter(Boolean);
  if (bookedItems.length === 0) {
    const fallbackTitle =
      booking.variantTitleSnapshot || booking.service?.title || booking.serviceTitleSnapshot || '';
    if (fallbackTitle && fallbackTitle !== categoryName) {
      bookedItems.push({ key: 'fallback-0', name: fallbackTitle, qty: 1 });
    }
  }

  const openDetails = () => {
    onViewDetails?.(booking);
  };

  return (
    <article className="bs-card">
      <div
        className={`bs-card__body${onViewDetails ? ' is-clickable' : ''}`}
        role={onViewDetails ? 'button' : undefined}
        tabIndex={onViewDetails ? 0 : undefined}
        onClick={onViewDetails ? openDetails : undefined}
        onKeyDown={
          onViewDetails
            ? (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  openDetails();
                }
              }
            : undefined
        }
        aria-label={onViewDetails ? `Open details for ${categoryName}` : undefined}
      >
        <div className="bs-card__top">
          <div className="bs-card__left">
            {categoryImage && (
              <img
                src={categoryImage}
                alt={categoryName}
                width={48}
                height={48}
                loading="lazy"
                className="bs-card__media"
                onError={() => setFailedCatImg(categoryImage)}
              />
            )}

            <div className="bs-card__identity">
              <h3 className="bs-card__category">{categoryName}</h3>
              {publicServiceId && (
                <span className="bs-card__service-id">ID: {publicServiceId}</span>
              )}
              <div className="bs-card__meta-inline">
                <BookingStatusText status={rawStatus} booking={booking} />
                <span aria-hidden="true" className="bs-dot">·</span>
                <span className="bs-card__model">
                  {isHourly ? 'Hourly' : 'Fixed Price'}
                  {paymentMethod ? ` · ${paymentMethod}` : ''}
                </span>
              </div>
            </div>
          </div>

          <div className="bs-card__right">
            {totalInr !== null ? (
              <span
                className={`bs-card__amount${
                  paymentDisplay?.strikethroughTotal ? ' bs-amount--struck' : ''
                }`}
              >
                {formatMoney(totalInr, amountCurrency)}
              </span>
            ) : (
              <span className="bs-card__amount-label">
                {isProvider ? 'Calculating' : paymentDisplay?.label || 'Pending'}
              </span>
            )}
            {isProvider && amountLabel ? (
              <span className="bs-card__amount-label">{amountLabel}</span>
            ) : (
              <>
                {amountLabel && (
                  <span className="bs-card__amount-label">{amountLabel}</span>
                )}
                <PaymentStatusText booking={booking} status={paymentStatus} />
                {cancellationChargeInr > 0 && (
                  <span className="bs-card__amount-label">
                    Charge: {formatMoney(cancellationChargeInr, amountCurrency)}
                  </span>
                )}
              </>
            )}
          </div>
        </div>

        <div className="bs-card__rows">
          {hasAssignedProvider && (
            <span className="bs-card__row">
              <User size={13} aria-hidden="true" />
              <span>
                {isProvider ? 'Customer: ' : 'Provider: '}
                {counterpartyName}
              </span>
            </span>
          )}

          <span className="bs-card__row">
            <Calendar size={13} aria-hidden="true" />
            <span>{formatBookingDate(booking.date || booking.createdAt)}</span>
          </span>

          {locationText && (
            <span className="bs-card__row">
              <MapPin size={13} aria-hidden="true" />
              <span>{locationText}</span>
            </span>
          )}

          {timing.state === 'not_started' && (
            <span className="bs-card__row">
              <Clock size={13} aria-hidden="true" />
              <span>Not started</span>
            </span>
          )}

          {timing.startedAt && (
            <span className="bs-card__row">
              <Clock size={13} aria-hidden="true" />
              <span>Service started: {formatDateTime(timing.startedAt)}</span>
            </span>
          )}

          {timing.completedAt && (
            <span className="bs-card__row">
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
            <span className="bs-card__row">
              <Clock size={13} aria-hidden="true" />
              <span>Elapsed: {timing.durationLabel}</span>
            </span>
          )}

          {timing.state === 'completed' && timing.durationLabel && (
            <span className="bs-card__row">
              <Clock size={13} aria-hidden="true" />
              <span>Total duration: {timing.durationLabel}</span>
            </span>
          )}
        </div>

        {bookedItems.length > 0 && (
          <ul className="bs-card__items-preview" aria-label="Booked items">
            {bookedItems.map((item) => (
              <li key={item.key} className="bs-card__item-row">
                <span className="bs-card__item-name">{item.name}</span>
                <span className="bs-card__item-qty">Qty {item.qty}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <footer className="bs-card__footer">
        <div className="bs-card__actions">
          {onViewDetails && (
            <Button size="sm" variant="outline" onClick={openDetails}>
              View Details
            </Button>
          )}
          {invoiceIssued && onViewInvoice && (
            <Button
              size="sm"
              variant="outline"
              icon={<FileText size={14} aria-hidden="true" />}
              onClick={() => onViewInvoice(booking._id)}
            >
              Invoice
            </Button>
          )}
          {existingReview && (
            <span className="bs-card__rated" title={existingReview.comment || ''}>
              <Star size={13} fill="#0f0f0f" color="#0f0f0f" aria-hidden="true" />
              <span>{Number(existingReview.rating).toFixed(1).replace(/\.0$/, '')}</span>
              {existingReview.comment && (
                <span className="bs-card__rated-comment">{existingReview.comment}</span>
              )}
            </span>
          )}
          {canRate && (
            <Button
              size="sm"
              variant="accent-outline"
              icon={<Star size={14} aria-hidden="true" />}
              onClick={() => onRate(booking)}
            >
              Rate Service
            </Button>
          )}
          {extraActions}
        </div>
      </footer>
    </article>
  );
};

export default BookedServiceCard;
