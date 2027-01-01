import React from 'react';

const STATUS_MAP = {
  pending: { tone: 'warning', label: 'Pending' },
  confirmed: { tone: 'info', label: 'Confirmed' },
  in_progress: { tone: 'info', label: 'In progress' },
  delivered: { tone: 'success', label: 'Completed' },
  completed: { tone: 'success', label: 'Completed' },
  cancelled: { tone: 'error', label: 'Cancelled' },
  rejected: { tone: 'error', label: 'Rejected' },
  paid: { tone: 'success', label: 'Paid' },
  approved: { tone: 'success', label: 'Approved' },
  successful: { tone: 'success', label: 'Paid' },
  failed: { tone: 'error', label: 'Failed' },
  active: { tone: 'success', label: 'Active' },
};

const StatusBadge = ({ status = '', label = '' }) => {
  const key = String(status || '').toLowerCase();
  const entry = STATUS_MAP[key] || { tone: 'neutral', label: key.replace(/_/g, ' ') || 'Unknown' };
  const text = label || entry.label;
  return <span className={`dash-badge dash-badge--${entry.tone}`}>{text}</span>;
};

export default StatusBadge;
