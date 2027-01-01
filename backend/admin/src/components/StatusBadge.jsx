import React from 'react';

const TONE_MAP = {
  approved: 'success',
  active: 'success',
  live: 'success',
  completed: 'success',
  delivered: 'success',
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

const StatusBadge = ({ status, label }) => {
  const key = String(status || 'neutral').toLowerCase();
  const tone = TONE_MAP[key] || 'neutral';
  const text = label || String(status || 'Pending').replace(/_/g, ' ');
  const formatted = text.charAt(0).toUpperCase() + text.slice(1).toLowerCase();

  return <span className={`sn-status sn-status--${tone}`}>{formatted}</span>;
};

export default StatusBadge;
