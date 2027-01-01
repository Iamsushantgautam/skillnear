import React, { useEffect, useState, useRef } from 'react';
import { MapPin, Clock, Check, X } from 'lucide-react';
import StatusBadge from '../components/dashboard/shared/StatusBadge';
import { formatMoney } from '../utils/serviceOptions';
import {
  resolveBookingAmountDisplay,
  resolveBookingCategoryImage,
} from '../utils/bookingStatus';
import { resolveItemLeafName } from '../utils/itemName';
import { formatHoursMinutes } from '../utils/bookingTime';
import { getServiceOrderId } from '../utils/bookingIds';

const formatCountdown = (expiresAt, nowMs) => {
  if (!expiresAt) return null;
  const endMs = new Date(expiresAt).getTime();
  if (!Number.isFinite(endMs)) return null;
  const diffSec = Math.max(0, Math.floor((endMs - nowMs) / 1000));
  const mins = Math.floor(diffSec / 60);
  const secs = diffSec % 60;
  return {
    expired: diffSec <= 0,
    label: diffSec <= 0 ? 'Expired' : `${mins}:${String(secs).padStart(2, '0')} left`,
  };
};

const IncomingRequestCard = ({
  booking,
  disabled = false,
  showBookingValue = true,
  onAccept,
  onDecline,
  onOpen,
  onExpire,
}) => {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [failedCatImg, setFailedCatImg] = useState('');
  const expiredFiredRef = useRef(false);
  const hasExpiry = Boolean(booking?.searchExpiresAt);

  useEffect(() => {
    expiredFiredRef.current = false;
  }, [booking?._id, booking?.searchExpiresAt]);

  useEffect(() => {
    if (!hasExpiry) return undefined;
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [hasExpiry]);

  const countdown = hasExpiry ? formatCountdown(booking.searchExpiresAt, nowMs) : null;

  useEffect(() => {
    if (countdown?.expired && !expiredFiredRef.current && booking?._id) {
      expiredFiredRef.current = true;
      onExpire?.(booking);
    }
  }, [countdown?.expired, booking, onExpire]);
  const isHourly = booking.bookingMode === 'HOURLY_PROVIDER';
  const categoryObj =
    (booking.category && typeof booking.category === 'object' ? booking.category : null) ||
    (booking.service?.categoryId && typeof booking.service.categoryId === 'object'
      ? booking.service.categoryId
      : null);
  const categoryName = categoryObj?.name || booking.service?.category || booking.serviceTitleSnapshot || 'Service';
  const items = Array.isArray(booking.items) ? booking.items : [];
  const rawCategoryImage = resolveBookingCategoryImage(booking);
  const categoryImage =
    rawCategoryImage && rawCategoryImage !== failedCatImg ? rawCategoryImage : '';
  const publicServiceId = booking.serviceId || getServiceOrderId(booking);
  const locality = [booking.address?.locality, booking.address?.city || 'Lucknow']
    .filter(Boolean)
    .join(', ');
  const distanceLabel = Number.isFinite(Number(booking.distanceKm))
    ? `${Number(booking.distanceKm).toFixed(1)} km away`
    : null;
  const earningsObj = booking.providerEarnings || null;
  const earningsValue = Number.isFinite(Number(earningsObj?.amountPaise))
    ? Number(earningsObj.amountPaise) / 100
    : Number.isFinite(Number(earningsObj?.amount))
    ? Number(earningsObj.amount)
    : null;
  const isEstimated =
    typeof earningsObj?.isEstimated === 'boolean' ? earningsObj.isEstimated : isHourly;
  const displayAmount = showBookingValue
    ? resolveBookingAmountDisplay(booking, 'customer')
    : { amount: earningsValue, currency: earningsObj?.currency || 'INR', label: isEstimated ? 'Est. Earnings' : 'Your Earnings' };
  const estimatedMinutes =
    Number(booking.duration?.estimatedMinutes) > 0
      ? Number(booking.duration.estimatedMinutes)
      : Number(booking.estimatedDurationMinutes) > 0
      ? Number(booking.estimatedDurationMinutes)
      : Number(booking.durationMinutes) > 0
      ? Number(booking.durationMinutes)
      : null;
  const acceptDisabled = disabled || Boolean(countdown?.expired);

  return (
    <article className="pa-req-card" aria-label={`Incoming request for ${categoryName}`}>
      <div
        className="pa-req-top"
        style={{ cursor: onOpen ? 'pointer' : 'default' }}
        onClick={() => onOpen?.(booking)}
      >
        {categoryImage && (
          <img
            src={categoryImage}
            alt={categoryName}
            className="pa-req-img"
            onError={() => setFailedCatImg(categoryImage)}
          />
        )}
        <div className="pa-req-info">
          <div className="pa-req-badges">
            <StatusBadge
              status={isHourly ? 'info' : 'warning'}
              label={isHourly ? 'Hourly' : 'Fixed price'}
            />
            {countdown && (
              <span className="pa-req-timer">
                <Clock size={12} aria-hidden="true" />
                {countdown.label}
              </span>
            )}
          </div>
          <h3 className="pa-req-title">{categoryName}</h3>
          {publicServiceId && (
            <div style={{ fontSize: 11.5, color: '#666666', fontVariantNumeric: 'tabular-nums' }}>
              ID: {publicServiceId}
            </div>
          )}
          <div className="pa-req-meta">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <MapPin size={13} aria-hidden="true" />
              {locality || 'Lucknow'}
            </span>
            {distanceLabel && <span>{distanceLabel}</span>}
            {estimatedMinutes && <span>{formatHoursMinutes(estimatedMinutes)}</span>}
          </div>
        </div>
        {displayAmount.amount !== null && (
          <div className="pa-req-price">
            <span className="pa-req-price__val">{formatMoney(displayAmount.amount, displayAmount.currency)}</span>
            <span className="pa-req-price__sub">
              {displayAmount.label || 'Order Total'}
            </span>
          </div>
        )}
      </div>

      {items.length > 0 && (
        <div className="pa-req-items" aria-label="Requested items">
          {items.map((item, idx) => {
            const label = resolveItemLeafName(item, categoryName);
            return (
              <div key={`${item.service || idx}-${item.variantId || idx}`} className="pa-req-item">
                <span>{label}</span>
                <strong>Qty {Math.max(1, Number(item.quantity || 1))}</strong>
              </div>
            );
          })}
        </div>
      )}

      <div className="pa-req-actions">
        <button
          type="button"
          className="pa-btn pa-btn--outline"
          disabled={disabled}
          onClick={() => onDecline?.(booking)}
        >
          <X size={16} aria-hidden="true" />
          Decline
        </button>
        <button
          type="button"
          className="pa-btn pa-btn--primary"
          disabled={acceptDisabled}
          onClick={() => onAccept?.(booking)}
        >
          <Check size={16} aria-hidden="true" />
          Accept
        </button>
      </div>
    </article>
  );
};

export default IncomingRequestCard;
