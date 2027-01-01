export const formatInr = (paise) =>
  `₹${(Number(paise || 0) / 100).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

export const formatInrCompact = (paise) =>
  `₹${(Number(paise || 0) / 100).toLocaleString('en-IN', {
    minimumFractionDigits: Number(paise || 0) % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;

export const formatShortId = (id, len = 8) => {
  const s = String(id || '').trim();
  if (!s) return '—';
  return s.length > len ? s.slice(-len).toUpperCase() : s.toUpperCase();
};

export const formatSourceLabel = (source) => {
  const s = String(source || '').trim().toUpperCase();
  if (s === 'UPI_ADMIN_VERIFIED') return 'Direct UPI (Verified)';
  if (s === 'UTR_PENDING_VERIFICATION') return 'UTR Pending Verification';
  if (s === 'LIVE_VERIFIED') return 'Verified live';
  if (s === 'CASH_CONFIRMED') return 'Cash confirmed';
  if (s === 'DEMO_SIMULATED') return 'Historical test';
  if (s === 'PENDING') return 'Pending';
  if (!s) return 'Ledger';
  return s.replace(/_/g, ' ');
};
