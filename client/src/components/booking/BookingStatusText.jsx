import React from 'react';
import {
  getBookingStatusMeta,
  getPaymentStatusMeta,
  resolveBookingPaymentDisplay,
} from '../../utils/bookingStatus';

export function BookingStatusText({ status, booking = null, className = '' }) {
  const meta = getBookingStatusMeta(status, booking);
  return (
    <span className={`bs-status-text bs-status-text--${meta.tone} ${className}`.trim()}>
      {meta.label}
    </span>
  );
}

export function PaymentStatusText({ status, booking = null, className = '' }) {
  const meta = booking
    ? resolveBookingPaymentDisplay(booking)
    : getPaymentStatusMeta(status);
  return (
    <span className={`bs-payment-text bs-status-text--${meta.tone} ${className}`.trim()}>
      {meta.label}
    </span>
  );
}

export default BookingStatusText;
