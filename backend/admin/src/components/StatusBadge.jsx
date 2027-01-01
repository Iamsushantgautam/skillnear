import React from 'react';

const TONE_MAP = {
  approved: 'success',
  active: 'success',
  live: 'success',
  completed: 'success',
  delivered: 'warning',
  paid: 'success',
  successful: 'success',
  pending: 'warning',
  revision_requested: 'warning',
  review: 'warning',
  confirmed: 'info',
  processing: 'info',
  in_progress: 'info',
  online: 'info',
  cash: 'neutral',
  cancelled: 'error',
  rejected: 'error',
  failed: 'error',
  banned: 'error',
  restricted: 'error',
  hidden: 'neutral',
  admin: 'error',
  provider: 'info',
  customer: 'neutral',
  earning: 'success',
  withdrawal: 'warning',
  payment: 'info',
};

export const isBookingPaymentConfirmed = (booking) => {
  if (!booking) return false;
  const payStatus = String(
    booking.paymentSummary?.status || booking.paymentStatus || ''
  ).toLowerCase();
  if (payStatus === 'paid' || payStatus === 'refunded') return true;
  if (booking.isDemoPayment && booking.demoPaymentStatus === 'paid') return true;
  return false;
};

export const getBookingStatusBadge = (booking) => {
  const rawStatus = String(booking?.status || 'pending').toLowerCase();
  if ((rawStatus === 'delivered' || rawStatus === 'completed') && !isBookingPaymentConfirmed(booking)) {
    const utrStatus = String(
      booking?.utrStatus || booking?.paymentSummary?.utrStatus || ''
    ).toUpperCase();
    return {
      status: 'pending',
      label: utrStatus === 'PENDING_VERIFICATION' ? 'Pending Verification' : 'Awaiting Payment',
    };
  }
  return { status: rawStatus, label: undefined };
};

const StatusBadge = ({ status, label }) => {
  const key = String(status || 'neutral').toLowerCase();
  const tone = TONE_MAP[key] || 'neutral';
  const text = label || String(status || 'Pending').replace(/_/g, ' ');
  const formatted = label
    ? String(label)
    : text.charAt(0).toUpperCase() + text.slice(1).toLowerCase();

  return <span className={`sn-status sn-status--${tone}`}>{formatted}</span>;
};

export default StatusBadge;
