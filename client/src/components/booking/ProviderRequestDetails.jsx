import React, { useState } from 'react';
import { Calendar, Clock, MapPin, Phone, MessageSquare, Navigation, User } from 'lucide-react';
import Button from '../ui/Button';
import { BookingStatusText } from './BookingStatusText';
import { formatMoney } from '../../utils/serviceOptions';
import {
  resolveBookingCategoryImage,
  resolveProviderJobDetailAmounts,
} from '../../utils/bookingStatus';
import { resolveItemLeafName } from '../../utils/itemName';
import { formatBookingDate, formatHoursMinutes } from '../../utils/bookingTime';
import { getServiceOrderId } from '../../utils/bookingIds';
import { openExternalUrl } from '../../utils/url';
import '../../styles/BookedServiceSystem.css';

/**
 * Minimal black-and-white provider-side request/job details component.
 * Shared across BookingDetailsPage (desktop/web), MobileBookingDetailsScreen, and ProviderActiveJobPage.
 * Shows the booking total, while excluding item prices, individual fees,
 * GST/tax breakdowns, discounts, and pre-completion earnings.
 */
const ProviderRequestDetails = ({
  booking,
  acceptDisabled = false,
  declineDisabled = false,
  acceptLoading = false,
  declineLoading = false,
  onAccept,
  onDecline,
  onChat,
  chatUnreadCount = 0,
  footer = null,
}) => {
  const [failedCatImg, setFailedCatImg] = useState('');

  if (!booking) return null;

  const rawStatus = String(booking.status || 'pending').toLowerCase();
  const status = rawStatus === 'delivered' ? 'completed' : rawStatus;
  const isPending = status === 'pending';
  const isClosed = ['completed', 'cancelled', 'rejected'].includes(status);
  const isHourly = booking.bookingMode === 'HOURLY_PROVIDER';
  const isRedacted = Boolean(booking.isRedacted || isPending);

  const categoryObj =
    (booking.category && typeof booking.category === 'object' ? booking.category : null) ||
    (booking.service?.categoryId && typeof booking.service.categoryId === 'object'
      ? booking.service.categoryId
      : null);
  const categoryName =
    categoryObj?.name ||
    booking.service?.category ||
    booking.serviceTitleSnapshot ||
    'Service Request';
  const items = Array.isArray(booking.items) ? booking.items : [];
  const rawCategoryImage = resolveBookingCategoryImage(booking);
  const categoryImage =
    rawCategoryImage && rawCategoryImage !== failedCatImg ? rawCategoryImage : '';

  const publicServiceId = booking.serviceId || getServiceOrderId(booking);

  const estimatedMinutes =
    Number(booking.duration?.estimatedMinutes) > 0
      ? Number(booking.duration.estimatedMinutes)
      : Number(booking.estimatedDurationMinutes) > 0
      ? Number(booking.estimatedDurationMinutes)
      : Number(booking.durationMinutes) > 0
      ? Number(booking.durationMinutes)
      : null;

  const localityText = [
    booking.address?.locality,
    booking.address?.city || 'Lucknow',
    booking.address?.pincode || booking.address?.zipCode,
  ]
    .filter(Boolean)
    .join(', ');

  const fullAddressText = [
    booking.address?.street,
    booking.address?.landmark,
    booking.address?.locality,
    booking.address?.city || 'Lucknow',
    booking.address?.pincode || booking.address?.zipCode,
  ]
    .filter(Boolean)
    .join(', ');

  const locationDisplay = isRedacted
    ? localityText || 'Lucknow'
    : fullAddressText || localityText || 'Lucknow';

  const distanceLabel = Number.isFinite(Number(booking.distanceKm))
    ? `Approx. ${Number(booking.distanceKm).toFixed(1)} km away`
    : '';

  const instructions = String(booking.notes || '').trim();

  const { order, earnings } = resolveProviderJobDetailAmounts(booking);

  const showDirections = status === 'confirmed' && !booking.serviceOtpVerifiedAt && !isRedacted;
  const showChat = ['confirmed', 'in_progress', 'revision_requested'].includes(status) && typeof onChat === 'function';
  const customerPhone = !isRedacted && !isClosed ? booking.customerPhone || booking.user?.phone || '' : '';
  const customerName = !isRedacted
    ? booking.customerName || booking.user?.fullName || booking.user?.name || 'Customer'
    : '';

  const handleOpenDirections = () => {
    const lat = booking.address?.lat;
    const lng = booking.address?.lng;
    const link =
      lat && lng
        ? `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`
        : booking.address?.googleMapLink ||
          `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(locationDisplay)}`;
    openExternalUrl(link);
  };

  return (
    <article className="bs-prov-sheet" aria-label={`Request details for ${categoryName}`}>
      {/* Header: Category, Unique 16-digit ID, Status, Mode */}
      <header className="bs-prov-head">
        <div className="bs-prov-head__left">
          {categoryImage && (
            <img
              src={categoryImage}
              alt={categoryName}
              width={48}
              height={48}
              className="bs-prov-img"
              onError={() => setFailedCatImg(categoryImage)}
            />
          )}
          <div style={{ minWidth: 0 }}>
            <h1 className="bs-prov-title">{categoryName}</h1>
            {publicServiceId && (
              <div className="bs-card__service-id" style={{ marginTop: 2 }}>
                Booking ID: {publicServiceId}
              </div>
            )}
            <div className="bs-prov-meta">
              <BookingStatusText status={status} booking={booking} />
              <span className="bs-dot" aria-hidden="true">·</span>
              <span>{isHourly ? 'Hourly' : 'Fixed Price'}</span>
            </div>
          </div>
        </div>
      </header>

      {/* Requested Services / Variants & Quantities ONLY (no item prices) */}
      <section className="bs-prov-section" aria-label="Requested services">
        <h2 className="bs-prov-label">Requested Services</h2>
        {items.length > 0 ? (
          <div className="bs-prov-items">
            {items.map((item, idx) => {
              const leafTitle = resolveItemLeafName(item, categoryName);
              return (
                <div
                  key={item.serviceItemId || `${item.service?._id || item.service || idx}-${item.variantId || idx}`}
                  className="bs-prov-item"
                >
                  <div className="bs-prov-item__name">{leafTitle}</div>
                  <span className="bs-prov-item__qty">Qty {Math.max(1, Number(item.quantity || 1))}</span>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="bs-prov-items">
            <div className="bs-prov-item">
              <div className="bs-prov-item__name">
                {booking.serviceTitleSnapshot || booking.service?.title || categoryName}
                {booking.variantTitleSnapshot && (
                  <span className="bs-prov-item__variant">{booking.variantTitleSnapshot}</span>
                )}
              </div>
              <span className="bs-prov-item__qty">Qty 1</span>
            </div>
          </div>
        )}
      </section>

      {/* Job Details: Locality (or exact address after acceptance), Date/Time, Duration */}
      <section className="bs-prov-section" aria-label="Job schedule and location">
        <h2 className="bs-prov-label">Job Details</h2>
        <dl className="bs-detail-list">
          {customerName && (
            <div className="bs-detail-row">
              <dt style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <User size={13} aria-hidden="true" /> Customer
              </dt>
              <dd>{customerName}</dd>
            </div>
          )}
          <div className="bs-detail-row">
            <dt style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <MapPin size={13} aria-hidden="true" /> {isRedacted ? 'Service locality' : 'Service address'}
            </dt>
            <dd>
              {locationDisplay}
              {distanceLabel ? ` · ${distanceLabel}` : ''}
            </dd>
          </div>
          {(booking.date || booking.scheduledStart || booking.createdAt) && (
            <div className="bs-detail-row">
              <dt style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <Calendar size={13} aria-hidden="true" /> Scheduled
              </dt>
              <dd>
                {formatBookingDate(booking.scheduledStart || booking.date || booking.createdAt)}
                {booking.timeSlot ? ` · ${booking.timeSlot}` : ''}
              </dd>
            </div>
          )}
          {estimatedMinutes && (
            <div className="bs-detail-row">
              <dt style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <Clock size={13} aria-hidden="true" /> Estimated duration
              </dt>
              <dd>{formatHoursMinutes(estimatedMinutes)}</dd>
            </div>
          )}
        </dl>

        {isRedacted && (
          <p className="bs-muted-note" style={{ marginTop: 10 }}>
            Exact street address and contact details are shared only after you accept this request.
          </p>
        )}

        {(customerPhone || showDirections || showChat) && (
          <div className="bs-prov-contact-actions">
            {customerPhone && (
              <a
                href={`tel:${customerPhone}`}
                className="sn-btn sn-btn--outline sn-btn--sm"
                style={{ textDecoration: 'none' }}
              >
                <Phone size={14} aria-hidden="true" />
                Call
              </a>
            )}
            {showDirections && (
              <Button
                variant="outline"
                size="sm"
                icon={<Navigation size={14} aria-hidden="true" />}
                onClick={handleOpenDirections}
              >
                Directions
              </Button>
            )}
            {showChat && (
              <Button
                variant="outline"
                size="sm"
                icon={<MessageSquare size={14} aria-hidden="true" />}
                onClick={onChat}
              >
                {chatUnreadCount > 0 ? `Chat (${chatUnreadCount > 99 ? '99+' : chatUnreadCount})` : 'Chat'}
              </Button>
            )}
          </div>
        )}
      </section>

      {/* Customer Instructions */}
      {instructions && (
        <section className="bs-prov-section" aria-label="Customer instructions">
          <h2 className="bs-prov-label">Customer Instructions</h2>
          <p className="bs-prov-notes">{instructions}</p>
        </section>
      )}

      {/* Actual booking value stays visible before and after completion. */}
      {order.amount !== null && (
        <section className="bs-prov-earnings" aria-label="Order total">
          <div>
            <span className="bs-prov-earnings__label">{order.label || 'Order Total'}</span>
            {order.isEstimated && (
              <span className="bs-prov-earnings__hint">Estimated until actual billable duration is finalized.</span>
            )}
          </div>
          <span className="bs-prov-earnings__amount">{formatMoney(order.amount, order.currency)}</span>
        </section>
      )}

      {/* Earnings appear only after completion and payment collection. */}
      {earnings && earnings.amount !== null && (
        <section className="bs-prov-earnings" aria-label="Your earnings">
          <span className="bs-prov-earnings__label">Your Earnings</span>
          <span className="bs-prov-earnings__amount">{formatMoney(earnings.amount, earnings.currency)}</span>
        </section>
      )}

      {/* Accept & Decline Actions for Pending Requests */}
      {isPending && (onAccept || onDecline) && (
        <div
          className={`bs-prov-actions${onAccept && onDecline ? '' : ' bs-prov-actions--single'}`}
        >
          {onDecline && (
            <Button
              variant="outline"
              size="md"
              disabled={declineDisabled || acceptLoading}
              loading={declineLoading}
              onClick={() => onDecline(booking)}
            >
              Decline
            </Button>
          )}
          {onAccept && (
            <Button
              variant="primary"
              size="md"
              disabled={acceptDisabled || declineLoading}
              loading={acceptLoading}
              onClick={() => onAccept(booking)}
            >
              Accept
            </Button>
          )}
        </div>
      )}

      {footer && <div className="bs-prov-section">{footer}</div>}
    </article>
  );
};

export default ProviderRequestDetails;
